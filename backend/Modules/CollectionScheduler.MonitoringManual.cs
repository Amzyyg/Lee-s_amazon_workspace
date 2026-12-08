using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

// Scope-aware manual ("collect now") capability shared by the monitoring modules.
//
// Each monitoring module owns TWO immutable local definitions, distinguished by ONE flag and nothing else, and runs
// the same collector code for both:
//   * the daily cron entry (keyword 09:00, competitor 09:10, Asia/Shanghai) creates the daily work of every active
//     configuration and then collects it;
//   * the manual entry of the same script (`--manual`) only consumes the pending channel=manual requests of the
//     scopes an operator explicitly submitted and never creates scheduled work, so a one-off refresh can never
//     collect another scope.
// The daily entry is NEVER launched here: it walks every configured scope. Only the manual entry is discovered by its
// exact immutable command in the scheduler's own task inventory, and nothing (task id, command, scope, date window)
// comes from the browser. This file adds no second scheduler, timer, queue or file store: the run state is
// ops.refresh_request, which is the only status source of the module.
public sealed partial class CollectionScheduler
{
    // The immutable facts of one monitoring module that this engine needs. Everything module specific is a constant
    // here and is shared with the collector (command shape) and with the API (capability key, completion event).
    public sealed record MonitoringManualSpec(string CapabilityKey, string Label, string ScheduleText,
        string ManualCommand, string ScheduledCommand, string Event, string FailedCode, string UnverifiedCode);

    public sealed record MonitoringGate(bool Pass, string? BlockCode, string? Reason, string? TaskId, string[] Warnings);

    public sealed record MonitoringLaunch(int StatusCode, string? BlockCode, string? Reason, long? InstanceId,
        string[] Warnings, string? TaskId);

    // Preparation of one dispatch: the caller persists these baseline instance ids in its request row before the single
    // run request, so a later reconciliation never has to guess which historical instance could belong to it.
    public sealed record MonitoringPreparation(int StatusCode, string? BlockCode, string? Reason,
        long[] BaselineInstanceIds, string[] Warnings, string? TaskId);

    // Narrow view of one request against the live scheduler. Terminal with Verified=false is a finished run whose
    // result could not be verified; Problem says exactly what was missing and ErrorCode is the recorded code.
    // NoInstanceObserved is true ONLY for authoritative proof that no instance of this request exists; ambiguous,
    // unreadable or bound-but-active evidence leaves it false so the caller keeps the request open.
    public sealed record MonitoringInspection(long? InstanceId, bool Terminal, bool Verified, string? ErrorCode,
        string? Problem, string? StartedAt, string? FinishedAt, string? Progress, string[] Notes, string[] Warnings,
        bool NoInstanceObserved);

    // ------------------------------------------------------------------ gate

