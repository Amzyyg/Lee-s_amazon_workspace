using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// ---- read-layer evidence, exposed as small records so the focused checks exercise the real aggregation helpers ----

// One published 072 ASIN partial of one source account, marketplace, ASIN, business day and source currency. Money is
// converted per partial (same account, same month) before aggregation; units/clicks/orders are not money and are never
// affected by a missing or conflicting exchange rate.
public sealed record AnomalySalesPartial(string SourceAccount, string MarketId, string Asin, DateOnly Date, string? Currency,
    decimal? Units, decimal? Sales, decimal? NetProfit, decimal? Impressions, decimal? Clicks, decimal? AdOrders, decimal? AdSpend);

// A coverage publication that really projected ZERO rows for this exact source account, interface, marketplace and
// business day. Only such an exact empty scope proves that an absent ASIN/campaign row is a real zero: a row of another
// ASIN, another account, another interface, another marketplace, another day or a non-empty publication proves nothing.
public sealed record AnomalyEmptyScope(string SourceAccount, string InterfaceCode, string MarketId, DateOnly Date);

// One published 072 asin coverage row of one source account and business day, paired with the UNFILTERED number of
// published mart sales rows of the same batch, account and day. Completeness is a property of the source report scope,
// not of a listing cohort: a complete all-market publication may legitimately contain no row for a listed marketplace.
public sealed record AnomalySalesPublication(string SourceAccount, DateOnly Date, string? MarketId, string? Dimension,
    string? ScopeKey, decimal? BatchId, decimal? RowCount, decimal? ProjectedRows, bool Projected, decimal? ActualRows,
    IReadOnlyList<string> Warnings);

// The source-scope gate for regional ASIN demand. It is deliberately independent of the request ASIN filter and of the
// listing cohort: only a single exact current all-market 072/asin publication of one account/day whose projected count
// matches the real unfiltered mart row count authorizes aggregating that day's actual rows. Anything else keeps the
// conservative per-market missing behavior below.
public static class AnomalySalesPublicationGate
{
    private const string AsinDimension = "asin";
    private const string AsinRequest = "{\"groupByType\":\"asin\",\"showCurrencyType\":\"YUAN\"}";

    // The grounded parity proof permits exactly these projection warnings. ROWS_OUTSIDE_SELECTED_MARKETS_SKIPPED drops
    // rows of shops outside the selected markets only and UNKNOWN_CURRENCY affects money labels only. Any other warning
    // means the publication is not known to be complete and must not promote aggregation.
    private static readonly HashSet<string> PermittedWarnings = new(StringComparer.Ordinal)
    {
        "ROWS_OUTSIDE_SELECTED_MARKETS_SKIPPED", "UNKNOWN_CURRENCY"
    };

    // The one canonical all-market request variant: no market/ASIN filter and no other restrictive key.
    public static string ScopeKey(DateOnly date) => $"{date:yyyy-MM-dd}:{AsinRequest}";

    public static bool IsComplete(AnomalySalesPublication publication)
    {
        if (publication.MarketId is not null) return false;
        if (!string.Equals(publication.Dimension, AsinDimension, StringComparison.Ordinal)) return false;
        if (!string.Equals(publication.ScopeKey, ScopeKey(publication.Date), StringComparison.Ordinal)) return false;
        if (!publication.Projected) return false;
        if (publication.BatchId is not { } batch || batch < 0) return false;
        if (publication.RowCount is not { } raw || raw < 0) return false;
        if (publication.ProjectedRows is not { } projected || projected < 0) return false;
        if (publication.ActualRows is not { } actual || actual < 0) return false;
        if (raw < projected) return false;
        if (actual != projected) return false;
        return publication.Warnings.All(warning => PermittedWarnings.Contains(warning));
    }

    // One exact scope per account/day: multiple rows (even identical) or any invalid row fail that day. The gate never
    // receives the request ASIN filter, so filtering cannot change which days are complete.
    public static IReadOnlySet<(string Account, DateOnly Date)> VerifiedDays(IEnumerable<AnomalySalesPublication> publications,
        DateOnly start, DateOnly end)
    {
        var verified = new HashSet<(string Account, DateOnly Date)>();
        foreach (var group in publications.Where(row => row.Date >= start && row.Date <= end)
                     .GroupBy(row => (row.SourceAccount, row.Date)))
        {
            var rows = group.ToArray();
            if (rows.Length == 1 && IsComplete(rows[0])) verified.Add(group.Key);
        }
        return verified;
    }
}

// One listing row used as same-account label evidence. The label is scoped to the region its own marketplace resolves
// to, so a listing of another region never supplies the title/image of this region's row.
public sealed record AnomalyListingRow(string SourceAccount, string MarketId, string Asin, string? Title, string? ImageUrl);

// GET /api/overview/anomalies: a standalone, read-only anomaly report over the published mart only. Every window ends on
// Asia/Shanghai yesterday, no client date is accepted, and the old Overview query is not touched or reused.
//
// The reads are deliberately small and bounded: the 14-day required window (d14, which contains d7 and the preceding
// seven days) for the 072 per-ASIN sales facts and ad facts, the current stock snapshot, the current shops mapping, the
// current listings evidence and the published coverage rows of those days. Nothing outside that window is read, and a
// failed or cancelled read never becomes an empty success.
public static class OverviewAnomalyQueries
{
    private const string SalesSource = "salesAnalysis";
    private const string SalesDimension = "asin";
    private const string SalesInterface = "072";
    private const string StockDataset = "api_107";
    private static readonly string[] AdInterfaces = ["040", "035", "038"];

