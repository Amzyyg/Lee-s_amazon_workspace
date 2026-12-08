namespace Yfn.Workbench.Api.Modules;

// Keyword-monitoring capability of the shared collection seam. The manual engine itself lives in
// CollectionScheduler.MonitoringManual.cs, which is the same code the competitor monitor uses; only the immutable
// facts of this module are defined here.
//
// TWO immutable local definitions, distinguished by ONE flag and nothing else. The same collector code runs both:
//   * daily cron entry `yfn_new/yfn_keyword_monitoring.py` (0 9 * * *, Asia/Shanghai) creates the daily work of every
//     active configuration and then collects it;
//   * manual entry `yfn_new/yfn_keyword_monitoring.py --manual` only consumes the pending channel=manual requests of
//     the scopes that were explicitly submitted and never creates scheduled work, so a one-off refresh can never
//     collect another scope.
// The daily entry is NEVER launched here: it walks every configured scope.
public sealed partial class CollectionScheduler
{
    public const string KeywordMonitoringCapability = "keywordMonitoring";
    public const string KeywordMonitoringScheduledCommand = "yfn_new/yfn_keyword_monitoring.py";
    public const string KeywordMonitoringManualCommand = "yfn_new/yfn_keyword_monitoring.py --manual";

    // The single final record the collector writes to its own instance log for one request. Only this record, read
    // from the exact bound instance, can prove what happened to a request.
    public const string KeywordMonitoringEvent = "keywordMonitoring.complete";

    public static readonly MonitoringManualSpec KeywordMonitoringSpec = new(
        KeywordMonitoringCapability, "关键词监控", "09:00", KeywordMonitoringManualCommand,
        KeywordMonitoringScheduledCommand, KeywordMonitoringEvent, "keywordCollectionFailed", "keywordNotVerified");

    public Task<MonitoringGate> CheckKeywordManualAsync(CancellationToken ct) =>
        CheckMonitoringManualAsync(KeywordMonitoringSpec, ct);

    public Task<MonitoringPreparation> PrepareKeywordLaunchAsync(MonitoringGate gate, CancellationToken ct) =>
        PrepareMonitoringLaunchAsync(KeywordMonitoringSpec, gate, ct);

    public Task<MonitoringLaunch> LaunchKeywordManualAsync(MonitoringPreparation prepared, CancellationToken ct) =>
        LaunchMonitoringManualAsync(prepared, ct);

    public Task<MonitoringInspection?> InspectKeywordRequestAsync(string? taskId, long[] baselineInstanceIds,
        long? instanceId, string requestId, string projectId, string siteCode, DateTimeOffset requestedAt,
        CancellationToken ct) =>
        InspectMonitoringRequestAsync(KeywordMonitoringSpec, taskId, baselineInstanceIds, instanceId, requestId,
            projectId, siteCode, requestedAt, ct);
}
