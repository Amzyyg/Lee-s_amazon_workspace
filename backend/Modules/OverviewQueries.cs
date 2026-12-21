using System.Data;
using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

namespace Yfn.Workbench.Api.Modules;

// One request for the Overview section: the period scope, the marketplace scope and the requested money currency.
// Every figure is a full-scope aggregate of that scope; there is no paging, sorting or client-side summation.
public sealed class OverviewQuery
{
    public string Preset { get; set; } = "custom";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public bool IncludeToday { get; set; }
    public string DisplayCurrency { get; set; } = "CNY";
    // Marketplace ids (`market_id`, the ids GET /api/sales/options publishes as `sites`). The advertising query the
    // Overview reuses accepts at most 100 ids, so this request accepts the same limit for the same filter.
    public string[] SiteIds { get; set; } = [];
}

// The Overview reads only published mart data: the 072 ASIN sales facts for the period figures, and the two current
// inventory snapshots as separate stock positions. Advertising is not read here; the section reuses the existing
// advertising overview endpoint (docs/OVERVIEW_CONTRACT.md section 9).
public static class OverviewQueries
{
    private const string SalesSource = "salesAnalysis";
    private const string SalesSourceId = "072";
    private const string SalesDimension = "asin";
    private const string SalesView = "mart.reporting_sales_daily";
    private const string CoverageSource = "072/salesAnalysis/asin";
    private const string FbaView = "mart.fba_inventory_current";
    private const string FbaPublications = "mart.fba_publications";
    private const string DomesticView = "mart.domestic_inventory_current";
    private const string DomesticPublications = "mart.domestic_inventory_publications";
    private const string InventoryDataset = "api_107";
    private const int MaxSiteIds = 100;
    private const int MaxIdLength = 128;
    private const int MaxPresetLength = 64;
    private const string StockScopeReason = "noPeriodOrMarketplaceMapping";
    // The source separates category members with a comma or a full-width comma; both are separators.
    private const string CategorySeparators = "[,\uFF0C]";
    private const string CoverageGapWarning =
        "Some dates or marketplaces in the range have no published sales coverage. They are shown as gaps, not as zero.";
    private const string CoverageWithoutMarketsWarning =
        "The published sales coverage carries no marketplace id for this source, so the marketplace completeness of the " +
        "requested scope cannot be verified. The period is reported as partial.";

    // Facts read for the Overview. Every sum goes through KnownSum, so a group with any missing value stays unknown
    // instead of turning a hole into a zero.
    private static readonly string[] FactFields = ["units", "orders", "sales", "actual_sales", "net_profit"];
    private static readonly string[] TotalsMetricKeys = ["units", "sales", "actualSales", "netProfit", "netMargin", "orders"];

    // One metric per published balance field. Balances are never composed, and domestic is never mixed with FBA.
    private static readonly (string Key, string Column)[] FbaBalances =
    [
        ("available", "available"), ("inbound", "inbound"), ("reserved", "reserved"),
        ("fcTransfer", "fc_transfer"), ("erpAwaitingOut", "erp_awaiting_out"),
        ("erpAwaitingShipment", "erp_awaiting_shipment"), ("onHand", "on_hand"), ("unsellable", "unsellable"),
        ("erpInboundShipped", "erp_inbound_shipped"), ("erpInboundReceiving", "erp_inbound_receiving"),
        ("fcProcessing", "fc_processing"), ("customerOrders", "customer_orders"),
        ("goodAvailable", "good_available"),
    ];

    private static readonly (string Key, string Column)[] DomesticBalances =
    [
        ("availableQuantity", "available_quantity"), ("inventoryQuantity", "inventory_quantity"),
        ("reservedQuantity", "reserved_quantity"), ("reservedFCTransfer", "reserved_fc_transfer"),
        ("erpInboundWorking", "erp_inbound_working"), ("erpInboundWaitShipped", "erp_inbound_wait_shipped"),
        ("inboundQuantity", "inbound_quantity"), ("defectiveQuantity", "defective_quantity"),
        ("poQuantity", "po_quantity"), ("plQuantity", "pl_quantity"), ("purchaseQuantity", "purchase_quantity"),
    ];

    public static void MapOverviewQueries(this WebApplication app) => app.MapPost("/api/overview/query", Query);

    private static string Sums() => string.Join(", ", FactFields.Select(KnownSum));

    // The facts of the requested scope: one row per business date, marketplace and ASIN/SKU family of the published
    // 072 source. `source_key`/`dimension` pin the source, so the two sales sources can never be mixed here.
    private const string ScopedFacts =
        "SELECT f.source_account, f.market_id, f.business_date, f.currency, f.category,\n" +
        "       f.units, f.orders, f.sales, f.actual_sales, f.net_profit\n" +
        "FROM mart.reporting_sales_daily f\n" +
        "WHERE f.source_key=@source AND f.dimension=@dimension\n" +
        "  AND f.business_date BETWEEN @start AND @end\n" +
        "  AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))";

    // The four part tags of the single aggregate result set (see FactsAggregateSql).
    private const string TotalsPart = "totals";
    private const string TrendPart = "trend";
    private const string CategoriesPart = "categories";
    private const string MarketplacesPart = "marketplaces";

