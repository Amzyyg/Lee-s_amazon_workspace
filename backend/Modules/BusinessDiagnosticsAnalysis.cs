using System.Text.Json.Serialization;

namespace Yfn.Workbench.Api.Modules;

// Final profit is user-confirmed after ALL expenses. These are accounting observations, not causal models or
// forecasts of sales/profit after stopping advertising. Only the same ASIN's 072 ad columns may be added back.
public sealed record BdProfitDiagnosisDto(
    [property: JsonPropertyName("window")] BdWindowDto Window,
    [property: JsonPropertyName("baselineWindow")] BdWindowDto BaselineWindow,
    [property: JsonPropertyName("classification")] string Classification,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("netProfit")] string? NetProfit,
    [property: JsonPropertyName("adSpend")] string? AdSpend,
    [property: JsonPropertyName("profitBeforeAds")] string? ProfitBeforeAds,
    [property: JsonPropertyName("adSpendShare")] decimal? AdSpendShare,
    [property: JsonPropertyName("netProfitPerUnit")] decimal? NetProfitPerUnit,
    [property: JsonPropertyName("profitBeforeAdsPerUnit")] decimal? ProfitBeforeAdsPerUnit,
    [property: JsonPropertyName("changes")] IReadOnlyDictionary<string, BdChangeDto> Changes,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public static class BdProfitAnalysis
{
    public static BdProfitDiagnosisDto Evaluate(BdPeriods periods, string asin, IReadOnlyCollection<BdSaleFact> facts,
        BdMoneyContext money, IReadOnlySet<DateOnly> verifiedDays)
    {
        var selected = facts.Where(f => f.Asin == asin).ToArray();
        BdTotals Totals((DateOnly Start, DateOnly End) window)
        {
            var rows = selected.Where(f => f.Date >= window.Start && f.Date <= window.End).ToArray();
            var totals = BdTotals.FromSales(rows, money);
            if (rows.Length == 0)
            {
                totals.NetProfit = totals.AdSpend = totals.Sales = totals.Units = totals.RefundAmount = null;
            }
            return totals;
        }
        bool Complete((DateOnly Start, DateOnly End) window) =>
            BdEvaluate.PublicationComplete(verifiedDays, window) &&
            Enumerable.Range(0, window.End.DayNumber - window.Start.DayNumber + 1)
                .All(i => selected.Any(f => f.Date == window.Start.AddDays(i)));
        var current = Totals(periods.Recent7);
        var baseline = Totals(periods.Previous7);
        var beforeAds = current.NetProfit + current.AdSpend;
        var previousBeforeAds = baseline.NetProfit + baseline.AdSpend;
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        var complete = Complete(periods.Recent7);
        if (!complete) reasons.Add(BdCodes.CoverageIncomplete);
        if (!BdEvaluate.PublicationComplete(verifiedDays, periods.Recent7)) reasons.Add(BdCodes.PublicationNotVerified);
        if (!Complete(periods.Previous7) || previousBeforeAds is null) reasons.Add(BdCodes.SegmentNotComparable);
        // Unrelated unknown impressions/orders/fees must not invalidate known profit + advertising operands.
        foreach (var code in current.Reasons.Where(c => c is BdCodes.MissingFx or BdCodes.MixedCurrencyOriginal)) reasons.Add(code);
        var classification = current.NetProfit is not { } profit || beforeAds is null ? "insufficient"
            : profit < 0 ? beforeAds <= 0 ? "beforeAdsNonPositive" : "adSpendExceedsContribution"
            : profit == 0 ? "breakEven" : "profitable";
        if (classification == "insufficient") reasons.Add(BdCodes.MissingSalesValues);
        decimal? PerUnit(decimal? amount, BdTotals totals) => totals.Units is > 0 ? amount / totals.Units : null;
        return new BdProfitDiagnosisDto(BdEvaluate.Window(periods.Recent7), BdEvaluate.Window(periods.Previous7),
            classification, classification == "insufficient" ? BdEvidence.Insufficient : complete ? BdEvidence.Confirmed : BdEvidence.Suspected,
            BdText.Money(current.NetProfit), BdText.Money(current.AdSpend), BdText.Money(beforeAds),
            current.Sales is > 0 ? current.AdSpend / current.Sales : null,
            PerUnit(current.NetProfit, current), PerUnit(beforeAds, current),
            new Dictionary<string, BdChangeDto>(StringComparer.Ordinal)
            {
                ["netProfit"] = BdChangeDto.Of(current.NetProfit, baseline.NetProfit),
                ["profitBeforeAds"] = BdChangeDto.Of(beforeAds, previousBeforeAds),
                ["adSpend"] = BdChangeDto.Of(current.AdSpend, baseline.AdSpend),
                ["realizedSalesPerUnit"] = BdChangeDto.Of(PerUnit(current.Sales, current), PerUnit(baseline.Sales, baseline)),
                ["refundAmount"] = BdChangeDto.Of(current.RefundAmount, baseline.RefundAmount)
            }, BdText.Sorted(reasons));
    }
}

