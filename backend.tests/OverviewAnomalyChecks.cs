using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Focused offline checks for the Overview anomalies backend (docs/overview-anomalies.md). No network, no database: the
// read layer is exercised only through its pure inputs and pure aggregation helpers, and the last check serialises a
// clearly synthetic response with the same System.Text.Json web defaults the minimal API endpoint uses.
public static class OverviewAnomalyChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var end = new DateOnly(2026, 3, 10);
        var period = AnomalyPeriod.Ending(end);

        // ---- windows ----
        assert(period.D7Start == new DateOnly(2026, 3, 4) && period.D7End == end, "d7 is end-6..end");
        assert(period.D14Start == new DateOnly(2026, 2, 25) && period.D14End == end, "d14 is end-13..end");
        assert(period.PreviousStart == new DateOnly(2026, 2, 25) && period.PreviousEnd == new DateOnly(2026, 3, 3),
            "The preceding seven days are end-13..end-7");
        assert(period.Window(7) == (period.D7Start, period.D7End) && period.Window(14) == (period.D14Start, period.D14End),
            "Window selection never shifts the shared end date");

        // ---- weighted score ----
        assert(OverviewAnomalyEvaluation.WeightedDailyUnits(3m, 7m, 14m) == 1m, "Weighted daily units use the user's 0.30/0.60/0.10 score");
        assert(OverviewAnomalyEvaluation.WeightedDailyUnits(6m, 7m, 14m) == 2m * 0.30m + 0.60m + 0.10m, "Weighted score divides each window by its own length");
        assert(OverviewAnomalyEvaluation.WeightedDailyUnits(0m, 0m, 0m) == 0m, "A complete all-zero unit history is a real zero score");
        assert(OverviewAnomalyEvaluation.WeightedDailyUnits(null, 7m, 14m) is null, "An incomplete unit window has no weighted score");
        assert(OverviewAnomalyEvaluation.WeightedDailyUnits(3m, -7m, 14m) is null, "Negative window sums are not a valid weighted input");

        // ---- sellable days and strict rule boundaries ----
        var slowBoundary = OverviewAnomalyEvaluation.SellableDays(900m, 10m);
        assert(slowBoundary.State == "finite" && slowBoundary.Days == 90m, "900 stock at 10/day is exactly 90 sellable days");
        assert(!OverviewAnomalyEvaluation.SlowStock("finite", 90m, 900m), "slowStock is strictly above 90 days");
        assert(OverviewAnomalyEvaluation.SlowStock("finite", 90.0001m, 900.0001m), "slowStock triggers just above 90 days");
        var lowBoundary = OverviewAnomalyEvaluation.SellableDays(150m, 10m);
        assert(lowBoundary.Days == 15m && !OverviewAnomalyEvaluation.LowStock("finite", 15m), "lowStock is strictly below 15 days");
        assert(OverviewAnomalyEvaluation.LowStock("finite", 14.9999m), "lowStock triggers just below 15 days");
        assert(OverviewAnomalyEvaluation.LowStock("finite", 0m), "Zero stock with positive demand is low stock");
        var infinite = OverviewAnomalyEvaluation.SellableDays(100m, 0m);
        assert(infinite.State == "infinite" && infinite.Days is null, "Zero demand with positive stock is an infinite state, never an Infinity number");
        assert(OverviewAnomalyEvaluation.SlowStock("infinite", null, 100m), "Known positive stock with zero demand qualifies as slow stock");
        assert(!OverviewAnomalyEvaluation.SlowStock("infinite", null, 0m), "No stock is not slow stock even with zero demand");
        var zeroStockZeroDemand = OverviewAnomalyEvaluation.SellableDays(0m, 0m);
        assert(zeroStockZeroDemand.State == "missing" && zeroStockZeroDemand.Days is null,
            "Zero stock with zero demand has undefined sellable days, never an infinite state");
        var negative = OverviewAnomalyEvaluation.SellableDays(-5m, 10m);
        assert(negative.State == "missing" && negative.Days is null, "Negative stock is not a valid denominator input");
        assert(!OverviewAnomalyEvaluation.LowStock("missing", null), "A missing stock state never triggers low stock");

        // ---- noSales4d: strict threshold and a missing day that prevents any streak claim ----
        var fourZeros = new List<AnomalyDay> { Day(end, 0m), Day(end.AddDays(-1), 0m), Day(end.AddDays(-2), 0m), Day(end.AddDays(-3), 0m) };
        assert(OverviewAnomalyEvaluation.NoSales4d(50m, fourZeros, end) == true,
            "Four known zero-unit days with stock above 10 trigger noSales4d");
        assert(OverviewAnomalyEvaluation.NoSales4d(10m, fourZeros, end) == false && OverviewAnomalyEvaluation.NoSales4d(10.0001m, fourZeros, end) == true,
            "noSales4d needs stock strictly above 10");
        assert(OverviewAnomalyEvaluation.NoSales4d(50m, fourZeros.Take(3).ToList(), end) is null,
            "Three known zero days with an unknown fourth day leave noSales4d unassessable, not false");
        assert(OverviewAnomalyEvaluation.NoSales4d(50m,
                [Day(end, 0m), Day(end.AddDays(-1), 0m), Day(end.AddDays(-2), 0m), Day(end.AddDays(-3), 2m)], end) == false,
            "A known non-zero fourth day proves the rule does not apply");
        assert(OverviewAnomalyEvaluation.NoSales4d(50m,
                [Day(end, 0m), Day(end.AddDays(-1), 0m), Day(end.AddDays(-2), null, reasons: [AnomalyCodes.MissingSalesDays])], end) is null,
            "A missing day before four known zeros leaves noSales4d unassessable instead of false");
        assert(OverviewAnomalyEvaluation.NoSales4d(50m, [Day(end, 0m), Day(end.AddDays(-1), 2m)], end) == false,
            "A known non-zero day before four zeros proves the rule does not apply");
        assert(OverviewAnomalyEvaluation.NoSales4d(null, fourZeros, end) is null, "Unknown stock leaves noSales4d unassessable");
        assert(OverviewAnomalyEvaluation.NoSales4d(50m, [], end) is null, "No known day at all leaves noSales4d unassessable");

        // ---- real zero versus missing days, streak gaps ----
        var streakDays = new List<AnomalyDay>();
        for (var date = period.D14Start; date <= period.D14End; date = date.AddDays(1))
        {
            var back = end.DayNumber - date.DayNumber;
            var day = back switch
            {
                <= 3 => Day(date, 0m),
                4 => Day(date, null, reasons: [AnomalyCodes.MissingSalesDays]),
                _ => Day(date, 2m)
            };
            streakDays.Add(day);
        }
        assert(OverviewAnomalyEvaluation.ZeroSalesStreak(streakDays, end) == 4, "A missing day breaks a no-sales streak");
        var unknownEnd = streakDays.Select(day => day.Date == end ? Day(end, null, reasons: [AnomalyCodes.MissingSalesDays]) : day).ToList();
        assert(OverviewAnomalyEvaluation.ZeroSalesStreak(unknownEnd, end) == 0, "An unknown endDate day asserts no streak");
        var fourteen = Enumerable.Range(0, 14).Select(offset => Day(end.AddDays(-offset), 0m)).ToList();
        assert(OverviewAnomalyEvaluation.ZeroSalesStreak(fourteen, end) == 14, "A streak is counted up to 14 inspected days");
        assert(OverviewAnomalyEvaluation.Sum(fourteen, day => day.Units, end.AddDays(-6), end) == 0m, "Explicit zero units sum to a real zero");
        var gapDays = fourteen.Select(day => day.Date == end.AddDays(-2) ? Day(day.Date, null, reasons: [AnomalyCodes.MissingFx]) : day).ToList();
        assert(OverviewAnomalyEvaluation.Sum(gapDays, day => day.Units, end.AddDays(-6), end) is null,
            "A window with one unknown day has no sum instead of a partial zero-filled sum");

        // ---- complete, nonnegative daily unit inputs ----
        assert(OverviewAnomalyEvaluation.ValidUnitsInput(fourteen, period.D14Start, period.D14End),
            "A complete known unit history is a valid weighted input");
        var negativeDay = fourteen.Select(day => day.Date == end.AddDays(-5) ? Day(day.Date, -3m) : day).ToList();
        assert(!OverviewAnomalyEvaluation.ValidUnitsInput(negativeDay, period.D14Start, period.D14End),
            "One negative day invalidates the weighted input even when the window sums stay positive");

        // ---- net profit rules ----
        assert(OverviewAnomalyEvaluation.NetLoss(-0.01m) == true, "Any negative net profit is a net loss");
        assert(OverviewAnomalyEvaluation.NetLoss(0m) == false && OverviewAnomalyEvaluation.NetLoss(null) is null,
            "A zero profit is evaluated, an unknown profit is not");
        assert(OverviewAnomalyEvaluation.NetMargin(-10m, 0m) is null, "Zero sales has no net margin");
        assert(OverviewAnomalyEvaluation.LowNetMargin(100m, 5m) == false, "A 0.05 margin is not below the threshold");
        assert(OverviewAnomalyEvaluation.LowNetMargin(100m, 4.99m) == true, "A margin just below 0.05 is low");
        assert(OverviewAnomalyEvaluation.LowNetMargin(0m, null) == false, "Zero sales cannot trigger a margin rule");
        assert(OverviewAnomalyEvaluation.LowNetMargin(null, -5m) is null, "An unknown sales denominator is unassessable");
        assert(OverviewAnomalyEvaluation.MarginDrop(10m, 100m, 15m, 100m) == true, "A margin 0.05 lower than the preceding week drops");
        assert(OverviewAnomalyEvaluation.MarginDrop(10.01m, 100m, 15m, 100m) == false, "A smaller drop does not trigger");
        assert(OverviewAnomalyEvaluation.MarginDrop(10m, 0m, 15m, 100m) == false, "A non-positive sales denominator cannot drop");
        assert(OverviewAnomalyEvaluation.MarginDrop(10m, 100m, null, 100m) is null, "A missing preceding profit is unassessable");

        // ---- advertising rules ----
        assert(OverviewAnomalyEvaluation.ClicksNoOrders(31m, 0m) == true && OverviewAnomalyEvaluation.ClicksNoOrders(30m, 0m) == false,
            "clicksNoOrders needs more than 30 clicks and zero orders");
        assert(OverviewAnomalyEvaluation.ClicksNoOrders(31m, null) is null, "An unknown order count is unassessable");
        assert(OverviewAnomalyEvaluation.LowCvr(1000m, 20m) == false && OverviewAnomalyEvaluation.LowCvr(1000m, 19.99m) == true,
            "lowCvr is strictly below 0.02");
        assert(OverviewAnomalyEvaluation.LowCvr(20m, 0m) == false && OverviewAnomalyEvaluation.LowCvr(20.0001m, 0m) == true,
            "lowCvr needs strictly more than 20 clicks");
        assert(OverviewAnomalyEvaluation.LowCvr(100m, 2m) == false && OverviewAnomalyEvaluation.LowCvr(100.0001m, 2m) == true,
            "lowCvr is strict at exactly 2%: 2/100 does not match, anything below does");
        assert(OverviewAnomalyEvaluation.LowCvr(0m, 0m) == false && OverviewAnomalyEvaluation.LowCvr(null, 0m) is null
               && OverviewAnomalyEvaluation.LowCvr(21m, null) is null,
            "Zero clicks have no CVR, an unknown click or order count is unassessable");
        assert(OverviewAnomalyEvaluation.ZeroOrderWatch(10m, 0m) == false && OverviewAnomalyEvaluation.ZeroOrderWatch(11m, 0m) == true,
            "zeroOrderWatch starts strictly above 10 clicks");
        assert(OverviewAnomalyEvaluation.ZeroOrderWatch(19m, 0m) == true && OverviewAnomalyEvaluation.ZeroOrderWatch(20m, 0m) == false,
            "zeroOrderWatch ends strictly below 20 clicks");
        assert(OverviewAnomalyEvaluation.ZeroOrderWatch(21m, 0m) == false && OverviewAnomalyEvaluation.ZeroOrderWatch(15m, 1m) == false,
            "A campaign outside 11..19 clicks or with any order is not a zero-order watch");
        assert(OverviewAnomalyEvaluation.ZeroOrderWatch(15m, null) is null && OverviewAnomalyEvaluation.ZeroOrderWatch(null, 0m) is null,
            "An unknown click or order count leaves zeroOrderWatch unassessable");
        assert(OverviewAnomalyEvaluation.HighCpa(420m, 21m, "USD") == false && OverviewAnomalyEvaluation.HighCpa(420.01m, 21m, "USD") == true,
            "highCpa is strictly above 20 in the original currency");
        assert(OverviewAnomalyEvaluation.HighCpa(100m, 0m, "USD") == false && OverviewAnomalyEvaluation.HighCpa(100m, null, "USD") is null,
            "A zero-order CPA is undefined, not zero");
        assert(OverviewAnomalyEvaluation.HighCpa(100m, 1m, null) is null,
            "highCpa cannot be claimed as original money without a confirmed source currency");
        assert(OverviewAnomalyEvaluation.HighTacos(15m, 100m) == false && OverviewAnomalyEvaluation.HighTacos(15.01m, 100m) == true,
            "highTacos is strictly above 0.15 of total sales");
        assert(OverviewAnomalyEvaluation.HighTacos(5m, 0m) == false && OverviewAnomalyEvaluation.HighTacos(5m, null) is null,
            "An unknown or zero sales denominator never fabricates a TACOS");

        // ---- stock: exact source location dedupe, no shared-warehouse multiplication ----
        DateTime Published(int second) => new(2026, 3, 10, 0, 0, second, DateTimeKind.Utc);
        var stockRows = new[]
        {
            new AnomalyStockRow("account-1", "UK", "B0AAA", 1, 1, 1, 5m, "Title A", null, Published(1)),
            new AnomalyStockRow("account-1", "UK", "B0AAA", 1, 1, 1, 5m, "Title A", null, Published(2)),
            new AnomalyStockRow("account-1", "UK", "B0AAA", 1, 1, 2, 7m, "Title A", null, Published(1)),
            new AnomalyStockRow("account-1", "EU", "B0AAA", 1, 1, 3, 3m, "Title A", null, Published(1)),
            new AnomalyStockRow("account-1", "UK", "B0BBB", 1, 1, 4, null, "Title B", null, Published(1))
        };
        var positions = OverviewAnomalyEvaluation.AggregateStock(stockRows);
        var ukA = positions.Single(position => position.Region == "UK" && position.Asin == "B0AAA");
        var euA = positions.Single(position => position.Region == "EU" && position.Asin == "B0AAA");
        var ukB = positions.Single(position => position.Asin == "B0BBB");
        assert(ukA.Available == 12m, "A duplicated source location is counted once and different SKU rows are summed");
        assert(euA.Available == 3m, "UK and EU stock of one ASIN stay separate identities");
        assert(ukB.Available is null, "An unknown balance inside a stock group stays unknown");
        assert(positions.Count == 3, "Stock aggregation yields one row per ASIN identity");

        // ---- read layer: an absent ASIN day is missing, never zero-filled by unrelated facts ----
        AnomalySalesPartial Partial(string asin, DateOnly date, string? currency, decimal? units, decimal? sales, string market) =>
            new("account-1", market, asin, date, currency, units, sales, 2m, 10m, 1m, 0m, 3m);
        var noRates = new RateBook();
        var noUnverified = new HashSet<(string Account, DateOnly Date)>();
        var targetOnly = new List<AnomalySalesPartial> { Partial("B0AAA", end, "GBP", 2m, 20m, "market-uk") };
        var withUnrelated = new List<AnomalySalesPartial>
        {
            Partial("B0AAA", end, "GBP", 2m, 20m, "market-uk"),
            Partial("B0BBB", end, "GBP", 9m, 90m, "market-uk"),
            Partial("B0BBB", end.AddDays(-1), "GBP", 9m, 90m, "market-uk"),
            Partial("B0AAA", end, "GBP", 5m, 50m, "market-other")
        };
        var historyOnly = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [], noUnverified, noRates, new ConversionTracker());
        var historyUnrelated = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], withUnrelated,
            [], noUnverified, noRates, new ConversionTracker());
        assert(historyOnly.Single(day => day.Date == end).Units == 2m && historyOnly.Single(day => day.Date == end).Sales == 20m,
            "The exact ASIN row of a market-day is read and used");
        assert(historyUnrelated.Single(day => day.Date == end.AddDays(-1)).Units is null,
            "Another ASIN's fact on the same market-day never zero-fills the missing ASIN day");
        assert(historyUnrelated.Select(day => (day.Date, day.Units, day.Sales))
                .SequenceEqual(historyOnly.Select(day => (day.Date, day.Units, day.Sales))),
            "The same ASIN history is filter invariant: unrelated ASIN facts and markets outside the cohort never change it");
        assert(historyOnly.Single(day => day.Date == end.AddDays(-1)).Reasons.Contains(AnomalyCodes.MissingSalesDays),
            "An absent ASIN day is reported as a missing sales day");
        assert(historyOnly.Single(day => day.Date == end.AddDays(-1)).Clicks is null,
            "An absent ASIN day has no ad counts either, not zero clicks");

        // Only an exact published-empty asin scope of this account, interface, marketplace and day may prove a real zero.
        var emptyScopeDay = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [new AnomalyEmptyScope("account-1", "072", "market-uk", end.AddDays(-1))], noUnverified, noRates, new ConversionTracker());
        var zeroDay = emptyScopeDay.Single(day => day.Date == end.AddDays(-1));
        assert(zeroDay.Units == 0m && zeroDay.Sales == 0m && zeroDay.Clicks == 0m && zeroDay.Reasons.Count == 0,
            "An exact published-empty asin scope proves a real zero ASIN day");
        var otherAccountScope = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [new AnomalyEmptyScope("account-2", "072", "market-uk", end.AddDays(-1))], noUnverified, noRates, new ConversionTracker());
        assert(otherAccountScope.Single(day => day.Date == end.AddDays(-1)).Units is null,
            "An empty publication of another account proves nothing about this account's ASIN day");
        var otherInterfaceScope = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [new AnomalyEmptyScope("account-1", "040", "market-uk", end.AddDays(-1))], noUnverified, noRates, new ConversionTracker());
        assert(otherInterfaceScope.Single(day => day.Date == end.AddDays(-1)).Units is null,
            "An empty publication of another interface proves nothing about this ASIN day");
        var otherMarketScope = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [new AnomalyEmptyScope("account-1", "072", "market-eu", end.AddDays(-1))], noUnverified, noRates, new ConversionTracker());
        assert(otherMarketScope.Single(day => day.Date == end.AddDays(-1)).Units is null,
            "An empty publication of another marketplace proves nothing about this ASIN day");
        var unverifiedDay = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"], targetOnly,
            [], new HashSet<(string Account, DateOnly Date)> { ("account-1", end.AddDays(-1)) }, noRates, new ConversionTracker());
        assert(unverifiedDay.Single(day => day.Date == end.AddDays(-1)).Reasons.Contains(AnomalyCodes.UnverifiedMarketCoverage),
            "A coverage row without a marketplace id is reported as unverified marketplace coverage");

        // ---- read layer: a verified complete 072/asin source report sums ACTUAL regional rows, never a row per listing --
        AnomalySalesPublication Publication(DateOnly date, decimal? projected = 333m, decimal? actual = 333m, decimal? raw = 749m,
            string? market = null, string dimension = "asin", string? scope = null, bool projectedAt = true,
            string[]? warnings = null, decimal? batch = 460872m, string account = "account-1") =>
            new(account, date, market, dimension, scope ?? AnomalySalesPublicationGate.ScopeKey(date), batch, raw, projected,
                projectedAt, actual, warnings ?? ["ROWS_OUTSIDE_SELECTED_MARKETS_SKIPPED"]);

        // The grounded parity sample: ten EU listing marketplaces, but only seven real report rows of one day summing 18.
        var parityMarkets = new[] { "market-49", "market-50", "market-51", "market-52", "market-73", "market-75", "market-77" };
        var parityUnits = new decimal?[] { 5m, 3m, 2m, 8m, 0m, 0m, 0m };
        var parityCohort = parityMarkets.Concat(["market-48", "market-26", "market-27"]).ToArray();
        var parityPartials = parityMarkets.Select((market, index) =>
            Partial("B0FGMZ9XXP", end, "EUR", parityUnits[index], parityUnits[index] * 10m, market)).ToArray();
        var parityPublication = Publication(end);
        var parityDays = AnomalySalesPublicationGate.VerifiedDays([parityPublication], period.D14Start, period.D14End);
        var parity = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort, parityPartials,
            [], noUnverified, noRates, new ConversionTracker(), parityDays);
        var parityDay = parity.Single(day => day.Date == end);
        assert(parityDay.Units == 18m && parityDay.Sales == 180m && parityDay.Clicks == 7m,
            "A verified complete all-market publication sums the seven actual regional rows to 18 units, not one row per listing");
        assert(parityDay.Reasons.Count == 0,
            "Listed EU marketplaces without a real row add no missing/zero reason to the complete report day");
        assert(parity.Single(day => day.Date == end.AddDays(-1)).Units is null
               && parity.Single(day => day.Date == end.AddDays(-1)).Reasons.Contains(AnomalyCodes.MissingSalesDays),
            "Without a verified publication the conservative per-market missing behavior is retained");
        var noRow = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FQBLVFFN", parityCohort, [],
            [], noUnverified, noRates, new ConversionTracker(),
            AnomalySalesPublicationGate.VerifiedDays([Publication(end)], period.D14Start, period.D14End));
        assert(noRow.Single(day => day.Date == end).Units is null
               && noRow.Single(day => day.Date == end).Reasons.Contains(AnomalyCodes.MissingSalesDays),
            "A verified complete day without any real regional row keeps the new ASIN's first day unknown, never zero");

        var zeroDays = AnomalySalesPublicationGate.VerifiedDays([Publication(end.AddDays(-2))], period.D14Start, period.D14End);
        var zero = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort,
            [Partial("B0FGMZ9XXP", end.AddDays(-2), "EUR", 0m, 0m, "market-73")],
            [], noUnverified, noRates, new ConversionTracker(), zeroDays);
        assert(zero.Single(day => day.Date == end.AddDays(-2)) is { Units: 0m, Sales: 0m }
               && zero.Single(day => day.Date == end.AddDays(-2)).Reasons.Count == 0,
            "An explicit zero row of the complete report is a real known zero");

        var missingValueDays = AnomalySalesPublicationGate.VerifiedDays([Publication(end.AddDays(-3))], period.D14Start, period.D14End);
        var missingValue = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort,
            [Partial("B0FGMZ9XXP", end.AddDays(-3), "EUR", 4m, null, "market-49")],
            [], noUnverified, noRates, new ConversionTracker(), missingValueDays).Single(day => day.Date == end.AddDays(-3));
        assert(missingValue.Units == 4m && missingValue.Sales is null
               && missingValue.Reasons.Contains(AnomalyCodes.MissingSalesValues),
            "A null source amount of the actual row stays null instead of becoming zero");
        var fxGapDay = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort,
            [Partial("B0FGMZ9XXP", end.AddDays(-3), null, 4m, 50m, "market-49")],
            [], noUnverified, noRates, new ConversionTracker(), missingValueDays).Single(day => day.Date == end.AddDays(-3));
        assert(fxGapDay.Units == 4m && fxGapDay.Clicks == 1m && fxGapDay.Sales is null
               && fxGapDay.Reasons.Contains(AnomalyCodes.MissingFx),
            "A missing currency leaves only the money unknown while units and clicks stay known");

        // The gate is account/day source evidence, never the request ASIN filter: another ASIN of the same complete day
        // is assembled from its own rows under the same verified scope.
        var secondAsin = new[]
        {
            Partial("B0HF4WY17J", end, "EUR", 14m, 140m, "market-49"),
            Partial("B0HF4WY17J", end, "EUR", 1m, 10m, "market-52")
        };
        var second = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0HF4WY17J", parityCohort, secondAsin,
            [], noUnverified, noRates, new ConversionTracker(), parityDays);
        assert(second.Single(day => day.Date == end).Units == 15m
               && parityDay.Units == 18m,
            "The same verified account/day scope serves every ASIN and the request filter changes no numeric result");
        var parityWithOther = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort,
            parityPartials.Concat(secondAsin).ToArray(), [], noUnverified, noRates, new ConversionTracker(), parityDays);
        assert(parityWithOther.Single(day => day.Date == end).Units == 18m,
            "Facts of another ASIN never enter this regional ASIN aggregate");

        // ---- read layer: the complete-publication gate and its rejected scopes ----
        assert(AnomalySalesPublicationGate.IsComplete(parityPublication),
            "The single canonical all-market 072/asin scope with matched counts passes the gate");
        assert(AnomalySalesPublicationGate.IsComplete(parityPublication with { Warnings = ["UNKNOWN_CURRENCY"] }),
            "UNKNOWN_CURRENCY affects money only and does not block completeness");
        var restrictiveScope = $"{end:yyyy-MM-dd}:{{\"groupByType\":\"asin\",\"showCurrencyType\":\"YUAN\",\"marketList\":[\"49\"]}}";
        AnomalySalesPublication[] rejected =
        [
            parityPublication with { MarketId = "market-49" },
            parityPublication with { ScopeKey = restrictiveScope },
            parityPublication with { Dimension = "seller_sku" },
            parityPublication with { Projected = false },
            parityPublication with { ActualRows = 332m },
            parityPublication with { RowCount = 100m, ProjectedRows = 333m, ActualRows = 333m },
            parityPublication with { Warnings = ["SOMETHING_ELSE"] },
            parityPublication with { BatchId = null }
        ];
        assert(rejected.All(candidate => !AnomalySalesPublicationGate.IsComplete(candidate)),
            "A market-restricted, wrong-dimension, stale, count-mismatched or unknown-warning scope never authorizes aggregation");
        assert(AnomalySalesPublicationGate.VerifiedDays([parityPublication, parityPublication], period.D14Start, period.D14End).Count == 0,
            "Multiple scopes of one account/day fail the gate instead of picking one");
        var gatedFallback = OverviewAnomalyQueries.RegionalDays(period, "account-1", "EU", "B0FGMZ9XXP", parityCohort,
            parityPartials, [], noUnverified, noRates, new ConversionTracker(),
            AnomalySalesPublicationGate.VerifiedDays([parityPublication with { ActualRows = 332m }], period.D14Start, period.D14End));
        assert(gatedFallback.Single(day => day.Date == end).Units is null,
            "A count mismatch keeps the conservative per-market missing day instead of aggregating it");

        // ---- read layer: currency partials are converted before aggregation ----
        var month = Currency.Month(end);
        var mixedBook = new RateBook();
        mixedBook.Add("account-1", new RateCell("GBP", 9m, "custom", month));
        mixedBook.Add("account-1", new RateCell("USD", 7.2m, "custom", month));
        mixedBook.Add("account-1", new RateCell("EUR", 7.8m, "custom", month));
        var mixed = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"],
            [Partial("B0AAA", end, "USD", 2m, 100m, "market-uk"), Partial("B0AAA", end, "EUR", 3m, 100m, "market-uk")],
            [], noUnverified, mixedBook, new ConversionTracker());
        var mixedDay = mixed.Single(day => day.Date == end);
        assert(mixedDay.Units == 5m && mixedDay.Sales == 100m * 7.2m / 9m + 100m * 7.8m / 9m,
            "Same-day currency partials are converted one by one before aggregation while units are not converted");
        assert(!mixedDay.Reasons.Contains(AnomalyCodes.MissingFx), "A fully converted mixed-currency day has no FX gap");

        var unknownCurrency = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"],
            [Partial("B0AAA", end, "USD", 2m, 100m, "market-uk"), Partial("B0AAA", end, null, 3m, 100m, "market-uk")],
            [], noUnverified, mixedBook, new ConversionTracker());
        var unknownCurrencyDay = unknownCurrency.Single(day => day.Date == end);
        assert(unknownCurrencyDay.Sales is null && unknownCurrencyDay.Reasons.Contains(AnomalyCodes.MissingFx)
               && unknownCurrencyDay.Units == 5m && unknownCurrencyDay.Clicks == 2m,
            "One known and one null source currency leaves the money unknown while known unit/click sums survive");

        var nullAmount = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"],
            [Partial("B0AAA", end, "GBP", 2m, null, "market-uk")], [], noUnverified, mixedBook, new ConversionTracker());
        var nullAmountDay = nullAmount.Single(day => day.Date == end);
        assert(nullAmountDay.Sales is null && nullAmountDay.Units == 2m
               && nullAmountDay.Reasons.Contains(AnomalyCodes.MissingSalesValues)
               && !nullAmountDay.Reasons.Contains(AnomalyCodes.MissingFx),
            "A null source amount is a missing sales value, never a missing exchange rate");

        var conflictBook = new RateBook();
        conflictBook.Add("account-1", new RateCell("GBP", 9m, "custom", month));
        conflictBook.Add("account-1", new RateCell("USD", 7.2m, "custom", month));
        conflictBook.Add("account-1", new RateCell("USD", 7.4m, "official", month));
        var conflict = OverviewAnomalyQueries.RegionalDays(period, "account-1", "UK", "B0AAA", ["market-uk"],
            [Partial("B0AAA", end, "USD", 2m, 100m, "market-uk")], [], noUnverified, conflictBook, new ConversionTracker());
        var conflictDay = conflict.Single(day => day.Date == end);
        assert(conflictDay.Sales is null && conflictDay.Units == 2m && conflictDay.Reasons.Contains(AnomalyCodes.MissingFx),
            "A conflicting monthly rate leaves only the money unknown");

        // ---- read layer: campaign days need an exact account/interface/market/day empty scope ----
        var campaignFacts = new Dictionary<DateOnly, AnomalyCampaignDay> { [end] = new(end, 100m, 10m, 1m, 30m, []) };
        var foreignAccountDays = OverviewAnomalyQueries.CampaignWindow(period, "account-1", "market-uk", "SP", campaignFacts,
            [new AnomalyEmptyScope("account-2", "040", "market-uk", end.AddDays(-1))]);
        assert(foreignAccountDays.Single(day => day.Date == end.AddDays(-1)).Clicks is null,
            "Campaign coverage of another account cannot fill this account's missing campaign day");
        var ownAccountDays = OverviewAnomalyQueries.CampaignWindow(period, "account-1", "market-uk", "SP", campaignFacts,
            [new AnomalyEmptyScope("account-1", "040", "market-uk", end.AddDays(-1))]);
        var ownZeroDay = ownAccountDays.Single(day => day.Date == end.AddDays(-1));
        assert(ownZeroDay.Clicks == 0m && ownZeroDay.AdSpend == 0m && ownZeroDay.Reasons.Count == 0,
            "An exact account/interface/market/day empty publication fills a real zero campaign day");
        var wrongInterfaceDays = OverviewAnomalyQueries.CampaignWindow(period, "account-1", "market-uk", "SP", campaignFacts,
            [new AnomalyEmptyScope("account-1", "035", "market-uk", end.AddDays(-1))]);
        assert(wrongInterfaceDays.Single(day => day.Date == end.AddDays(-1)).Clicks is null,
            "Campaign coverage of another interface cannot fill this campaign day");

        // ---- read layer: listing labels are scoped to the resolved region ----
        var labelMarkets = new Dictionary<(string Account, string Market), string?>
        {
            [("account-1", "market-uk")] = "UK", [("account-1", "market-eu")] = "EU", [("account-1", "market-tr")] = null
        };
        var labelRows = new[]
        {
            new AnomalyListingRow("account-1", "market-eu", "B0AAA", "EU title", "eu.jpg"),
            new AnomalyListingRow("account-1", "market-uk", "B0AAA", "UK title", "uk.jpg"),
            new AnomalyListingRow("account-1", "market-tr", "B0AAA", "TR title", "tr.jpg")
        };
        var regionalLabels = OverviewAnomalyQueries.RegionalLabels(labelRows, labelMarkets);
        assert(regionalLabels[("account-1", "UK", "B0AAA")].Title == "UK title"
               && regionalLabels[("account-1", "UK", "B0AAA")].ImageUrl == "uk.jpg",
            "A UK row's fallback label comes from its own region, never from the EU listing");
        assert(regionalLabels[("account-1", "EU", "B0AAA")].Title == "EU title", "The EU row keeps its own regional label");
        assert(regionalLabels.Count == 2, "A listing on an unmapped marketplace supplies no region label");
        // ---- read layer: campaign products use the exact source account + marketplace + ASIN listing row ----
        var productRows = new[]
        {
            new AnomalyListingRow("account-1", "market-uk", "B0AAA", "UK title", "https://img.example/uk.jpg"),
            new AnomalyListingRow("account-2", "market-uk", "B0AAA", "Other account title", "https://img.example/other.jpg"),
            new AnomalyListingRow("account-1", "market-eu", "B0AAA", "EU title", "https://img.example/eu.jpg"),
            new AnomalyListingRow("account-1", "market-uk", "B0BBB", "Broken title", "images/relative.jpg"),
            new AnomalyListingRow("account-1", "market-uk", "B0CCC", null, "javascript:alert(1)")
        };
        var campaignProducts = OverviewAnomalyQueries.CampaignProducts(productRows, "account-1", "market-uk",
            ["B0AAA", "B0BBB", "B0CCC", "B0DDD"]);
        assert(campaignProducts["B0AAA"] == ("UK title", "https://img.example/uk.jpg"),
            "A campaign product comes only from the same account + marketplace + ASIN listing row");
        assert(campaignProducts["B0AAA"].ImageUrl is not ("https://img.example/eu.jpg" or "https://img.example/other.jpg"),
            "Another marketplace or account never supplies the campaign product image");
        assert(campaignProducts["B0BBB"] is { ImageUrl: null, Title: "Broken title" },
            "A relative stored image path is not displayable and stays null");
        assert(campaignProducts["B0CCC"] == (null, null), "A non-http image scheme and a blank title stay null");
        assert(campaignProducts["B0DDD"] == (null, null) && campaignProducts.Count == 4,
            "An ASIN without that exact listing row keeps one explicit empty product entry");
        assert(OverviewAnomalyQueries.HttpImageUrl("http://img.example/a.jpg") == "http://img.example/a.jpg"
               && OverviewAnomalyQueries.HttpImageUrl(" HTTPS://img.example/a.jpg ") == "HTTPS://img.example/a.jpg"
               && OverviewAnomalyQueries.HttpImageUrl("") is null && OverviewAnomalyQueries.HttpImageUrl(null) is null
               && OverviewAnomalyQueries.HttpImageUrl("ftp://img.example/a.jpg") is null,
            "Only stored absolute http(s) listing images are displayable");


        // ---- query validation ----
        assert(OverviewAnomalyContract.TryCreate(null, null, null, null, null, null, out var defaultQuery, out _)
               && defaultQuery == new AnomalyQuery("turnover", "all", "", "all", 1, 50), "The contract defaults are applied");
        assert(OverviewAnomalyContract.TryCreate("profit", "uk", " b0aaa ", " marginDrop ", "2", "100", out var normalized, out _)
               && normalized == new AnomalyQuery("profit", "UK", "B0AAA", "marginDrop", 2, 100),
            "The ASIN filter is trimmed and uppercased and the rule/region are canonicalised");
        assert(!OverviewAnomalyContract.TryCreate("sales", null, null, null, null, null, out _, out _), "An unknown section is rejected");
        assert(!OverviewAnomalyContract.TryCreate(null, "US", null, null, null, null, out _, out _), "An unknown region is rejected");
        assert(!OverviewAnomalyContract.TryCreate(null, null, null, "netLoss", null, null, out _, out _), "A rule of another section is rejected");
        assert(OverviewAnomalyContract.Rules("advertising").SequenceEqual(
                   ["clicksNoOrders", "lowCvr", "highCpa", "highTacos", "zeroOrderWatch"]),
            "zeroOrderWatch is the last advertising rule, so row priority keeps the existing urgent rules first");
        assert(OverviewAnomalyContract.TryCreate("advertising", null, null, " ZEROORDERWATCH ", null, null, out var watchQuery, out _)
               && watchQuery.Rule == "zeroOrderWatch",
            "zeroOrderWatch is an accepted advertising rule and is canonicalised");
        assert(!OverviewAnomalyContract.TryCreate(null, null, null, "zeroOrderWatch", null, null, out _, out _),
            "zeroOrderWatch is not accepted outside the advertising section");
        assert(!OverviewAnomalyContract.TryCreate(null, null, new string('B', 51), null, null, null, out _, out _), "An ASIN filter longer than 50 characters is rejected");
        assert(!OverviewAnomalyContract.TryCreate(null, null, null, null, "0", null, out _, out _), "page 0 is rejected");
        assert(!OverviewAnomalyContract.TryCreate(null, null, null, null, "abc", null, out _, out _), "A non-integer page is rejected");
        assert(!OverviewAnomalyContract.TryCreate(null, null, null, null, null, "30", out _, out _), "pageSize other than 25/50/100 is rejected");

        // A 30-ASIN cohort proves filter/count-before-pagination, deterministic ordering and a stable page split.
        var many = Enumerable.Range(0, 30)
            .Select(index => Identity(period, "account-1", "UK", $"B0{index:D4}", 100m, date => Day(date, 0m)))
            .ToArray();
        var pageOne = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 25),
            Inputs(end, null, many, []));
        var pageTwo = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 2, 25),
            Inputs(end, null, many, []));
        assert(pageOne.Total == 30 && pageOne.Rows.Count == 25 && pageTwo.Rows.Count == 5, "Total counts before pagination");
        assert(pageOne.Rows[0].Asin == "B00000" && pageTwo.Rows[0].Asin == "B00025", "Ordering is deterministic across pages");
        assert(pageOne.Rows[0].RuleCodes.SequenceEqual(["slowStock", "noSales4d"]), "Multiple rule matches are returned on one row in priority order");
        assert(pageOne.Rows[0].SellableDaysState == "infinite" && pageOne.Rows[0].SellableDays is null,
            "Infinite sellable days are expressed as a state, not a JSON number");
        assert(pageOne.Rows[0].ZeroSalesDays == 14, "A full 14-day zero streak is reported and capped by inspection");
        assert(pageOne.Quality.AssessedCount == 30 && pageOne.Quality.UnassessableCount == 0, "A complete cohort is fully assessed");
        assert(pageOne.Warnings.Any(warning => warning.Contains("14 inspected days", StringComparison.Ordinal)),
            "A capped streak is explained in the warnings");

        // Rule filtering happens after the cohort count and before pagination.
        var lowOnly = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "lowStock", 1, 25),
            Inputs(end, null, many, []));
        assert(lowOnly.Total == 0 && lowOnly.Rows.Count == 0 && lowOnly.Quality.AssessedCount == 30,
            "An empty rule filter result is not disguised as an empty cohort");
        assert(new[] { pageOne, pageTwo, lowOnly }.All(result => result.RuleMatchCounts.Count == 4
            && result.RuleMatchCounts["all"] == 30 && result.RuleMatchCounts["slowStock"] == 30
            && result.RuleMatchCounts["noSales4d"] == 30 && result.RuleMatchCounts["lowStock"] == 0),
            "Rule index counts confirmed records before filtering/paging; overlapping rules do not inflate all");

        // ---- regional isolation and currency of a composed turnover response ----
        var ukIdentity = Identity(period, "account-1", "UK", "B0AAA", 1000m, date => Day(date, 1m));
        var euIdentity = Identity(period, "account-1", "EU", "B0AAA", 10m, date => Day(date, 2m));
        var regional = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, "2026-03-10T02:00:00Z", [ukIdentity, euIdentity], []));
        assert(regional.Rows.Count == 2 && regional.Rows.Any(row => row.Region == "UK") && regional.Rows.Any(row => row.Region == "EU"),
            "One ASIN in both regions is two identities");
        assert(regional.Rows.Single(row => row.Region == "UK").Currency == "GBP" && regional.Rows.Single(row => row.Region == "EU").Currency == "EUR",
            "Regional money states GBP for UK and EUR for EU");
        assert(regional.Rows.All(row => row.Key.Contains(row.Region, StringComparison.Ordinal)), "Row keys carry the region identity");
        var ukOnly = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "UK", "", "all", 1, 50),
            Inputs(end, null, [ukIdentity, euIdentity], []));
        assert(ukOnly.Rows.Count == 1 && ukOnly.Rows[0].Region == "UK" && ukOnly.Quality.AssessedCount == 1, "A region filter isolates the cohort");
        assert(ukOnly.RuleMatchCounts["all"] == 1 && ukOnly.RuleMatchCounts["lowStock"] == 0,
            "Rule index uses the applied regional cohort, not the all-region population");
        var euUkKeys = regional.Rows.Select(row => row.Key).Distinct().Count();
        assert(euUkKeys == 2, "UK and EU rows never share a key");

        // Missing optional money evidence must not suppress a valid stock alert nor inflate unassessable counts.
        var fxGap = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, null,
                [Identity(period, "account-1", "UK", "B0CCC", 1000m, date => Day(date, 1m, null, null, null, null, null, null, [AnomalyCodes.MissingFx]))],
                []));
        assert(fxGap.Rows.Count == 1 && fxGap.Rows[0].RuleCodes.SequenceEqual(["slowStock"]),
            "Missing ad and profit evidence still yields the valid stock alert");
        assert(fxGap.Quality.UnassessableCount == 0 && fxGap.Quality.Reasons.Count == 0,
            "Optional missing money fields never inflate unassessable counts");
        assert(fxGap.Completeness == "complete", "A fully known unit window is complete even when money is unknown");
        assert(fxGap.Rows[0].Coverage.State == "complete" && fxGap.Rows[0].Coverage.ReasonCodes.Contains(AnomalyCodes.MissingFx),
            "Row coverage explains the money gap without marking the unit window incomplete");
        assert(fxGap.Rows[0].RuleCoverage.Count == 1
               && fxGap.Rows[0].RuleCoverage[0] is { RuleCode: "slowStock", State: "complete" }
               && fxGap.Rows[0].RuleCoverage[0].MissingDates.Count == 0,
            "A triggered stock rule keeps its full 14-day proof while only the money evidence is incomplete");
        assert(fxGap.Rows[0].Metrics.Sales is null && fxGap.Rows[0].Metrics.NetProfit is null,
            "Unknown regional money stays null instead of a mixed-currency sum");

        // A missing unit day is unassessable and no zero-filled streak is invented.
        var salesGap = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, null,
                [Identity(period, "account-1", "UK", "B0DDD", 50m,
                    date => date == end.AddDays(-3) ? Day(date, null, reasons: [AnomalyCodes.MissingSalesDays]) : Day(date, 0m))],
                []));
        assert(salesGap.Rows.Count == 0 && salesGap.Quality.UnassessableCount == 1,
            "An unknown unit day makes the turnover identity unassessable instead of zero-filled");
        assert(salesGap.Quality.Reasons.Contains(AnomalyCodes.MissingSalesDays), "The unassessable reason is the real missing day");
        assert(salesGap.Completeness == "unavailable" && salesGap.Warnings.Count > 0,
            "An unassessable cohort without any valid alert is never presented as a clean result");

        // A negative day invalidates the weighted score even though the 14-day sum stays positive.
        var negativeBuild = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, null,
                [Identity(period, "account-1", "UK", "B0NEG", 1000m,
                    date => date == end.AddDays(-5) ? Day(date, -3m) : Day(date, 1m))],
                []));
        assert(negativeBuild.Rows.Count == 0 && negativeBuild.Quality.UnassessableCount == 1
               && negativeBuild.Quality.Reasons.Contains(AnomalyCodes.MissingSalesValues),
            "A negative daily unit invalidates the weighted daily demand instead of averaging positive sums");

        // Confirmed real evidence B0FQBLVFFN: available 36, latest seven days 1,1,0,0,0,0,0, zeroSalesDays 5, only
        // noSales4d, weightedDailyUnits/sellableDays null and older days 10-17..10-23 missing. The older gap blocks the
        // weighted stock rules only; it must not make the matched noSales4d proof look partial.
        var provenEnd = new DateOnly(2026, 10, 30);
        var latestSeven = new decimal?[] { 0m, 0m, 0m, 0m, 0m, 1m, 1m }; // newest first: 10-30..10-24
        var provenDays = Enumerable.Range(0, 14).Select(offset => offset < 7
            ? Day(provenEnd.AddDays(-offset), latestSeven[offset])
            : Day(provenEnd.AddDays(-offset), null, reasons: [AnomalyCodes.MissingSalesDays])).ToList();
        var proven = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(provenEnd, null,
                [new AnomalyAsinInput("account-1", "EU", "B0FQBLVFFN", true, 36m, null, null, true, provenDays)], []));
        var provenRow = proven.Rows.Single();
        assert(provenRow.Available == "36" && provenRow.RuleCodes.SequenceEqual(["noSales4d"])
               && provenRow.ZeroSalesDays == 5 && provenRow.WeightedDailyUnits is null && provenRow.SellableDays is null,
            "The confirmed stock-36 latest-seven evidence triggers only noSales4d and leaves weighted days unknown");
        assert(provenRow.Coverage.State == "partial" && provenRow.Coverage.MissingDates.Count == 7
               && provenRow.Coverage.MissingDates.Contains("2026-10-17") && provenRow.Coverage.MissingDates.Contains("2026-10-23"),
            "The broader row coverage still lists the older missing days that block the weighted stock rules");
        assert(provenRow.RuleCoverage.Count == 1
               && provenRow.RuleCoverage[0] is { RuleCode: "noSales4d", State: "complete" }
               && provenRow.RuleCoverage[0].MissingDates.Count == 0 && provenRow.RuleCoverage[0].ReasonCodes.Count == 0,
            "The matched noSales4d proof is complete over its latest four explicit zero days instead of the older gap");
        assert(proven.Completeness == "partial" && proven.Quality.UnassessableCount == 1,
            "A confirmed noSales4d alert stays visibly partial while the weighted stock rules are unassessable");

        // ---- net profit composition ----
        var lossIdentity = Identity(period, "account-1", "EU", "B0EEE", null, date => Day(date, 1m, 100m, -5m));
        var loss = OverviewAnomalyEvaluation.Build(new AnomalyQuery("profit", "all", "", "all", 1, 50),
            Inputs(end, null, [lossIdentity], []));
        assert(loss.Rows.Count == 2 && loss.Rows.All(row => row.RuleCodes.SequenceEqual(["netLoss", "lowNetMargin"])),
            "netLoss and lowNetMargin are evaluated separately for d7 and d14");
        var loss7 = loss.Rows.Single(row => row.PeriodDays == 7);
        var loss14 = loss.Rows.Single(row => row.PeriodDays == 14);
        assert(loss7.PreviousNetMargin == "-0.05" && loss14.PreviousNetMargin is null,
            "The preceding-seven-day margin is only reported on the d7 row");
        assert(loss7.Metrics.Sales == "700" && loss7.Metrics.NetProfit == "-35" && loss7.Metrics.NetMargin == "-0.05",
            "Regional profit figures are window sums with the net margin of those sums");
        assert(loss.Quality.AssessedCount == 2 && loss.Quality.UnassessableCount == 0, "Both profit windows are assessable");
        assert(loss7.RuleCoverage.Select(entry => entry.RuleCode).SequenceEqual(["netLoss", "lowNetMargin"])
               && loss.Rows.SelectMany(row => row.RuleCoverage).All(entry => entry.State == "complete"),
            "Each triggered profit rule is proven by its own window and operands");

        var dropIdentity = Identity(period, "account-1", "UK", "B0EGG", null,
            date => date < period.D7Start ? Day(date, 1m, 100m, 15m) : Day(date, 1m, 100m, 5m));
        var drop = OverviewAnomalyEvaluation.Build(new AnomalyQuery("profit", "all", "", "all", 1, 50),
            Inputs(end, null, [dropIdentity], []));
        assert(drop.Rows.Count == 1 && drop.Rows[0].PeriodDays == 7 && drop.Rows[0].RuleCodes.SequenceEqual(["marginDrop"]),
            "marginDrop is reported on the d7 row only when the margin really falls");
        assert(drop.Rows[0].PreviousNetMargin == "0.15" && drop.Rows[0].Metrics.NetMargin == "0.05",
            "The preceding week's margin is the 0.05 comparison baseline");
        assert(drop.Rows[0].RuleCoverage.Count == 1
               && drop.Rows[0].RuleCoverage[0] is { RuleCode: "marginDrop", State: "complete" }
               && drop.Rows[0].RuleCoverage[0].MissingDates.Count == 0,
            "The marginDrop proof includes the preceding seven days and is complete");

        // ---- advertising composition: campaign metrics keep the original currency ----
        var campaignDays = CampaignDays(period, date => new AnomalyCampaignDay(date, 1000m, 31m, 0m, 100m, []));
        var campaign = new AnomalyCampaignInput("account-1", "UK", "market-uk", "SP", "campaign-1", "USD", "Campaign One",
            [(period.D7Start, "B0AAA"), (period.D14Start, "B0BBB")], campaignDays);
        var advertising = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign]));
        assert(advertising.Rows.Count == 2 && advertising.Rows.All(row => row.Kind == "campaign"),
            "A campaign is evaluated per window");
        var campaignRow = advertising.Rows.Single(row => row.PeriodDays == 7);
        assert(campaignRow.RuleCodes.SequenceEqual(["clicksNoOrders", "lowCvr"]) && campaignRow.Currency == "USD",
            "31 clicks with zero orders triggers both click rules in the original currency");
        assert(campaignRow.Metrics.Cpa is null && campaignRow.Metrics.Cvr == "0" && campaignRow.Metrics.AdSpend == "700",
            "Zero-order CPA is unknown while spend and CVR stay real");
        assert(campaignRow.Campaign is { } label && label.CampaignId == "campaign-1" && label.Name == "Campaign One"
               && label.Asins.SequenceEqual(["B0AAA"]), "Campaign labels and window evidence are exact per window");
        assert(advertising.Rows.Single(row => row.PeriodDays == 14).Campaign!.Asins.SequenceEqual(["B0AAA", "B0BBB"]),
            "The d14 row lists the d14 evidence only");

        // Additive campaign products: one entry per window ASIN, same stable order, exact listing identity or nulls.
        var productCampaign = campaign with
        {
            CampaignId = "campaign-products",
            Products = new Dictionary<string, (string? Title, string? ImageUrl)>
            {
                ["B0AAA"] = ("Product A", "https://img.example/a.jpg"), ["B0BBB"] = (null, null)
            }
        };
        var productBuild = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [productCampaign]));
        var product7 = productBuild.Rows.Single(row => row.PeriodDays == 7).Campaign!;
        var product14 = productBuild.Rows.Single(row => row.PeriodDays == 14).Campaign!;
        assert(product7.Asins.SequenceEqual(["B0AAA"]) && product7.Products.Count == 1
               && product7.Products[0] is { Asin: "B0AAA", ImageUrl: "https://img.example/a.jpg", Title: "Product A" },
            "The d7 products are exactly the d7 ASINs in the same order");
        assert(product14.Products.Select(product => product.Asin).SequenceEqual(product14.Asins)
               && product14.Products[1] is { Asin: "B0BBB", ImageUrl: null, Title: null },
            "The d14 products match the ASIN list one to one and keep explicit nulls without listing evidence");
        var noProductBuild = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with { CampaignId = "campaign-noproduct" }]));
        assert(noProductBuild.Rows.All(row => row.Campaign!.Products.Count == row.Campaign.Asins.Count
               && row.Campaign.Products.All(product => product.ImageUrl is null && product.Title is null)),
            "A campaign without resolved products still emits one null product per ASIN");

        // Additive campaign labels are exact account+marketplace values; unknown labels stay explicit nulls.
        var labelledCampaign = campaign with
        {
            CampaignId = "campaign-labelled", ShopName = "Shop One", SiteCode = "DE", SiteName = "Germany",
            MarketName = "Amazon Germany"
        };
        var labelled = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [labelledCampaign]));
        assert(labelled.Rows.Single(row => row.PeriodDays == 7).Campaign is
               { ShopName: "Shop One", SiteCode: "DE", SiteName: "Germany", MarketName: "Amazon Germany" },
            "Campaign display labels come from the exact source account + marketplace shop row");
        var unlabelledRow = advertising.Rows.Single(row => row.PeriodDays == 7);
        assert(unlabelledRow.Campaign is { ShopName: null, SiteCode: null, SiteName: null, MarketName: null },
            "A campaign without a shop label pair keeps explicit null labels instead of a guessed identity");

        // A matched click rule is proven by clicks and orders; an unknown impression count belongs to the broader row
        // coverage and must not make the triggered rule look partial.
        var proofDays = CampaignDays(period, date => new AnomalyCampaignDay(date,
            date == period.D7Start ? null : 100m, 31m, 0m, 100m,
            date == period.D7Start ? [AnomalyCodes.MissingAdValues] : []));
        var proofCampaign = campaign with { CampaignId = "campaign-proof", Days = proofDays };
        var proofBuild = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [proofCampaign]));
        var proofRow = proofBuild.Rows.Single(row => row.PeriodDays == 7);
        assert(proofRow.RuleCodes.SequenceEqual(["clicksNoOrders", "lowCvr"])
               && proofRow.RuleCoverage.All(entry => entry.State == "complete" && entry.MissingDates.Count == 0),
            "The triggered click rules are proven by clicks and orders, not by the missing impression count");
        assert(proofRow.Coverage.State == "partial" && proofRow.Coverage.MissingDates.SequenceEqual(["2026-03-04"]),
            "The broader row coverage still reports the unknown impression day");

        // ---- zero-order watch: 11..19 clicks without an order, its own proof, and no duplicate campaign/window row ----
        // The rule operands are window sums, so each campaign keeps its clicks on one known day: d7 and d14 sum alike.
        List<AnomalyCampaignDay> WatchDays(decimal clicks, decimal? orders = 0m) =>
            CampaignDays(period, date => new AnomalyCampaignDay(date, 500m, date == period.D7Start ? clicks : 0m, orders, 0m, []));
        var watchCampaign = campaign with { CampaignId = "campaign-watch", Days = WatchDays(15m) };
        var watch = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [watchCampaign]));
        assert(watch.Total == 2 && watch.Rows.All(row => row.RuleCodes.SequenceEqual(["zeroOrderWatch"])),
            "15 clicks with zero orders trigger only the zero-order watch in both windows");
        var watchRow = watch.Rows.Single(row => row.PeriodDays == 7);
        assert(watchRow.Metrics.Cvr == "0" && watchRow.Campaign!.CampaignId == "campaign-watch"
               && watch.Rows.Select(row => row.Key).Distinct().Count() == 2,
            "The watch rows keep the exact campaign identity and one key per campaign/window");
        assert(watchRow.RuleCoverage.Count == 1
               && watchRow.RuleCoverage[0] is { RuleCode: "zeroOrderWatch", State: "complete" }
               && watchRow.RuleCoverage[0].MissingDates.Count == 0,
            "The zero-order watch proof matches clicks and orders and is complete");
        assert(watch.Quality.AssessedCount == 2 && watch.Quality.UnassessableCount == 0,
            "A watch campaign is fully assessable");
        var watchInner = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [
                campaign with { CampaignId = "campaign-11", Days = WatchDays(11m) },
                campaign with { CampaignId = "campaign-19", Days = WatchDays(19m) }
            ]));
        assert(watchInner.Total == 4 && watchInner.Rows.All(row => row.RuleCodes.SequenceEqual(["zeroOrderWatch"])),
            "The 11-click and 19-click boundaries trigger the watch in both windows");

        var twentyClicks = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with { CampaignId = "campaign-20", Days = WatchDays(20m) }]));
        assert(twentyClicks.Total == 0 && twentyClicks.Quality.AssessedCount == 2 && twentyClicks.Quality.UnassessableCount == 0,
            "20 clicks with zero orders trigger neither the watch nor the strict low CVR");
        var lowCvr21 = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with { CampaignId = "campaign-21", Days = WatchDays(21m) }]));
        assert(lowCvr21.Total == 2 && lowCvr21.Rows.All(row => row.RuleCodes.SequenceEqual(["lowCvr"])),
            "21 clicks with zero orders are above the watch range and a low CVR");
        var tenClicks = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with { CampaignId = "campaign-10", Days = WatchDays(10m) }]));
        assert(tenClicks.Total == 0 && tenClicks.Quality.AssessedCount == 2 && tenClicks.Quality.UnassessableCount == 0,
            "10 clicks with zero orders trigger no watch while staying fully assessed");
        var watchOrder = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with { CampaignId = "campaign-order", Days = WatchDays(15m, 1m) }]));
        assert(watchOrder.Total == 0 && watchOrder.Quality.UnassessableCount == 0,
            "A campaign with any order never becomes a zero-order watch");
        var watchUnknown = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [campaign with
            {
                CampaignId = "campaign-unknown",
                Days = CampaignDays(period, date => new AnomalyCampaignDay(date, 500m,
                    date == period.D7Start ? 15m : 0m, date == period.D14Start ? null : 0m, 0m,
                    date == period.D14Start ? [AnomalyCodes.MissingAdValues] : []))
            }]));
        assert(watchUnknown.Rows.Count == 1 && watchUnknown.Rows[0].PeriodDays == 7
               && watchUnknown.Rows[0].RuleCoverage[0].State == "complete",
            "Only the fully known d7 window triggers the watch and its proof stays complete");
        assert(watchUnknown.Quality.AssessedCount == 2 && watchUnknown.Quality.UnassessableCount == 1
               && watchUnknown.Completeness == "partial",
            "An unknown order day makes the d14 window unassessable while the d7 alert remains valid");

        var watchFilter = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "zeroOrderWatch", 1, 50),
            Inputs(end, null, [], [watchCampaign, campaign with { CampaignId = "campaign-urgent" }]));
        assert(watchFilter.Total == 2 && watchFilter.Rows.All(row => row.Campaign!.CampaignId == "campaign-watch"),
            "The zeroOrderWatch rule filter returns only the watch rows");
        var highCpaFilter = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "highCpa", 1, 50),
            Inputs(end, null, [], [watchCampaign]));
        assert(highCpaFilter.Total == 0 && highCpaFilter.Quality.AssessedCount == 2,
            "Another rule filter excludes watch rows without changing the assessed count");
        var filtered = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "B0ZZZ", "all", 1, 50),
            Inputs(end, null,
                [Identity(period, "account-1", "UK", "B0AAA", null, date => Day(date, 1m, 100m, 10m, 0m, 0m, 0m, 20m))],
                [campaign]));
        assert(filtered.Total == 0 && filtered.Quality.AssessedCount == 0,
            "An ASIN filter without matching campaign product evidence yields an empty filtered cohort");
        var campaignCpaDays = CampaignDays(period, date => new AnomalyCampaignDay(date, 500m, 100m, 2m, 50m, []));
        var cpaCampaign = campaign with { CampaignId = "campaign-2", Days = campaignCpaDays };
        var cpa = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "highCpa", 1, 50),
            Inputs(end, null, [], [cpaCampaign]));
        assert(cpa.Total == 2 && cpa.Rows.All(row => row.Metrics.Cpa == "25"), "CPA is spend/orders in the original currency");
        assert(cpa.Rows.All(row => !row.RuleCodes.Contains("lowCvr")), "A 0.02 CVR is not below the threshold");

        // A campaign without a confirmed source currency keeps clicks/CVR assessable and claims no numeric CPA.
        var noCurrencyCampaign = campaign with { CampaignId = "campaign-nocur", Currency = null };
        var noCurrency = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [noCurrencyCampaign]));
        assert(noCurrency.Rows.Count == 2 && noCurrency.Rows.All(row => row.Currency is null && row.Metrics.Cpa is null),
            "A campaign without a confirmed source currency never claims a numeric original-currency CPA");
        assert(noCurrency.Rows.All(row => row.RuleCodes.SequenceEqual(["clicksNoOrders", "lowCvr"]))
               && noCurrency.Rows.All(row => row.Metrics.Cvr == "0"),
            "Clicks and CVR stay assessable without a source currency");
        assert(noCurrency.Quality.AssessedCount == 2 && noCurrency.Quality.UnassessableCount == 2
               && noCurrency.Completeness == "partial",
            "A partial evaluation with valid triggered rules is partial, never totally unavailable");
        assert(noCurrency.Quality.Reasons.Contains(AnomalyCodes.MissingAdValues),
            "The unknown campaign currency reason is a missing ad value");

        // ASIN TACOS rows use total sales, not attributed ad sales.
        var tacosIdentity = Identity(period, "account-1", "EU", "B0FFF", null, date => Day(date, 1m, 100m, 10m, 0m, 0m, 0m, 16m));
        var tacos = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "highTacos", 1, 50),
            Inputs(end, null, [tacosIdentity], []));
        assert(tacos.Total == 2 && tacos.Rows.All(row => row.Kind == "asin" && row.Metrics.Tacos == "0.16" && row.Currency == "EUR"),
            "ASIN TACOS uses total sales in the region currency");

        // ---- unmapped market evidence is counted per identity, window and filter, never guessed into a region ----
        var unmappedAsins = new[] { new AnomalyUnmappedAsin("account-1", "B0AAA"), new AnomalyUnmappedAsin("account-1", "B0BBB") };
        var unmapped = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins));
        assert(unmapped.Quality.UnassessableCount == 2 && unmapped.Quality.Reasons.Contains(AnomalyCodes.UnmappedMarket)
               && unmapped.Completeness == "unavailable", "Unmapped marketplace evidence is counted as unassessable");
        var unmappedEu = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "EU", "", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins));
        assert(unmappedEu.Quality.AssessedCount == 0, "A region filter excludes evidence that has no region");
        var unmappedProfit = OverviewAnomalyEvaluation.Build(new AnomalyQuery("profit", "all", "", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins));
        assert(unmappedProfit.Quality.AssessedCount == 4 && unmappedProfit.Quality.UnassessableCount == 4,
            "An unmapped marketplace identity counts once for each profit window (d7 and d14)");
        var unmappedFiltered = OverviewAnomalyEvaluation.Build(new AnomalyQuery("profit", "all", "B0ZZZ", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins));
        assert(unmappedFiltered.Quality.AssessedCount == 0, "Unmapped evidence respects the ASIN filter");
        var unmappedCampaigns = new[]
        {
            new AnomalyUnmappedCampaign("account-1", "market-tr", "SP", "campaign-9", [(period.D7Start, "B0AAA")])
        };
        var unmappedAds = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins, unmappedCampaigns));
        assert(unmappedAds.Quality.AssessedCount == 6 && unmappedAds.Quality.UnassessableCount == 6,
            "Advertising counts unmapped TACOS windows and unmapped campaign windows");
        var unmappedAdsFiltered = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "B0AAA", "all", 1, 50),
            Inputs(end, null, [], [], unmappedAsins, unmappedCampaigns));
        assert(unmappedAdsFiltered.Quality.AssessedCount == 4,
            "The advertising unmapped count follows the ASIN filter per evaluated window");

        // Mapped region evidence plus another unmapped marketplace is never presented as a complete aggregation.
        var bothEvidence = OverviewAnomalyEvaluation.Build(new AnomalyQuery("turnover", "all", "", "all", 1, 50),
            Inputs(end, null, [many[0]], [], [new AnomalyUnmappedAsin("account-1", "B00000")]));
        assert(bothEvidence.Quality.AssessedCount == 2 && bothEvidence.Completeness == "partial"
               && bothEvidence.Quality.Reasons.Contains(AnomalyCodes.UnmappedMarket),
            "A region-placed ASIN with extra unmapped marketplace evidence is reported as incomplete, not fully aggregated");

        // ---- response shape with the production serializer ----
        var sampleIdentity = Identity(period, "account-1", "UK", "B0AAA", 1000m,
            date => Day(date, 1m, 40m, 4m, 500m, 10m, 1m, 6m));
        var sampleQuery = new AnomalyQuery("turnover", "all", "", "all", 1, 50);
        var sample = OverviewAnomalyEvaluation.Build(sampleQuery,
            Inputs(end, "2026-03-10T02:00:00Z", [sampleIdentity], []));
        var json = JsonSerializer.Serialize(sample, new JsonSerializerOptions(JsonSerializerDefaults.Web));

        // A campaign sample covers the row keys that only exist on a campaign row (campaign is null on an ASIN row).
        var campaignSample = OverviewAnomalyEvaluation.Build(new AnomalyQuery("advertising", "all", "", "all", 1, 50),
            Inputs(end, "2026-03-10T02:00:00Z", [], [campaign with { CampaignId = "sample-campaign" }]));
        var campaignJson = JsonSerializer.Serialize(campaignSample, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var labelledJson = JsonSerializer.Serialize(OverviewAnomalyEvaluation.Build(
                new AnomalyQuery("advertising", "all", "", "all", 1, 50), Inputs(end, null, [], [labelledCampaign])),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(json.Contains("\"queryEcho\":{\"section\":\"turnover\",\"region\":\"all\",\"asin\":\"\",\"rule\":\"all\",\"page\":1,\"pageSize\":50}", StringComparison.Ordinal),
            "queryEcho keeps the contract keys and order");
        assert(json.Contains("\"businessDate\":\"2026-03-11\",\"endDate\":\"2026-03-10\"", StringComparison.Ordinal),
            "businessDate is the current Asia/Shanghai business day while endDate stays yesterday");
        assert(json.Contains("\"windows\":{\"d7\":{\"start\":\"2026-03-04\",\"end\":\"2026-03-10\"},\"d14\":{\"start\":\"2026-02-25\",\"end\":\"2026-03-10\"}}", StringComparison.Ordinal),
            "d7 and d14 windows are explicit");
        assert(json.Contains("\"campaign\":null", StringComparison.Ordinal) && json.Contains("\"previousNetMargin\":null", StringComparison.Ordinal),
            "Not-applicable keys are explicit nulls");
        assert(json.Contains("\"sellableDaysState\":\"finite\"", StringComparison.Ordinal) && json.Contains("\"zeroSalesDays\":null", StringComparison.Ordinal),
            "Turnover states are serialised with the contract keys");
        assert(json.Contains("\"metrics\":{\"impressions\":\"3500\",\"clicks\":\"70\",\"ctr\":\"0.02\",", StringComparison.Ordinal),
            "Metrics are decimal strings and ratios are fractions");
        assert(json.Contains("\"dailySales\":[{\"date\":\"2026-03-04\",\"units\":\"1\"}", StringComparison.Ordinal)
               && json.Contains("\"coverage\":{\"state\":\"complete\",\"missingDates\":[],\"reasonCodes\":[]}", StringComparison.Ordinal),
            "Seven dated sales values and a complete coverage block are serialised");
        assert(json.Contains("\"quality\":{\"assessedCount\":1,\"unassessableCount\":0,\"reasons\":[]}", StringComparison.Ordinal),
            "Quality counts are serialised as numbers");
        assert(json.Contains("\"ruleCoverage\":[{\"ruleCode\":\"slowStock\",\"state\":\"complete\",\"missingDates\":[],\"reasonCodes\":[]}]", StringComparison.Ordinal),
            "The triggered-rule proof is serialised additively after the broader coverage block");
        assert(campaignJson.Contains("\"shopName\":null,\"siteCode\":null,\"siteName\":null,\"marketName\":null", StringComparison.Ordinal),
            "Absent campaign labels are explicit nulls, never guessed display text");
        assert(labelledJson.Contains("\"shopName\":\"Shop One\",\"siteCode\":\"DE\",\"siteName\":\"Germany\",\"marketName\":\"Amazon Germany\"", StringComparison.Ordinal),
            "Exact campaign shop/site/market labels are serialised for the frontend parser");
        var productJson = JsonSerializer.Serialize(productBuild, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(productJson.Contains(
                   "\"asins\":[\"B0AAA\"],\"shopName\":null,\"siteCode\":null,\"siteName\":null,\"marketName\":null," +
                   "\"products\":[{\"asin\":\"B0AAA\",\"imageUrl\":\"https://img.example/a.jpg\",\"title\":\"Product A\"}]",
                   StringComparison.Ordinal),
            "Campaign products are serialised additively after the unchanged asins string array");
        assert(campaignJson.Contains("\"asins\":[\"B0AAA\"]", StringComparison.Ordinal)
               && campaignJson.Contains("\"products\":[{\"asin\":\"B0AAA\",\"imageUrl\":null,\"title\":null}]", StringComparison.Ordinal),
            "campaign.asins keeps its exact string array while products stays a separate list of per-ASIN nulls without listings");
        string[] dtoKeys =
        [
            "queryEcho", "section", "region", "asin", "rule", "page", "pageSize", "businessDate", "endDate", "stockAsOf",
            "windows", "d7", "d14", "start", "end", "total", "completeness", "quality", "assessedCount", "unassessableCount",
            "reasons", "warnings", "rows", "key", "kind", "sourceAccount", "title", "imageUrl", "campaign", "marketId",
            "campaignId", "adType", "name", "asins", "shopName", "siteCode", "siteName", "marketName", "ruleCodes",
            "periodDays", "currency", "available", "weightedDailyUnits", "sellableDays", "sellableDaysState", "zeroSalesDays",
            "dailySales", "date", "units", "metrics", "impressions", "clicks", "ctr", "adOrders", "cvr", "adSpend", "cpa",
            "sales", "netProfit", "netMargin", "tacos", "previousNetMargin", "coverage", "state", "missingDates",
            "reasonCodes", "ruleCoverage", "ruleCode", "products"
        ];
        assert(dtoKeys.All(key => json.Contains("\"" + key + "\":", StringComparison.Ordinal)
                                  || campaignJson.Contains("\"" + key + "\":", StringComparison.Ordinal)),
            "The synthetic samples contain every public DTO key for the frontend parser");

        var sampleDirectory = Environment.GetEnvironmentVariable("ANOMALY_SAMPLE_DIR");
        if (string.IsNullOrWhiteSpace(sampleDirectory)) sampleDirectory = Environment.GetEnvironmentVariable("PI_SCRATCH_DIR");
        if (!string.IsNullOrWhiteSpace(sampleDirectory))
        {
            Directory.CreateDirectory(sampleDirectory);
            var path = Path.Combine(sampleDirectory, "overview-anomalies-sample.synthetic.json");
            File.WriteAllText(path, json);
            File.WriteAllText(Path.Combine(sampleDirectory, "overview-anomalies-sample.campaign.synthetic.json"), campaignJson);
            File.WriteAllText(Path.Combine(sampleDirectory, "overview-anomalies-sample.campaign-labelled.synthetic.json"),
                labelledJson);
            File.WriteAllText(Path.Combine(sampleDirectory, "overview-anomalies-sample.campaign-products.synthetic.json"),
                productJson);
            File.WriteAllText(path.Replace(".json", ".txt", StringComparison.Ordinal),
                "SYNTHETIC SAMPLE. This JSON was produced offline by the focused offline checks from hand-built inputs and the" +
                Environment.NewLine + "same System.Text.Json web defaults the /api/overview/anomalies endpoint serialises with. It is not" +
                Environment.NewLine + "real SQL or API output and proves no database state." + Environment.NewLine);
            assert(File.Exists(path), "The synthetic sample response was written for contract integration");
        }

        Console.WriteLine(JsonSerializer.Serialize(new { anomalyChecks = "passed", sample = "synthetic" }));
    }

    private static AnomalyInputs Inputs(DateOnly end, string? stockAsOf, IReadOnlyList<AnomalyAsinInput> asins,
        IReadOnlyList<AnomalyCampaignInput> campaigns, IReadOnlyList<AnomalyUnmappedAsin>? unmappedAsins = null,
        IReadOnlyList<AnomalyUnmappedCampaign>? unmappedCampaigns = null) =>
        new(end, stockAsOf, asins, campaigns, unmappedAsins ?? [], unmappedCampaigns ?? []);

    private static AnomalyDay Day(DateOnly date, decimal? units, decimal? sales = 0m, decimal? netProfit = 0m,
        decimal? impressions = 0m, decimal? clicks = 0m, decimal? orders = 0m, decimal? spend = 0m, string[]? reasons = null) =>
        new(date, units, sales, netProfit, impressions, clicks, orders, spend, reasons ?? []);

    private static List<AnomalyCampaignDay> CampaignDays(AnomalyPeriod period, Func<DateOnly, AnomalyCampaignDay> factory)
    {
        var days = new List<AnomalyCampaignDay>();
        for (var date = period.D14Start; date <= period.D14End; date = date.AddDays(1)) days.Add(factory(date));
        return days;
    }

    private static List<AnomalyDay> Days(AnomalyPeriod period, Func<DateOnly, AnomalyDay> factory)
    {
        var days = new List<AnomalyDay>();
        for (var date = period.D14Start; date <= period.D14End; date = date.AddDays(1)) days.Add(factory(date));
        return days;
    }

    private static AnomalyAsinInput Identity(AnomalyPeriod period, string account, string region, string asin, decimal? available,
        Func<DateOnly, AnomalyDay> factory) =>
        new(account, region, asin, available is not null, available, null, null, true, Days(period, factory));
}
