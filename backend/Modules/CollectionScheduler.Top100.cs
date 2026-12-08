using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

// Scope-aware Top100 capability of the same collection seam.
//
// It adds one optional mapping (`Collection:Target:Capabilities:top100`) and reuses the single Qinglong transport,
// gate and token cache of CollectionScheduler: no second scheduler, timer, queue or file store is created. The run
// state lives in ops.refresh_request (+ ops.top100_run), which is the only status source of the module, and the
// daily 09:00 Asia/Shanghai schedule is the cron of that mapped task, not a timer in this process.
//
// The .NET layer verifies the task identity, the exact command and the Asia/Shanghai runtime timezone, submits one
// run request and binds the single new instance. The terminal state is derived only from that instance finishing
// plus exactly one matching `top100.complete` record in its log; unknown stays unknown.
public sealed partial class CollectionScheduler
{
    public const string Top100Capability = "top100";
    // TWO immutable local definitions, distinguished by ONE flag and nothing else. The same collector code runs both:
    // a manual pass consumes only the pending manual queue and never creates scheduled work; the scheduled pass creates
    // the due daily work of every active configuration and then processes every pending scope.
    public const string Top100Command = "yfn_new/yfn_top100.py --capability top100";
    public const string Top100ScheduledCommand = "yfn_new/yfn_top100.py --capability top100 --scheduled";

    public sealed record Top100Gate(bool Pass, string? BlockCode, string? Reason);

    // Read-only schedule readiness of ONE scope: the mapped daily task, its cron/time zone and the scheduler's runtime
    // time zone, exactly as the scheduler reports them. Nothing is dispatched, started or edited.
    public sealed record Top100ScheduleReadiness(bool Ready, string? BlockCode, string? Reason, string? TaskId,
        string? TaskName, string? Cron, string? TaskTimeZone, string? RuntimeTimeZone, string? ScheduleKind);

    public sealed record Top100Launch(int StatusCode, string? BlockCode, string? Reason, long? InstanceId,
        long[] BaselineInstanceIds, string[] Warnings, string? TaskId);

    // Phase is 'pending' or 'processing' while the run is open; Terminal with Verified=false is a failed run whose
    // Problem explains exactly what could not be verified. Stopped is the cooperative stop the collector itself
    // recorded, so it is never confused with a failure.
    public sealed record Top100Evidence(string Phase, bool Terminal, bool Verified, bool Stopped, string? Problem,
        string? StartedAt, string? FinishedAt, string? Progress, long? ProductCount, string? SnapshotId, string[] Notes);