    // Marketplace -> current FBA region through the exact same-account warehouse association of the shop row. One
    // warehouse can serve several marketplaces (including a non-EU country attached to an EU warehouse), so the region is
    // taken from the source warehouse association and never guessed from a country list. The display labels are read from
    // the same exact source account + marketplace row of mart.shops; a missing pair stays null instead of borrowing a
    // label from another account or from a display-name join.
    private const string ShopsSql = """
        SELECT s.source_account, s.market_id,
               CASE WHEN count(DISTINCT f.region)=1 THEN min(f.region) END AS region,
               count(DISTINCT f.region) AS region_count,
               l.store_name, l.market_name, l.country_code, l.country_name
        FROM mart.shops s
        LEFT JOIN (
            SELECT DISTINCT source_account, warehouse_id, upper(btrim(region)) AS region
            FROM mart.fba_inventory_current
            WHERE warehouse_id IS NOT NULL AND region IS NOT NULL AND btrim(region) <> ''
        ) f ON f.source_account = s.source_account AND f.warehouse_id = s.warehouse_id
        LEFT JOIN (
            SELECT DISTINCT ON (source_account, market_id)
                   source_account, market_id, store_name, market_name, country_code, country_name
            FROM mart.shops
            ORDER BY source_account, market_id, published_at DESC NULLS LAST, row_no DESC
        ) l ON l.source_account = s.source_account AND l.market_id = s.market_id
        GROUP BY s.source_account, s.market_id, l.store_name, l.market_name, l.country_code, l.country_name
        """;

    // Current FBA stock rows with the exact source location, aggregated once per ASIN identity afterwards. No shop join
    // is involved here, so a warehouse referenced by several marketplaces cannot multiply its inventory.
    private const string StockSql = """
        SELECT f.batch_id, f.page_no, f.ordinal, f.source_account, upper(btrim(f.region)) AS region,
               upper(btrim(f.asin)) AS asin, f.available, f.product_name, f.image_url, f.published_at
        FROM mart.fba_inventory_current f
        WHERE f.asin IS NOT NULL AND btrim(f.asin) <> ''
          AND f.region IS NOT NULL AND btrim(f.region) <> ''
        """;

    private const string StockAsOfSql = """
        SELECT max(f.published_at) AS stock_as_of
        FROM mart.fba_publications f
        WHERE f.dataset = @dataset
        """;

    // Only the 072 ASIN sales-analysis grain, grouped by source currency so mixed currencies are never summed before
    // conversion. The known-sum CASE keeps any missing value of a currency partial unknown instead of turning the hole
    // into a zero, and ad spend is read as an absolute amount like the existing sales report convention.
    private const string SalesSql = """
        SELECT f.source_account, f.market_id, upper(btrim(f.asin)) AS asin, f.business_date, f.currency,
               count(*) AS fact_rows,
               CASE WHEN count(f.units)=count(*) THEN sum(f.units) END AS units,
               CASE WHEN count(f.sales)=count(*) THEN sum(f.sales) END AS sales,
               CASE WHEN count(f.net_profit)=count(*) THEN sum(f.net_profit) END AS net_profit,
               CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
               CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
               CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
               CASE WHEN count(f.ad_spend)=count(*) THEN sum(abs(f.ad_spend)) END AS ad_spend
        FROM mart.reporting_sales_daily f
        WHERE f.source_key=@source AND f.dimension=@dimension
          AND f.business_date BETWEEN @start AND @end
          AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
          AND (@asin='' OR strpos(upper(btrim(f.asin)), @asin) > 0)
        GROUP BY f.source_account, f.market_id, upper(btrim(f.asin)), f.business_date, f.currency
        """;

    // Published coverage of the sales interface. Only a marketplace/day whose 072 asin projection really produced zero
    // rows is an empty scope that may prove a real zero; a coverage row without a marketplace id verifies no marketplace
    // at all and is only reported as unverified marketplace coverage.
    private const string SalesCoverageSql = """
        SELECT f.source_account, f.market_id, f.business_date,
               CASE WHEN f.market_id IS NULL THEN 'unverified'
                    WHEN f.dimension=@dimension AND coalesce(f.projected_rows,1)=0 AND coalesce(f.row_count,0)=0 THEN 'empty'
                    ELSE 'published' END AS scope_state
        FROM mart.reporting_coverage f
        WHERE f.interface_code=@code AND f.business_date BETWEEN @start AND @end
          AND f.projected_at IS NOT NULL
          AND (f.dimension IS NULL OR f.dimension='' OR f.dimension=@dimension)
        """;