    // ONE statement reads the scoped facts once and returns the four parts the response is built from: monthly totals,
    // the daily trend, the category contribution and the marketplace contribution. The scoped CTE is MATERIALIZED
    // because every part references it, so mart.reporting_sales_daily is scanned once for this request instead of once
    // per part, and every part is guaranteed to see the same snapshot of the facts. Each part keeps the exact grouping
    // and per-field KnownSum gate it had as a separate query: a missing value keeps ONLY that sum unknown, and the
    // business month stays its own grouping key so a monthly rate is applied before any cross-month merge.
    //
    // Category membership is still decided per fact row: repeated identical members collapse, one member is a real
    // category, zero members is unclassified and more than one is ambiguous. The lateral aggregate returns exactly one
    // row per fact, so a row is never split across two buckets and the buckets add back to the period total exactly.
    public static string FactsAggregateSql() => $"""
        WITH facts AS MATERIALIZED (
        {ScopedFacts}
        ),
        totals AS (
            SELECT source_account, currency, (date_trunc('month', business_date))::date AS rate_month,
                   count(*) AS fact_rows, {Sums()}
            FROM facts
            GROUP BY source_account, currency, (date_trunc('month', business_date))::date
        ),
        trend AS (
            SELECT business_date, (date_trunc('month', business_date))::date AS rate_month,
                   source_account, currency, count(*) AS fact_rows, {Sums()}
            FROM facts
            GROUP BY business_date, (date_trunc('month', business_date))::date, source_account, currency
        ),
        categorized AS (
            SELECT f.source_account, f.currency, f.business_date,
                   f.units, f.orders, f.sales, f.actual_sales, f.net_profit,
                   CASE WHEN c.members = 0 THEN 'unclassified'
                        WHEN c.members = 1 THEN 'category'
                        ELSE 'ambiguous' END AS bucket_kind,
                   CASE WHEN c.members = 1 THEN c.member
                        WHEN c.members = 0 THEN 'unclassified'
                        ELSE 'ambiguous' END AS bucket_key
            FROM facts f
            CROSS JOIN LATERAL (
                SELECT count(DISTINCT btrim(m)) AS members, min(btrim(m)) AS member
                FROM regexp_split_to_table(coalesce(f.category, ''), '{CategorySeparators}') m
                WHERE btrim(m) <> ''
            ) c
        ),
        categories AS (
            SELECT bucket_kind, bucket_key, source_account, currency,
                   (date_trunc('month', business_date))::date AS rate_month, count(*) AS fact_rows, {Sums()}
            FROM categorized
            GROUP BY bucket_kind, bucket_key, source_account, currency, (date_trunc('month', business_date))::date
        ),
        marketplaces AS (
            SELECT market_id, source_account, currency, (date_trunc('month', business_date))::date AS rate_month,
                   count(*) AS fact_rows, {Sums()}
            FROM facts
            GROUP BY market_id, source_account, currency, (date_trunc('month', business_date))::date
        )
        SELECT '{TotalsPart}' AS part, source_account, currency, rate_month, NULL::date AS business_date,
               NULL::text AS market_id, NULL::text AS bucket_kind, NULL::text AS bucket_key,
               fact_rows, units, orders, sales, actual_sales, net_profit
        FROM totals
        UNION ALL
        SELECT '{TrendPart}', source_account, currency, rate_month, business_date, NULL::text, NULL::text, NULL::text,
               fact_rows, units, orders, sales, actual_sales, net_profit
        FROM trend
        UNION ALL
        SELECT '{CategoriesPart}', source_account, currency, rate_month, NULL::date, NULL::text, bucket_kind, bucket_key,
               fact_rows, units, orders, sales, actual_sales, net_profit
        FROM categories
        UNION ALL
        SELECT '{MarketplacesPart}', source_account, currency, rate_month, NULL::date, market_id, NULL::text,
               NULL::text, fact_rows, units, orders, sales, actual_sales, net_profit
        FROM marketplaces
        ORDER BY part, source_account, currency, rate_month, business_date NULLS LAST, market_id NULLS LAST,
                 bucket_kind NULLS LAST, bucket_key NULLS LAST
        """;

    // The one aggregate result set is split back into the four exact part lists the response is built from, so every
    // downstream field, bucket rule and unknown-value rule stays untouched. An unrecognized tag is a programming error
    // and fails loudly instead of silently dropping published facts.
    public static (List<Dictionary<string, object?>> Totals, List<Dictionary<string, object?>> Trend,
        List<Dictionary<string, object?>> Categories, List<Dictionary<string, object?>> Marketplaces)
        SplitFacts(IEnumerable<Dictionary<string, object?>> rows)
    {
        var totals = new List<Dictionary<string, object?>>();
        var trend = new List<Dictionary<string, object?>>();
        var categories = new List<Dictionary<string, object?>>();
        var marketplaces = new List<Dictionary<string, object?>>();
        foreach (var row in rows)
        {
            switch (row.S("part"))
            {
                case TotalsPart: totals.Add(row); break;
                case TrendPart: trend.Add(row); break;
                case CategoriesPart: categories.Add(row); break;
                case MarketplacesPart: marketplaces.Add(row); break;
                default: throw new InvalidOperationException("Overview fact aggregate part is not recognized.");
            }
        }
        return (totals, trend, categories, marketplaces);
    }

    // Coverage is published per interface, business date and marketplace. A day only counts as covered when every
    // expected marketplace is projected for it; a date with one marketplace projected is a gap, not a complete day.
    private const string CoverageSql = """
        SELECT market_id, business_date, projected_at
        FROM mart.reporting_coverage
        WHERE interface_code=@code AND dimension=@dimension AND business_date BETWEEN @start AND @end
        """;

