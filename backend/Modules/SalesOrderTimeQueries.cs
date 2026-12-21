using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Country codes select shops. A cell can further restrict its rows after the shared calendar is resolved.
public sealed class SalesOrderTimeQuery
{
    public string[] CountryCodes { get; set; } = [];
    public bool ExcludePromotions { get; set; }
    public string[]? PromotionIds { get; set; }
    public string Compare { get; set; } = "none";
    public int? Weekday { get; set; }
    public int? Hour { get; set; }
    public string? SiteCode { get; set; }
    public string Target { get; set; } = "all";
    public string? Value { get; set; }
    public string PeriodMode { get; set; } = "week";
    public int? Weeks { get; set; }
    public string? From { get; set; }
    public string? To { get; set; }
}

public static partial class SalesOrderTimeQueries
{
    public static void MapSalesOrderTimeQueries(this WebApplication app)
    {
        app.MapGet("/api/sales/order-time/options", Options);
        app.MapGet("/api/sales/order-time/asins", Asins);
        app.MapPost("/api/sales/order-time/query", Query);
        app.MapPost("/api/sales/order-time/category-counts", CategoryCounts);
        app.MapPost("/api/sales/order-time/cell", Cell);
    }

    private const string Uncategorized = "__uncategorized__";

    // Countries are grouped by the shop's own country_code; a market keeps its own row in mart.shops per batch, so the
    // shop dimension of every statement below is the DISTINCT (source_account, market_id) pair.
    private const string CountriesSql = """
        SELECT country_code AS code, coalesce(nullif(max(country_name), ''), country_code) AS label
        FROM mart.shops
        WHERE country_code IS NOT NULL AND btrim(country_code) <> '' AND nullif(market_id, '') IS NOT NULL
        GROUP BY country_code
        ORDER BY country_code
        """;

    // The permitted shops of one country with every time zone their own order history carries, plus whether that market
    // holds any published order head at all in this snapshot (its whole history, not the requested range). A shop with
    // no head can supply no order, so it stays in counts, options and 072 coverage but is never read as a missing zone.
    private const string PairZonesSql = """
        SELECT s.source_account, s.market_id, s.code, z.time_zone,
               exists (SELECT 1 FROM mart.sale_orders o
                       WHERE o.source_account = s.source_account AND o.market_id = s.market_id) AS has_order_history
        FROM (SELECT DISTINCT source_account, market_id, country_code AS code FROM mart.shops
              WHERE nullif(market_id, '') IS NOT NULL AND country_code = ANY(@countries)) s
        LEFT JOIN (SELECT DISTINCT source_account, market_id, time_zone FROM mart.sale_orders
                   WHERE time_zone IS NOT NULL AND btrim(time_zone) <> '') z
          ON z.source_account = s.source_account AND z.market_id = s.market_id
        ORDER BY 1, 2, 3
        """;

    // Observed order days of the selected country, taken before any order-status or product filter.
    private const string ObservedBoundsSql = """
        SELECT min(o.purchase_day) AS observed_start, max(o.purchase_day) AS observed_end
        FROM mart.sale_orders o
        WHERE o.purchase_day IS NOT NULL
          AND EXISTS (SELECT 1 FROM mart.shops s
              WHERE s.source_account = o.source_account AND s.market_id = o.market_id
                AND s.country_code = ANY(@countries))
        """;

