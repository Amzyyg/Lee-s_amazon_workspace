using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

public static class BasicDataEndpoints
{
    public static void MapBasicData(this WebApplication app)
    {
        app.MapGet("/api/shops", Shops);
        app.MapGet("/api/listings", Listings);
    }

    private static bool Valid(int page, int pageSize, string? search) =>
        page is >= 1 and <= 100_000 && pageSize is >= 1 and <= 100 && (search?.Length ?? 0) <= 100;

    private static async Task<IResult> Shops(WorkbenchDbContext db, CancellationToken ct,
        int page = 1, int pageSize = 50, string? search = null)
    {
        if (!Valid(page, pageSize, search))
            return Results.Problem(statusCode: 400, title: "页码、每页条数或搜索长度不正确。");
        // Counts and rows see the same publication snapshot while Qinglong is writing.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var query = db.Shops.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(x => x.MarketId.Contains(term) ||
                (x.MarketName != null && x.MarketName.Contains(term)) ||
                (x.StoreName != null && x.StoreName.Contains(term)) ||
                (x.CountryName != null && x.CountryName.Contains(term)));
        }
        var total = await query.CountAsync(ct);
        var rows = await query.OrderBy(x => x.SourceAccount).ThenBy(x => x.MarketId)
            .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var lastPublishedAt = await db.Shops.MaxAsync(x => (DateTime?)x.PublishedAt, ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { rows, total, page, pageSize, lastPublishedAt, source = "mart.shops" });
    }

    private static async Task<IResult> Listings(WorkbenchDbContext db, CancellationToken ct,
        int page = 1, int pageSize = 50, string? search = null, string? marketId = null)
    {
        if (!Valid(page, pageSize, search) || (marketId?.Length ?? 0) > 100)
            return Results.Problem(statusCode: 400, title: "页码、每页条数或筛选参数不正确。");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var query = db.Listings.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(marketId)) query = query.Where(x => x.MarketId == marketId);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(x => x.ListingId.Contains(term) ||
                (x.Asin != null && x.Asin.Contains(term)) || (x.Sku != null && x.Sku.Contains(term)) ||
                (x.Msku != null && x.Msku.Contains(term)) || (x.Title != null && x.Title.Contains(term)));
        }
        var total = await query.CountAsync(ct);
        var pageRows = query.OrderBy(x => x.SourceAccount).ThenBy(x => x.MarketId).ThenBy(x => x.ListingId)
            .Skip((page - 1) * pageSize).Take(pageSize);
        var records = await (from listing in pageRows
            join shop in db.Shops on new { listing.SourceAccount, listing.MarketId }
                equals new { shop.SourceAccount, shop.MarketId } into shops
            from shop in shops.DefaultIfEmpty()
            orderby listing.SourceAccount, listing.MarketId, listing.ListingId
            select new { Listing = listing, MarketName = shop.MarketName, StoreName = shop.StoreName }).ToListAsync(ct);
        // This is observed coverage, not proof every configured market completed (empty batches have no rows).
        var marketsWithRows = await db.Listings.Select(x => new { x.SourceAccount, x.MarketId }).Distinct().CountAsync(ct);
        var knownMarkets = await db.Shops.CountAsync(ct);
        var lastPublishedAt = await db.Listings.MaxAsync(x => (DateTime?)x.PublishedAt, ct);
        var rows = records.Select(x => new {
            x.Listing.SourceAccount, x.Listing.ListingId, x.Listing.MarketId, x.MarketName, x.StoreName,
            x.Listing.Asin, x.Listing.ParentAsin, x.Listing.Sku, x.Listing.Msku, x.Listing.Title,
            x.Listing.Brand, x.Listing.SalesState, x.Listing.SalesManager, x.Listing.Currency,
            salePrice = x.Listing.SalePrice?.ToString(CultureInfo.InvariantCulture),
            fbaQuantity = x.Listing.FbaQuantity?.ToString(CultureInfo.InvariantCulture),
            fbmQuantity = x.Listing.FbmQuantity?.ToString(CultureInfo.InvariantCulture), x.Listing.PublishedAt
        }).ToArray();
        await tx.CommitAsync(ct);
        return Results.Ok(new { rows, total, page, pageSize, marketsWithRows, knownMarkets, lastPublishedAt,
            source = "mart.listings", coverageNote = "仅显示成功发布的批次；有记录站点数不等于采集完成数。" });
    }
}