public sealed record BdAgingBucketDto(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("minDays")] int MinDays,
    [property: JsonPropertyName("maxDays")] int? MaxDays,
    [property: JsonPropertyName("quantity")] string? Quantity,
    [property: JsonPropertyName("ratio")] decimal? Ratio);

public sealed record BdAgingDto(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("denominator")] string? Denominator,
    [property: JsonPropertyName("bucketTotal")] string? BucketTotal,
    [property: JsonPropertyName("balanceDifference")] string? BalanceDifference,
    [property: JsonPropertyName("buckets")] IReadOnlyList<BdAgingBucketDto> Buckets,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

// Source identity is physical batch/page/ordinal, NOT one copy per marketplace in the shared EU inventory pool.
public sealed record BdInventoryRow(string Account, string Region, string Asin, long Batch, int Page, int Ordinal,
    decimal? Available, decimal? Inbound, decimal? Reserved, decimal? Age0To30, decimal? Age31To60,
    decimal? Age61To90, decimal? Age91To180, decimal? AgeOver180, string? Title, string? ImageUrl, DateTime? PublishedAt);

public sealed record BdInventoryPosition(string Account, string Region, string Asin, decimal? Available,
    decimal? Inbound, decimal? Reserved, string? Title, string? ImageUrl, DateTime? AsOf, BdAgingDto Aging,
    IReadOnlyList<string> ReasonCodes);

public static class BdInventoryAnalysis
{
    public static BdInventoryPosition? Aggregate(IEnumerable<BdInventoryRow> source, string account, string region, string asin)
    {
        var rows = source.Where(r => r.Account == account && r.Region == region && r.Asin == asin)
            .GroupBy(r => (r.Batch, r.Page, r.Ordinal))
            .Select(g => g.OrderByDescending(r => r.PublishedAt).First()).ToArray();
        if (rows.Length == 0) return null;
        decimal? Sum(Func<BdInventoryRow, decimal?> get) => rows.All(r => get(r).HasValue) ? rows.Sum(r => get(r)!.Value) : null;
        var available = Sum(r => r.Available);
        var reserved = Sum(r => r.Reserved);
        var inbound = Sum(r => r.Inbound);
        var denominator = available + reserved;
        var values = new[] { Sum(r => r.Age0To30), Sum(r => r.Age31To60), Sum(r => r.Age61To90), Sum(r => r.Age91To180), Sum(r => r.AgeOver180) };
        decimal? total = values.All(v => v.HasValue) ? values.Sum(v => v!.Value) : null;
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        if (total is null || denominator is null) reasons.Add("missingAgeValues");
        // Source-row mismatches must remain visible even when opposing differences cancel in the aggregate.
        bool Mismatch(BdInventoryRow r)
        {
            var parts = new[] { r.Age0To30, r.Age31To60, r.Age61To90, r.Age91To180, r.AgeOver180 };
            return r.Available is not null && r.Reserved is not null && parts.All(v => v.HasValue)
                && parts.Sum(v => v!.Value) != r.Available + r.Reserved;
        }
        if (rows.Any(Mismatch)) reasons.Add("ageBalanceMismatch");
        if (denominator is <= 0) reasons.Add("nonPositiveAgeDenominator");
        var times = rows.Select(r => r.PublishedAt).Distinct().ToArray();
        var stockReasons = new SortedSet<string>(StringComparer.Ordinal);
        if (times.Any(t => t is null)) stockReasons.Add("missingStockTimestamp");
        if (times.Length > 1) stockReasons.Add("mixedStockSnapshotTimes");
        var keys = new[] { "age0To30", "age31To60", "age61To90", "age91To180", "ageOver180" };
        var min = new[] { 0, 31, 61, 91, 181 };
        int?[] max = [30, 60, 90, 180, null];
        var buckets = values.Select((v, i) => new BdAgingBucketDto(keys[i], min[i], max[i], BdText.Money(v),
            denominator is > 0 ? v / denominator : null)).ToArray();
        var state = values.All(v => v is null) ? "unavailable" : reasons.Count == 0 ? "complete" : "partial";
        var aging = new BdAgingDto(state, BdText.Money(denominator), BdText.Money(total), BdText.Money(total - denominator), buckets, BdText.Sorted(reasons));
        var label = rows.OrderByDescending(r => r.PublishedAt).First();
        return new BdInventoryPosition(account, region, asin, available, inbound, reserved, label.Title, label.ImageUrl,
            times.Any(t => t is null) ? null : times.Max(), aging, BdText.Sorted(stockReasons));
    }

    public static BdAgingDto UnavailableAging() => new("unavailable", null, null, null,
        new[] { ("age0To30", 0, (int?)30), ("age31To60", 31, (int?)60), ("age61To90", 61, (int?)90),
            ("age91To180", 91, (int?)180), ("ageOver180", 181, (int?)null) }
        .Select(b => new BdAgingBucketDto(b.Item1, b.Item2, b.Item3, null, null)).ToArray(), [BdCodes.MissingStock]);
}
