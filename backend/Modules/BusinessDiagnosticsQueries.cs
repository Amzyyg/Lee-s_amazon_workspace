using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Read layer of the business diagnostics cockpit (docs/business-diagnostics.md). Every route reads the published mart
// only: no collection, no migration, no business write and no model/provider call. An absent row is never turned into a
// zero unless a published source scope really proves that zero, and the two advertising totals (campaign grain for the
// store KPI, 072 ASIN ad columns for ASIN profit context) are never added together.
public static partial class BusinessDiagnosticsQueries
{
    private const string SalesSource = "salesAnalysis";
    private const string SalesDimension = "asin";
    private const string SalesInterface = "072";
    private const string StockDataset = "api_107";

    private static readonly BdSourceDto Sources = new(
        "mart.reporting_sales_daily (072 salesAnalysis, dimension=asin)",
        "mart.reporting_ad_daily (report_kind campaign/product/keyword/target/search_keyword/search_target)",
        $"mart.fba_inventory_current + mart.fba_publications (dataset={StockDataset})",
        "mart.reporting_coverage",
        "mart.shops",
        "mart.exchange_rates (interface 012 monthly rates, per source account)");

    // Marketplace -> current FBA region through the exact same-account warehouse association of the shop row. The region
    // comes from the source warehouse association and is never guessed from a country list; labels are the direct
    // mart.shops columns of that exact source account + marketplace pair. @account narrows the warehouse region evidence
    // to one account (a single-shop route) and an empty @account leaves it unfiltered for the options route; only that
    // account's own warehouse rows could ever join its shops, so the region and its ambiguities cannot change.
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
              AND (@account='' OR source_account=@account)
        ) f ON f.source_account = s.source_account AND f.warehouse_id = s.warehouse_id
        LEFT JOIN (
            SELECT DISTINCT ON (source_account, market_id)
                   source_account, market_id, store_name, market_name, country_code, country_name
            FROM mart.shops
            ORDER BY source_account, market_id, published_at DESC NULLS LAST, row_no DESC
        ) l ON l.source_account = s.source_account AND l.market_id = s.market_id
        GROUP BY s.source_account, s.market_id, l.store_name, l.market_name, l.country_code, l.country_name
        ORDER BY s.source_account, s.market_id
        """;

    private const string StockSql = """
        SELECT f.batch_id, f.page_no, f.ordinal, f.source_account, upper(btrim(f.region)) AS region,
               upper(btrim(f.asin)) AS asin, f.available, f.inbound, f.reserved,
               f.age_0_30, f.age_31_60, f.age_61_90, f.age_91_180, f.age_over_180,
               f.product_name, f.image_url, f.published_at
        FROM mart.fba_inventory_current f
        WHERE f.asin IS NOT NULL AND btrim(f.asin) <> ''
          AND f.region IS NOT NULL AND btrim(f.region) <> ''
          AND f.source_account=@account AND upper(btrim(f.asin))=ANY(@asins)
        """;

    private const string StockAsOfSql = """
        SELECT max(f.published_at) AS stock_as_of FROM mart.fba_publications f WHERE f.dataset=@dataset
        """;

    // One row per ASIN, business day and source currency of the exact source account + marketplace. Grouping by currency
    // keeps mixed currencies apart until the monthly rate of that account is applied; ad spend keeps the absolute
    // convention of the existing sales report.
    private const string SalesSql = """
        SELECT upper(btrim(f.asin)) AS asin, f.business_date, f.currency,
               CASE WHEN count(f.units)=count(*) THEN sum(f.units) END AS units,
               CASE WHEN count(f.orders)=count(*) THEN sum(f.orders) END AS orders,
               CASE WHEN count(f.sales)=count(*) THEN sum(f.sales) END AS sales,
               CASE WHEN count(f.actual_sales)=count(*) THEN sum(f.actual_sales) END AS actual_sales,
               CASE WHEN count(f.net_profit)=count(*) THEN sum(f.net_profit) END AS net_profit,
               CASE WHEN count(f.ad_spend)=count(*) THEN sum(abs(f.ad_spend)) END AS ad_spend,
               CASE WHEN count(f.ad_sales)=count(*) THEN sum(f.ad_sales) END AS ad_sales,
               CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
               CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
               CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
               CASE WHEN count(f.refunds)=count(*) THEN sum(f.refunds) END AS refunds,
               CASE WHEN count(f.refund_amount)=count(*) THEN sum(f.refund_amount) END AS refund_amount,
               CASE WHEN count(f.returns)=count(*) THEN sum(f.returns) END AS returns,
               max(f.published_at) AS published_at
        FROM mart.reporting_sales_daily f
        WHERE f.source_key=@source AND f.dimension=@dimension AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end
          AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
        GROUP BY upper(btrim(f.asin)), f.business_date, f.currency
        """;

    private const string SalesAsOfSql = """
        SELECT max(f.published_at) AS sales_as_of FROM mart.reporting_sales_daily f
        WHERE f.source_key=@source AND f.dimension=@dimension AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end
        """;

    // Regional demand of one ASIN over the same source account's actually mapped marketplaces: units only, because the
    // denominator of sellable days is a physical quantity, not money.
    private const string RegionalUnitsSql = """
        SELECT upper(btrim(f.asin)) AS asin, f.market_id, f.business_date,
               CASE WHEN count(f.units)=count(*) THEN sum(f.units) END AS units
        FROM mart.reporting_sales_daily f
        WHERE f.source_key=@source AND f.dimension=@dimension AND f.source_account=@account
          AND f.market_id=ANY(@markets) AND f.business_date BETWEEN @start AND @end
          AND upper(btrim(f.asin)) = ANY(@asins)
        GROUP BY upper(btrim(f.asin)), f.market_id, f.business_date
        """;

    // The all-market 072 publication gate: one exact complete publication of an account/day authorizes treating that
    // day's actual rows as the whole published scope. Both reads are scoped to the requested source account: every
    // caller of this statement is a single-shop request that already discards other accounts' rows, and the account is
    // part of the publication identity, so an unfiltered scan could never contribute a row of this shop.
    // Materialize both inputs once: the flattened LEFT JOIN can otherwise rescan the full fact aggregate for each
    // publication after severely underestimating the coverage rows. The full account/day/batch gate is unchanged.
    private const string SalesPublicationSql = """
        WITH actual_rows AS MATERIALIZED (
            SELECT f.source_account, f.batch_id, f.business_date, count(*) AS actual_rows
            FROM mart.reporting_sales_daily f
            WHERE f.source_key=@source AND f.dimension=@dimension AND f.business_date BETWEEN @start AND @end
              AND f.source_account=@account
            GROUP BY f.source_account, f.batch_id, f.business_date
        ), publications AS MATERIALIZED (
            SELECT c.source_account, c.business_date, c.market_id, c.dimension, c.scope_key, c.batch_id,
                   c.row_count, c.projected_rows, c.projected_at IS NOT NULL AS projected, c.warnings
            FROM mart.reporting_coverage c
            WHERE c.interface_code=@code AND c.dimension=@dimension AND c.business_date BETWEEN @start AND @end
              AND c.source_account=@account
        )
        SELECT c.*, coalesce(a.actual_rows,0) AS actual_rows
        FROM publications c
        LEFT JOIN actual_rows a ON a.source_account=c.source_account AND a.batch_id=c.batch_id AND a.business_date=c.business_date
        """;

    private const string SalesEmptyScopeSql = """
        SELECT f.source_account, f.market_id, f.business_date
        FROM mart.reporting_coverage f
        WHERE f.interface_code=@code AND f.dimension=@dimension AND f.business_date BETWEEN @start AND @end
          AND f.projected_at IS NOT NULL AND f.market_id IS NOT NULL
          AND coalesce(f.projected_rows,1)=0 AND coalesce(f.row_count,0)=0
        """;

    // Store KPI advertising comes only from the campaign report kind of the exact source account + marketplace.
    private const string CampaignGrainSql = """
        SELECT f.business_date, f.currency, f.ad_type, f.campaign_id,
               (array_agg(f.campaign_name ORDER BY f.published_at DESC NULLS LAST))[1] AS campaign_name,
               CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
               CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
               CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
               CASE WHEN count(f.cost)=count(*) THEN sum(abs(f.cost)) END AS cost,
               CASE WHEN count(f.ad_sales)=count(*) THEN sum(f.ad_sales) END AS ad_sales,
               max(f.published_at) AS published_at
        FROM mart.reporting_ad_daily f
        WHERE f.report_kind='campaign' AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
          AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns))
        GROUP BY f.business_date, f.currency, f.ad_type, f.campaign_id
        """;

    // Product-report ASIN membership of the exact source account + marketplace + ACTUAL ad type inside the loaded window.
    // The ad type is part of the evidence identity: the same campaign/group ids under SP and SB are two identities.
    private const string ProductEvidenceSql = """
        SELECT f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin)) AS asin
        FROM mart.reporting_ad_daily f
        WHERE f.report_kind='product' AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
          AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
        GROUP BY f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin))
        """;

    // Coverage of the exact source account + marketplace and the exact expected interface codes of the requested level.
    private const string AdCoverageSql = """
        SELECT f.interface_code, f.market_id, f.business_date, f.projected_at
        FROM mart.reporting_coverage f
        WHERE f.interface_code=ANY(@codes) AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end
        """;

    private const string ListingSql = """
        SELECT f.title, f.image_url FROM mart.listings f
        WHERE f.source_account=@account AND f.market_id=@market AND upper(btrim(f.asin))=@asin
        ORDER BY (f.title IS NOT NULL) DESC, f.published_at DESC NULLS LAST LIMIT 1
        """;

    private const string RateCapabilitySql = """
        SELECT max(rate_month) AS latest_month, count(*) AS cells FROM mart.exchange_rates
        WHERE (@account='' OR source_account=@account)
        """;

    public static void MapBusinessDiagnosticsQueries(this WebApplication app)
    {
        app.MapGet("/api/business-diagnostics/options", Options);
        app.MapGet("/api/business-diagnostics/dashboard", Dashboard);
        app.MapGet("/api/business-diagnostics/asin", AsinDetail).AddEndpointFilter(AsinReadTimeout);
        app.MapGet("/api/business-diagnostics/advertising", Advertising);
    }

    // A failed read is not an empty or partial successful diagnosis. Keep caller cancellation and non-timeout errors
    // unchanged; never expose database exception text or retry a failed read.
    private static async ValueTask<object?> AsinReadTimeout(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        try { return await next(context); }
        catch (Exception error) when (!context.HttpContext.RequestAborted.IsCancellationRequested &&
            (error is TimeoutException || error is Npgsql.NpgsqlException { InnerException: TimeoutException }))
        {
            context.HttpContext.RequestServices.GetService<ILoggerFactory>()?
                .CreateLogger(typeof(BusinessDiagnosticsQueries).FullName!)
                .LogWarning("ASIN diagnostics database read timed out; no result returned and no automatic retry.");
            return Results.Json(new { title = "readTimeout", code = "readTimeout",
                detail = "The ASIN diagnosis could not finish reading published data in time. No result was returned; retry manually." },
                statusCode: StatusCodes.Status504GatewayTimeout);
        }
    }

    // ---- error contract: invalid query, not found and unavailable are three different answers ----

    private static IResult Invalid(string detail) =>
        Results.BadRequest(new { title = "Invalid business diagnostics query", code = BdCodes.InvalidQuery, detail });

    private static IResult NotFound(string detail) =>
        Results.NotFound(new { title = "Business diagnostics scope not found", code = BdCodes.NotFound, detail });

    private static IResult Unavailable(string detail, IReadOnlyList<string>? reasons = null) =>
        Results.Json(new { title = "Business diagnostics scope unavailable", code = BdCodes.Unavailable, detail,
            reasonCodes = reasons ?? [] }, statusCode: StatusCodes.Status409Conflict);

    // ---- options ----

    private static async Task<IResult> Options(WorkbenchDbContext db, CancellationToken ct)
    {
        var businessDate = BusinessDiagnosticsContract.BusinessDate();
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, null, ct);
        var rateRows = await Rows(db, RateCapabilitySql, new Dictionary<string, object?> { ["account"] = "" }, ct);
        var cells = rateRows.Count == 0 ? 0 : (int)(rateRows[0].N("cells") ?? 0m);
        var latestMonth = rateRows.Count == 0 ? null : rateRows[0]["latest_month"] as DateOnly?;
        var ratesAvailable = cells > 0;
        var currency = new BdCurrencyDto(ratesAvailable ? "available" : "unavailable", Currency.Modes, BusinessDiagnosticsContract.DefaultCurrency,
            latestMonth?.ToString("yyyy-MM", CultureInfo.InvariantCulture),
            ratesAvailable ? Currency.RateSource : null, ratesAvailable ? null : Currency.NoRates);
        var warnings = new List<string>();
        if (!ratesAvailable) warnings.Add(Currency.NoRates);
        if (shops.Values.Any(shop => shop.RegionState != "resolved"))
            warnings.Add("Some marketplaces have no single current FBA warehouse region; their stock evidence stays unassessable instead of guessing a region.");
        await tx.CommitAsync(ct);
        return Results.Ok(new BdOptionsResponse(
            BdText.Date(businessDate), BusinessDiagnosticsContract.TimeZone, BdText.Date(businessDate.AddDays(-1)),
            BdText.Date(businessDate.AddDays(-1)),
            "endDate defaults to the last complete Asia/Shanghai business day (businessDate - 1) and may never be later than it.",
            new BdSelectionPolicyDto("singleShop", false, false,
                "The cockpit selects exactly one shop (source account + marketplace). Two shops are never summed: different accounts, markets and currencies must be opened as separate diagnostics."),
            BdNotes.Ai, currency,
            shops.Values.OrderBy(shop => shop.SourceAccount, StringComparer.Ordinal)
                .ThenBy(shop => shop.MarketId, StringComparer.Ordinal).Select(shop => shop.Dto).ToArray(),
            shops.Count, BdText.Now(DateTime.UtcNow), Sources, warnings));
    }

    // ---- shared scope resolution ----

    public sealed record ShopScope(string SourceAccount, string MarketId, string? Region, string RegionState,
        string? StoreName, string? MarketName, string? CountryCode, string? CountryName, int RegionCount)
    {
        public string? Label => StoreName ?? MarketName ?? MarketId;
        // mart.shops carries no currency code and the FBA warehouse region is an inventory grouping (UK/EU), not the
        // marketplace's native currency: PL/SE/TR trade in their own currency under an EU warehouse. A shop hint is
        // therefore only asserted when exact shop/source evidence proves a code, and otherwise stays null with a reason.
        // Money never depends on this hint: every amount is converted from its own published row currency.
        public const string CurrencyNotProven =
            "No market currency is proven: mart.shops carries no currency code and the FBA warehouse region is an inventory grouping, not the marketplace's native currency. Amounts are converted from each published row's own currency.";
        public string? Currency => null;
        public string? CurrencyReason => CurrencyNotProven;
        public BdShopDto Dto => new(SourceAccount, MarketId, Label, StoreName, MarketName, CountryCode, CountryName,
            Region, RegionState, Currency, CurrencyReason);
    }

    // One source account's shops, or every shop when `sourceAccount` is null/blank (the options route lists the whole
    // selection). Only the requested account's region evidence can ever join its own shops, so filtering the warehouse
    // subquery by the account cannot change a region, a region_count or a label of the rows that are read.
    private static async Task<Dictionary<(string, string), ShopScope>> Shops(WorkbenchDbContext db, string? sourceAccount,
        CancellationToken ct)
    {
        var shops = new Dictionary<(string, string), ShopScope>();
        foreach (var row in await Rows(db, ShopsSql,
                     new Dictionary<string, object?> { ["account"] = sourceAccount ?? "" }, ct))
        {
            if (row.S("source_account") is not { } account || row.S("market_id") is not { } market) continue;
            var regionCount = (int)(row.N("region_count") ?? 0m);
            var ambiguous = regionCount > 1;
            var region = ambiguous ? null : NormalizeRegion(row.S("region"));
            shops[(account, market)] = new ShopScope(account, market, region,
                ambiguous ? "ambiguous" : region is null ? "unmapped" : "resolved",
                Text(row.S("store_name")), Text(row.S("market_name")), Text(row.S("country_code")),
                Text(row.S("country_name")), regionCount);
        }
        return shops;
    }

    private static string? NormalizeRegion(string? value)
    {
        var text = value?.Trim().ToUpperInvariant();
        return text is "UK" or "EU" ? text : null;
    }

    // The text[] warnings of a coverage row; a missing array is no warning evidence at all.
    private static string[] CoverageWarnings(Dictionary<string, object?> row) =>
        row.TryGetValue("warnings", out var value) && value is string[] warnings ? warnings : [];
    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    private static string? HttpImageUrl(string? value) => OverviewAnomalyQueries.HttpImageUrl(value);

    private static string[] Sorted(IEnumerable<string> reasons) => BdText.Sorted(reasons);

    // ---- shared response blocks ----

    private static BdWindowDto Window((DateOnly Start, DateOnly End) window) => BdEvaluate.Window(window);

    private static BdWindowsDto Windows(BdPeriods periods) => new(
        Window((periods.EndDate, periods.EndDate)), Window(periods.PreviousDay), Window(periods.PreviousWeekSameDay),
        Window(periods.D7), Window(periods.D14), Window(periods.D30), Window(periods.Recent7), Window(periods.Previous7),
        Window(periods.Earlier16), Window(periods.D30), BdNotes.AdAttribution);

    private static BdQueryEcho Echo(string route, BdRequest request, ShopScope shop, DateOnly businessDate,
        string? asin, string? level) => new(route, request.SourceAccount, request.MarketId, shop.Dto, asin,
        BdText.Date(request.EndDate), BdText.Date(businessDate), request.DisplayCurrency,
        level, level is null ? null : request.AdType,
        level is null or BdLevels.Campaign ? null : request.CampaignId,
        level is null or BdLevels.Campaign or BdLevels.AdGroup ? null : request.AdGroupId,
        level is null or BdLevels.Campaign or BdLevels.AdGroup ? null : request.TargetFamily,
        level is null or BdLevels.Campaign or BdLevels.AdGroup ? null : request.TargetId,
        level is null ? null : request.Page, level is null ? null : request.PageSize);

    // The conversion block is NOT built here: it must be built after the calculations, when the tracker already holds the
    // rates the response really used and every rate it could not resolve.
    private sealed record MoneyScope(BdMoneyContext Context, string Requested, string? NoRatesReason)
    {
        public object Block() => BdConversion.Block(Requested, Context, NoRatesReason);
    }

    // A monthly rate is resolved per source account and per business month. When the account has no published rates the
    // response falls back to the source currency and says so instead of converting with a guessed rate.
    private static async Task<MoneyScope> MoneyContext(WorkbenchDbContext db, ShopScope shop, string requested,
        BdPeriods periods, CancellationToken ct)
    {
        var applied = requested;
        string? reason = null;
        var book = new RateBook();
        if (requested != "original")
        {
            book = await Currency.Load(db, [shop.SourceAccount],
                Currency.Months(periods.Load.Start, periods.Load.End), ct);
            if (book.Count == 0)
            {
                applied = "original";
                reason = Currency.NoRates;
            }
        }
        return new MoneyScope(new BdMoneyContext(shop.SourceAccount, applied, book, new ConversionTracker()),
            requested, reason);
    }

    // ---- sales reads ----

    private sealed record SalesFacts(IReadOnlyList<BdSaleFact> Rows, IReadOnlyDictionary<string, List<BdSaleFact>> ByAsin,
        IReadOnlySet<DateOnly> VerifiedDays, IReadOnlySet<(string Market, DateOnly Date)> EmptyScopes,
        IReadOnlySet<DateOnly> PresentDays, DateTime? PublishedAt);

    private static BdSaleFact SaleFact(Dictionary<string, object?> row, DateOnly date) => new(row.S("asin") ?? "", date,
        Currency.Normalize(row.S("currency")), Currency.Month(date),
        row.N("units"), row.N("orders"), row.N("sales"), row.N("actual_sales"), row.N("net_profit"),
        row.N("ad_spend"), row.N("ad_sales"), row.N("clicks"), row.N("impressions"), row.N("ad_orders"),
        row.N("refunds"), row.N("refund_amount"), row.N("returns"));

    private static Dictionary<string, object?> SalesArgs(ShopScope shop, (DateOnly Start, DateOnly End) window) => new()
    {
        ["source"] = SalesSource, ["dimension"] = SalesDimension, ["code"] = SalesInterface,
        ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["start"] = window.Start, ["end"] = window.End
    };

    private static async Task<SalesFacts> ReadSales(WorkbenchDbContext db, ShopScope shop,
        (DateOnly Start, DateOnly End) window, CancellationToken ct)
    {
        var args = SalesArgs(shop, window);
        var rows = new List<BdSaleFact>();
        foreach (var row in await Rows(db, SalesSql, args, ct))
            if (row["business_date"] is DateOnly date) rows.Add(SaleFact(row, date));

        // The gate is unfiltered by ASIN: completeness of the source report never depends on the request cohort.
        var publications = new List<AnomalySalesPublication>();
        foreach (var row in await Rows(db, SalesPublicationSql, args, ct))
        {
            if (row.S("source_account") is not { } account || row["business_date"] is not DateOnly date) continue;
            publications.Add(new AnomalySalesPublication(account, date, row.S("market_id"), row.S("dimension"),
                row.S("scope_key"), row.N("batch_id"), row.N("row_count"), row.N("projected_rows"),
                row["projected"] is true, row.N("actual_rows"), CoverageWarnings(row)));
        }
        var verified = AnomalySalesPublicationGate.VerifiedDays(publications, window.Start, window.End)
            .Where(day => day.Account == shop.SourceAccount).Select(day => day.Date).ToHashSet();

        var emptyScopes = new HashSet<(string Market, DateOnly Date)>();
        foreach (var row in await Rows(db, SalesEmptyScopeSql, args, ct))
            if (row.S("market_id") is { } market && row["business_date"] is DateOnly date) emptyScopes.Add((market, date));

        var asOfRows = await Rows(db, SalesAsOfSql, args, ct);
        var published = asOfRows.Count > 0 && asOfRows[0]["sales_as_of"] is DateTime value ? value : (DateTime?)null;
        var byAsin = new Dictionary<string, List<BdSaleFact>>(StringComparer.Ordinal);
        foreach (var fact in rows)
        {
            if (!byAsin.TryGetValue(fact.Asin, out var list)) byAsin[fact.Asin] = list = [];
            list.Add(fact);
        }
        return new SalesFacts(rows, byAsin, verified, emptyScopes, rows.Select(fact => fact.Date).ToHashSet(), published);
    }

    // The shop total of one day is the sum of that marketplace's published rows. A verified complete all-market
    // publication of an account/day is the one scope in which an absent whole marketplace day is a real zero; every
    // other absent day stays unknown.
    private static IReadOnlyList<BdSaleFact> ShopDayFacts(SalesFacts facts, ShopScope shop)
    {
        var rows = new List<BdSaleFact>(facts.Rows);
        foreach (var date in facts.VerifiedDays)
        {
            if (facts.PresentDays.Contains(date)) continue;
            rows.Add(new BdSaleFact("", date, shop.Currency, Currency.Month(date),
                0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m));
        }
        return rows;
    }

    // ---- regional demand (stock denominator) ----

    // `Loaded` is the bounded window the regional demand was really read for: an older or newer day is never zero.
    public sealed record RegionalDemand(IReadOnlyDictionary<(string Asin, DateOnly Date), decimal?> ByAsinDay,
        IReadOnlySet<(string Asin, string Market, DateOnly Date)> Present, IReadOnlySet<string> Markets,
        IReadOnlySet<(string Market, DateOnly Date)> EmptyScopes, IReadOnlySet<DateOnly> VerifiedDays,
        (DateOnly Start, DateOnly End) Loaded);

    // The exact source account + dimension + ASIN cohort and the mapped marketplaces of one inventory region are already
    // constrained by the SQL, so this accumulator only owns the ASIN/day value: the first real row of a day initializes
    // the day with its actual units instead of null, a later marketplace of the same day adds to it, and a missing or
    // negative daily value keeps the whole day unknown. An unknown partial never becomes a real zero, and a negative
    // partial never turns into a valid positive aggregate.
    public static void AddRegionalUnits(IDictionary<(string Asin, DateOnly Date), decimal?> totals, string asin,
        DateOnly date, decimal? units)
    {
        var key = (asin, date);
        if (units is not { } value || value < 0m)
        {
            totals[key] = null;
            return;
        }
        if (!totals.TryGetValue(key, out var existing))
        {
            totals[key] = value;
            return;
        }
        totals[key] = existing is { } known ? known + value : null;
    }

    private static async Task<RegionalDemand> ReadRegionalUnits(WorkbenchDbContext db, ShopScope shop, BdPeriods periods,
        IReadOnlyList<string> asins, IReadOnlyList<string> regionMarkets, IReadOnlySet<(string Market, DateOnly Date)> emptyScopes,
        IReadOnlySet<DateOnly> verifiedDays, CancellationToken ct)
    {
        var present = new HashSet<(string, string, DateOnly)>();
        var totals = new Dictionary<(string, DateOnly), decimal?>();
        if (shop.Region is not null && regionMarkets.Count > 0 && asins.Count > 0)
        {
            // Bounded to the whole 30-day load window the endpoint promises (7/14/30); the 14-day weighted denominator
            // simply ignores the older days it does not need.
            var rows = await Rows(db, RegionalUnitsSql, new Dictionary<string, object?>
            {
                ["source"] = SalesSource, ["dimension"] = SalesDimension, ["account"] = shop.SourceAccount,
                ["markets"] = regionMarkets, ["asins"] = asins,
                ["start"] = periods.D30.Start, ["end"] = periods.D30.End
            }, ct);
            foreach (var row in rows)
            {
                if (row.S("asin") is not { } asin || row.S("market_id") is not { } market
                    || row["business_date"] is not DateOnly date) continue;
                present.Add((asin, market, date));
                AddRegionalUnits(totals, asin, date, row.N("units"));
            }
        }
        return new RegionalDemand(totals, present, regionMarkets.ToHashSet(StringComparer.Ordinal), emptyScopes, verifiedDays,
            periods.D30);
    }

    // Sellable days follow the existing weighted 3/7/14 demand definition of the Overview anomalies. The denominator is
    // the demand of every mapped marketplace of the same inventory region, never the selected shop's demand alone.
    public static BdStockEvidence StockEvidence(BdPeriods periods, ShopScope shop, string asin, decimal? available,
        string? asOf, RegionalDemand regional)
    {
        if (shop.Region is null)
        {
            var reason = shop.RegionState == "ambiguous" ? BdCodes.AmbiguousRegion : BdCodes.UnmappedRegion;
            return BdStockEvidence.Unavailable(null, shop.RegionState, [reason, BdCodes.MissingStock]);
        }
        var reasons = new SortedSet<string>(StringComparer.Ordinal);
        var markets = regional.Markets.OrderBy(market => market, StringComparer.Ordinal).ToArray();
        if (markets.Length == 0) reasons.Add(BdCodes.MissingSalesDays);
        if (available is null) reasons.Add(BdCodes.MissingStock);

        decimal? UnitsAt(DateOnly date)
        {
            if (markets.Length == 0) return null;
            // Only the loaded window can carry regional demand; any other day stays unknown instead of becoming zero.
            if (date < regional.Loaded.Start || date > regional.Loaded.End)
            {
                reasons.Add(BdCodes.MissingSalesDays);
                return null;
            }
            var present = markets.Any(market => regional.Present.Contains((asin, market, date)));
            var everyMarketKnown = markets.All(market => regional.Present.Contains((asin, market, date))
                                                        || regional.EmptyScopes.Contains((market, date)));
            // A verified complete all-market 072/asin publication of this account/day authorizes summing the actual
            // regional rows even when only some marketplaces published this ASIN. It is NOT evidence of this ASIN's
            // zero: like OverviewAnomalyQueries.RegionalDays, a whole ASIN day needs at least one real regional row of
            // THIS ASIN, and another ASIN's row can never prove this ASIN's day. Without the gate every mapped
            // marketplace must have its own row or its exact published-empty scope.
            if (!everyMarketKnown && !(present && regional.VerifiedDays.Contains(date)))
            {
                reasons.Add(BdCodes.MissingSalesDays);
                return null;
            }
            return regional.ByAsinDay.TryGetValue((asin, date), out var units) ? units : 0m;
        }

        decimal? Sum((DateOnly Start, DateOnly End) window)
        {
            decimal? total = 0m;
            for (var date = window.Start; date <= window.End; date = date.AddDays(1))
            {
                var units = UnitsAt(date);
                if (units is not { } value) total = null;
                else if (total is not null) total += value;
            }
            return total;
        }

        var daily14 = Sum(periods.D14);
        var daily7 = Sum(periods.D7);
        var daily3 = Sum((periods.EndDate.AddDays(-2), periods.EndDate));
        var units7 = Sum(periods.D7);
        var units14 = Sum(periods.D14);
        var units30 = Sum(periods.D30);
        var weighted = OverviewAnomalyEvaluation.WeightedDailyUnits(daily3, daily7, daily14);
        var (state, sellableDays) = OverviewAnomalyEvaluation.SellableDays(available, weighted);
        if (weighted is null) reasons.Add(BdCodes.MissingSalesValues);
        var denominator = markets.Length == 0 ? "unavailable"
            : daily14 is not null ? "complete" : daily7 is not null || units7 is not null ? "partial" : "unavailable";
        // The weighted score above keeps receiving the summed 3/7/14 window units; the named dailyUnits3/7/14 fields
        // are daily averages of those same sums.
        return new BdStockEvidence(shop.Region, shop.RegionState, available, available is null ? "missing" : "present",
            asOf, BdStockEvidence.Average(daily3, 3), BdStockEvidence.Average(daily7, 7),
            BdStockEvidence.Average(daily14, 14), weighted, sellableDays, state,
            units7, units14, units30, markets, denominator, Sorted(reasons));
    }

    // ---- stock and listing reads ----

    private sealed record StockFacts(IReadOnlyDictionary<(string Account, string Asin), BdInventoryPosition> Positions, DateTime? AsOf);

    private static async Task<StockFacts> ReadStock(WorkbenchDbContext db, ShopScope shop, IReadOnlyList<string> asins,
        CancellationToken ct)
    {
        var positions = new Dictionary<(string, string), BdInventoryPosition>();
        if (shop.Region is null || asins.Count == 0) return new StockFacts(positions, null);
        var rows = new List<BdInventoryRow>();
        foreach (var row in await Rows(db, StockSql, new Dictionary<string, object?>
                     { ["account"] = shop.SourceAccount, ["asins"] = asins.ToArray() }, ct))
        {
            if (row.S("source_account") is not { } account || row.S("asin") is not { } asin) continue;
            if (NormalizeRegion(row.S("region")) is not { } region || region != shop.Region) continue;
            if (row["batch_id"] is null || row["page_no"] is null || row["ordinal"] is null) continue;
            rows.Add(new BdInventoryRow(account, region, asin,
                Convert.ToInt64(row["batch_id"], CultureInfo.InvariantCulture),
                Convert.ToInt32(row["page_no"], CultureInfo.InvariantCulture),
                Convert.ToInt32(row["ordinal"], CultureInfo.InvariantCulture),
                row.N("available"), row.N("inbound"), row.N("reserved"),
                row.N("age_0_30"), row.N("age_31_60"), row.N("age_61_90"), row.N("age_91_180"), row.N("age_over_180"),
                row.S("product_name"), HttpImageUrl(row.S("image_url")), row["published_at"] as DateTime?));
        }
        foreach (var group in rows.GroupBy(row => row.Asin, StringComparer.Ordinal))
        {
            var position = BdInventoryAnalysis.Aggregate(group, shop.SourceAccount, shop.Region, group.Key);
            if (position is not null) positions[(shop.SourceAccount, group.Key)] = position;
        }
        return new StockFacts(positions, positions.Values.Select(p => p.AsOf).DefaultIfEmpty().Max());
    }

    private static async Task<DateTime?> ReadStockAsOf(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db, StockAsOfSql, new Dictionary<string, object?> { ["dataset"] = StockDataset }, ct);
        return rows.Count > 0 && rows[0]["stock_as_of"] is DateTime value ? value : null;
    }

    private sealed record ListingLabel(string? Title, string? ImageUrl);

    private static async Task<ListingLabel> ReadListing(WorkbenchDbContext db, ShopScope shop, string asin, CancellationToken ct)
    {
        var rows = await Rows(db, ListingSql, new Dictionary<string, object?>
            { ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["asin"] = asin }, ct);
        return rows.Count == 0 ? new ListingLabel(null, null)
            : new ListingLabel(Text(rows[0].S("title")), HttpImageUrl(rows[0].S("image_url")));
    }

    // ---- advertising reads ----

    // One campaign-grain row of one exact campaign identity and business day.
    private sealed record CampaignRow(string CampaignId, string AdType, string? Currency, string? CampaignName, BdAdFact Fact);
    private sealed record CampaignFacts(IReadOnlyList<CampaignRow> Rows, DateTime? PublishedAt);

    private static async Task<CampaignFacts> ReadCampaignGrain(WorkbenchDbContext db, ShopScope shop,
        (DateOnly Start, DateOnly End) window, string adType, string[] campaigns, CancellationToken ct)
    {
        var rows = new List<CampaignRow>();
        DateTime? published = null;
        foreach (var row in await Rows(db, CampaignGrainSql, new Dictionary<string, object?>
                 {
                     ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["adtype"] = adType,
                     ["campaigns"] = campaigns, ["start"] = window.Start, ["end"] = window.End
                 }, ct))
        {
            if (row["business_date"] is not DateOnly date || row.S("campaign_id") is not { } campaign) continue;
            // The ACTUAL published ad type is part of the campaign identity; a row without one is never turned into SP.
            if (Text(row.S("ad_type")) is not { } publishedAdType) continue;
            rows.Add(new CampaignRow(campaign, publishedAdType, Currency.Normalize(row.S("currency")),
                Text(row.S("campaign_name")),
                new BdAdFact(date, Currency.Normalize(row.S("currency")), Currency.Month(date),
                    row.N("impressions"), row.N("clicks"), row.N("ad_orders"), row.N("cost"), row.N("ad_sales"))));
            if (row["published_at"] is DateTime stamp && (published is null || stamp > published)) published = stamp;
        }
        return new CampaignFacts(rows, published);
    }

    // Coverage of one report level. The expected codes are the exact interfaces of the requested level, family and ad
    // type, and an interface that never published in the window is NOT dropped: it keeps the level explicitly unverified.
    private sealed record AdCoverageFacts(IReadOnlyList<string> Codes, IReadOnlyList<string> PublishedCodes,
        IReadOnlySet<(string Code, DateOnly Date)> Complete, DateTime? PublishedAt)
    {
        public IReadOnlyList<string> UnpublishedCodes =>
            Codes.Where(code => !PublishedCodes.Contains(code, StringComparer.Ordinal)).ToArray();
        public IReadOnlySet<DateOnly> CoveredDays => Complete.Select(entry => entry.Date).ToHashSet();
        public bool CompleteFor((DateOnly Start, DateOnly End) window)
        {
            if (Codes.Count == 0) return false;
            for (var date = window.Start; date <= window.End; date = date.AddDays(1))
                foreach (var code in Codes)
                    if (!Complete.Contains((code, date))) return false;
            return true;
        }
        // Reason codes of the interfaces that never published: a wholly missing expected interface is reported, not hidden.
        public IEnumerable<string> Reasons => UnpublishedCodes.Count == 0 ? [] : [BdCodes.PublicationNotVerified];
    }

    private static async Task<AdCoverageFacts> ReadAdCoverage(WorkbenchDbContext db, ShopScope shop,
        (DateOnly Start, DateOnly End) window, IReadOnlyList<string> codes, CancellationToken ct)
    {
        var complete = new HashSet<(string, DateOnly)>();
        var publishedCodes = new HashSet<string>(StringComparer.Ordinal);
        DateTime? published = null;
        foreach (var row in await Rows(db, AdCoverageSql, new Dictionary<string, object?>
                 {
                     ["codes"] = codes.ToArray(), ["account"] = shop.SourceAccount, ["market"] = shop.MarketId,
                     ["start"] = window.Start, ["end"] = window.End
                 }, ct))
        {
            if (row["projected_at"] is not DateTime stamp) continue;
            if (row.S("interface_code") is not { } code || row["business_date"] is not DateOnly date) continue;
            complete.Add((code, date));
            publishedCodes.Add(code);
            if (published is null || stamp > published) published = stamp;
        }
        return new AdCoverageFacts(codes, publishedCodes.OrderBy(code => code, StringComparer.Ordinal).ToArray(),
            complete, published);
    }

    private static async Task<IReadOnlyList<BdAdEvidence>> ReadProductEvidence(WorkbenchDbContext db, ShopScope shop,
        (DateOnly Start, DateOnly End) window, string adType, CancellationToken ct)
    {
        var evidence = new List<BdAdEvidence>();
        foreach (var row in await Rows(db, ProductEvidenceSql, new Dictionary<string, object?>
                 {
                     ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["adtype"] = adType,
                     ["start"] = window.Start, ["end"] = window.End
                 }, ct))
        {
            if (row.S("campaign_id") is not { } campaign || row.S("asin") is not { } asin) continue;
            if (Text(row.S("ad_type")) is not { } actualAdType) continue;
            evidence.Add(new BdAdEvidence(actualAdType, campaign, Text(row.S("group_id")), asin));
        }
        return evidence;
    }

    // One advertising fact row of the requested report level, keyed by its stable full identity.
    private sealed record AdFactRow(string Key, BdAdFact Fact, string ReportKind, string AdType, string CampaignId,
        string? GroupId, string? KeywordId, string? TargetId, string? SearchTerm, string? CampaignName, string? GroupName,
        string? KeywordText, string? Expression, string? MatchType, string? TargetingType, string? Currency);

    private static string[] LevelGrain(string level) => level switch
    {
        BdLevels.Campaign => ["campaign"],
        BdLevels.AdGroup => ["product"],
        BdLevels.Target => ["keyword", "target"],
        _ => ["search_keyword", "search_target"]
    };

    // The identity of one drilled row: ACTUAL ad type, campaign, ad group, target (keyword_id and target_id stay separate
    // namespaces) or search term. The same campaign/group ids under SP and SB are two identities, and search terms of the
    // two source families are never merged even when the normalized text is identical.
    private static string IdentityKey(BdRequest request, string reportKind, string adType, string campaignId, string? groupId,
        string? keywordId, string? targetId, string? searchTerm) => BdAdIdentity.Key(request.Level, request.SourceAccount,
        request.MarketId, adType, campaignId, groupId,
        request.Level is BdLevels.Target or BdLevels.SearchTerm ? BdAdIdentity.Family(reportKind) : null,
        BdAdIdentity.TargetId(reportKind, keywordId, targetId),
        request.Level == BdLevels.SearchTerm ? BdAdIdentity.NormalizeTerm(searchTerm) : null);

    private const string AdFactsSqlTemplate = """
        SELECT f.report_kind, f.ad_type, f.campaign_id, f.group_id, f.keyword_id, f.target_id, f.search_term,
               f.currency, f.business_date,
               (array_agg(f.campaign_name ORDER BY f.published_at DESC NULLS LAST))[1] AS campaign_name,
               (array_agg(f.group_name ORDER BY f.published_at DESC NULLS LAST))[1] AS group_name,
               (array_agg(f.keyword_text ORDER BY f.published_at DESC NULLS LAST))[1] AS keyword_text,
               (array_agg(f.expression ORDER BY f.published_at DESC NULLS LAST))[1] AS expression,
               (array_agg(f.match_type ORDER BY f.published_at DESC NULLS LAST))[1] AS match_type,
               (array_agg(f.targeting_type ORDER BY f.published_at DESC NULLS LAST))[1] AS targeting_type,
               CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
               CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
               CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
               CASE WHEN count(f.cost)=count(*) THEN sum(abs(f.cost)) END AS cost,
               CASE WHEN count(f.ad_sales)=count(*) THEN sum(f.ad_sales) END AS ad_sales
        FROM mart.reporting_ad_daily f
        WHERE f.report_kind=ANY(@kinds) AND f.source_account=@account AND f.market_id=@market
          AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
          AND (@campaign='' OR f.campaign_id=@campaign) AND (@grp='' OR f.group_id=@grp)
          AND (@family='' OR (@family='keyword' AND f.report_kind IN ('keyword','search_keyword'))
                        OR (@family='productTarget' AND f.report_kind IN ('target','search_target')))
          AND (@target='' OR (@family='keyword' AND f.keyword_id=@target)
                        OR (@family='productTarget' AND f.target_id=@target))
          -- The ASIN scope is applied BEFORE the row cap: only the exact associated campaign (campaign level) or the exact
          -- associated campaign+group (deeper levels) of the ACTUAL ad type may enter the read or the totals.
          AND (CASE WHEN @scopelevel='campaign'
                    THEN (f.ad_type||'|'||f.campaign_id) = ANY(@scope::text[])
                    ELSE f.group_id IS NOT NULL AND btrim(f.group_id) <> ''
                         AND (f.ad_type||'|'||f.campaign_id||'|'||f.group_id) = ANY(@scope::text[])
               END)
        GROUP BY f.report_kind, f.ad_type, f.campaign_id, f.group_id, f.keyword_id, f.target_id, f.search_term,
                 f.currency, f.business_date
        ORDER BY f.campaign_id, f.group_id, f.report_kind, f.keyword_id, f.target_id, f.search_term, f.business_date
        """;

    private sealed record AdFactRead(IReadOnlyList<AdFactRow> Facts, bool RowCapReached);

    private static async Task<AdFactRead> ReadAdFacts(WorkbenchDbContext db, ShopScope shop, BdPeriods periods,
        BdRequest request, BdAdScopeSet scope, CancellationToken ct, (DateOnly Start, DateOnly End)? window = null)
    {
        var kinds = LevelGrain(request.Level);
        // One row over the cap is requested so a truncated scope is detected instead of silently presented as a total.
        var cap = BusinessDiagnosticsContract.AdRowLimit;
        var scopeKeys = request.Level == BdLevels.Campaign ? scope.CampaignKeys() : scope.GroupKeys();
        var rows = await Rows(db, AdFactsSqlTemplate + "\n        LIMIT " + (cap + 1).ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, object?>
            {
                ["kinds"] = kinds, ["account"] = shop.SourceAccount, ["market"] = shop.MarketId,
                ["start"] = window?.Start ?? periods.D30.Start, ["end"] = window?.End ?? periods.D30.End,
                ["adtype"] = request.AdType, ["campaign"] = request.CampaignId, ["grp"] = request.AdGroupId,
                ["family"] = request.TargetFamily == BdFamilies.All ? "" : request.TargetFamily,
                ["target"] = request.TargetId,
                ["scopelevel"] = request.Level == BdLevels.Campaign ? "campaign" : "group",
                ["scope"] = scopeKeys
            }, ct);
        if (BusinessDiagnosticsContract.RowCapExceeded(rows.Count)) return new AdFactRead([], true);
        var facts = new List<AdFactRow>(rows.Count);
        foreach (var row in rows)
        {
            if (row.S("report_kind") is not { } reportKind || row.S("campaign_id") is not { } campaign
                || row["business_date"] is not DateOnly date) continue;
            var groupId = Text(row.S("group_id"));
            var keywordId = row.S("keyword_id");
            var targetId = row.S("target_id");
            var searchTerm = row.S("search_term");
            // The published mart always types ad_type; a row without it is not attributed to an invented SP identity.
            if (Text(row.S("ad_type")) is not { } adType) continue;
            // The SQL already restricts the scope; this second pass keeps the exact same helper authoritative in memory.
            var allowed = request.Level == BdLevels.Campaign
                ? scope.AllowsCampaign(adType, campaign)
                : scope.AllowsGroup(adType, campaign, groupId);
            if (!allowed) continue;
            facts.Add(new AdFactRow(
                IdentityKey(request, reportKind, adType, campaign, groupId, keywordId, targetId, searchTerm),
                new BdAdFact(date, Currency.Normalize(row.S("currency")), Currency.Month(date), row.N("impressions"),
                    row.N("clicks"), row.N("ad_orders"), row.N("cost"), row.N("ad_sales")),
                reportKind, adType, campaign, groupId, keywordId, targetId, searchTerm,
                Text(row.S("campaign_name")), Text(row.S("group_name")), Text(row.S("keyword_text")),
                Text(row.S("expression")), Text(row.S("match_type")), Text(row.S("targeting_type")),
                Currency.Normalize(row.S("currency"))));
        }
        return new AdFactRead(facts, false);
    }

    // The currency of one identity is only asserted when its published rows really carry a single source currency; a merged
    // multi-currency identity reports no code instead of labelling the values of the first row.
    private static string? SingleCurrency(IEnumerable<AdFactRow> rows) =>
        rows.Select(row => Currency.Normalize(row.Currency)).Where(code => code is not null)
            .Distinct(StringComparer.Ordinal).ToArray() is [var only] ? only : null;

    private static BdAdIdentityDto AdIdentityDto(string level, string account, string market, AdFactRow row, string? currency)
    {
        var family = level is BdLevels.Target or BdLevels.SearchTerm ? BdAdIdentity.Family(row.ReportKind) : null;
        var targetId = level is BdLevels.Target or BdLevels.SearchTerm
            ? BdAdIdentity.TargetId(row.ReportKind, row.KeywordId, row.TargetId) : null;
        return new BdAdIdentityDto(level, row.Key, account, market, row.AdType, row.CampaignId,
            level is BdLevels.AdGroup or BdLevels.Target or BdLevels.SearchTerm ? row.GroupId : null,
            family, family == BdFamilies.ProductTarget ? targetId : null, family == BdFamilies.Keyword ? targetId : null,
            level == BdLevels.SearchTerm ? row.SearchTerm : null,
            level == BdLevels.SearchTerm ? BdAdIdentity.NormalizeTerm(row.SearchTerm) : null,
            row.ReportKind, currency);
    }

    private static BdAdLabelsDto AdLabelsDto(AdFactRow row) => new(row.CampaignName, row.GroupName,
        BdAdIdentity.Text(row.ReportKind, row.KeywordText, row.Expression), row.MatchType,
        row.TargetingType, TargetOrigin(row.ReportKind, row.TargetingType), row.SearchTerm);

    private static string? TargetOrigin(string reportKind, string? targetingType) =>
        BdAdIdentity.Family(reportKind) == BdFamilies.Keyword ? "manual"
        : targetingType?.ToLowerInvariant() is "auto" or "automatic" ? "automatic" : "manual";

    private static BdDrillDto? NextDrill(BdRequest request, AdFactRow row) => request.Level switch
    {
        BdLevels.Campaign => Drill.Advertising(request.Asin, BdLevels.AdGroup, row.CampaignId, null, adType: row.AdType),
        BdLevels.AdGroup => Drill.Advertising(request.Asin, BdLevels.Target, row.CampaignId, row.GroupId, adType: row.AdType),
        BdLevels.Target => Drill.Advertising(request.Asin, BdLevels.SearchTerm, row.CampaignId, row.GroupId,
            BdAdIdentity.Family(row.ReportKind), BdAdIdentity.TargetId(row.ReportKind, row.KeywordId, row.TargetId), row.AdType),
        _ => null
    };

    // The association of one child identity with the selected ASIN: the product report of the exact campaign at campaign
    // level, and only the exact ad group at every deeper level, always inside the ACTUAL ad type. A group that advertises
    // several ASINs is shared context; its spend is never allocated to one ASIN.
    private static BdAssociationDto Association(IReadOnlyList<BdAdEvidence> product, BdRequest request, AdFactRow row)
    {
        var related = product
            .Where(entry => entry.AdType == row.AdType && entry.CampaignId == row.CampaignId
                            && (request.Level == BdLevels.Campaign
                                || entry.GroupId is { } group && group == row.GroupId))
            .Select(entry => entry.Asin ?? "").ToArray();
        return BdEvaluate.Association(related, request.Asin);
    }

    // The parent block always carries enough identity to re-request the same level without guessing a display name.
    private static BdAdParentDto ParentIdentity(ShopScope shop, BdRequest request, IReadOnlyList<AdFactRow> facts,
        IReadOnlyList<BdAdEvidence> product, BdCoverageDto coverage)
    {
        var first = facts.Count > 0 ? facts[0] : null;
        var parentLevel = request.Level switch
        {
            BdLevels.Campaign => "shop", BdLevels.AdGroup => BdLevels.Campaign,
            BdLevels.Target => BdLevels.AdGroup, _ => BdLevels.Target
        };
        // The parent identity carries the ACTUAL ad type of the drilled rows; only the shop root has no ad type at all.
        var actualAdType = parentLevel == "shop" ? "all" : first?.AdType ?? request.AdType;
        var family = request.Level == BdLevels.SearchTerm ? request.TargetFamily : null;
        var withTarget = parentLevel == BdLevels.Target;
        var parentCurrency = SingleCurrency(facts);
        var identity = new BdAdIdentityDto(parentLevel,
            BdAdIdentity.Key(parentLevel, shop.SourceAccount, shop.MarketId,
                parentLevel == "shop" ? null : actualAdType,
                parentLevel == "shop" ? null : request.CampaignId,
                parentLevel is BdLevels.AdGroup or BdLevels.Target ? request.AdGroupId : null,
                withTarget ? family : null,
                withTarget && family == BdFamilies.ProductTarget ? request.TargetId : null,
                withTarget && family == BdFamilies.Keyword ? request.TargetId : null,
                null, null, first?.ReportKind, parentCurrency),
            shop.SourceAccount, shop.MarketId, actualAdType,
            parentLevel == "shop" ? null : request.CampaignId,
            parentLevel is BdLevels.AdGroup or BdLevels.Target ? request.AdGroupId : null,
            withTarget ? family : null,
            withTarget && family == BdFamilies.ProductTarget ? request.TargetId : null,
            withTarget && family == BdFamilies.Keyword ? request.TargetId : null,
            null, null, first?.ReportKind, parentCurrency);
        var labels = first is null
            ? new BdAdLabelsDto(null, null, null, null, null, null, null)
            : AdLabelsDto(first);
        var related = product.Where(entry => parentLevel switch
            {
                "shop" => true,
                BdLevels.Campaign => entry.AdType == actualAdType && entry.CampaignId == request.CampaignId,
                _ => entry.AdType == actualAdType && entry.CampaignId == request.CampaignId
                     && entry.GroupId == request.AdGroupId
            })
            .Select(entry => entry.Asin ?? "").ToArray();
        return new BdAdParentDto(parentLevel, identity, labels, BdEvaluate.Association(related, request.Asin), coverage,
            parentLevel == "shop"
                ? "The selected shop is the root of every drill; its children are the campaigns of the exact source account and marketplace that advertise the selected ASIN."
                : "The parent identity above is enough to re-request this level without guessing a display name; its ad type is the actual published ad type of the drilled rows.");
    }

    // Campaign roots of one ASIN: the exact (campaign, actual ad type) identities whose product report advertises it. A
    // multi-ASIN campaign or ad group is shared context; its spend is never allocated to this ASIN. The product-report
    // evidence is passed in: the ASIN detail already read exactly this account/marketplace/window cohort inside the same
    // repeatable-read snapshot, so re-reading it here would be the same rows a second time.
    private static async Task<IReadOnlyList<BdCampaignRootDto>> ReadCampaignRoots(WorkbenchDbContext db, ShopScope shop,
        BdPeriods periods, string asin, BdMoneyContext money, IReadOnlyList<BdAdEvidence> product, CancellationToken ct)
    {
        var scope = BdAdScope.Of(product, asin);
        if (scope.CampaignCount == 0) return [];
        // Only the associated campaigns are read from the campaign grain, never the whole shop.
        var grain = await ReadCampaignGrain(db, shop, periods.Load, "all",
            scope.CampaignEntries.Select(entry => entry.Campaign).Distinct(StringComparer.Ordinal).ToArray(), ct);
        var coverage = new Dictionary<string, AdCoverageFacts>(StringComparer.Ordinal);
        var roots = new List<BdCampaignRootDto>();
        foreach (var (adType, campaign) in scope.CampaignEntries)
        {
            if (!coverage.TryGetValue(adType, out var coverageFacts))
                coverage[adType] = coverageFacts = await ReadAdCoverage(db, shop, periods.Load,
                    BdInterfaces.Codes(BdLevels.Campaign, BdFamilies.All, adType), ct);
            var rows = grain.Rows.Where(row => row.CampaignId == campaign && row.AdType == adType).ToArray();
            var campaignRows = rows.Where(row => row.Fact.Date >= periods.D7.Start && row.Fact.Date <= periods.D7.End)
                .Select(row => row.Fact).ToArray();
            var window = BdEvaluate.AdWindow(periods.D7, campaignRows, money, coverageFacts.CompleteFor(periods.D7));
            var evidence = product.Where(entry => entry.CampaignId == campaign && entry.AdType == adType).ToArray();
            var asins = evidence.Select(entry => entry.Asin ?? "").ToArray();
            var groups = evidence.Select(entry => entry.GroupId).Where(group => !string.IsNullOrWhiteSpace(group))
                .Distinct(StringComparer.Ordinal).Count();
            // A single source currency is asserted; a campaign whose rows span several currencies reports no code.
            var currencies = campaignRows.Select(fact => Currency.Normalize(fact.Currency)).Distinct(StringComparer.Ordinal).ToArray();
            var label = rows.FirstOrDefault();
            roots.Add(new BdCampaignRootDto(campaign, adType, label?.CampaignName,
                currencies.Length == 1 ? currencies[0] : null,
                BdEvaluate.Association(asins, asin), groups,
                window.Metrics.AdSpend, window.Metrics.Clicks, window.Metrics.AdOrders, window.Metrics.Impressions,
                window.Metrics.Ratios.Ctr, window.Metrics.Ratios.Cvr, window.Metrics.Coverage,
                BdNotes.ReportsNotAdditive,
                Drill.Advertising(asin, BdLevels.AdGroup, campaign, null, adType: adType)));
        }
        return roots;
    }

    // ---- dashboard ----

    private static async Task<IResult> Dashboard(string? sourceAccount, string? marketId, string? endDate,
        string? displayCurrency, WorkbenchDbContext db, CancellationToken ct)
    {
        var businessDate = BusinessDiagnosticsContract.BusinessDate();
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency, businessDate,
                out var request, out var detail)) return Invalid(detail);
        var periods = BdPeriods.Ending(request.EndDate);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop))
            return NotFound($"No published shop exists for sourceAccount '{request.SourceAccount}' and marketId '{request.MarketId}'.");

        var facts = await ReadSales(db, shop, periods.Load, ct);
        var byAsin = facts.ByAsin;
        var regionMarkets = shops.Values
            .Where(candidate => candidate.SourceAccount == shop.SourceAccount && shop.Region is not null
                                && candidate.Region == shop.Region)
            .Select(candidate => candidate.MarketId).Distinct(StringComparer.Ordinal)
            .OrderBy(market => market, StringComparer.Ordinal).ToArray();
        var cohortAll = byAsin.Keys.OrderBy(asin => asin, StringComparer.Ordinal).ToArray();
        var cohort = cohortAll.Take(BusinessDiagnosticsContract.MaxCohort).ToArray();
        var truncated = cohortAll.Length > cohort.Length;
        var regional = await ReadRegionalUnits(db, shop, periods, cohort, regionMarkets, facts.EmptyScopes,
            facts.VerifiedDays, ct);
        var stock = await ReadStock(db, shop, cohort, ct);
        var stockAsOf = await ReadStockAsOf(db, ct);
        var campaign = await ReadCampaignGrain(db, shop, periods.Load, "all", [], ct);
        var adCoverage = await ReadAdCoverage(db, shop, periods.Load, BdInterfaces.CampaignAll, ct);
        var money = await MoneyContext(db, shop, request.DisplayCurrency, periods, ct);
        var shopFacts = ShopDayFacts(facts, shop);

        var yesterdayTotals = BdTotals.FromSales(shopFacts.Where(fact => fact.Date == periods.EndDate), money.Context);
        var yesterday = BdEvaluate.SalesWindow((periods.EndDate, periods.EndDate), shopFacts, money.Context,
            BdEvaluate.PublicationComplete(facts.VerifiedDays, (periods.EndDate, periods.EndDate)));
        // Both comparison sides take their ad fields from the campaign grain, so no KPI ad delta subtracts one provenance
        // from another; the sales fields keep the 072 ASIN identity.
        var campaignFacts = campaign.Rows.Select(row => row.Fact).ToArray();
        var comparisonCurrent = BdEvaluate.WithCampaignAds(yesterdayTotals,
            BdTotals.FromAds(campaignFacts.Where(fact => fact.Date == periods.EndDate), money.Context));
        var comparisons = new BdComparisonsDto(
            BdEvaluate.AdComparison(periods.PreviousDay, shopFacts, campaignFacts, money.Context,
                BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.PreviousDay),
                adCoverage.CompleteFor(periods.PreviousDay), comparisonCurrent),
            BdEvaluate.AdComparison(periods.PreviousWeekSameDay, shopFacts, campaignFacts, money.Context,
                BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.PreviousWeekSameDay),
                adCoverage.CompleteFor(periods.PreviousWeekSameDay), comparisonCurrent));

        var candidates = new List<BdEvaluate.AsinCandidate>(cohort.Length);
        foreach (var asin in cohort)
        {
            var asinFacts = byAsin[asin];
            var position = stock.Positions.GetValueOrDefault((shop.SourceAccount, asin));
            var evidence = StockEvidence(periods, shop, asin, position?.Available, BdText.TimestampOrNull(position?.AsOf), regional);
            var findings = BdEvaluate.Findings(periods, asin, asinFacts, money.Context, evidence,
                BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Recent7), null, facts.VerifiedDays);
            var recent = BdTotals.FromSales(asinFacts.Where(fact => fact.Date >= periods.Recent7.Start && fact.Date <= periods.Recent7.End),
                money.Context);
            candidates.Add(new BdEvaluate.AsinCandidate(asin, position?.Title, position?.ImageUrl, findings, recent, evidence,
                Sorted(recent.Reasons.Concat(evidence.ReasonCodes))));
        }
        var (ranking, summary) = BdEvaluate.Rank(candidates);
        // The cohort cap is real: the ranking only assessed the capped ASINs, and every unprocessed ASIN is counted as
        // unassessable instead of being silently dropped or invented.
        var unprocessed = cohortAll.Length - cohort.Length;
        if (truncated)
        {
            ranking = ranking with
            {
                TotalUnassessable = ranking.TotalUnassessable + unprocessed,
                Truncated = true,
                RankingNote = ranking.RankingNote +
                    $" {unprocessed} ASINs beyond the cap were not assessed and are counted as unassessable."
            };
            summary = summary with
            {
                UnassessableAsins = summary.UnassessableAsins + unprocessed,
                ReasonCodes = Sorted(summary.ReasonCodes.Append(BdCodes.CohortTruncated))
            };
        }

        var coverage = BdEvaluate.Coverage(periods.Load, facts.PresentDays,
            BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Load),
            BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Load) ? [] : [BdCodes.PublicationNotVerified]);
        var completeness = coverage.State switch
        {
            "complete" => "complete", "unavailable" => "unavailable", _ => "partial"
        };
        var warnings = new List<string>();
        if (truncated)
            warnings.Add($"Only the first {cohort.Length} ASINs of this shop were assessed ({cohortAll.Length} have published rows in the loaded window); the ranking is not exhaustive.");
        if (coverage.State != "complete")
            warnings.Add("The 30-day window is not fully covered by verified publications; absent days stay empty instead of zero.");
        if (money.NoRatesReason is not null) warnings.Add(money.NoRatesReason);
        var campaignYesterday = campaign.Rows.Where(row => row.Fact.Date == periods.EndDate).Select(row => row.Fact).ToArray();
        await tx.CommitAsync(ct);
        return Results.Ok(new BdDashboardResponse(
            Echo("dashboard", request, shop, businessDate, null, null), BdText.Now(DateTime.UtcNow),
            BdText.Date(businessDate), BdText.Date(periods.EndDate), Sources,
            new BdPublicationDto(BdText.TimestampOrNull(facts.PublishedAt), BdText.TimestampOrNull(campaign.PublishedAt),
                BdText.TimestampOrNull(stockAsOf),
                "Source publication times are per grain and are not the selected endDate."),
            Windows(periods), yesterday, comparisons,
            BdEvaluate.Trend(periods, shopFacts, campaign.Rows.Select(row => row.Fact).ToArray(), money.Context),
            new BdAdContextDto(
                BdEvaluate.AdWindow((periods.EndDate, periods.EndDate), campaignYesterday, money.Context,
                    adCoverage.CompleteFor((periods.EndDate, periods.EndDate))),
                new BdWindowMetricsDto(BdEvaluate.Window((periods.EndDate, periods.EndDate)),
                    BdEvaluate.Metrics(yesterdayTotals, BdEvaluate.Coverage((periods.EndDate, periods.EndDate),
                        shopFacts.Where(fact => fact.Date == periods.EndDate).Select(fact => fact.Date),
                        BdEvaluate.PublicationComplete(facts.VerifiedDays, (periods.EndDate, periods.EndDate)),
                        yesterdayTotals.Reasons), BdProvenance.SalesAsin)),
                "The store KPI advertising total comes from the campaign report grain and the dashboard comparisons take their ad fields from that same grain; the second block is the 072 ASIN ad context. They are two different provenances and are never added."),
            BdEvaluate.Bridge((periods.EndDate, periods.EndDate), periods.PreviousDay, shopFacts, money.Context),
            summary, ranking, coverage, completeness, money.Block(), warnings, BdNotes.Ai));
    }

    // ---- ASIN detail ----

    private static async Task<IResult> AsinDetail(string? sourceAccount, string? marketId, string? asin, string? endDate,
        string? displayCurrency, WorkbenchDbContext db, CancellationToken ct)
    {
        var businessDate = BusinessDiagnosticsContract.BusinessDate();
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency, businessDate,
                out var request, out var detail)) return Invalid(detail);
        if (!BusinessDiagnosticsContract.TryAsin(ref request, asin, out detail)) return Invalid(detail);
        var periods = BdPeriods.Ending(request.EndDate);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop))
            return NotFound($"No published shop exists for sourceAccount '{request.SourceAccount}' and marketId '{request.MarketId}'.");

        var facts = await ReadSales(db, shop, periods.Load, ct);
        var asinFacts = facts.ByAsin.GetValueOrDefault(request.Asin);
        var regionMarkets = shops.Values
            .Where(candidate => candidate.SourceAccount == shop.SourceAccount && shop.Region is not null
                                && candidate.Region == shop.Region)
            .Select(candidate => candidate.MarketId).Distinct(StringComparer.Ordinal)
            .OrderBy(market => market, StringComparer.Ordinal).ToArray();
        var stock = await ReadStock(db, shop, [request.Asin], ct);
        var listing = await ReadListing(db, shop, request.Asin, ct);
        var position = stock.Positions.GetValueOrDefault((shop.SourceAccount, request.Asin));
        var regional = await ReadRegionalUnits(db, shop, periods, [request.Asin], regionMarkets, facts.EmptyScopes,
            facts.VerifiedDays, ct);
        var evidence = StockEvidence(periods, shop, request.Asin, position?.Available, BdText.TimestampOrNull(position?.AsOf), regional);
        var money = await MoneyContext(db, shop, request.DisplayCurrency, periods, ct);
        // One product-report read for the whole request: the campaign roots and the association evidence below are the
        // same account/marketplace/ad-type/window cohort, so it is read once inside this snapshot and reused.
        var product = await ReadProductEvidence(db, shop, periods.Load, "all", ct);
        var campaignRoots = await ReadCampaignRoots(db, shop, periods, request.Asin, money.Context, product, ct);
        var campaign = await ReadCampaignGrain(db, shop, periods.Load, "all", [], ct);

        if (asinFacts is null && position is null && campaignRoots.Count == 0)
            return NotFound($"ASIN '{request.Asin}' has no published sales, stock or advertising evidence in sourceAccount '{request.SourceAccount}' and market '{request.MarketId}'.");

        var series = asinFacts ?? [];
        var relatedGroups = product.Where(entry => entry.Asin == request.Asin)
            .Select(entry => (entry.AdType, entry.CampaignId, entry.GroupId)).ToHashSet();
        var association = campaignRoots.Count == 0 ? null
            : BdEvaluate.Association(product
                .Where(entry => relatedGroups.Contains((entry.AdType, entry.CampaignId, entry.GroupId)))
                .Select(entry => entry.Asin ?? "").ToArray(), request.Asin);
        var yesterdayTotals = BdTotals.FromSales(series.Where(fact => fact.Date == periods.EndDate), money.Context);
        var segments = new Dictionary<string, BdWindowMetricsDto>(StringComparer.Ordinal);
        foreach (var code in BdSegments.All)
            segments[code] = BdEvaluate.SalesWindow(periods.SegmentWindow(code), series, money.Context,
                BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.SegmentWindow(code)));
        var asinTrend = BdEvaluate.Trend(periods, window => (
                BdTotals.FromSales(series.Where(fact => fact.Date >= window.Start && fact.Date <= window.End), money.Context),
                BdEvaluate.Coverage(window, series.Where(fact => fact.Date >= window.Start && fact.Date <= window.End).Select(fact => fact.Date),
                    BdEvaluate.PublicationComplete(facts.VerifiedDays, window), [])),
            BdEvaluate.ProfitSegmentState,
            "Profit classification compares two disjoint seven-day segments of this ASIN; the third segment is context only.",
            BdProvenance.SalesAsin);
        var coverage = BdEvaluate.Coverage(periods.Load, series.Select(fact => fact.Date),
            BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Load),
            BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Load) ? [] : [BdCodes.PublicationNotVerified]);
        var completeness = coverage.State switch
        {
            "complete" => "complete", "unavailable" => "unavailable", _ => "partial"
        };
        var warnings = new List<string>();
        if (coverage.State != "complete")
            warnings.Add("The 30-day window of this ASIN is not fully covered by verified publications; absent days stay empty instead of zero.");
        if (money.NoRatesReason is not null) warnings.Add(money.NoRatesReason);
        var title = position?.Title ?? listing.Title;
        var image = position?.ImageUrl ?? listing.ImageUrl;
        await tx.CommitAsync(ct);
        return Results.Ok(new BdAsinResponse(
            Echo("asin", request, shop, businessDate, request.Asin, null), BdText.Now(DateTime.UtcNow),
            BdText.Date(businessDate), BdText.Date(periods.EndDate), Sources,
            new BdPublicationDto(BdText.TimestampOrNull(facts.PublishedAt), BdText.TimestampOrNull(campaign.PublishedAt),
                BdText.TimestampOrNull(position?.AsOf), "Source publication times are per grain and are not the selected endDate."),
            new BdAsinIdentityDto(shop.SourceAccount, shop.MarketId, request.Asin, title, image,
                image is null ? "missing" : "present", shop.Region, shop.RegionState, shop.Dto),
            Windows(periods),
            BdEvaluate.Trend(periods, series, campaign.Rows.Select(row => row.Fact).ToArray(), money.Context),
            new BdAsinPerformanceDto(
                BdEvaluate.SalesWindow(periods.D7, series, money.Context, BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.D7)),
                BdEvaluate.SalesWindow(periods.D14, series, money.Context, BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.D14)),
                BdEvaluate.SalesWindow(periods.D30, series, money.Context, BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.D30)),
                segments,
                new BdComparisonsDto(
                    BdEvaluate.Comparison(periods.PreviousDay, series, money.Context,
                        BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.PreviousDay), yesterdayTotals),
                    BdEvaluate.Comparison(periods.PreviousWeekSameDay, series, money.Context,
                        BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.PreviousWeekSameDay), yesterdayTotals))),
            BdEvaluate.Findings(periods, request.Asin, series, money.Context, evidence,
                BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.Recent7), association, facts.VerifiedDays),
            BdEvaluate.Bridge(periods.Recent7, periods.Previous7, series, money.Context),
            BdEvaluate.Stock(periods, shop.SourceAccount, shop.MarketId, request.Asin, evidence, position),
            new BdAsinAdvertisingDto(
                new BdWindowMetricsDto(BdEvaluate.Window(periods.D7),
                    BdEvaluate.Metrics(BdTotals.FromSales(series.Where(fact => fact.Date >= periods.D7.Start && fact.Date <= periods.D7.End), money.Context),
                        BdEvaluate.Coverage(periods.D7, series.Where(fact => fact.Date >= periods.D7.Start && fact.Date <= periods.D7.End).Select(fact => fact.Date),
                            BdEvaluate.PublicationComplete(facts.VerifiedDays, periods.D7), []), BdProvenance.SalesAsin)),
                segments, asinTrend, campaignRoots, BdProvenance.SalesAsin,
                "ASIN advertising context comes from the 072 ASIN ad columns. The campaign roots are drill entry points of the advertising report grain and are never summed into the ASIN figures."),
            coverage, completeness, money.Block(), warnings, BdNotes.Ai,
            BdProfitAnalysis.Evaluate(periods, request.Asin, series, money.Context, facts.VerifiedDays)));
    }

    // ---- advertising drill ----

    private static async Task<IResult> Advertising(string? sourceAccount, string? marketId, string? asin, string? endDate,
        string? displayCurrency, string? level, string? adType, string? campaignId, string? adGroupId, string? targetFamily,
        string? targetId, string? page, string? pageSize, WorkbenchDbContext db, CancellationToken ct)
    {
        var businessDate = BusinessDiagnosticsContract.BusinessDate();
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency, businessDate,
                out var request, out var detail)) return Invalid(detail);
        if (!BusinessDiagnosticsContract.TryAdvertising(ref request, asin, level, adType, campaignId, adGroupId,
                targetFamily, targetId, page, pageSize, out detail)) return Invalid(detail);
        var periods = BdPeriods.Ending(request.EndDate);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop))
            return NotFound($"No published shop exists for sourceAccount '{request.SourceAccount}' and marketId '{request.MarketId}'.");

        // The exact interfaces of this level, target family and ad type: an SP request is never judged by a missing SB
        // interface, and a level without any published interface for that ad type is refused instead of guessed.
        var codes = BdInterfaces.Codes(request.Level, request.TargetFamily, request.AdType);
        if (codes.Length == 0)
            return Unavailable($"level={request.Level} with targetFamily={request.TargetFamily} has no published report interface for adType={request.AdType}.",
                [BdCodes.NoPublishedScope]);
        var coverageRows = await ReadAdCoverage(db, shop, periods.Load, codes, ct);
        if (coverageRows.CoveredDays.Count == 0)
            return Unavailable($"No published {string.Join("/", codes)} coverage exists for this marketplace in the loaded 30-day window.",
                [BdCodes.NoPublishedScope]);

        // The ASIN scope is derived from the product-report evidence of this exact account, marketplace, actual ad types
        // and window before any row cap, grouping, total or pagination: unrelated campaigns and unrelated groups never enter.
        var product = await ReadProductEvidence(db, shop, periods.Load, request.AdType, ct);
        var scope = BdAdScope.Of(product, request.Asin);
        if (scope.CampaignCount == 0)
            return NotFound($"ASIN '{request.Asin}' has no published product-report advertising evidence in the loaded 30-day window, so no advertising scope exists for it.");
        if (request.CampaignId.Length > 0 && !scope.HasCampaign(request.CampaignId))
            return NotFound($"Campaign '{request.CampaignId}' does not advertise ASIN '{request.Asin}' in the loaded 30-day window.");
        if (request.AdGroupId.Length > 0 && !scope.HasGroup(request.CampaignId, request.AdGroupId))
            return NotFound($"Ad group '{request.AdGroupId}' of campaign '{request.CampaignId}' does not advertise ASIN '{request.Asin}' in the loaded 30-day window.");

        var read = await ReadAdFacts(db, shop, periods, request, scope, ct);
        if (read.RowCapReached)
            return Unavailable($"The {request.Level} advertising facts of this ASIN scope exceed the {BusinessDiagnosticsContract.AdRowLimit}-row read cap, so no partial window, total or page is presented.",
                [BdCodes.RowCap]);
        var facts = read.Facts;
        var money = await MoneyContext(db, shop, request.DisplayCurrency, periods, ct);
        var parentCoverage = BdEvaluate.Coverage(periods.D30, facts.Select(fact => fact.Fact.Date),
            coverageRows.CompleteFor(periods.D30), coverageRows.Reasons);
        var parent = ParentIdentity(shop, request, facts, product, parentCoverage);
        // A deeper level without any published child of the supplied parent identity is a real "not found", never an
        // empty success that hides a wrong parent id. The campaign level is the root of the drill, so an empty campaign
        // list with real coverage is a legitimate (empty) answer.
        if (facts.Count == 0 && request.Level != BdLevels.Campaign)
            return NotFound($"No published {request.Level} rows exist for the supplied parent identity of ASIN '{request.Asin}' in the loaded 30-day window.");


        var children = facts.GroupBy(fact => fact.Key, StringComparer.Ordinal).Select(group =>
        {
            var rows = group.ToArray();
            var first = rows[0];
            var dayFacts = rows.Select(row => row.Fact).ToArray();
            var segments = new Dictionary<string, BdWindowMetricsDto>(StringComparer.Ordinal);
            foreach (var code in BdSegments.All)
                segments[code] = BdEvaluate.AdWindow(periods.SegmentWindow(code), dayFacts, money.Context,
                    coverageRows.CompleteFor(periods.SegmentWindow(code)));
            var trend = BdEvaluate.Trend(periods,
                window => (BdTotals.FromAds(dayFacts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End), money.Context),
                    BdEvaluate.Coverage(window, dayFacts.Where(fact => fact.Date >= window.Start && fact.Date <= window.End).Select(fact => fact.Date),
                        coverageRows.CompleteFor(window), [])),
                BdEvaluate.AdSegmentState,
                "Advertising classification compares two disjoint seven-day segments of this exact report identity.",
                request.Level switch
                {
                    BdLevels.Campaign => BdProvenance.AdsCampaign, BdLevels.AdGroup => BdProvenance.AdsProduct,
                    BdLevels.Target => BdProvenance.AdsTarget, _ => BdProvenance.AdsSearchTerm
                });
            return new BdAdChildDto(
                AdIdentityDto(request.Level, shop.SourceAccount, shop.MarketId, first, SingleCurrency(rows)),
                AdLabelsDto(first),
                new BdAdMetricsDto(
                    BdEvaluate.AdWindow(periods.D7, dayFacts, money.Context, coverageRows.CompleteFor(periods.D7)),
                    BdEvaluate.AdWindow(periods.D14, dayFacts, money.Context, coverageRows.CompleteFor(periods.D14)),
                    BdEvaluate.AdWindow(periods.D30, dayFacts, money.Context, coverageRows.CompleteFor(periods.D30)),
                    segments),
                trend, Association(product, request, first),
                BdEvaluate.Coverage(periods.D30, dayFacts.Select(fact => fact.Date), coverageRows.CompleteFor(periods.D30), []),
                NextDrill(request, first));
        })
        .OrderByDescending(child => MetricValue(child.Metrics.D30.Metrics.AdSpend))
        .ThenBy(child => child.Identity.Key, StringComparer.Ordinal)
        .ToArray();
        var pageChildren = children.Skip((request.Page - 1) * request.PageSize).Take(request.PageSize).ToArray();
        var allFacts = facts.Select(fact => fact.Fact).ToArray();
        var warnings = new List<string>();
        if (money.NoRatesReason is not null) warnings.Add(money.NoRatesReason);
        await tx.CommitAsync(ct);
        return Results.Ok(new BdAdvertisingResponse(
            Echo("advertising", request, shop, businessDate, request.Asin, request.Level), BdText.Now(DateTime.UtcNow),
            BdText.Date(businessDate), BdText.Date(periods.EndDate), Sources,
            new BdPublicationDto(null, BdText.TimestampOrNull(coverageRows.PublishedAt), null,
                "Advertising publication time is the latest projected coverage stamp of the loaded window."),
            parent, pageChildren, request.Page, request.PageSize, children.Length, pageChildren.Length,
            new BdAdTotalsDto(
                BdEvaluate.AdWindow(periods.D7, allFacts, money.Context, coverageRows.CompleteFor(periods.D7)),
                BdEvaluate.AdWindow(periods.D14, allFacts, money.Context, coverageRows.CompleteFor(periods.D14)),
                BdEvaluate.AdWindow(periods.D30, allFacts, money.Context, coverageRows.CompleteFor(periods.D30)),
                false,
                "These totals sum the children of this single report level that advertise the selected ASIN only; campaign, ad group, target and search-term grains are not additive across levels and a multi-ASIN group is shared context whose spend is never allocated to one ASIN."),
            parentCoverage,
            parentCoverage.State switch { "complete" => "complete", "unavailable" => "unavailable", _ => "partial" },
            money.Block(), warnings, BdNotes.Ai));
    }

    private static decimal? MetricValue(string? text) =>
        decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var value) ? value : null;
}
