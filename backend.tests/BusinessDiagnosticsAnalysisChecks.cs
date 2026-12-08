using System.Reflection;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

public static class BusinessDiagnosticsAnalysisChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var end = new DateOnly(2026, 3, 10);
        var p = BdPeriods.Ending(end);
        var money = new BdMoneyContext("acct-a", "original", new RateBook(), new ConversionTracker());
        BdSaleFact Sale(DateOnly date, decimal? profit = 0m, decimal? ads = 0m) =>
            new("B0A", date, "USD", new DateOnly(date.Year, date.Month, 1), 1m, null, 100m, null, profit,
                ads, null, null, null, null, null, null, null);
        var facts = Enumerable.Range(0, 30).Select(i => Sale(end.AddDays(-i), i < 7 ? 0m : 10m, i < 7 ? 0m : 5m)).ToArray();
        facts[0] = Sale(end, -100m, -150m);
        var verified = facts.Select(f => f.Date).ToHashSet();
        BdProfitDiagnosisDto Diagnose(IEnumerable<BdSaleFact> input, IReadOnlySet<DateOnly>? days = null) =>
            BdProfitAnalysis.Evaluate(p, "B0A", input.ToArray(), money, days ?? verified);
        var adLoss = Diagnose(facts);
        assert(adLoss.NetProfit == "-100" && adLoss.AdSpend == "150" && adLoss.ProfitBeforeAds == "50"
               && adLoss.Classification == "adSpendExceedsContribution", "final -100 plus absolute ASIN ad150 is addback50, never double-deducted -250");
        assert(adLoss.EvidenceState == BdEvidence.Confirmed && adLoss.ReasonCodes.Count == 0,
            "unknown unrelated impression/order/fee fields do not invalidate complete profit operands");
        assert(adLoss.AdSpendShare == 150m / 700m && adLoss.NetProfitPerUnit == -100m / 7m,
            "ad share uses GMV, unit profit uses positive observed units, neither is ACoS");
        var baseLoss = Diagnose(facts.Select(f => f.Date == end ? f with { AdSpend = 60m } : f));
        assert(baseLoss.ProfitBeforeAds == "-40" && baseLoss.Classification == "beforeAdsNonPositive", "negative addback prioritizes non-advertising profit inputs");
        assert(Diagnose(facts.Select(f => f.Date == end ? f with { AdSpend = 100m } : f)).Classification == "beforeAdsNonPositive",
            "zero addback belongs to the nonpositive branch, not positive contribution");
        assert(Diagnose(facts.Select(f => f.Date == end ? f with { NetProfit = 1m } : f)).Classification == "profitable"
               && Diagnose(facts.Select(f => f.Date == end ? f with { NetProfit = 0m } : f)).Classification == "breakEven",
            "positive final profit and true zero have separate outcomes");
        assert(Diagnose(facts.Select(f => f.Date == end ? f with { AdSpend = null } : f)).Classification == "insufficient"
               && Diagnose(facts.Select(f => f.Date == end ? f with { NetProfit = null } : f)).NetProfit is null,
            "missing key operands remain unknown, not inferred from totals");
        var empty = Diagnose([]);
        assert(empty.NetProfit is null && empty.AdSpend is null && empty.ProfitBeforeAds is null
               && empty.EvidenceState == BdEvidence.Insufficient, "no ASIN observations never produce a fabricated zero or break-even result");
        var partial = Diagnose(facts.Where(f => f.Date != end.AddDays(-1)));
        assert(partial.EvidenceState == BdEvidence.Suspected && partial.ReasonCodes.Contains(BdCodes.CoverageIncomplete),
            "a missing observed day downgrades the retained partial arithmetic");
        var unverified = Diagnose(facts, verified.Where(d => d != end).ToHashSet());
        assert(unverified.EvidenceState == BdEvidence.Suspected && unverified.ReasonCodes.Contains(BdCodes.PublicationNotVerified),
            "every date needs the relevant publication evidence");
        assert(Diagnose(facts.Select(f => f with { Units = 0m, Sales = 0m })).AdSpendShare is null
               && Diagnose(facts.Select(f => f with { Units = 0m })).NetProfitPerUnit is null,
            "nonpositive revenue or quantity denominators do not fabricate ratios");
        assert(Diagnose(facts.Append(Sale(end, -999m, 999m) with { Asin = "B0OTHER" })).NetProfit == "-100",
            "another ASIN is excluded from diagnosis operands");
        assert(adLoss.Changes["netProfit"].Previous == "70" && adLoss.Changes["profitBeforeAds"].Previous == "105"
               && adLoss.Window == BdEvaluate.Window(p.Recent7) && adLoss.BaselineWindow == BdEvaluate.Window(p.Previous7),
            "diagnosis compares the disjoint exact recent7 and previous7 accounting totals");
        var negativeBase = Diagnose(facts.Select(f => f.Date < p.Recent7.Start ? f with { NetProfit = -1m } : f));
        assert(negativeBase.Changes["netProfit"].RelativeChange is null && negativeBase.Changes["netProfit"].Delta == "-93",
            "a negative baseline retains its absolute delta without an invented relative percentage");
        var at = new DateTime(2026, 3, 11, 1, 50, 0, DateTimeKind.Utc);
        var r1 = new BdInventoryRow("acct-a", "EU", "B0A", 1, 1, 1, 10m, 4m, 2m, 5m, 2m, 0m, 3m, 2m, "Synthetic", null, at);
        var r2 = new BdInventoryRow("acct-a", "EU", "B0A", 1, 1, 2, 20m, 6m, 3m, 5m, 3m, 5m, 7m, 3m, null, null, at);
        var rows = new[] { r1, r2, r1, r1 with { Account = "acct-b", Available = 1000m }, r1 with { Region = "UK", Available = 2000m }, r1 with { Asin = "B0OTHER" } };
        var position = BdInventoryAnalysis.Aggregate(rows, "acct-a", "EU", "B0A")!;
        assert(position.Available == 30m && position.Reserved == 5m && position.Inbound == 10m,
            "physical source rows are counted once before any shop association, other account/region/ASIN excluded");
        assert(position.Aging.Denominator == "35" && position.Aging.BucketTotal == "35" && position.Aging.BalanceDifference == "0"
               && position.Aging.State == "complete", "aging denominator is available+reserved, not inbound");
        assert(position.Aging.Buckets.Select(b => b.Quantity).SequenceEqual(new[] { "10", "5", "5", "10", "5" })
               && position.Aging.Buckets[0].Ratio == 10m / 35m, "five exact non-overlapping source age buckets are retained with unnormalized ratios");
        var missing = BdInventoryAnalysis.Aggregate([r1, r2 with { Age31To60 = null, Inbound = null }], "acct-a", "EU", "B0A")!;
        assert(missing.Aging.Buckets[1].Quantity is null && missing.Aging.Buckets[1].Ratio is null
               && missing.Aging.BucketTotal is null && missing.Inbound is null && missing.Aging.State == "partial",
            "unknown source operands propagate without losing other known bucket values");
        var zero = BdInventoryAnalysis.Aggregate([r1 with { Available = 0m, Reserved = 0m, Age0To30 = 0m, Age31To60 = 0m, Age61To90 = 0m, Age91To180 = 0m, AgeOver180 = 0m }], "acct-a", "EU", "B0A")!;
        assert(zero.Available == 0m && zero.Aging.BucketTotal == "0" && zero.Aging.Buckets.All(b => b.Ratio is null),
            "real zero quantities remain zero while zero denominator ratios remain unknown");
        var mismatch = BdInventoryAnalysis.Aggregate([r1 with { Age0To30 = 20m }], "acct-a", "EU", "B0A")!;
        assert(mismatch.Aging.State == "partial" && mismatch.Aging.ReasonCodes.Contains("ageBalanceMismatch")
               && mismatch.Aging.Buckets[0].Ratio > 1m && mismatch.Aging.BalanceDifference == "15",
            "mismatching source stock is warned, not clipped or forced into100percent");
        var mixedTimes = BdInventoryAnalysis.Aggregate([r1, r2 with { PublishedAt = at.AddHours(-1) }], "acct-a", "EU", "B0A")!;
        assert(mixedTimes.AsOf == at && mixedTimes.ReasonCodes.Contains("mixedStockSnapshotTimes")
               && !position.ReasonCodes.Contains("mixedStockSnapshotTimes"), "scoped timestamp identifies mixed source publication times");
        assert(BdInventoryAnalysis.Aggregate([r1 with { Account = "acct-b" }], "acct-a", "EU", "B0A") is null,
            "absent selected stock never takes another account snapshot");
        var evidence = new BdStockEvidence("EU", "resolved", 30m, "present", BdText.Timestamp(at), 1m, 1m, 1m, 1m, 30m, "finite", 7m, 14m, 30m, ["m1"], "complete", []);
        var stock = BdEvaluate.Stock(p, "acct-a", "m1", "B0A", evidence, position);
        assert(stock.Available == "30" && stock.Inbound == "10" && stock.Reserved == "5" && stock.Aging == position.Aging,
            "real response stock mapper connects inbound/reserved/aging to the source aggregate");
        var flags = BindingFlags.NonPublic | BindingFlags.Static;
        var sql = (string)typeof(BusinessDiagnosticsQueries).GetField("StockSql", flags)!.GetValue(null)!;
        assert(sql.Contains("f.inbound") && sql.Contains("f.reserved") && sql.Contains("f.age_0_30") && sql.Contains("f.age_over_180")
               && !sql.Contains("JOIN mart.shops"), "query selects real inventory fields without expanding facts through marketplaces");
        WriteSample(p, facts, money, stock, adLoss);
    }

    private static void WriteSample(BdPeriods p, BdSaleFact[] facts, BdMoneyContext money, BdStockDto stock, BdProfitDiagnosisDto diagnosis)
    {
        var end = p.EndDate;
        var allDays = facts.Select(f => f.Date).ToHashSet();
        BdWindowMetricsDto Window((DateOnly Start, DateOnly End) w) => BdEvaluate.SalesWindow(w, facts, money, true);
        var segments = BdSegments.All.ToDictionary(c => c, c => Window(p.SegmentWindow(c)));
        var windows = new BdWindowsDto(BdEvaluate.Window((end, end)), BdEvaluate.Window(p.PreviousDay), BdEvaluate.Window(p.PreviousWeekSameDay),
            BdEvaluate.Window(p.D7), BdEvaluate.Window(p.D14), BdEvaluate.Window(p.D30), BdEvaluate.Window(p.Recent7), BdEvaluate.Window(p.Previous7),
            BdEvaluate.Window(p.Earlier16), BdEvaluate.Window(p.D30), BdNotes.AdAttribution);
        var shop = new BdShopDto("acct-a", "m1", "Synthetic DE", "Synthetic DE", "Synthetic Market", "DE", "Germany", "EU", "resolved", null, "Not inferred from region.");
        var comparisons = new BdComparisonsDto(new(Window(p.PreviousDay), new Dictionary<string, BdChangeDto>()), new(Window(p.PreviousWeekSameDay), new Dictionary<string, BdChangeDto>()));
        var trend = new BdTrendDto("insufficient", BdEvidence.Suspected, [], new Dictionary<string, BdChangeDto>(), [BdCodes.ProvisionalAttribution], BdNotes.AdAttribution);
        var response = new BdAsinResponse(new BdQueryEcho("asin", "acct-a", "m1", shop, "B0A", BdText.Date(end), "2026-03-11", "original", null, null, null, null, null, null, null, null),
            "2026-03-11T01:50:00Z", "2026-03-11", BdText.Date(end), new("sales", "ads", "stock", "coverage", "shops", "FX"),
            new("2026-03-11T01:50:00Z", null, stock.AsOf, "Synthetic"), new("acct-a", "m1", "B0A", "Synthetic DE fixture", null, "missing", "EU", "resolved", shop), windows,
            BdEvaluate.Trend(p, facts, [], money), new(Window(p.D7), Window(p.D14), Window(p.D30), segments, comparisons), [],
            BdEvaluate.Bridge(p.Recent7, p.Previous7, facts, money), stock, new(Window(p.D7), segments, trend, [], BdProvenance.SalesAsin, BdNotes.ReportsNotAdditive),
            new("complete", 30, 30, [], []), "complete", BdConversion.Block("original", money, null), [], BdNotes.Ai, diagnosis);
        var scratch = Environment.GetEnvironmentVariable("PI_SCRATCH_DIR");
        if (string.IsNullOrWhiteSpace(scratch)) return;
        var dir = Path.Combine(scratch, "diagnostics-redesign-backend");
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "synthetic-asin.json"), JsonSerializer.Serialize(response, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
    }
}