    // The source-scope gate of regional ASIN demand. This query never receives @asin: completeness of a source report is
    // independent of the request filter. `actual_rows` is the real published mart row count of the same current batch,
    // account and day of the same asin dimension, so stale, unprojected or count-inconsistent publications cannot pass.
    private const string SalesPublicationSql = """
        SELECT c.source_account, c.business_date, c.market_id, c.dimension, c.scope_key, c.batch_id,
               c.row_count, c.projected_rows, c.projected_at IS NOT NULL AS projected, c.warnings,
               coalesce(a.actual_rows,0) AS actual_rows
        FROM mart.reporting_coverage c
        LEFT JOIN (
            SELECT f.source_account, f.batch_id, f.business_date, count(*) AS actual_rows
            FROM mart.reporting_sales_daily f
            WHERE f.source_key=@source AND f.dimension=@dimension
              AND f.business_date BETWEEN @start AND @end
            GROUP BY f.source_account, f.batch_id, f.business_date
        ) a ON a.source_account=c.source_account AND a.batch_id=c.batch_id AND a.business_date=c.business_date
        WHERE c.interface_code=@code AND c.dimension=@dimension
          AND c.business_date BETWEEN @start AND @end
        """;

    // Campaign metrics come only from the campaign report kind. Identity includes the original currency; no conversion.
    private const string CampaignSql = """
        SELECT f.source_account, f.market_id, f.ad_type, f.campaign_id, f.currency, f.business_date,
               (array_agg(f.campaign_name ORDER BY f.published_at DESC NULLS LAST, f.row_no DESC))[1] AS campaign_name,
               count(*) AS fact_rows,
               CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
               CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
               CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
               CASE WHEN count(f.cost)=count(*) THEN sum(abs(f.cost)) END AS ad_spend
        FROM mart.reporting_ad_daily f
        WHERE f.report_kind='campaign' AND f.business_date BETWEEN @start AND @end
        GROUP BY f.source_account, f.market_id, f.ad_type, f.campaign_id, f.currency, f.business_date
        """;

    // The product report kind is read only as exact related-ASIN identity evidence of one campaign in the same window,
    // never to allocate a multi-product campaign's cost to each ASIN.
    private const string ProductEvidenceSql = """
        SELECT DISTINCT f.source_account, f.market_id, f.ad_type, f.campaign_id,
               upper(btrim(f.asin)) AS asin, f.business_date
        FROM mart.reporting_ad_daily f
        WHERE f.report_kind='product' AND f.business_date BETWEEN @start AND @end
          AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
        """;

    // Only an exact source-account + interface + marketplace + day publication that projected zero rows may fill an
    // absent campaign day with a real zero. The source account is part of the identity: coverage of account B can never
    // fill a day of account A.
    private const string AdCoverageSql = """
        SELECT f.source_account, f.interface_code, f.market_id, f.business_date
        FROM mart.reporting_coverage f
        WHERE f.interface_code=ANY(@codes) AND f.business_date BETWEEN @start AND @end
          AND f.projected_at IS NOT NULL AND f.market_id IS NOT NULL
          AND coalesce(f.projected_rows,1)=0 AND coalesce(f.row_count,0)=0
        """;

    // Same-account listing evidence: the expected marketplace cohort of an ASIN, and the display title/image label.
    private const string ListingSql = """
        SELECT DISTINCT ON (f.source_account, f.market_id, upper(btrim(f.asin)))
               f.source_account, f.market_id, upper(btrim(f.asin)) AS asin, f.title, f.image_url
        FROM mart.listings f
        WHERE f.asin IS NOT NULL AND btrim(f.asin) <> ''
          AND (cardinality(@accounts::text[])=0 OR f.source_account=ANY(@accounts))
        ORDER BY f.source_account, f.market_id, upper(btrim(f.asin)),
                 (f.title IS NOT NULL) DESC, f.published_at DESC NULLS LAST
        """;

    private sealed record CampaignFact(string? Name, decimal? Impressions, decimal? Clicks, decimal? AdOrders, decimal? AdSpend);

    public static void MapOverviewAnomalyQueries(this WebApplication app) =>
        app.MapGet("/api/overview/anomalies", Query);

    private static async Task<IResult> Query(string? section, string? region, string? asin, string? rule, string? page,
        string? pageSize, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!OverviewAnomalyContract.TryCreate(section, region, asin, rule, page, pageSize, out var query, out var detail))
            return Results.BadRequest(new { title = "Invalid overview anomalies query", detail });

        // Asia/Shanghai yesterday ends both windows; the displayed stock timestamp stays a separate current position.
        var endDate = AdvertisingTermQueries.ShanghaiToday().AddDays(-1);
        var period = AnomalyPeriod.Ending(endDate);

        // One repeatable-read snapshot for every read below. There is no catch block that could answer a database error or
        // a cancelled request with an empty `rows` list: the exception reaches the API handler instead.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?>
        {
            ["source"] = SalesSource, ["dimension"] = SalesDimension, ["code"] = SalesInterface, ["codes"] = AdInterfaces,
            ["start"] = period.D14Start, ["end"] = period.D14End, ["asin"] = query.Asin
        };

