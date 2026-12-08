using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

// ---- inputs, built by the read layer and evaluated by the pure functions below ----

// One physical current-stock source row. Only the exact published source location (batch, page, ordinal) identifies a
// row, so an overlapping publication cannot double count one record, and a warehouse shared by several marketplaces is
// aggregated once per ASIN identity instead of being multiplied by the shop join.
public sealed record AnomalyStockRow(string SourceAccount, string Region, string Asin, long BatchId, int PageNo, int Ordinal,
    decimal? Available, string? ProductName, string? ImageUrl, DateTime? PublishedAt);

public sealed record AnomalyStockPosition(string SourceAccount, string Region, string Asin, decimal? Available,
    string? Title, string? ImageUrl);

// One regional ASIN day: the money values are already converted monthly per source account into the region currency,
// and an unknown value stays null. `Reasons` explains every unknown field of the day; a real zero has no reason.
public sealed record AnomalyDay(DateOnly Date, decimal? Units, decimal? Sales, decimal? NetProfit, decimal? Impressions,
    decimal? Clicks, decimal? AdOrders, decimal? AdSpend, IReadOnlyList<string> Reasons);

public sealed record AnomalyCampaignDay(DateOnly Date, decimal? Impressions, decimal? Clicks, decimal? AdOrders,
    decimal? AdSpend, IReadOnlyList<string> Reasons);

// `StockPresent`/`Available` come from the current FBA snapshot; `SalesEvidence` is true when the same-account
// listing or fact evidence places the ASIN in at least one marketplace of this region (a required marketplace cohort).
public sealed record AnomalyAsinInput(string SourceAccount, string Region, string Asin, bool StockPresent, decimal? Available,
    string? Title, string? ImageUrl, bool SalesEvidence, IReadOnlyList<AnomalyDay> Days);

// `Products` is the already-resolved display evidence of this campaign's exact source account + marketplace listings,
// keyed by ASIN. It is optional so older callers/tests keep working and an unresolved product is simply null.
public sealed record AnomalyCampaignInput(string SourceAccount, string Region, string MarketId, string AdType, string CampaignId,
    string? Currency, string? Name, IReadOnlyList<(DateOnly Date, string Asin)> ProductEvidence,
    IReadOnlyList<AnomalyCampaignDay> Days, string? ShopName = null, string? SiteCode = null, string? SiteName = null,
    string? MarketName = null, IReadOnlyDictionary<string, (string? Title, string? ImageUrl)>? Products = null);

// Source evidence that sits only on marketplaces without a current UK/EU warehouse association. It belongs to no region
// and is carried as its own identity (never guessed into a region by country), so the ASIN filter and the applicable
// d7/d14 windows can be applied to it exactly like the region-placed cohort.
public sealed record AnomalyUnmappedAsin(string SourceAccount, string Asin);

public sealed record AnomalyUnmappedCampaign(string SourceAccount, string MarketId, string AdType, string CampaignId,
    IReadOnlyList<(DateOnly Date, string Asin)> ProductEvidence);

public sealed record AnomalyInputs(DateOnly EndDate, string? StockAsOf, IReadOnlyList<AnomalyAsinInput> Asins,
    IReadOnlyList<AnomalyCampaignInput> Campaigns, IReadOnlyList<AnomalyUnmappedAsin> UnmappedAsins,
    IReadOnlyList<AnomalyUnmappedCampaign> UnmappedCampaigns);

// ---- pure evaluator: no database, no clock, no ambient state ----

public static class OverviewAnomalyEvaluation
{
    private const string Turnover = "turnover";
    private const string Profit = "profit";
    private const string Advertising = "advertising";

    // Exact source-location dedupe first, then one sum per ASIN identity. A shared warehouse therefore contributes its
    // physical rows once, and different SKU/FNSKU rows of the same ASIN are preserved rather than collapsed by quantity.
    public static IReadOnlyList<AnomalyStockPosition> AggregateStock(IEnumerable<AnomalyStockRow> rows)
    {
        var distinct = new Dictionary<(string Account, long Batch, int Page, int Ordinal), AnomalyStockRow>();
        foreach (var row in rows)
        {
            if (string.IsNullOrWhiteSpace(row.SourceAccount) || string.IsNullOrWhiteSpace(row.Asin) || string.IsNullOrWhiteSpace(row.Region))
                continue;
            var key = (row.SourceAccount, row.BatchId, row.PageNo, row.Ordinal);
            if (!distinct.TryGetValue(key, out var existing)
                || (row.PublishedAt ?? DateTime.MinValue) > (existing.PublishedAt ?? DateTime.MinValue))
                distinct[key] = row;
        }

        return distinct.Values
            .GroupBy(row => (row.SourceAccount, row.Region, row.Asin))
            .OrderBy(group => group.Key.SourceAccount, StringComparer.Ordinal)
            .ThenBy(group => group.Key.Region, StringComparer.Ordinal)
            .ThenBy(group => group.Key.Asin, StringComparer.Ordinal)
            .Select(group =>
            {
                // A group with any unknown balance stays unknown: a missing quantity is never turned into zero.
                var available = group.Any(row => row.Available is null) ? (decimal?)null : group.Sum(row => row.Available!.Value);
                var label = group.OrderByDescending(row => row.PublishedAt ?? DateTime.MinValue)
                    .ThenByDescending(row => row.PageNo).ThenByDescending(row => row.Ordinal).First();
                return new AnomalyStockPosition(group.Key.SourceAccount, group.Key.Region, group.Key.Asin, available,
                    label.ProductName, label.ImageUrl);
            })
            .ToArray();
    }

