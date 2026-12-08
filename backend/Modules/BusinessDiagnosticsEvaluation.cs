using System.Globalization;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// ---- pure read-layer inputs, produced by the query layer and evaluated below ----

// One published 072 salesAnalysis/asin fact of the exact source account + marketplace, already grouped per business day
// and source currency (ad_spend is read as an absolute amount like the existing sales convention). A missing value stays
// null; a different ASIN row never proves this identity's day.
public sealed record BdSaleFact(string Asin, DateOnly Date, string? Currency, DateOnly RateMonth,
    decimal? Units, decimal? Orders, decimal? Sales, decimal? ActualSales, decimal? NetProfit,
    decimal? AdSpend, decimal? AdSales, decimal? Clicks, decimal? Impressions, decimal? AdOrders,
    decimal? Refunds, decimal? RefundAmount, decimal? Returns);

// One published advertising fact of one exact report identity and business day, still in its source currency.
public sealed record BdAdFact(DateOnly Date, string? Currency, DateOnly RateMonth,
    decimal? Impressions, decimal? Clicks, decimal? AdOrders, decimal? Cost, decimal? AdSales);

// Money conversion context of one request: the exact account whose monthly rates apply and what the client asked for.
public sealed record BdMoneyContext(string Account, string Target, RateBook Book, ConversionTracker Tracker)
{
    public bool Converting => Target != "original";
}

// Builds the shared conversion block AFTER a request has done its calculations: `rates`, `rateAsOf` and the partial
// unavailableReason then describe what the response really converted instead of the empty tracker of request start.
public static class BdConversion
{
    public static object Block(string requested, BdMoneyContext money, string? noRatesReason) =>
        Currency.Block(requested, money.Target, money.Converting ? money.Tracker : null,
            Currency.Unconverted(requested, money.Converting ? money.Tracker : null, money.Converting, noRatesReason));
}

public sealed record BdStockEvidence(string? Region, string RegionState, decimal? Available, string AvailableState,
    string? AsOf, decimal? DailyUnits3, decimal? DailyUnits7, decimal? DailyUnits14, decimal? WeightedDailyUnits,
    decimal? SellableDays, string SellableDaysState, decimal? Units7, decimal? Units14, decimal? Units30,
    IReadOnlyList<string> DenominatorMarkets, string DenominatorState, IReadOnlyList<string> ReasonCodes)
{
    public static BdStockEvidence Unavailable(string? region, string regionState, IReadOnlyList<string> reasons) =>
        new(region, regionState, null, "missing", null, null, null, null, null, null, "missing", null, null, null, [],
            "unavailable", reasons);
    // dailyUnits3/7/14 are named daily AVERAGES: the summed window units are divided by the window length, while the
    // weighted score keeps receiving those summed inputs (WeightedDailyUnits already divides by 3/7/14 itself).
    public static decimal? Average(decimal? units, int days) => units is { } value ? value / days : null;
}

public static class BdProvenance
{
    public const string SalesAsin =
        "mart.reporting_sales_daily (072 salesAnalysis dimension=asin); ad columns of the same ASIN row are ASIN-level ad context";
    // The dashboard store-KPI comparison mixes two provenances on purpose: the sales side stays the 072 ASIN rows while
    // every ad field of both sides comes from the campaign report grain, so a delta never subtracts an 072 ad column from
    // a campaign KPI.
    public const string SalesAsinCampaignAds =
        "mart.reporting_sales_daily (072 salesAnalysis dimension=asin) for the sales identity; every ad field comes from mart.reporting_ad_daily report_kind=campaign of the same source account and marketplace";
    public const string AdsCampaign = "mart.reporting_ad_daily report_kind=campaign";
    public const string AdsProduct = "mart.reporting_ad_daily report_kind=product (ad groups and their ASIN membership)";
    public const string AdsTarget = "mart.reporting_ad_daily report_kind in (keyword,target)";
    public const string AdsSearchTerm = "mart.reporting_ad_daily report_kind in (search_keyword,search_target)";
    public const string Stock = "mart.fba_inventory_current (api_107 current published batch)";
}

// ---- totals: money is converted per fact before it is summed, counts stay currency-free ----

public sealed class BdTotals
{
    public decimal? Units = 0m, Orders = 0m, Sales = 0m, ActualSales = 0m, NetProfit = 0m;
    public decimal? AdSpend = 0m, AdSales = 0m, Clicks = 0m, Impressions = 0m, AdOrders = 0m;
    public decimal? Refunds = 0m, RefundAmount = 0m, Returns = 0m;
    public SortedSet<string> Reasons { get; } = new(StringComparer.Ordinal);
    public string Currency { get; set; } = "";
    public int RowCount { get; set; }

    // Only a non-zero amount needs a currency code: a published zero never blocks the totals of another currency.
    private static bool HasMoney(BdSaleFact fact) =>
        fact.Sales is { } and not 0m || fact.ActualSales is { } and not 0m || fact.NetProfit is { } and not 0m
        || fact.AdSpend is { } and not 0m || fact.AdSales is { } and not 0m || fact.RefundAmount is { } and not 0m;

    // Original-currency mode cannot add two different source currencies and does not guess a code: an unknown or mixed
    // code makes every monetary value unknown while the counts stay usable.
    private static void OriginalCurrency(BdTotals totals, IEnumerable<BdSaleFact> facts)
    {
        var currencies = facts.Where(HasMoney).Select(fact => Yfn.Workbench.Api.Infrastructure.Currency.Normalize(fact.Currency)).ToArray();
        if (currencies.Length == 0) return;
        if (currencies.Any(code => string.IsNullOrEmpty(code)))
        {
            totals.Reasons.Add(BdCodes.MissingFx);
            return;
        }
        var distinct = currencies.Distinct(StringComparer.Ordinal).ToArray();
        if (distinct.Length > 1)
        {
            totals.Reasons.Add(BdCodes.MixedCurrencyOriginal);
            return;
        }
        totals.Currency = distinct[0]!;
    }

    public static BdTotals FromSales(IEnumerable<BdSaleFact> facts, BdMoneyContext money)
    {
        var list = facts.ToList();
        var totals = new BdTotals { RowCount = list.Count };
        if (!money.Converting) OriginalCurrency(totals, list);
        var blocked = !money.Converting && (totals.Reasons.Contains(BdCodes.MissingFx) || totals.Reasons.Contains(BdCodes.MixedCurrencyOriginal));
        foreach (var fact in list)
        {
            AddCount(ref totals.Units, fact.Units, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.Orders, fact.Orders, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.Clicks, fact.Clicks, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.Impressions, fact.Impressions, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.AdOrders, fact.AdOrders, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.Refunds, fact.Refunds, BdCodes.MissingSalesValues, totals.Reasons);
            AddCount(ref totals.Returns, fact.Returns, BdCodes.MissingSalesValues, totals.Reasons);
            AddMoney(ref totals.Sales, fact.Sales, fact, money, blocked, BdCodes.MissingSalesValues, totals.Reasons);
            AddMoney(ref totals.ActualSales, fact.ActualSales, fact, money, blocked, BdCodes.MissingSalesValues, totals.Reasons);
            AddMoney(ref totals.NetProfit, fact.NetProfit, fact, money, blocked, BdCodes.MissingSalesValues, totals.Reasons);
            AddMoney(ref totals.AdSales, fact.AdSales, fact, money, blocked, BdCodes.MissingAdValues, totals.Reasons);
            AddMoney(ref totals.RefundAmount, fact.RefundAmount, fact, money, blocked, BdCodes.MissingSalesValues, totals.Reasons);
            AddMoney(ref totals.AdSpend, fact.AdSpend is { } cost ? Math.Abs(cost) : null, fact, money, blocked,
                BdCodes.MissingAdValues, totals.Reasons);
        }
        return totals;
    }

