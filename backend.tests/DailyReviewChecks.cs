using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.DrEvaluate;

namespace Yfn.Workbench.Checks;

public static class DailyReviewChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var date = new DateOnly(2026, 11, 5);
        var p = new DrPeriods(date);
        assert(p.D7 == (new DateOnly(2026, 10, 29), new DateOnly(2026, 11, 4)) &&
               p.D14 == (new DateOnly(2026, 10, 22), new DateOnly(2026, 11, 4)), "Independent baseline excludes analysis day");
        assert(new BdPeriods(date).D7.End == date, "Existing diagnostic window remains unchanged");
        assert(Required(1, .03m) == 34 && Required(1, .08m) == 13 && Required(1, .05m) == 20, "Click needs use ceiling");
        assert(Required(1, 0) is null && Required(1, null) is null, "No finite needs from zero/unknown rate");
        assert(SearchThreshold(.05m) == 17 && SearchThreshold(0) is null, "Search uplift is one percentage point");
        assert(Compare(2, 2.3m) == "lower" && Compare(.05m, .05m) == "equal" && Compare(null, 0) == "unknown", "Exact comparison, no tolerance or null-to-zero");
        var money = new BdMoneyContext("a", "original", new RateBook(), new ConversionTracker());
        BdSaleFact Fact(DateOnly day, decimal units = 2, decimal orders = 2, decimal adOrders = 1.2m,
            decimal? profit = 10, decimal? refund = 0, decimal? spend = 10) =>
            new("ASIN", day, "EUR", Currency.Month(day), units, orders, 40, 36, profit, spend, 20, 24, 240, adOrders, 0, refund, 0);
        var facts = Enumerable.Range(1, 14).Select(i => Fact(date.AddDays(-i))).Append(Fact(date, 1, 1, 1)).ToArray();
        var days = facts.Select(f => f.Date).ToHashSet();
        BdWindowMetricsDto W((DateOnly Start, DateOnly End) window, BdSaleFact[]? data = null) =>
            BusinessDiagnosticsQueries.DailyReviewSalesWindow(window, data ?? facts, money, days);
        var row = Summary("ASIN", null, null, "EUR", W(p.Yesterday), W(p.D7), W(p.D14));
        assert(row.SalesState == "low" && Number(row.DailyUnits7) == 2, "Yesterday1 vs baseline2 is low");
        assert(Number(row.RealizedPrice) == 36 && Number(row.BaselinePrice) == 18, "Price uses actual sales / units, not listed sales");
        assert(row.Planning.ObservedAdShare == .6m && Number(row.Planning.TargetAdOrders) == 1 && Number(row.Planning.RequiredClicks) == 20,
            "2 daily units at60% becomes1 planned ad order and20 clicks");
        assert(Number(row.Planning.RequiredImpressions) == 200, "Required impressions use aggregate CTR");
        var half = facts.Select(f => f with { AdOrders = 1.5m }).ToArray();
        assert(Number(Summary("ASIN", null, null, "EUR", W(p.Yesterday, half), W(p.D7, half), W(p.D14, half)).Planning.TargetAdOrders) == 2,
            "1.5 planned orders round half upward");
        var low = facts.Select(f => f with { Units = .5m }).ToArray();
        assert(Number(Summary("ASIN", null, null, "EUR", W(p.Yesterday, low), W(p.D7, low), W(p.D14, low)).Planning.TargetAdOrders) == 1,
            "At most one daily unit plans one ad order without rewriting attribution");
        var unitsNotOrders = facts.Select(f => f with { Units = 4, Orders = 2, AdOrders = 1 }).ToArray();
        var different = Summary("ASIN", null, null, "EUR", W(p.Yesterday, unitsNotOrders), W(p.D7, unitsNotOrders), W(p.D14, unitsNotOrders));
        assert(different.Planning.ObservedAdShare == .5m && Number(different.Planning.TargetAdOrders) == 2,
            "True order share divides by orders, not product units");
        var missingDay = facts.Where(f => f.Date != date.AddDays(-2)).ToArray();
        assert(Summary("ASIN", null, null, "EUR", W(p.Yesterday, missingDay), W(p.D7, missingDay), W(p.D14, missingDay)).SalesState == "unknown",
            "Missing baseline day blocks comparison rather than averaging available days");
        var empty = W(p.Yesterday, []);
        assert(empty.Metrics.Units is null && empty.Metrics.NetProfit is null && empty.Metrics.Clicks is null, "Empty scope stays null, not zero");
        var unverified = BusinessDiagnosticsQueries.DailyReviewSalesWindow(p.D7, facts, money, new HashSet<DateOnly>());
        assert(!Covered(unverified), "Actual rows without publication proof are not complete");
        var noRefundField = facts.Select(f => f with { RefundAmount = null }).ToArray();
        assert(Summary("ASIN", null, null, "EUR", W(p.Yesterday, noRefundField), W(p.D7, noRefundField), W(p.D14, noRefundField)).SalesState == "low",
            "Missing refund field does not erase known sales comparison");
        DrLoss L(decimal profit, decimal? refund, decimal? ad) => Loss(W(p.Yesterday, [Fact(date, profit: profit, refund: refund, spend: ad)]));
        assert(L(-20, 30, 80).State == "refund", "Refund addback alone turns profit positive");
        var both = L(-50, 30, 80);
        assert(both.State == "refundAndAdvertising" && Number(both.AfterRefund) == -20 && Number(both.AfterAdvertising) == 60,
            "Refund then advertising addback preserves arithmetic");
        assert(both.RefundShare == 30m / 110m && both.AdvertisingShare == 80m / 110m, "Shares divide by addback sum, not net loss");
        assert(L(-50, 0, 80).State == "advertising" && L(-150, 30, 80).State == "pricingCandidate", "No-refund and residual-loss branches");
        assert(L(-30, 30, 80).State == "breakeven" && L(0, 0, 80).State == "breakeven", "Exact zero is explicitly breakeven");
        assert(L(-20, null, 80).State == "insufficient", "Unknown refund is not no-refund");
        assert(PriceAdvice("higher", "higher") == "raise" && PriceAdvice("higher", "lower") == "suggestRaise" &&
               PriceAdvice("equal", "equal") == "smallRaise" && PriceAdvice("lower", "lower") == "none", "Four defined price recommendations");
        assert(PriceAdvice("lower", "higher") == "undefined", "Unspecified price combination remains undefined");
        var streak = Enumerable.Range(0, 4).Select(i => (date.AddDays(-i), (decimal?)10, (decimal?)0)).ToArray();
        assert(Ineffective(streak, date, .05m), "Four consecutive10-click zero-order days hit two-order threshold");
        assert(!Ineffective(streak.Take(3).ToArray(), date, .05m) && !Ineffective(streak, date, 0), "Three days and zero baseline do not trigger");
        assert(!Ineffective([(date, null, 0), ..streak.Skip(1)], date, .05m), "Missing clicks cannot establish zero-order streak");
        var budget = BudgetUsageQueries.BuildPeriod(p.D7.Start, p.D7.End,
            Enumerable.Range(0, 7).Select(i => new BudgetUsageFact(p.D7.Start.AddDays(i), i == 0 ? 90 : 1, i == 0 ? 100 : 10)));
        assert(budget.Usage == 96m / 160m, "Budget period uses sum spend/sum daily budget");
        assert(BusinessDiagnosticsQueries.DailyReviewTermKey("\tBlue ring ") == "Blue ring" &&
               BusinessDiagnosticsQueries.DailyReviewTermKey("Blue ring") != BusinessDiagnosticsQueries.DailyReviewTermKey("blue ring"),
            "Cross-campaign exact term key trims edges but preserves spelling");
        var nodes = Nodes(row, Loss(row.Yesterday));
        assert(nodes.Single(n => n.Id == "G1").Parents.Contains("S-normal") && nodes.Single(n => n.Id == "G1").Parents.Contains("P-profit") &&
               nodes.Single(n => n.Id == "A2").Parents.Contains("L3"), "Explicit sales/profit branches use one linked advertising chain");
        assert(PriceMatrix().Rows.Length == 9 && PriceMatrix().Rows.Count(r => r.State == "insufficient") == 5, "Price matrix shows all nine cases with five undefined");
        var unknownNodes = Nodes(Summary("ASIN", null, null, "EUR", empty, W(p.D7), W(p.D14)), Loss(empty));
        assert(unknownNodes.Single(n => n.Id == "R0").State == "insufficient", "Unknown profit does not mark loss analysis inapplicable");
        assert(unknownNodes.Single(n => n.Id == "A0").State == "insufficient", "Missing advertising evidence is not clear");
        assert(nodes.Single(n => n.Id == "S-low").State == "triggered" && nodes.Single(n => n.Id == "S-normal").State == "clear" &&
               nodes.Single(n => n.Id == "S0").Title.Contains("销量不足"), "Sales conclusion identifies which branch triggered");
        assert(nodes.Count(n => n.Id.StartsWith("P1-", StringComparison.Ordinal)) == 9 &&
               PriceMatrix().Rows.All(r => r.Label.Length > 0), "All price combinations are visible and item labels are nonempty");
        assert(new[] { "C1", "C2", "C3", "C4", "C4a", "C4campaign", "C5", "G2", "G3", "G4", "C4-positive", "C4-zero", "C4-exact" }
               .All(id => nodes.Single(n => n.Id == id).State == "notLoaded"), "Every unloaded advertising branch remains visible");
        assert(nodes.Select(n => n.Id).Distinct().Count() == nodes.Length &&
               nodes.All(n => n.Parents.All(parent => nodes.Any(pn => pn.Id == parent))), "Full ASIN path has unique nodes and resolvable parents");
        assert(unknownNodes.Single(n => n.Id == "S-normal").State == "insufficient" &&
               unknownNodes.Single(n => n.Id == "S-low").State == "insufficient", "Missing sales cannot select either mutually exclusive branch");
        var normal = row with { SalesState = "normal" };
        var normalNodes = Nodes(normal, Loss(normal.Yesterday));
        assert(normalNodes.Single(n => n.Id == "S-normal").State == "triggered" && normalNodes.Single(n => n.Id == "L2-higher").State == "notApplicable",
            "Normal sales trigger growth and retain inactive low-sales branches");
        assert(AggregateState(new[] { "clear", "insufficient" }) == "insufficient" &&
               AggregateState(new[] { "candidate", "clear" }) == "candidate", "Loaded rule summaries retain insufficient or candidate evidence");
        assert(DataNote(empty).Contains("无记录") && DataNote(unverified).Contains("发布覆盖不足"), "Missing values disclose their evidence reason without zero filling");
        DrTableRow[] evidenceRows =
        [
            new("history", "gebläse mit akku", new() { ["clicks"] = null, ["clicks7"] = null, ["clicks14"] = "7" }, "insufficient"),
            new("campaign-remainder", "差额", new() { ["spend"] = "3" }, "candidate"),
            new("week", "7天有记录", new() { ["clicks7"] = "2" }, "insufficient"),
            new("today-zero", "昨日真实零点击", new() { ["clicks"] = "0" }, "clear"),
            new("today", "昨日有点击", new() { ["clicks"] = "3" }, "clear")
        ];
        var orderedEvidence = OrderAdRows(evidenceRows);
        assert(orderedEvidence.Select(r => r.Key).SequenceEqual(["today-zero", "today", "week", "history", "campaign-remainder"]),
            "Recent evidence precedes historical-only targets; real zero remains known and remainder stays last");
        assert(orderedEvidence.Single(r => r.Key == "history").Values["clicks14"] == "7" &&
               orderedEvidence.Single(r => r.Key == "history").Values["clicks"] is null && orderedEvidence.Length == evidenceRows.Length,
            "Ordering retains every historical row and never relabels 14-day clicks as yesterday or zero");
    }
}
