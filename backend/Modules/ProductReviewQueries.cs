using System.Data;
using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Read-only Product Reviews seam. Each source is queried from its own published mart view; the three sources
// are never joined, totalled or deduplicated against each other, and a SKU search reaches a row through exact
// identifier equality only.
public static class ProductReviewQueries
{
    public static void MapProductReviewQueries(this WebApplication app)
    {
        app.MapGet("/api/product-reviews/options", Options);
        app.MapPost("/api/product-reviews/{source}/query", Query);
        app.MapGet("/api/product-reviews/{source}/row", Row);
        // Read-only aggregates of the same scope plus the shared product keys; mapped here because this is the
        // module's single registration seam.
        app.MapProductReviewVisualizationQueries();
    }

    private static void Normalize(ProductReviewQuery q)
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

    private static async Task<IResult> Options(WorkbenchDbContext db, CancellationToken ct)
    {
        var publications = await Rows(db,
            "SELECT dataset, published_at, processed_at FROM mart.product_review_publications", null, ct);
        // Market labels come from the sources themselves: reviews carry a country name, snapshots carry a
        // market name, return orders carry only the id. An id without a published name keeps the id.
        var markets = await Rows(db, """
            SELECT market_id, min(label) AS label
            FROM (
                SELECT market_id, NULLIF(btrim(country_name), '') AS label FROM mart.product_reviews
                UNION ALL
                SELECT market_id, NULL::text AS label FROM mart.product_return_orders
                UNION ALL
                SELECT market_id, NULLIF(btrim(market_name), '') AS label FROM mart.product_voice_of_customer
            ) m
            WHERE market_id IS NOT NULL AND btrim(market_id) <> ''
            GROUP BY market_id
            ORDER BY market_id
            """, null, ct);
        var reasons = await Rows(db,
            "SELECT DISTINCT reason FROM mart.product_return_orders WHERE reason IS NOT NULL AND btrim(reason) <> '' ORDER BY 1", null, ct);
        var healths = await Rows(db,
            "SELECT DISTINCT pcx_health FROM mart.product_voice_of_customer WHERE pcx_health IS NOT NULL AND btrim(pcx_health) <> '' ORDER BY 1", null, ct);

        var reviewsPublished = publications.Any(p => p.S("dataset") == ProductReviewSources.ReviewDataset);
        var returnsPublished = publications.Any(p => p.S("dataset") == ProductReviewSources.ReturnDataset);
        var voicePublished = publications.Any(p => p.S("dataset") == ProductReviewSources.VoiceDataset);

        var marketOptions = markets.Where(r => r.S("market_id") is not null)
            .Select(r => (r.S("market_id")!, r.S("label") ?? r.S("market_id")!)).ToArray();
        var reasonOptions = reasons.Where(r => r.S("reason") is not null)
            .Select(r => (r.S("reason")!, r.S("reason")!)).ToArray();
        var healthOptions = healths.Where(r => r.S("pcx_health") is not null)
            .Select(r => (r.S("pcx_health")!, r.S("pcx_health")!)).ToArray();

        return Results.Ok(new
        {
            asOf = Iso(Latest(publications, null)),
            // Never claim a fresh publication: the processing time of the served rows is disclosed as well.
            processedAsOf = Iso(Processed(publications)),
            markets = SourceOptions(marketOptions,
                "mart.product_reviews + mart.product_return_orders + mart.product_voice_of_customer",
                reviewsPublished || returnsPublished || voicePublished, "No published Product Reviews scope."),
            // The return reason filter is offered only when the published rows carry reasons; an empty set
            // with no published scope stays unavailable instead of pretending nothing matched.
            returnReasons = SourceOptions(reasonOptions, "mart.product_return_orders", returnsPublished,
                "No published customer return scope."),
            healths = SourceOptions(healthOptions, "mart.product_voice_of_customer", voicePublished,
                "No published customer voice snapshot."),
            sources = new
            {
                reviews = SourceEntry(ProductReviewSources.Reviews, new object[]
                {
                    Capability("media", false, "existImage and existVideo are source flags only; no media payload is published."),
                    Capability("starFinal", false, "starFinal semantics are not documented; it is shown as a neutral source value and is not filterable.")
                }),
                returns = SourceEntry(ProductReviewSources.Returns, new object[]
                {
                    Capability("returnReasonFilter", reasonOptions.Length > 0, "Published return rows carry no return reason."),
                    Capability("dispositionVocabulary", false, "Status and disposition vocabularies are not documented; raw source values are shown.")
                }),
                voc = SourceEntry(ProductReviewSources.Voice, new object[]
                {
                    Capability("snapshotHistory", false, "Customer voice is a current snapshot; earlier publications are not re-read.")
                })
            },
            paging = new { sizes = ProductReviewSources.PageSizes, defaultSize = 50 }
        });
    }

