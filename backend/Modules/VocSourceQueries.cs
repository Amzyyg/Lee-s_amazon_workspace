using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public sealed class VocSourceQueries(WorkbenchDbContext db)
{
    private const int PageSize = 100;
    private const int MatureDays = 60;
    private static readonly string[] EuropeanMarkets = ["DE", "FR", "IT", "ES", "NL", "BE", "SE", "PL", "IE", "UK"];
    private static readonly Regex PrivateText = new(
        """
        \b[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b
        |\b(?:https?://|www\.)[^\s<>]+
        |\b(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|info|biz|io|shop|online|eu|de|fr|es|it|nl|be|pl|se|tr|uk|ie|at|ch|dk|no|fi|pt|cz|ca|us|au|jp|cn|in)(?::\d+)?(?:/[^\s<>]*)?(?![\w@-]|\.[a-z0-9])
        |(?<!\d)\d{3}[-\u2010-\u2015 ]?\d{7}[-\u2010-\u2015 ]?\d{7}(?!\d)
        |(?<!\w)(?:\+|00)?(?:\(?\d\)?[ .()/\-\u2010-\u2015]*){6,}\d(?!\w)
        """, RegexOptions.IgnoreCase | RegexOptions.IgnorePatternWhitespace | RegexOptions.CultureInvariant);

    public async Task<(VocVariant[] Variants, VocScope? Scope)> ResolveAsync(
        VocPreviewRequest request, DateOnly asOf, CancellationToken ct)
    {
        var input = request.Input.Trim();
        var market = request.Market.Trim().ToUpperInvariant();
        var sku = input.StartsWith("sku", StringComparison.OrdinalIgnoreCase) ? input[3..] : input;
        var args = new Dictionary<string, object?>
        {
            ["input"] = input.ToUpperInvariant(), ["market"] = market,
            ["sku_inputs"] = new[] { sku.ToLowerInvariant(), ("sku" + sku).ToLowerInvariant() }
        };
        var rows = await Rows(db, """
            SELECT l.asin, min(l.sku) AS sku, max(nullif(l.parent_asin, '')) AS parent_asin,
                   max(nullif(l.title, '')) AS title
            FROM mart.listings l
            WHERE l.asin <> '' AND l.sku <> ''
              AND EXISTS (
                  SELECT 1 FROM mart.shops s
                  WHERE (s.source_account, s.market_id) = (l.source_account, l.market_id)
                    AND upper(s.country_code) = @market
              )
              AND (l.asin = @input OR lower(l.sku) = ANY(@sku_inputs) OR lower(l.msku) = ANY(@sku_inputs))
            GROUP BY l.asin, lower(l.sku)
            ORDER BY l.asin, lower(l.sku)
            """, args, ct);
        var variants = rows.Select(row => new VocVariant(row.S("asin")!, row.S("sku")!,
            row.S("parent_asin"), MaskDecodedField(row.S("title")))).ToArray();
        if (variants.Length != 1)
            return (variants, null);

        var variant = variants[0];
        var others = Array.Empty<string>();
        if (EuropeanMarkets.Contains(market))
        {
            var otherRows = await Rows(db, """
                SELECT DISTINCT upper(s.country_code) AS market
                FROM mart.listings l JOIN mart.shops s USING (source_account, market_id)
                WHERE l.asin = @asin AND lower(l.sku) = lower(@sku)
                  AND upper(s.country_code) = ANY(@europe) AND upper(s.country_code) <> @market
                ORDER BY market
                """, new Dictionary<string, object?>
                {
                    ["asin"] = variant.Asin, ["sku"] = variant.Sku, ["market"] = market, ["europe"] = EuropeanMarkets
                }, ct);
            others = otherRows.Select(row => row.S("market")!).ToArray();
        }

        var to = request.To ?? asOf;
        return (variants, new VocScope(variant.Asin, variant.Sku, variant.Title, market, others,
            request.From ?? to.AddDays(-364), to, asOf));
    }

    public async Task<VocTextsResponse> ReadPageAsync(VocScope scope, string? cursor,
        IReadOnlySet<VocItemRef> complete, CancellationToken ct)
    {
        var offset = cursor is null ? 0 : int.Parse(cursor, NumberStyles.None, CultureInfo.InvariantCulture);
        var args = Parameters(scope, [scope.Market, .. scope.OtherMarkets]);
        var items = new List<VocSourceText>(PageSize);
        var next = offset;
        while (true)
        {
            args["offset"] = offset;
            args["limit"] = PageSize + 1;
            var rows = await Rows(db, TextSql + "\nLIMIT @limit OFFSET @offset", args, ct);
            foreach (var row in rows)
            {
                offset++;
                var item = ReadText(row);
                if (item is null)
                    continue;
                if (items.Count == PageSize)
                    return new VocTextsResponse(items.ToArray(), next.ToString(CultureInfo.InvariantCulture));
                items.Add(complete.Contains(item.ItemRef) ? item with { Status = "complete" } : item);
                next = offset;
            }
            if (rows.Count <= PageSize)
                return new VocTextsResponse(items.ToArray(), null);
        }
    }

    public async Task<IReadOnlyDictionary<VocItemRef, VocSourceText>> ReloadAsync(
        VocScope scope, IReadOnlySet<VocItemRef> refs, CancellationToken ct)
    {
        var texts = await ReadTextsAsync(scope, ct);
        return texts.Where(item => refs.Contains(item.ItemRef)).ToDictionary(item => item.ItemRef);
    }

    public async Task<VocSourceText[]> ReadTextsAsync(VocScope scope, CancellationToken ct)
    {
        var rows = await Rows(db, TextSql, Parameters(scope, [scope.Market, .. scope.OtherMarkets]), ct);
        return rows.Select(ReadText).OfType<VocSourceText>().ToArray();
    }

    private static VocSourceText? ReadText(Dictionary<string, object?> row)
    {
        var source = row.S("source")!;
        var title = WebUtility.HtmlDecode(row.S("text_title") ?? "");
        var body = WebUtility.HtmlDecode(row.S("body") ?? "");
        var text = string.IsNullOrWhiteSpace(title) ? body :
            string.IsNullOrWhiteSpace(body) ? title : title + "\n" + body;
        if (string.IsNullOrWhiteSpace(text))
            return null;

        var identity = source == "review"
            ? new[] { source, row.S("source_id")! }
            : new[] { row.S("source_account")!, row.S("scope_base")!, row.S("source_id")! };
        var itemRef = new VocItemRef(source, Hash(JsonSerializer.Serialize(identity)), Hash(text));
        return new VocSourceText(itemRef, row.S("market")!, ReadDate(row["source_day"]),
            ReadStar(row.S("star")), row.S("reason_code"), MaskDecodedField(row.S("product_title")),
            PrivateText.Replace(text, "[redacted]"), "new");
    }

    private static string Hash(string value) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private static string? MaskDecodedField(string? value) =>
        value is null ? null : PrivateText.Replace(WebUtility.HtmlDecode(value), "[redacted]");

    private static DateOnly? ReadDate(object? value) => value switch
    {
        DateOnly day => day,
        DateTime day => DateOnly.FromDateTime(day),
        _ => null
    };

    private static int? ReadStar(string? star) =>
        int.TryParse(star, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) && value is >= 1 and <= 5
            ? value
            : null;

    private static Dictionary<string, object?> Parameters(VocScope scope, string[] markets) => new()
    {
        ["markets"] = markets, ["selected_market"] = scope.Market, ["asin"] = scope.Asin, ["sku"] = scope.Sku,
        ["from_day"] = scope.From, ["to_day"] = scope.To,
        ["mature_by"] = scope.AsOf.AddDays(-MatureDays), ["mature_days"] = MatureDays
    };

    private const string SourceCtes = """
        WITH markets AS (
            SELECT DISTINCT source_account, market_id, upper(country_code) AS market
            FROM mart.shops
            WHERE upper(country_code) = ANY(@markets)
        ), review_heads AS (
            SELECT DISTINCT ON (r.review_id) r.*, m.market
            FROM mart.product_reviews r JOIN markets m USING (source_account, market_id)
            WHERE nullif(r.review_id, '') IS NOT NULL
            ORDER BY r.review_id, (m.market = @selected_market) DESC, r.batch_id DESC, r.page_no DESC, r.raw_path DESC
        ), reviews AS (
            SELECT *, coalesce(nullif(btrim(star_final), ''), btrim(star)) AS effective_star
            FROM review_heads
            WHERE asin = @asin AND lower(product) = lower(@sku)
              AND review_day BETWEEN @from_day AND @to_day
        ), returns AS (
            SELECT r.*, m.market
            FROM mart.product_return_orders r JOIN markets m USING (source_account, market_id)
            WHERE r.asin = @asin AND lower(r.sku) = lower(@sku)
        )

        """;

    private const string TextSql = SourceCtes + """
        SELECT 'review' AS source, review_id AS source_id, NULL::text AS source_account,
               NULL::text AS scope_base, market, review_day AS source_day, effective_star AS star,
               NULL::text AS reason_code, coalesce(nullif(listing_title, ''), product_name) AS product_title,
               title AS text_title, content AS body
        FROM reviews
        WHERE title ~ '[^[:space:]]' OR content ~ '[^[:space:]]'
        UNION ALL
        SELECT 'return_comment', entity_key, source_account, scope_base, market, return_day, NULL, reason,
               coalesce(nullif(listing_title, ''), product_name), NULL, customer_comments
        FROM returns
        WHERE return_day BETWEEN @from_day AND @to_day AND customer_comments ~ '[^[:space:]]'
        ORDER BY source, source_account, scope_base, source_id
        """;

    public async Task<VocCoverage> ReadCoverageAsync(VocScope scope, IReadOnlyList<VocSourceText> texts,
        CancellationToken ct)
    {
        var markets = new string[] { scope.Market }.Concat(scope.OtherMarkets).ToArray();
        var coverage = new List<VocMarketCoverage>(markets.Length);
        foreach (var market in markets)
        {
            var marketTexts = markets.Length == 1 ? texts :
                await ReadTextsAsync(scope with { Market = market, OtherMarkets = [] }, ct);
            coverage.Add(await MarketCoverageAsync(scope, market, [market], marketTexts, ct));
        }

        var europe = markets.Length > 1 ? await MarketCoverageAsync(scope, "EU", markets, texts, ct) : null;
        return new VocCoverage(coverage.ToArray(), europe);
    }

    private async Task<VocMarketCoverage> MarketCoverageAsync(VocScope scope, string market, string[] markets,
        IEnumerable<VocSourceText> texts, CancellationToken ct)
    {
        var rows = await Rows(db, CoverageSql, Parameters(scope, markets), ct);
        var row = rows[0];
        var reviews = texts.Where(item => item.ItemRef.Source == "review").Select(item => item.Date).ToArray();
        var comments = texts.Where(item => item.ItemRef.Source == "return_comment").Select(item => item.Date).ToArray();
        var stars = Enumerable.Range(1, 5).ToDictionary(
            star => star.ToString(CultureInfo.InvariantCulture),
            star => Convert.ToInt32(row["star_" + star.ToString(CultureInfo.InvariantCulture)], CultureInfo.InvariantCulture));
        var returned = row.N("returned_units");
        var matched = row.N("matched_units");
        var matchRate = returned is > 0 ? matched / returned : null;
        var cohortOrdered = row.N("cohort_ordered_units");
        var cohortReturned = row.N("cohort_returned_units");
        var suppression = matchRate is null or < 0.98m ? "matchRate" :
            cohortOrdered is null or < 100m ? "orderedUnits" : null;
        var cohort = new VocCohort(MatureDays, cohortOrdered, cohortReturned,
            suppression is null ? cohortReturned / cohortOrdered : null, suppression);
        return new VocMarketCoverage(market, reviews.Length, comments.Length, reviews.Min(), reviews.Max(),
            comments.Min(), comments.Max(), stars, returned, row.N("ordered_units"), matched, matchRate, cohort);
    }

    public async Task<VocReturnMarket[]> ReadReturnBreakdownsAsync(VocScope scope, CancellationToken ct)
    {
        string[] markets = [scope.Market, .. scope.OtherMarkets];
        var rows = await Rows(db, SourceCtes + """
            , window_returns AS (
                SELECT market, quantity, nullif(btrim(reason), '') AS reason,
                       nullif(btrim(disposition), '') AS disposition
                FROM returns
                WHERE return_day BETWEEN @from_day AND @to_day
            )
            SELECT market,
                   CASE WHEN grouping(reason) = 0 THEN 'reason'
                        WHEN grouping(disposition) = 0 THEN 'disposition'
                        ELSE 'total' END AS kind,
                   coalesce(reason, disposition) AS code,
                   CASE WHEN count(*) = count(quantity) THEN sum(quantity) END AS units
            FROM window_returns
            GROUP BY GROUPING SETS ((market), (market, reason), (market, disposition))
            """, Parameters(scope, markets), ct);
        var byMarket = rows.ToLookup(row => row.S("market"));
        return markets.Select(market =>
        {
            var groups = byMarket[market].ToLookup(row => row.S("kind"));
            var total = groups["total"].SingleOrDefault();
            return new VocReturnMarket(market, total is null ? 0m : total.N("units"),
                ReadBreakdown(groups["reason"]), ReadBreakdown(groups["disposition"]));
        }).ToArray();
    }

    private static VocReturnReason[] ReadBreakdown(IEnumerable<Dictionary<string, object?>> rows) =>
        rows.Select(row => new VocReturnReason(row.S("code"), row.N("units")))
            .OrderByDescending(entry => entry.Units).ThenBy(entry => entry.Code, StringComparer.Ordinal).ToArray();

    public async Task<VocAmazonHealth?> ReadAmazonHealthAsync(VocScope scope, CancellationToken ct)
    {
        var rows = await Rows(db, """
            SELECT v.pcx_health AS health, v.ncx_rate, v.ncx_count, v.order_count, v.last_update_day
            FROM mart.product_voice_of_customer v
            WHERE v.asin = @asin AND lower(v.sku) = lower(@sku)
              AND EXISTS (
                  SELECT 1 FROM mart.shops s
                  WHERE (s.source_account, s.market_id) = (v.source_account, v.market_id)
                    AND upper(s.country_code) = @market
              )
            ORDER BY v.last_update_day DESC NULLS LAST, nullif(v.last_update, '') DESC NULLS LAST,
                     v.batch_id DESC, v.page_no DESC, v.ordinal DESC
            LIMIT 1
            """, new Dictionary<string, object?>
            {
                ["asin"] = scope.Asin, ["sku"] = scope.Sku, ["market"] = scope.Market
            }, ct);
        var row = rows.SingleOrDefault();
        return row is null ? null : new VocAmazonHealth(row.S("health"), row.N("ncx_rate"),
            row.N("ncx_count"), row.N("order_count"), ReadDate(row["last_update_day"]));
    }

    private const string CoverageSql = SourceCtes + """
        , stars AS (
            SELECT count(*) FILTER (WHERE effective_star = '1') AS star_1,
                   count(*) FILTER (WHERE effective_star = '2') AS star_2,
                   count(*) FILTER (WHERE effective_star = '3') AS star_3,
                   count(*) FILTER (WHERE effective_star = '4') AS star_4,
                   count(*) FILTER (WHERE effective_star = '5') AS star_5
            FROM reviews
        ), return_matches AS (
            SELECT r.quantity, EXISTS (
                SELECT 1 FROM mart.sale_order_items i
                WHERE (i.source_account, i.market_id, i.order_id) = (r.source_account, r.market_id, r.order_id)
                  AND nullif(i.order_id, '') IS NOT NULL
            ) AS matched
            FROM returns r
            WHERE r.return_day BETWEEN @from_day AND @to_day
        ), match_units AS (
            SELECT CASE WHEN count(*) = count(quantity) THEN coalesce(sum(quantity), 0) END AS returned_units,
                   CASE WHEN count(*) FILTER (WHERE matched AND quantity IS NULL) = 0
                        THEN coalesce(sum(quantity) FILTER (WHERE matched), 0) END AS matched_units
            FROM return_matches
        ), order_items AS (
            SELECT i.source_account, i.market_id, i.order_id, i.purchase_day, i.quantity_ordered
            FROM mart.sale_order_items i JOIN markets USING (source_account, market_id)
            WHERE i.asin = @asin AND lower(i.sku) = lower(@sku)
              AND i.purchase_day BETWEEN @from_day AND @to_day
              AND i.order_status IS DISTINCT FROM 4
        ), purchases AS (
            SELECT i.source_account, i.market_id, i.order_id, min(i.purchase_day) AS purchase_day,
                   CASE WHEN count(*) = count(i.quantity_ordered) THEN sum(i.quantity_ordered) END AS quantity
            FROM order_items i WHERE i.purchase_day <= @mature_by
            GROUP BY i.source_account, i.market_id, i.order_id,
                     CASE WHEN nullif(i.order_id, '') IS NULL THEN i.purchase_day END
        ), orders AS (
            SELECT CASE WHEN count(*) = count(quantity_ordered)
                        THEN coalesce(sum(quantity_ordered), 0) END AS ordered_units
            FROM order_items
        ), cohort_units AS (
            SELECT p.quantity, returned.units
            FROM purchases p
            CROSS JOIN LATERAL (
                SELECT CASE WHEN count(*) = count(r.quantity) THEN coalesce(sum(r.quantity), 0) END AS units
                FROM returns r
                WHERE (r.source_account, r.market_id, r.order_id) =
                      (p.source_account, p.market_id, nullif(p.order_id, ''))
                  AND r.return_day BETWEEN p.purchase_day AND p.purchase_day + @mature_days
            ) returned
        ), cohort AS (
            SELECT CASE WHEN count(*) = count(quantity) THEN coalesce(sum(quantity), 0) END AS cohort_ordered_units,
                   CASE WHEN count(*) = count(units) THEN coalesce(sum(units), 0) END AS cohort_returned_units
            FROM cohort_units
        )
        SELECT * FROM stars CROSS JOIN match_units CROSS JOIN orders CROSS JOIN cohort
        """;
}