        // ---- current shops mapping and exact account+marketplace labels ----
        var markets = new Dictionary<(string Account, string Market), string?>();
        var shopLabels = new Dictionary<(string Account, string Market), (string? ShopName, string? SiteCode, string? SiteName, string? MarketName)>();
        foreach (var row in await Rows(db, ShopsSql, null, ct))
        {
            if (row.S("source_account") is not { } account || row.S("market_id") is not { } market) continue;
            var ambiguous = (row.N("region_count") ?? 0m) > 1m;
            markets[(account, market)] = ambiguous ? null : NormalizeRegion(row.S("region"));
            // Direct mart.shops columns of that exact pair: shopName=store_name, siteCode=country_code,
            // siteName=country_name, marketName=market_name. No display-name join or country guess is involved.
            shopLabels[(account, market)] = (Text(row.S("store_name")), Text(row.S("country_code")),
                Text(row.S("country_name")), Text(row.S("market_name")));
        }

        // ---- current stock, aggregated once ----
        var stockRows = new List<AnomalyStockRow>();
        foreach (var row in await Rows(db, StockSql, null, ct))
        {
            if (row.S("source_account") is not { } account || row.S("asin") is not { } stockAsin) continue;
            if (NormalizeRegion(row.S("region")) is not { } stockRegion) continue;
            if (row["batch_id"] is null || row["page_no"] is null || row["ordinal"] is null) continue;
            stockRows.Add(new AnomalyStockRow(account, stockRegion, stockAsin,
                Convert.ToInt64(row["batch_id"], CultureInfo.InvariantCulture),
                Convert.ToInt32(row["page_no"], CultureInfo.InvariantCulture),
                Convert.ToInt32(row["ordinal"], CultureInfo.InvariantCulture),
                row.N("available"), row.S("product_name"), row.S("image_url"), row["published_at"] as DateTime?));
        }
        var stock = OverviewAnomalyEvaluation.AggregateStock(stockRows);

        var stockAsOfRows = await Rows(db, StockAsOfSql, new Dictionary<string, object?> { ["dataset"] = StockDataset }, ct);
        var stockAsOf = stockAsOfRows.Count == 0 ? null : Timestamp(stockAsOfRows[0].GetValueOrDefault("stock_as_of"));

        // ---- bounded 14-day sales partials, one per source currency ----
        var salesPartials = new List<AnomalySalesPartial>();
        foreach (var row in await Rows(db, SalesSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row.S("market_id") is not { } market || row.S("asin") is not { } salesAsin) continue;
            if (row["business_date"] is not DateOnly date) continue;
            salesPartials.Add(new AnomalySalesPartial(account, market, salesAsin, date, Currency.Normalize(row.S("currency")),
                row.N("units"), row.N("sales"), row.N("net_profit"), row.N("impressions"), row.N("clicks"),
                row.N("ad_orders"), row.N("ad_spend")));
        }

        // Source-scope gate: only a verified complete all-market publication of this account/day may aggregate the
        // day's actual regional rows. The gate read is unfiltered by the request ASIN.
        var publications = new List<AnomalySalesPublication>();
        foreach (var row in await Rows(db, SalesPublicationSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row["business_date"] is not DateOnly date) continue;
            publications.Add(new AnomalySalesPublication(account, date, row.S("market_id"), row.S("dimension"),
                row.S("scope_key"), row.N("batch_id"), row.N("row_count"), row.N("projected_rows"),
                row["projected"] is true, row.N("actual_rows"), WarningList(row)));
        }
        var completePublications = AnomalySalesPublicationGate.VerifiedDays(publications, period.D14Start, period.D14End);

        // Published empty scopes are the ONLY evidence that fills an absent ASIN day with a real zero. A coverage row
        // without a marketplace id verifies nothing per marketplace and only supplies the unverified reason.
        var emptyScopes = new List<AnomalyEmptyScope>();
        var unverified = new HashSet<(string Account, DateOnly Date)>();
        foreach (var row in await Rows(db, SalesCoverageSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row["business_date"] is not DateOnly date) continue;
            var state = row.S("scope_state");
            if (state == "empty" && row.S("market_id") is { } market)
            {
                emptyScopes.Add(new AnomalyEmptyScope(account, SalesInterface, market, date));
                continue;
            }
            // A market_id-less coverage row is only "unverified" when the complete-publication gate did NOT verify this
            // account/day. On a verified day the source report itself is the coverage evidence; the listing cohort must
            // never turn it back into an unverified day.
            if (state == "unverified" && !completePublications.Contains((account, date))) unverified.Add((account, date));
        }

        // ---- bounded 14-day campaign facts, product evidence and campaign empty scopes ----
        var campaignFacts = new Dictionary<(string Account, string Market, string AdType, string CampaignId, string? Currency, DateOnly Date), CampaignFact>();
        foreach (var row in await Rows(db, CampaignSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row.S("market_id") is not { } market
                || row.S("ad_type") is not { } adType || row.S("campaign_id") is not { } campaignId) continue;
            if (row["business_date"] is not DateOnly date) continue;
            campaignFacts[(account, market, adType, campaignId, row.S("currency"), date)] =
                new CampaignFact(row.S("campaign_name"), row.N("impressions"), row.N("clicks"), row.N("ad_orders"), row.N("ad_spend"));
        }

