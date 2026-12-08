using Microsoft.EntityFrameworkCore;

namespace Yfn.Workbench.Api.Infrastructure;

// Keyless, no-tracking mappings read only the currently published mart views.
public sealed class WorkbenchDbContext(DbContextOptions<WorkbenchDbContext> options) : DbContext(options)
{
    public DbSet<ShopRow> Shops => Set<ShopRow>();
    public DbSet<ListingRow> Listings => Set<ListingRow>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var shops = model.Entity<ShopRow>();
        shops.HasNoKey().ToView("shops", "mart");
        shops.Property(x => x.SourceAccount).HasColumnName("source_account");
        shops.Property(x => x.MarketId).HasColumnName("market_id");
        shops.Property(x => x.MarketName).HasColumnName("market_name");
        shops.Property(x => x.StoreName).HasColumnName("store_name");
        shops.Property(x => x.SellerId).HasColumnName("seller_id");
        shops.Property(x => x.CountryCode).HasColumnName("country_code");
        shops.Property(x => x.CountryName).HasColumnName("country_name");
        shops.Property(x => x.WarehouseId).HasColumnName("warehouse_id");
        shops.Property(x => x.WarehouseName).HasColumnName("warehouse_name");
        shops.Property(x => x.MarketState).HasColumnName("market_state");
        shops.Property(x => x.ApiState).HasColumnName("api_state");
        shops.Property(x => x.AdsState).HasColumnName("ads_state");
        shops.Property(x => x.PublishedAt).HasColumnName("published_at");

        var listings = model.Entity<ListingRow>();
        listings.HasNoKey().ToView("listings", "mart");
        listings.Property(x => x.SourceAccount).HasColumnName("source_account");
        listings.Property(x => x.ListingId).HasColumnName("listing_id");
        listings.Property(x => x.MarketId).HasColumnName("market_id");
        listings.Property(x => x.Asin).HasColumnName("asin");
        listings.Property(x => x.ParentAsin).HasColumnName("parent_asin");
        listings.Property(x => x.Sku).HasColumnName("sku");
        listings.Property(x => x.Msku).HasColumnName("msku");
        listings.Property(x => x.Title).HasColumnName("title");
        listings.Property(x => x.Brand).HasColumnName("brand");
        listings.Property(x => x.SalesState).HasColumnName("sales_state");
        listings.Property(x => x.SalesManager).HasColumnName("sales_manager");
        listings.Property(x => x.Currency).HasColumnName("currency");
        listings.Property(x => x.SalePrice).HasColumnName("sale_price");
        listings.Property(x => x.FbaQuantity).HasColumnName("fba_quantity");
        listings.Property(x => x.FbmQuantity).HasColumnName("fbm_quantity");
        listings.Property(x => x.PublishedAt).HasColumnName("published_at");
    }
}

public sealed class ShopRow
{
    public string SourceAccount { get; set; } = "";
    public string MarketId { get; set; } = "";
    public string? MarketName { get; set; }
    public string? StoreName { get; set; }
    public string? SellerId { get; set; }
    public string? CountryCode { get; set; }
    public string? CountryName { get; set; }
    public string? WarehouseId { get; set; }
    public string? WarehouseName { get; set; }
    public string? MarketState { get; set; }
    public string? ApiState { get; set; }
    public string? AdsState { get; set; }
    public DateTime PublishedAt { get; set; }
}

public sealed class ListingRow
{
    public string SourceAccount { get; set; } = "";
    public string ListingId { get; set; } = "";
    public string MarketId { get; set; } = "";
    public string? Asin { get; set; }
    public string? ParentAsin { get; set; }
    public string? Sku { get; set; }
    public string? Msku { get; set; }
    public string? Title { get; set; }
    public string? Brand { get; set; }
    public string? SalesState { get; set; }
    public string? SalesManager { get; set; }
    public string? Currency { get; set; }
    public decimal? SalePrice { get; set; }
    public long? FbaQuantity { get; set; }
    public long? FbmQuantity { get; set; }
    public DateTime PublishedAt { get; set; }
}
