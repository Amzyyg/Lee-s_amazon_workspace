using System.Data;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

namespace Yfn.Workbench.Api.Modules;

// Campaign daily and period budget utilization (Gap 3 of SONNET_PARITY_SPEC, approved view-model in
// approved/adsParity.ts). This module only aggregates already projected campaign daily facts from
// mart.reporting_ad_daily (report_kind='campaign'); it performs no source/business transformation and reads no
// other report kind. The existing /usage-evidence endpoint keeps its route and meaning and is not reused here.
//
// Documented conventions (server-computed, never recomputed by the caller):
// - One record per calendar day of the requested range, in date order. A day without a published fact is missing,
//   never zero.
// - A day's budget is that day's own published budget for the same source identity. It is never carried forward
//   from another day and never filled from the last known daily budget.
// - Ratios are plain decimal divisions serialized with the existing decimal-string convention. No display rounding
//   or scale is invented here (the approved contract declares none); formatting belongs to the display layer.
// - Period usage is sum(cost)/sum(budget) over paired days only: days where cost and budget are both known and
//   non-negative. It is never an arithmetic mean of the daily ratios.
// - Paired days include explicit zero-budget days, because both inputs exist there. If the paired budget sum is
//   exactly 0 the period state is zeroBudget and the value is null (no invented infinity).
// - With no paired day the period state is noPairedDays and the paired sums are null (unknown scope). They are not
//   turned into 0; only an explicitly empty paired sum would be 0, and that case is represented as null too.
// - Same-day duplicates: raw.current_batch already selects one current batch per scope, so repeated rows can only
//   come from overlapping published scopes for that day. Identical values are collapsed and reported in warnings;
//   conflicting values are never resolved by publication order and are reported as an invalidInput day with unknown
//   values. Daily budgets are never summed.
// - All values, budgets and ratios are in one source identity (source account, market, campaign, ad type,
//   currency). Different identities are never summed; an ambiguous scope is rejected instead. The identity comes from
//   the requested range; when that has no fact, from the bounded immediately preceding equal-length window; and when
//   that is empty too, from the campaign's own facts through the selected end (bounded DISTINCT ... LIMIT 2). The last
//   step only completes the identity/last-known-budget contract for an older history: no window is moved, no budget is
//   carried into a daily row and no future evidence is read. There is no cross-identity fallback.
// - Dates are Asia/Shanghai business dates. The stored business_date is used as-is and never converted.
// - lastKnownDailyBudget is a separate reference value taken at or before the selected end date and never feeds
//   any daily or period ratio. Conflicting published values for its latest date make it unavailable, not arbitrary.

public sealed record BudgetUsageFact(DateOnly Date, decimal? Cost, decimal? Budget, bool Conflicting = false);
public sealed record BudgetUsageDayRow(DateOnly Date, decimal? Cost, decimal? Budget, DateOnly? BudgetSourceDate,
    decimal? Usage, string State);
public sealed record BudgetUsagePeriod(DateOnly Start, DateOnly End, int ExpectedDays, int PairedDays,
    string[] MissingCostDates, string[] MissingBudgetDates, string[] ZeroBudgetDates, string[] InvalidDates,
    decimal? SumCost, decimal? SumBudget, decimal? Usage, string State, BudgetUsageDayRow[] Days);
// Source identity that owns a campaign daily fact. Present=false means no campaign fact exists through the selected end.
public sealed record BudgetUsageIdentity(bool Present, string? SourceAccount, string? AdType, string? Currency,
    string? UnavailableReason);
// Same ComparisonValue shape as ReportingContracts.Changes, mapped to decimal strings.
public sealed record BudgetUsageComparison(string? Current, string? Previous, string BaselineState, string? AbsoluteChange,
    string? RelativeChange);

