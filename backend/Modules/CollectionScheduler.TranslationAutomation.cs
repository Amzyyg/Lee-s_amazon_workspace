namespace Yfn.Workbench.Api.Modules;

// Live readiness of the translation automation schedule, and the manual dispatch of its EXISTING fixed task.
public sealed record TranslationScheduleView(bool Configured, bool Enabled, string? Cron, string? Reason);

public sealed record TranslationDispatchOutcome(bool Accepted, bool AlreadyRunning, string? RequestId,
    int StatusCode, string? Code, string? Reason)
{
    public static TranslationDispatchOutcome Blocked(int statusCode, string code, string reason) =>
        new(false, false, null, statusCode, code, reason);

    public static TranslationDispatchOutcome Active() => new(false, true, null, 200, null, null);

    public static TranslationDispatchOutcome Dispatched(string requestId) => new(true, false, requestId, 200, null, null);
}

// One optional capability of the shared collection seam: the background translation worker.
//
// It has its own immutable command and its own cron expression, and it is verified against the LIVE scheduler before it
// is reported as scheduled or dispatched: a configured file alone is never claimed as active. The manual endpoint
// dispatches that same mapped task, never creates or edits a cron entry, and never retries an unknown dispatch outcome.
// No other capability's behaviour, command, receipt or gate changes.
public sealed partial class CollectionScheduler
{
    public const string TranslationAutomationCapability = "translationAutomation";
    public const string TranslationAutomationCommand = "yfn_new/yfn_translation.py";
    public const string TranslationAutomationCron = "*/10 * * * *";

    public async Task<TranslationScheduleView> ReadTranslationAutomationScheduleAsync(CancellationToken ct)
    {
        var mapping = _target.TranslationAutomation;
        if (_target.Error is not null) return new TranslationScheduleView(false, false, null, _target.Error);
        if (!_target.Enabled)
            return new TranslationScheduleView(false, false, null,
                "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false），翻译自动化调度不可用。");
        if (mapping is null)
            return new TranslationScheduleView(false, false, null, "该目标上没有为翻译自动化配置调度任务。");
        if (mapping.DisabledReason is { } disabled) return new TranslationScheduleView(false, false, null, disabled);

        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException error) { return new TranslationScheduleView(true, false, null, error.SafeMessage); }
        if (gate.BlockCode is not null)
            return new TranslationScheduleView(true, false, null, gate.Reason ?? "无法获取调度器快照。");

        var verification = VerifyTranslationTask(mapping, gate, out var task);
        if (verification is not null) return verification;
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return new TranslationScheduleView(true, false, task!.Schedule,
                $"调度器运行时区未确认为 {BusinessTimeZone}，cron 的实际触发时间无法核对，不报告为已启用。");
        // Enabled mirrors ONLY the live cron flag (`isDisabled`). A running/queued instance (status 0 or 3) does not
        // disable the schedule: the cron stays enabled and the busy state is reported as the reason.
        var busy = task!.Status is 0 or 3;
        return new TranslationScheduleView(true, task.Disabled != true, task.Schedule,
            task.Disabled == true ? "调度任务在青龙中被停用，不会按 cron 自动运行。"
            : busy ? "调度任务正在运行或排队；cron 仍处于启用状态。"
            : null);
    }

    // Dispatches the existing mapped task once. A non-settled existing instance means the same fixed command is already
    // running (scheduled or manual), so a second start is refused as alreadyRunning instead of queueing a duplicate pass.
    public async Task<TranslationDispatchOutcome> DispatchTranslationRunAsync(CancellationToken ct)
    {
        var mapping = _target.TranslationAutomation;
        if (_target.Error is not null) return TranslationDispatchOutcome.Blocked(409, "notConfigured", _target.Error);
        if (!_target.Enabled)
            return TranslationDispatchOutcome.Blocked(409, "notConfigured",
                "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false），翻译自动化调度不可用。");
        if (mapping is null)
            return TranslationDispatchOutcome.Blocked(409, "notConfigured", "该目标上没有为翻译自动化配置调度任务。");
        if (mapping.DisabledReason is { } disabled)
            return TranslationDispatchOutcome.Blocked(409, "notConfigured", disabled);

        GateSnapshot gate;
        try { gate = await BuildGateAsync(ct); }
        catch (QinglongException error) { return TranslationDispatchOutcome.Blocked(503, "schedulerUnreachable", error.SafeMessage); }
        if (gate.BlockCode is not null)
            return TranslationDispatchOutcome.Blocked(503, gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");

        var verification = VerifyTranslationTask(mapping, gate, out _);
        if (verification is not null)
            return TranslationDispatchOutcome.Blocked(409, "notConfigured", verification.Reason ?? "调度任务映射无法核对。");
        // The same live timezone gate the schedule view reports: a cron in another runtime time zone would start a paid
        // pass at the wrong local time, so it is refused instead of dispatched.
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return TranslationDispatchOutcome.Blocked(409, "notConfigured",
                $"调度器运行时区未确认为 {BusinessTimeZone}，不派发翻译任务。");

        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(mapping.TaskId, ct); }
        catch (QinglongException error) { return TranslationDispatchOutcome.Blocked(503, "schedulerUnreachable", error.SafeMessage); }
        if (instances.FirstOrDefault(instance => !instance.Settled) is not null)
            return TranslationDispatchOutcome.Active();

        // Deliberately not tied to the caller's cancellation and never retried: an aborted or unknown dispatch leaves the
        // outcome unknown rather than submitting a second paid pass.
        try { await Client.RunTaskAsync(mapping.TaskId, CancellationToken.None); }
        catch (QinglongException error)
        {
            return TranslationDispatchOutcome.Blocked(503, "dispatchUnconfirmed",
                error.SafeMessage + " 本次不会自动重试。");
        }
        return TranslationDispatchOutcome.Dispatched("tran_" + Guid.NewGuid().ToString("N"));
    }

    // The exact mapped task must still exist in the live scheduler with its immutable command and the expected cron.
    private static TranslationScheduleView? VerifyTranslationTask(ResolvedMapping mapping, GateSnapshot gate,
        out CronTask? task)
    {
        task = null;
        if (!gate.Tasks.TryGetValue(mapping.TaskId, out var live))
            return new TranslationScheduleView(false, false, null,
                "已配置的翻译自动化调度任务在调度器任务列表中缺失，无法与运行中的调度器核对映射。");
        if (!string.Equals(live.Command.Trim(), mapping.Tasks[0].ExpectedCommand.Trim(), StringComparison.Ordinal))
            return new TranslationScheduleView(false, false, null,
                "已配置的翻译自动化任务命令与调度器中的实际命令不一致。");
        if (!string.Equals((live.Schedule ?? "").Trim(), TranslationAutomationCron, StringComparison.Ordinal))
            return new TranslationScheduleView(true, false, live.Schedule,
                $"调度任务的实际 cron 为 '{live.Schedule ?? ""}'，不是预期的 '{TranslationAutomationCron}'。");
        task = live;
        return null;
    }
}