    // Readiness of ONE immediate manual collection. The scope, the selection and the credential ring are validated by
    // the caller; this gate only answers whether the scheduler can be asked to start the manual entry exactly once:
    // the target is open, the runtime time zone is the business time zone, exactly one task carries the immutable
    // manual command, and no instance of either entry of the module is active or unknown.
    public async Task<MonitoringGate> CheckMonitoringManualAsync(MonitoringManualSpec spec, CancellationToken ct)
    {
        if (_target.Error is { } configurationError) return BlockedManual("notConfigured", configurationError);
        if (!_target.Enabled)
            return BlockedManual("notConfigured", "采集已被配置禁用（Collection:Target:Enabled 为 false）。");

        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException ex) { return BlockedManual("schedulerUnreachable", ex.SafeMessage); }
        if (gate.BlockCode is not null) return BlockedManual(gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return BlockedManual("timezoneUnverified", $"调度器运行时区未确认为 {BusinessTimeZone}。");

        var manual = Discover(gate, spec.ManualCommand);
        if (manual.Length == 0)
            return BlockedManual("notConfigured",
                "调度器任务列表中没有命令为 '" + spec.ManualCommand + "' 的手动" + spec.Label + "任务：无法派发一次性采集。");
        if (manual.Length > 1)
            return BlockedManual("notConfigured",
                $"调度器任务列表中有 {manual.Length} 个命令相同的手动{spec.Label}任务，无法确定唯一入口。");

        // Scheduling-disabled is NOT a blocker for the manual entry: this capability is started explicitly, and the
        // scheduler only refuses to run it by itself.
        var own = manual[0];
        if (own.Status is 0 or 3)
            return BlockedManual("activeRun", $"手动{spec.Label}任务正在运行或排队，未提交新的运行请求。");

        var warnings = new List<string>();
        try
        {
            var ownInstances = await Client.ListInstancesAsync(own.TaskId, ct);
            if (ownInstances.FirstOrDefault(i => !i.Settled) is not null)
                return BlockedManual("activeRun", $"手动{spec.Label}任务已有活动或未知状态的实例，未提交新的运行请求。");

            // The daily entry shares the same collector module, the same raw/core tables and the same execution lock,
            // so an active daily instance is a competing run even though it is a different scheduler task.
            var daily = Discover(gate, spec.ScheduledCommand);
            if (daily.Length == 0)
                warnings.Add($"调度器任务列表中没有每日{spec.Label}任务：{spec.ScheduleText} 自动采集不会发生，本次手动采集仍会执行。");
            if (daily.Length > 1)
                warnings.Add($"调度器任务列表中有 {daily.Length} 个命令相同的每日{spec.Label}任务：自动采集入口不唯一，本次手动采集仍会执行。");
            foreach (var task in daily)
            {
                if (task.Status is 0 or 3)
                    return BlockedManual("activeRun", $"每日{spec.Label}任务正在运行或排队（同一模块的采集互斥），未提交新的运行请求。");
                if (task.Disabled is true)
                    warnings.Add($"每日{spec.Label}任务在调度器中已停用：{spec.ScheduleText} 自动采集不会发生，本次手动采集仍会执行。");
                var dailyInstances = await Client.ListInstancesAsync(task.TaskId, ct);
                if (dailyInstances.FirstOrDefault(i => !i.Settled) is not null)
                    return BlockedManual("activeRun",
                        $"每日{spec.Label}任务已有活动或未知状态的实例（同一模块的采集互斥），未提交新的运行请求。");
            }
        }
        catch (QinglongException ex) { return BlockedManual("schedulerUnreachable", ex.SafeMessage); }

        return new MonitoringGate(true, null, null, own.TaskId, [.. warnings]);
    }

    // Preparation and dispatch are two steps so the caller can persist the baseline instance list in its request row
    // BEFORE the single run request: a row that already holds a durable baseline never has to guess later which of the
    // task's historical instances could belong to it.
    public async Task<MonitoringPreparation> PrepareMonitoringLaunchAsync(MonitoringManualSpec spec, MonitoringGate gate,
        CancellationToken ct)
    {
        if (!gate.Pass || gate.TaskId is null)
            return new(409, gate.BlockCode ?? "other", gate.Reason ?? "刷新被拒绝。", [], gate.Warnings, null);
        var taskId = gate.TaskId;

        IReadOnlyList<Instance> baseline;
        try { baseline = await Client.ListInstancesAsync(taskId, ct); }
        catch (QinglongException ex) { return new(409, "schedulerUnreachable", ex.SafeMessage, [], gate.Warnings, taskId); }
        if (baseline.FirstOrDefault(i => !i.Settled) is not null)
            return new(409, "activeRun", $"手动{spec.Label}任务已有活动或未知状态的实例，未提交新的运行请求。", [],
                gate.Warnings, taskId);

        return new(200, null, null, [.. baseline.Select(i => i.Id).OrderBy(id => id)], gate.Warnings, taskId);
    }

    // One run request only, against the baseline the caller already persisted. Deliberately not tied to the caller's
    // cancellation: the finite HttpClient timeout bounds these calls, so an aborted browser request leaves an accepted,
    // reconcilable request instead of a silent gap.
    public async Task<MonitoringLaunch> LaunchMonitoringManualAsync(MonitoringPreparation prepared, CancellationToken ct)
    {
        if (prepared.StatusCode != 200 || prepared.TaskId is null)
            return new(prepared.StatusCode, prepared.BlockCode, prepared.Reason, null, prepared.Warnings, prepared.TaskId);
        var taskId = prepared.TaskId;
        var baseline = prepared.BaselineInstanceIds;

        string? launchProblem = null;
        try { await Client.RunTaskAsync(taskId, CancellationToken.None); }
        catch (QinglongException ex) { launchProblem = ex.SafeMessage; }

        long? instanceId = null;
        var warnings = new List<string>(prepared.Warnings);
        try
        {
            var after = await Client.ListInstancesAsync(taskId, CancellationToken.None);
            var known = new HashSet<long>(baseline);
            var added = after.Where(i => !known.Contains(i.Id)).ToArray();
            if (added.Length == 1)
            {
                instanceId = added[0].Id;
                warnings.Add("已绑定派发后出现的唯一新调度实例。");
                if (launchProblem is not null)
                    warnings.Add("运行请求未被确认，但恰好出现一个可绑定的新实例；不会自动重试。");
            }
            else if (added.Length > 1)
                warnings.Add("该任务出现多个新实例，结果不确定；不会自动重试，也不再派发，直到核对完成。");
            else
                warnings.Add(launchProblem is null
                    ? "尚未看到本次派发对应的调度实例；请求保持 pending，状态查询会核对实际实例。"
                    : "运行请求未被确认且暂未见新实例；请求保持 pending，不会自动重试。");
        }
        catch (QinglongException)
        {
            warnings.Add("运行请求之后无法读取实例列表；结果未知，不会自动重试。");
        }

        InvalidateGate();
        return new MonitoringLaunch(200, null, null, instanceId, [.. warnings], taskId);
    }

