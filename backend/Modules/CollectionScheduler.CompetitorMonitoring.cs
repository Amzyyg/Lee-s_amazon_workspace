namespace Yfn.Workbench.Api.Modules;

// Competitor-monitoring capability of the shared collection seam. The manual engine itself lives in
// CollectionScheduler.MonitoringManual.cs (the same code the keyword monitor uses); only the immutable facts of this
// module are defined here.
//
// TWO immutable local definitions, distinguished by ONE flag and nothing else, and the same collector code runs both:
//   * daily cron entry `yfn_new/yfn_competitor_monitoring.py` (10 9 * * *, Asia/Shanghai) creates the daily snapshot
//     work of every active watchlist and then collects it;
//   * manual entry `yfn_new/yfn_competitor_monitoring.py --manual` only consumes the pending channel=manual requests of
//     the scopes that were explicitly submitted and never creates scheduled work.
// The daily entry is NEVER launched from here: it walks every configured scope.
public sealed partial class CollectionScheduler
{
    public const string CompetitorMonitoringCapability = "competitorMonitoring";
    public const string CompetitorMonitoringScheduledCommand = "yfn_new/yfn_competitor_monitoring.py";
    public const string CompetitorMonitoringManualCommand = "yfn_new/yfn_competitor_monitoring.py --manual";

    // The single final record the collector writes to its own instance log for one request. Only this record, read
    // from the exact bound instance, can prove what happened to a request.
    public const string CompetitorMonitoringEvent = "competitorMonitoring.complete";

    public static readonly MonitoringManualSpec CompetitorMonitoringSpec = new(
        CompetitorMonitoringCapability, "竞品监控", "09:10", CompetitorMonitoringManualCommand,
        CompetitorMonitoringScheduledCommand, CompetitorMonitoringEvent, "competitorCollectionFailed",
        "competitorNotVerified");

    public Task<MonitoringGate> CheckCompetitorManualAsync(CancellationToken ct) =>
        CheckMonitoringManualAsync(CompetitorMonitoringSpec, ct);

    public Task<MonitoringPreparation> PrepareCompetitorLaunchAsync(MonitoringGate gate, CancellationToken ct) =>
        PrepareMonitoringLaunchAsync(CompetitorMonitoringSpec, gate, ct);

    public Task<MonitoringLaunch> LaunchCompetitorManualAsync(MonitoringPreparation prepared, CancellationToken ct) =>
        LaunchMonitoringManualAsync(prepared, ct);

    public Task<MonitoringInspection?> InspectCompetitorRequestAsync(string? taskId, long[] baselineInstanceIds,
        long? instanceId, string requestId, string projectId, string siteCode, DateTimeOffset requestedAt,
        CancellationToken ct) =>
        InspectMonitoringRequestAsync(CompetitorMonitoringSpec, taskId, baselineInstanceIds, instanceId, requestId,
            projectId, siteCode, requestedAt, ct);
}