    // One label per (source account, marketplace): a single row per key, so a label lookup can never multiply a fact
    // row or a bucket.
    private const string ShopLabelsSql = """
        SELECT DISTINCT ON (source_account, market_id) source_account, market_id, market_name, store_name
        FROM mart.shops
        ORDER BY source_account, market_id, market_name NULLS LAST, store_name NULLS LAST
        """;

    // Verified-current reuse (OverviewResultCache): BeginAsync runs the snapshot probe as the FIRST statement of this
    // repeatable-read transaction, so a stored answer is served only for the identical complete snapshot, normalized
    // request and Shanghai business day, after this read transaction commits; otherwise the unchanged pipeline below
    // runs. Errors propagate with no fallback.
    private static async Task<IResult> Query(OverviewQuery q, WorkbenchDbContext db, OverviewResultCache cache,
        HttpContext http, CancellationToken ct)
    {
        Normalize(q);
        var businessDay = BusinessToday();
        if (!Valid(q, businessDay, out var start, out var end))
            return Results.BadRequest(new { title = "Invalid overview query" });

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var key = await cache.BeginAsync(db, http, q, businessDay, ct);
        var cached = key is null ? null : await cache.ReadAsync(key, ct);
        if (cached is not null)
        {
            await tx.CommitAsync(ct);
            http.Response.Headers["X-Yfn-Overview-Cache"] = "hit";
            return Results.Text(cached, SalesSnapshotResultCache.JsonContentType);
        }
        var args = new Dictionary<string, object?>
        {
            ["source"] = SalesSource, ["dimension"] = SalesDimension,
            ["start"] = start, ["end"] = end, ["sites"] = q.SiteIds,
        };
        // One aggregate statement, one scan of the scoped facts, split back into the four parts the response uses.
        var (monthlyTotals, monthlyTrend, monthlyCategories, monthlyMarketplaces) =
            SplitFacts(await Rows(db, FactsAggregateSql(), args, ct));
        var coverageRows = await Rows(db, CoverageSql,
            new Dictionary<string, object?>
            {
                ["code"] = SalesSourceId, ["dimension"] = SalesDimension, ["start"] = start, ["end"] = end,
            }, ct);
        var shopRows = await Rows(db, ShopLabelsSql, null, ct);
        var fba = await Stock(db, FbaView, FbaPublications, FbaBalances, ct);
        var domestic = await Stock(db, DomesticView, DomesticPublications, DomesticBalances, ct);

        // One label per (source account, marketplace): a single row per key, so a label lookup can never multiply a fact
        // row or a bucket. The markets of this map are also the known marketplaces an all-market request expects.
        var shopLabels = new Dictionary<(string? Account, string Market), string>();
        foreach (var row in shopRows)
        {
            if (row.S("market_id") is not { } market) continue;
            var shopKey = (row.S("source_account"), market);
            shopLabels.TryAdd(shopKey, row.S("market_name") ?? row.S("store_name") ?? market);
        }

        // ---- conversion: monthly and per source account, applied before any cross-month aggregation ----
        var applied = q.DisplayCurrency;
        var tracker = new ConversionTracker();
        RateBook? book = null;
        Func<Dictionary<string, object?>, decimal?>? factor = null;
        string? conversionReason = null;
        var accounts = monthlyTotals.Select(r => r.S("source_account"))
            .Where(a => !string.IsNullOrEmpty(a)).Select(a => a!).Distinct(StringComparer.Ordinal).ToArray();
        if (applied is not "original")
        {
            if (accounts.Length == 0)
            {
                // No amount exists in this scope, so nothing was converted and the statement must not claim otherwise.
                applied = "original";
            }
            else
            {
                book = await Currency.Load(db, accounts.Select(account => (string?)account), Currency.Months(start, end), ct);
                if (book.Count == 0)
                {
                    applied = "original";
                    conversionReason = Currency.NoRates;
                }
                else
                {
                    var target = applied;
                    var rates = book;
                    factor = row => Currency.Factor(rates, row.S("source_account"), row.S("currency"),
                        row["rate_month"] is DateOnly month ? month : start, target, tracker);
                }
            }
        }

        // The rate snapshot is read inside the same transaction as the facts, so both come from one read scope.
        await tx.CommitAsync(ct);

        var converted = applied is not "original";

        // The money/metric mapping is pure and public in OverviewSales, so the focused offline check proves the exact
        // sums, the per-field unknown rule and the order in which the monthly conversion is applied.
        Dictionary<string, object> PeriodMetrics(IEnumerable<Dictionary<string, object?>> rows) =>
            OverviewSales.PeriodMetrics(rows, factor);

        Dictionary<string, object> BucketMetrics(IEnumerable<Dictionary<string, object?>> rows) =>
            OverviewSales.BucketMetrics(rows, factor);
        string? LineOf(Dictionary<string, object?> row) => converted ? applied : row.S("currency");

        // ---- coverage: the requested days and the requested marketplaces ----
        var requestedMarkets = q.SiteIds.Distinct(StringComparer.Ordinal).ToArray();
        var publishedMarkets = coverageRows.Select(r => r.S("market_id"))
            .Where(id => !string.IsNullOrEmpty(id)).Select(id => id!).Distinct(StringComparer.Ordinal);
        var factMarkets = monthlyMarketplaces.Select(r => r.S("market_id"))
            .Where(id => !string.IsNullOrEmpty(id)).Select(id => id!).Distinct(StringComparer.Ordinal);
        // An all-market request expects every marketplace the business knows: the markets of the published coverage, the
        // markets of the facts and the markets mart.shops publishes. A market that is absent for the whole range stays in
        // the expected set instead of disappearing from it.
        var knownMarkets = publishedMarkets.Concat(factMarkets)
            .Concat(shopLabels.Keys.Select(key => key.Market)).Distinct(StringComparer.Ordinal).ToArray();
        var expectedMarkets = requestedMarkets.Length > 0 ? requestedMarkets : knownMarkets;
        // Published coverage that carries no marketplace identity cannot prove that the expected marketplaces were
        // projected; such a period is reported as partial, never as complete.
        var marketCoverageUnverified = coverageRows.Count > 0 && coverageRows.All(r => r.S("market_id") is null);

        var days = Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(start.AddDays).ToArray();
        var coveredDays = 0;
        var missingDates = new List<string>();
        foreach (var day in days)
        {
            var rowsOfDay = coverageRows.Where(r => DateOf(r) == day).ToArray();
            // Without marketplace identity a day can only be judged as published or not; the period is then partial by the
            // classification below, so a day is never called complete on an unverified marketplace scope.
            var covered = marketCoverageUnverified || expectedMarkets.Length == 0
                ? rowsOfDay.Any(r => r["projected_at"] is not null)
                : expectedMarkets.All(market => rowsOfDay.Any(r =>
                    string.Equals(r.S("market_id"), market, StringComparison.Ordinal) && r["projected_at"] is not null));
            if (covered) coveredDays++;
            else missingDates.Add(IsoDate(day));
        }

        // The data timestamp describes the scope that was asked for, so it is taken from the coverage rows of the expected
        // marketplaces only.
        var scopedCoverage = expectedMarkets.Length > 0 && !marketCoverageUnverified
            ? coverageRows.Where(r => r.S("market_id") is { } market && expectedMarkets.Contains(market, StringComparer.Ordinal)).ToList()
            : coverageRows;
        var anyProjected = scopedCoverage.Any(r => r["projected_at"] is not null);
        var projectedAt = scopedCoverage.Select(r => r["projected_at"] as DateTime?)
            .Where(value => value is not null).Select(value => value!.Value).DefaultIfEmpty().Max();
        DateTime? asOf = projectedAt == default ? null : projectedAt;
        var expectedDays = days.Length;
        // Absence of any projected coverage in the requested scope is what makes the period unavailable. Days that are not
        // fully covered (one expected marketplace missing, or no marketplace identity to verify) make it partial.
        var completeness = OverviewCoverage.Classify(anyProjected, coveredDays, expectedDays, marketCoverageUnverified);
        // Published facts are never hidden: when facts exist, only a fully covered period is `available`, and every other
        // coverage state keeps the facts visible as `partial`.
        var factRows = monthlyTotals.Sum(r => Convert.ToInt64(r["fact_rows"], CultureInfo.InvariantCulture));
        var salesState = OverviewCoverage.SalesState(completeness, factRows);

        // ---- sales: full-scope totals and the daily development of the same filtered facts ----
        var lineKeys = monthlyTotals.Select(LineOf).Distinct()
            .OrderBy(key => key is null ? 0 : 1).ThenBy(key => key, StringComparer.Ordinal).ToArray();

        var totalsLines = lineKeys.Select(line => new
        {
            currency = line,
            metrics = PeriodMetrics(monthlyTotals.Where(r => string.Equals(LineOf(r), line, StringComparison.Ordinal))),
        }).ToArray();

        var dayGroups = monthlyTrend
            .GroupBy(r => (Line: LineOf(r), Day: DateOf(r)))
            .ToDictionary(group => group.Key, group => group.AsEnumerable());
        var trendLines = lineKeys.Select(line => new
        {
            currency = line,
            // Every date of the range is a point. A date without published facts keeps all metrics missing, so the chart
            // shows a gap instead of a fabricated zero.
            points = days.Select(day => new
            {
                date = IsoDate(day),
                metrics = dayGroups.TryGetValue((line, day), out var rowsOfDay) && rowsOfDay.Any()
                    ? PeriodMetrics(rowsOfDay)
                    : Missing(TotalsMetricKeys),
            }).ToArray(),
        }).ToArray();

        // ---- category contribution: (kind, key) is the bucket identity ----
        var categoryGroups = monthlyCategories
            .GroupBy(r => (Line: LineOf(r), Kind: r.S("bucket_kind") ?? "unclassified",
                Key: r.S("bucket_key") ?? "unclassified"))
            .ToArray();
        var categoryLines = lineKeys.Select(line => new
        {
            currency = line,
            buckets = categoryGroups
                .Where(group => string.Equals(group.Key.Line, line, StringComparison.Ordinal))
                .Select(group => new
                {
                    key = group.Key.Key,
                    kind = group.Key.Kind,
                    label = group.Key.Kind == "category" ? group.Key.Key : (string?)null,
                    factRows = group.Sum(r => Convert.ToInt64(r["fact_rows"], CultureInfo.InvariantCulture)),
                    metrics = BucketMetrics(group.AsEnumerable()),
                })
                .OrderBy(bucket => KindRank(bucket.kind)).ThenBy(bucket => bucket.key, StringComparer.Ordinal)
                .ToArray(),
            totals = new
            {
                metrics = PeriodMetrics(monthlyTotals.Where(r =>
                    string.Equals(LineOf(r), line, StringComparison.Ordinal))),
            },
        }).ToArray();

        // ---- marketplace contribution: market_id, or an explicit unknown bucket ----
        var marketGroups = monthlyMarketplaces
            .GroupBy(r => (Line: LineOf(r), Kind: r.S("market_id") is null ? "unknown" : "market",
                Key: r.S("market_id") ?? "unknown"))
            .ToArray();
        var marketplaceLines = lineKeys.Select(line => new
        {
            currency = line,
            buckets = marketGroups
                .Where(group => string.Equals(group.Key.Line, line, StringComparison.Ordinal))
                .Select(group => new
                {
                    key = group.Key.Key,
                    kind = group.Key.Kind,
                    label = group.Key.Kind == "unknown" ? null : MarketLabel(shopLabels, group),
                    factRows = group.Sum(r => Convert.ToInt64(r["fact_rows"], CultureInfo.InvariantCulture)),
                    metrics = BucketMetrics(group.AsEnumerable()),
                })
                .OrderBy(bucket => KindRank(bucket.kind)).ThenBy(bucket => bucket.key, StringComparer.Ordinal)
                .ToArray(),
            totals = new
            {
                metrics = PeriodMetrics(monthlyTotals.Where(r =>
                    string.Equals(LineOf(r), line, StringComparison.Ordinal))),
            },
        }).ToArray();

        var warnings = new List<string>();
        if (missingDates.Count > 0) warnings.Add(CoverageGapWarning);
        if (marketCoverageUnverified) warnings.Add(CoverageWithoutMarketsWarning);
        if (tracker.Missing.Count > 0)
            warnings.Add("Some amounts cannot be converted (missing monthly rate or unconfirmed currency) and are " +
                "treated as unknown: " + string.Join(", ", tracker.Missing));
        if (book is { Conflicts.Count: > 0 })
            warnings.Add("The published rate snapshot has conflicting rates for the same currency and month; that " +
                "month is unknown: " + string.Join(", ", book.Conflicts));

        var echo = new
        {
            preset = q.Preset, startDate = q.StartDate, endDate = q.EndDate, includeToday = q.IncludeToday,
            displayCurrency = q.DisplayCurrency, siteIds = q.SiteIds,
        };
        var response = Envelope(Array.Empty<object>(), 0, 1, 1, echo, "overview", "period", Iso(asOf),
            completeness, warnings.ToArray());
        response["coverage"] = new
        {
            expected = new { start = IsoDate(start), end = IsoDate(end) },
            coveredDays,
            expectedDays,
            missingDates = missingDates.ToArray(),
            sources = new[]
            {
                new
                {
                    source = CoverageSource, coveredDays, expectedDays, missingDates = missingDates.ToArray(),
                    asOf = Iso(asOf),
                    note = marketCoverageUnverified
                        ? "Coverage rows carry no marketplace identity, so marketplace completeness is unverified."
                        : requestedMarkets.Length > 0
                            ? "Coverage counts a day only when every selected marketplace is projected for it."
                            : "Coverage counts a day only when every known marketplace (coverage, facts and mart.shops) is projected for it.",
                },
            },
        };
        response["conversion"] = Currency.Block(q.DisplayCurrency, applied, converted ? tracker : null,
            Currency.Unconverted(q.DisplayCurrency, converted ? tracker : null, converted, conversionReason));
        response["item"] = new
        {
            sales = new
            {
                source = SalesSource, sourceId = SalesSourceId, dimension = SalesDimension, view = SalesView,
                state = salesState, asOf = Iso(asOf), totals = totalsLines, trend = trendLines,
            },
            categories = new
            {
                basis = "factRowCategory", state = salesState,
                unclassifiedReasonCode = "missingRowCategory", ambiguousReasonCode = "multipleRowCategories",
                lines = categoryLines,
            },
            marketplaces = new
            {
                basis = "factMarketId", state = salesState, unknownReasonCode = "missingMarketId",
                lines = marketplaceLines,
            },
            inventory = new
            {
                dateScopeApplied = false, marketplaceScopeApplied = false, scopeReasonCode = StockScopeReason,
                fba, domestic,
            },
        };
        if (completeness == OverviewCoverage.Unavailable)
            response["unavailableReason"] = "No published sales coverage for the requested dates and marketplaces.";
        var diagnostic = "bypass";
        if (key is not null && factRows > 0 && completeness != OverviewCoverage.Unavailable)
        {
            var stored = await cache.WriteAsync(key, SalesSnapshotResultCache.Serialize(response), ct);
            diagnostic = stored ? "stored" : "bypass";
        }
        http.Response.Headers["X-Yfn-Overview-Cache"] = diagnostic;
        return Results.Ok(response);
    }