    private static object SourceEntry(string source, object[] capabilities) => new
    {
        sortableFields = ProductReviewSources.SortColumns(source).Keys.ToArray(),
        columns = ProductReviewSources.Columns(source),
        capabilities
    };

    private static object Capability(string key, bool available, string reason) =>
        new { key, available, unavailableReason = available ? null : reason };

    private static object SourceOptions(IEnumerable<(string Id, string Label)> values, string source,
        bool published, string reason)
    {
        var options = values.Distinct()
            .OrderBy(v => v.Label, StringComparer.Ordinal).ThenBy(v => v.Id, StringComparer.Ordinal)
            .Select(v => new { id = v.Id, label = v.Label, source })
            .ToArray();
        return new
        {
            state = options.Length > 0 ? "available" : published ? "empty" : "unavailable",
            options,
            unavailableReason = options.Length > 0 || published ? null : reason
        };
    }

    private static DateTime? Latest(List<Dictionary<string, object?>> publications, string? dataset)
    {
        var values = publications.Where(p => dataset is null || p.S("dataset") == dataset)
            .Select(p => p["published_at"] as DateTime?).Where(v => v is not null).Select(v => v!.Value).ToArray();
        return values.Length == 0 ? null : values.Max();
    }

    private static string? Iso(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);

    private static async Task<IResult> Query(string source, ProductReviewQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(source, q);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var view = ProductReviewSources.View(source);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?> { ["take"] = q.PageSize, ["skip"] = (q.Page - 1) * q.PageSize };
        var filter = ProductReviewFilters.Create(q.Terms, q.MarketIds, q.ProductKeys, q.StartDate, q.EndDate,
            q.Stars, q.ReturnReasons, q.Healths);
        var where = " WHERE " + ProductReviewFilters.Where(source, filter, args);
        // Resolve matching listing terms once, not once per source row through the expanded listing view.
        var prefix = ProductReviewFilters.Prefix(filter, args);
        var total = (await Rows(db, prefix + "SELECT count(*) AS count FROM " + view + " f" + where, args, ct))[0];
        var order = string.Join(", ", SortExpression(source, q), TieBreak(source));
        var data = await Rows(db, prefix + "SELECT * FROM " + view + " f" + where + " ORDER BY " + order +
                               " LIMIT @take OFFSET @skip", args, ct);
        var publications = await Rows(db,
            "SELECT dataset, source_account, scope_key, batch_id, published_at, processed_at FROM mart.product_review_publications WHERE dataset = @dataset",
            new Dictionary<string, object?> { ["dataset"] = ProductReviewSources.Dataset(source) }, ct);
        await tx.CommitAsync(ct);

        var published = publications.Count > 0;
        // Published records exist, so rows are real; how far the collection goes back is not proven, so the
        // response states partial coverage instead of claiming completeness.
        var completeness = published ? "partial" : "unavailable";
        var response = Envelope(data.Select(row => MapRow(source, row)).ToArray(),
            Convert.ToInt64(total["count"], CultureInfo.InvariantCulture), q.Page, q.PageSize,
            Echo(source, q), view, ProductReviewSources.Grain(source), Latest(publications, null),
            completeness, published ? ProductReviewSources.Warnings(source) : Array.Empty<string>());
        response["processedAt"] = Iso(Processed(publications));
        response["columns"] = ProductReviewSources.Columns(source);
        if (!published) response["unavailableReason"] = ProductReviewSources.UnavailableReason(source);
        return Results.Ok(response);
    }

