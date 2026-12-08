using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Filter scope of the integrated Product Reviews view. The keys mirror the list request body so one filter
// object can serve both the detail lists and the aggregate view.
public class ProductReviewScopeQuery
{
    public string[] Terms { get; set; } = [];
    public string[] MarketIds { get; set; } = [];
    // Exact product keys. This is the scope of one focused product: a term would match identifiers across
    // accounts and would silently merge two accounts that share a market and an ASIN.
    public ProductReviewKey[] ProductKeys { get; set; } = [];
    // Source calendar dates. Both empty means the unrestricted stored history.
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] Stars { get; set; } = [];
    public string[] ReturnReasons { get; set; } = [];
    public string[] Healths { get; set; } = [];
}

// Aggregates over every matched processed row. There is no page here on purpose: an aggregate of a loaded
// page would describe a different population than the one the filter selects.
public sealed class ProductReviewVisualizationQuery : ProductReviewScopeQuery
{
    // day, week or month. The chosen unit is stated in the response, so a bucket is never labelled by guesswork.
    public string Bucket { get; set; } = "month";
}

// Product keys of the searched scope, one row per source account, market and ASIN, with per-source counts.
public sealed class ProductReviewProductQuery : ProductReviewScopeQuery
{
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}

// Cross-source seam of the module. Every number is computed by the server from all matched processed rows of
// one source: never from a loaded page, and never by combining sources. Reviews, return orders and the
// customer voice snapshot keep their own counts, their own grain and their own meaning, so no total, no
// return rate and no merged score is produced here.
public static class ProductReviewVisualizationQueries
{
    private const string CrossSourceView =
        "mart.product_reviews + mart.product_return_orders + mart.product_voice_of_customer";
    private const string AggregateGrain = "source aggregate";
    private const string ProductGrain = "product";

    private static readonly string[] BucketUnits = ["day", "week", "month"];

    private static readonly string[] Sources =
        [ProductReviewSources.Reviews, ProductReviewSources.Returns, ProductReviewSources.Voice];

    private static readonly string[] CrossSourceWarnings =
    [
        "Reviews, return orders and customer voice are reported per source; their counts are never added together.",
        "Customer voice is a current snapshot, so it is not counted as an event on the review or return date axis.",
        "No return rate, no combined sentiment and no merged rating is computed: the sources share no denominator."
    ];

    public static void MapProductReviewVisualizationQueries(this WebApplication app)
    {
        app.MapPost("/api/product-reviews/visualization", Visualization);
        app.MapPost("/api/product-reviews/products", Products);
    }

    private static void Normalize(ProductReviewScopeQuery q)
    {
        q.Terms = (q.Terms ?? Array.Empty<string>()).Select(term => term?.Trim() ?? "").ToArray();
        q.MarketIds ??= [];
        // A null entry is kept so validation rejects it instead of dropping a requested key silently.
        q.ProductKeys ??= [];
        q.Stars ??= [];
        q.ReturnReasons ??= [];
        q.Healths ??= [];
        q.StartDate ??= "";
        q.EndDate ??= "";
    }

    private static string? Problem(ProductReviewScopeQuery q, string? bucket, int? page, int? pageSize)
    {
        var lists = new[] { q.Terms, q.MarketIds, q.Stars, q.ReturnReasons, q.Healths };
        if (lists.Any(list => list.Length > ProductReviewSources.MaxFilterValues)) return "Too many filter values.";
        if (lists.Any(list => list.Any(value => value is null || value.Length > ProductReviewSources.MaxValueLength)))
            return "A filter value is too long.";
        if (q.Terms.Length > ProductReviewSources.MaxTerms) return "At most 50 search terms are accepted.";
        if (q.Terms.Any(term => term.Length == 0)) return "A search term is empty.";
        if (q.Terms.Any(term => term.Length > ProductReviewSources.MaxTermLength))
            return "A search term is longer than 100 characters.";
        if (ProductReviewFilters.KeyProblem(q.ProductKeys) is { } keyProblem) return keyProblem;
        if (!ProductReviewFilters.Dates(q.StartDate, q.EndDate, out _, out _))
            return "startDate and endDate must be both empty or both ISO dates in ascending order.";
        if (bucket is not null && !BucketUnits.Contains(bucket)) return "bucket must be day, week or month.";
        if (page is { } value && (value < 1 || value > ProductReviewSources.MaxPage))
            return "Invalid page or page size.";
        if (pageSize is { } size && !ProductReviewSources.PageSizes.Contains(size))
            return "Invalid page or page size.";
        return null;
    }