public static class BudgetUsageQueries
{
    private const string IdentitySql = """
        SELECT DISTINCT source_account,ad_type,currency FROM mart.reporting_ad_daily
        WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign
          AND business_date BETWEEN @start AND @end
        ORDER BY source_account,ad_type,currency
        """;
    // Campaign facts through the selected end, bounded to two distinct identity rows: enough to distinguish one source
    // identity from several without materializing history. A future fact is never read.
    private const string HistoryIdentitySql = """
        SELECT DISTINCT source_account,ad_type,currency FROM mart.reporting_ad_daily
        WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign AND business_date<=@end
        ORDER BY source_account,ad_type,currency LIMIT 2
        """;
    // All published rows of the range at the resolved identity. Ordering is deterministic output only; it is not
    // treated as an authoritative precedence between overlapping report scopes (see DayFacts).
    private const string FactSql = """
        SELECT source_account,market_id,campaign_id,ad_type,currency,business_date,daily_budget,cost,published_at,batch_id,page_no,row_no
        FROM mart.reporting_ad_daily
        WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign
          AND business_date BETWEEN @start AND @end
          AND (@source='' OR source_account=@source) AND (@adtype='' OR ad_type=@adtype)
          AND (NOT @filtercurrency OR coalesce(currency,'')=@currency)
        ORDER BY business_date,published_at DESC,batch_id DESC,page_no,row_no
        """;
    // Bounded to the latest known-budget date at or before the selected end; only that date's distinct values are read.
    private const string LastKnownSql = """
        SELECT DISTINCT business_date,daily_budget FROM mart.reporting_ad_daily
        WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign AND daily_budget IS NOT NULL
          AND business_date<=@end AND (@source='' OR source_account=@source) AND (@adtype='' OR ad_type=@adtype)
          AND (NOT @filtercurrency OR coalesce(currency,'')=@currency)
          AND business_date=(SELECT max(business_date) FROM mart.reporting_ad_daily
            WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign AND daily_budget IS NOT NULL
              AND business_date<=@end AND (@source='' OR source_account=@source) AND (@adtype='' OR ad_type=@adtype)
              AND (NOT @filtercurrency OR coalesce(currency,'')=@currency))
        ORDER BY business_date,daily_budget
        """;

    public static void MapBudgetUsage(this WebApplication app) =>
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/budget-usage", BudgetUsage);

    // ---- Pure helpers (offline-testable, no database) ----

