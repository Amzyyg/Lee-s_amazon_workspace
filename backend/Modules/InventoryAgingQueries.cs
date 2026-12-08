using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class InventoryAgingQueries
{
    public static void MapInventoryAgingQueries(this WebApplication app) =>
        app.MapGet("/api/inventory/aging", Query);

    public static async Task<bool> IsInstalled(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db, """
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'mart' AND table_name = 'fba_inventory_current'
                  AND column_name = 'age_over_180') AS installed
            """, null, ct);
        return rows[0]["installed"] is true;
    }

    public static IResult NotInstalled() => Results.Problem(
        title: "FBA aging migration 0030 is not installed.", statusCode: 503);

    private static async Task<IResult> Query(string? shop, string? region, WorkbenchDbContext db, CancellationToken ct)
    {
        shop ??= "all";
        region ??= "all";
        if (shop is not ("all" or "AZ01" or "AZ12") || region is not ("all" or "UK" or "EU"))
            return Results.BadRequest(new { title = "Unknown inventory aging shop or region." });
        if (!await IsInstalled(db, ct)) return NotInstalled();

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var sellers = shop switch
        {
            "AZ01" => new[] { "A1JWOUE79MEWHZ" },
            "AZ12" => new[] { "AH9EW5IVXV3GY" },
            _ => new[] { "A1JWOUE79MEWHZ", "AH9EW5IVXV3GY" }
        };
        var args = new Dictionary<string, object?> { ["sellers"] = sellers, ["region"] = region };
        var data = await Rows(db, """
            SELECT f.* FROM mart.fba_inventory_current f
            WHERE f.source_account = 'jijia-main' AND f.warehouse_type = 'FBA'
              AND (@region = 'all' OR f.region = @region)
              AND EXISTS (SELECT 1 FROM mart.shops s
                  WHERE s.source_account = f.source_account AND s.warehouse_id = f.warehouse_id
                    AND s.seller_id = ANY(@sellers))
            ORDER BY f.batch_id, f.page_no, f.ordinal
            """, args, ct);
        var publication = (await Rows(db, """
            SELECT count(*) AS count, max(published_at) AS published_at
            FROM mart.fba_publications WHERE dataset = 'api_107' AND source_account = 'jijia-main'
            """, null, ct))[0];
        await tx.CommitAsync(ct);
        var published = publication.N("count") > 0;
        var asOf = (publication["published_at"] as DateTime?)?.ToString("O", CultureInfo.InvariantCulture);
        var rows = data.Select(r => new InventoryAgingRow(
            r.S("source_account")!, r.S("sku"), r.S("category_code"), r.S("category_name") ?? r.S("source_category_name"),
            r.N("available"), r.N("reserved"), r.N("inbound"), r.N("erp_awaiting_out"),
            r.N("erp_awaiting_shipment"), r.N("unsellable"), r.N("purchase_cost"), r.N("first_leg_cost"),
            r.N("age_0_30"), r.N("age_31_60"), r.N("age_61_90"), r.N("age_91_180"), r.N("age_over_180"))).ToArray();
        return Results.Ok(InventoryAgingCalculator.Calculate(rows, published, asOf, shop, region));
    }
}