    // ---- inventory: two independent current snapshots ----
    // Each position sums one published balance field over the one current snapshot. Balances are never added to each
    // other, no snapshot or day is added to another, and a balance is unknown when any row in scope has no value. A
    // quantity aggregate whose rows do not provably share a single unit is unknown as well: units are never converted
    // into each other and a mixed figure is never labelled with one unit.
    private static async Task<Dictionary<string, object?>> Stock(WorkbenchDbContext db, string view,
        string publications, IReadOnlyList<(string Key, string Column)> balances, CancellationToken ct)
    {
        var isFba = string.Equals(publications, FbaPublications, StringComparison.Ordinal);
        var publicationRows = await Rows(db,
            "SELECT max(published_at) AS published_at FROM " + publications + (isFba ? " WHERE dataset=@dataset" : ""),
            isFba ? new Dictionary<string, object?> { ["dataset"] = InventoryDataset } : null, ct);
        DateTime? publishedAt = publicationRows.Count == 0 ? null : publicationRows[0]["published_at"] as DateTime?;

        // One read of the snapshot: the category statement also carries the grand total (see StockTotalRow).
        var categoryRows = await Rows(db, StockCategorySql(view, balances), null, ct);
        var totals = StockTotalRow(categoryRows);
        var rowCount = Convert.ToInt64(totals["row_count"], CultureInfo.InvariantCulture);
        var block = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["source"] = view, ["dataset"] = InventoryDataset, ["snapshot"] = "current",
        };
        if (rowCount == 0)
        {
            // An empty snapshot is not a quantity of zero, and an unpublished one has no figures at all.
            var published = publishedAt is not null;
            block["state"] = published ? "empty" : "unavailable";
            block["asOf"] = Iso(publishedAt);
            block["rows"] = published ? 0L : null;
            block["unitState"] = null;
            block["unitReasonCode"] = null;
            block["unitVariants"] = published ? 0 : null;
            block["totals"] = null;
            block["byCategory"] = Array.Empty<object>();
            block["byUnit"] = Array.Empty<object>();
            return block;
        }