    public static string IsoDate(DateOnly date) => date.ToString("yyyy-MM-dd");
    public static string MetricState(decimal? value) => value is null ? "missing" : value == 0m ? "zero" : "present";
    // Full-precision decimal division. Only a decimal overflow is refused (reported as invalidInput by the caller).
    public static bool TryUsageRatio(decimal? cost, decimal? budget, out decimal? ratio)
    {
        ratio = null;
        if (cost is null || budget is null || budget == 0m) return true;
        try { ratio = cost.Value / budget.Value; return true; }
        catch (OverflowException) { return false; }
    }
    public static decimal? UsageRatio(decimal? cost, decimal? budget) =>
        TryUsageRatio(cost, budget, out var ratio) ? ratio : null;
    // Precedence: an invalid (negative) input wins, then the missing cases, then an explicit zero budget, then the
    // ratio. A cost of 0 with a positive budget is a real ratio 0, not missing.
    public static string DayState(decimal? cost, decimal? budget)
    {
        if (cost is < 0m || budget is < 0m) return "invalidInput";
        if (cost is null && budget is null) return "missingBoth";
        if (cost is null) return "missingCost";
        if (budget is null) return "missingBudget";
        return budget == 0m ? "zeroBudget" : "ratio";
    }
    // Equal-length range immediately before the selected range, aligned by calendar offset. A window that would
    // underflow the calendar is rejected instead of throwing.
    public static bool TryPreviousPeriod(DateOnly start, DateOnly end, out DateOnly previousStart, out DateOnly previousEnd)
    {
        previousStart = default;
        previousEnd = default;
        var days = end.DayNumber - start.DayNumber + 1;
        if (days <= 0 || start.DayNumber - days < DateOnly.MinValue.DayNumber) return false;
        previousStart = start.AddDays(-days);
        previousEnd = start.AddDays(-1);
        return true;
    }
    // One fact per calendar day. Every published row of a day is compared: identical rows collapse (and are reported),
    // conflicting rows resolve to no value at all. Publication order is never used as a precedence rule, and daily
    // budgets are never summed.
    public static (BudgetUsageFact[] Facts, string[] IdenticalDuplicateDates, string[] ConflictDates) DayFacts(
        IEnumerable<Dictionary<string, object?>> rows)
    {
        var byDate = new SortedDictionary<DateOnly, List<(decimal? Cost, decimal? Budget)>>();
        foreach (var row in rows)
        {
            if (row["business_date"] is not DateOnly date) continue;
            if (!byDate.TryGetValue(date, out var values)) { values = []; byDate[date] = values; }
            values.Add((row.N("cost"), row.N("daily_budget")));
        }
        var facts = new List<BudgetUsageFact>();
        var duplicates = new List<string>();
        var conflicts = new List<string>();
        foreach (var (date, values) in byDate)
        {
            var first = values[0];
            var identical = values.All(v => v.Cost == first.Cost && v.Budget == first.Budget);
            if (!identical) { conflicts.Add(IsoDate(date)); facts.Add(new BudgetUsageFact(date, null, null, true)); continue; }
            if (values.Count > 1) duplicates.Add(IsoDate(date));
            facts.Add(new BudgetUsageFact(date, first.Cost, first.Budget));
        }
        return (facts.ToArray(), duplicates.ToArray(), conflicts.ToArray());
    }
    // Latest known budget at or before the selected end. Several distinct values for that date are conflicting and
    // are reported as unavailable rather than picked by publication order.
    public static (decimal? Value, DateOnly? AsOfDate, bool Conflicting) LastKnownBudget(
        IEnumerable<Dictionary<string, object?>> rows)
    {
        var known = rows.Where(r => r["business_date"] is DateOnly).ToArray();
        if (known.Length == 0) return (null, null, false);
        var latest = known.Max(r => (DateOnly)r["business_date"]!);
        var values = known.Where(r => (DateOnly)r["business_date"]! == latest).Select(r => r.N("daily_budget")).Distinct().ToArray();
        return values.Length == 1 ? (values[0], latest, false) : (null, null, true);
    }
    // A request must resolve to one report identity. Several identities are reported, not merged.
    public static BudgetUsageIdentity ResolveIdentity(IEnumerable<(string? SourceAccount, string? AdType, string? Currency)> observed)
    {
        var distinct = observed.Distinct().ToArray();
        if (distinct.Length > 1)
            return new(false, null, null, null,
                "该广告活动在相关区间内涉及多个来源账号、广告类型或币种；预算用量不跨报表标识相加，需要明确指定来源范围");
        return distinct.Length == 0
            ? new BudgetUsageIdentity(false, null, null, null, null)
            : new BudgetUsageIdentity(true, distinct[0].SourceAccount, distinct[0].AdType, distinct[0].Currency, null);
    }
    // The requested range decides the identity. Only when it has no fact is the bounded immediately preceding window
    // consulted, so a comparison and the last known daily budget still work for a unique historical source.
    public static BudgetUsageIdentity ResolveIdentity(
        IEnumerable<(string? SourceAccount, string? AdType, string? Currency)> currentRange,
        IEnumerable<(string? SourceAccount, string? AdType, string? Currency)> previousWindow)
    {
        var current = ResolveIdentity(currentRange);
        return current.Present || current.UnavailableReason is not null ? current : ResolveIdentity(previousWindow);
    }
    // Same ComparisonValue shape as ReportingContracts.Changes: a missing baseline stays "missing", never zero.
    public static BudgetUsageComparison ComparisonValue(decimal? current, decimal? previous)
    {
        var delta = current is not null && previous is not null ? current.Value - previous.Value : (decimal?)null;
        return new BudgetUsageComparison(Decimal(current), Decimal(previous),
            previous is null ? "missing" : previous == 0m ? "zero" : "present",
            Decimal(delta), Decimal(delta is null || previous is null or 0m ? null : delta.Value / previous.Value));
    }
    public static BudgetUsagePeriod BuildPeriod(DateOnly start, DateOnly end, IEnumerable<BudgetUsageFact> facts)
    {
        if (start > end)
            return new BudgetUsagePeriod(start, end, 0, 0, [], [], [], [], null, null, null, "noPairedDays", []);
        var lookup = new Dictionary<DateOnly, BudgetUsageFact>();
        foreach (var fact in facts) lookup.TryAdd(fact.Date, fact);
        var days = new List<BudgetUsageDayRow>();
        var missingCost = new List<string>();
        var missingBudget = new List<string>();
        var zeroBudget = new List<string>();
        var invalid = new List<string>();
        var paired = 0;
        var sumCost = 0m;
        var sumBudget = 0m;
        // The loop stops before adding past end, so it cannot overflow at DateOnly.MaxValue.
        for (var date = start; ; date = date.AddDays(1))
        {
            lookup.TryGetValue(date, out var fact);
            var conflicting = fact is { Conflicting: true };
            var cost = conflicting ? null : fact?.Cost;
            var budget = conflicting ? null : fact?.Budget;
            var state = conflicting ? "invalidInput" : DayState(cost, budget);
            var text = IsoDate(date);
            // A conflicting day has no resolved value; only the invalid list names it.
            if (!conflicting)
            {
                if (cost is null) missingCost.Add(text);
                if (budget is null) missingBudget.Add(text);
                // Zero-budget dates reflect the budget value itself, independent of the state precedence.
                if (budget == 0m) zeroBudget.Add(text);
            }
            if (state == "ratio" && !TryUsageRatio(cost, budget, out _)) state = "invalidInput";
            // Listed only after the final day state is known, so the list and the state can never disagree.
            if (state == "invalidInput") invalid.Add(text);
            // A paired day is a day whose cost and budget are both known and non-negative; a zero budget is paired.
            if (state is "ratio" or "zeroBudget")
            {
                paired++;
                sumCost += cost!.Value;
                sumBudget += budget!.Value;
            }
            days.Add(new BudgetUsageDayRow(date, cost, budget, budget is null ? null : date,
                state == "ratio" ? UsageRatio(cost, budget) : null, state));
            if (date == end) break;
        }
        var state0 = paired == 0 ? "noPairedDays" : sumBudget == 0m ? "zeroBudget" : "ratio";
        var periodUsage = state0 == "ratio" ? UsageRatio(sumCost, sumBudget) : null;
        if (state0 == "ratio" && periodUsage is null) state0 = "invalidInput";
        return new BudgetUsagePeriod(start, end, days.Count, paired, missingCost.ToArray(), missingBudget.ToArray(),
            zeroBudget.ToArray(), invalid.ToArray(), paired == 0 ? null : sumCost, paired == 0 ? null : sumBudget,
            periodUsage, state0, days.ToArray());
    }
    public static object PeriodJson(BudgetUsagePeriod period) => new
    {
        period = new { start = IsoDate(period.Start), end = IsoDate(period.End) },
        expectedDays = period.ExpectedDays,
        pairedDays = period.PairedDays,
        missingCostDates = period.MissingCostDates,
        missingBudgetDates = period.MissingBudgetDates,
        zeroBudgetDates = period.ZeroBudgetDates,
        invalidDates = period.InvalidDates,
        sumCost = Metric(period.SumCost),
        sumBudget = Metric(period.SumBudget),
        usage = new { value = Decimal(period.Usage), state = period.State },
        days = period.Days.Select(day => new
        {
            date = IsoDate(day.Date),
            cost = Metric(day.Cost),
            budget = Metric(day.Budget),
            budgetSourceDate = day.BudgetSourceDate is { } source ? IsoDate(source) : (string?)null,
            usage = new { value = Decimal(day.Usage), state = day.State }
        }).ToArray()
    };