    private static string? Problem(string source, ProductReviewQuery q)
    {
        if (!ProductReviewSources.ValidSource(source)) return "Unknown Product Reviews source.";
        var lists = new[] { q.Terms, q.MarketIds, q.Stars, q.ReturnReasons, q.Healths };
        if (lists.Any(list => list.Length > ProductReviewSources.MaxFilterValues)) return "Too many filter values.";
        if (lists.Any(list => list.Any(value => value is null || value.Length > ProductReviewSources.MaxValueLength)))
            return "A filter value is too long.";
        if (q.Terms.Length > ProductReviewSources.MaxTerms) return "At most 50 search terms are accepted.";
        if (q.Terms.Any(term => term.Length == 0)) return "A search term is empty.";
        if (q.Terms.Any(term => term.Length > ProductReviewSources.MaxTermLength))
            return "A search term is longer than 100 characters.";
        if (ProductReviewFilters.KeyProblem(q.ProductKeys) is { } keyProblem) return keyProblem;
        if (q.Page is < 1 or > ProductReviewSources.MaxPage || !ProductReviewSources.PageSizes.Contains(q.PageSize))
            return "Invalid page or page size.";
        if (q.Sort is not null && q.Sort.Direction is not ("asc" or "desc")) return "Invalid sort direction.";
        if (q.Sort is not null && (q.Sort.Field is null || !ProductReviewSources.SortColumns(source).ContainsKey(q.Sort.Field)))
            return "Unknown sort field for this source.";
        if (!ProductReviewFilters.Dates(q.StartDate, q.EndDate, out _, out _)) return "startDate and endDate must be both empty or both ISO dates in ascending order.";

        switch (source)
        {
            case ProductReviewSources.Reviews:
                if (q.ReturnReasons.Length > 0) return "Reviews have no return reason filter.";
                if (q.Healths.Length > 0) return "Reviews have no customer voice health filter.";
                break;
            case ProductReviewSources.Returns:
                if (q.Stars.Length > 0) return "Customer returns have no star filter.";
                if (q.Healths.Length > 0) return "Customer returns have no customer voice health filter.";
                break;
            default:
                // Snapshot rows are a current per product state: they carry no event date and no review star.
                if (q.StartDate.Length > 0) return "Customer voice is a current snapshot and takes no date range.";
                if (q.Stars.Length > 0) return "Customer voice has no star filter.";
                if (q.ReturnReasons.Length > 0) return "Customer voice has no return reason filter.";
                break;
        }
        return null;
    }

    // The processing time of the rows behind a publication, so a client can tell a stale projection from a
    // fresh one instead of reading the collection time as processing time.
    private static DateTime? Processed(List<Dictionary<string, object?>> publications)
    {
        var values = publications.Select(p => p["processed_at"] as DateTime?).Where(v => v is not null)
            .Select(v => v!.Value).ToArray();
        return values.Length == 0 ? null : values.Max();
    }

    private static string SortExpression(string source, ProductReviewQuery q)
    {
        if (q.Sort is null) return ProductReviewSources.DefaultSort(source);
        return ProductReviewSources.SortColumns(source)[q.Sort.Field] + " " + q.Sort.Direction + " NULLS LAST";
    }

    // A page must be stable across identical requests, so the source order always ends with the row identity.
    private static string TieBreak(string source) => source switch
    {
        ProductReviewSources.Voice => "f.source_account asc, f.batch_id asc, f.page_no asc, f.ordinal asc",
        _ => "f.source_account asc, f.entity_key asc, f.batch_id asc, f.page_no asc"
    };

    private static object Echo(string source, ProductReviewQuery q)
    {
        var sort = q.Sort ?? ProductReviewSources.DefaultSortField(source);
        return new
        {
            terms = q.Terms,
            marketIds = q.MarketIds,
            productKeys = q.ProductKeys,
            startDate = q.StartDate,
            endDate = q.EndDate,
            stars = q.Stars,
            returnReasons = q.ReturnReasons,
            healths = q.Healths,
            sort = new { field = sort.Field, direction = sort.Direction },
            page = q.Page,
            pageSize = q.PageSize
        };
    }