    // ------------------------------------------------------------------ status

    // Absence of an instance is authoritative proof that this request never started only when the task itself reports
    // no instance at all, or when the full list was compared with a RECORDED baseline and nothing new appeared. An empty
    // baseline next to existing instances cannot prove that none of them belongs to this request.
    public static bool NoInstanceIsAuthoritative(int taskInstanceCount, int addedInstanceCount, int baselineCount) =>
        taskInstanceCount == 0 || (baselineCount > 0 && addedInstanceCount == 0);

    // Narrow reconciliation of ONE request with the live scheduler: binding the single instance that can belong to this
    // request, then reading the single final record that instance wrote. Returns null when the scheduler cannot be read
    // at all, so the caller keeps the local row instead of guessing. Multiple new instances, a missing bound instance,
    // an unsettled instance and an unreadable list are all reported as unknown evidence, never as absence.
    public async Task<MonitoringInspection?> InspectMonitoringRequestAsync(MonitoringManualSpec spec, string? taskId,
        long[] baselineInstanceIds, long? instanceId, string requestId, string projectId, string siteCode,
        DateTimeOffset requestedAt, CancellationToken ct)
    {
        if (_target.Error is not null || !_target.Enabled) return null;
        if (taskId is not { Length: > 0 } || !taskId.All(char.IsAsciiDigit)) return null;

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(taskId, ct); }
        catch (QinglongException) { return null; }

        var warnings = new List<string>();
        Instance instance;
        if (instanceId is null)
        {
            var known = new HashSet<long>(baselineInstanceIds);
            var added = instances.Where(i => !known.Contains(i.Id)).ToArray();
            var absent = NoInstanceIsAuthoritative(instances.Count, added.Length, baselineInstanceIds.Length);
            if (added.Length == 0)
                return new MonitoringInspection(null, false, false, null, null, null, null, null, [],
                    [absent
                        ? "调度器没有任何属于本请求的实例（任务无实例，或与已记录基线比对后无新实例）。"
                        : "本次派发对应的调度实例暂不可见，且现有实例无法归属本请求；状态保持未知。"], absent);
            if (added.Length > 1)
                return new MonitoringInspection(null, false, false, null, null, null, null, null, [],
                    ["该任务出现多个新实例，无法确定属于本请求；结果不确定，不会自动重试。"], false);
            var candidate = added[0];
            // Without a recorded baseline a single instance is only attributable to this request when it started at or
            // after the request: a historical instance can never become this request's run.
            if (baselineInstanceIds.Length == 0 && candidate.StartedAt is { } startedEarlier && startedEarlier < requestedAt)
                return new MonitoringInspection(null, false, false, null, null, null, null, null, [],
                    ["该任务现有的实例早于本请求的受理时间，不能证明属于本请求；状态保持未知。"], false);
            instance = candidate;
            instanceId = candidate.Id;
            warnings.Add("已绑定派发后出现的唯一新调度实例。");
        }
        else
        {
            var bound = instances.FirstOrDefault(i => i.Id == instanceId.Value);
            if (bound is null)
                return new MonitoringInspection(instanceId, false, false, null, null, null, null, null, [],
                    ["已绑定的调度实例暂不可见；状态保持未知。"], false);
            instance = bound;
        }

        var startedAt = instance.StartedAt is { } started ? Iso(started) : null;
        if (!instance.Settled)
            return new MonitoringInspection(instanceId, false, false, null, null, startedAt, null, null, [],
                [instance.Phase is "running" or "queued" ? "调度实例正在运行。" : "调度实例尚未开始。"], false);
        var finishedAt = Iso(instance.FinishedAt!.Value);
        if (instance.ExitCode != 0)
            return new MonitoringInspection(instanceId, true, false, spec.FailedCode,
                $"调度实例以退出码 {instance.ExitCode} 结束，采集失败。", startedAt, finishedAt, null, [], [.. warnings], false);