    // ---- Endpoint ----

    private static Dictionary<string, object?> Args(string market, string campaign, DateOnly start, DateOnly end,
        string source = "", string adType = "", bool filterCurrency = false, string? currency = null) => new()
    {
        ["market"] = market, ["campaign"] = campaign, ["start"] = start, ["end"] = end,
        ["source"] = source, ["adtype"] = adType, ["filtercurrency"] = filterCurrency, ["currency"] = currency ?? ""
    };

    private static (string? SourceAccount, string? AdType, string? Currency) RowIdentity(Dictionary<string, object?> row) =>
        (row.S("source_account"), row.S("ad_type"), row.S("currency"));

    private static void AddDuplicateWarnings(List<string> warnings, string label,
        (BudgetUsageFact[] Facts, string[] IdenticalDuplicateDates, string[] ConflictDates) slice)
    {
        if (slice.ConflictDates.Length > 0)
            warnings.Add($"Conflicting published campaign rows exist for {label}(s) {string.Join(", ", slice.ConflictDates)}; those days are reported as invalidInput and no publication order is preferred.");
        if (slice.IdenticalDuplicateDates.Length > 0)
            warnings.Add($"Identical duplicate published campaign rows exist for {label}(s) {string.Join(", ", slice.IdenticalDuplicateDates)}; the repeated values were collapsed and daily budgets were not summed.");
    }

