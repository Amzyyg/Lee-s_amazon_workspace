using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class ShopListingQueries
{
    public static void MapShopListingQueries(this WebApplication app)
    {
        app.MapGet("/api/shops", Shops);
        app.MapGet("/api/shops/options", ShopOptions);
        app.MapGet("/api/listings", Listings);
        app.MapGet("/api/listings/options", ListingOptions);
        app.MapGet("/api/listings/{listingId}", Listing);
        app.MapGet("/api/listings/{listingId}/group", Group);
    }
    private static bool Valid(int page, int pageSize, params string?[] terms) =>
        page is >= 1 and <= 100000 && pageSize is >= 1 and <= 200 && terms.All(x => x is null || x.Length <= 200);

    private static async Task<IResult> Shops(WorkbenchDbContext db, CancellationToken ct, int page = 1,
        int pageSize = 50, string? text = null, string? search = null, string? country = null, string? authorizationState = null)
    {
        text ??= search ?? ""; country ??= ""; authorizationState ??= "";
        if (!Valid(page, pageSize, text, country, authorizationState)) return Results.BadRequest(new { title = "Invalid shop query" });
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?> { ["q"] = text, ["country"] = country, ["auth"] = authorizationState,
            ["take"] = pageSize, ["skip"] = (page - 1) * pageSize };
        const string filter = " WHERE (@q='' OR concat_ws(' ',market_id,market_name,store_name,seller_id,country_name) ILIKE '%'||@q||'%') AND (@country='' OR country_code=@country) AND (@auth='' OR api_state=@auth)";
        var totals = (await Rows(db, "SELECT count(*) AS count,max(published_at) AS asof FROM mart.shops" + filter, args, ct))[0];
        var source = await Rows(db, "SELECT * FROM mart.shops" + filter + " ORDER BY source_account,market_id LIMIT @take OFFSET @skip", args, ct);
        var rows = source.Select(r => new {
            shopId = r.S("market_id"), shopName = r.S("store_name") ?? r.S("market_name") ?? r.S("market_id"),
            siteId = r.S("market_id"), country = r.S("country_code") ?? "unknown", marketId = r.S("market_id"),
            sellerId = r.S("seller_id") ?? "", authorizationState = r.S("api_state") ?? "unknown",
            warehouseAssociations = r.S("warehouse_id") is { } wid ? new[] { new { warehouseId = wid, name = r.S("warehouse_name") } } : [],
            marketName = r.S("market_name"), storeName = r.S("store_name"), countryName = r.S("country_name"),
            marketState = r.S("market_state"), apiState = r.S("api_state"), adsState = r.S("ads_state"),
            warehouseId = r.S("warehouse_id"), warehouseName = r.S("warehouse_name"), publishedAt = r["published_at"]
        }).ToArray();
        await tx.CommitAsync(ct);
        return Results.Ok(Envelope(rows, (long)totals["count"]!, page, pageSize,
            new { text, country, authorizationState, page, pageSize }, "mart.shops", "shop", totals["asof"]));
    }
    private static async Task<IResult> ShopOptions(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db, "SELECT DISTINCT country_code,country_name,api_state,published_at FROM mart.shops", null, ct);
        return Results.Ok(new {
            countries = OptionSet(rows.Where(r => r.S("country_code") is not null).Select(r => (r.S("country_code")!, r.S("country_name") ?? r.S("country_code")!)), "mart.shops"),
            authorizationStates = OptionSet(rows.Where(r => r.S("api_state") is not null).Select(r => (r.S("api_state")!, r.S("api_state")!)), "mart.shops"),
            asOf = rows.Count == 0 ? null : rows.Max(r => r["published_at"] as DateTime?)
        });
    }
    private const string ListingWhere = " WHERE (@q='' OR concat_ws(' ',listing_id,asin,parent_asin,sku,msku,title) ILIKE '%'||@q||'%') AND (@asin='' OR asin ILIKE '%'||@asin||'%') AND (@sku='' OR concat_ws(' ',sku,msku) ILIKE '%'||@sku||'%') AND (@owner='' OR sales_manager ILIKE '%'||@owner||'%') AND (@status='' OR sales_state=@status) AND (@site='' OR market_id=@site)";
    private static object MapListing(Dictionary<string, object?> r, Func<Dictionary<string, object?>, decimal?>? price = null,
        string? appliedCurrency = null, Func<Dictionary<string, object?>, decimal?>? fee = null) => new {
        listingId = r.S("listing_id"), asin = r.S("asin"), parentAsin = r.S("parent_asin"), sku = r.S("sku"),
        msku = r.S("msku"), fnsku = r.S("fnsku"), title = r.S("title"), imageUrl = r.S("image_url"), brand = r.S("brand"),
        category = r.S("category_name"), owner = r.S("sales_manager"), productOwner = r.S("product_manager"),
        status = r.S("sales_state"), fulfillment = r.S("fulfillment"), currency = appliedCurrency ?? r.S("currency"),
        price = Decimal(price is null ? r.N("sale_price") : price(r)),
        stock = r.S("fulfillment")?.ToUpperInvariant() switch { "AFN" or "FBA" => r.N("fba_quantity"), "MFN" or "FBM" => r.N("fbm_quantity"), _ => null },
        stockSnapshotDate = (r["published_at"] as DateTime?)?.ToString("yyyy-MM-dd"),
        fees = Decimal(fee is null ? r.N("fee") : fee(r)), length = Decimal(r.N("length")), width = Decimal(r.N("width")), height = Decimal(r.N("height")),
        dimensionUnit = r.S("dimension_unit"), weight = Decimal(r.N("weight")), weightUnit = r.S("weight_unit"),
        avgUnits7 = Decimal(r.N("avg_seven_units")), avgUnits15 = Decimal(r.N("avg_fifteen_units")), avgUnits30 = Decimal(r.N("avg_thirty_units")),
        rating = Decimal(r.N("average_star")), reviewCount = r.N("review_quantity"), siteId = r.S("market_id"), shopId = r.S("market_id"),
        groupId = r.S("parent_listing_id") ?? r.S("listing_id"), marketId = r.S("market_id"),
        salesManager = r.S("sales_manager"), salesState = r.S("sales_state"),
        salePrice = Decimal(price is null ? r.N("sale_price") : price(r)),
        fbaQuantity = Decimal(r.N("fba_quantity")), fbmQuantity = Decimal(r.N("fbm_quantity")), publishedAt = r["published_at"],
        feeCurrency = appliedCurrency is null ? r.S("fee_currency") : (r.N("fee") is null ? r.S("fee_currency") : appliedCurrency)
    };
    // A listing price is a SNAPSHOT value: its only grounded rate date is the month the listings snapshot was
    // published, so that month's rate is used and the applied month is reported back. A listing whose currency or
    // snapshot date is unknown keeps an unknown price instead of being relabelled.
    private static async Task<(string Applied, ConversionTracker? Tracker, Func<Dictionary<string, object?>, decimal?>? Price,
        Func<Dictionary<string, object?>, decimal?>? Fee)>
        Pricing(WorkbenchDbContext db, IEnumerable<Dictionary<string, object?>> rows, string mode, CancellationToken ct)
    {
        if (mode == "original") return ("original", null, null, null);
        var list = rows.ToList();
        var months = list.SelectMany(row => new[] { (row["published_at"] as DateTime?)?.Date, (row["attributes_projected_at"] as DateTime?)?.Date })
            .Where(day => day is not null).Select(day => DateOnly.FromDateTime(day!.Value)).Distinct().ToList();
        var book = months.Count == 0 ? new RateBook() : await Currency.Load(db, list.Select(row => row.S("source_account")), months, ct);
        if (book.Count == 0) return ("original", null, null, null);
        var tracker = new ConversionTracker();
        decimal? Price(Dictionary<string, object?> row)
        {
            var price = row.N("sale_price");
            if (price is null) return null;
            if ((row["published_at"] as DateTime?)?.Date is not { } day) return null;
            var factor = Currency.Factor(book, row.S("source_account"), row.S("currency"), DateOnly.FromDateTime(day), mode, tracker);
            return factor is null ? null : price.Value * factor.Value;
        }
        // A fee is quoted in its own currency (fee_currency) and is only as old as its attributes projection, so it
        // is converted with that currency at that month rather than the listing price's month.
        decimal? Fee(Dictionary<string, object?> row)
        {
            var fee = row.N("fee");
            if (fee is null) return null;
            var currency = row.S("fee_currency");
            var day = (row["attributes_projected_at"] as DateTime?)?.Date ?? (row["published_at"] as DateTime?)?.Date;
            if (day is null) return null;
            var factor = Currency.Factor(book, row.S("source_account"), currency, DateOnly.FromDateTime(day.Value), mode, tracker);
            return factor is null ? null : fee.Value * factor.Value;
        }
        return (mode, tracker, Price, Fee);
    }
    private static async Task<IResult> Listings(WorkbenchDbContext db, CancellationToken ct, int page = 1, int pageSize = 50,
        string? text = null, string? search = null, string? asin = null, string? sku = null, string? owner = null,
        string? status = null, string? siteId = null, string? marketId = null, string? displayCurrency = "original")
    {
        text ??= search ?? ""; asin ??= ""; sku ??= ""; owner ??= ""; status ??= ""; siteId ??= marketId ?? "";
        if (!Valid(page, pageSize, text, asin, sku, owner, status, siteId) || !Currency.Valid(displayCurrency)) return Results.BadRequest(new { title = "Invalid listing query" });
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?> { ["q"] = text, ["asin"] = asin, ["sku"] = sku, ["owner"] = owner,
            ["status"] = status, ["site"] = siteId, ["take"] = pageSize, ["skip"] = (page - 1) * pageSize };
        var total = (await Rows(db, "SELECT count(*) AS count,max(published_at) AS asof FROM mart.listings_enriched" + ListingWhere, args, ct))[0];
        var data = await Rows(db, "SELECT * FROM mart.listings_enriched" + ListingWhere + " ORDER BY source_account,market_id,listing_id LIMIT @take OFFSET @skip", args, ct);
        var (applied, tracker, price, fee) = await Pricing(db, data, displayCurrency!, ct);
        await tx.CommitAsync(ct);
        var listingResponse = Envelope(data.Select(row => MapListing(row, price, applied == "original" ? null : applied, fee)).ToArray(), (long)total["count"]!, page, pageSize,
            new { text, asin, sku, owner, status, siteId, page, pageSize, displayCurrency }, "mart.listings", "listing", total["asof"],
            warnings: ["Dimensions and weight describe source packaging; original units are preserved. Missing attributes are unknown, not zero.",
                "Prices are converted at the month of the listings snapshot and fees at the month of their own attributes projection, not at the selected business date."]);
        listingResponse["conversion"] = Currency.Block(displayCurrency!, applied, tracker,
            Currency.Unconverted(displayCurrency!, tracker, tracker is not null));
        return Results.Ok(listingResponse);
    }
    private static async Task<IResult> ListingOptions(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db, "SELECT DISTINCT sales_manager,sales_state,market_id FROM mart.listings", null, ct);
        var shops = await Rows(db, "SELECT market_id,market_name FROM mart.shops", null, ct);
        return Results.Ok(new {
            owners = OptionSet(rows.Where(r => r.S("sales_manager") is not null).Select(r => (r.S("sales_manager")!, r.S("sales_manager")!)), "mart.listings"),
            statuses = OptionSet(rows.Where(r => r.S("sales_state") is not null).Select(r => (r.S("sales_state")!, r.S("sales_state")!)), "mart.listings"),
            sites = OptionSet(shops.Select(r => (r.S("market_id")!, r.S("market_name") ?? r.S("market_id")!)), "mart.shops"), asOf = (string?)null
        });
    }
    private static async Task<IResult> Listing(string listingId, WorkbenchDbContext db, CancellationToken ct,
        string? displayCurrency = "original")
    {
        if (listingId.Length > 128 || !Currency.Valid(displayCurrency)) return Results.BadRequest();
        var rows = await Rows(db, "SELECT * FROM mart.listings_enriched WHERE listing_id=@id ORDER BY market_id", new Dictionary<string, object?> { ["id"] = listingId }, ct);
        if (rows.Count == 0) return Results.NotFound();
        if (rows.Count != 1) return Results.Conflict(new { title = "Listing ID is ambiguous across source scopes" });
        var (applied, tracker, price, fee) = await Pricing(db, rows, displayCurrency!, ct);
        var result = Envelope(Array.Empty<object>(), 1, 1, 1, new { listingId, displayCurrency }, "mart.listings", "listing", rows[0]["published_at"]);
        result["item"] = MapListing(rows[0], price, applied == "original" ? null : applied, fee);
        result["conversion"] = Currency.Block(displayCurrency!, applied, tracker,
            Currency.Unconverted(displayCurrency!, tracker, tracker is not null));
        return Results.Ok(result);
    }
    private static async Task<IResult> Group(string listingId, WorkbenchDbContext db, CancellationToken ct,
        string? displayCurrency = "original")
    {
        if (listingId.Length > 128 || !Currency.Valid(displayCurrency)) return Results.BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var one = await Rows(db, "SELECT * FROM mart.listings_enriched WHERE listing_id=@id", new Dictionary<string, object?> { ["id"] = listingId }, ct);
        if (one.Count == 0) return Results.NotFound();
        if (one.Count != 1) return Results.Conflict(new { title = "Ambiguous listing identity" });
        var head = one[0]; var group = head.S("parent_listing_id") ?? listingId;
        var rows = await Rows(db, "SELECT * FROM mart.listings_enriched WHERE source_account=@account AND market_id=@market AND (listing_id=@group OR parent_listing_id=@group) ORDER BY listing_id",
            new Dictionary<string, object?> { ["account"] = head.S("source_account"), ["market"] = head.S("market_id"), ["group"] = group }, ct);
        var (applied, tracker, price, fee) = await Pricing(db, rows, displayCurrency!, ct);
        var envelope = Envelope(Array.Empty<object>(), rows.Count, 1, rows.Count, new { listingId, displayCurrency }, "mart.listings", "listingGroup", head["published_at"]);
        envelope["item"] = new { groupId = group, snapshotDate = (head["published_at"] as DateTime?)?.ToString("yyyy-MM-dd"),
            parentAsin = head.S("parent_asin"), relationSource = "source parent_listing_id",
            members = rows.Select(row => MapListing(row, price, applied == "original" ? null : applied, fee)).ToArray() };
        envelope["conversion"] = Currency.Block(displayCurrency!, applied, tracker,
            Currency.Unconverted(displayCurrency!, tracker, tracker is not null));
        await tx.CommitAsync(ct); return Results.Ok(envelope);
    }
}