    private static async Task<IResult> Visualization(ProductReviewVisualizationQuery q, WorkbenchDbContext db,
        CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(q, q.Bucket, null, null);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var filter = ProductReviewFilters.Create(q.Terms, q.MarketIds, q.ProductKeys, q.StartDate, q.EndDate,
            q.Stars, q.ReturnReasons, q.Healths);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var publications = await Rows(db,
            "SELECT dataset, published_at, processed_at FROM mart.product_review_publications", null, ct);
        var blocks = new List<object>();
        foreach (var source in Sources)
            blocks.Add(await Block(db, source, filter, q.Bucket, publications, ct));
        await tx.CommitAsync(ct);

        var published = publications.Count > 0;
        var response = Envelope(blocks.ToArray(), blocks.Count, 1, blocks.Count, Echo(q), CrossSourceView,
            AggregateGrain, LatestPublished(publications), published ? "partial" : "unavailable",
            published ? CrossSourceWarnings : Array.Empty<string>());
        response["processedAsOf"] = Iso(LatestProcessed(publications));
        response["bucket"] = q.Bucket;
        response["dateRange"] = new { start = q.StartDate, end = q.EndDate };
        if (!published) response["unavailableReason"] = "No published Product Reviews processed data.";
        return Results.Ok(response);
    }

    // One aggregate block per source. The block states its own state, its own counts and which filters it could
    // and could not honour, so a chart never implies a comparison the sources cannot support.
    private static async Task<object> Block(WorkbenchDbContext db, string source, ProductReviewFilter filter,
        string bucket, List<Dictionary<string, object?>> publications, CancellationToken ct)
    {
        var view = ProductReviewSources.View(source);
        var scoped = publications.Where(p => p.S("dataset") == ProductReviewSources.Dataset(source)).ToList();
        var published = scoped.Count > 0;
        var bucketColumn = BucketColumn(source);
        var args = new Dictionary<string, object?>();
        var prefix = ProductReviewFilters.Prefix(filter, args);
        var where = " WHERE " + ProductReviewFilters.Where(source, filter, args,
            applyStars: source == ProductReviewSources.Reviews,
            applyReasons: source == ProductReviewSources.Returns,
            applyHealths: source == ProductReviewSources.Voice);

        var counts = (await Rows(db, prefix +
            "SELECT count(*) AS row_count" +
            ", count(*) FILTER (WHERE f.asin IS NOT NULL AND btrim(f.asin) <> '') AS asin_rows" +
            ", count(DISTINCT (f.source_account, f.market_id, f.asin)) FILTER (WHERE f.asin IS NOT NULL AND btrim(f.asin) <> '') AS products" +
            (bucketColumn is null ? "" : ", count(f." + bucketColumn + ") AS dated_rows") +
            (source == ProductReviewSources.Returns ? ", sum(f.quantity) AS quantity_total, count(f.quantity) AS quantity_rows" : "") +
            (source == ProductReviewSources.Voice ? ", count(*) FILTER (WHERE f.return_reason_buckets IS NULL) AS bucketless_rows" : "") +
            " FROM " + view + " f" + where, args, ct))[0];

        var total = Convert.ToInt64(counts["row_count"], CultureInfo.InvariantCulture);
        var block = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["source"] = source,
            ["grain"] = ProductReviewSources.Grain(source),
            ["state"] = !published ? "unavailable" : total == 0 ? "empty" : "available",
            ["unavailableReason"] = published ? null : ProductReviewSources.UnavailableReason(source),
            ["asOf"] = Iso(LatestPublished(scoped)),
            ["processedAt"] = Iso(LatestProcessed(scoped)),
            ["matchedRows"] = Count(total),
            ["productKeys"] = Count(Convert.ToInt64(counts["products"], CultureInfo.InvariantCulture)),
            ["rowsWithoutAsin"] = Count(total - Convert.ToInt64(counts["asin_rows"], CultureInfo.InvariantCulture)),
            ["rowsWithoutDate"] = bucketColumn is null
                ? null
                : Count(total - Convert.ToInt64(counts["dated_rows"], CultureInfo.InvariantCulture)),
            ["filtersApplied"] = Applicability(source, filter).Applied,
            ["filtersIgnored"] = Applicability(source, filter).Ignored,
            ["dates"] = await DateBuckets(db, prefix, view, bucketColumn,
                source == ProductReviewSources.Returns ? "f.quantity" : null, bucket, where, args, ct)
        };

