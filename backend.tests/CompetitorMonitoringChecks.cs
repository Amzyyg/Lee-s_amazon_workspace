using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the competitor-monitoring module: the two immutable entry commands of the manual pattern, the
// refusal ladder of an immediate manual snapshot, the watchlist normalization and the card status rule. No database,
// network, scheduler or provider call.
public static class CompetitorMonitoringChecks
{
    public static void Run(Action<bool, string> assert)
    {
        // TWO local definitions of ONE collector file, distinguished by the single flag; the daily entry is never used
        // for a manual request because it walks every configured watchlist.
        assert(CollectionScheduler.CompetitorMonitoringScheduledCommand == "yfn_new/yfn_competitor_monitoring.py",
            "The daily competitor command is the unchanged 09:10 cron entry");
        assert(CollectionScheduler.CompetitorMonitoringManualCommand == "yfn_new/yfn_competitor_monitoring.py --manual",
            "The manual competitor command is the same script with one immutable flag");
        assert(CollectionScheduler.CompetitorMonitoringManualCommand.StartsWith(
                CollectionScheduler.CompetitorMonitoringScheduledCommand + " ", StringComparison.Ordinal),
            "The manual entry reuses the daily script instead of a second collector");
        assert(CollectionScheduler.CompetitorMonitoringCapability == CompetitorMonitoringQueries.ModuleKey,
            "The scheduler capability and the request module key are one identity");
        assert(CollectionScheduler.CompetitorMonitoringEvent == "competitorMonitoring.complete",
            "The completion record of one request has one documented event name");

        // Refusal ladder: an empty watchlist, no enabled target, no usable credential and an open run each refuse
        // BEFORE the scheduler gate, the request row and any billable provider call; the order is the applied order.
        var asin = "B012345678";
        var empty = new CompetitorMonitoringQueries.Configuration("prj_1", "DE", [], null);
        var allDisabled = new CompetitorMonitoringQueries.Configuration("prj_1", "DE",
            [new CompetitorMonitoringQueries.Item(asin, false)], null);
        var enabled = new CompetitorMonitoringQueries.Configuration("prj_1", "DE",
            [new CompetitorMonitoringQueries.Item(asin, true)], null);

        assert(CompetitorMonitoringQueries.RefreshRefusal(empty, true, false)?.Code == "noConfiguration",
            "An empty watchlist is refused before any provider call");
        assert(CompetitorMonitoringQueries.RefreshRefusal(allDisabled, true, false)?.Code == "noEnabledTargets",
            "A watchlist without an enabled target is refused: no paid call for a disabled card");
        assert(CompetitorMonitoringQueries.RefreshRefusal(enabled, false, false)?.Code == "credentialsMissing",
            "Both provider rings without a usable key refuse the refresh");
        assert(CompetitorMonitoringQueries.RefreshRefusal(enabled, true, true)?.Code == "activeRun",
            "An open run of this scope and module refuses a second start");
        assert(CompetitorMonitoringQueries.RefreshRefusal(enabled, true, false) is null,
            "Only a configured, enabled, keyed and idle scope may be dispatched");
        assert(CompetitorMonitoringQueries.RefreshRefusal(empty, false, true)?.Code == "noConfiguration",
            "The ladder is applied in order: the watchlist is checked before the credential ring and the open run");

        // Watchlist normalization: ASINs are uppercase and ten alphanumerics, a duplicate is refused (its stored
        // position would be ambiguous) and an omitted enabled flag means OFF, never an implicit paid collection.
        var normalized = CompetitorMonitoringQueries.Normalize(new(
            [new(" b012345678 ", null), new("B0ABCDEFGH", true)]));
        assert(normalized.SequenceEqual([new CompetitorMonitoringQueries.Item(asin, false),
                new CompetitorMonitoringQueries.Item("B0ABCDEFGH", true)]),
            "ASINs are normalized and an omitted enabled flag stays false");
        var rejected = 0;
        foreach (var body in new[]
                 {
                     new CompetitorMonitoringQueries.ConfigurationWrite([new("SHORT", true)]),
                     new CompetitorMonitoringQueries.ConfigurationWrite([new("B012345678", true), new("b012345678", true)]),
                     new CompetitorMonitoringQueries.ConfigurationWrite([new(" ", true)]),
                 })
        {
            try
            {
                CompetitorMonitoringQueries.Normalize(body);
            }
            catch (ArgumentException)
            {
                rejected++;
            }
        }
        assert(rejected == 3, "Invalid, repeated and empty ASINs are refused instead of merged");

        // A stored snapshot is shown for the requested day only while the target is enabled or the day is not today;
        // a disabled or not yet collected target carries no daily metric at all.
        var today = new DateOnly(2026, 10, 30);
        assert(CompetitorMonitoringQueries.CardStatus(true, true, today, today) == "available",
            "An enabled target with a stored snapshot shows today's card");
        assert(CompetitorMonitoringQueries.CardStatus(false, true, today, today) == "noData",
            "An enabled target without a snapshot is honestly empty");
        assert(CompetitorMonitoringQueries.CardStatus(false, false, today, today) == "disabled",
            "A disabled target is never presented as collected");
        assert(CompetitorMonitoringQueries.CardStatus(true, false, today, today) == "disabled",
            "A disabled target shows nothing for today even when a row was collected earlier today");
        assert(CompetitorMonitoringQueries.CardStatus(true, false, today.AddDays(-1), today) == "available",
            "A saved past day of a now disabled target stays readable");

        // The bounded non-start policy is shared with the keyword monitor, so both modules close a never-started
        // request identically: only pending, unstarted, unbound and authoritatively absent rows qualify.
        var requestedAt = new DateTimeOffset(2026, 10, 30, 1, 0, 0, TimeSpan.Zero);
        var unstarted = new RequestRecord
        {
            RequestId = "cmq_unstarted", ProjectId = "prj_1", SiteCode = "DE", ModuleKey = "competitorMonitoring",
            Channel = "manual", State = "pending", RequestedAt = requestedAt, RequestedWeeks = 1,
        };
        assert(MonitoringManualRuns.CanCloseAsNeverStarted(unstarted, true, TimeSpan.FromMinutes(16)),
            "A pending competitor request with authoritative absence may be closed after the grace");
        assert(!MonitoringManualRuns.CanCloseAsNeverStarted(unstarted, false, TimeSpan.FromHours(6)),
            "Ambiguous evidence keeps an unbound competitor request open");
    }
}