        var productEvidence = new Dictionary<(string Account, string Market, string AdType, string CampaignId), List<(DateOnly Date, string Asin)>>();
        foreach (var row in await Rows(db, ProductEvidenceSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row.S("market_id") is not { } market
                || row.S("ad_type") is not { } adType || row.S("campaign_id") is not { } campaignId) continue;
            if (row.S("asin") is not { } evidenceAsin || row["business_date"] is not DateOnly date) continue;
            var key = (account, market, adType, campaignId);
            if (!productEvidence.TryGetValue(key, out var list)) productEvidence[key] = list = [];
            list.Add((date, evidenceAsin));
        }

        var adEmptyScopes = new List<AnomalyEmptyScope>();
        foreach (var row in await Rows(db, AdCoverageSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row.S("interface_code") is not { } code
                || row.S("market_id") is not { } market) continue;
            if (row["business_date"] is not DateOnly date) continue;
            adEmptyScopes.Add(new AnomalyEmptyScope(account, code, market, date));
        }

        // ---- same-account listing evidence and region-scoped labels ----
        var accounts = stock.Select(position => position.SourceAccount)
            .Concat(salesPartials.Select(partial => partial.SourceAccount))
            .Concat(campaignFacts.Keys.Select(key => key.Account))
            .Distinct(StringComparer.Ordinal).OrderBy(account => account, StringComparer.Ordinal).ToArray();
        var expected = new Dictionary<(string Account, string Region, string Asin), HashSet<string>>();
        var unmappedAsins = new HashSet<(string Account, string Asin)>();

        void AddExpected(string ownerAccount, string market, string marketAsin)
        {
            if (markets.TryGetValue((ownerAccount, market), out var mappedRegion) && mappedRegion is not null)
            {
                var key = (ownerAccount, mappedRegion, marketAsin);
                if (!expected.TryGetValue(key, out var set)) expected[key] = set = new HashSet<string>(StringComparer.Ordinal);
                set.Add(market);
                return;
            }
            // A marketplace without a current UK/EU warehouse association belongs to no region, so its evidence is kept
            // as unassessable instead of being guessed into UK/EU by country. It is kept even when the same ASIN also has
            // region-placed evidence, because that evidence does not make the unmapped marketplace assessed.
            unmappedAsins.Add((ownerAccount, marketAsin));
        }

        var listingRows = new List<AnomalyListingRow>();
        foreach (var row in await Rows(db, ListingSql, new Dictionary<string, object?> { ["accounts"] = accounts }, ct))
        {
            if (row.S("source_account") is not { } account || row.S("asin") is not { } listingAsin || row.S("market_id") is not { } market) continue;
            AddExpected(account, market, listingAsin);
            listingRows.Add(new AnomalyListingRow(account, market, listingAsin, row.S("title"), row.S("image_url")));
        }
        foreach (var key in salesPartials.Select(partial => (partial.SourceAccount, partial.MarketId, partial.Asin)).Distinct())
            AddExpected(key.SourceAccount, key.MarketId, key.Asin);
        var labels = RegionalLabels(listingRows, markets);

        // ---- monthly account-scoped exchange rates for the two months the 14-day window can touch ----
        var tracker = new ConversionTracker();
        var book = await Currency.Load(db, accounts, Currency.Months(period.D14Start, period.D14End), ct);
        // Partials indexed once by account and ASIN, so each identity only walks its own facts.
        var salesPartialsByAsin = salesPartials.ToLookup(partial => (partial.SourceAccount, partial.Asin));

        // ---- regional ASIN identities ----
        var stockByKey = new Dictionary<(string Account, string Region, string Asin), AnomalyStockPosition>();
        foreach (var position in stock) stockByKey[(position.SourceAccount, position.Region, position.Asin)] = position;
        var identityKeys = new HashSet<(string Account, string Region, string Asin)>(stockByKey.Keys);
        foreach (var key in expected.Keys) identityKeys.Add(key);

        var asinInputs = new List<AnomalyAsinInput>(identityKeys.Count);
        foreach (var key in identityKeys.OrderBy(key => key.Account, StringComparer.Ordinal)
                     .ThenBy(key => key.Region, StringComparer.Ordinal).ThenBy(key => key.Asin, StringComparer.Ordinal))
        {
            stockByKey.TryGetValue(key, out var position);
            labels.TryGetValue((key.Account, key.Region, key.Asin), out var label);
            var identityMarkets = expected.TryGetValue(key, out var set) ? set : new HashSet<string>(StringComparer.Ordinal);
            asinInputs.Add(new AnomalyAsinInput(key.Account, key.Region, key.Asin, position is not null, position?.Available,
                position?.Title ?? label.Title, position?.ImageUrl ?? label.ImageUrl, expected.ContainsKey(key),
                RegionalDays(period, key.Account, key.Region, key.Asin, identityMarkets,
                    salesPartialsByAsin[(key.Account, key.Asin)], emptyScopes, unverified, book, tracker,
                    completePublications)));
        }

