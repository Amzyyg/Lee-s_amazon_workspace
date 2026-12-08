using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

// Scope-aware market traffic capability of the existing collection seam.
//
// There is exactly one Qinglong transport, one gate and one token cache (the ones of CollectionScheduler), so this
// part only adds the fourth, optional capability: it never creates a second scheduler, cron expression, timer or
// queue. The three fixed-window capabilities and their file-based run store are untouched; this capability keeps
// its run/state rows in ops.refresh_request (see OperationsStore), which is the only status source of the module.
//
// The same immutable task command serves the Monday 09:00 schedule and an explicit manual refresh. The .NET layer
// verifies the task identity, the exact command and the Asia/Shanghai runtime timezone, submits one run request and
// binds the single new instance; the terminal state is derived only from that instance finishing plus exactly one
// matching `marketTraffic.complete` record in its log. Unknown stays unknown and is never reported as failed or as
// collected.
public sealed partial class CollectionScheduler
{
    public sealed record MarketTrafficGate(bool Pass, string? BlockCode, string? Reason);

    public sealed record MarketTrafficLaunch(int StatusCode, string? BlockCode, string? Reason, long? InstanceId,
        long[] BaselineInstanceIds, string[] Warnings, string? TaskId);

    // Phase is 'pending' or 'processing' while the run is open; Terminal with Verified=false is a failed run whose
    // Problem explains exactly what could not be verified.
    public sealed record MarketTrafficEvidence(string Phase, bool Terminal, bool Verified, string? Problem,
        string? StartedAt, string? FinishedAt, string? Progress, string? WindowFrom, string? WindowTo,
        string[] Notes, MarketTrafficWeek[] MissingWeeks);

    public sealed record MarketTrafficWeek(string PeriodFrom, string PeriodTo);