    // The user's weighted score, not a statistical interval: (last3/3)*0.30 + (last7/7)*0.60 + (last14/14)*0.10.
    // Incomplete or negative unit inputs leave the score unknown instead of averaging over a shorter window.
    public static decimal? WeightedDailyUnits(decimal? last3, decimal? last7, decimal? last14)
    {
        if (last3 is not { } d3 || last7 is not { } d7 || last14 is not { } d14) return null;
        if (d3 < 0 || d7 < 0 || d14 < 0) return null;
        return d3 / 3m * 0.30m + d7 / 7m * 0.60m + d14 / 14m * 0.10m;
    }

    public static (string State, decimal? Days) SellableDays(decimal? available, decimal? weightedDailyUnits)
    {
        // Negative or unknown stock is not a valid numerator and is never divided.
        if (available is not { } stock || stock < 0) return ("missing", null);
        if (weightedDailyUnits is not { } weight || weight < 0) return ("missing", null);
        // Infinite days only exist with known positive stock: zero stock and zero demand has no defined quotient.
        if (weight == 0) return stock > 0 ? ("infinite", null) : ("missing", null);
        return ("finite", stock / weight);
    }

    // Consecutive known zero-unit days ending at the end date, inspected for at most 14 days. A missing or non-zero day
    // breaks the streak, so earlier history is never inferred.
    public static int ZeroSalesStreak(IReadOnlyList<AnomalyDay> days, DateOnly endDate)
    {
        var map = ByDate(days);
        var count = 0;
        for (var offset = 0; offset < 14; offset++)
        {
            if (!map.TryGetValue(endDate.AddDays(-offset), out var day) || day.Units is not { } units || units != 0) break;
            count++;
        }
        return count;
    }

    public static bool SlowStock(string state, decimal? sellableDays, decimal? available) => state switch
    {
        "finite" => sellableDays is { } days && days > 90m,
        "infinite" => available is { } stock && stock > 0,
        _ => false
    };

