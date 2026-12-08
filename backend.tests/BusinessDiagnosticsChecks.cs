using Microsoft.Extensions.DependencyInjection;
using System.Reflection;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.BusinessDiagnosticsContract;

namespace Yfn.Workbench.Checks;

// Focused offline checks of the business diagnostic cockpit (docs/business-diagnostics.md). No network, no database: the
// pure windows, threshold rules, trend classification, profit bridge, ranking and contract validation are exercised, and
// the last block writes clearly synthetic serialized DTO samples to the scratch directory for frontend cross-contract
// tests. Nothing here mocks the application or reads production data.
public static class BusinessDiagnosticsChecks
{
    private static BdSaleFact Sale(string asin, DateOnly date, decimal? units, decimal? sales, decimal? netProfit,
        decimal? adSpend = null, decimal? clicks = null, decimal? adOrders = null, decimal? refundAmount = null,
        string? currency = "USD") =>
        new(asin, date, currency, new DateOnly(date.Year, date.Month, 1), units, null, sales, null, netProfit,
            adSpend, null, clicks, null, adOrders, null, refundAmount, null);

    private static BdMoneyContext Original(string account = "acct-a") =>
        new(account, "original", new RateBook(), new ConversionTracker());


    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private static readonly Type Queries = typeof(BusinessDiagnosticsQueries);
    private static string Sql(string field) => (string)Queries.GetField(field, Private)!.GetValue(null)!;
    // Every @name the statement references must exist in the argument set the route really passes; a missing binding is a
    // runtime failure that only a live request would otherwise reveal.
    private static string[] Parameters(string sql)
    {
        var names = new SortedSet<string>(StringComparer.Ordinal);
        for (var at = sql.IndexOf('@'); at >= 0; at = sql.IndexOf('@', at + 1))
        {
            var end = at + 1;
            while (end < sql.Length && (char.IsLetterOrDigit(sql[end]) || sql[end] == '_')) end++;
            if (end > at + 1) names.Add(sql[(at + 1)..end]);
        }
        return names.ToArray();
    }
    // The real argument set of one request of this shop, taken from the shipped builder instead of a copy.
    private static Dictionary<string, object?> SalesArgsFor()
    {
        var shop = new BusinessDiagnosticsQueries.ShopScope("acct-a", "m1", "UK", "resolved",
            null, null, null, null, 1);
        var method = Queries.GetMethod("SalesArgs", Private)!;
        return (Dictionary<string, object?>)method.Invoke(null,
            [shop, (new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 30))])!;
    }
    public static void Run(Action<bool, string> assert)
    {
        var end = new DateOnly(2026, 3, 10);
        var periods = BdPeriods.Ending(end);

        // ---- windows: every window ends on the selected endDate and the segments never overlap ----
        assert(periods.D7 == (new DateOnly(2026, 3, 4), end), "d7 is end-6..end");
        assert(periods.D14 == (new DateOnly(2026, 2, 25), end), "d14 is end-13..end");
        assert(periods.D30 == (new DateOnly(2026, 2, 9), end), "d30 is end-29..end");
        assert(periods.Recent7 == periods.D7 && periods.Previous7 == (new DateOnly(2026, 2, 25), new DateOnly(2026, 3, 3))
               && periods.Earlier16 == (new DateOnly(2026, 2, 9), new DateOnly(2026, 2, 24)),
            "recent7/previous7/earlier16 are the disjoint 7+7+16 segments");
        assert(periods.PreviousDay == (new DateOnly(2026, 3, 9), new DateOnly(2026, 3, 9))
               && periods.PreviousWeekSameDay == (new DateOnly(2026, 3, 3), new DateOnly(2026, 3, 3)),
            "the two single-day comparisons are end-1 and end-7");
        assert(periods.DayCount(periods.D7) + periods.DayCount(periods.Previous7) + periods.DayCount(periods.Earlier16) == 30,
            "the three segments exactly tile the 30-day window");
        assert(periods.SegmentOf(new DateOnly(2026, 3, 10)) == BdSegments.Recent7
               && periods.SegmentOf(new DateOnly(2026, 3, 3)) == BdSegments.Previous7
               && periods.SegmentOf(new DateOnly(2026, 2, 24)) == BdSegments.Earlier16
               && periods.SegmentOf(new DateOnly(2026, 2, 9)) == BdSegments.Earlier16,
            "a date is placed in exactly one independent segment");

        // ---- change contract: a nonpositive profit base has no percentage but keeps its absolute delta ----
        var zeroBase = BdChangeDto.Of(5m, 0m);
        assert(zeroBase.BaselineState == "zero" && zeroBase.RelativeChange is null && zeroBase.Delta == "5",
            "a zero baseline keeps the absolute delta and no relative change");
        var negativeBase = BdChangeDto.Of(5m, -5m);
        assert(negativeBase.BaselineState == "negative" && negativeBase.RelativeChange is null && negativeBase.Delta == "10",
            "a negative baseline keeps the absolute delta and no relative change");
        var missingBase = BdChangeDto.Of(5m, null);
        assert(missingBase.BaselineState == "missing" && missingBase.Delta is null && missingBase.DeltaState == "missing",
            "a missing baseline is never treated as zero");
        var positiveBase = BdChangeDto.Of(150m, 100m);
        assert(positiveBase.RelativeChange == 0.5m && positiveBase.Delta == "50",
            "a positive baseline produces a decimal fraction relative change");

        // ---- totals: null propagation, real zero, and no cross-currency addition ----
        var missingProfit = BdTotals.FromSales(
            [Sale("B0A", end, 2m, 10m, null), Sale("B0A", end.AddDays(-1), 3m, 20m, 5m)], Original());
        assert(missingProfit.Units == 5m && missingProfit.NetProfit is null,
            "one unknown net profit leaves the window net profit unknown instead of zero");
        var realZero = BdTotals.FromSales([Sale("B0A", end, 0m, 0m, 0m)], Original());
        assert(realZero.Units == 0m && realZero.Sales == 0m && realZero.NetProfit == 0m,
            "a published zero stays a real zero");
        var mixed = BdTotals.FromSales(
            [Sale("B0A", end, 1m, 10m, 2m, currency: "USD"), Sale("B0A", end, 1m, 20m, 3m, currency: "EUR")], Original());
        assert(mixed.Sales is null && mixed.NetProfit is null && mixed.Units == 2m
               && mixed.Reasons.Contains(BdCodes.MixedCurrencyOriginal),
            "original-currency mode never adds two currencies and keeps the counts");
        var unknownCurrency = BdTotals.FromSales([Sale("B0A", end, 1m, 10m, 2m, currency: null)], Original());
        assert(unknownCurrency.Sales is null && unknownCurrency.Reasons.Contains(BdCodes.MissingFx),
            "an unknown currency code leaves the money unknown, never guessed");
        var sameCurrency = BdTotals.FromSales(
            [Sale("B0A", end, 1m, 10m, 2m), Sale("B0A", end, 1m, 20m, 3m)], Original());
        assert(sameCurrency.Sales == 30m && sameCurrency.NetProfit == 5m && sameCurrency.Currency == "USD",
            "one source currency is added without any rate");

        // ---- conversion: monthly account-scoped rates, zero needs no rate ----
        var march = new DateOnly(2026, 3, 1);
        var book = new RateBook();
        book.Add("acct-a", new RateCell("USD", 7m, "custom", march));
        var converted = BdTotals.FromSales([Sale("B0A", end, 1m, 10m, 2m)],
            new BdMoneyContext("acct-a", "CNY", book, new ConversionTracker()));
        assert(converted.Sales == 70m && converted.NetProfit == 14m, "money is converted with the account monthly rate");
        var otherAccount = BdTotals.FromSales([Sale("B0A", end, 1m, 10m, 2m)],
            new BdMoneyContext("acct-b", "CNY", book, new ConversionTracker()));
        assert(otherAccount.Sales is null && otherAccount.Reasons.Contains(BdCodes.MissingFx),
            "another account's rate never converts this account's money");
        var otherMonth = BdTotals.FromSales([Sale("B0A", new DateOnly(2026, 2, 28), 1m, 10m, 2m)],
            new BdMoneyContext("acct-a", "CNY", book, new ConversionTracker()));
        assert(otherMonth.Sales is null, "a missing business month is never filled from another month");
        var zeroNoRate = BdTotals.FromSales([Sale("B0A", end, 0m, 0m, 0m)],
            new BdMoneyContext("acct-a", "CNY", book, new ConversionTracker()));
        assert(zeroNoRate.Sales == 0m, "a real zero needs no exchange rate");
        var adTotals = BdTotals.FromAds([new BdAdFact(end, "USD", march, 100m, 10m, 0m, -5m, 0m)],
            new BdMoneyContext("acct-a", "CNY", book, new ConversionTracker()));
        assert(adTotals.AdSpend == 35m && adTotals.Sales is null && adTotals.Units is null,
            "ad money follows the absolute convention and a campaign-grain total carries no sales identity");

        // ---- profit bridge: exact arithmetic decomposition and an unallocated residual ----
        var current = new[] { Sale("B0A", end, 10m, 100m, 20m, adSpend: 5m) };
        var baseline = new[] { Sale("B0A", end.AddDays(-1), 8m, 80m, 24m, adSpend: 2m) };
        var bridgeFacts = current.Concat(baseline).ToArray();
        var bridge = BdEvaluate.Bridge((end, end), periods.PreviousDay, bridgeFacts, Original());
        assert(bridge.UnitEconomics.VolumeEffect == "6" && bridge.UnitEconomics.UnitEconomicsEffect == "-10"
               && bridge.UnitEconomics.Reconciled,
            "volume and unit-economics effects sum exactly to the net-profit delta");
        assert(bridge.UnallocatedResidual.Amount == "21" && bridge.UnallocatedResidual.AlternativeAmount is null,
            "the residual uses final profit after ads; the obsolete opposite-convention alternative is null");
        assert(bridge.Convention.State == "userConfirmed" && bridge.Convention.NetProfitIncludesAdSpend == true
               && !bridge.UnallocatedResidual.DeductionClaimed
               && bridge.UnallocatedResidual.ReasonCodes.Contains(BdCodes.CogsNotTyped)
               && !bridge.UnallocatedResidual.ReasonCodes.Contains(BdCodes.NetProfitInclusionUnconfirmed),
            "the final-profit convention is user-confirmed without inventing a typed fee breakdown");
        assert(bridge.Scenario.ProfitChangeBeforeAdMovement == "-1" && bridge.Scenario.ProfitChangeAfterAdMovement is null,
            "advertising is added back for accounting and never deducted a second time");
        assert(bridge.Lines.Any(line => line.Code == "salesDelta" && line.Amount == "20")
               && bridge.Lines.Any(line => line.Code == "adSpendDelta" && line.Amount == "3"),
            "the bridge lists the confirmed sales and ad-spend deltas");
        var undefinedBridge = BdEvaluate.Bridge((end, end), periods.PreviousDay,
            [Sale("B0A", end, 0m, 0m, 0m)], Original());
        assert(undefinedBridge.UnitEconomics.Reconciled == false && undefinedBridge.UnallocatedResidual.Amount is null,
            "a zero-unit or missing baseline never fabricates a decomposition");

        // ---- profit bridge: a repeating per-unit quotient must still reconcile exactly ----
        // Live defect evidence: 58 units / 9577.950 net profit against 48 units / 8127.150. Re-multiplying the rounded
        // per-unit averages produced -242.35624999999999999999999986 and reconciled=false; deriving the second
        // contribution from the observed delta is algebraically the same effect and closes the Decimal equality.
        var roundedBridge = BdEvaluate.Bridge((end, end), periods.PreviousDay,
            [Sale("B0A", end, 58m, 42065.40m, 9577.950m), Sale("B0A", end.AddDays(-1), 48m, 36385.20m, 8127.150m)],
            Original());
        assert(roundedBridge.UnitEconomics.VolumeEffect == "1693.156250"
               && roundedBridge.UnitEconomics.UnitEconomicsEffect == "-242.356250"
               && roundedBridge.UnitEconomics.Reconciled
               && roundedBridge.Lines.Where(line => line.Code is "volumeEffect" or "unitEconomicsEffect")
                   .All(line => line.EvidenceState == BdEvidence.Confirmed),
            "the unit-economics effect is netProfitDelta - volumeEffect so a repeating per-unit quotient cannot break the reconciliation");
        var missingUnitsBridge = BdEvaluate.Bridge((end, end), periods.PreviousDay,
            [Sale("B0A", end, 10m, 100m, 20m)], Original());
        assert(missingUnitsBridge.UnitEconomics.VolumeEffect is null
               && missingUnitsBridge.UnitEconomics.UnitEconomicsEffect is null
               && !missingUnitsBridge.UnitEconomics.Reconciled,
            "missing baseline units leave both arithmetic effects unknown instead of fabricating a split");

        // ---- segment comparability and trend classification ----
        var complete = new BdCoverageDto("complete", 7, 7, [], []);
        var partial = new BdCoverageDto("partial", 7, 6, ["2026-03-05"], [BdCodes.CoverageIncomplete]);
        (BdTotals, BdCoverageDto) Load(decimal? recentProfit, decimal? previousProfit) => recentProfit is null && previousProfit is null
            ? (new BdTotals(), partial)
            : (BdTotals.FromSales([], Original()), complete);
        BdTrendDto Trend(decimal? recentProfit, decimal? previousProfit, BdCoverageDto recentCoverage) =>
            BdEvaluate.Trend(periods, window =>
            {
                var target = window.Start == periods.Recent7.Start ? recentProfit : previousProfit;
                var totals = BdTotals.FromSales([Sale("B0A", window.Start, 10m, 100m, target)], Original());
                return (totals, target is null ? partial : recentCoverage);
            }, BdEvaluate.ProfitSegmentState, "synthetic", BdProvenance.SalesAsin);
        var persistent = Trend(-5m, -5m, complete);
        assert(persistent.Classification == BdTrendClass.PersistentPoor && persistent.EvidenceState == BdEvidence.Confirmed,
            "a poor unit in both disjoint segments is persistentPoor");
        assert(Trend(-5m, 5m, complete).Classification == BdTrendClass.RecentDeterioration,
            "a poor recent segment over an acceptable previous one is recentDeterioration");
        assert(Trend(5m, -5m, complete).Classification == BdTrendClass.Recovering,
            "an acceptable recent segment over a poor previous one is recovering");
        assert(Trend(5m, 5m, complete).Classification == BdTrendClass.Stable, "two acceptable segments are stable");
        var uncovered = Trend(-5m, -5m, partial);
        assert(uncovered.Classification == BdTrendClass.Insufficient && uncovered.EvidenceState == BdEvidence.Insufficient
               && uncovered.ReasonCodes.Contains(BdCodes.SegmentNotComparable),
            "incomplete coverage cannot support a classification");
        var unknownSegment = Trend(-5m, null, complete);
        assert(unknownSegment.Classification == BdTrendClass.Insufficient,
            "an unknown previous segment leaves the trend unassessable");
        assert(uncovered.Segments.Count == 3 && uncovered.Segments.Select(segment => segment.Code).SequenceEqual(BdSegments.All),
            "the three independent segments are always returned in order");

        // ---- advertising segment rules: sample and coverage gates ----
        var noOrderClicks = BdTotals.FromAds([new BdAdFact(end, "USD", march, 1000m, 40m, 0m, 12m, 0m)], Original());
        var poorAd = BdEvaluate.AdSegmentState(noOrderClicks, complete);
        assert(poorAd.Poor, "more than 30 clicks without an order is a poor advertising segment");
        var fewClicks = BdTotals.FromAds([new BdAdFact(end, "USD", march, 100m, 10m, 0m, 2m, 0m)], Original());
        var thinSample = BdEvaluate.AdSegmentState(fewClicks, complete);
        assert(!thinSample.Comparable && thinSample.Reasons.Contains(BdCodes.InsufficientSample),
            "a thin click base can never support a poor classification");
        var lowCvr = BdTotals.FromAds([new BdAdFact(end, "USD", march, 1000m, 25m, 0.4m, 4m, 5m)], Original());
        var lowCvrState = BdEvaluate.AdSegmentState(lowCvr, complete);
        assert(lowCvrState.Poor && lowCvrState.Comparable, "a conversion rate below 2% with 20+ clicks is poor");
        var exactTwoPercent = BdTotals.FromAds([new BdAdFact(end, "USD", march, 1000m, 25m, 0.5m, 4m, 5m)], Original());
        assert(!BdEvaluate.AdSegmentState(exactTwoPercent, complete).Poor, "exactly 2% is not below the 2% boundary");

        // ---- findings: thresholds, evidence state and operands ----
        var stockSlow = new BdStockEvidence("UK", "resolved", 900m, "present", "2026-03-10T00:00:00Z",
            10m, 10m, 10m, 10m, 90m, "finite", 70m, 140m, 300m, ["m1", "m2"], "complete", []);
        // A period-level claim is confirmed only on a full, verified window: every one of the seven days carries a row.
        var verifiedWeek = periods.Days(periods.Recent7).ToHashSet();
        var fullWeek = periods.Days(periods.Recent7).Select(day => Sale("B0A", day, 10m, 100m, -5m,
            adSpend: 8m, clicks: 31m, adOrders: 0m, refundAmount: 3m)).ToArray();
        var findings = BdEvaluate.Findings(periods, "B0A", fullWeek, Original(), stockSlow, true, null, verifiedWeek);
        var netLoss = findings.First(finding => finding.Code == "netLoss");
        assert(netLoss.Severity == BdSeverity.Critical && netLoss.EvidenceState == BdEvidence.Confirmed
               && netLoss.Operands.Any(operand => operand.Name == "netProfit7" && operand.Value == "-35"),
            "netLoss is confirmed on a complete verified 7-day window and lists its own operands");
        var partialLoss = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, -5m)], Original(),
            stockSlow, true, null, verifiedWeek).First(finding => finding.Code == "netLoss");
        assert(partialLoss.EvidenceState == BdEvidence.Suspected
               && partialLoss.ReasonCodes.Contains(BdCodes.CoverageIncomplete),
            "a single row of a partially covered 7-day window can never confirm a full-period net loss");
        var unverifiedLoss = BdEvaluate.Findings(periods, "B0A", fullWeek, Original(), stockSlow, true, null,
            verifiedWeek.Where(day => day != periods.Recent7.End).ToHashSet()).First(finding => finding.Code == "netLoss");
        assert(unverifiedLoss.EvidenceState == BdEvidence.Suspected,
            "rows on every day still cannot confirm a full-period claim while one publication day is unverified");
        assert(!findings.Any(finding => finding.Code == "lowNetMargin"), "a negative margin is reported once, not twice");
        var clicksFinding = findings.First(finding => finding.Code == "clicksNoOrders");
        assert(clicksFinding.EvidenceState == BdEvidence.Suspected && clicksFinding.Drill!.Level == BdLevels.Campaign
               && clicksFinding.Drill!.Parameters["campaignId"] is null,
            "clicks without orders stays suspected and drills to the campaign root instead of an invalid ad-group parent");
        assert(findings.Any(finding => finding.Code == "highAcosNotAssessed"
                                       && finding.ReasonCodes.Contains(BdCodes.NoGroundedBreakevenAcos)),
            "ACoS is returned without a guessed threshold");
        assert(findings.Any(finding => finding.Code == "refundObservation" && finding.EvidenceState == BdEvidence.Confirmed),
            "refund evidence is a supporting observation");
        assert(!findings.Any(finding => finding.Code == "slowStock"), "exactly 90 sellable days is not slow stock");
        var lowCvrWeek = periods.Days(periods.Recent7).Select(day => Sale("B0A", day, 10m, 100m, 5m,
            adSpend: 8m, clicks: 60m, adOrders: 1m)).ToArray();
        var lowCvrFinding = BdEvaluate.Findings(periods, "B0A", lowCvrWeek, Original(), stockSlow, true, null, verifiedWeek)
            .First(finding => finding.Code == "lowCvr");
        assert(lowCvrFinding.EvidenceState == BdEvidence.Suspected
               && lowCvrFinding.ReasonCodes.Contains(BdCodes.ProvisionalAttribution)
               && lowCvrFinding.Drill!.Level == BdLevels.Campaign
               && lowCvrFinding.Drill!.Parameters["campaignId"] is null,
            "lowCvr stays provisional attribution and points at the campaign root");
        var slowEvidence = stockSlow with { SellableDays = 91m, SellableDaysState = "finite" };
        var slowFindings = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, 20m)], Original(), slowEvidence, true, null);
        assert(slowFindings.Any(finding => finding.Code == "slowStock" && finding.EvidenceState == BdEvidence.Confirmed),
            "sellable days above 90 trigger slowStock");
        var lowEvidence = stockSlow with { SellableDays = 14m };
        var lowFindings = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, 20m)], Original(), lowEvidence, true, null);
        assert(lowFindings.Any(finding => finding.Code == "lowStock") && !lowFindings.Any(finding => finding.Code == "slowStock"),
            "low stock is reported independently of slow stock");
        var unassessableStock = BdStockEvidence.Unavailable("UK", "resolved", [BdCodes.MissingStock]);
        var stockless = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, 20m)], Original(), unassessableStock, true, null);
        assert(stockless.Any(finding => finding.Code == "stockUnassessable" && finding.EvidenceState == BdEvidence.Insufficient),
            "an unconstructible stock denominator is explicitly unassessable");
        var marginFacts = new[]
        {
            Sale("B0A", periods.Recent7.Start, 10m, 100m, 2m), Sale("B0A", periods.Previous7.Start, 10m, 100m, 10m)
        };
        var marginDrop = BdEvaluate.Findings(periods, "B0A", marginFacts, Original(), stockSlow, true, null)
            .First(finding => finding.Code == "marginDeterioration");
        assert(marginDrop.Threshold == "previousNetMargin - recentNetMargin >= 0.05"
               && marginDrop.EvidenceState == BdEvidence.Suspected && marginDrop.Caveat!.Contains("not fully covered"),
            "a margin drop over partially observed segments stays suspected instead of claiming both segments complete");
        var bothWeeks = periods.Days(periods.Recent7).Select(day => Sale("B0A", day, 10m, 100m, 2m))
            .Concat(periods.Days(periods.Previous7).Select(day => Sale("B0A", day, 10m, 100m, 10m))).ToArray();
        var bothVerified = periods.Days(periods.Recent7).Concat(periods.Days(periods.Previous7)).ToHashSet();
        var confirmedMargin = BdEvaluate.Findings(periods, "B0A", bothWeeks, Original(), stockSlow, true, null, bothVerified)
            .First(finding => finding.Code == "marginDeterioration");
        assert(confirmedMargin.EvidenceState == BdEvidence.Confirmed && confirmedMargin.Caveat!.Contains("disjoint and complete"),
            "a margin drop over two fully covered segments is confirmed");
        var tinyMargin = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, 3m)], Original(), stockSlow, true, null);
        assert(tinyMargin.Any(finding => finding.Code == "lowNetMargin"), "a 3% margin is below the 5% boundary");
        var zeroWeek = periods.Days(periods.Recent7).Select(day => Sale("B0A", day, 0m, 0m, 0m)).ToArray();
        var regionalZero = BdEvaluate.Findings(periods, "B0A", zeroWeek, Original(),
            stockSlow with { Units7 = 0m, Available = 100m }, true, null, verifiedWeek);
        assert(regionalZero.Any(finding => finding.Code == "noSalesWithPositiveStock"
                                           && finding.EvidenceState == BdEvidence.Confirmed),
            "a complete regional seven-day zero with positive stock confirms the regional no-sales claim");
        var regionalNonZero = BdEvaluate.Findings(periods, "B0A", zeroWeek, Original(),
            stockSlow with { Units7 = 5m, Available = 100m }, true, null, verifiedWeek);
        var shopOnly = regionalNonZero.First(finding => finding.Code == "noSalesWithPositiveStock");
        assert(shopOnly.EvidenceState == BdEvidence.Suspected && shopOnly.Severity == BdSeverity.Medium
               && shopOnly.Caveat!.Contains("not the regional demand"),
            "a zero of the selected shop alone stays shop-only while the region sold units");
        assert(!regionalNonZero.Any(finding => finding.Code == "noSalesWithPositiveStock"
                                               && finding.EvidenceState == BdEvidence.Confirmed),
            "regional nonzero units prevent a confirmed shop-zero regional alarm");
        var noSalesPartial = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 0m, 0m, 0m)], Original(),
            stockSlow with { Units7 = 0m, Available = 100m }, true, null, verifiedWeek)
            .First(finding => finding.Code == "noSalesWithPositiveStock");
        assert(noSalesPartial.EvidenceState == BdEvidence.Suspected,
            "a partial period cannot confirm a full seven-day no-sales claim");

        // ---- association: multi-ASIN groups are shared context and never allocated ----
        var exclusive = BdEvaluate.Association(["B0A"], "B0A");
        var mixedAssociation = BdEvaluate.Association(["B0A", "B0B"], "B0A");
        assert(exclusive.Status == "exclusive" && mixedAssociation.Status == "mixed"
               && mixedAssociation.AsinCount == 2 && mixedAssociation.Caveat is not null,
            "the product report establishes exclusive and mixed associations by exact identity");
        assert(BdEvaluate.Association(["B0B"], "B0A").Status == "unrelated"
               && BdEvaluate.Association([], "B0A").Status == "unknown",
            "unrelated and unknown associations are distinct");
        var mixedFindings = BdEvaluate.Findings(periods, "B0A", [Sale("B0A", end, 10m, 100m, 20m)], Original(),
            stockSlow, true, mixedAssociation);
        var shared = mixedFindings.First(finding => finding.Code == "sharedCampaignContext");
        assert(shared.EvidenceState == BdEvidence.Suspected
               && shared.ReasonCodes.Contains(BdCodes.SharedGroupSpendNotAllocated)
               && shared.Operands.All(operand => operand.Unit == "count"),
            "shared group spend is context only and is never turned into an ASIN amount");
        assert(shared.Caveat is not null && shared.Caveat.Contains("never added across levels"),
            "the drill caveat states that report grains are not additive");

        // ---- stock: exact source-location dedupe, then one sum per identity ----
        var stockRows = new[]
        {
            new AnomalyStockRow("acct-a", "UK", "B0A", 1, 1, 1, 10m, "t", null, new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc)),
            new AnomalyStockRow("acct-a", "UK", "B0A", 1, 1, 1, 10m, "t", null, new DateTime(2026, 3, 2, 0, 0, 0, DateTimeKind.Utc)),
            new AnomalyStockRow("acct-a", "UK", "B0A", 1, 2, 1, 5m, "t", null, new DateTime(2026, 3, 2, 0, 0, 0, DateTimeKind.Utc)),
            new AnomalyStockRow("acct-a", "EU", "B0A", 1, 1, 1, 7m, "t", null, new DateTime(2026, 3, 2, 0, 0, 0, DateTimeKind.Utc))
        };
        var position = OverviewAnomalyEvaluation.AggregateStock(stockRows).FirstOrDefault(row => row.Region == "UK");
        assert(position is not null && position.Available == 15m,
            "the same source location is counted once while the shared warehouse total is summed once per identity");
        assert(OverviewAnomalyEvaluation.AggregateStock(
                   [new AnomalyStockRow("acct-a", "UK", "B0A", 1, 1, 1, null, null, null, null)]).Single().Available is null,
            "an unknown stock quantity is never turned into zero");
        var stockSlowDto = BdEvaluate.Stock(periods, "acct-a", "m1", "B0A", stockSlow);
        assert(stockSlowDto.SellableDaysState == "finite" && stockSlowDto.SlowStock == false
               && stockSlowDto.AsOfKind == "currentSnapshot" && stockSlowDto.Caveat.Contains("current regional snapshot"),
            "the stock block keeps the current snapshot separate from the historical sales endDate");
        var sharedStock = BdEvaluate.Stock(periods, "acct-a", "m1", "B0A",
            stockSlow with { DenominatorState = "complete", DenominatorMarkets = ["m1", "m2"] });
        assert(sharedStock.DenominatorMarkets.Count == 2 && sharedStock.Definition.Contains("0.30"),
            "the existing weighted 3/7/14 stock definition is preserved");

        // ---- regional demand accumulator: the first real row initializes, later marketplaces add, null/negative stays unknown ----
        // The read-level SQL already constrains the exact source account, dimension, ASIN cohort and mapped marketplaces,
        // so this accumulator owns only one ASIN/day value.
        var regionalTotals = new Dictionary<(string Asin, DateOnly Date), decimal?>();
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end, 3m);
        assert(regionalTotals[("B0A", end)] == 3m,
            "the FIRST real regional row of a day initializes it with its actual units instead of null");
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end, 2m);
        assert(regionalTotals[("B0A", end)] == 5m, "a second marketplace of the same day adds to the same ASIN/day");
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end.AddDays(-1), null);
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end.AddDays(-1), 4m);
        assert(regionalTotals[("B0A", end.AddDays(-1))] is null,
            "an unknown units partial keeps the whole ASIN/day unknown even after a later known row");
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end.AddDays(-2), -1m);
        assert(regionalTotals[("B0A", end.AddDays(-2))] is null,
            "a negative daily units partial is rejected and never becomes a valid positive aggregate");
        BusinessDiagnosticsQueries.AddRegionalUnits(regionalTotals, "B0A", end.AddDays(-3), 0m);
        assert(regionalTotals[("B0A", end.AddDays(-3))] == 0m, "a published zero-units row stays a real zero");

        // ---- regional stock denominator: actual-row gate, true zero rows, bounded 30-day read and daily averages ----
        var regionMarkets = new[] { "m1", "m2" };
        var euShop = new BusinessDiagnosticsQueries.ShopScope("acct-a", "m1", "EU", "resolved", "Shop", "Market", "DE",
            "Germany", 18);
        assert(euShop.Currency is null && euShop.CurrencyReason == BusinessDiagnosticsQueries.ShopScope.CurrencyNotProven,
            "no shop currency hint is derived from the EU warehouse region: the PL/SE/TR marketplaces keep null and a reason");

        BusinessDiagnosticsQueries.RegionalDemand Demand(
            IEnumerable<(string Asin, string Market, DateOnly Date, decimal? Units)> rows, IReadOnlyList<string> markets,
            IReadOnlySet<DateOnly> verified, IEnumerable<(string Market, DateOnly Date)>? emptyScopes = null)
        {
            var totals = new Dictionary<(string Asin, DateOnly Date), decimal?>();
            var present = new HashSet<(string, string, DateOnly)>();
            foreach (var row in rows)
            {
                present.Add((row.Asin, row.Market, row.Date));
                BusinessDiagnosticsQueries.AddRegionalUnits(totals, row.Asin, row.Date, row.Units);
            }
            return new BusinessDiagnosticsQueries.RegionalDemand(totals, present, markets.ToHashSet(),
                (emptyScopes ?? []).ToHashSet(), verified, periods.D30);
        }
        var loadedDays = periods.Days(periods.D30).ToHashSet();
        var otherAsinOnly = Demand(periods.Days(periods.D30).Select(day => ("B0B", "m1", day, (decimal?)4m)), regionMarkets,
            loadedDays);
        var otherAsinEvidence = BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, otherAsinOnly);
        assert(otherAsinEvidence.Units30 is null && otherAsinEvidence.WeightedDailyUnits is null
               && otherAsinEvidence.ReasonCodes.Contains(BdCodes.MissingSalesDays),
            "another ASIN's row or a global complete report never proves this ASIN's absent day: it stays unknown, not zero");
        var trueZero = Demand(periods.Days(periods.D30).Select(day => ("B0A", "m1", day, (decimal?)0m)), regionMarkets,
            loadedDays);
        var zeroEvidence = BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, trueZero);
        assert(zeroEvidence.Units30 == 0m && zeroEvidence.DailyUnits14 == 0m && zeroEvidence.WeightedDailyUnits == 0m
               && zeroEvidence.SellableDaysState == "infinite",
            "a real published zero row keeps zero regional demand instead of becoming unknown");
        var steady = Demand(periods.Days(periods.D30).Select(day => ("B0A", "m1", day, (decimal?)3m)), ["m1"], loadedDays);
        var steadyEvidence = BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, steady);
        assert(steadyEvidence.DailyUnits3 == 3m && steadyEvidence.DailyUnits7 == 3m && steadyEvidence.DailyUnits14 == 3m
               && steadyEvidence.Units7 == 21m && steadyEvidence.Units14 == 42m && steadyEvidence.Units30 == 90m
               && steadyEvidence.WeightedDailyUnits == 3m,
            "dailyUnits3/7/14 are daily averages of the same window sums the weighted score receives");
        var d14Only = Demand(periods.Days(periods.D14).Select(day => ("B0A", "m1", day, (decimal?)3m)), ["m1"],
            periods.Days(periods.D14).ToHashSet());
        var d14OnlyEvidence = BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, d14Only);
        assert(d14OnlyEvidence.Units30 is null && d14OnlyEvidence.WeightedDailyUnits == 3m
               && d14OnlyEvidence.DailyUnits14 == 3m && d14OnlyEvidence.SellableDays == 100m / 3m,
            "a missing optional D30 day never invalidates a fully supported 14-day weighted denominator");
        var partialMarkets = Demand(periods.Days(periods.D14).Select(day => ("B0A", "m1", day, (decimal?)3m)), regionMarkets,
            new HashSet<DateOnly>());
        assert(BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, partialMarkets)
                   .WeightedDailyUnits is null,
            "an absent marketplace without exact empty-scope evidence keeps the regional day unknown");
        var emptyScopes = regionMarkets.SelectMany(market => periods.Days(periods.D14).Select(day => (market, day)));
        var allEmpty = Demand([], regionMarkets, new HashSet<DateOnly>(), emptyScopes);
        assert(BusinessDiagnosticsQueries.StockEvidence(periods, euShop, "B0A", 100m, null, allEmpty).Units14 == 0m,
            "exact published-empty scopes of every mapped marketplace prove a real regional zero");

        // ---- ranking: severity sum, top cap and unassessable counting ----
        BdEvaluate.AsinCandidate Candidate(string asin, decimal? profit, bool unassessable)
        {
            var findings = unassessable
                ? (IReadOnlyList<BdFindingDto>)[new BdFindingDto("netProfitUnassessable", "profit", BdSeverity.Info,
                    BdEvidence.Insufficient, "t", "d", BdEvaluate.Window(periods.Recent7), [], null, null, null, null, [])]
                : BdEvaluate.Findings(periods, asin, [Sale(asin, end, 10m, 100m, profit, clicks: 40m, adOrders: 0m)],
                    Original(), stockSlow, true, null);
            return new BdEvaluate.AsinCandidate(asin, null, null, findings,
                BdTotals.FromSales([Sale(asin, end, 10m, 100m, profit)], Original()), stockSlow, []);
        }
        var candidates = new[]
        {
            Candidate("B0LOSS", -10m, false), Candidate("B0THIN", 3m, false), Candidate("B0OK", 40m, false),
            Candidate("B0UNKNOWN", null, true)
        };
        var (ranking, summary) = BdEvaluate.Rank(candidates);
        assert(ranking.TotalAssessed == 3 && ranking.TotalUnassessable == 1 && ranking.Top.Count == 3,
            "unassessable ASINs are counted, not ranked");
        assert(ranking.Top[0].Asin == "B0LOSS" && ranking.Top[0].Severity == BdSeverity.Critical
               && ranking.Top[0].FindingCodes.Contains("netLoss"),
            "the largest confirmed severity is ranked first");
        assert(summary.IssueGroups.Any(group => group.Code == "netLoss" && group.AsinCount == 1)
               && summary.SpendCaveat.Contains("never added across levels"),
            "issue groups aggregate findings and keep the non-overlapping spend caveat");
        var many = Enumerable.Range(0, 20).Select(index => Candidate($"B0{index:00}", -1m - index, false)).ToArray();
        assert(BdEvaluate.Rank(many).Ranking.Top.Count == TopRiskCount && BdEvaluate.Rank(many).Ranking.Truncated,
            "the risk ranking is bounded to the top 12 and says it was truncated");

        // ---- contract validation of the scoped drill ----
        var businessDate = new DateOnly(2026, 3, 11);
        assert(!TryCommon(null, "m1", null, null, businessDate, out _, out _), "sourceAccount is required");
        assert(!TryCommon("acct-a", null, null, null, businessDate, out _, out _), "marketId is required");
        assert(!TryCommon("acct-a", "m1", "2026-13-40", null, businessDate, out _, out _), "an invalid endDate is rejected");
        assert(!TryCommon("acct-a", "m1", "2026-03-11", null, businessDate, out _, out var future)
               && future.Contains("2026-03-10"),
            "endDate may not pass the last complete business day and the refusal names that day");
        assert(TryCommon("acct-a", "m1", null, null, businessDate, out var defaults, out _)
               && defaults.EndDate == new DateOnly(2026, 3, 10) && defaults.DisplayCurrency == "original",
            "endDate defaults to yesterday and the display currency to original");
        assert(TryCommon("acct-a", "m1", "2026-02-20", "EUR", businessDate, out var explicitScope, out _)
               && explicitScope.EndDate == new DateOnly(2026, 2, 20) && explicitScope.DisplayCurrency == "EUR",
            "a bounded historic end date and a supported currency are accepted");
        assert(!TryCommon("acct-a", "m1", null, "JPY", businessDate, out _, out _), "an unsupported currency is rejected");
        var request = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref request, "B0A", "adGroup", null, null, null, null, null, null, null, out _),
            "adGroup requires its parent campaignId");
        var adGroup = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(TryAdvertising(ref adGroup, "B0A", "adGroup", "SP", "c1", null, null, null, null, null, out _)
               && adGroup.Level == BdLevels.AdGroup && adGroup.CampaignId == "c1",
            "adGroup is accepted with its exact parent identity");
        var target = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref target, "B0A", "target", null, "c1", null, null, null, null, null, out _),
            "target requires its parent adGroupId");
        var targetWithoutFamily = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref targetWithoutFamily, "B0A", "target", null, "c1", "g1", null, "t1", null, null, out _),
            "a targetId without an explicit family is rejected because keyword_id and target_id differ");
        var searchTerm = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(TryAdvertising(ref searchTerm, "b0a", "searchTerm", "SP", "c1", "g1", "keyword", "k1", "2", "100", out _)
               && searchTerm.Asin == "B0A" && searchTerm.TargetFamily == BdFamilies.Keyword
               && searchTerm.TargetId == "k1" && searchTerm.Page == 2 && searchTerm.PageSize == 100,
            "the search-term drill normalizes the ASIN and validates every parent identity");
        var badLevel = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref badLevel, "B0A", "placement", null, null, null, null, null, null, null, out _),
            "an unsupported drill level is rejected");
        var badPage = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref badPage, "B0A", "campaign", adType: null, campaignId: null, adGroupId: null,
            targetFamily: null, targetId: null, page: "0", pageSize: null, out _), "a page below 1 is rejected");
        var badPageSize = new BdRequest("acct-a", "m1", end, "CNY", "B0A", BdLevels.Campaign, "all", "", "", BdFamilies.All, "", 1, 50);
        assert(!TryAdvertising(ref badPageSize, "B0A", "campaign", adType: null, campaignId: null, adGroupId: null,
            targetFamily: null, targetId: null, page: null, pageSize: "500", out _), "a pageSize above the bound is rejected");
        assert(!TryAsin(ref request, "  ", out _), "a blank ASIN is rejected instead of substituted");

        // ---- identity: keyword_id and target_id are different namespaces and never merged ----
        assert(BdAdIdentity.Family("keyword") == BdFamilies.Keyword && BdAdIdentity.Family("search_target") == BdFamilies.ProductTarget,
            "report kinds map to their own identifier family");
        assert(BdAdIdentity.TargetId("keyword", "k1", null) == "k1" && BdAdIdentity.TargetId("target", null, "k1") == "k1",
            "the same text in the two identifier namespaces stays two identities");
        var keywordKey = BdAdIdentity.Key("target", "acct-a", "m1", "SP", "c1", "g1", BdFamilies.Keyword, "k1", null);
        var targetKey = BdAdIdentity.Key("target", "acct-a", "m1", "SP", "c1", "g1", BdFamilies.ProductTarget, "k1", null);
        assert(keywordKey != targetKey, "same named keyword and product target never collapse into one identity");
        assert(BdAdIdentity.NormalizeTerm("  Blue   Ring ") == BdAdIdentity.NormalizeTerm("blue   ring"),
            "search-term spelling is normalized case-insensitively for identity only");

        // ---- ASIN advertising scope: exact actual-ad-type campaign/group membership, no campaign-level union ----
        var adEvidence = new[]
        {
            new BdAdEvidence("SP", "c1", "g1", "b0a"),
            new BdAdEvidence("SP", "c1", "g2", "B0B"),
            new BdAdEvidence("SP", "c2", "g3", "B0B"),
            new BdAdEvidence("SP", "c3", "", "B0A"),
            new BdAdEvidence("SB", "c1", "g1", "B0B"),
            new BdAdEvidence("SP", "c1", "g2", "B0A")
        };
        var adScope = BdAdScope.Of(adEvidence, "B0A");
        assert(adScope.AllowsCampaign("SP", "c1") && adScope.AllowsCampaign("SP", "c3")
               && !adScope.AllowsCampaign("SP", "c2"),
            "only the campaigns whose product evidence advertises the selected ASIN are in scope");
        assert(adScope.AllowsGroup("SP", "c1", "g1") && adScope.AllowsGroup("SP", "c1", "g2")
               && !adScope.AllowsGroup("SP", "c2", "g3"),
            "a deeper level is in scope only through its exact ad group, never through the campaign");
        assert(!adScope.AllowsGroup("SP", "c3", null) && !adScope.AllowsGroup("SP", "c3", "")
               && !adScope.AllowsGroup("SP", "c1", "g4"),
            "a blank or unpublished ad group never becomes a usable join key");
        assert(!adScope.AllowsCampaign("SB", "c1") && !adScope.AllowsGroup("SB", "c1", "g1")
               && !adScope.AllowsGroup("SB", "c1", "g2"),
            "the same campaign and ad group ids under SP and SB stay two different identities");
        assert(adScope.HasCampaign("c1") && adScope.HasGroup("c1", "g1") && !adScope.HasGroup("c1", "g4"),
            "an unrelated parent identity is rejected while an associated group of the same campaign is accepted");
        assert(adScope.CampaignKeys().Contains("SP|c1") && adScope.CampaignKeys().Contains("SP|c3")
               && !adScope.CampaignKeys().Contains("SP|c2") && !adScope.CampaignKeys().Contains("SB|c1"),
            "the SQL scope keys carry the actual ad type and only the associated published campaigns");
        assert(adScope.GroupKeys().Contains("SP|c1|g2") && !adScope.GroupKeys().Contains("SP|c2|g3")
               && adScope.GroupKeys().Length == 2,
            "the mixed group appears exactly once and the unrelated group never appears");

        // ---- exact interface codes and window-aware coverage ----
        assert(BdInterfaces.Codes(BdLevels.Campaign, BdFamilies.All, "SP").SequenceEqual(["040"])
               && BdInterfaces.Codes(BdLevels.Campaign, BdFamilies.All, "all").SequenceEqual(["040", "035", "038"])
               && BdInterfaces.Codes(BdLevels.AdGroup, BdFamilies.All, "SB").Length == 0
               && BdInterfaces.Codes(BdLevels.Target, BdFamilies.Keyword, "SB").SequenceEqual(["048"])
               && BdInterfaces.Codes(BdLevels.SearchTerm, BdFamilies.ProductTarget, "all").SequenceEqual(["053"]),
            "each level, family and ad type selects exactly its own interfaces; a missing one stays refused");
        var loadWindow = periods.Load;
        var allDays = periods.Days(loadWindow).ToHashSet();
        assert(BdEvaluate.PublicationComplete(allDays, loadWindow)
               && !BdEvaluate.PublicationComplete(allDays.Where(day => day != loadWindow.Start).ToHashSet(), loadWindow),
            "publication evidence is required for every day of the window, not only for its end date");
        var coveredNoRows = BdEvaluate.Coverage(loadWindow, [], true, []);
        assert(coveredNoRows.State == BdCoverageState.NoRecord && coveredNoRows.MissingDates.Count == 30,
            "a covered window without any row of the object is noRecord, not a missing report day");
        assert(BdEvaluate.Coverage(loadWindow, [], false, []).State == BdCoverageState.Unavailable,
            "an unverified window without rows is unavailable");
        var partialCoverage = BdEvaluate.Coverage(loadWindow, allDays, true, [BdCodes.MissingSalesValues]);
        assert(partialCoverage.State == BdCoverageState.Partial
               && partialCoverage.ReasonCodes.Contains(BdCodes.MissingSalesValues),
            "a missing value inside a full window can never be called complete");
        assert(BdEvaluate.Coverage(loadWindow, allDays, false, []).State == BdCoverageState.Partial,
            "all days present without verified publication stays partial");
        assert(BdEvaluate.Coverage(loadWindow, allDays, true, []).State == BdCoverageState.Complete,
            "a fully present and verified window is complete");
        assert(BdEvaluate.Coverage(loadWindow, allDays, true, [BdCodes.CohortTruncated]).State != BdCoverageState.Complete,
            "a truncated read can never be reported as complete coverage");

        // ---- advertising read cap: detected, never presented as a full total ----
        assert(!BusinessDiagnosticsContract.RowCapExceeded(BusinessDiagnosticsContract.AdRowLimit)
               && BusinessDiagnosticsContract.RowCapExceeded(BusinessDiagnosticsContract.AdRowLimit + 1),
            "one row over the advertising read cap is detected instead of silently truncating the level");

        // ---- read shape: one product-report read, account-scoped scans, every SQL parameter bound ----
        assert(Queries.GetMethod("ReadCampaignRoots", Private)!.GetParameters()
                .Any(parameter => parameter.ParameterType == typeof(IReadOnlyList<BdAdEvidence>)),
            "asin detail: the campaign roots receive the request's product-report evidence instead of reading the same rows again");
        var publication = Sql("SalesPublicationSql");
        var saleArgs = SalesArgsFor();
        assert(publication.Contains("AND f.source_account=@account", StringComparison.Ordinal) &&
               publication.Contains("AND c.source_account=@account", StringComparison.Ordinal),
            "publication gate: the coverage read and its actual-row aggregate are both scoped to the requested account");
        assert(publication.Contains("coalesce(a.actual_rows,0) AS actual_rows", StringComparison.Ordinal) &&
               publication.Contains("c.projected_at IS NOT NULL AS projected", StringComparison.Ordinal) &&
               publication.Contains("WHERE c.interface_code=@code AND c.dimension=@dimension", StringComparison.Ordinal) &&
               publication.Contains("a.source_account=c.source_account AND a.batch_id=c.batch_id AND a.business_date=c.business_date", StringComparison.Ordinal),
            "publication gate: the publication identity, its projected flag and the real published row count are unchanged");
        assert(Parameters(publication).All(saleArgs.ContainsKey),
            "publication gate: the shipped argument set binds every parameter the scoped statement references");
        assert(publication.Contains("WITH actual_rows AS MATERIALIZED (", StringComparison.Ordinal) &&
               publication.Contains("publications AS MATERIALIZED (", StringComparison.Ordinal),
            "publication gate: both inputs are evaluated once instead of rescanning the full fact aggregate per publication");
        assert(!Parameters(publication).Contains("asin") && !Parameters(publication).Contains("market") &&
               publication.Contains("GROUP BY f.source_account, f.batch_id, f.business_date", StringComparison.Ordinal),
            "publication gate: the real row count remains full-account, all-market and unfiltered by requested ASIN");

        // Execute the actual ASIN endpoint filter offline: safe 504, no retry, and no conversion of caller cancellation
        // or unrelated failures into timeout. No application, database or HTTP listener is started.
        using (var services = new Microsoft.Extensions.DependencyInjection.ServiceCollection().BuildServiceProvider())
        {
            var http = new Microsoft.AspNetCore.Http.DefaultHttpContext { RequestServices = services };
            var invocation = new Microsoft.AspNetCore.Http.DefaultEndpointFilterInvocationContext(http);
            var filter = (Func<Microsoft.AspNetCore.Http.EndpointFilterInvocationContext,
                Microsoft.AspNetCore.Http.EndpointFilterDelegate, ValueTask<object?>>)
                Queries.GetMethod("AsinReadTimeout", Private)!.CreateDelegate(typeof(Func<Microsoft.AspNetCore.Http.EndpointFilterInvocationContext,
                    Microsoft.AspNetCore.Http.EndpointFilterDelegate, ValueTask<object?>>));
            foreach (var failure in new Exception[] { new TimeoutException("private database detail"),
                         new Npgsql.NpgsqlException("private database detail", new TimeoutException("private connection detail")) })
            {
                var calls = 0;
                var reply = filter(invocation, _ => { calls++; return ValueTask.FromException<object?>(failure); }).AsTask().GetAwaiter().GetResult();
                var status = reply as Microsoft.AspNetCore.Http.IStatusCodeHttpResult;
                var value = reply as Microsoft.AspNetCore.Http.IValueHttpResult;
                var json = JsonSerializer.SerializeToElement(value?.Value);
                assert(status?.StatusCode == 504 && json.GetProperty("code").GetString() == "readTimeout" && calls == 1,
                    "asin timeout: returns explicit readTimeout 504 after one read, never a retry or empty success");
                assert(!json.ToString().Contains("private", StringComparison.Ordinal),
                    "asin timeout: database exception details never enter the response");
            }
            foreach (var failure in new Exception[] { new InvalidOperationException("not timeout"),
                         new Npgsql.NpgsqlException("not timeout"), new OperationCanceledException() })
            {
                Exception? propagated = null;
                try { filter(invocation, _ => ValueTask.FromException<object?>(failure)).AsTask().GetAwaiter().GetResult(); }
                catch (Exception error) { propagated = error; }
                assert(ReferenceEquals(propagated, failure), "asin timeout: unrelated errors and cancellations propagate unchanged");
            }
            http.RequestAborted = new CancellationToken(true);
            var canceledRead = new Npgsql.NpgsqlException("caller canceled", new TimeoutException());
            Exception? canceledError = null;
            try { filter(invocation, _ => ValueTask.FromException<object?>(canceledRead)).AsTask().GetAwaiter().GetResult(); }
            catch (Exception error) { canceledError = error; }
            assert(ReferenceEquals(canceledError, canceledRead), "asin timeout: caller cancellation is not relabeled as a server timeout");
            http.RequestAborted = CancellationToken.None;
            var success = Microsoft.AspNetCore.Http.Results.Ok(new { complete = true });
            assert(ReferenceEquals(filter(invocation, _ => ValueTask.FromResult<object?>(success)).AsTask().GetAwaiter().GetResult(), success),
                "asin timeout: successful results pass through unchanged");
        }
        var shopsSql = Sql("ShopsSql");
        assert(shopsSql.Contains("AND (@account='' OR source_account=@account)", StringComparison.Ordinal),
            "shops: the warehouse region evidence is read for one account, and an empty account leaves the options route unfiltered");
        assert(shopsSql.Contains("CASE WHEN count(DISTINCT f.region)=1 THEN min(f.region) END AS region", StringComparison.Ordinal) &&
               shopsSql.Contains("count(DISTINCT f.region) AS region_count", StringComparison.Ordinal) &&
               shopsSql.Contains("SELECT DISTINCT ON (source_account, market_id)", StringComparison.Ordinal),
            "shops: the region-ambiguity rule and the latest-row labels are unchanged");

        // ---- conversion block is built after the calculations ----
        var fxBook = new RateBook();
        fxBook.Add("acct-a", new RateCell("USD", 7m, "custom", march));
        var fxMoney = new BdMoneyContext("acct-a", "CNY", fxBook, new ConversionTracker());
        var beforeConversion = JsonSerializer.SerializeToElement(BdConversion.Block("CNY", fxMoney, null));
        assert(beforeConversion.GetProperty("applied").GetString() == "CNY"
               && beforeConversion.GetProperty("rates").GetArrayLength() == 0
               && beforeConversion.GetProperty("rateAsOf").ValueKind == JsonValueKind.Null,
            "a conversion block built before the calculations cannot claim rates it has not used yet");
        BdTotals.FromSales([Sale("B0A", end, 1m, 10m, 2m)], fxMoney);
        var afterConversion = JsonSerializer.SerializeToElement(BdConversion.Block("CNY", fxMoney, null));
        assert(afterConversion.GetProperty("rates").GetArrayLength() == 1
               && afterConversion.GetProperty("rateAsOf").GetString() == "2026-03"
               && afterConversion.GetProperty("unavailableReason").ValueKind == JsonValueKind.Null,
            "the conversion block is built after the tracker really used the monthly rate");
        var partialMoney = new BdMoneyContext("acct-a", "CNY", fxBook, new ConversionTracker());
        BdTotals.FromSales([Sale("B0A", end, 1m, 10m, 2m, currency: "EUR")], partialMoney);
        var partialBlock = JsonSerializer.SerializeToElement(BdConversion.Block("CNY", partialMoney, null));
        assert(partialBlock.GetProperty("unavailableReason").GetString()!.Contains("部分金额")
               && partialBlock.GetProperty("rates").GetArrayLength() == 0,
            "a partially converted response states the missing rate instead of presenting complete conversion");

        // ---- dashboard ad comparison: campaign grain on both sides, sales grain unchanged ----
        var campaignDay = new BdAdFact(end, "USD", march, 900m, 40m, 0m, 100m, 0m);
        var campaignPrev = new BdAdFact(periods.PreviousDay.End, "USD", march, 900m, 40m, 0m, 120m, 0m);
        var mergedCurrent = BdEvaluate.WithCampaignAds(
            BdTotals.FromSales([Sale("B0A", end, 10m, 200m, 20m, adSpend: 50m)], Original()),
            BdTotals.FromAds([campaignDay], Original()));
        var adComparison = BdEvaluate.AdComparison(periods.PreviousDay,
            [Sale("B0A", periods.PreviousDay.End, 10m, 200m, 20m, adSpend: 50m)], [campaignPrev], Original(), true, true,
            mergedCurrent);
        assert(adComparison.Changes["adSpend"].Current == "100" && adComparison.Changes["adSpend"].Previous == "120"
               && adComparison.Changes["adSpend"].Delta == "-20",
            "the KPI ad delta compares campaign-grain ad spend on both sides, never 072 against campaign");
        assert(adComparison.Changes["netProfit"].Current == "20" && adComparison.Changes["netProfit"].Previous == "20",
            "the sales fields of the same comparison keep the 072 sales identity");
        assert(adComparison.Baseline.Metrics.Provenance == BdProvenance.SalesAsinCampaignAds
               && adComparison.Baseline.Metrics.Provenance.Contains("report_kind=campaign"),
            "the comparison baseline states both provenances instead of one ambiguous grain");
        assert(mergedCurrent.AdSpend == 100m && mergedCurrent.Sales == 200m && mergedCurrent.NetProfit == 20m,
            "the merged totals keep the sales values and replace only the ad fields");

        // ---- synthetic serialized samples for frontend cross-contract tests ----
        assert(BdNotes.AdAttribution.Contains("never silently shifted back two days")
               && BdNotes.AiPending.Contains("no model") && BdNotes.Ai.Status == "pending" && BdNotes.Ai.NextVersion,
            "the contract states the endDate anchor, the pending AI capability and the no-model-call V1");

        var samples = new
        {
            synthetic = true,
            note = "SYNTHETIC samples only; no production data, no database and no model call produced these values.",
            generatedBy = "backend.tests --only business-diagnostics (final-profit redesign)",
            endDate = BdText.Date(end),
            yesterday = BdEvaluate.SalesWindow(periods.PreviousDay,
                [Sale("B0A", end.AddDays(-1), 12m, 240m, 18m, adSpend: 30m, clicks: 120m, adOrders: 6m)], Original(), true),
            comparison = BdChangeDto.Of(18m, -4m),
            trend = uncovered,
            bridge,
            findings,
            risk = ranking.Top.FirstOrDefault(),
            association = mixedAssociation,
            adScope = new
            {
                campaigns = adScope.CampaignKeys(),
                groups = adScope.GroupKeys(),
                selectedAsinExcluded = adScope.AllowsCampaign("SP", "c2") || adScope.AllowsGroup("SP", "c2", "g3")
            },
            interfaces = new { campaignSp = BdInterfaces.Codes(BdLevels.Campaign, BdFamilies.All, "SP"),
                adGroupSb = BdInterfaces.Codes(BdLevels.AdGroup, BdFamilies.All, "SB"),
                targetSbKeyword = BdInterfaces.Codes(BdLevels.Target, BdFamilies.Keyword, "SB") },
            campaignComparison = adComparison,
            conversionAfterCalculations = afterConversion,
            stock = stockSlowDto,
            query = new BdQueryEcho("dashboard", "acct-a", "m1",
                new BdShopDto("acct-a", "m1", "Synthetic Shop", "Synthetic Shop", "Synthetic Market", "GB", "United Kingdom",
                    "UK", "resolved", null, BusinessDiagnosticsQueries.ShopScope.CurrencyNotProven), null, BdText.Date(end), "2026-03-11", "CNY",
                null, null, null, null, null, null, null, null),
            advertisingChild = new BdAdChildDto(
                new BdAdIdentityDto(BdLevels.Target, targetKey, "acct-a", "m1", "SP", "c1", "g1", BdFamilies.Keyword,
                    null, "k1", null, null, "keyword", "GBP"),
                new BdAdLabelsDto("Synthetic Campaign", "Synthetic Group", "blue ring", "exact", null, "manual", null),
                new BdAdMetricsDto(
                    BdEvaluate.AdWindow(periods.D7, [new BdAdFact(end, "GBP", march, 900m, 40m, 0m, 12m, 0m)], Original(), true),
                    BdEvaluate.AdWindow(periods.D14, [new BdAdFact(end, "GBP", march, 900m, 40m, 0m, 12m, 0m)], Original(), true),
                    BdEvaluate.AdWindow(periods.D30, [new BdAdFact(end, "GBP", march, 900m, 40m, 0m, 12m, 0m)], Original(), true),
                    new Dictionary<string, BdWindowMetricsDto>()),
                uncovered, mixedAssociation,
                new BdCoverageDto("complete", 30, 30, [], []),
                Drill.Advertising("B0A", BdLevels.SearchTerm, "c1", "g1", BdFamilies.Keyword, "k1")),
            ai = BdNotes.Ai
        };
        var scratch = Environment.GetEnvironmentVariable("PI_SCRATCH_DIR");
        if (!string.IsNullOrWhiteSpace(scratch))
        {
            Directory.CreateDirectory(Path.Combine(scratch, "diagnostics-backend-fix2"));
            File.WriteAllText(Path.Combine(scratch, "diagnostics-backend-fix2", "business-diagnostics-samples.json"),
                JsonSerializer.Serialize(samples, new JsonSerializerOptions(JsonSerializerDefaults.Web)
                {
                    WriteIndented = true
                }));
        }
        assert(JsonSerializer.Serialize(samples, new JsonSerializerOptions(JsonSerializerDefaults.Web)).Length > 1000,
            "the representative DTO samples serialize with the web defaults the minimal API uses");
        BusinessDiagnosticsAnalysisChecks.Run(assert);
        _ = Load(0m, 0m);
    }
}