        var variants = Convert.ToInt64(totals["unit_variants"], CultureInfo.InvariantCulture);
        var withoutUnit = Convert.ToInt64(totals["rows_without_unit"], CultureInfo.InvariantCulture);
        var state = UnitState(variants, withoutUnit);
        block["state"] = "available";
        block["asOf"] = Iso(publishedAt);
        block["rows"] = rowCount;
        block["unitState"] = state;
        block["unitReasonCode"] = UnitReason(state);
        block["unitVariants"] = variants;
        block["totals"] = state == "single" ? Balances(totals, balances) : Missing(balances.Select(b => b.Key));
        block["byCategory"] = StockCategories(categoryRows, balances);
        block["byUnit"] = StockUnits(categoryRows, balances);
        return block;
    }

    private static string StockTotalsSql(string view, IReadOnlyList<(string Key, string Column)> balances) =>
        "SELECT count(*) AS row_count, count(DISTINCT NULLIF(btrim(f.unit), '')) AS unit_variants, " +
        "count(*) FILTER (WHERE btrim(coalesce(f.unit, '')) = '') AS rows_without_unit, " +
        string.Join(", ", balances.Select(b => Gate(b.Column))) + "\nFROM " + view + " f";

    // One unfiltered scan of the current snapshot produces three GROUPING() row types: category buckets, unit
    // buckets (trimmed blank unit becomes NULL, comparison is case exact) and the grand total. Rows without a
    // category stay unclassified; no category label or unit bucket is ever merged into another bucket.
    private static string StockCategorySql(string view, IReadOnlyList<(string Key, string Column)> balances) =>
        "SELECT GROUPING(f.category_code) AS category_grouping, " +
        "GROUPING(NULLIF(btrim(f.unit), '')) AS unit_grouping, f.category_code, " +
        "NULLIF(btrim(f.unit), '') AS unit_key, count(*) AS row_count, " +
        "count(DISTINCT NULLIF(btrim(f.unit), '')) AS unit_variants, " +
        "count(*) FILTER (WHERE btrim(coalesce(f.unit, '')) = '') AS rows_without_unit, " +
        "count(DISTINCT f.category_name) AS label_variants, " +
        "count(*) FILTER (WHERE f.category_name IS NULL) AS rows_without_label, " +
        "min(f.category_name) AS label_name, " +
        string.Join(", ", balances.Select(b => Gate(b.Column))) +
        "\nFROM " + view + " f\nGROUP BY GROUPING SETS ((f.category_code), (NULLIF(btrim(f.unit), '')), ())" +
        "\nORDER BY GROUPING(f.category_code), GROUPING(NULLIF(btrim(f.unit), '')), " +
        "f.category_code NULLS LAST, unit_key NULLS LAST";
    // The grand-total row of the category statement (its empty grouping set). Its row_count, unit_variants,
    // rows_without_unit and gated balance sums are the very expressions the stand-alone totals statement selects, over
    // the same unfiltered snapshot rows, so it IS the totals row; reading it removes one full expansion of the current
    // snapshot view per inventory block. GROUPING SETS with () returns exactly one such row even for an empty snapshot,
    // so a missing or repeated total row is a broken statement contract: it fails the request explicitly and is never
    // replaced by another query.
    public static Dictionary<string, object?> StockTotalRow(IEnumerable<Dictionary<string, object?>> rows)
    {
        var totals = rows.Where(row =>
            row.TryGetValue("category_grouping", out var categoryGrouping) && categoryGrouping is not null &&
            Convert.ToInt32(categoryGrouping, CultureInfo.InvariantCulture) == 1 &&
            row.TryGetValue("unit_grouping", out var unitGrouping) && unitGrouping is not null &&
            Convert.ToInt32(unitGrouping, CultureInfo.InvariantCulture) == 1).ToArray();
        if (totals.Length != 1)
            throw new InvalidOperationException(
                "Overview inventory category statement must return exactly one grand-total row; found " + totals.Length + ".");
        return totals[0];
    }

    // Offline parity seam only: the exact totals and category statements of one inventory block. The stand-alone totals
    // statement is no longer executed by the endpoint; it is kept so the checks (and a read-only parity sample) can
    // compare it with the grand-total row of the category statement.
    public static (string Totals, string Categories) StockSql(bool fba) => fba
        ? (StockTotalsSql(FbaView, FbaBalances), StockCategorySql(FbaView, FbaBalances))
        : (StockTotalsSql(DomesticView, DomesticBalances), StockCategorySql(DomesticView, DomesticBalances));

    private static List<object> StockCategories(List<Dictionary<string, object?>> rows,
        IReadOnlyList<(string Key, string Column)> balances)
    {
        var buckets = new List<object>();
        foreach (var row in rows)
        {
            if (Convert.ToInt32(row["category_grouping"], CultureInfo.InvariantCulture) != 0 ||
                Convert.ToInt32(row["unit_grouping"], CultureInfo.InvariantCulture) != 1) continue;
            var code = row.S("category_code");
            var variants = Convert.ToInt64(row["unit_variants"], CultureInfo.InvariantCulture);
            var withoutUnit = Convert.ToInt64(row["rows_without_unit"], CultureInfo.InvariantCulture);
            var state = UnitState(variants, withoutUnit);
            string? label = null;
            if (code is not null)
            {
                // The published label is used only when every contributing row agrees on it; the code is data, so it is
                // the honest fallback instead of an invented name.
                var agreed = Convert.ToInt32(row["label_variants"], CultureInfo.InvariantCulture) == 1 &&
                    Convert.ToInt64(row["rows_without_label"], CultureInfo.InvariantCulture) == 0;
                label = agreed ? row.S("label_name") ?? code : code;
            }
            buckets.Add(new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["key"] = code ?? "unclassified",
                ["kind"] = code is null ? "unclassified" : "category",
                ["label"] = label,
                ["rows"] = Convert.ToInt64(row["row_count"], CultureInfo.InvariantCulture),
                ["unitState"] = state,
                ["unitReasonCode"] = UnitReason(state),
                ["unitVariants"] = variants,
                ["metrics"] = state == "single" ? Balances(row, balances) : Missing(balances.Select(b => b.Key)),
            });
        }
        return buckets;
    }

    // Unit buckets are the unit grouping set only: one exact trimmed unit per bucket and one NULL bucket for
    // blank or missing units. The NULL bucket reports its count with all metrics missing; units are never merged.
    private static List<object> StockUnits(List<Dictionary<string, object?>> rows,
        IReadOnlyList<(string Key, string Column)> balances)
    {
        var buckets = new List<object>();
        foreach (var row in rows)
        {
            if (Convert.ToInt32(row["category_grouping"], CultureInfo.InvariantCulture) != 1 ||
                Convert.ToInt32(row["unit_grouping"], CultureInfo.InvariantCulture) != 0) continue;
            var unit = row.S("unit_key");
            var variants = Convert.ToInt64(row["unit_variants"], CultureInfo.InvariantCulture);
            var withoutUnit = Convert.ToInt64(row["rows_without_unit"], CultureInfo.InvariantCulture);
            var state = UnitState(variants, withoutUnit);
            buckets.Add(new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["unit"] = unit,
                ["unitState"] = state,
                ["rows"] = Convert.ToInt64(row["row_count"], CultureInfo.InvariantCulture),
                ["totals"] = state == "single" ? Balances(row, balances) : Missing(balances.Select(b => b.Key)),
            });
        }
        return buckets;
    }

    // A balance is summed only when every row of the group carries it; otherwise the figure is unknown.
    private static string Gate(string column) =>
        $"CASE WHEN count(f.{column})=count(*) THEN sum(f.{column}) END AS {column}";

    private static Dictionary<string, object> Balances(Dictionary<string, object?> row,
        IReadOnlyList<(string Key, string Column)> balances) =>
        balances.ToDictionary(balance => balance.Key, balance => Metric(row.N(balance.Column)), StringComparer.Ordinal);

    // `missing` carries no value, so a hole never becomes a zero.
    private static Dictionary<string, object> Missing(IEnumerable<string> keys) =>
        keys.ToDictionary(key => key, _ => Metric(null), StringComparer.Ordinal);

    private static string UnitState(long variants, long rowsWithoutUnit) =>
        variants > 1 ? "mixed" : rowsWithoutUnit > 0 ? "missing" : "single";

    private static string? UnitReason(string state) => state switch
    {
        "mixed" => "differingUnits",
        "missing" => "missingUnitValues",
        _ => null,
    };

    // A marketplace label is only reported when every contributing source account resolves the same one; otherwise the
    // published id is shown.
    private static string? MarketLabel(Dictionary<(string? Account, string Market), string> labels,
        IEnumerable<Dictionary<string, object?>> rows)
    {
        var key = rows.First().S("market_id");
        if (key is null) return null;
        var resolved = rows.Select(r => r.S("source_account")).Distinct(StringComparer.Ordinal)
            .Select(account => labels.TryGetValue((account, key), out var label) ? label : null)
            .ToArray();
        return resolved.Length > 0 && resolved.All(label => label is not null) &&
            resolved.Distinct(StringComparer.Ordinal).Count() == 1
            ? resolved[0]
            : key;
    }

    private static int KindRank(string kind) => kind switch
    {
        "category" or "market" => 0,
        "unclassified" => 1,
        "ambiguous" => 2,
        _ => 3,
    };

    private static DateOnly DateOf(Dictionary<string, object?> row) =>
        row["business_date"] is DateOnly day ? day : default;

    private static void Normalize(OverviewQuery q)
    {
        q.SiteIds ??= [];
        q.Preset ??= "custom";
        q.StartDate ??= "";
        q.EndDate ??= "";
        q.DisplayCurrency ??= "CNY";
    }

    private static bool Valid(OverviewQuery q, DateOnly today, out DateOnly start, out DateOnly end)
    {
        start = default;
        end = default;
        if (!Dates(q.StartDate, q.EndDate, out start, out end)) return false;
        if (end > today || (!q.IncludeToday && end == today)) return false;
        if (q.SiteIds.Length > MaxSiteIds) return false;
        if (q.SiteIds.Any(id => string.IsNullOrEmpty(id) || id.Length > MaxIdLength)) return false;
        if (q.Preset.Length > MaxPresetLength) return false;
        return Currency.Valid(q.DisplayCurrency);
    }

    private static DateOnly BusinessToday() =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "Asia/Shanghai"));

    private static string IsoDate(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string? Iso(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);
}