    public static BdTotals FromAds(IEnumerable<BdAdFact> facts, BdMoneyContext money)
    {
        var list = facts.ToList();
        // A campaign-grain total carries no sales/unit identity at all, so those fields stay unknown, never zero.
        var totals = new BdTotals { RowCount = list.Count, Units = null, Orders = null, Sales = null, ActualSales = null,
            NetProfit = null, Refunds = null, RefundAmount = null, Returns = null };
        var currencies = list.Select(fact => Yfn.Workbench.Api.Infrastructure.Currency.Normalize(fact.Currency)).ToArray();
        var blocked = false;
        if (!money.Converting && list.Count > 0)
        {
            if (currencies.Any(code => string.IsNullOrEmpty(code)))
            {
                totals.Reasons.Add(BdCodes.MissingFx);
                blocked = true;
            }
            else
            {
                var distinct = currencies.Distinct(StringComparer.Ordinal).ToArray();
                if (distinct.Length > 1)
                {
                    totals.Reasons.Add(BdCodes.MixedCurrencyOriginal);
                    blocked = true;
                }
                else totals.Currency = distinct[0]!;
            }
        }
        foreach (var fact in list)
        {
            AddCount(ref totals.Clicks, fact.Clicks, BdCodes.MissingAdValues, totals.Reasons);
            AddCount(ref totals.Impressions, fact.Impressions, BdCodes.MissingAdValues, totals.Reasons);
            AddCount(ref totals.AdOrders, fact.AdOrders, BdCodes.MissingAdValues, totals.Reasons);
            var cost = fact.Cost is { } value ? Math.Abs(value) : (decimal?)null;
            AddMoney(ref totals.AdSpend, cost, fact.Currency, fact.RateMonth, money, blocked, BdCodes.MissingAdValues, totals.Reasons);
            AddMoney(ref totals.AdSales, fact.AdSales, fact.Currency, fact.RateMonth, money, blocked, BdCodes.MissingAdValues, totals.Reasons);
        }
        return totals;
    }

    private static void AddCount(ref decimal? total, decimal? value, string reason, ISet<string> reasons)
    {
        if (value is null) { total = null; reasons.Add(reason); return; }
        if (total is not null) total += value.Value;
    }

    private static void AddMoney(ref decimal? total, decimal? value, BdSaleFact fact, BdMoneyContext money, bool blocked,
        string missingValueReason, ISet<string> reasons) =>
        AddMoney(ref total, value, fact.Currency, fact.RateMonth, money, blocked, missingValueReason, reasons);

    private static void AddMoney(ref decimal? total, decimal? value, string? currency, DateOnly month, BdMoneyContext money,
        bool blocked, string missingValueReason, ISet<string> reasons)
    {
        if (value is null) { total = null; reasons.Add(missingValueReason); return; }
        if (total is null) return;
        if (blocked) { total = null; return; }
        // A real zero needs no exchange rate; an unresolvable or conflicting rate leaves the money unknown.
        if (value.Value == 0m) return;
        var factor = money.Converting
            ? Yfn.Workbench.Api.Infrastructure.Currency.Factor(money.Book, money.Account, currency, month, money.Target, money.Tracker)
            : (decimal?)1m;
        if (factor is not { } scale) { total = null; reasons.Add(BdCodes.MissingFx); return; }
        total += value.Value * scale;
    }

    public decimal? Get(string field) => field switch
    {
        "units" => Units, "orders" => Orders, "sales" => Sales, "actualSales" => ActualSales, "netProfit" => NetProfit,
        "adSpend" => AdSpend, "adSales" => AdSales, "clicks" => Clicks, "impressions" => Impressions,
        "adOrders" => AdOrders, "refunds" => Refunds, "refundAmount" => RefundAmount, "returns" => Returns,
        _ => null
    };
}

public static class BdEvaluate
{
    public static readonly string[] SalesFields = ["units", "orders", "sales", "actualSales", "netProfit", "adSpend", "adSales",
        "clicks", "impressions", "adOrders", "refunds", "refundAmount", "returns"];

    public static BdWindowDto Window((DateOnly Start, DateOnly End) window) =>
        new(BdText.Date(window.Start), BdText.Date(window.End), window.End.DayNumber - window.Start.DayNumber + 1);

    public static BdRatiosDto Ratios(BdTotals totals) => new(
        BdText.Ratio(totals.NetProfit, totals.Sales),
        BdText.Ratio(totals.AdSpend, totals.AdSales),
        BdText.Ratio(totals.AdSpend, totals.Sales),
        BdText.Ratio(totals.Clicks, totals.Impressions),
        BdText.Ratio(totals.AdOrders, totals.Clicks),
        BdText.Ratio(totals.AdSpend, totals.Clicks),
        BdText.Ratio(totals.AdSpend, totals.AdOrders),
        BdText.Ratio(totals.Sales, totals.Units),
        BdText.Ratio(totals.NetProfit, totals.Units),
        BdText.Ratio(totals.AdSpend, totals.Units),
        BdText.Ratio(totals.Refunds, totals.Orders),
        BdText.Ratio(totals.Returns, totals.Orders));

    // A reason code that really proves the window is not fully verified. Interpretive notes (untyped COGS, maturing
    // attribution, non-additive report grains) never downgrade a coverage state; a missing value, a missing day, an
    // unverified publication, a refused or capped read does.
    private static bool BlocksComplete(string code) => code is BdCodes.MissingSalesValues or BdCodes.MissingAdValues
        or BdCodes.MissingSalesDays or BdCodes.MissingAdDays or BdCodes.MissingFx or BdCodes.MixedCurrencyOriginal
        or BdCodes.PublicationNotVerified or BdCodes.NoPublishedScope or BdCodes.CoverageIncomplete
        or BdCodes.RowCap or BdCodes.CohortTruncated;

    // Every day of the window must carry verified publication evidence; a single verified end date is not the window.
    public static bool PublicationComplete(IReadOnlySet<DateOnly> verifiedDays, (DateOnly Start, DateOnly End) window)
    {
        for (var date = window.Start; date <= window.End; date = date.AddDays(1))
            if (!verifiedDays.Contains(date)) return false;
        return true;
    }

    // `complete` needs every expected day present, verified publication and no blocking reason; `noRecord` is a covered
    // window in which the object has no row at all (an absent object, not a missing report day and never a zero).
    public static BdCoverageDto Coverage((DateOnly Start, DateOnly End) window, IEnumerable<DateOnly> presentDays,
        bool publicationEvidence, IEnumerable<string> reasons)
    {
        var expected = new List<DateOnly>();
        for (var date = window.Start; date <= window.End; date = date.AddDays(1)) expected.Add(date);
        var present = presentDays.Where(date => date >= window.Start && date <= window.End).ToHashSet();
        var missing = expected.Where(date => !present.Contains(date)).ToArray();
        var codes = new SortedSet<string>(reasons, StringComparer.Ordinal);
        if (missing.Length > 0) codes.Add(BdCodes.CoverageIncomplete);
        var verified = publicationEvidence && missing.Length == 0 && !codes.Any(BlocksComplete);
        var state = present.Count == 0
            ? publicationEvidence ? BdCoverageState.NoRecord : BdCoverageState.Unavailable
            : verified ? BdCoverageState.Complete : BdCoverageState.Partial;
        return new BdCoverageDto(state, expected.Count, present.Count,
            missing.Select(BdText.Date).ToArray(), BdText.Sorted(codes));
    }

    public static BdMetricsDto Metrics(BdTotals totals, BdCoverageDto coverage, string provenance) => new(
        BdText.Money(totals.Units), BdText.Money(totals.Orders), BdText.Money(totals.Sales), BdText.Money(totals.ActualSales),
        BdText.Money(totals.NetProfit), BdText.Money(totals.AdSpend), BdText.Money(totals.AdSales),
        BdText.Money(totals.Clicks), BdText.Money(totals.Impressions), BdText.Money(totals.AdOrders),
        BdText.Money(totals.Refunds), BdText.Money(totals.RefundAmount), BdText.Money(totals.Returns),
        Ratios(totals), coverage, provenance);

