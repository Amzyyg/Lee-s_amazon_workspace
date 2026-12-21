using System.Data;
using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class InventoryEvidenceQueries
{
    public static void MapInventoryEvidenceQueries(this WebApplication app)
    {
        app.MapGet("/api/inventory/evidence", Get);
        app.MapGet("/api/inventory/reconciliation", InventoryReconciliationQueries.Get);
        app.MapPost("/api/inventory/reconciliation/page", InventoryReconciliationQueries.Page);
    }

    private static string? Problem(IQueryCollection query, out int page, out int pageSize, out string groupBy)
    {
        page = 1;
        pageSize = 50;
        groupBy = query["groupBy"].FirstOrDefault() ?? "warehouse";
        if (query["groupBy"].Count > 1 || groupBy is not ("warehouse" or "sku") ||
            (groupBy == "sku" && query.ContainsKey("warehouseId")))
            return "Invalid inventory grouping.";
        foreach (var key in new[] { "sourceAccount", "warehouseId", "sku", "kind" })
        {
            if (groupBy == "sku" && key == "warehouseId") continue;
            var values = query[key];
            if (values.Count != 1 || string.IsNullOrWhiteSpace(values[0]) ||
                values[0]!.Length > 200 || values[0]!.Any(char.IsControl))
                return groupBy == "sku" ? "One exact account, SKU and kind are required."
                    : "One exact account, warehouse, SKU and kind are required.";
        }
        var kind = query["kind"][0];
        if (kind is not ("plan" or "order" or "delivery" or "shipment"))
            return "Unknown inventory evidence kind.";
        if (kind == "shipment" && (groupBy == "sku" || query["warehouseId"][0] is not ("21" or "22" or "37" or "38")))
            return "Invalid shipment warehouse.";
        if (query.TryGetValue("page", out var pages) &&
            (pages.Count != 1 || !int.TryParse(pages[0], NumberStyles.None, CultureInfo.InvariantCulture, out page)
                || page is < 1 or > 100000))
            return "Invalid page.";
        if (query.TryGetValue("pageSize", out var sizes) &&
            (sizes.Count != 1 || !int.TryParse(sizes[0], NumberStyles.None, CultureInfo.InvariantCulture, out pageSize)
                || pageSize is < 1 or > 100))
            return "Invalid page size.";
        return null;
    }

    private static async Task<IResult> Get(HttpRequest request, WorkbenchDbContext db, CancellationToken ct)
    {
        var query = request.Query;
        var problem = Problem(query, out var page, out var pageSize, out var groupBy);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var kind = query["kind"][0];
        var shipment = kind == "shipment";
        var inventory = shipment ? "mart.fba_inventory_current" : "mart.domestic_inventory_current";
        var args = new Dictionary<string, object?>
        {
            ["account"] = query["sourceAccount"][0], ["warehouse"] = query["warehouseId"].FirstOrDefault(),
            ["sku"] = query["sku"][0], ["kind"] = kind,
            ["take"] = pageSize, ["skip"] = (page - 1) * pageSize
        };
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
            var published = await Rows(db, "SELECT 1 FROM " + inventory +
                " WHERE source_account = @account AND (@warehouse::text IS NULL OR warehouse_id = @warehouse) AND sku = @sku LIMIT 1", args, ct);
            var result = (await Rows(db, EvidenceSql(shipment, groupBy == "sku"), args, ct))[0];
            if (published.Count == 0 && result["total"] is 0L)
                return Results.NotFound(new { title = "Published inventory row unavailable." });

            await tx.CommitAsync(ct);
            return Results.Ok(new
            {
                rows = JsonSerializer.Deserialize<JsonElement>(result.S("rows")!),
                total = result["total"], page, pageSize, groupBy,
                coverage = "observedOnly",
                unmappedRows = result["unmapped_rows"],
                summary = shipment ? new
                {
                    active = result["active"], pending = result["pending"],
                    closed = result["closed"], unknown = result["unknown_count"],
                    inTransit = result.S("in_transit"), overReceived = result.S("over_received"),
                    missingActiveQuantities = result["missing_active"]
                } : null
            });
        }
        catch (NpgsqlException)
        {
            return Results.Problem(title: "Inventory evidence is unavailable.", statusCode: 503);
        }
    }

    private static string EvidenceSql(bool shipment, bool bySku)
    {
        var view = shipment ? "mart.inventory_shipment_lines" : "mart.inventory_purchase_lines";
        var warehouse = bySku ? ", warehouse_id AS \"warehouseId\"" : "";
        var quantities = shipment ? """
            , detail->>'bucket' AS bucket
            , CASE WHEN jsonb_typeof(detail->'inTransit') = 'string'
                    AND detail->>'inTransit' ~ '^[0-9]{1,200}([.][0-9]{1,200})?$'
                   THEN (detail->>'inTransit')::numeric END AS in_transit
            , CASE WHEN jsonb_typeof(detail->'overReceived') = 'string'
                    AND detail->>'overReceived' ~ '^[0-9]{1,200}([.][0-9]{1,200})?$'
                   THEN (detail->>'overReceived')::numeric END AS over_received
            """ : "";
        var summary = shipment ? """
            , count(*) FILTER (WHERE bucket = 'active') AS active
            , count(*) FILTER (WHERE bucket = 'pending') AS pending
            , count(*) FILTER (WHERE bucket = 'closed') AS closed
            , count(*) FILTER (WHERE bucket IS NULL OR bucket NOT IN ('active', 'pending', 'closed')) AS unknown_count
            , (sum(in_transit) FILTER (WHERE bucket = 'active'))::text AS in_transit
            , (sum(over_received) FILTER (WHERE bucket = 'active'))::text AS over_received
            , count(*) FILTER (WHERE bucket = 'active' AND (in_transit IS NULL OR over_received IS NULL)) AS missing_active
            """ : "";

        // Unmapped counts describe the account/SKU/kind only. No such line participates in warehouse evidence.
        return $"""
            WITH scoped AS MATERIALIZED (
                SELECT warehouse_id, kind, document_code, line_id, observed_at, detail
                FROM {view}
                WHERE source_account = @account AND sku = @sku AND kind = @kind
                  AND (@warehouse::text IS NULL OR warehouse_id = @warehouse OR warehouse_id IS NULL)
            ), matched AS MATERIALIZED (
                SELECT warehouse_id, kind, document_code, line_id, observed_at, detail
                       {quantities}
                FROM scoped WHERE @warehouse::text IS NULL OR warehouse_id = @warehouse
            ), page_rows AS (
                SELECT kind, document_code AS "documentCode", line_id AS "lineId", observed_at AS "observedAt", detail
                       {warehouse}
                FROM matched
                ORDER BY observed_at DESC NULLS LAST, document_code, line_id
                LIMIT @take OFFSET @skip
            )
            SELECT count(*) AS total,
                   (SELECT count(*) FROM scoped WHERE warehouse_id IS NULL) AS unmapped_rows,
                   (SELECT coalesce(jsonb_agg(p ORDER BY p."observedAt" DESC NULLS LAST, p."documentCode", p."lineId"),
                                    '[]'::jsonb)::text FROM page_rows p) AS rows
                   {summary}
            FROM matched
            """;
    }
}