// Coverage classification of the Overview period block (docs/OVERVIEW_CONTRACT.md section 11). It is pure so the
// classification can be checked offline: `unavailable` means nothing was projected in the requested scope, and
// `complete` means every expected day of every expected marketplace was projected. Published facts are never hidden:
// with facts present any non-complete coverage keeps the block `partial` instead of `unavailable`.
public static class OverviewCoverage
{
    public const string Complete = "complete";
    public const string Partial = "partial";
    public const string Unavailable = "unavailable";

    public static string Classify(bool anyProjectedCoverage, int coveredDays, int expectedDays, bool marketCoverageUnverified)
    {
        if (!anyProjectedCoverage) return Unavailable;
        if (marketCoverageUnverified) return Partial;
        return expectedDays > 0 && coveredDays >= expectedDays ? Complete : Partial;
    }

    public static string SalesState(string completeness, long factRows)
    {
        if (factRows > 0)
            return string.Equals(completeness, Complete, StringComparison.Ordinal) ? "available" : Partial;
        return completeness switch
        {
            Complete => "empty",
            Partial => Partial,
            _ => Unavailable,
        };
    }
}

// Money/metric mapping of the Overview sales parts, unchanged from the endpoint but pure and public so the focused
// offline check can prove the same behaviour with synthetic rows: every metric is summed over the grouped rows, a
// missing value makes ONLY its own metric unknown, the margin is computed once from the aggregate operands, and the
// conversion factor is applied per row (that is, per business month) before any rows are merged.
public static class OverviewSales
{
    // One monetary field of one grouped row, converted when a conversion factor is supplied; a row whose factor is
    // unknown keeps that value unknown instead of adding an unconverted amount.
    public static decimal? Amount(Dictionary<string, object?> row, string field,
        Func<Dictionary<string, object?>, decimal?>? factor)
    {
        var value = row.N(field);
        if (value is null) return null;
        if (factor is null) return value;
        var scale = factor(row);
        return scale is null ? null : value.Value * scale.Value;
    }