    // The active 087 tree per visible account plus the 072 asin-dimension labels that are not in the active dictionary.
    // A category id is the dictionary's published code-name string; fact-only labels carry their own text as the id.
    private const string CategoryOptionsSql = """
        WITH dictionary AS MATERIALIZED (
            SELECT DISTINCT pc.source_account, pc.category_code, pc.parent_code, pc.state, pc.category_name, pc.category
            FROM mart.product_categories pc
            WHERE EXISTS (SELECT 1 FROM mart.shops s WHERE s.source_account = pc.source_account)
        ), active AS MATERIALIZED (
            SELECT source_account, category_code, parent_code, category_name, category FROM dictionary WHERE state = 'Active'
        )
        SELECT a.category AS id, a.category_name AS label, p.category AS parent_id
        FROM active a
        LEFT JOIN dictionary p ON p.source_account = a.source_account AND p.category_code = a.parent_code
        UNION
        SELECT DISTINCT btrim(member) AS id, btrim(member) AS label, NULL::text AS parent_id
        FROM (SELECT DISTINCT f.category FROM mart.reporting_sales_daily f
              WHERE f.source_key = 'salesAnalysis' AND f.dimension = 'asin' AND f.category IS NOT NULL
                AND EXISTS (SELECT 1 FROM mart.shops s WHERE s.source_account = f.source_account AND s.market_id = f.market_id)) t
        CROSS JOIN LATERAL unnest(string_to_array(replace(t.category, '，', ','), ',')) member
        WHERE nullif(btrim(member), '') IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM active a WHERE a.category = btrim(member))
        ORDER BY 1, 2, 3
        """;

    // One normalized ASIN universe for the fragment search, the exact lookup and the query's known-ASIN test: child
    // ASINs of the published listings and of the historical order lines, of permitted shops only, trimmed and upper.
    private const string AsinUniverse = """
        SELECT DISTINCT upper(btrim(x.asin)) AS asin
        FROM (SELECT l.source_account, l.market_id, l.asin FROM mart.listings l
              UNION ALL
              SELECT i.source_account, i.market_id, i.asin FROM mart.sale_order_items i) x
        WHERE x.asin IS NOT NULL AND btrim(x.asin) <> ''
          AND EXISTS (SELECT 1 FROM mart.shops s WHERE s.source_account = x.source_account AND s.market_id = x.market_id)
        """;

    private const string AsinSearchSql = AsinUniverse + """

          AND upper(btrim(x.asin)) LIKE '%' || @q || '%'
          AND upper(btrim(x.asin)) > @after
        ORDER BY 1
        LIMIT 26
        """;

    private const string AsinExactSql = AsinUniverse + """

          AND upper(btrim(x.asin)) = @q
        ORDER BY 1
        """;

    // A category id is valid when the visible active dictionary or a visible 072 asin-dimension label carries it.
    private const string CategoryKnownSql = """
        SELECT EXISTS (
            SELECT 1 FROM mart.product_categories p
            WHERE p.state = 'Active' AND p.category = @value
              AND EXISTS (SELECT 1 FROM mart.shops s WHERE s.source_account = p.source_account)
            UNION ALL
            SELECT 1 FROM mart.reporting_sales_daily f
            CROSS JOIN LATERAL regexp_split_to_table(f.category, '[，,]') member
            WHERE f.source_key = 'salesAnalysis' AND f.dimension = 'asin'
              AND NULLIF(btrim(member), '') = @value
              AND EXISTS (SELECT 1 FROM mart.shops s WHERE s.source_account = f.source_account AND s.market_id = f.market_id)
        ) AS known
        """;

    // 072 asin-dimension projection days per selected account, market and day: the only independent evidence a category
    // request may quote. A batch that states only an account-wide (null market) scope proves no single market's day, so
    // the statement returns market-level rows only; it says nothing about 020 purchase-day collection either way.
    private const string CategoryCoverageSql = """
        SELECT DISTINCT c.source_account, c.market_id, c.business_date
        FROM mart.reporting_coverage c
        WHERE c.interface_code = '072' AND c.dimension = 'asin'
          AND c.business_date BETWEEN @start AND @end AND c.projected_at IS NOT NULL
          AND c.business_date <> ALL(@excluded)
          AND c.market_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM mart.shops s
              WHERE s.source_account = c.source_account AND s.market_id = c.market_id
                AND s.country_code = ANY(@countries))
        """;