    public async Task<MarketTrafficGate> CheckMarketTrafficAsync(CancellationToken ct)
    {
        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return new MarketTrafficGate(false, "schedulerUnreachable", ex.SafeMessage); }
        return EvaluateMarketTraffic(gate);
    }

    // Dispatch sequence of this capability: gate first (no remote side effect), then the baseline instance list, then
    // one run request. The caller has already validated the scope, the keyword count, the provider contract and the
    // key ring and has written its pending request row, so an aborted HTTP call leaves a reconcilable record.
    public async Task<MarketTrafficLaunch> LaunchMarketTrafficAsync(CancellationToken ct)
    {
        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return BlockedLaunch(409, "schedulerUnreachable", ex.SafeMessage); }

        var evaluation = EvaluateMarketTraffic(gate);
        if (!evaluation.Pass) return BlockedLaunch(409, evaluation.BlockCode ?? "other", evaluation.Reason ?? "刷新被拒绝。");
        var mapping = _target.MarketTraffic!;

        IReadOnlyList<Instance> baseline;
        try { baseline = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException ex) { return BlockedLaunch(409, "schedulerUnreachable", ex.SafeMessage); }
        if (baseline.FirstOrDefault(i => !i.Settled) is { })
            return BlockedLaunch(409, "activeRun", "市场流量调度任务已有活动或未知状态的实例，未提交新的运行请求。");

        var ids = baseline.Select(i => i.Id).OrderBy(id => id).ToArray();

        // Deliberately not tied to the caller's cancellation: the finite HttpClient timeout bounds these calls, so an
        // aborted browser request leaves a reconcilable request row instead of a silent gap.
        string? launchProblem = null;
        try { await Client.RunTaskAsync(mapping.TaskId, CancellationToken.None); }
        catch (QinglongException ex) { launchProblem = ex.SafeMessage; }

        long? instanceId = null;
        var warnings = new List<string>();
        try
        {
            var after = await Client.ListInstancesAsync(mapping.TaskId, CancellationToken.None);
            var known = new HashSet<long>(ids);
            var added = after.Where(i => !known.Contains(i.Id)).ToArray();
            if (added.Length == 1)
            {
                instanceId = added[0].Id;
                warnings.Add("Bound to the single new scheduler instance observed after the run request.");
                if (launchProblem is not null)
                    warnings.Add("The run request was not confirmed, but exactly one new scheduler instance appeared and was bound to this request. No automatic resubmission is attempted.");
            }
            else if (added.Length > 1)
                warnings.Add("Several new scheduler instances appeared for this task; the outcome is ambiguous. No automatic resubmission and no further start until it is reconciled.");
            else
                warnings.Add(launchProblem is null
                    ? "No new scheduler instance is visible yet; the request stays pending and status reconciles the actual instance."
                    : "The run request was not confirmed and no new scheduler instance is visible yet. The intent is recorded, the outcome stays pending and no automatic resubmission is attempted.");
        }
        catch (QinglongException)
        {
            warnings.Add("The scheduler instance list could not be read after the run request; the outcome stays unknown and no automatic resubmission is attempted.");
        }

        InvalidateGate();
        return new MarketTrafficLaunch(200, null, null, instanceId, ids, [.. warnings], mapping.TaskId);
    }

    // Evidence of one bound instance for exactly one request: the instance terminal state plus the single matching
    // completion record. Nothing else (raw rows, local files, task snapshots) is treated as a receipt.
    public async Task<MarketTrafficEvidence> ReadMarketTrafficEvidenceAsync(long instanceId, string requestId,
        string projectId, string siteCode, CancellationToken ct)
    {
        var mapping = _target.MarketTraffic;
        if (mapping is null)
            return Open("pending", null, "该目标上没有配置市场流量调度任务，无法核对运行结果。");

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException) { return Open("pending", null, "调度器实例列表暂时无法读取，运行状态保持未知。"); }

        var instance = instances.FirstOrDefault(i => i.Id == instanceId);
        if (instance is null) return Open("pending", null, "绑定的调度器实例暂不可见，运行状态保持未知。");

        var started = instance.StartedAt is { } moment ? Iso(moment) : null;
        if (!instance.Settled)
            return Open(instance.Phase is "running" or "queued" ? "processing" : "pending", started, null);

        var finished = Iso(instance.FinishedAt!.Value);
        // The completion record is the authoritative evidence for exactly this request: one instance may process
        // several scopes sequentially, so the exit code of the instance never overrides a verified record of one scope.
        var receipt = await ReadMarketTrafficReceiptAsync(instance, requestId, projectId, siteCode);
        if (receipt.Verified)
            return new MarketTrafficEvidence("processing", true, true, null, started, finished,
                receipt.Progress, receipt.WindowFrom, receipt.WindowTo, receipt.Notes, receipt.MissingWeeks);
        var problem = instance.ExitCode != 0
            ? $"调度器实例以退出码 {instance.ExitCode} 结束，且没有本请求的有效完成记录。"
            : receipt.Problem;
        return new MarketTrafficEvidence("processing", true, false, problem, started, finished,
            receipt.Progress, null, null, [], []);
    }

    // Evidence for a request that was not bound to an instance (a scheduled row). A settled instance that finished
    // after the request but holds no matching record cannot prove the request succeeded, so it is reported as failed.
    public async Task<MarketTrafficEvidence?> ReadMarketTrafficScheduleEvidenceAsync(string requestId, string projectId,
        string siteCode, DateTimeOffset requestedAt, CancellationToken ct)
    {
        var mapping = _target.MarketTraffic;
        if (mapping is null) return null;

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException) { return null; }

        if (instances.FirstOrDefault(i => !i.Settled) is { } active)
            return Open(active.Phase is "running" or "queued" ? "processing" : "pending",
                active.StartedAt is { } started ? Iso(started) : null, null);

        var newest = instances.Where(i => i.Settled && i.FinishedAt is not null)
            .OrderByDescending(i => i.FinishedAt!.Value).FirstOrDefault();
        if (newest is null || newest.FinishedAt!.Value < requestedAt) return null;

        var evidence = await ReadMarketTrafficEvidenceAsync(newest.Id, requestId, projectId, siteCode, ct);
        if (evidence.Verified || !evidence.Terminal) return evidence;
        return new MarketTrafficEvidence("processing", true, false,
            "最近的定时实例已结束，但其日志中没有本请求的完成记录，无法证明采集成功。",
            evidence.StartedAt, evidence.FinishedAt, null, null, null, [], []);
    }

    public string? MarketTrafficTaskId => _target.MarketTraffic?.TaskId;

    // ------------------------------------------------------------------ internals

    private static MarketTrafficLaunch BlockedLaunch(int statusCode, string blockCode, string reason) =>
        new(statusCode, blockCode, reason, null, [], [], null);

    private static MarketTrafficEvidence Open(string phase, string? startedAt, string? problem) =>
        new(phase, false, false, problem, startedAt, null, null, null, null, [], []);

    private MarketTrafficGate EvaluateMarketTraffic(GateSnapshot gate)
    {
        if (_target.Error is not null) return new MarketTrafficGate(false, "notConfigured", _target.Error);
        if (!_target.Enabled)
            return new MarketTrafficGate(false, "notConfigured", "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        if (_target.MarketTraffic is not { } mapping)
            return new MarketTrafficGate(false, "notConfigured",
                $"该目标上没有为市场流量配置调度任务（{SectionName}:Capabilities:{MarketTrafficCapability}）。");
        if (mapping.DisabledReason is { } problem) return new MarketTrafficGate(false, "notConfigured", problem);
        if (gate.BlockCode is not null) return new MarketTrafficGate(false, gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return new MarketTrafficGate(false, "timezoneUnverified", $"调度器运行时区未确认为 {BusinessTimeZone}。");
        if (!gate.Tasks.TryGetValue(mapping.TaskId, out var cron))
            return new MarketTrafficGate(false, "notConfigured", "已配置的市场流量调度任务在调度器任务列表中缺失，无法核对映射。");
        if (!string.Equals(cron.Command.Trim(), mapping.Tasks[0].ExpectedCommand.Trim(), StringComparison.Ordinal))
            return new MarketTrafficGate(false, "notConfigured", "已配置的市场流量调度任务命令与预期的不变命令不一致，无法核对映射。");
        if (cron.Status is 0 or 3)
            return new MarketTrafficGate(false, "activeRun", "市场流量调度任务正在运行或排队，未提交新的运行请求。");
        return new MarketTrafficGate(true, null, null);
    }

    private sealed record MarketTrafficReceipt(string? Progress, string? WindowFrom, string? WindowTo, string[] Notes,
        MarketTrafficWeek[] MissingWeeks, bool Verified, string? Problem)
    {
        public static MarketTrafficReceipt Missing(string problem) => new(null, null, null, [], [], false, problem);
    }

    private async Task<MarketTrafficReceipt> ReadMarketTrafficReceiptAsync(Instance instance, string requestId,
        string projectId, string siteCode)
    {
        if (!TrySplitLogPath(instance.LogPath, out var directory, out var file))
            return MarketTrafficReceipt.Missing("调度器实例没有可用的日志路径，无法用完成记录核对结果。");

        string log;
        try { log = await Client.ReadLogAsync(directory, file, CancellationToken.None); }
        catch (QinglongException) { return MarketTrafficReceipt.Missing("无法读取该调度器实例的日志，本次结果无法核对。"); }

        JsonElement? final = null;
        var matches = 0;
        foreach (var rawLine in log.Split('\n'))
        {
            var line = rawLine.TrimEnd('\r').Trim();
            if (line.Length == 0) continue;
            JsonElement entry;
            try
            {
                using var doc = JsonDocument.Parse(line);
                if (doc.RootElement.ValueKind != JsonValueKind.Object) continue;
                entry = doc.RootElement.Clone();
            }
            catch (JsonException) { continue; }

            if (!string.Equals(Str(entry, "event"), "marketTraffic.complete", StringComparison.Ordinal)) continue;
            if (!TryLong(entry, "schemaVersion", out var schema) || schema != 1) continue;
            if (!string.Equals(Str(entry, "capabilityKey"), MarketTrafficCapability, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "targetInstance"), _target.TargetInstance, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "requestId"), requestId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "projectId"), projectId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "siteCode"), siteCode, StringComparison.Ordinal)) continue;
            matches++;
            final = entry;
        }

        if (matches == 0)
            return MarketTrafficReceipt.Missing("调度器实例以退出码 0 结束，但日志中没有本请求的有效完成记录，结果未核实。");
        if (matches > 1)
            return MarketTrafficReceipt.Missing("调度器实例日志中出现了多条匹配的完成记录，结果未核实。");

        var record = final!.Value;
        var progress = FiniteProgress(record);

        if (!string.Equals(Str(record, "timezone"), BusinessTimeZone, StringComparison.Ordinal))
            return new MarketTrafficReceipt(progress, null, null, [], [], false,
                "完成记录未确认 Asia/Shanghai 业务时区，结果未核实。");

        var expected = TryLong(record, "expectedScopes", out var expectedScopes) ? expectedScopes : 0;
        var completed = TryLong(record, "completedScopes", out var completedScopes) ? completedScopes : 0;
        if (expected <= 0 || completed != expected)
            return new MarketTrafficReceipt(progress, null, null, [], [], false,
                $"完成记录报告 {completed} 个已完成范围、{expected} 个预期范围，结果未核实。");

        if (!record.TryGetProperty("errors", out var errors) || errors.ValueKind != JsonValueKind.Array)
            return new MarketTrafficReceipt(progress, null, null, [], [], false,
                "完成记录没有失败列表，结果未核实。");
        if (errors.GetArrayLength() > 0)
            return new MarketTrafficReceipt(progress, null, null, [], [], false,
                $"完成记录报告 {errors.GetArrayLength()} 个失败范围，结果未核实；详情保留在调度器日志中。");

        var persisted = TryLong(record, "weeksPersisted", out var weeksPersisted) ? weeksPersisted : 0;
        var emptyResult = record.TryGetProperty("emptyResult", out var empty) && empty.ValueKind == JsonValueKind.True;
        if (persisted < 1 && !emptyResult)
            return new MarketTrafficReceipt(progress, null, null, [], [], false,
                "完成记录既没有已写入的源数据周，也没有明确说明上游为空，结果未核实。");

        var from = Str(record, "resolvedWindowFrom");
        var to = Str(record, "resolvedWindowTo");
        string? windowFrom = null;
        string? windowTo = null;
        if (from is not null || to is not null)
        {
            if (!IsIsoDate(from) || !IsIsoDate(to) || string.CompareOrdinal(from, to) > 0)
                return new MarketTrafficReceipt(progress, null, null, [], [], false,
                    "完成记录中的源数据周范围不是有效的 ISO 日期区间，结果未核实。");
            windowFrom = from;
            windowTo = to;
        }

        var missing = new List<MarketTrafficWeek>();
        if (record.TryGetProperty("missingWeeks", out var missingWeeks) && missingWeeks.ValueKind == JsonValueKind.Array)
        {
            foreach (var week in missingWeeks.EnumerateArray())
            {
                var weekFrom = Str(week, "periodFrom");
                var weekTo = Str(week, "periodTo");
                if (IsIsoDate(weekFrom) && IsIsoDate(weekTo)) missing.Add(new MarketTrafficWeek(weekFrom!, weekTo!));
            }
        }

        var notes = new List<string>();
        if (record.TryGetProperty("notes", out var noteArray) && noteArray.ValueKind == JsonValueKind.Array)
            foreach (var note in noteArray.EnumerateArray())
                if (note.ValueKind == JsonValueKind.String && note.GetString() is { Length: > 0 and <= 120 } code)
                    notes.Add(code);
        if (missing.Count > 0) notes.Add("missingSourceWeeks");
        if (emptyResult) notes.Add("noUpstreamWeekPublished");
        if (notes.Count == 0) notes.Add("sourceWeeksPersisted");

        return new MarketTrafficReceipt(progress, windowFrom, windowTo, [.. notes], [.. missing], true, null);
    }


}