        switch (source)
        {
            case ProductReviewSources.Reviews:
                block["stars"] = Pairs(await Distribution(db, prefix, view, "f.star", where, args, ct));
                break;
            case ProductReviewSources.Returns:
                block["quantityTotal"] = Decimal(counts["quantity_total"] as decimal?);
                block["quantityRows"] = Count(Convert.ToInt64(counts["quantity_rows"], CultureInfo.InvariantCulture));
                block["reasons"] = Pairs(await Distribution(db, prefix, view, "f.reason", where, args, ct));
                block["reasonTrend"] = await ReturnReasonTrend(db, prefix, view, bucket, where, args, ct);
                block["statuses"] = Pairs(await Distribution(db, prefix, view, "f.status", where, args, ct));
                block["dispositions"] = Pairs(await Distribution(db, prefix, view, "f.disposition", where, args, ct));
                break;
            default:
                block["healths"] = Pairs(await Distribution(db, prefix, view, "f.pcx_health", where, args, ct));
                // The nested reason buckets are counted as the source reports them. Their percentage is a source
                // value kept per row in the detail list; it is never summed or averaged into a rate here.
                block["vocReturnReasons"] = Pairs(await ReasonBuckets(db, prefix, view, where, args, ct));
                block["rowsWithoutReasonBuckets"] =
                    Count(Convert.ToInt64(counts["bucketless_rows"], CultureInfo.InvariantCulture));
                block["snapshotNote"] =
                    "Customer voice is the current published snapshot; orderCount keeps the source window, which the source does not state.";
                break;
        }
        return block;
    }

    // Which supplied filters this source could honour. A key the source has no field for is reported as ignored
    // instead of being dropped, so the chart never suggests it filtered something it did not filter. The exact
    // product key applies to all three sources; only the two event sources have a source calendar date, only
    // reviews carry a star, only return orders a return reason and only the snapshot a health value.
    private static (string[] Applied, string[] Ignored) Applicability(string source, ProductReviewFilter filter)
    {
        var applied = new List<string>();
        var ignored = new List<string>();
        void Mark(string name, bool supported, bool supplied)
        {
            if (!supplied) return;
            if (supported) applied.Add(name);
            else ignored.Add(name);
        }

        Mark("terms", true, filter.Terms.Length > 0);
        Mark("marketIds", true, filter.MarketIds.Length > 0);
        Mark("productKeys", true, filter.ProductKeys.Length > 0);
        Mark("startDate", ProductReviewFilters.DayColumn(source) is not null, filter.Start is not null);
        Mark("endDate", ProductReviewFilters.DayColumn(source) is not null, filter.End is not null);
        Mark("stars", source == ProductReviewSources.Reviews, filter.Stars.Length > 0);
        Mark("returnReasons", source == ProductReviewSources.Returns, filter.ReturnReasons.Length > 0);
        Mark("healths", source == ProductReviewSources.Voice, filter.Healths.Length > 0);
        return (applied.ToArray(), ignored.ToArray());
    }

    // The date lane of a source: the source calendar date of an event, or the source report date of a snapshot.
    private static string? BucketColumn(string source) => source switch
    {
        ProductReviewSources.Reviews => "review_day",
        ProductReviewSources.Returns => "return_day",
        _ => "last_update_day"
    };

    private static Task<List<Dictionary<string, object?>>> Distribution(WorkbenchDbContext db, string prefix, string view,
        string column, string where, Dictionary<string, object?> args, CancellationToken ct) =>
        Rows(db, prefix + "SELECT " + column + " AS value, count(*) AS count FROM " + view + " f" + where +
                 " GROUP BY 1 ORDER BY 1 NULLS FIRST", args, ct);

    // Sums the source-reported bucket counts only: a count is a count, while the source percentage stays with
    // its own row and is never averaged across products or snapshots.
    private static Task<List<Dictionary<string, object?>>> ReasonBuckets(WorkbenchDbContext db, string prefix, string view,
        string where, Dictionary<string, object?> args, CancellationToken ct) =>
        Rows(db, prefix + "SELECT b.value->>'returnReason' AS value" +
                 ", sum(NULLIF(b.value->>'count', '')::numeric) AS count" +
                 " FROM " + view + " f" +
                 " CROSS JOIN LATERAL jsonb_array_elements(f.return_reason_buckets) AS b(value)" + where +
                 " GROUP BY 1 ORDER BY 1 NULLS FIRST", args, ct);

    private static async Task<object> ReturnReasonTrend(WorkbenchDbContext db, string prefix, string view,
        string bucket, string where, Dictionary<string, object?> args, CancellationToken ct)
    {
        var (trunc, format) = BucketFormat(bucket);
        var rows = await Rows(db, prefix + "SELECT to_char(date_trunc('" + trunc + "', f.return_day), '" + format +
            "') AS bucket, f.reason, count(*) AS records FROM " + view + " f" + where +
            " AND f.return_day IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2 NULLS FIRST", args, ct);
        var cells = rows.Select(row => new
        {
            bucket = row.S("bucket"),
            reason = row.S("reason"),
            records = Convert.ToInt64(row["records"], CultureInfo.InvariantCulture)
        }).ToArray();
        // Each record contributes to exactly one reason; visibility choices never change this denominator.
        return new
        {
            granularity = bucket,
            basis = "return_day",
            periods = cells.GroupBy(cell => cell.bucket).Select(group => new
            {
                bucket = group.Key,
                records = Count(group.Sum(cell => cell.records))
            }).ToArray(),
            cells = cells.Select(cell => new { cell.bucket, cell.reason, records = Count(cell.records) }).ToArray()
        };
    }

    private static async Task<object?> DateBuckets(WorkbenchDbContext db, string prefix, string view, string? column,
        string? quantityColumn, string bucket, string where, Dictionary<string, object?> args, CancellationToken ct)
    {
        if (column is null) return null;
        var (trunc, format) = BucketFormat(bucket);
        var sum = quantityColumn is null ? "" : ", sum(" + quantityColumn + ") AS quantity";
        // Buckets cover only rows that carry the source date; rowsWithoutDate states how many do not, so a gap in
        // the axis is never presented as a zero.
        var rows = await Rows(db, prefix + "SELECT to_char(date_trunc('" + trunc + "', f." + column + "), '" + format +
            "') AS bucket, count(*) AS count" + sum + " FROM " + view + " f" + where +
            " AND f." + column + " IS NOT NULL GROUP BY 1 ORDER BY 1", args, ct);
        return new
        {
            granularity = bucket,
            basis = column,
            buckets = rows.Select(row => new
            {
                bucket = row.S("bucket"),
                count = Count(Convert.ToInt64(row["count"], CultureInfo.InvariantCulture)),
                quantity = Decimal(row.N("quantity"))
            }).ToArray()
        };
    }

    // Fixed truncation and label pairs, so the bucket unit is applied by the server and never inferred.
    private static (string Trunc, string Format) BucketFormat(string bucket) => bucket switch
    {
        "day" => ("day", "YYYY-MM-DD"),
        "week" => ("week", "IYYY-\"W\"IW"),
        _ => ("month", "YYYY-MM")
    };

    private static object[] Pairs(List<Dictionary<string, object?>> rows) =>
        rows.Select(row => (object)new
        {
            value = row.S("value"),
            count = row["count"] is null or DBNull ? null : Count(Convert.ToInt64(row["count"], CultureInfo.InvariantCulture))
        }).ToArray();

    // Counts are integers from the database; they are sent as invariant strings like every other number.
    private static string Count(long value) => value.ToString(CultureInfo.InvariantCulture);

    private static object Echo(ProductReviewScopeQuery q) => new
    {
        terms = q.Terms,
        marketIds = q.MarketIds,
        productKeys = q.ProductKeys,
        startDate = q.StartDate,
        endDate = q.EndDate,
        stars = q.Stars,
        returnReasons = q.ReturnReasons,
        healths = q.Healths
    };

    private static DateTime? LatestPublished(List<Dictionary<string, object?>> publications) =>
        Max(publications, "published_at");

    private static DateTime? LatestProcessed(List<Dictionary<string, object?>> publications) =>
        Max(publications, "processed_at");

    private static DateTime? Max(List<Dictionary<string, object?>> publications, string field)
    {
        var values = publications.Select(p => p[field] as DateTime?).Where(v => v is not null)
            .Select(v => v!.Value).ToArray();
        return values.Length == 0 ? null : values.Max();
    }

    private static string? Iso(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);

    // One row per source account, market and ASIN found in any of the three source views, with an independent
    // count per source, every source SKU of that key and the return quantity. Counts are never summed across
    // sources, and the SKU list is never reduced to one silently. Rows without an ASIN cannot form a product key
    // and stay in the aggregate blocks instead.
    private static async Task<IResult> Products(ProductReviewProductQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(q, null, q.Page, q.PageSize);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var filter = ProductReviewFilters.Create(q.Terms, q.MarketIds, q.ProductKeys, q.StartDate, q.EndDate,
            q.Stars, q.ReturnReasons, q.Healths);
        var args = new Dictionary<string, object?> { ["take"] = q.PageSize, ["skip"] = (q.Page - 1) * q.PageSize };
        var prefix = ProductReviewFilters.Prefix(filter, args);
        var keys = Keys(prefix, filter, args);

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var total = (await Rows(db, "SELECT count(*) AS count FROM (" + keys + ") k", args, ct))[0];
        var data = await Rows(db, keys + " ORDER BY source_account, market_id, asin LIMIT @take OFFSET @skip", args, ct);
        var publications = await Rows(db,
            "SELECT dataset, published_at, processed_at FROM mart.product_review_publications", null, ct);
        await tx.CommitAsync(ct);

        var published = publications.Count > 0;
        var response = Envelope(data.Select(MapProduct).ToArray(),
            Convert.ToInt64(total["count"], CultureInfo.InvariantCulture), q.Page, q.PageSize, Echo(q),
            CrossSourceView, ProductGrain, LatestPublished(publications), published ? "partial" : "unavailable",
            published ? CrossSourceWarnings : Array.Empty<string>());
        response["processedAsOf"] = Iso(LatestProcessed(publications));
        // The same filter key is applied differently by each source; the response states it per source.
        response["sources"] = Sources.ToDictionary(source => source, source =>
        {
            var (applied, ignored) = Applicability(source, filter);
            return (object)new { filtersApplied = applied, filtersIgnored = ignored };
        });
        if (!published) response["unavailableReason"] = "No published Product Reviews processed data.";
        return Results.Ok(response);
    }

    private static string Keys(string prefix, ProductReviewFilter filter, Dictionary<string, object?> args)
    {
        // A single argument dictionary is safe here: stars, return reasons and healths each belong to exactly one
        // source clause, and product keys, markets and dates carry the same value in every clause that uses them.
        var reviews = ProductReviewFilters.Where(ProductReviewSources.Reviews, filter, args,
            applyStars: true, applyReasons: false, applyHealths: false);
        var returns = ProductReviewFilters.Where(ProductReviewSources.Returns, filter, args,
            applyStars: false, applyReasons: true, applyHealths: false);
        var voice = ProductReviewFilters.Where(ProductReviewSources.Voice, filter, args,
            applyStars: false, applyReasons: false, applyHealths: true);
        return prefix +
            "SELECT s.source_account, s.market_id, s.asin" +
            ", count(*) FILTER (WHERE s.src = '" + ProductReviewSources.Reviews + "') AS reviews" +
            ", count(*) FILTER (WHERE s.src = '" + ProductReviewSources.Returns + "') AS returns" +
            ", count(*) FILTER (WHERE s.src = '" + ProductReviewSources.Voice + "') AS voc" +
            ", array_agg(DISTINCT s.sku ORDER BY s.sku) FILTER (WHERE s.sku IS NOT NULL) AS skus" +
            ", sum(s.quantity) FILTER (WHERE s.quantity IS NOT NULL) AS return_quantity" +
            " FROM (" +
            "SELECT '" + ProductReviewSources.Reviews + "' AS src, f.source_account, f.market_id, f.asin, " +
            "NULL::text AS sku, NULL::numeric AS quantity " +
            "FROM " + ProductReviewSources.View(ProductReviewSources.Reviews) + " f WHERE " + reviews +
            " UNION ALL SELECT '" + ProductReviewSources.Returns +
            "' AS src, f.source_account, f.market_id, f.asin, NULLIF(btrim(f.sku), ''), f.quantity " +
            "FROM " + ProductReviewSources.View(ProductReviewSources.Returns) + " f WHERE " + returns +
            " UNION ALL SELECT '" + ProductReviewSources.Voice +
            "' AS src, f.source_account, f.market_id, f.asin, NULLIF(btrim(f.sku), ''), NULL::numeric " +
            "FROM " + ProductReviewSources.View(ProductReviewSources.Voice) + " f WHERE " + voice +
            ") s WHERE s.asin IS NOT NULL AND btrim(s.asin) <> ''" +
            " GROUP BY s.source_account, s.market_id, s.asin";
    }

    private static object MapProduct(Dictionary<string, object?> r) => new
    {
        sourceAccount = r.S("source_account"),
        marketId = r.S("market_id"),
        asin = r.S("asin"),
        skus = (r["skus"] as string[] ?? Array.Empty<string>())
            .Where(sku => !string.IsNullOrEmpty(sku)).ToArray(),
        counts = new
        {
            reviews = Count(Convert.ToInt64(r["reviews"], CultureInfo.InvariantCulture)),
            returns = Count(Convert.ToInt64(r["returns"], CultureInfo.InvariantCulture)),
            voc = Count(Convert.ToInt64(r["voc"], CultureInfo.InvariantCulture))
        },
        returnQuantity = Decimal(r.N("return_quantity"))
    };
}