    // Publication freshness of the 020 scopes the selected shops really occur in (scope_key matches header scope_base).
    private const string AsOfSql = """
        SELECT max(p.published_at) AS published_at
        FROM mart.sale_order_publications p
        WHERE p.dataset = 'api_020'
          AND EXISTS (SELECT 1 FROM mart.sale_orders o
              WHERE o.source_account = p.source_account AND o.scope_base = p.scope_key
                AND EXISTS (SELECT 1 FROM mart.shops s
                    WHERE s.source_account = o.source_account AND s.market_id = o.market_id
                      AND s.country_code = ANY(@countries)))
        """;
    // Country list stays selectable whatever country is requested; the bounds below do follow the requested country.
    private static async Task<IResult> Options(string? countryCodes, WorkbenchDbContext db, CancellationToken ct)
    {
        var requested = string.IsNullOrWhiteSpace(countryCodes) ? Array.Empty<string>() : countryCodes.Split(',');
        // One UTC instant bounds the whole request: the same now resolves the locally finished day of every zone below.
        var now = DateTime.UtcNow;
        // One repeatable-read snapshot so the shop, zone, bound and category parts describe one state.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        await db.Database.ExecuteSqlRawAsync("SET LOCAL jit = off", ct);
        var countries = await Rows(db, CountriesSql, null, ct);
        var codes = SelectedCodes(requested, countries);
        if (codes is null) return Results.BadRequest(new { title = "Unknown country code." });
        var args = new Dictionary<string, object?> { ["countries"] = codes };
        var pairZones = await Rows(db, PairZonesSql, args, ct);
        var (timeZones, zoneUnknown) = Zones(pairZones);
        var lastFinished = LastFinishedDay(timeZones, zoneUnknown, now);
        var bounds = (await Rows(db, ObservedBoundsSql, args, ct))[0];
        var categoryRows = await Rows(db, CategoryOptionsSql, null, ct);
        await tx.CommitAsync(ct);

        var categories = new List<CategoryOption>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in categoryRows)
        {
            var id = row.S("id");
            if (id is null || !seen.Add(id)) continue;
            categories.Add(new CategoryOption(id, row.S("label") ?? id, row.S("parent_id")));
        }
        categories.Add(new CategoryOption(Uncategorized, "未分类", null));
        return Results.Ok(new
        {
            countries = countries.Select(r => new { code = r.S("code")!, label = r.S("label")! }).ToArray(),
            categories, promotions = Promotions,
            observedStart = Iso(bounds["observed_start"] as DateOnly?),
            observedEnd = Iso(bounds["observed_end"] as DateOnly?),
            // A calendar bound for month/year choices, never a coverage proof; null when a selected zone is missing.
            lastFinishedDate = Iso(lastFinished),
            // No current view certifies a purchase day, so there is no verified common cutoff (see the query handler).
            verifiedThrough = (string?)null,
            timeZones
        });
    }

    // Fragments and the exact lookup read one normalized universe of all permitted shops, independent of the country,
    // period, category or status the query form currently holds.
    private static async Task<IResult> Asins(string? q, string? mode, string? after, WorkbenchDbContext db, CancellationToken ct)
    {
        if (mode is not ("search" or "exact")) return Results.BadRequest(new { title = "Mode must be search or exact." });
        var text = (q ?? "").Trim().ToUpperInvariant();
        if (text.Length is < 1 or > 10 || !text.All(char.IsAsciiLetterOrDigit))
            return Results.BadRequest(new { title = "Text must be 1-10 alphanumeric characters." });
        if (mode == "exact")
        {
            if (text.Length != 10) return Results.BadRequest(new { title = "Exact mode takes one full 10-character ASIN." });
            var exact = await Rows(db, AsinExactSql, new Dictionary<string, object?> { ["q"] = text }, ct);
            return Results.Ok(new { items = exact.Select(r => r.S("asin")!).ToArray(), nextCursor = (string?)null });
        }
        var rows = await Rows(db, AsinSearchSql,
            new Dictionary<string, object?> { ["q"] = text, ["after"] = (after ?? "").Trim().ToUpperInvariant() }, ct);
        var items = rows.Take(25).Select(r => r.S("asin")!).ToArray();
        return Results.Ok(new { items, nextCursor = rows.Count > 25 ? items[^1] : null });
    }

    private enum Endpoint { Board, CategoryCounts, Cell }

    private static Task<IResult> Query(SalesOrderTimeQuery q, WorkbenchDbContext db, CancellationToken ct) =>
        Run(q, Endpoint.Board, db, ct);
    private static Task<IResult> CategoryCounts(SalesOrderTimeQuery q, WorkbenchDbContext db, CancellationToken ct) =>
        Run(q, Endpoint.CategoryCounts, db, ct);
    private static Task<IResult> Cell(SalesOrderTimeQuery q, WorkbenchDbContext db, CancellationToken ct) =>
        Run(q, Endpoint.Cell, db, ct);

    private static async Task<IResult> Run(SalesOrderTimeQuery q, Endpoint endpoint, WorkbenchDbContext db, CancellationToken ct)
    {
        if (endpoint == Endpoint.Cell && (q.Weekday is not (>= 0 and <= 6) || q.Hour is not (>= 0 and <= 23)))
            return Results.BadRequest(new { title = "Cell requires a weekday (0-6) and hour (0-23)." });
        if (endpoint == Endpoint.Board && q.Compare is not ("none" or "previous" or "lastYear"))
            return Results.BadRequest(new { title = "Unknown comparison mode." });
        if (q.PromotionIds?.Any(id => !Promotions.Any(p => p.Id == id)) == true)
            return Results.BadRequest(new { title = "Unknown promotion id." });
        // One UTC instant bounds the whole request, shared by every zone and by the calendar resolution below.
        var now = DateTime.UtcNow;
        if (q.Target is not ("all" or "asin" or "category")) return Results.BadRequest(new { title = "Unknown target." });
        if (q.PeriodMode is not ("week" or "month" or "year")) return Results.BadRequest(new { title = "Unknown period mode." });
        var from = default(DateOnly);
        var to = default(DateOnly);
        if (q.PeriodMode == "week")
        {
            if (q.Weeks is not (4 or 8 or 12)) return Results.BadRequest(new { title = "Weeks must be 4, 8 or 12." });
        }
        else if (q.PeriodMode == "month")
        {
            if (!MonthStart(q.From, out from) || !MonthStart(q.To, out var lastMonth) || from > lastMonth)
                return Results.BadRequest(new { title = "Month range must be two ordered YYYY-MM values." });
            to = MonthEnd(lastMonth);
        }
        else
        {
            if (!YearStart(q.From, out from) || !YearStart(q.To, out var lastYear) || from > lastYear)
                return Results.BadRequest(new { title = "Year range must be two ordered YYYY values." });
            to = new DateOnly(lastYear.Year, 12, 31);
        }
        string? value = null;
        if (q.Target == "asin")
        {
            value = (q.Value ?? "").Trim().ToUpperInvariant();
            if (value.Length != 10 || !value.All(char.IsAsciiLetterOrDigit))
                return Results.BadRequest(new { title = "ASIN must be ten alphanumeric characters." });
        }
        else if (q.Target == "category")
        {
            value = (q.Value ?? "").Trim();
            if (value.Length is < 1 or > 200) return Results.BadRequest(new { title = "Category id is required." });
        }

        // One repeatable-read snapshot covers the shop dimension, both selector checks, the counts, the category
        // coverage and the publication freshness, so one response never mixes two states of the published layer.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        await db.Database.ExecuteSqlRawAsync("SET LOCAL jit = off", ct);
        var countries = await Rows(db, CountriesSql, null, ct);
        var codes = SelectedCodes(q.CountryCodes, countries);
        if (codes is null) return Results.BadRequest(new { title = "Unknown country code." });
        var site = endpoint == Endpoint.Cell ? q.SiteCode?.Trim().ToUpperInvariant() : null;
        if (site is not null && !codes.Contains(site))
            return Results.BadRequest(new { title = "Cell site must be selected." });
        var args = new Dictionary<string, object?> { ["countries"] = codes };
        var pairZones = await Rows(db, PairZonesSql, args, ct);
        var (timeZones, zoneUnknown) = Zones(pairZones);
        var pairs = Pairs(pairZones);
        if (q.Target == "asin" &&
            (await Rows(db, AsinExactSql, new Dictionary<string, object?> { ["q"] = value! }, ct)).Count == 0)
            return Results.NotFound(new { code = "unknownAsin" });
        if (q.Target == "category" && value != Uncategorized &&
            (await Rows(db, CategoryKnownSql, new Dictionary<string, object?> { ["value"] = value }, ct))[0]["known"] is not true)
            return Results.BadRequest(new { title = "Unknown category id." });

        var excluded = ExclusionDates(q, codes);
        var period = CurrentPeriod(q, from, to, LastFinishedDay(timeZones, zoneUnknown, now), excluded);
        var rowCodes = site is null ? codes : new[] { site };
        if (endpoint == Endpoint.CategoryCounts || q.Target == "category")
            await db.Database.ExecuteSqlRawAsync("SET LOCAL enable_nestloop = off", ct);
        var rows = await PeriodRows(db, endpoint, q, value, codes, period, ct);
        var selected = countries.Where(r => rowCodes.Contains(r.S("code"))).ToArray();
        object result;
        if (endpoint == Endpoint.CategoryCounts)
        {
            result = new { periodStart = period.Start, periodEnd = period.End, items = rows };
        }
        else if (endpoint == Endpoint.Cell)
        {
            result = CellResult(rows, selected);
        }
        else
        {
            var comparison = q.Compare == "none" ? null : ComparisonPeriod(q, period, excluded);
            var prior = comparison is null ? null : await PeriodRows(db, endpoint, q, value, codes, comparison, ct);
            var sites = selected.Select(r =>
            {
                var code = r.S("code")!;
                var current = Distribution(rows.Where(row => row.S("code") == code), period);
                var previous = prior is null ? null : Distribution(prior.Where(row => row.S("code") == code), comparison!);
                return new { code, label = r.S("label"), timeZones = Zones(pairZones.Where(p => p.S("code") == code)).Zones,
                    current = current.Site(), comparison = previous?.Site() };
            }).OrderByDescending(s => s.current.Total.Orders).ThenBy(s => s.code, StringComparer.Ordinal).ToArray();
            var categoryState = q.Target == "category" ? await CategoryState(db, codes, period, pairs, ct) : "notApplicable";
            var asOf = (await Rows(db, AsOfSql, args, ct))[0]["published_at"] as DateTime?;
            result = new { current = Distribution(rows, period), comparison = prior is null ? null : Distribution(prior, comparison!),
                sites, timeZones, asOf = asOf is DateTime moment ? DateTime.SpecifyKind(moment, DateTimeKind.Utc).ToString("O", CultureInfo.InvariantCulture) : null,
                coverage = new { state = "unknown", verifiedThrough = (string?)null, gapDates = Array.Empty<string>(), categoryState } };
        }
        await tx.CommitAsync(ct);
        return Results.Ok(result);
    }

    private sealed record CategoryOption(string Id, string Label, string? ParentId);


    // A shop's usable zones are the validated IANA identifiers its own order history carries. A shop with no order head
    // at all contributes no order to the distribution and therefore neither supplies nor vetoes a calendar; a shop that
    // does have order heads but no usable zone still makes every zone-dependent bound unknown, and no usable zone at all
    // stays unknown as well.
    private static (string[] Zones, bool Unknown) Zones(IEnumerable<Dictionary<string, object?>> rows)
    {
        var zones = new SortedSet<string>(StringComparer.Ordinal);
        var unknown = false;
        foreach (var pair in rows.GroupBy(r => (r.S("source_account"), r.S("market_id"))))
        {
            var usable = pair.Select(r => r.S("time_zone")?.Trim())
                .Where(zone => zone is not null && TimeZoneInfo.TryFindSystemTimeZoneById(zone, out _)).ToArray();
            if (usable.Length == 0 && pair.Any(r => r["has_order_history"] is true)) unknown = true;
            foreach (var zone in usable) zones.Add(zone!);
        }
        return (zones.ToArray(), unknown || zones.Count == 0);
    }

    // The selected shop dimension: one entry per permitted account and market, never a client-supplied list.
    private static (string Account, string Market)[] Pairs(IEnumerable<Dictionary<string, object?>> rows) =>
        rows.Select(r => (r.S("source_account")!, r.S("market_id")!)).Distinct().ToArray();

    // The earliest locally finished day (yesterday) across the resolved shop zones at one UTC instant. A market without a
    // usable zone leaves it null, so a calendar bound is never invented, and it stays a bound, never a coverage proof.
    private static DateOnly? LastFinishedDay(IReadOnlyList<string> zones, bool zoneUnknown, DateTime now)
    {
        if (zoneUnknown || zones.Count == 0) return null;
        var earliest = DateOnly.MaxValue;
        foreach (var zone in zones)
        {
            var finished = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(now, TimeZoneInfo.FindSystemTimeZoneById(zone))).AddDays(-1);
            if (finished < earliest) earliest = finished;
        }
        return earliest;
    }


    private static string? Iso(DateOnly? day) => day?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);


    private static bool MonthStart(string? text, out DateOnly first)
    {
        first = default;
        if (text is null || text.Length != 7 || text[4] != '-') return false;
        if (!Digits(text, 0, 4, out var year) || !Digits(text, 5, 2, out var month)) return false;
        if (year is < 1 or > 9999 || month is < 1 or > 12) return false;
        first = new DateOnly(year, month, 1);
        return true;
    }

    private static bool YearStart(string? text, out DateOnly first)
    {
        first = default;
        if (text is null || text.Length != 4) return false;
        if (!Digits(text, 0, 4, out var year) || year is < 1 or > 9999) return false;
        first = new DateOnly(year, 1, 1);
        return true;
    }

    // Only ASCII digits are a date here: int.TryParse would also accept a sign or surrounding whitespace.
    private static bool Digits(string text, int start, int length, out int value)
    {
        value = 0;
        for (var index = start; index < start + length; index++)
        {
            if (text[index] is < '0' or > '9') return false;
            value = value * 10 + (text[index] - '0');
        }
        return true;
    }

    // Calendar-safe month end: AddMonths(1) overflows on 9999-12.
    private static DateOnly MonthEnd(DateOnly first) => new(first.Year, first.Month, DateTime.DaysInMonth(first.Year, first.Month));

    // Coverage is complete only when every selected account/market carries a projected 072 asin-dimension day for every
    // calendar day of the range. Partial evidence stays partial, an unproven scope or grain stays unknown.
    private static async Task<string> CategoryState(WorkbenchDbContext db, string[] codes, Period period,
        (string Account, string Market)[] pairs, CancellationToken ct)
    {
        if (pairs.Length == 0 || period.CalendarDays == 0) return "unknown";
        var evidenced = await Rows(db, CategoryCoverageSql, PeriodArgs(codes, period), ct);
        if (evidenced.Count == 0) return "unknown";
        return evidenced.Count == (long)pairs.Length * period.CalendarDays ? "complete" : "partial";
    }

    private static string[]? SelectedCodes(string[]? requested, List<Dictionary<string, object?>> countries)
    {
        if (requested is null) return null;
        var known = countries.Select(r => r.S("code")!).ToArray();
        if (requested.Length == 0) return known;
        var codes = requested.Select(c => c?.Trim().ToUpperInvariant() ?? "").Distinct().ToArray();
        return codes.All(known.Contains) ? codes : null;
    }
}