    public static BdWindowMetricsDto SalesWindow((DateOnly Start, DateOnly End) window, IReadOnlyCollection<BdSaleFact> facts,
        BdMoneyContext money, bool publicationEvidence) =>
        WindowMetrics(window, BdTotals.FromSales(facts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End), money),
            facts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End).Select(fact => fact.Date),
            publicationEvidence, BdProvenance.SalesAsin);

    public static BdWindowMetricsDto AdWindow((DateOnly Start, DateOnly End) window, IReadOnlyCollection<BdAdFact> facts,
        BdMoneyContext money, bool publicationEvidence)
    {
        var selected = facts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End).ToArray();
        return WindowMetrics(window, BdTotals.FromAds(selected, money), selected.Select(fact => fact.Date),
            publicationEvidence, BdProvenance.AdsCampaign);
    }

    private static BdWindowMetricsDto WindowMetrics((DateOnly Start, DateOnly End) window, BdTotals totals,
        IEnumerable<DateOnly> presentDays, bool publicationEvidence, string provenance) =>
        new(Window(window), Metrics(totals, Coverage(window, presentDays, publicationEvidence, totals.Reasons), provenance));

    // 30 dated entries whose absent days stay explicit nulls: a chart never reads a missing day as zero.
    public static IReadOnlyList<BdTrendPointDto> Trend(BdPeriods periods, IReadOnlyCollection<BdSaleFact> facts,
        IReadOnlyCollection<BdAdFact> campaignFacts, BdMoneyContext money)
    {
        var window = periods.D30;
        var points = new List<BdTrendPointDto>(periods.DayCount(window));
        var byDate = facts.ToLookup(fact => fact.Date);
        var campaignByDate = campaignFacts.ToLookup(fact => fact.Date);
        for (var date = window.Start; date <= window.End; date = date.AddDays(1))
        {
            var segment = periods.SegmentOf(date);
            var dayFacts = byDate[date].ToArray();
            var totals = dayFacts.Length == 0 ? null : BdTotals.FromSales(dayFacts, money);
            var campaign = campaignByDate[date].ToArray();
            var campaignSpend = campaign.Length == 0
                ? (string?)null
                : BdText.Money(BdTotals.FromAds(campaign, money).AdSpend);
            points.Add(new BdTrendPointDto(BdText.Date(date), segment,
                BdText.Money(totals?.Units), BdText.Money(totals?.Sales), BdText.Money(totals?.ActualSales),
                BdText.Money(totals?.NetProfit), BdText.Money(totals?.AdSpend), campaignSpend,
                campaign is { Length: > 0 } ? BdProvenance.AdsCampaign : "noCampaignGrainRow",
                BdText.Money(totals?.AdSales), BdText.Money(totals?.Clicks), BdText.Money(totals?.AdOrders),
                BdText.Money(totals?.RefundAmount),
                totals is null ? "missing" : "present",
                totals is null ? [BdCodes.MissingSalesDays] : BdText.Sorted(totals.Reasons)));
        }
        return points;
    }

    public static IReadOnlyDictionary<string, BdChangeDto> Changes(BdTotals current, BdTotals previous) =>
        SalesFields.ToDictionary(field => field, field => BdChangeDto.Of(current.Get(field), previous.Get(field)),
            StringComparer.Ordinal);

    public static BdComparisonDto Comparison((DateOnly Start, DateOnly End) baselineWindow,
        IReadOnlyCollection<BdSaleFact> facts, BdMoneyContext money, bool publicationEvidence, BdTotals current)
    {
        var baseline = BdTotals.FromSales(facts.Where(fact => fact.Date >= baselineWindow.Start && fact.Date <= baselineWindow.End), money);
        return new BdComparisonDto(
            new BdWindowMetricsDto(Window(baselineWindow),
                Metrics(baseline, Coverage(baselineWindow,
                    facts.Where(fact => fact.Date >= baselineWindow.Start && fact.Date <= baselineWindow.End).Select(fact => fact.Date),
                    publicationEvidence, baseline.Reasons), BdProvenance.SalesAsin)),
            Changes(current, baseline));
    }

    // The dashboard day comparison keeps the 072 sales identity but takes every ad field from the campaign grain, on both
    // sides, so a KPI ad delta never subtracts a 072 ASIN ad column from a campaign figure. The sales totals of the caller
    // are copied, never mutated.
    public static BdTotals WithCampaignAds(BdTotals sales, BdTotals campaign)
    {
        var merged = new BdTotals
        {
            Units = sales.Units, Orders = sales.Orders, Sales = sales.Sales, ActualSales = sales.ActualSales,
            NetProfit = sales.NetProfit, Refunds = sales.Refunds, RefundAmount = sales.RefundAmount, Returns = sales.Returns,
            AdSpend = campaign.AdSpend, AdSales = campaign.AdSales, Clicks = campaign.Clicks,
            Impressions = campaign.Impressions, AdOrders = campaign.AdOrders,
            RowCount = sales.RowCount,
            // A single currency code is only kept when the two provenances agree; otherwise no code is asserted.
            Currency = sales.Currency == campaign.Currency ? sales.Currency : ""
        };
        foreach (var reason in sales.Reasons) merged.Reasons.Add(reason);
        foreach (var reason in campaign.Reasons) merged.Reasons.Add(reason);
        return merged;
    }

    public static BdComparisonDto AdComparison((DateOnly Start, DateOnly End) baselineWindow,
        IReadOnlyCollection<BdSaleFact> salesFacts, IReadOnlyCollection<BdAdFact> campaignFacts, BdMoneyContext money,
        bool salesPublicationEvidence, bool adPublicationEvidence, BdTotals current)
    {
        var salesWindow = salesFacts.Where(fact => fact.Date >= baselineWindow.Start && fact.Date <= baselineWindow.End).ToArray();
        var adWindow = campaignFacts.Where(fact => fact.Date >= baselineWindow.Start && fact.Date <= baselineWindow.End).ToArray();
        var baseline = WithCampaignAds(BdTotals.FromSales(salesWindow, money), BdTotals.FromAds(adWindow, money));
        return new BdComparisonDto(
            new BdWindowMetricsDto(Window(baselineWindow),
                Metrics(baseline, Coverage(baselineWindow, salesWindow.Select(fact => fact.Date),
                    salesPublicationEvidence && adPublicationEvidence, baseline.Reasons), BdProvenance.SalesAsinCampaignAds)),
            Changes(current, baseline));
    }

    // ---- disjoint-segment trend classification ----

    public sealed record SegmentState(string Code, BdWindowDto Window, BdTotals Totals, BdMetricsDto Metrics,
        bool Comparable, bool Poor, IReadOnlyList<string> Reasons);

    // Advertising "poor" needs a meaningful click base: more than 30 clicks without a single order, or more than 20
    // clicks with a conversion rate strictly below 2%. Sample and coverage must be comparable before either segment can
    // support a classification.
    public static (bool Comparable, bool Poor, string[] Reasons) AdSegmentState(BdTotals totals, BdCoverageDto coverage)
    {
        var reasons = new SortedSet<string>(totals.Reasons, StringComparer.Ordinal);
        var comparable = coverage.State == "complete";
        if (!comparable) reasons.Add(BdCodes.SegmentNotComparable);
        if (totals.Clicks is not { } clicks || totals.AdOrders is not { } orders)
        {
            comparable = false;
            reasons.Add(BdCodes.MissingAdValues);
            return (comparable, false, BdText.Sorted(reasons));
        }
        if (clicks < 20m) { comparable = false; reasons.Add(BdCodes.InsufficientSample); }
        var cvr = clicks > 0 ? orders / clicks : (decimal?)null;
        var poor = clicks > 20m && cvr is { } rate && ((orders == 0m && clicks > 30m) || rate < 0.02m);
        return (comparable, poor, BdText.Sorted(reasons));
    }

    // Profit/turnover "poor" needs known sales and net profit: a negative net profit, or a margin strictly below 5%.
    public static (bool Comparable, bool Poor, string[] Reasons) ProfitSegmentState(BdTotals totals, BdCoverageDto coverage)
    {
        var reasons = new SortedSet<string>(totals.Reasons, StringComparer.Ordinal);
        var comparable = coverage.State == "complete";
        if (!comparable) reasons.Add(BdCodes.SegmentNotComparable);
        if (totals.NetProfit is not { } profit)
        {
            comparable = false;
            reasons.Add(BdCodes.MissingSalesValues);
            return (comparable, false, BdText.Sorted(reasons));
        }
        if (totals.Sales is not > 0m)
        {
            // A zero-sales unit is decided by the net profit sign alone; a margin comparison cannot be supported.
            return (comparable, profit < 0m, BdText.Sorted(reasons));
        }
        var margin = BdText.Ratio(profit, totals.Sales);
        if (margin is not { } value)
        {
            comparable = false;
            reasons.Add(BdCodes.MissingSalesValues);
            return (comparable, profit < 0m, BdText.Sorted(reasons));
        }
        return (comparable, profit < 0m || value < 0.05m, BdText.Sorted(reasons));
    }

    public static BdTrendDto Trend(BdPeriods periods, Func<(DateOnly Start, DateOnly End), (BdTotals Totals, BdCoverageDto Coverage)> load,
        Func<BdTotals, BdCoverageDto, (bool Comparable, bool Poor, string[] Reasons)> poorOf, string caveat, string provenance)
    {
        var segments = new List<SegmentState>(3);
        foreach (var code in BdSegments.All)
        {
            var window = periods.SegmentWindow(code);
            var (totals, coverage) = load(window);
            var (comparable, poor, segmentReasons) = poorOf(totals, coverage);
            segments.Add(new SegmentState(code, Window(window), totals, Metrics(totals, coverage, provenance),
                comparable, poor, segmentReasons));
        }
        var recent = segments[0];
        var previous = segments[1];
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var code in recent.Reasons.Concat(previous.Reasons)) reasons.Add(code);
        string classification;
        string evidence;
        if (!recent.Comparable || !previous.Comparable)
        {
            classification = BdTrendClass.Insufficient;
            evidence = BdEvidence.Insufficient;
            reasons.Add(BdCodes.SegmentNotComparable);
        }
        else
        {
            classification = (recent.Poor, previous.Poor) switch
            {
                (true, true) => BdTrendClass.PersistentPoor,
                (true, false) => BdTrendClass.RecentDeterioration,
                (false, true) => BdTrendClass.Recovering,
                _ => BdTrendClass.Stable
            };
            // Two disjoint seven-day segments are independent evidence; the third segment is context, not a vote. A sales
            // classification is confirmed, while an advertising one stays suspected because the newest attribution days may
            // still mature, exactly as the attribution note says.
            var salesGrain = provenance == BdProvenance.SalesAsin;
            evidence = salesGrain ? BdEvidence.Confirmed : BdEvidence.Suspected;
            if (!salesGrain) reasons.Add(BdCodes.ProvisionalAttribution);
        }
        var ratioChanges = new Dictionary<string, BdChangeDto>(StringComparer.Ordinal)
        {
            ["acos"] = BdChangeDto.Of(BdText.Ratio(recent.Totals.AdSpend, recent.Totals.AdSales),
                BdText.Ratio(previous.Totals.AdSpend, previous.Totals.AdSales)),
            ["cvr"] = BdChangeDto.Of(BdText.Ratio(recent.Totals.AdOrders, recent.Totals.Clicks),
                BdText.Ratio(previous.Totals.AdOrders, previous.Totals.Clicks)),
            ["ctr"] = BdChangeDto.Of(BdText.Ratio(recent.Totals.Clicks, recent.Totals.Impressions),
                BdText.Ratio(previous.Totals.Clicks, previous.Totals.Impressions)),
            ["cpc"] = BdChangeDto.Of(BdText.Ratio(recent.Totals.AdSpend, recent.Totals.Clicks),
                BdText.Ratio(previous.Totals.AdSpend, previous.Totals.Clicks)),
            ["cpa"] = BdChangeDto.Of(BdText.Ratio(recent.Totals.AdSpend, recent.Totals.AdOrders),
                BdText.Ratio(previous.Totals.AdSpend, previous.Totals.AdOrders))
        };
        return new BdTrendDto(classification, evidence,
            segments.Select(segment => new BdSegmentDto(segment.Code, segment.Window, segment.Metrics, segment.Comparable,
                segment.Poor ? "poor" : "acceptable", segment.Reasons)).ToArray(),
            ratioChanges, BdText.Sorted(reasons),
            caveat + " " + BdNotes.AdAttribution);
    }

    // ---- truthful profit change bridge ----

    // volumeEffect + unitEconomicsEffect equals the net-profit delta exactly when both periods have units and a known
    // net profit. It is an arithmetic decomposition of observed averages, not a cost model.
    public static BdProfitBridgeDto Bridge((DateOnly Start, DateOnly End) currentWindow,
        (DateOnly Start, DateOnly End) baselineWindow, IReadOnlyCollection<BdSaleFact> facts, BdMoneyContext money)
    {
        var current = BdTotals.FromSales(facts.Where(fact => fact.Date >= currentWindow.Start && fact.Date <= currentWindow.End), money);
        var baseline = BdTotals.FromSales(facts.Where(fact => fact.Date >= baselineWindow.Start && fact.Date <= baselineWindow.End), money);
        var salesDelta = Delta(current.Sales, baseline.Sales);
        var adDelta = Delta(current.AdSpend, baseline.AdSpend);
        var profitDelta = Delta(current.NetProfit, baseline.NetProfit);
        var unitsDelta = Delta(current.Units, baseline.Units);
        var salesPerUnit = (BdText.Ratio(current.Sales, current.Units), BdText.Ratio(baseline.Sales, baseline.Units));
        var profitPerUnit = (BdText.Ratio(current.NetProfit, current.Units), BdText.Ratio(baseline.NetProfit, baseline.Units));
        var adPerUnit = (BdText.Ratio(current.AdSpend, current.Units), BdText.Ratio(baseline.AdSpend, baseline.Units));

        decimal? volumeEffect = null;
        decimal? unitEffect = null;
        if (current.Units is { } currentUnits && baseline.Units is { } baselineUnits
            && profitPerUnit.Item1 is not null && profitPerUnit.Item2 is { } baselinePerUnit && profitDelta is { } deltaValue)
        {
            volumeEffect = (currentUnits - baselineUnits) * baselinePerUnit;
            // Derived from the observed delta, not by re-multiplying a rounded per-unit quotient:
            // netProfitDelta - volumeEffect is algebraically currentUnits x netProfitPerUnitChange, and only this form
            // closes the Decimal reconciliation exactly when the per-unit quotient has repeating decimals.
            unitEffect = deltaValue - volumeEffect.Value;
        }
        var reconciled = volumeEffect is { } volume && unitEffect is { } unit && profitDelta is { } delta
            && volume + unit == delta;

        var convention = new BdBridgeConventionDto("userConfirmed", true,
            "User confirmed net_profit (072 salesNetProfit) as final profit after all expenses, including advertising and refunds.",
            BdNotes.NetProfitInclusion);
        var lines = new List<BdBridgeLineDto>
        {
            new("salesDelta", "Sales / GMV change", BdText.Money(salesDelta), "confirmedObservation", BdEvidence.Confirmed,
                BdChangeDto.Of(current.Sales, baseline.Sales),
                "A revenue-side change is observed, not a profit contribution: the cost movement behind it is untyped."),
            new("adSpendDelta", "Ad spend change (072 absolute convention)", BdText.Money(adDelta), "confirmedObservation",
                BdEvidence.Confirmed, BdChangeDto.Of(current.AdSpend, baseline.AdSpend), BdNotes.NetProfitInclusion),
            new("netProfitDelta", "Net profit change", BdText.Money(profitDelta), "confirmedObservation", BdEvidence.Confirmed,
                BdChangeDto.Of(current.NetProfit, baseline.NetProfit), BdNotes.CogsNotTyped),
            new("unitsDelta", "Units change", BdText.Money(unitsDelta), "confirmedObservation", BdEvidence.Confirmed,
                BdChangeDto.Of(current.Units, baseline.Units), null),
            new("volumeEffect", "Volume effect on net profit", BdText.Money(volumeEffect), "arithmeticScenario",
                reconciled ? BdEvidence.Confirmed : BdEvidence.Insufficient,
                BdChangeDto.Of(volumeEffect, null),
                "unitsChange x baselineNetProfitPerUnit: an arithmetic scenario on observed averages, not a cost model."),
            new("unitEconomicsEffect", "Unit-economics effect on net profit", BdText.Money(unitEffect), "arithmeticScenario",
                reconciled ? BdEvidence.Confirmed : BdEvidence.Insufficient,
                BdChangeDto.Of(unitEffect, null),
                "netProfitDelta - volumeEffect (algebraically currentUnits x netProfitPerUnitChange, derived from the observed delta so Decimal rounding cannot break the reconciliation): an arithmetic scenario on observed averages, not a cost model.")
        };

        var scenario = new BdBridgeScenarioDto("adExpenseArithmeticScenario", BdText.Money(adDelta),
            BdText.Money(profitDelta is { } profit && adDelta is { } ad ? profit + ad : null),
            null,
            "Final net profit already includes advertising. netProfitDelta + adSpendDelta is the accounting change with the ad expense added back; no second deduction or sales forecast is made. The legacy opposite-convention field is null.",
            BdNotes.NetProfitInclusion);

        var residualReasons = new List<string> { BdCodes.CogsNotTyped };
        if (salesDelta is null || adDelta is null || profitDelta is null) residualReasons.Add(BdCodes.MissingSalesValues);
        var residual = salesDelta is { } sales && adDelta is { } spend && profitDelta is { } profitDeltaValue
            ? sales - spend - profitDeltaValue
            : (decimal?)null;
        var residualDto = new BdBridgeResidualDto("Other unclassified net movement",
            "salesDelta - adSpendDelta - netProfitDelta", BdText.Money(residual),
            "notApplicable", null,
            residual is null ? BdEvidence.Insufficient : BdEvidence.Suspected,
            false,
            BdNotes.CogsNotTyped,
            "This is an accounting residual under the user-confirmed final-profit convention, not a measured expense component or causal attribution. No expense is deducted again.",
            BdText.Sorted(residualReasons));

        var unitEconomics = new BdUnitEconomicsDto(
            BdChangeDto.Of(current.Units, baseline.Units),
            BdChangeDto.Of(salesPerUnit.Item1, salesPerUnit.Item2),
            BdChangeDto.Of(profitPerUnit.Item1, profitPerUnit.Item2),
            BdChangeDto.Of(adPerUnit.Item1, adPerUnit.Item2),
            BdText.Money(volumeEffect), BdText.Money(unitEffect), reconciled,
            reconciled
                ? "Net profit moved through both volume and per-unit economics; the two arithmetic effects reconcile exactly to the net-profit delta."
                : "The volume/unit-economics split needs known units and net profit per unit in both periods.",
            "Realized sales per unit and net profit per unit are observed averages (sales/units, netProfit/units); the mart does not expose the cost components behind them.");
        return new BdProfitBridgeDto(Window(currentWindow), Window(baselineWindow), convention, lines, unitEconomics,
            scenario, residualDto);
    }

    private static decimal? Delta(decimal? current, decimal? previous) =>
        current is { } now && previous is { } before ? now - before : null;

    // ---- ASIN findings: every outcome lists the exact operands of its own window ----

    // `verifiedDays` is the window-aware publication evidence of the caller (every day of the window, not only the end
    // date). A period-level claim is confirmed only when its whole window is present and verified; a partially observed
    // period keeps the known values with the explicit missing-day codes and a suspected state instead of a confirmation.
    public static IReadOnlyList<BdFindingDto> Findings(BdPeriods periods, string asin, IReadOnlyCollection<BdSaleFact> facts,
        BdMoneyContext money, BdStockEvidence stock, bool publicationEvidence, BdAssociationDto? campaignAssociation,
        IReadOnlySet<DateOnly>? verifiedDays = null)
    {
        var findings = new List<BdFindingDto>();
        var d7Window = periods.D7;
        var recent = BdTotals.FromSales(facts.Where(fact => fact.Date >= periods.Recent7.Start && fact.Date <= periods.Recent7.End), money);
        var previous = BdTotals.FromSales(facts.Where(fact => fact.Date >= periods.Previous7.Start && fact.Date <= periods.Previous7.End), money);
        bool PeriodComplete((DateOnly Start, DateOnly End) window)
        {
            var present = facts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End)
                .Select(fact => fact.Date).ToHashSet();
            for (var date = window.Start; date <= window.End; date = date.AddDays(1))
            {
                if (!present.Contains(date)) return false;
                if (verifiedDays is null ? !publicationEvidence : !verifiedDays.Contains(date)) return false;
            }
            return true;
        }
        var coverage7 = Coverage(d7Window, facts.Where(fact => fact.Date >= d7Window.Start && fact.Date <= d7Window.End).Select(fact => fact.Date),
            publicationEvidence, recent.Reasons);
        var recentComplete = PeriodComplete(periods.Recent7);
        var previousComplete = PeriodComplete(periods.Previous7);
        var periodEvidence = recentComplete ? BdEvidence.Confirmed : BdEvidence.Suspected;
        var periodReasons = new List<string>(recent.Reasons);
        if (!recentComplete) periodReasons.AddRange(coverage7.ReasonCodes);
        var drillAsin = Drill.Asin(asin);

        BdFindingDto Finding(string code, string group, string severity, string evidence, string title, string detail,
            (DateOnly Start, DateOnly End) window, BdOperandDto[] operands, string? threshold, string? caveat,
            BdActionDto? action, BdDrillDto? drill, IEnumerable<string>? reasons = null) =>
            new(code, group, severity, evidence, title, detail, Window(window), operands, threshold, caveat, action, drill,
                BdText.Sorted(reasons ?? []));

        // net profit outcomes: a negative net profit is the strongest outcome; the low-margin rule is reported separately
        // only when it adds information.
        if (recent.NetProfit is not { } profit)
        {
            findings.Add(Finding("netProfitUnassessable", "profit", BdSeverity.Info, BdEvidence.Insufficient,
                "Net profit could not be assessed", "The recent 7 days have no known net profit for this ASIN, so no profit outcome is claimed.",
                periods.Recent7, [Operand("netProfit7", "Net profit 7d", recent.NetProfit, "money")], null,
                BdNotes.CogsNotTyped, null, null, recent.Reasons));
        }
        else if (profit < 0m)
        {
            findings.Add(Finding("netLoss", "profit", BdSeverity.Critical, periodEvidence,
                "Net profit is negative in the recent 7 days",
                "The observed net profit of the recent seven days is below zero. The listed operands are the exact window and values of this outcome.",
                periods.Recent7,
                [Operand("netProfit7", "Net profit 7d", recent.NetProfit, "money"),
                 Operand("sales7", "Sales 7d", recent.Sales, "money"),
                 Operand("units7", "Units 7d", recent.Units, "count"),
                 Operand("netMargin7", "Net margin 7d", BdText.Ratio(recent.NetProfit, recent.Sales), "ratio")],
                "netProfit < 0", BdNotes.CogsNotTyped,
                new BdActionDto("reviewProfitInputs", "Review priced costs and promotion before changing price"),
                drillAsin, periodReasons));
        }
        else if (recent.Sales is > 0m && BdText.Ratio(profit, recent.Sales) is { } margin && margin < 0.05m)
        {
            findings.Add(Finding("lowNetMargin", "profit", BdSeverity.High, periodEvidence,
                "Net margin below 5% in the recent 7 days",
                "Net profit is positive but its share of sales is strictly below the 5% rule boundary.",
                periods.Recent7,
                [Operand("netMargin7", "Net margin 7d", margin, "ratio"),
                 Operand("netProfit7", "Net profit 7d", recent.NetProfit, "money"),
                 Operand("sales7", "Sales 7d", recent.Sales, "money")],
                "netMargin < 0.05", BdNotes.CogsNotTyped,
                new BdActionDto("reviewMargin", "Check the cost structure that the mart does not type"),
                drillAsin, periodReasons));
        }

        if (BdText.Ratio(recent.NetProfit, recent.Sales) is { } currentMargin
            && BdText.Ratio(previous.NetProfit, previous.Sales) is { } previousMargin
            && recent.Sales is > 0m && previous.Sales is > 0m && previousMargin - currentMargin >= 0.05m)
        {
            var bothComplete = recentComplete && previousComplete;
            findings.Add(Finding("marginDeterioration", "profit", BdSeverity.High,
                bothComplete ? BdEvidence.Confirmed : BdEvidence.Suspected,
                "Net margin dropped by at least 5 percentage points",
                "The recent seven days lost at least five percentage points of net margin against the disjoint previous seven days.",
                periods.Recent7,
                [Operand("netMarginRecent7", "Net margin recent 7d", currentMargin, "ratio"),
                 Operand("netMarginPrevious7", "Net margin previous 7d", previousMargin, "ratio"),
                 Operand("marginDrop", "Margin drop", previousMargin - currentMargin, "percentPoint")],
                "previousNetMargin - recentNetMargin >= 0.05",
                bothComplete
                    ? "Both segments are disjoint and complete; the cause of the drop is not established by the mart."
                    : "At least one of the two segments is not fully covered by published days, so the comparison stays suspected; the cause is not established by the mart.",
                new BdActionDto("compareCostDrivers", "Compare ad, price and refund drivers of the two segments"),
                drillAsin, recent.Reasons.Concat(previous.Reasons).Concat(previousComplete ? [] : coverage7.ReasonCodes)));
        }

        if (recent.Units is > 0m && BdText.Ratio(recent.NetProfit, recent.Units) is { } profitPerUnit && profitPerUnit < 0m)
        {
            findings.Add(Finding("negativeUnitEconomics", "profit", BdSeverity.High, periodEvidence,
                "Net profit per unit is negative",
                "The observed average net profit per unit of the recent seven days is below zero. This is a window average of observed values, not a per-unit cost proof for every sold unit.",
                periods.Recent7,
                [Operand("netProfitPerUnit7", "Net profit per unit 7d", profitPerUnit, "money"),
                 Operand("realizedSalesPerUnit7", "Realized sales per unit 7d", BdText.Ratio(recent.Sales, recent.Units), "money"),
                 Operand("units7", "Units 7d", recent.Units, "count")],
                "netProfitPerUnit < 0", BdNotes.CogsNotTyped,
                new BdActionDto("reviewUnitPrice", "Review price, promotion and cost per unit"),
                drillAsin, periodReasons));
        }

        if (recent.Units is { } recentUnits && previous.Units is { } previousUnits
            && BdText.Ratio(recent.NetProfit, recent.Units) is { } recentPerUnit
            && BdText.Ratio(previous.NetProfit, previous.Units) is { } previousPerUnit
            && recentPerUnit < previousPerUnit && recentUnits >= previousUnits)
        {
            findings.Add(Finding("unitEconomicsDeterioration", "profit", BdSeverity.Medium, BdEvidence.Suspected,
                "Unit economics weakened while volume did not shrink",
                "Net profit per unit fell against the previous seven days without a volume drop, so the deterioration is not explained by lost volume.",
                periods.Recent7,
                [Operand("netProfitPerUnitRecent7", "Net profit per unit recent 7d", recentPerUnit, "money"),
                 Operand("netProfitPerUnitPrevious7", "Net profit per unit previous 7d", previousPerUnit, "money"),
                 Operand("unitsRecent7", "Units recent 7d", recentUnits, "count"),
                 Operand("unitsPrevious7", "Units previous 7d", previousUnits, "count")],
                "netProfitPerUnitRecent7 < netProfitPerUnitPrevious7 with unitsRecent7 >= unitsPrevious7",
                "The mart does not type the cost movement behind the per-unit change, so this stays a suspicion.",
                new BdActionDto("openProfitBridge", "Open the profit bridge to see the unallocated residual"),
                drillAsin, recent.Reasons));
        }

        // sell-through: sellable days follow the existing weighted 3/7/14 demand definition; low stock stays distinct.
        var stockReasons = new List<string>(stock.ReasonCodes);
        if (stock.SellableDaysState is "finite" or "infinite")
        {
            var slow = stock.SellableDaysState == "infinite"
                ? stock.Available is > 0m
                : stock.Available is > 0m && stock.SellableDays is { } slowDays && slowDays > 90m;
            if (slow)
            {
                findings.Add(Finding("slowStock", "turnover", BdSeverity.High, BdEvidence.Confirmed,
                    "Slow sell-through above 90 sellable days",
                    "Current regional stock covers more than 90 days of the weighted regional demand.",
                    periods.Recent7,
                    [Operand("available", "Current regional available", stock.Available, "count"),
                     Operand("weightedDailyUnits", "Weighted daily units", stock.WeightedDailyUnits, "count"),
                     Operand("sellableDays", "Sellable days", stock.SellableDays, "days"),
                     Operand("units7", "Regional units 7d", stock.Units7, "count")],
                    "sellableDays > 90", BdNotes.StockCurrentOnly + " " + BdNotes.StockDenominator,
                    new BdActionDto("reviewSellThrough", "Review price, promotion and replenishment of this ASIN"),
                    drillAsin, stockReasons));
            }
            if (stock.SellableDays is { } days && days < 15m)
            {
                findings.Add(Finding("lowStock", "turnover", BdSeverity.Medium, BdEvidence.Confirmed,
                    "Low stock below 15 sellable days",
                    "Current regional stock covers fewer than 15 days of the weighted regional demand.",
                    periods.Recent7,
                    [Operand("available", "Current regional available", stock.Available, "count"),
                     Operand("weightedDailyUnits", "Weighted daily units", stock.WeightedDailyUnits, "count"),
                     Operand("sellableDays", "Sellable days", stock.SellableDays, "days")],
                    "sellableDays < 15", BdNotes.StockCurrentOnly + " " + BdNotes.StockDenominator,
                    new BdActionDto("reviewReplenishment", "Check inbound timing before the stock runs out"),
                    drillAsin, stockReasons));
            }
        }
        else
        {
            findings.Add(Finding("stockUnassessable", "turnover", BdSeverity.Info, BdEvidence.Insufficient,
                "Sell-through could not be assessed",
                "The current regional stock or the regional demand denominator is not constructible, so no sellable days are invented.",
                periods.Recent7,
                [Operand("available", "Current regional available", stock.Available, "count"),
                 Operand("units7", "Regional units 7d", stock.Units7, "count")],
                null, BdNotes.StockDenominator + " " + BdNotes.StockCurrentOnly, null, drillAsin, stockReasons));
        }

        // A regional no-sales claim compares the regional seven-day demand of every mapped marketplace with positive stock;
        // a zero of the selected shop alone is only shop evidence and never a regional alarm.
        if (stock.Available is > 0m && stock.Units7 is 0m)
        {
            findings.Add(Finding("noSalesWithPositiveStock", "turnover", BdSeverity.High,
                recentComplete && stock.DenominatorState == "complete" ? BdEvidence.Confirmed : BdEvidence.Suspected,
                "No units sold in the recent 7 days with positive stock",
                "The current regional stock is positive while every mapped marketplace of this inventory region sold no units of this ASIN over the recent seven days.",
                periods.Recent7,
                [Operand("units7", "Regional units 7d", stock.Units7, "count"),
                 Operand("shopUnits7", "Units 7d of the selected shop", recent.Units, "count"),
                 Operand("available", "Current regional available", stock.Available, "count")],
                "regionalUnits7 == 0 and available > 0", BdNotes.StockCurrentOnly + " " + BdNotes.StockDenominator,
                new BdActionDto("reviewListing", "Check listing visibility, price and buyability"),
                drillAsin, recent.Reasons.Concat(stockReasons)));
        }
        else if (stock.Available is > 0m && recent.Units is 0m && stock.Units7 is > 0m)
        {
            findings.Add(Finding("noSalesWithPositiveStock", "turnover", BdSeverity.Medium, BdEvidence.Suspected,
                "No units sold in the recent 7 days with positive stock",
                "The selected shop sold no units of this ASIN over the recent seven days while other marketplaces of the same inventory region did; this is shop-only evidence, not a regional no-sales claim.",
                periods.Recent7,
                [Operand("shopUnits7", "Units 7d of the selected shop", recent.Units, "count"),
                 Operand("units7", "Regional units 7d", stock.Units7, "count"),
                 Operand("available", "Current regional available", stock.Available, "count")],
                "shopUnits7 == 0 and regionalUnits7 > 0 and available > 0",
                BdNotes.StockCurrentOnly + " The selected shop's zero is not the regional demand of every mapped marketplace.",
                new BdActionDto("reviewListing", "Check listing visibility, price and buyability"),
                drillAsin, recent.Reasons.Concat(stockReasons)));
        }

        // advertising outcomes come from the ASIN-level 072 ad columns; the campaign grain is only a drill root.
        if (recent.Clicks is { } clicks && recent.AdOrders is { } orders)
        {
            var cvr = clicks > 0 ? orders / clicks : (decimal?)null;
            if (clicks > 30m && orders == 0m)
            {
                findings.Add(Finding("clicksNoOrders", "advertising", BdSeverity.High, BdEvidence.Suspected,
                    "More than 30 clicks without an ad order",
                    "The recent seven days collected a meaningful click base without a single attributed order.",
                    periods.Recent7,
                    [Operand("clicks7", "Clicks 7d", clicks, "count"),
                     Operand("adOrders7", "Ad orders 7d", orders, "count"),
                     Operand("adSpend7", "Ad spend 7d", recent.AdSpend, "money")],
                    "clicks > 30 and adOrders == 0", BdNotes.AdAttribution,
                    new BdActionDto("reviewSearchTerms", "Drill into the search terms of the associated ad groups"),
                    Drill.Advertising(asin, BdLevels.Campaign, null, null), periodReasons.Append(BdCodes.ProvisionalAttribution)));
            }
            else if (clicks > 20m && cvr is { } rate && rate < 0.02m)
            {
                findings.Add(Finding("lowCvr", "advertising", BdSeverity.Medium, BdEvidence.Suspected,
                    "Ad conversion rate below 2%",
                    "The observed ad conversion rate of the recent seven days is strictly below the 2% rule boundary; the newest attribution days may still mature.",
                    periods.Recent7,
                    [Operand("cvr7", "CVR 7d", rate, "ratio"),
                     Operand("clicks7", "Clicks 7d", clicks, "count"),
                     Operand("adOrders7", "Ad orders 7d", orders, "count")],
                    "clicks > 20 and cvr < 0.02", BdNotes.AdAttribution,
                    new BdActionDto("reviewTargets", "Review targets and search terms of the associated ad groups"),
                    Drill.Advertising(asin, BdLevels.Campaign, null, null),
                    periodReasons.Append(BdCodes.ProvisionalAttribution)));
            }
        }
        else
        {
            findings.Add(Finding("adEvidenceUnassessable", "advertising", BdSeverity.Info, BdEvidence.Insufficient,
                "Advertising outcomes could not be assessed",
                "The ASIN-level ad clicks or ad orders are unknown for the recent seven days.",
                periods.Recent7,
                [Operand("clicks7", "Clicks 7d", recent.Clicks, "count"),
                 Operand("adOrders7", "Ad orders 7d", recent.AdOrders, "count")],
                null, BdNotes.ReportsNotAdditive, null, null, recent.Reasons));
        }

        if (recent.AdSpend is > 0m)
        {
            findings.Add(Finding("highAcosNotAssessed", "advertising", BdSeverity.Info, BdEvidence.Insufficient,
                "ACoS is reported without a threshold judgement",
                "The ACoS ratio and its changes are returned, but no objective or break-even threshold is grounded for this campaign scope.",
                periods.Recent7,
                [Operand("acos7", "ACoS 7d", BdText.Ratio(recent.AdSpend, recent.AdSales), "ratio"),
                 Operand("adSpend7", "Ad spend 7d", recent.AdSpend, "money")],
                null, BdNotes.NoHighAcosThreshold, null, null, [BdCodes.NoGroundedBreakevenAcos]));
        }

        if (recent.RefundAmount is > 0m || recent.Refunds is > 0m)
        {
            findings.Add(Finding("refundObservation", "profit", BdSeverity.Info, BdEvidence.Confirmed,
                "Refund and return observations",
                "Refund and return figures are listed as supporting observations of the same window.",
                periods.Recent7,
                [Operand("refundAmount7", "Refund amount 7d", recent.RefundAmount, "money"),
                 Operand("refunds7", "Refunds 7d", recent.Refunds, "count"),
                 Operand("returns7", "Returns 7d", recent.Returns, "count")],
                null, BdNotes.RefundSupporting, null, null, recent.Reasons));
        }

        if (campaignAssociation is { Status: "mixed" } association)
        {
            findings.Add(Finding("sharedCampaignContext", "advertising", BdSeverity.Info, BdEvidence.Suspected,
                "Campaign context is shared with other ASINs",
                "This ASIN is advertised inside ad groups that also advertise other ASINs, so group and search-term spend is shared context only.",
                periods.Recent7, [Operand("advertisedAsins", "Advertised ASINs", association.AsinCount, "count")],
                null, BdNotes.ReportsNotAdditive,
                new BdActionDto("openAdvertising", "Open the campaign drill to inspect exclusive groups"),
                Drill.Advertising(asin, BdLevels.Campaign, null, null), [BdCodes.MixedAsinGroup, BdCodes.SharedGroupSpendNotAllocated]));
        }

        if (coverage7.State != "complete")
        {
            findings.Add(Finding("coverageIncomplete", "profit", BdSeverity.Info, BdEvidence.Insufficient,
                "Recent 7-day coverage is incomplete",
                "At least one day of the recent seven days has no published evidence for this scope; every outcome above still lists only its own known operands.",
                periods.Recent7,
                [Operand("presentDays", "Days with a published row", coverage7.PresentDays, "count"),
                 Operand("expectedDays", "Expected days", coverage7.ExpectedDays, "count")],
                null, BdNotes.CogsNotTyped, null, null, coverage7.ReasonCodes));
        }

        return findings;
    }

    private static BdOperandDto Operand(string name, string label, decimal? value, string unit) =>
        new(name, label, BdText.Money(value), unit);

    // ---- ranking and summary ----

    public sealed record AsinCandidate(string Asin, string? Title, string? ImageUrl, IReadOnlyList<BdFindingDto> Findings,
        BdTotals Recent7, BdStockEvidence Stock, IReadOnlyList<string> Reasons);

    public static (BdRiskRankingDto Ranking, BdSummaryDto Summary) Rank(IReadOnlyList<AsinCandidate> candidates)
    {
        var assessed = candidates.Where(candidate => candidate.Findings.Any(finding => finding.EvidenceState != BdEvidence.Insufficient)).ToArray();
        var unassessable = candidates.Where(candidate => !candidate.Findings.Any(finding => finding.EvidenceState != BdEvidence.Insufficient)).ToArray();
        var ranked = assessed
            .Select(candidate =>
            {
                var confirmed = candidate.Findings.Where(finding => finding.EvidenceState != BdEvidence.Insufficient).ToArray();
                var severity = confirmed.OrderByDescending(finding => BdSeverity.Rank(finding.Severity)).FirstOrDefault()?.Severity
                    ?? BdSeverity.Info;
                return new
                {
                    Candidate = candidate,
                    Severity = severity,
                    Score = confirmed.Sum(finding => BdSeverity.Rank(finding.Severity)),
                    Evidence = confirmed.Any(finding => finding.EvidenceState == BdEvidence.Confirmed)
                        ? BdEvidence.Confirmed : BdEvidence.Suspected
                };
            })
            .OrderByDescending(item => item.Score)
            .ThenBy(item => item.Candidate.Recent7.NetProfit ?? decimal.MaxValue)
            .ThenBy(item => item.Candidate.Asin, StringComparer.Ordinal)
            .ToArray();

        var top = ranked.Take(BusinessDiagnosticsContract.TopRiskCount).Select(item => new BdRiskCandidateDto(
            item.Candidate.Asin, item.Candidate.Title, item.Candidate.ImageUrl, item.Severity, item.Score,
            item.Candidate.Findings.Where(finding => finding.EvidenceState != BdEvidence.Insufficient)
                .OrderByDescending(finding => BdSeverity.Rank(finding.Severity)).Select(finding => finding.Code).ToArray(),
            true, item.Evidence,
            BdText.Money(item.Candidate.Recent7.NetProfit), BdText.Ratio(item.Candidate.Recent7.NetProfit, item.Candidate.Recent7.Sales),
            BdText.Money(item.Candidate.Recent7.Units), BdText.Money(item.Candidate.Recent7.Sales),
            BdText.Money(item.Candidate.Stock.Available), BdText.Money(item.Candidate.Stock.SellableDays),
            item.Candidate.Stock.SellableDaysState, BdText.Money(item.Candidate.Recent7.Clicks),
            BdText.Money(item.Candidate.Recent7.AdSpend), BdText.Sorted(item.Candidate.Reasons),
            Drill.Asin(item.Candidate.Asin))).ToArray();

        var groups = candidates.SelectMany(candidate => candidate.Findings)
            .Where(finding => finding.EvidenceState != BdEvidence.Insufficient)
            .GroupBy(finding => finding.Code, StringComparer.Ordinal)
            .Select(group => new BdIssueGroupDto(group.Key, group.First().Group,
                group.OrderByDescending(finding => BdSeverity.Rank(finding.Severity)).First().Severity,
                group.First().Title, group.Count(),
                group.Any(finding => finding.EvidenceState == BdEvidence.Confirmed) ? BdEvidence.Confirmed : BdEvidence.Suspected,
                group.First().Caveat))
            .OrderByDescending(item => BdSeverity.Rank(item.Severity))
            .ThenByDescending(item => item.AsinCount)
            .ThenBy(item => item.Code, StringComparer.Ordinal)
            .ToArray();

        var summaryReasons = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var candidate in candidates)
            foreach (var reason in candidate.Reasons) summaryReasons.Add(reason);

        var ranking = new BdRiskRankingDto(top, assessed.Length, unassessable.Length, assessed.Length > top.Length,
            $"Top {BusinessDiagnosticsContract.TopRiskCount} ranked by summed confirmed finding severity of the recent 7 days; ties by lower net profit then ASIN. Unassessable ASINs are counted, not ranked.");
        var summary = new BdSummaryDto(groups, assessed.Length, unassessable.Length, BdNotes.ReportsNotAdditive,
            BdText.Sorted(summaryReasons));
        return (ranking, summary);
    }

    // ---- stock evidence ----

    public static BdStockDto Stock(BdPeriods periods, string account, string marketId, string asin, BdStockEvidence evidence,
        BdInventoryPosition? position = null)
    {
        var reasons = new SortedSet<string>(evidence.ReasonCodes, StringComparer.Ordinal);
        if (evidence.SellableDaysState == "missing" && evidence.Available is null) reasons.Add(BdCodes.MissingStock);
        if (position is not null) reasons.UnionWith(position.ReasonCodes.Concat(position.Aging.ReasonCodes));
        var low = evidence.SellableDaysState == "finite" && evidence.SellableDays is { } days && days < 15m;
        var slow = evidence.SellableDaysState == "infinite"
            ? evidence.Available is > 0m
            : evidence.SellableDaysState == "finite" && evidence.SellableDays is { } value && value > 90m;
        bool? noSales = evidence.Available is { } available ? evidence.Units7 is { } units ? units == 0m && available > 0m : null : null;
        var linked = new BdLinkedAnomalyDto("/api/overview/anomalies", "turnover",
            new Dictionary<string, string?>(StringComparer.Ordinal)
            {
                ["section"] = "turnover", ["region"] = evidence.Region ?? "all", ["asin"] = asin
            },
            evidence.SellableDaysState is "finite" or "infinite"
                ? "The existing anomaly report owns the same current-stock rule and shows the identical identity."
                : "Sell-through is unassessable here; the existing anomaly report shows the same identity with its own coverage evidence.");
        return new BdStockDto(evidence.Region, evidence.RegionState, BdText.Money(evidence.Available), evidence.AvailableState,
            evidence.AsOf, "currentSnapshot", BdText.Money(evidence.DailyUnits3), BdText.Money(evidence.DailyUnits7),
            BdText.Money(evidence.DailyUnits14), BdText.Money(evidence.WeightedDailyUnits), BdText.Money(evidence.SellableDays),
            evidence.SellableDaysState, BdText.Money(evidence.Units7), BdText.Money(evidence.Units14), BdText.Money(evidence.Units30),
            low, slow, noSales, evidence.DenominatorMarkets, evidence.DenominatorState,
            "(last3/3)*0.30 + (last7/7)*0.60 + (last14/14)*0.10 daily units of every mapped marketplace of the same inventory region; sellable days = available / weighted daily units; slowStock > 90 days; lowStock < 15 days.",
            BdNotes.StockCurrentOnly + " " + BdNotes.StockDenominator, BdText.Sorted(reasons), linked)
        {
            Inbound = BdText.Money(position?.Inbound), Reserved = BdText.Money(position?.Reserved),
            Aging = position?.Aging ?? BdInventoryAnalysis.UnavailableAging()
        };
    }

    // ---- drill and association helpers ----

    public static BdAssociationDto Association(IReadOnlyList<string> asins, string selectedAsin)
    {
        var normalized = asins.Select(AdvertisingTermQueries.NormalizeAsin).Where(asin => asin.Length > 0)
            .Distinct(StringComparer.Ordinal).OrderBy(asin => asin, StringComparer.Ordinal).ToArray();
        var status = normalized.Length == 0 ? "unknown"
            : normalized.Length == 1 && normalized[0] == AdvertisingTermQueries.NormalizeAsin(selectedAsin) ? "exclusive"
            : normalized.Contains(AdvertisingTermQueries.NormalizeAsin(selectedAsin), StringComparer.Ordinal) ? "mixed"
            : "unrelated";
        var caveat = status switch
        {
            "exclusive" => "The report product evidence associates this ad group/campaign with this ASIN only.",
            "mixed" => BdNotes.ReportsNotAdditive,
            "unrelated" => "The report product evidence does not advertise the selected ASIN in this scope.",
            _ => "No product-report evidence is published for this ad group/campaign, so the association is unknown."
        };
        return new BdAssociationDto(status, normalized.Length, normalized, caveat);
    }
}