    private static object MapRow(string source, Dictionary<string, object?> r) => source switch
    {
        ProductReviewSources.Reviews => new
        {
            rowKey = RowKey(source, r),
            batchId = r.S("batch_id"),
            id = r.S("id"),
            asin = r.S("asin"),
            reviewId = r.S("review_id"),
            star = r.S("star"),
            starFinal = r.S("star_final"),
            title = r.S("title"),
            content = r.S("content"),
            // The source 'product' value is not proven to be a SKU; it is passed on unchanged and unclaimed.
            product = r.S("product"),
            marketId = r.S("market_id"),
            reviewDate = r.S("review_date"),
            updateDate = r.S("update_date"),
            createTime = r.S("create_time"),
            productName = r.S("product_name"),
            listingTitle = r.S("listing_title"),
            productImgUrl = r.S("product_img_url"),
            categoryName = r.S("category_name"),
            countryName = r.S("country_name"),
            sellingManagerName = r.S("selling_manager_name"),
            verified = r.S("verified"),
            existImage = r.S("exist_image"),
            existVideo = r.S("exist_video"),
            helpfulNum = r.S("helpful_num"),
            state = r.S("state"),
            result = r.S("result"),
            reviewUrl = r.S("review_url"),
            asinUrl = r.S("asin_url")
        },
        ProductReviewSources.Returns => new
        {
            rowKey = RowKey(source, r),
            batchId = r.S("batch_id"),
            id = r.S("id"),
            sku = r.S("sku"),
            spu = r.S("spu"),
            asin = r.S("asin"),
            msku = r.S("msku"),
            fnsku = r.S("fnsku"),
            reason = r.S("reason"),
            status = r.S("status"),
            orderId = r.S("order_id"),
            imageUrl = r.S("image_url"),
            marketId = r.S("market_id"),
            quantity = Decimal(r.N("quantity")),
            createTime = r.S("create_time"),
            returnDate = r.S("return_date"),
            updateTime = r.S("update_time"),
            disposition = r.S("disposition"),
            productName = r.S("product_name"),
            categoryName = r.S("category_name"),
            listingTitle = r.S("listing_title"),
            purchaseDate = r.S("purchase_date"),
            variationAsin = r.S("variation_asin"),
            returnDateTime = r.S("return_datetime"),
            customerComments = r.S("customer_comments")
        },
        _ => new
        {
            rowKey = RowKey(source, r),
            batchId = r.S("batch_id"),
            id = r.S("id"),
            sku = r.S("sku"),
            asin = r.S("asin"),
            msku = r.S("msku"),
            fnsku = r.S("fnsku"),
            marketId = r.S("market_id"),
            marketName = r.S("market_name"),
            imageUrl = r.S("image_url"),
            itemName = r.S("item_name"),
            productName = r.S("product_name"),
            categoryName = r.S("category_name"),
            pcxHealth = r.S("pcx_health"),
            // ncxRate is already percentage points in the source; it is never scaled or recomputed here.
            ncxRate = Decimal(r.N("ncx_rate")),
            ncxCount = Decimal(r.N("ncx_count")),
            orderCount = Decimal(r.N("order_count")),
            lastUpdate = r.S("last_update"),
            updateTime = r.S("update_time"),
            mostCommonReturnReasonBucket = r.S("most_common_return_reason_bucket"),
            mostCommonReturnReasonBucketCount = Decimal(r.N("most_common_return_reason_bucket_count")),
            mostCommonReturnReasonBucketPercent = Decimal(r.N("most_common_return_reason_bucket_percent")),
            productReviews = Nested(r.S("product_reviews")),
            returnComments = Nested(r.S("return_comments")),
            returnSummaries = Nested(r.S("return_summaries")),
            returnReasonBuckets = Nested(r.S("return_reason_buckets"))
        }
    };

    // The nested arrays were reduced to their documented entry fields in the mart view; they are handed on as
    // JSON values so a null array stays null and an empty array stays empty.
    private static JsonNode? Nested(string? value) => value is null ? null : JsonNode.Parse(value);

    // A review or return key names the whole head identity, so the same source id in another source account or
    // scope can never resolve through it. A snapshot key names the snapshot location, so a refreshed snapshot
    // makes an old key unavailable rather than resolving it to another row.
    private static string RowKey(string source, Dictionary<string, object?> r) =>
        source == ProductReviewSources.Voice
            ? string.Join(':', source, Number(r, "batch_id"), Number(r, "page_no"), Number(r, "ordinal"))
            : string.Join(':', source, Number(r, "batch_id"), Number(r, "page_no"),
                Encode(r.S("source_account")), Encode(r.S("scope_base")), Encode(r.S("entity_key")));