        // ---- campaign identities ----
        var campaignInputs = new List<AnomalyCampaignInput>();
        var unmappedCampaigns = new Dictionary<(string Account, string Market, string AdType, string CampaignId), IReadOnlyList<(DateOnly Date, string Asin)>>();
        foreach (var group in campaignFacts.GroupBy(pair => (pair.Key.Account, pair.Key.Market, pair.Key.AdType,
                     pair.Key.CampaignId, pair.Key.Currency)))
        {
            var key = group.Key;
            var campaignKey = (key.Account, key.Market, key.AdType, key.CampaignId);
            List<(DateOnly Date, string Asin)> evidence = productEvidence.TryGetValue(campaignKey, out var list) ? list : [];
            if (!markets.TryGetValue((key.Account, key.Market), out var campaignRegion) || campaignRegion is null)
            {
                unmappedCampaigns[campaignKey] = evidence;
                continue;
            }

            var factsByDate = new Dictionary<DateOnly, AnomalyCampaignDay>();
            foreach (var pair in group)
            {
                var fact = pair.Value;
                var reasons = fact.Impressions is null || fact.Clicks is null || fact.AdOrders is null || fact.AdSpend is null
                    ? (IReadOnlyList<string>)[AnomalyCodes.MissingAdValues]
                    : Array.Empty<string>();
                factsByDate[pair.Key.Date] = new AnomalyCampaignDay(pair.Key.Date, fact.Impressions, fact.Clicks, fact.AdOrders,
                    fact.AdSpend, reasons);
            }

            var name = group.OrderByDescending(pair => pair.Key.Date)
                .Select(pair => pair.Value.Name).FirstOrDefault(value => value is not null);
            // Display labels come only from the exact same account + marketplace shop row; an absent pair stays null.
            shopLabels.TryGetValue((key.Account, key.Market), out var label);
            campaignInputs.Add(new AnomalyCampaignInput(key.Account, campaignRegion, key.Market, key.AdType, key.CampaignId,
                key.Currency, name, evidence, CampaignWindow(period, key.Account, key.Market, key.AdType, factsByDate, adEmptyScopes),
                label.ShopName, label.SiteCode, label.SiteName, label.MarketName,
                CampaignProducts(listingRows, key.Account, key.Market, evidence.Select(item => item.Asin))));
        }