    public static bool LowStock(string state, decimal? sellableDays) =>
        state == "finite" && sellableDays is { } days && days < 15m;
    // Tri-state: a known stock at or below 10 can never trigger, and the rule needs the four known zero-unit days ending
    // at the end date. A known non-zero day proves the rule does not apply; an unknown day in those four leaves it
    // unassessable instead of inventing (or denying) a streak.
    public static bool? NoSales4d(decimal? available, IReadOnlyList<AnomalyDay> days, DateOnly endDate)
    {
        if (available is not { } stock) return null;
        if (stock <= 10m) return false;
        var map = ByDate(days);
        for (var offset = 0; offset < 4; offset++)
        {
            if (!map.TryGetValue(endDate.AddDays(-offset), out var day) || day.Units is not { } units) return null;
            if (units != 0) return false;
        }
        return true;
    }
    // The weighted score needs complete, nonnegative daily units. One negative day invalidates it even when the shorter
    // window sums happen to stay positive.
    public static bool ValidUnitsInput(IReadOnlyList<AnomalyDay> days, DateOnly start, DateOnly end)
    {
        var map = ByDate(days);
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day) || day.Units is not { } units || units < 0) return false;
        }
        return true;
    }

    public static decimal? NetMargin(decimal? netProfit, decimal? sales) =>
        netProfit is { } profit && sales is { } value && value > 0 ? profit / value : null;

    // Tri-state rule results: null means the rule could not be evaluated from the available evidence, false means it
    // was evaluated and does not trigger. A rule that does not apply (for example zero sales for a margin rule) is
    // evaluated, not unassessable.
    public static bool? NetLoss(decimal? netProfit) => netProfit is { } profit ? profit < 0 : null;

    public static bool? LowNetMargin(decimal? sales, decimal? netProfit)
    {
        if (sales is not { } value) return null;
        if (value <= 0) return false;
        if (netProfit is not { } profit) return null;
        return profit / value < 0.05m;
    }

    public static bool? MarginDrop(decimal? netProfit, decimal? sales, decimal? previousNetProfit, decimal? previousSales)
    {
        if (sales is not { } current || previousSales is not { } previous) return null;
        if (current <= 0 || previous <= 0) return false;
        if (netProfit is not { } currentProfit || previousNetProfit is not { } previousProfit) return null;
        return previousProfit / previous - currentProfit / current >= 0.05m;
    }

    public static bool? ClicksNoOrders(decimal? clicks, decimal? adOrders) =>
        clicks is { } value && adOrders is { } orders ? value > 30m && orders == 0 : null;

    // Low CVR needs a meaningful click base: 20 clicks or fewer never prove a conversion problem. The CVR itself stays
    // strictly below 0.02, so exactly 2% is not low.
    public static bool? LowCvr(decimal? clicks, decimal? adOrders) =>
        clicks is { } value && adOrders is { } orders ? value > 20m && orders / value < 0.02m : null;

    // A campaign that spent 11..19 clicks without a single order yet: still below the strict clicksNoOrders gate, so it is
    // only watched. Exactly 10 or 20 clicks and any known order do not match, and an unknown operand stays unassessable.
    public static bool? ZeroOrderWatch(decimal? clicks, decimal? adOrders) =>
        clicks is { } value && adOrders is { } orders ? value > 10m && value < 20m && orders == 0 : null;

    // CPA stays in the campaign's original currency. Without a confirmed source currency the original-currency
    // threshold cannot be claimed, so the rule is unassessable; a zero-order CPA is undefined, never a fabricated number.
    public static bool? HighCpa(decimal? adSpend, decimal? adOrders, string? currency) =>
        currency is null ? null : adSpend is { } spend && adOrders is { } orders ? orders > 0 && spend / orders > 20m : null;

    // TACOS uses total ASIN sales, never attributed advertising sales, and needs a positive sales denominator.
    public static bool? HighTacos(decimal? adSpend, decimal? sales) =>
        adSpend is { } spend && sales is { } value ? value > 0 && spend / value > 0.15m : null;

    public static decimal? Ratio(decimal? value, decimal? denominator) =>
        value is { } numerator && denominator is { } divisor && divisor != 0 ? numerator / divisor : null;

    public static decimal? Sum(IReadOnlyList<AnomalyDay> days, Func<AnomalyDay, decimal?> field, DateOnly start, DateOnly end)
    {
        var map = ByDate(days);
        var total = 0m;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day) || field(day) is not { } value) return null;
            total += value;
        }
        return total;
    }

    private static decimal? Spend(AnomalyDay day) => day.AdSpend is { } value ? Math.Abs(value) : null;

    private static decimal? Sum(IReadOnlyList<AnomalyCampaignDay> days, Func<AnomalyCampaignDay, decimal?> field,
        DateOnly start, DateOnly end)
    {
        var map = days.GroupBy(day => day.Date).ToDictionary(group => group.Key, group => group.First());
        var total = 0m;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day) || field(day) is not { } value) return null;
            total += value;
        }
        return total;
    }

    private static decimal? Spend(AnomalyCampaignDay day) => day.AdSpend is { } value ? Math.Abs(value) : null;

    private static Dictionary<DateOnly, AnomalyDay> ByDate(IReadOnlyList<AnomalyDay> days)
    {
        var map = new Dictionary<DateOnly, AnomalyDay>();
        foreach (var day in days) map[day.Date] = day;
        return map;
    }

    // ---- composition ----

    public static AnomalyResponse Build(AnomalyQuery query, AnomalyInputs inputs)
    {
        var period = AnomalyPeriod.Ending(inputs.EndDate);
        var candidates = Cohort(query, inputs, period);
        var unmapped = UnmappedEvidence(query, inputs, period);

        // Quality counts the evaluated identities/windows of the selected section after region/ASIN filtering and before
        // rule filtering. `Unassessable` means at least one applicable rule could not be evaluated; a candidate may still
        // trigger a different, fully assessable rule.
        var assessedCount = candidates.Count + unmapped;
        var unassessableCount = candidates.Count(candidate => candidate.Unassessable) + unmapped;
        var qualityReasons = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var candidate in candidates.Where(candidate => candidate.Unassessable))
            foreach (var reason in candidate.Reasons) qualityReasons.Add(reason);
        if (unmapped > 0) qualityReasons.Add(AnomalyCodes.UnmappedMarket);

        var rows = candidates.Where(candidate => candidate.Row is not null).Select(candidate => candidate.Row!).ToList();
        // Counts in the rule index are confirmed matching records in this cohort, not per-page counts or a count of
        // healthy/evaluable products. One record can match several rules; it appears only once under "all".
        var ruleMatchCounts = OverviewAnomalyContract.Rules(query.Section).ToDictionary(code => code, _ => 0, StringComparer.Ordinal);
        ruleMatchCounts["all"] = rows.Count;
        foreach (var row in rows)
            foreach (var code in row.RuleCodes) ruleMatchCounts[code]++;
        var matched = query.Rule == "all"
            ? rows
            : rows.Where(row => row.RuleCodes.Contains(query.Rule, StringComparer.Ordinal)).ToList();
        matched.Sort((left, right) => CompareRows(query.Section, left, right));
        var total = matched.Count;
        var pageRows = matched.Skip((query.Page - 1) * query.PageSize).Take(query.PageSize).ToArray();

        // A partial evaluation with a valid triggered rule stays partial: only a cohort with nothing assessable AND no
        // valid alert at all is unavailable, so an empty result is never confused with an impossible assessment.
        var completeness = assessedCount == 0
            ? "unavailable"
            : unassessableCount == 0
                ? "complete"
                : unassessableCount == assessedCount && rows.Count == 0 ? "unavailable" : "partial";

        return new AnomalyResponse(
            new AnomalyQueryEcho(query.Section, query.Region, query.Asin, query.Rule, query.Page, query.PageSize),
            // The endpoint answers on the finished Asia/Shanghai day, which is the business date following the last
            // complete day (endDate is yesterday). The public DTO keeps both fields fixed.
            AnomalyText.Date(period.EndDate.AddDays(1)),
            AnomalyText.Date(period.EndDate),
            inputs.StockAsOf,
            new AnomalyWindowsDto(
                new AnomalyWindowDto(AnomalyText.Date(period.D7Start), AnomalyText.Date(period.D7End)),
                new AnomalyWindowDto(AnomalyText.Date(period.D14Start), AnomalyText.Date(period.D14End))),
            total,
            ruleMatchCounts,
            completeness,
            new AnomalyQualityDto(assessedCount, unassessableCount, qualityReasons.ToArray()),
            Warnings(query, inputs, period, assessedCount, unassessableCount, unmapped, matched, qualityReasons),
            pageRows);
    }

    private sealed record Candidate(AnomalyRow? Row, bool Unassessable, string[] Reasons);

    private static int UnmappedEvidence(AnomalyQuery query, AnomalyInputs inputs, AnomalyPeriod period)
    {
        // An unmapped marketplace has no current UK/EU warehouse association, so it belongs to no region and cannot be
        // assessed. It is counted with its own identity (never silently dropped or guessed into a region by country),
        // respecting the ASIN filter and the d7/d14 windows the selected section really evaluates.
        if (query.Region != "all") return 0;
        var asins = inputs.UnmappedAsins
            .Where(evidence => Matches(query.Asin, evidence.Asin))
            .Select(evidence => (evidence.SourceAccount, evidence.Asin))
            .Distinct().Count();
        return query.Section switch
        {
            Turnover => asins,
            Profit => asins * 2,
            Advertising => asins * 2 + UnmappedCampaignWindows(query, inputs, period),
            _ => asins
        };
    }

    // One unmapped campaign is counted once per evaluated advertising window (d7 and d14) whose own product evidence
    // matches the ASIN filter, exactly like the region-placed campaign cohort.
    private static int UnmappedCampaignWindows(AnomalyQuery query, AnomalyInputs inputs, AnomalyPeriod period)
    {
        var count = 0;
        foreach (var campaign in inputs.UnmappedCampaigns
                     .GroupBy(campaign => (campaign.SourceAccount, campaign.MarketId, campaign.AdType, campaign.CampaignId))
                     .Select(group => group.First()))
        {
            foreach (var periodDays in new[] { 7, 14 })
            {
                var (start, end) = period.Window(periodDays);
                if (query.Asin.Length > 0
                    && !campaign.ProductEvidence.Any(evidence => evidence.Date >= start && evidence.Date <= end
                        && Matches(query.Asin, evidence.Asin)))
                    continue;
                count++;
            }
        }
        return count;
    }

    private static List<Candidate> Cohort(AnomalyQuery query, AnomalyInputs inputs, AnomalyPeriod period)
    {
        var candidates = new List<Candidate>();
        var asins = inputs.Asins
            .Where(identity => query.Region == "all" || identity.Region == query.Region)
            .Where(identity => Matches(query.Asin, identity.Asin))
            .OrderBy(identity => identity.SourceAccount, StringComparer.Ordinal)
            .ThenBy(identity => identity.Region, StringComparer.Ordinal)
            .ThenBy(identity => identity.Asin, StringComparer.Ordinal);

        if (query.Section == Turnover)
        {
            // Every current-stock identity is evaluated once, and an ASIN sold in the region without current stock is
            // counted as unassessable rather than omitted.
            candidates.AddRange(asins.Select(identity => TurnoverCandidate(identity, period)));
            return candidates;
        }

        var sales = asins.Where(identity => identity.SalesEvidence).ToArray();
        if (query.Section == Profit)
        {
            foreach (var identity in sales)
            {
                candidates.Add(ProfitCandidate(identity, period, 7));
                candidates.Add(ProfitCandidate(identity, period, 14));
            }
            return candidates;
        }

        foreach (var campaign in inputs.Campaigns
                     .Where(campaign => query.Region == "all" || campaign.Region == query.Region)
                     .OrderBy(campaign => campaign.SourceAccount, StringComparer.Ordinal)
                     .ThenBy(campaign => campaign.Region, StringComparer.Ordinal)
                     .ThenBy(campaign => campaign.MarketId, StringComparer.Ordinal)
                     .ThenBy(campaign => campaign.CampaignId, StringComparer.Ordinal)
                     .ThenBy(campaign => campaign.AdType, StringComparer.Ordinal)
                     .ThenBy(campaign => campaign.Currency ?? "", StringComparer.Ordinal))
        {
            // The ASIN filter uses the campaign's own product evidence inside the same window, never a first-ASIN guess;
            // a campaign without matching evidence in that window is outside the filtered cohort, not unassessable.
            foreach (var periodDays in new[] { 7, 14 })
            {
                var (start, end) = period.Window(periodDays);
                if (query.Asin.Length > 0
                    && !campaign.ProductEvidence.Any(evidence => evidence.Date >= start && evidence.Date <= end
                        && Matches(query.Asin, evidence.Asin)))
                    continue;
                candidates.Add(CampaignCandidate(campaign, period, periodDays));
            }
        }
        foreach (var identity in sales)
        {
            candidates.Add(TacosCandidate(identity, period, 7));
            candidates.Add(TacosCandidate(identity, period, 14));
        }
        return candidates;
    }

    private static bool Matches(string filter, string asin) =>
        filter.Length == 0 || asin.Contains(filter, StringComparison.Ordinal);

    private static Candidate TurnoverCandidate(AnomalyAsinInput identity, AnomalyPeriod period)
    {
        var days = identity.Days;
        var last3 = Sum(days, day => day.Units, period.EndDate.AddDays(-2), period.EndDate);
        var last7 = Sum(days, day => day.Units, period.D7Start, period.D7End);
        var last14 = Sum(days, day => day.Units, period.D14Start, period.D14End);
        // A complete, nonnegative unit history is required: one negative day invalidates the weighted score even when
        // the shorter window sums stay positive.
        var unitsValid = ValidUnitsInput(days, period.D14Start, period.D14End);
        var weighted = unitsValid ? WeightedDailyUnits(last3, last7, last14) : null;
        var (state, sellableDays) = SellableDays(identity.Available, weighted);
        var zeroSalesDays = ZeroSalesStreak(days, period.EndDate);
        var stockKnown = identity.Available is { } available && available >= 0;
        var negativeUnits = days.Any(day => day.Date >= period.D14Start && day.Date <= period.D14End && day.Units is < 0);

        // Rule assessment is decided by the inputs each rule needs. Optional ad/profit evidence is display context only,
        // so a missing net profit or ad spend never makes a stock rule unassessable.
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        if (!stockKnown) reasons.Add(AnomalyCodes.MissingStock);
        if (weighted is null) AddGapReasons(days, period.D14Start, period.D14End, day => day.Units is null, reasons);
        if (negativeUnits) reasons.Add(AnomalyCodes.MissingSalesValues);

        bool? slowStock = stockKnown && weighted is not null ? SlowStock(state, sellableDays, identity.Available) : null;
        bool? lowStock = stockKnown && weighted is not null ? LowStock(state, sellableDays) : null;
        // noSales4d needs its own streak evidence: an unknown day before four known zeros leaves the rule unassessable
        // instead of asserting "not four zeros" only because the end date itself is known.
        bool? noSales4d = NoSales4d(identity.Available, days, period.EndDate);
        var unassessable = slowStock is null || noSales4d is null || lowStock is null;

        var codes = new List<string>(3);
        if (slowStock == true) codes.Add("slowStock");
        if (noSales4d == true) codes.Add("noSales4d");
        if (lowStock == true) codes.Add("lowStock");
        if (codes.Count == 0) return new Candidate(null, unassessable, reasons.ToArray());

        var sales7 = Sum(days, day => day.Sales, period.D7Start, period.D7End);
        var profit7 = Sum(days, day => day.NetProfit, period.D7Start, period.D7End);
        var impressions = Sum(days, day => day.Impressions, period.D7Start, period.D7End);
        var clicks = Sum(days, day => day.Clicks, period.D7Start, period.D7End);
        var orders = Sum(days, day => day.AdOrders, period.D7Start, period.D7End);
        var spend = Sum(days, Spend, period.D7Start, period.D7End);
        var dailySales = new List<AnomalyDailySaleDto>(7);
        var map = ByDate(days);
        for (var date = period.D7Start; date <= period.D7End; date = date.AddDays(1))
            dailySales.Add(new AnomalyDailySaleDto(AnomalyText.Date(date), map.TryGetValue(date, out var day) ? AnomalyText.Decimal(day.Units) : null));

        // A triggered noSales4d is proven by its latest four known zero-unit days only; the older days of the broader
        // window belong to the weighted stock rules and stay in the row coverage instead of contradicting the alert.
        var ruleCoverage = codes.Select(code => code == "noSales4d"
            ? RuleCoverage(code, days, period.EndDate.AddDays(-3), period.EndDate, day => day.Units is null)
            : RuleCoverage(code, days, period.D14Start, period.D14End, day => day.Units is not >= 0m)).ToArray();
        var row = new AnomalyRow(
            $"asin|{identity.SourceAccount}|{identity.Region}|{identity.Asin}|d0",
            "asin", identity.SourceAccount, identity.Region, identity.Asin, identity.Title, identity.ImageUrl, null,
            codes, null, OverviewAnomalyContract.CurrencyOf(identity.Region),
            AnomalyText.Decimal(identity.Available), AnomalyText.Decimal(weighted), AnomalyText.Decimal(sellableDays),
            state, zeroSalesDays > 0 ? zeroSalesDays : null, dailySales,
            new AnomalyMetricsDto(AnomalyText.Decimal(impressions), AnomalyText.Decimal(clicks),
                AnomalyText.Decimal(Ratio(clicks, impressions)), AnomalyText.Decimal(orders), AnomalyText.Decimal(Ratio(orders, clicks)),
                AnomalyText.Decimal(spend), null, AnomalyText.Decimal(sales7), AnomalyText.Decimal(profit7),
                AnomalyText.Decimal(NetMargin(profit7, sales7)), null),
            null,
            Coverage(days, period.D14Start, period.D14End, day => day.Units is not >= 0m),
            ruleCoverage);
        return new Candidate(row, unassessable, reasons.ToArray());
    }

    private static Candidate ProfitCandidate(AnomalyAsinInput identity, AnomalyPeriod period, int periodDays)
    {
        var days = identity.Days;
        var (start, end) = period.Window(periodDays);
        var sales = Sum(days, day => day.Sales, start, end);
        var netProfit = Sum(days, day => day.NetProfit, start, end);
        var adSpend = Sum(days, Spend, start, end);
        var previousSales = Sum(days, day => day.Sales, period.PreviousStart, period.PreviousEnd);
        var previousNetProfit = Sum(days, day => day.NetProfit, period.PreviousStart, period.PreviousEnd);
        var netMargin = NetMargin(netProfit, sales);
        var previousNetMargin = NetMargin(previousNetProfit, previousSales);

        bool? netLoss = NetLoss(netProfit);
        bool? lowNetMargin = LowNetMargin(sales, netProfit);
        bool? marginDrop = periodDays == 7 ? MarginDrop(netProfit, sales, previousNetProfit, previousSales) : null;
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        AddGapReasons(days, start, end, day => day.Sales is null || day.NetProfit is null, reasons);
        if (periodDays == 7 && marginDrop is null)
            AddGapReasons(days, period.PreviousStart, period.PreviousEnd, day => day.Sales is null || day.NetProfit is null, reasons);
        var unassessable = netLoss is null || lowNetMargin is null || (periodDays == 7 && marginDrop is null);

        var codes = new List<string>(3);
        if (netLoss == true) codes.Add("netLoss");
        if (lowNetMargin == true) codes.Add("lowNetMargin");
        if (marginDrop == true) codes.Add("marginDrop");
        if (codes.Count == 0) return new Candidate(null, unassessable, reasons.ToArray());

        // Each profit rule is proven by its own operands: netLoss needs net profit, the margin rules need sales and net
        // profit, and marginDrop additionally needs the preceding seven days that form its comparison baseline.
        var ruleCoverage = codes.Select(code =>
        {
            var drop = code == "marginDrop";
            return RuleCoverage(code, days, drop ? period.PreviousStart : start, drop ? period.D7End : end,
                day => code == "netLoss" ? day.NetProfit is null : day.Sales is null || day.NetProfit is null);
        }).ToArray();
        var row = new AnomalyRow(
            $"asin|{identity.SourceAccount}|{identity.Region}|{identity.Asin}|d{periodDays}",
            "asin", identity.SourceAccount, identity.Region, identity.Asin, identity.Title, identity.ImageUrl, null,
            codes, periodDays, OverviewAnomalyContract.CurrencyOf(identity.Region),
            null, null, null, "missing", null, Array.Empty<AnomalyDailySaleDto>(),
            new AnomalyMetricsDto(null, null, null, null, null, AnomalyText.Decimal(adSpend), null,
                AnomalyText.Decimal(sales), AnomalyText.Decimal(netProfit), AnomalyText.Decimal(netMargin),
                AnomalyText.Decimal(Ratio(adSpend, sales))),
            periodDays == 7 ? AnomalyText.Decimal(previousNetMargin) : null,
            Coverage(days, start, end, day => day.Sales is null || day.NetProfit is null),
            ruleCoverage);
        return new Candidate(row, unassessable, reasons.ToArray());
    }

    private static Candidate CampaignCandidate(AnomalyCampaignInput campaign, AnomalyPeriod period, int periodDays)
    {
        var days = campaign.Days;
        var (start, end) = period.Window(periodDays);
        var impressions = Sum(days, day => day.Impressions, start, end);
        var clicks = Sum(days, day => day.Clicks, start, end);
        var orders = Sum(days, day => day.AdOrders, start, end);
        var spend = Sum(days, Spend, start, end);

        bool? clicksNoOrders = ClicksNoOrders(clicks, orders);
        bool? lowCvr = LowCvr(clicks, orders);
        bool? zeroOrderWatch = ZeroOrderWatch(clicks, orders);
        // The original-currency CPA threshold needs a confirmed source currency: without it clicks/CVR stay assessable
        // while the CPA stays unknown instead of being claimed as original money.
        var currencyKnown = campaign.Currency is not null;
        bool? highCpa = HighCpa(spend, orders, campaign.Currency);
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        AddGapReasons(days, start, end, day => day.Impressions is null || day.Clicks is null || day.AdOrders is null || day.AdSpend is null, reasons);
        if (!currencyKnown) reasons.Add(AnomalyCodes.MissingAdValues);
        var unassessable = clicksNoOrders is null || lowCvr is null || zeroOrderWatch is null || highCpa is null;

        var codes = new List<string>(4);
        if (clicksNoOrders == true) codes.Add("clicksNoOrders");
        if (lowCvr == true) codes.Add("lowCvr");
        if (highCpa == true) codes.Add("highCpa");
        // The watch code is appended after the urgent rules so a row's priority stays that of its most urgent match.
        if (zeroOrderWatch == true) codes.Add("zeroOrderWatch");
        if (codes.Count == 0) return new Candidate(null, unassessable, reasons.ToArray());

        var asins = campaign.ProductEvidence
            .Where(evidence => evidence.Date >= start && evidence.Date <= end)
            .Select(evidence => evidence.Asin)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(asin => asin, StringComparer.Ordinal)
            .ToArray();
        // clicksNoOrders/lowCvr/zeroOrderWatch are proven by clicks and orders; highCpa by spend and orders with a
        // confirmed currency. A missing impression count stays in the broader row coverage and never makes a matched
        // click rule look unproven.
        var ruleCoverage = codes.Select(code => RuleCoverage(code, days, start, end,
            day => code == "highCpa"
                ? day.AdSpend is null || day.AdOrders is null
                : day.Clicks is null || day.AdOrders is null)).ToArray();
        // One product entry per window ASIN in the same order as `asins`; an ASIN without exact-identity listing
        // evidence keeps explicit nulls instead of borrowing another marketplace's image or title.
        var products = asins.Select(asin => campaign.Products is { } resolved
                && resolved.TryGetValue(asin, out var product)
            ? new AnomalyCampaignProductDto(asin, product.ImageUrl, product.Title)
            : new AnomalyCampaignProductDto(asin, null, null)).ToArray();
        var row = new AnomalyRow(
            $"campaign|{campaign.SourceAccount}|{campaign.MarketId}|{campaign.AdType}|{campaign.CampaignId}|{campaign.Currency ?? ""}|d{periodDays}",
            "campaign", campaign.SourceAccount, campaign.Region, null, null, null,
            new AnomalyCampaignDto(campaign.MarketId, campaign.CampaignId, campaign.AdType, campaign.Name, asins,
                campaign.ShopName, campaign.SiteCode, campaign.SiteName, campaign.MarketName, products),
            codes, periodDays, campaign.Currency, null, null, null, "missing", null, Array.Empty<AnomalyDailySaleDto>(),
            new AnomalyMetricsDto(AnomalyText.Decimal(impressions), AnomalyText.Decimal(clicks),
                AnomalyText.Decimal(Ratio(clicks, impressions)), AnomalyText.Decimal(orders), AnomalyText.Decimal(Ratio(orders, clicks)),
                AnomalyText.Decimal(spend), currencyKnown ? AnomalyText.Decimal(Ratio(spend, orders)) : null,
                null, null, null, null),
            null,
            Coverage(days, start, end, day => day.Impressions is null || day.Clicks is null || day.AdOrders is null || day.AdSpend is null),
            ruleCoverage);
        return new Candidate(row, unassessable, reasons.ToArray());
    }

    private static Candidate TacosCandidate(AnomalyAsinInput identity, AnomalyPeriod period, int periodDays)
    {
        var days = identity.Days;
        var (start, end) = period.Window(periodDays);
        var sales = Sum(days, day => day.Sales, start, end);
        var adSpend = Sum(days, Spend, start, end);
        var netProfit = Sum(days, day => day.NetProfit, start, end);
        bool? highTacos = HighTacos(adSpend, sales);
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        if (highTacos is null) AddGapReasons(days, start, end, day => day.Sales is null || day.AdSpend is null, reasons);
        if (highTacos != true) return new Candidate(null, highTacos is null, reasons.ToArray());

        var impressions = Sum(days, day => day.Impressions, start, end);
        var clicks = Sum(days, day => day.Clicks, start, end);
        var orders = Sum(days, day => day.AdOrders, start, end);
        // TACOS proof is the total sales and ad spend of the same window, never an unrelated ad count.
        var ruleCoverage = new[] { RuleCoverage("highTacos", days, start, end, day => day.Sales is null || day.AdSpend is null) };
        var row = new AnomalyRow(
            $"asin|{identity.SourceAccount}|{identity.Region}|{identity.Asin}|d{periodDays}",
            "asin", identity.SourceAccount, identity.Region, identity.Asin, identity.Title, identity.ImageUrl, null,
            ["highTacos"], periodDays, OverviewAnomalyContract.CurrencyOf(identity.Region),
            null, null, null, "missing", null, Array.Empty<AnomalyDailySaleDto>(),
            new AnomalyMetricsDto(AnomalyText.Decimal(impressions), AnomalyText.Decimal(clicks),
                AnomalyText.Decimal(Ratio(clicks, impressions)), AnomalyText.Decimal(orders), AnomalyText.Decimal(Ratio(orders, clicks)),
                AnomalyText.Decimal(adSpend), null, AnomalyText.Decimal(sales), AnomalyText.Decimal(netProfit),
                AnomalyText.Decimal(NetMargin(netProfit, sales)), AnomalyText.Decimal(Ratio(adSpend, sales))),
            null,
            Coverage(days, start, end, day => day.Sales is null || day.AdSpend is null),
            ruleCoverage);
        return new Candidate(row, false, reasons.ToArray());
    }


    // Proof coverage of one triggered rule: only the operands and window that rule really matched. A confirmed
    // noSales4d alert is complete when its latest four explicit zero-unit days are known, even when older days of the
    // broader 14-day window are missing. slowStock/lowStock keep the full 14-day window their 30/60/10 weighting needs.
    private static AnomalyRuleCoverageDto RuleCoverage(string ruleCode, IReadOnlyList<AnomalyDay> days, DateOnly start,
        DateOnly end, Func<AnomalyDay, bool> gap)
    {
        var map = ByDate(days);
        var missing = new List<string>();
        var codes = new SortedSet<string>(StringComparer.Ordinal);
        var known = 0;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day))
            {
                missing.Add(AnomalyText.Date(date));
                codes.Add(AnomalyCodes.MissingSalesDays);
                continue;
            }
            if (!gap(day)) { known++; continue; }
            missing.Add(AnomalyText.Date(date));
            foreach (var reason in day.Reasons) codes.Add(reason);
            if (day.Reasons.Count == 0) codes.Add(AnomalyCodes.MissingSalesValues);
        }
        return new AnomalyRuleCoverageDto(ruleCode, RuleCoverageState(known, missing.Count), missing.ToArray(), codes.ToArray());
    }

    private static AnomalyRuleCoverageDto RuleCoverage(string ruleCode, IReadOnlyList<AnomalyCampaignDay> days, DateOnly start,
        DateOnly end, Func<AnomalyCampaignDay, bool> gap)
    {
        var map = days.GroupBy(day => day.Date).ToDictionary(group => group.Key, group => group.First());
        var missing = new List<string>();
        var codes = new SortedSet<string>(StringComparer.Ordinal);
        var known = 0;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day))
            {
                missing.Add(AnomalyText.Date(date));
                codes.Add(AnomalyCodes.MissingAdDays);
                continue;
            }
            if (!gap(day)) { known++; continue; }
            missing.Add(AnomalyText.Date(date));
            foreach (var reason in day.Reasons) codes.Add(reason);
            if (day.Reasons.Count == 0) codes.Add(AnomalyCodes.MissingAdValues);
        }
        return new AnomalyRuleCoverageDto(ruleCode, RuleCoverageState(known, missing.Count), missing.ToArray(), codes.ToArray());
    }

    private static string RuleCoverageState(int known, int missing) =>
        known == 0 ? "unavailable" : missing == 0 ? "complete" : "partial";

    // The row coverage describes the inputs the row's own rules need: a missing exchange rate (money) does not make a
    // fully known unit window look incomplete, while the reason codes still list every gap the row displays.
    private static AnomalyCoverageDto Coverage(IReadOnlyList<AnomalyDay> days, DateOnly start, DateOnly end,
        Func<AnomalyDay, bool> gap)
    {
        var map = ByDate(days);
        return Coverage(start, end, date => map.TryGetValue(date, out var day)
            ? (true, gap(day), day.Reasons)
            : (false, true, (IReadOnlyList<string>)[AnomalyCodes.MissingSalesDays]));
    }

    private static AnomalyCoverageDto Coverage(IReadOnlyList<AnomalyCampaignDay> days, DateOnly start, DateOnly end,
        Func<AnomalyCampaignDay, bool> gap)
    {
        var map = days.GroupBy(day => day.Date).ToDictionary(group => group.Key, group => group.First());
        return Coverage(start, end, date => map.TryGetValue(date, out var day)
            ? (true, gap(day), day.Reasons)
            : (false, true, (IReadOnlyList<string>)[AnomalyCodes.MissingAdDays]));
    }

    private static AnomalyCoverageDto Coverage(DateOnly start, DateOnly end,
        Func<DateOnly, (bool Present, bool Gap, IReadOnlyList<string> Reasons)> day)
    {
        var missing = new List<string>();
        var codes = new SortedSet<string>(StringComparer.Ordinal);
        var known = 0;
        var total = 0;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            total++;
            var (present, gap, reasons) = day(date);
            if (!present || gap) missing.Add(AnomalyText.Date(date));
            else known++;
            foreach (var reason in reasons) codes.Add(reason);
        }
        var state = known == 0 ? "unavailable" : missing.Count == 0 ? "complete" : "partial";
        return new AnomalyCoverageDto(state, missing.ToArray(), codes.ToArray());
    }

    private static void AddGapReasons(IReadOnlyList<AnomalyDay> days, DateOnly start, DateOnly end,
        Func<AnomalyDay, bool> gap, SortedSet<string> reasons)
    {
        var map = ByDate(days);
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day)) { reasons.Add(AnomalyCodes.MissingSalesDays); continue; }
            if (!gap(day)) continue;
            foreach (var reason in day.Reasons) reasons.Add(reason);
            if (day.Reasons.Count == 0) reasons.Add(AnomalyCodes.MissingSalesValues);
        }
    }

    private static void AddGapReasons(IReadOnlyList<AnomalyCampaignDay> days, DateOnly start, DateOnly end,
        Func<AnomalyCampaignDay, bool> gap, SortedSet<string> reasons)
    {
        var map = days.GroupBy(day => day.Date).ToDictionary(group => group.Key, group => group.First());
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            if (!map.TryGetValue(date, out var day)) { reasons.Add(AnomalyCodes.MissingAdDays); continue; }
            if (!gap(day)) continue;
            foreach (var reason in day.Reasons) reasons.Add(reason);
            if (day.Reasons.Count == 0) reasons.Add(AnomalyCodes.MissingAdValues);
        }
    }

    // Deterministic ordering: rule priority, source account, region, ASIN/campaign identity, period. The row key is the
    // final tie-breaker so paging can never repeat or skip a row.
    public static int CompareRows(string section, AnomalyRow left, AnomalyRow right)
    {
        var rules = OverviewAnomalyContract.Rules(section);
        var priority = Array.IndexOf(rules, left.RuleCodes[0]).CompareTo(Array.IndexOf(rules, right.RuleCodes[0]));
        if (priority != 0) return priority;
        var compared = string.CompareOrdinal(left.SourceAccount, right.SourceAccount);
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Region, right.Region);
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Asin ?? "", right.Asin ?? "");
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Campaign?.MarketId ?? "", right.Campaign?.MarketId ?? "");
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Campaign?.CampaignId ?? "", right.Campaign?.CampaignId ?? "");
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Campaign?.AdType ?? "", right.Campaign?.AdType ?? "");
        if (compared != 0) return compared;
        compared = string.CompareOrdinal(left.Currency ?? "", right.Currency ?? "");
        if (compared != 0) return compared;
        compared = (left.PeriodDays ?? 0).CompareTo(right.PeriodDays ?? 0);
        if (compared != 0) return compared;
        return string.CompareOrdinal(left.Key, right.Key);
    }

    private static string[] Warnings(AnomalyQuery query, AnomalyInputs inputs, AnomalyPeriod period, int assessedCount,
        int unassessableCount, int unmapped, IReadOnlyList<AnomalyRow> rows, SortedSet<string> qualityReasons)
    {
        var warnings = new List<string>
        {
            $"Both windows end on the latest finished Asia/Shanghai day {AnomalyText.Date(period.EndDate)}: " +
            $"d7 {AnomalyText.Date(period.D7Start)}..{AnomalyText.Date(period.D7End)}, " +
            $"d14 {AnomalyText.Date(period.D14Start)}..{AnomalyText.Date(period.D14End)}; the preceding seven days " +
            $"{AnomalyText.Date(period.PreviousStart)}..{AnomalyText.Date(period.PreviousEnd)} are the margin baseline.",
            inputs.StockAsOf is null
                ? "Current stock comes from the latest published api_107 FBA snapshot, which has no published timestamp here; it is a current position, not historical stock."
                : $"Current stock is the latest published api_107 FBA snapshot as of {inputs.StockAsOf}; it is a current position, not historical stock.",
            "Stock is aggregated once per physical source row, so a warehouse shared by several marketplaces is not multiplied."
        };
        if (query.Section == Turnover)
            warnings.Add("Weighted daily units = last3/3*0.30 + last7/7*0.60 + last14/14*0.10; a no-sales streak is counted over at most 14 inspected days.");
        if (query.Section == Profit)
            warnings.Add("Profit thresholds are proposed defaults: netLoss below 0, lowNetMargin below 0.05, marginDrop at least 0.05 versus the preceding seven days.");
        if (query.Section == Advertising)
            warnings.Add("Campaign metrics read only the campaign report kind; the product report kind is used only as exact related-ASIN evidence, never to allocate a multi-product campaign's cost.");
        warnings.Add("Regional ASIN money is GBP for UK and EUR for EU, converted month by month per source account; metric counts are not converted.");
        warnings.Add("Regional ASIN demand sums only the actual published 072/asin report rows of each verified complete " +
                      "all-market day; a listed marketplace without a row contributes nothing, and a whole ASIN day " +
                      "without any real regional row stays unknown instead of being invented as zero.");
        if (query.Section == Advertising)
            warnings.Add("Campaign money and CPA stay in the campaign's original currency and are never converted.");

        if (assessedCount == 0)
            warnings.Add("No evaluated identity or window exists for this section, region and filter, so no assessment can be claimed.");
        else if (unassessableCount > 0)
            warnings.Add($"{unassessableCount} of {assessedCount} evaluated identities/windows could not be fully evaluated " +
                         $"({string.Join(", ", qualityReasons)}); an incomplete evaluation is not a clean result.");
        if (unmapped > 0)
            warnings.Add($"{unmapped} identity/window has source evidence only on marketplaces without a current UK/EU warehouse association; " +
                         "it cannot be placed in a region and is counted as unassessable instead of being guessed by country.");
        if (rows.Any(row => row.Coverage.ReasonCodes.Contains(AnomalyCodes.MissingFx, StringComparer.Ordinal)))
            warnings.Add("Missing or conflicting monthly exchange rates left some regional money unknown instead of summing mixed currencies.");
        if (rows.Any(row => row.ZeroSalesDays == 14))
            warnings.Add("At least one no-sales streak reached the 14 inspected days; earlier history is not inferred.");
        return warnings.ToArray();
    }
}