public static class Drill
{
    private const string AdEndpoint = "/api/business-diagnostics/advertising";
    private const string AsinEndpoint = "/api/business-diagnostics/asin";

    public static BdDrillDto Asin(string asin) => new(AsinEndpoint, "asin",
        new Dictionary<string, string?>(StringComparer.Ordinal) { ["asin"] = asin });

    // `adType` carries the ACTUAL ad type of the row the drill starts from, so a deeper request stays inside the same
    // report identity instead of silently widening to every ad type of the shop.
    public static BdDrillDto Advertising(string asin, string level, string? campaignId, string? adGroupId,
        string? targetFamily = null, string? targetId = null, string? adType = null) =>
        new(AdEndpoint, level, new Dictionary<string, string?>(StringComparer.Ordinal)
        {
            ["asin"] = asin, ["level"] = level, ["adType"] = adType, ["campaignId"] = campaignId,
            ["adGroupId"] = adGroupId, ["targetFamily"] = targetFamily, ["targetId"] = targetId
        });
}

// Stable, parser-friendly identity key of one advertising identity: base64 of the JSON identity array, exactly like the
// existing term/report keys, so two same-named rows of different identities can never be merged by the client.
public static class BdAdIdentity
{
    public static string Key(params string?[] parts) =>
        Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(System.Text.Json.JsonSerializer.Serialize(parts)));

    public static string NormalizeTerm(string? value) => (value ?? "").Trim().ToLowerInvariant();

    public static string Family(string reportKind) => reportKind is "keyword" or "search_keyword" ? BdFamilies.Keyword : BdFamilies.ProductTarget;

    public static string? TargetId(string reportKind, string? keywordId, string? targetId) =>
        Family(reportKind) == BdFamilies.Keyword ? keywordId : targetId;

    public static string? Text(string reportKind, string? keywordText, string? expression) =>
        (reportKind is "keyword" or "search_keyword" ? keywordText : expression) is { } value && !string.IsNullOrWhiteSpace(value)
            ? value.Trim() : null;
}