        var inputs = new AnomalyInputs(endDate, stockAsOf, asinInputs, campaignInputs,
            unmappedAsins.Select(pair => new AnomalyUnmappedAsin(pair.Account, pair.Asin)).ToArray(),
            unmappedCampaigns.Select(pair => new AnomalyUnmappedCampaign(pair.Key.Account, pair.Key.Market, pair.Key.AdType,
                pair.Key.CampaignId, pair.Value)).ToArray());
        return Results.Ok(OverviewAnomalyEvaluation.Build(query, inputs));
    }

    // One regional ASIN day over the expected marketplace cohort of this region. A day whose account published a
    // VERIFIED complete all-market 072/asin report is assembled from the actual report rows of this region's
    // marketplaces: listing presence alone never requires a row per marketplace and no per-market zero is invented.
    // Without that gate an absent ASIN row is never auto-zero: facts of ANOTHER ASIN, account or marketplace never prove
    // this ASIN's day, so it stays unknown unless an exact published-empty 072 asin scope really projected zero rows.
    // A verified day with no real regional ASIN row also stays unknown rather than being invented as zero.
    // Money is converted partial by partial (same account and month) before aggregation, so missing or conflicting FX
    // only affects money while units, impressions, clicks and orders stay known counts.
    public static IReadOnlyList<AnomalyDay> RegionalDays(AnomalyPeriod period, string account, string region, string asin,
        IReadOnlyCollection<string> identityMarkets, IEnumerable<AnomalySalesPartial> partials,
        IReadOnlyCollection<AnomalyEmptyScope> emptyScopes, IReadOnlySet<(string Account, DateOnly Date)> unverified,
        RateBook book, ConversionTracker tracker,
        IReadOnlySet<(string Account, DateOnly Date)>? completePublications = null)
    {
        var target = OverviewAnomalyContract.CurrencyOf(region);
        var byMarketDay = partials
            .Where(partial => partial.SourceAccount == account && partial.Asin == asin)
            .ToLookup(partial => (partial.MarketId, partial.Date));
        var days = new List<AnomalyDay>(14);
        for (var date = period.D14Start; date <= period.D14End; date = date.AddDays(1))
        {
            if (identityMarkets.Count == 0)
            {
                // No same-account listing/fact evidence places this ASIN in this region, so no marketplace evidence can
                // be asserted: the day stays unknown instead of becoming zero.
                days.Add(new AnomalyDay(date, null, null, null, null, null, null, null, [AnomalyCodes.MissingSalesDays]));
                continue;
            }

            var reasons = new SortedSet<string>(StringComparer.Ordinal);

            // A verified complete all-market publication of this account/day is the one scope in which a listed
            // marketplace may legitimately have no row of this ASIN: regional demand is the sum of the ACTUAL published
            // rows of this region's marketplaces, never a required row per listing. The day still needs at least one
            // real regional ASIN row; a whole ASIN day without one falls through to the conservative rule below.
            if (completePublications is not null && completePublications.Contains((account, date)))
            {
                var regional = identityMarkets.SelectMany(market => byMarketDay[(market, date)]).ToArray();
                if (regional.Length > 0)
                {
                    decimal? completeUnits = 0m, completeSales = 0m, completeProfit = 0m;
                    decimal? completeImpressions = 0m, completeClicks = 0m, completeOrders = 0m, completeSpend = 0m;
                    completeUnits = Add(completeUnits, SumKnown(regional, partial => partial.Units), AnomalyCodes.MissingSalesValues, reasons);
                    completeImpressions = Add(completeImpressions, SumKnown(regional, partial => partial.Impressions), AnomalyCodes.MissingSalesValues, reasons);
                    completeClicks = Add(completeClicks, SumKnown(regional, partial => partial.Clicks), AnomalyCodes.MissingSalesValues, reasons);
                    completeOrders = Add(completeOrders, SumKnown(regional, partial => partial.AdOrders), AnomalyCodes.MissingSalesValues, reasons);
                    completeSales = Add(completeSales, Money(regional, partial => partial.Sales, account, date, target, book, tracker,
                        AnomalyCodes.MissingSalesValues, reasons), AnomalyCodes.MissingSalesValues, reasons);
                    completeProfit = Add(completeProfit, Money(regional, partial => partial.NetProfit, account, date, target, book, tracker,
                        AnomalyCodes.MissingSalesValues, reasons), AnomalyCodes.MissingSalesValues, reasons);
                    completeSpend = Add(completeSpend, Money(regional,
                        partial => partial.AdSpend is { } cost ? Math.Abs(cost) : null, account, date, target, book, tracker,
                        AnomalyCodes.MissingAdValues, reasons), AnomalyCodes.MissingAdValues, reasons);
                    days.Add(new AnomalyDay(date, completeUnits, completeSales, completeProfit, completeImpressions,
                        completeClicks, completeOrders, completeSpend, reasons.ToArray()));
                    continue;
                }
            }

            var unknownMarket = false;
            decimal? units = 0m, sales = 0m, netProfit = 0m, impressions = 0m, clicks = 0m, orders = 0m, spend = 0m;
            foreach (var market in identityMarkets.OrderBy(value => value, StringComparer.Ordinal))
            {
                var marketPartials = byMarketDay[(market, date)].ToArray();
                if (marketPartials.Length == 0)
                {
                    if (IsPublishedEmpty(emptyScopes, account, SalesInterface, market, date)) continue; // a real zero
                    unknownMarket = true;
                    reasons.Add(unverified.Contains((account, date)) ? AnomalyCodes.UnverifiedMarketCoverage : AnomalyCodes.MissingSalesDays);
                    continue;
                }

                units = Add(units, SumKnown(marketPartials, partial => partial.Units), AnomalyCodes.MissingSalesValues, reasons);
                impressions = Add(impressions, SumKnown(marketPartials, partial => partial.Impressions), AnomalyCodes.MissingSalesValues, reasons);
                clicks = Add(clicks, SumKnown(marketPartials, partial => partial.Clicks), AnomalyCodes.MissingSalesValues, reasons);
                orders = Add(orders, SumKnown(marketPartials, partial => partial.AdOrders), AnomalyCodes.MissingSalesValues, reasons);
                sales = Add(sales, Money(marketPartials, partial => partial.Sales, account, date, target, book, tracker,
                    AnomalyCodes.MissingSalesValues, reasons), AnomalyCodes.MissingSalesValues, reasons);
                netProfit = Add(netProfit, Money(marketPartials, partial => partial.NetProfit, account, date, target, book, tracker,
                    AnomalyCodes.MissingSalesValues, reasons), AnomalyCodes.MissingSalesValues, reasons);
                spend = Add(spend, Money(marketPartials,
                    partial => partial.AdSpend is { } cost ? Math.Abs(cost) : null, account, date, target, book, tracker,
                    AnomalyCodes.MissingAdValues, reasons), AnomalyCodes.MissingAdValues, reasons);
            }
            if (unknownMarket) units = sales = netProfit = impressions = clicks = orders = spend = null;
            days.Add(new AnomalyDay(date, units, sales, netProfit, impressions, clicks, orders, spend, reasons.ToArray()));
        }
        return days;
    }

    // Campaign days of one exact campaign identity. A published campaign day without a row is a real zero only when the
    // exact same account, interface, marketplace and day published an empty projection; anything else is a missing day.
    public static IReadOnlyList<AnomalyCampaignDay> CampaignWindow(AnomalyPeriod period, string account, string marketId,
        string adType, IReadOnlyDictionary<DateOnly, AnomalyCampaignDay> facts, IReadOnlyCollection<AnomalyEmptyScope> emptyScopes)
    {
        var interfaceCode = AdInterface(adType);
        var days = new List<AnomalyCampaignDay>(14);
        for (var date = period.D14Start; date <= period.D14End; date = date.AddDays(1))
        {
            if (facts.TryGetValue(date, out var fact))
            {
                days.Add(fact);
                continue;
            }
            if (IsPublishedEmpty(emptyScopes, account, interfaceCode, marketId, date))
            {
                days.Add(new AnomalyCampaignDay(date, 0m, 0m, 0m, 0m, Array.Empty<string>()));
                continue;
            }
            days.Add(new AnomalyCampaignDay(date, null, null, null, null, [AnomalyCodes.MissingAdDays]));
        }
        return days;
    }

    // Only an exact source account + interface + marketplace + day publication that really projected zero rows proves
    // that an absent row is a real zero. A different account, interface, marketplace, day or a non-empty publication
    // proves nothing, so no fill happens.
    public static bool IsPublishedEmpty(IReadOnlyCollection<AnomalyEmptyScope> scopes, string account, string interfaceCode,
        string marketId, DateOnly date) =>
        scopes.Any(scope => scope.SourceAccount == account && scope.InterfaceCode == interfaceCode
            && scope.MarketId == marketId && scope.Date == date);

    // Fallback labels are scoped to the region the listing's own marketplace resolves to: a UK row never borrows an EU
    // image/title. A listing on an unmapped marketplace supplies no region label at all.
    public static IReadOnlyDictionary<(string Account, string Region, string Asin), (string? Title, string? ImageUrl)> RegionalLabels(
        IEnumerable<AnomalyListingRow> rows, IReadOnlyDictionary<(string Account, string Market), string?> markets)
    {
        var labels = new Dictionary<(string Account, string Region, string Asin), (string? Title, string? ImageUrl)>();
        foreach (var row in rows)
        {
            if (!markets.TryGetValue((row.SourceAccount, row.MarketId), out var region) || region is null) continue;
            var key = (row.SourceAccount, region, row.Asin);
            if (!labels.TryGetValue(key, out var existing) || (existing.Title is null && row.Title is not null))
                labels[key] = (row.Title, row.ImageUrl);
        }
        return labels;
    }

    // Campaign product display evidence of one exact source account + marketplace pair. Every requested ASIN gets an
    // entry, so a missing listing row stays an explicit null instead of an image/title of another marketplace or account.
    // Only a stored absolute http(s) image is displayable; anything else is unknown rather than broken display data.
    public static IReadOnlyDictionary<string, (string? Title, string? ImageUrl)> CampaignProducts(
        IEnumerable<AnomalyListingRow> rows, string sourceAccount, string marketId, IEnumerable<string> asins)
    {
        var products = new Dictionary<string, (string? Title, string? ImageUrl)>(StringComparer.Ordinal);
        foreach (var asin in asins) products[asin] = (null, null);
        foreach (var row in rows)
        {
            if (row.SourceAccount != sourceAccount || row.MarketId != marketId || !products.ContainsKey(row.Asin)) continue;
            if (products[row.Asin].Title is not null || products[row.Asin].ImageUrl is not null) continue;
            products[row.Asin] = (Text(row.Title), HttpImageUrl(row.ImageUrl));
        }
        return products;
    }

    // A stored listing image is only usable when it is an absolute http(s) URL; a relative path, a non-web scheme or a
    // blank value must never reach the frontend as an image source.
    public static string? HttpImageUrl(string? value) =>
        Uri.TryCreate(value?.Trim(), UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            ? uri.OriginalString
            : null;

    private static decimal? Money(IReadOnlyList<AnomalySalesPartial> partials, Func<AnomalySalesPartial, decimal?> field,
        string account, DateOnly date, string target, RateBook book, ConversionTracker tracker, string missingValueReason,
        SortedSet<string> reasons)
    {
        decimal? total = 0m;
        foreach (var partial in partials)
        {
            var amount = field(partial);
            if (amount is null)
            {
                // A null source amount is a missing source value, never a missing exchange rate.
                reasons.Add(missingValueReason);
                return null;
            }
            // A real zero needs no rate; an unresolvable or conflicting rate leaves the money unknown.
            if (amount.Value == 0m) continue;
            if (Currency.Factor(book, account, partial.Currency, date, target, tracker) is { } factor)
            {
                total += amount.Value * factor;
                continue;
            }
            reasons.Add(AnomalyCodes.MissingFx);
            return null;
        }
        return total;
    }

    private static decimal? SumKnown(IReadOnlyList<AnomalySalesPartial> partials, Func<AnomalySalesPartial, decimal?> field)
    {
        decimal? total = 0m;
        foreach (var partial in partials)
        {
            if (field(partial) is not { } value) return null;
            total += value;
        }
        return total;
    }

    private static decimal? Add(decimal? total, decimal? value, string reason, SortedSet<string> reasons)
    {
        if (value is null) { reasons.Add(reason); return null; }
        return total is null ? null : total + value;
    }

    private static string? NormalizeRegion(string? value)
    {
        var text = value?.Trim().ToUpperInvariant();
        return text is "UK" or "EU" ? text : null;
    }

    // The text[] warnings of a coverage row; a missing array is no warning evidence at all.
    private static string[] WarningList(Dictionary<string, object?> row) =>
        row.TryGetValue("warnings", out var value) && value is string[] warnings ? warnings : [];

    // A blank source label is unknown, never an empty display value.
    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string AdInterface(string adType) => adType switch
    {
        "SB" => "035",
        "SD" => "038",
        _ => "040"
    };

    private static string? Timestamp(object? value) => value switch
    {
        DateTime time when time.Kind == DateTimeKind.Utc =>
            time.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        DateTime time => time.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        DateTimeOffset offset => offset.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        _ => null
    };
}