    public async Task<Top100Gate> CheckTop100Async(CancellationToken ct)
    {
        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return new Top100Gate(false, "schedulerUnreachable", ex.SafeMessage); }
        return EvaluateTop100(gate);
    }

    // GET-readiness only: a read-only scheduler snapshot. A scope whose credentials and provider are fine must not be
    // presented as "schedule ready" when the daily task is not mapped, its command drifted or the runtime time zone is
    // not Asia/Shanghai, so the same live facts the dispatch gate uses are reported here as one explicit reason.
    //
    // The DAILY entry is a SEPARATE task (`--capability top100 --scheduled`, cron 0 9 * * *, Asia/Shanghai). The
    // configured mapping is the MANUAL dispatch task, so it can never prove the daily schedule works: readiness looks
    // the daily task up in the scheduler's own task inventory by its exact immutable command, never by creating,
    // changing or running anything. Exactly one matching task must exist, it must carry the documented cron, it must
    // not be disabled, and Asia/Shanghai must be confirmed by the task and/or the runtime.
    public async Task<Top100ScheduleReadiness> ReadTop100ScheduleReadinessAsync(CancellationToken ct)
    {
        if (_target.Error is { } configurationError) return NotReady("notConfigured", configurationError);
        if (!_target.Enabled)
            return NotReady("notConfigured", "采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        var mapping = _target.Top100;
        if (mapping?.DisabledReason is { } mappingProblem) return NotReady("notConfigured", mappingProblem);

        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return NotReady("schedulerUnreachable", ex.SafeMessage); }
        if (gate.BlockCode is not null) return NotReady(gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");

        var daily = gate.Tasks.Values
            .Where(task => string.Equals(task.Command.Trim(), Top100ScheduledCommand, StringComparison.Ordinal))
            .OrderBy(task => task.TaskId, StringComparer.Ordinal)
            .ToArray();
        if (daily.Length == 0)
            return NotReady("notConfigured",
                "调度器任务列表中没有命令为 '" + Top100ScheduledCommand + "' 的每日 Top100 任务：每日更新未生效。");
        if (daily.Length > 1)
            return NotReady("notConfigured",
                $"调度器任务列表中有 {daily.Length} 个命令相同的每日 Top100 任务，无法确定唯一入口：每日更新未生效。");

        var task = daily[0];
        if (task.Disabled is true)
            return NotReady("notConfigured", "每日 Top100 任务在调度器中已停用（isDisabled=true）：每日更新未生效。");
        var schedule = task.Schedule?.Trim();
        if (!string.Equals(schedule, DailyScheduleCron, StringComparison.Ordinal))
            return NotReady("notConfigured",
                $"每日 Top100 任务的 cron 为 '{schedule ?? "（未返回）"}'，不是 {BusinessTimeZone} 的 '{DailyScheduleCron}'：每日更新未生效。");
        // A task may state its own time zone; when it does it must be the business time zone. The runtime zone is the
        // fallback the cron is interpreted in.
        if (task.TimeZone is { Length: > 0 } taskZone && !string.Equals(taskZone, BusinessTimeZone, StringComparison.Ordinal))
            return NotReady("timezoneUnverified", $"每日 Top100 任务的时区为 {taskZone}，未确认为 {BusinessTimeZone}。");
        if (task.TimeZone is not { Length: > 0 } && !string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return NotReady("timezoneUnverified",
                $"调度器运行时区未确认为 {BusinessTimeZone}，无法确认每日 09:00 的实际执行时区。");

        return new Top100ScheduleReadiness(true, null, null, task.TaskId, task.Name, schedule,
            task.TimeZone ?? gate.Timezone, gate.Timezone, "daily09AsiaShanghai");
    }

    // The documented daily schedule: 09:00 every day in the business time zone.
    public const string DailyScheduleCron = "0 9 * * *";

    private Top100ScheduleReadiness NotReady(string blockCode, string reason)
    {
        var mapping = _target.Top100;
        return new Top100ScheduleReadiness(false, blockCode, reason, mapping?.TaskId, null, null, null, null,
            "daily09AsiaShanghai");
    }

    // Dispatch sequence of this capability: gate first (no remote side effect), then the baseline instance list, then
    // one run request. The caller has already validated the configuration, the provider contract and the credential
    // ring and has written its pending request row, so an aborted HTTP call leaves a reconcilable record.
    public async Task<Top100Launch> LaunchTop100Async(CancellationToken ct)
    {
        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return BlockedTop100(409, "schedulerUnreachable", ex.SafeMessage); }

        var evaluation = EvaluateTop100(gate);
        if (!evaluation.Pass) return BlockedTop100(409, evaluation.BlockCode ?? "other", evaluation.Reason ?? "刷新被拒绝。");
        var mapping = _target.Top100!;

        IReadOnlyList<Instance> baseline;
        try { baseline = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException ex) { return BlockedTop100(409, "schedulerUnreachable", ex.SafeMessage); }
        if (baseline.FirstOrDefault(i => !i.Settled) is { })
            return BlockedTop100(409, "activeRun", "Top100 调度任务已有活动或未知状态的实例，未提交新的运行请求。");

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
        return new Top100Launch(200, null, null, instanceId, ids, [.. warnings], mapping.TaskId);
    }

    // Evidence of one bound instance for exactly one Top100 run: terminal state plus the single matching receipt.
    public async Task<Top100Evidence> ReadTop100EvidenceAsync(long instanceId, string runId, string requestId,
        string projectId, string siteCode, CancellationToken ct)
    {
        var mapping = _target.Top100;
        if (mapping is null)
            return OpenTop100(null, "该目标上没有配置 Top100 调度任务，无法核对运行结果。");

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException) { return OpenTop100(null, "调度器实例列表暂时无法读取，运行状态保持未知。"); }

        var instance = instances.FirstOrDefault(i => i.Id == instanceId);
        if (instance is null) return OpenTop100(null, "绑定的调度器实例暂不可见，运行状态保持未知。");

        var started = instance.StartedAt is { } moment ? Iso(moment) : null;
        if (!instance.Settled)
            return OpenTop100(started, null, instance.Phase is "running" or "queued" ? "processing" : "pending");

        return await ReadTop100ReceiptAsync(instance, runId, requestId, projectId, siteCode, started);
    }

    // Evidence for a request that was not bound to an instance (a scheduled row). A settled instance that finished
    // after the request but holds no matching record cannot prove the request succeeded.
    public async Task<Top100Evidence?> ReadTop100ScheduleEvidenceAsync(string runId, string requestId, string projectId,
        string siteCode, DateTimeOffset requestedAt, CancellationToken ct)
    {
        var mapping = _target.Top100;
        if (mapping is null) return null;

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException) { return null; }

        if (instances.FirstOrDefault(i => !i.Settled) is { } active)
            return OpenTop100(active.StartedAt is { } started ? Iso(started) : null, null,
                active.Phase is "running" or "queued" ? "processing" : "pending");

        var newest = instances.Where(i => i.Settled && i.FinishedAt is not null)
            .OrderByDescending(i => i.FinishedAt!.Value).FirstOrDefault();
        if (newest is null || newest.FinishedAt!.Value < requestedAt) return null;

        var startedAt = newest.StartedAt is { } start ? Iso(start) : null;
        var evidence = await ReadTop100ReceiptAsync(newest, runId, requestId, projectId, siteCode, startedAt);
        // A verified or stopped record proves this request; an open one stays open; anything else is a failure of a
        // scheduled request that no record claims.
        if (evidence.Verified || evidence.Stopped || !evidence.Terminal) return evidence;
        return evidence with
        {
            Problem = "最近的定时实例已结束，但其日志中没有本请求的完成记录，无法证明采集成功。",
        };
    }

    public string? Top100TaskId => _target.Top100?.TaskId;

    // ------------------------------------------------------------------ internals

    private static Top100Launch BlockedTop100(int statusCode, string blockCode, string reason) =>
        new(statusCode, blockCode, reason, null, [], [], null);

    private static Top100Evidence OpenTop100(string? startedAt, string? problem, string phase = "pending") =>
        new(phase, false, false, false, problem, startedAt, null, null, null, null, []);

    private Top100Gate EvaluateTop100(GateSnapshot gate)
    {
        if (_target.Error is not null) return new Top100Gate(false, "notConfigured", _target.Error);
        if (!_target.Enabled)
            return new Top100Gate(false, "notConfigured", "采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        if (_target.Top100 is not { } mapping)
            return new Top100Gate(false, "notConfigured",
                $"该目标上没有为 Top100 配置调度任务（{SectionName}:Capabilities:{Top100Capability}）。");
        if (mapping.DisabledReason is { } problem) return new Top100Gate(false, "notConfigured", problem);
        if (gate.BlockCode is not null) return new Top100Gate(false, gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return new Top100Gate(false, "timezoneUnverified", $"调度器运行时区未确认为 {BusinessTimeZone}。");
        if (!gate.Tasks.TryGetValue(mapping.TaskId, out var cron))
            return new Top100Gate(false, "notConfigured", "已配置的 Top100 调度任务在调度器任务列表中缺失，无法核对映射。");
        if (!string.Equals(cron.Command.Trim(), mapping.Tasks[0].ExpectedCommand.Trim(), StringComparison.Ordinal))
            return new Top100Gate(false, "notConfigured", "已配置的 Top100 调度任务命令与预期的不变命令不一致，无法核对映射。");
        if (cron.Status is 0 or 3)
            return new Top100Gate(false, "activeRun", "Top100 调度任务正在运行或排队，未提交新的运行请求。");
        return new Top100Gate(true, null, null);
    }

    private async Task<Top100Evidence> ReadTop100ReceiptAsync(Instance instance, string runId, string requestId,
        string projectId, string siteCode, string? startedAt)
    {
        var finished = Iso(instance.FinishedAt!.Value);
        if (!TrySplitLogPath(instance.LogPath, out var directory, out var file))
            return new Top100Evidence("processing", true, false, false,
                "调度器实例没有可用的日志路径，无法用完成记录核对结果。", startedAt, finished, null, null, null, []);

        string log;
        try { log = await Client.ReadLogAsync(directory, file, CancellationToken.None); }
        catch (QinglongException)
        {
            return new Top100Evidence("processing", true, false, false,
                "无法读取该调度器实例的日志，本次结果无法核对。", startedAt, finished, null, null, null, []);
        }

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

            if (!string.Equals(Str(entry, "event"), "top100.complete", StringComparison.Ordinal)) continue;
            if (!TryLong(entry, "schemaVersion", out var schema) || schema != 1) continue;
            if (!string.Equals(Str(entry, "capabilityKey"), Top100Capability, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "targetInstance"), _target.TargetInstance, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "runId"), runId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "requestId"), requestId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "projectId"), projectId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "siteCode"), siteCode, StringComparison.Ordinal)) continue;
            matches++;
            final = entry;
        }

        if (matches == 0)
            return new Top100Evidence("processing", true, false, false,
                "调度器实例已结束，但日志中没有本请求的有效完成记录，结果未核实。", startedAt, finished, null, null, null, []);
        if (matches > 1)
            return new Top100Evidence("processing", true, false, false,
                "调度器实例日志中出现了多条匹配的完成记录，结果未核实。", startedAt, finished, null, null, null, []);

        var record = final!.Value;
        var progress = FiniteProgress(record);
        if (!string.Equals(Str(record, "timezone"), BusinessTimeZone, StringComparison.Ordinal))
            return new Top100Evidence("processing", true, false, false,
                "完成记录未确认 Asia/Shanghai 业务时区，结果未核实。", startedAt, finished, progress, null, null, []);

        var notes = new List<string>();
        if (record.TryGetProperty("notes", out var noteArray) && noteArray.ValueKind == JsonValueKind.Array)
            foreach (var note in noteArray.EnumerateArray())
                if (note.ValueKind == JsonValueKind.String && note.GetString() is { Length: > 0 and <= 120 } code)
                    notes.Add(code);

        var stopped = record.TryGetProperty("stopped", out var stoppedValue) && stoppedValue.ValueKind == JsonValueKind.True;
        if (stopped)
            return new Top100Evidence("processing", true, false, true,
                Str(record, "stopReason") ?? "采集已按要求停止。", startedAt, finished, progress, null, null, [.. notes]);

        var status = Str(record, "status");
        if (!string.Equals(status, "succeeded", StringComparison.Ordinal))
            return new Top100Evidence("processing", true, false, false,
                Str(record, "error") ?? $"完成记录报告状态 {status ?? "unknown"}，结果未核实。",
                startedAt, finished, progress, null, null, [.. notes]);

        var snapshotId = Str(record, "snapshotId");
        if (snapshotId is not { Length: > 0 and <= 80 })
            return new Top100Evidence("processing", true, false, false,
                "完成记录没有有效的快照标识，结果未核实。", startedAt, finished, progress, null, null, [.. notes]);
        var count = TryLong(record, "productCount", out var productCount) ? productCount : -1;
        if (count < 0)
            return new Top100Evidence("processing", true, false, false,
                "完成记录没有有效的产品数量，结果未核实。", startedAt, finished, progress, null, null, [.. notes]);
        if (notes.Count == 0) notes.Add("snapshotPublished");

        return new Top100Evidence("processing", true, true, false, null, startedAt, finished, progress, count,
            snapshotId, [.. notes]);
    }
}