        var receipt = await ReadMonitoringReceiptAsync(spec, instance, instanceId.Value, requestId, projectId, siteCode,
            startedAt, finishedAt);
        return warnings.Count == 0 ? receipt : receipt with { Warnings = [.. warnings, .. receipt.Warnings] };
    }

    // ------------------------------------------------------------------ internals

    private static MonitoringGate BlockedManual(string blockCode, string reason) => new(false, blockCode, reason, null, []);

    private static CronTask[] Discover(GateSnapshot gate, string command) =>
        [.. gate.Tasks.Values
            .Where(task => string.Equals(task.Command.Trim(), command, StringComparison.Ordinal))
            .OrderBy(task => task.TaskId, StringComparer.Ordinal)];

    // The receipt identifies the request itself, so a record of another request, another scope or another deployment
    // can never close this one. targetInstance is not required: the monitoring runtime files have no instance identity
    // and the log is read from the exact bound instance anyway.
    private async Task<MonitoringInspection> ReadMonitoringReceiptAsync(MonitoringManualSpec spec, Instance instance,
        long instanceId, string requestId, string projectId, string siteCode, string? startedAt, string finishedAt)
    {
        if (!TrySplitLogPath(instance.LogPath, out var directory, out var file))
            return UnverifiedManual(instanceId, spec.UnverifiedCode,
                "调度器实例没有可用的日志路径，无法用完成记录核对结果。", startedAt, finishedAt);

        string log;
        try { log = await Client.ReadLogAsync(directory, file, CancellationToken.None); }
        catch (QinglongException)
        {
            return UnverifiedManual(instanceId, spec.UnverifiedCode, "无法读取该调度器实例的日志，本次结果无法核对。",
                startedAt, finishedAt);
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

            if (!string.Equals(Str(entry, "event"), spec.Event, StringComparison.Ordinal)) continue;
            if (!TryLong(entry, "schemaVersion", out var schema) || schema != 1) continue;
            if (!string.Equals(Str(entry, "capabilityKey"), spec.CapabilityKey, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "requestId"), requestId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "projectId"), projectId, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "siteCode"), siteCode, StringComparison.Ordinal)) continue;
            matches++;
            final = entry;
        }

        if (matches == 0)
            return UnverifiedManual(instanceId, spec.UnverifiedCode,
                "调度实例已结束，但日志中没有本请求的有效完成记录，结果未核实。", startedAt, finishedAt);
        if (matches > 1)
            return UnverifiedManual(instanceId, spec.UnverifiedCode,
                "调度实例日志中出现了多条匹配的完成记录，结果未核实。", startedAt, finishedAt);

        var record = final!.Value;
        var progress = FiniteProgress(record);
        if (!string.Equals(Str(record, "timezone"), BusinessTimeZone, StringComparison.Ordinal))
            return UnverifiedManual(instanceId, spec.UnverifiedCode,
                "完成记录未确认 Asia/Shanghai 业务时区，结果未核实。", startedAt, finishedAt, progress);

        var notes = new List<string>();
        if (record.TryGetProperty("notes", out var noteArray) && noteArray.ValueKind == JsonValueKind.Array)
            foreach (var note in noteArray.EnumerateArray())
                if (note.ValueKind == JsonValueKind.String && note.GetString() is { Length: > 0 and <= 120 } code)
                    notes.Add(code);

        var state = Str(record, "state");
        var errorCode = Str(record, "errorCode");
        if (string.Equals(state, "completed", StringComparison.Ordinal))
            return new MonitoringInspection(instanceId, true, true, null, null, startedAt, finishedAt, progress,
                [.. notes], [], false);

        var problem = string.Equals(state, "stopped", StringComparison.Ordinal)
            ? "采集在完成前因配置变更或停用被停止，结果不完整。"
            : $"完成记录报告状态 {state ?? "unknown"}，结果未核实。";
        return new MonitoringInspection(instanceId, true, false, errorCode ?? spec.UnverifiedCode, problem,
            startedAt, finishedAt, progress, [.. notes], [], false);
    }

    private static MonitoringInspection UnverifiedManual(long instanceId, string errorCode, string problem,
        string? startedAt, string? finishedAt, string? progress = null) =>
        new(instanceId, true, false, errorCode, problem, startedAt, finishedAt, progress, [], [], false);
}