// One published product-report evidence row: the actual ad type, campaign and ad group that advertise one ASIN of the
// exact source account and marketplace the query layer already constrained.
public sealed record BdAdEvidence(string AdType, string? CampaignId, string? GroupId, string? Asin);

// The exact ASIN scope of one advertising drill. A campaign is associated when the product report advertises the selected
// ASIN inside it; every deeper level is associated only through the exact ad group, never through the campaign a group
// happens to belong to. Keys carry the ACTUAL ad type, so the same campaign/group ids under SP and SB stay two different
// identities, and a blank group id is never a join key.
public sealed class BdAdScopeSet
{
    private readonly HashSet<(string AdType, string Campaign)> campaigns = new();
    private readonly HashSet<(string AdType, string Campaign, string Group)> groups = new();
    public int CampaignCount => campaigns.Count;
    public int GroupCount => groups.Count;
    // Deterministic order for responses and tests: actual ad type first, then the stable published ids.
    public IEnumerable<(string AdType, string Campaign)> CampaignEntries =>
        campaigns.OrderBy(entry => entry.AdType, StringComparer.Ordinal).ThenBy(entry => entry.Campaign, StringComparer.Ordinal);
    public bool AllowsCampaign(string? adType, string? campaign) =>
        adType is not null && campaign is not null && campaigns.Contains((adType, campaign));
    public bool AllowsGroup(string? adType, string? campaign, string? group) =>
        adType is not null && campaign is not null && !string.IsNullOrWhiteSpace(group)
        && groups.Contains((adType, campaign, group));
    // Parent checks ignore the request's adType filter, because 'all' is not a published ad type: they only answer whether
    // the supplied parent identity advertises the selected ASIN at all.
    public bool HasCampaign(string? campaign) =>
        campaign is not null && campaigns.Any(entry => entry.Campaign == campaign);
    public bool HasGroup(string? campaign, string? group) =>
        campaign is not null && !string.IsNullOrWhiteSpace(group)
        && groups.Any(entry => entry.Campaign == campaign && entry.Group == group);
    public string[] CampaignKeys() => campaigns.Select(entry => entry.AdType + "|" + entry.Campaign).ToArray();
    public string[] GroupKeys() => groups.Select(entry => entry.AdType + "|" + entry.Campaign + "|" + entry.Group).ToArray();
    public void Add(string adType, string campaign, string? group)
    {
        campaigns.Add((adType, campaign));
        if (!string.IsNullOrWhiteSpace(group)) groups.Add((adType, campaign, group));
    }
}

public static class BdAdScope
{
    public static BdAdScopeSet Of(IEnumerable<BdAdEvidence> product, string selectedAsin)
    {
        var scope = new BdAdScopeSet();
        var asin = AdvertisingTermQueries.NormalizeAsin(selectedAsin);
        foreach (var entry in product)
        {
            var adType = (entry.AdType ?? "").Trim().ToUpperInvariant();
            var campaign = entry.CampaignId?.Trim();
            if (adType.Length == 0 || string.IsNullOrEmpty(campaign)) continue;
            if (AdvertisingTermQueries.NormalizeAsin(entry.Asin) != asin) continue;
            scope.Add(adType, campaign, entry.GroupId);
        }
        return scope;
    }
}