    // A sum is known only when every pick is known; one missing value keeps the whole metric unknown, never zero.
    public static decimal? Sum(IEnumerable<Dictionary<string, object?>> rows,
        Func<Dictionary<string, object?>, decimal?> pick)
    {
        decimal? total = 0m;
        foreach (var row in rows)
        {
            var value = pick(row);
            if (value is null) return null;
            total += value;
        }
        return total;
    }

    public static Dictionary<string, object> PeriodMetrics(IEnumerable<Dictionary<string, object?>> rows,
        Func<Dictionary<string, object?>, decimal?>? factor)
    {
        var list = rows as IReadOnlyCollection<Dictionary<string, object?>> ?? rows.ToArray();
        var values = new Dictionary<string, decimal?>(StringComparer.Ordinal)
        {
            ["units"] = Sum(list, r => r.N("units")),
            ["sales"] = Sum(list, r => Amount(r, "sales", factor)),
            ["actualSales"] = Sum(list, r => Amount(r, "actual_sales", factor)),
            ["netProfit"] = Sum(list, r => Amount(r, "net_profit", factor)),
            ["orders"] = Sum(list, r => r.N("orders")),
        };
        // Margin is computed once on the aggregate from the converted operands; it is never averaged over rows.
        values["netMargin"] = Ratio(values["netProfit"], values["sales"]);
        return Metrics(values);
    }

    public static Dictionary<string, object> BucketMetrics(IEnumerable<Dictionary<string, object?>> rows,
        Func<Dictionary<string, object?>, decimal?>? factor)
    {
        var list = rows as IReadOnlyCollection<Dictionary<string, object?>> ?? rows.ToArray();
        var values = new Dictionary<string, decimal?>(StringComparer.Ordinal)
        {
            ["units"] = Sum(list, r => r.N("units")),
            ["sales"] = Sum(list, r => Amount(r, "sales", factor)),
            ["netProfit"] = Sum(list, r => Amount(r, "net_profit", factor)),
        };
        values["netMargin"] = Ratio(values["netProfit"], values["sales"]);
        return Metrics(values);
    }
}