    private static async Task<IResult> BudgetUsage(string marketId, string campaignId, string startDate, string endDate,
        WorkbenchDbContext db, CancellationToken ct, bool comparison = false, string displayCurrency = "original")
    {
        marketId = (marketId ?? "").Trim();
        campaignId = (campaignId ?? "").Trim();
        if (marketId.Length is 0 or > 128 || campaignId.Length is 0 or > 128 || !Currency.Valid(displayCurrency) ||
            !Dates(startDate, endDate, out var start, out var end))
            return Results.BadRequest(new { title = "Invalid budget usage query" });
        var hasPreviousWindow = false;
        var previousStart = default(DateOnly);
        var previousEnd = default(DateOnly);
        if (comparison)
        {
            // A requested comparison needs an aligned previous window; an underflowing window is a request error.
            hasPreviousWindow = TryPreviousPeriod(start, end, out previousStart, out previousEnd);
            if (!hasPreviousWindow)
                return Results.BadRequest(new { title = "The selected date range has no valid previous period" });
        }
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var currentObserved = await Rows(db, IdentitySql, Args(marketId, campaignId, start, end), ct);
        // Without a comparison the previous window is evaluated only when the requested range is empty, as the first
        // bounded fallback source for the identity; there is no unbounded history scan.
        if (!comparison && currentObserved.Count == 0)
            hasPreviousWindow = TryPreviousPeriod(start, end, out previousStart, out previousEnd);
        var previousObserved = currentObserved.Count == 0 && hasPreviousWindow
            ? await Rows(db, IdentitySql, Args(marketId, campaignId, previousStart, previousEnd), ct)
            : [];
        var identity = ResolveIdentity(currentObserved.Select(RowIdentity), previousObserved.Select(RowIdentity));
        if (!identity.Present && identity.UnavailableReason is null)
        {
            // Both windows are empty: the campaign's own facts through the selected end settle the single source
            // identity, so an older last known daily budget is still reported. Two distinct rows stay ambiguous; the
            // first row is never selected and no history payload is read.
            var historyObserved = await Rows(db, HistoryIdentitySql, Args(marketId, campaignId, start, end), ct);
            identity = ResolveIdentity(historyObserved.Select(RowIdentity));
            // No campaign fact exists through the selected end, so the campaign is absent under the detail convention.
            if (!identity.Present && identity.UnavailableReason is null) return Results.NotFound();
        }
        if (identity.UnavailableReason is not null)
            return Results.UnprocessableEntity(new
            {
                title = "Campaign budget usage identity is ambiguous",
                unavailableReason = identity.UnavailableReason
            });
        var warnings = new List<string>();
        if (currentObserved.Count == 0)
            warnings.Add("No published campaign facts exist in the requested date range; every day is reported as missing rather than zero.");
        BudgetUsageFact[] currentFacts = [];
        BudgetUsageFact[] previousFacts = [];
        decimal? lastKnownBudget = null;
        DateOnly? lastKnownDate = null;
        {
            var currentSlice = DayFacts(await Rows(db, FactSql,
                Args(marketId, campaignId, start, end, identity.SourceAccount!, identity.AdType!, true, identity.Currency), ct));
            currentFacts = currentSlice.Facts;
            AddDuplicateWarnings(warnings, "requested day", currentSlice);
            if (comparison)
            {
                var previousSlice = DayFacts(await Rows(db, FactSql,
                    Args(marketId, campaignId, previousStart, previousEnd, identity.SourceAccount!, identity.AdType!, true, identity.Currency), ct));
                previousFacts = previousSlice.Facts;
                AddDuplicateWarnings(warnings, "previous-period day", previousSlice);
            }
            // The resolved identity (also a historically resolved one) still needs its own facts: the bounded latest
            // known budget date query is unchanged and only the identity filter differs.
            var lastKnown = LastKnownBudget(await Rows(db, LastKnownSql,
                Args(marketId, campaignId, start, end, identity.SourceAccount!, identity.AdType!, true, identity.Currency), ct));
            lastKnownBudget = lastKnown.Value;
            lastKnownDate = lastKnown.AsOfDate;
            if (lastKnown.Conflicting)
                warnings.Add("The latest known daily budget date has conflicting published values; lastKnownDailyBudget is reported as missing instead of choosing a publication order.");
        }
        var applied = "original";
        ConversionTracker? tracker = null;
        // The published values stay in the response, so a converted view never hides the source limit/spend.
        BudgetUsageFact[] originalFacts = [];
        decimal? originalLastKnownBudget = null;
        if (displayCurrency != "original")
        {
            var months = currentFacts.Select(fact => fact.Date).Concat(previousFacts.Select(fact => fact.Date))
                .Concat(lastKnownDate is { } known ? new[] { known } : []).Distinct().ToList();
            var book = await Currency.Load(db, [identity.SourceAccount], months, ct);
            if (book.Count > 0)
            {
                tracker = new ConversionTracker();
                applied = displayCurrency;
                decimal? Scale(decimal? value, DateOnly day) => value is null
                    ? null
                    : Currency.Factor(book, identity.SourceAccount, identity.Currency, day, applied, tracker) is { } factor
                        ? value.Value * factor
                        : null;
                originalFacts = currentFacts;
                originalLastKnownBudget = lastKnownBudget;
                currentFacts = currentFacts.Select(fact => fact with { Cost = Scale(fact.Cost, fact.Date), Budget = Scale(fact.Budget, fact.Date) }).ToArray();
                previousFacts = previousFacts.Select(fact => fact with { Cost = Scale(fact.Cost, fact.Date), Budget = Scale(fact.Budget, fact.Date) }).ToArray();
                if (lastKnownDate is { } asOfDate) lastKnownBudget = Scale(lastKnownBudget, asOfDate);
            }
        }
        var current = BuildPeriod(start, end, currentFacts);
        var originalCurrent = applied == "original" ? null : BuildPeriod(start, end, originalFacts);
        var previous = comparison ? BuildPeriod(previousStart, previousEnd, previousFacts) : null;
        var coverageQuery = new AdsQuery
        {
            StartDate = startDate, EndDate = endDate, SiteIds = [marketId], CampaignIds = [campaignId],
            AdType = identity.AdType is "SP" or "SB" or "SD" ? identity.AdType! : "all"
        };
        var cover = await AdvertisingQueries.Coverage(db, coverageQuery, start, end, ct);
        if (cover.State != "complete")
            warnings.Add("Campaign report coverage is not complete for the requested range; missing days stay missing and are not extrapolated.");
        if (comparison)
        {
            var previousCover = await AdvertisingQueries.Coverage(db, coverageQuery, previousStart, previousEnd, ct);
            if (previousCover.State != "complete")
                warnings.Add("Previous-period campaign report coverage is not complete; previous-period values are not extrapolated.");
        }
        var result = Envelope(Array.Empty<object>(), 1, 1, 1,
            new { marketId, campaignId, startDate, endDate, comparison },
            "mart.reporting_ad_daily", "day", cover.AsOf, cover.State, warnings.ToArray());
        result["coverage"] = cover.Coverage;
        result["conversion"] = Currency.Block(displayCurrency, applied, tracker,
            Currency.Unconverted(displayCurrency, tracker, tracker is not null));
        result["item"] = new
        {
            marketId, campaignId, currency = identity.Currency, timezone = "Asia/Shanghai",
            current = PeriodJson(current),
            previous = comparison ? PeriodJson(previous!) : null,
            periodUsageComparison = comparison ? ComparisonValue(current.Usage, previous!.Usage) : null,
            lastKnownDailyBudget = new
            {
                value = Decimal(lastKnownBudget), state = MetricState(lastKnownBudget),
                asOfDate = lastKnownDate is { } asOf ? IsoDate(asOf) : (string?)null,
                original = new { value = Decimal(originalLastKnownBudget), state = MetricState(originalLastKnownBudget) }
            },
            // A single day's utilization is a ratio of two amounts of the same day, so converting that day scales both
            // sides and leaves the ratio unchanged. The PERIOD figure is sum(cost)/sum(budget) over paired days: when the
            // range spans months with different rates it is a rate-weighted blend, so it is NOT equal to the
            // source-currency period ratio. The basis is therefore stated and the published figures are returned
            // beside the converted ones, so a converted period ratio is never mistaken for the source one.
            usageBasis = applied == "original" ? "source-currency paired sums" : "converted paired sums (per-month rates)",
            inputCurrency = identity.Currency,
            original = originalCurrent is null ? null : new
            {
                sumCost = Metric(originalCurrent.SumCost),
                sumBudget = Metric(originalCurrent.SumBudget),
                lastKnownDailyBudget = Metric(originalLastKnownBudget),
                usage = new { value = Decimal(originalCurrent.Usage), state = originalCurrent.State }
            }
        };
        await tx.CommitAsync(ct);
        return Results.Ok(result);
    }
}