    private static string Number(Dictionary<string, object?> row, string field) =>
        Convert.ToInt64(row[field], CultureInfo.InvariantCulture).ToString(CultureInfo.InvariantCulture);

    private static string Encode(string? value) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(value ?? "")).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string? Decode(string text)
    {
        var padded = text.Replace('-', '+').Replace('_', '/');
        padded = padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '=');
        try
        {
            return Encoding.UTF8.GetString(Convert.FromBase64String(padded));
        }
        catch (FormatException)
        {
            return null;
        }
    }

    private static async Task<IResult> Row(string source, string? rowKey, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!ProductReviewSources.ValidSource(source)) return Results.BadRequest(new { title = "Unknown Product Reviews source." });
        if (string.IsNullOrEmpty(rowKey) || rowKey.Length > ProductReviewSources.MaxRowKeyLength)
            return Results.BadRequest(new { title = "rowKey is required." });

        var parts = rowKey.Split(':');
        if (parts.Length < 4 || parts[0] != source)
            return Results.BadRequest(new { title = "rowKey does not belong to this source." });

        var args = new Dictionary<string, object?>();
        if (!long.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var batchId) ||
            !int.TryParse(parts[2], NumberStyles.None, CultureInfo.InvariantCulture, out var pageNo))
            return Results.BadRequest(new { title = "rowKey is malformed." });
        args["batch"] = batchId;
        args["page"] = pageNo;

        string filter;
        if (source == ProductReviewSources.Voice)
        {
            if (parts.Length != 4 || !int.TryParse(parts[3], NumberStyles.None, CultureInfo.InvariantCulture, out var ordinal))
                return Results.BadRequest(new { title = "rowKey is malformed." });
            args["ordinal"] = ordinal;
            filter = " WHERE batch_id = @batch AND page_no = @page AND ordinal = @ordinal";
        }
        else
        {
            if (parts.Length != 6) return Results.BadRequest(new { title = "rowKey is malformed." });
            var account = Decode(parts[3]);
            var scope = Decode(parts[4]);
            var entity = Decode(parts[5]);
            if (account is null || scope is null || entity is null)
                return Results.BadRequest(new { title = "rowKey is malformed." });
            args["account"] = account;
            args["scope"] = scope;
            args["entity"] = entity;
            filter = " WHERE batch_id = @batch AND page_no = @page AND source_account = @account" +
                     " AND scope_base = @scope AND entity_key = @entity";
        }

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var view = ProductReviewSources.View(source);
        // A key only ever resolves to the publication that produced it. A head that moved to a newer batch, or
        // a snapshot that has been refreshed, is unavailable instead of being substituted with another row.
        var rows = await Rows(db, "SELECT * FROM " + view + filter, args, ct);
        if (rows.Count == 0) return StaleRow(source);
        // An entity head keeps the batch that first published it, which is often older than the batch that is
        // published now, so an entity row is not required to sit in a current publication pointer.
        var publications = await Rows(db,
            "SELECT dataset, published_at, processed_at FROM mart.product_review_publications WHERE dataset = @dataset" +
            (source == ProductReviewSources.Voice ? " AND batch_id = @batch" : ""),
            new Dictionary<string, object?> { ["dataset"] = ProductReviewSources.Dataset(source), ["batch"] = batchId }, ct);
        if (source == ProductReviewSources.Voice && publications.Count == 0) return StaleRow(source);
        await tx.CommitAsync(ct);

        var response = Envelope(Array.Empty<object>(), 1, 1, 1, new { rowKey }, view,
            ProductReviewSources.Grain(source), Latest(publications, null), "partial",
            ProductReviewSources.Warnings(source));
        response["item"] = MapRow(source, rows[0]);
        response["processedAt"] = Iso(Processed(publications));
        response["columns"] = ProductReviewSources.Columns(source);
        return Results.Ok(response);
    }

    private static IResult StaleRow(string source) => Results.Json(new
    {
        title = "This row is no longer in the published data.",
        unavailableReason = source == ProductReviewSources.Voice
            ? "A customer voice key is only valid for the snapshot that produced it; the snapshot has been refreshed."
            : "The publication that produced this row has been replaced or is no longer current."
    }, statusCode: StatusCodes.Status404NotFound);
}
