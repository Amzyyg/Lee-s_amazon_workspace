using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class DataQueries
{
    public static void MapDataQueries(this WebApplication app)
    {
        app.MapGet("/api/data/datasets", Catalog);
        app.MapGet("/api/data/datasets/{datasetId}", DatasetDetail);
        app.MapGet("/api/data/datasets/{datasetId}/schema", Schema);
        app.MapGet("/api/data/datasets/{datasetId}/preview", Preview);
    }
    private static async Task<Dictionary<string, object?>?> Dataset(WorkbenchDbContext db, string id, CancellationToken ct) =>
        (await Rows(db, "SELECT * FROM mart.dataset_catalog WHERE dataset_id=@id", new Dictionary<string, object?> { ["id"] = id }, ct)).SingleOrDefault();
    private static async Task<IResult> Catalog(WorkbenchDbContext db, CancellationToken ct, string? text = null, string layer = "all")
    {
        text ??= "";
        if (text.Length > 200 || layer is not ("all" or "raw" or "core" or "mart")) return Results.BadRequest();
        var rows = await Rows(db, "SELECT * FROM mart.dataset_catalog WHERE (@layer='all' OR layer=@layer) AND (@q='' OR concat_ws(' ',dataset_id,display_name,description) ILIKE '%'||@q||'%') ORDER BY layer,dataset_id",
            new Dictionary<string, object?> { ["layer"] = layer, ["q"] = text }, ct);
        var data = rows.Select(r => new { datasetId = r.S("dataset_id"), displayName = r.S("display_name"), layer = r.S("layer"), description = r.S("description"),
            isProtected = (bool)r["protected"]!, protectionReason = (string?)null, rowCountEstimate = (long?)null,
            recordOrderingRule = r.S("ordering"), freshnessAsOf = (string?)null, allowlisted = true }).ToArray();
        return Results.Ok(Envelope(data, data.Length, 1, data.Length, new { text, layer }, "mart.dataset_catalog", "dataset"));
    }
    private static async Task<IResult> DatasetDetail(string datasetId, WorkbenchDbContext db, CancellationToken ct)
    {
        if (datasetId.Length > 128) return Results.BadRequest();
        var row = await Dataset(db, datasetId, ct); if (row is null) return Results.NotFound();
        var result = Envelope(Array.Empty<object>(), 1, 1, 1, new { datasetId }, "mart.dataset_catalog", "dataset");
        result["item"] = new { datasetId, displayName=row.S("display_name"), layer=row.S("layer"), description=row.S("description"),
            isProtected=(bool)row["protected"]!, protectionReason=(string?)null, rowCountEstimate=(long?)null,
            recordOrderingRule=row.S("ordering"),freshnessAsOf=(string?)null,allowlisted=true };
        return Results.Ok(result);
    }
    private static async Task<IResult> Schema(string datasetId, WorkbenchDbContext db, CancellationToken ct)
    {
        if (datasetId.Length > 128) return Results.BadRequest();
        if (await Dataset(db, datasetId, ct) is null) return Results.NotFound();
        var fields = await Rows(db, "SELECT * FROM mart.dataset_fields(@id)", new Dictionary<string, object?> { ["id"] = datasetId }, ct);
        var data = fields.Select(r => new { fieldName = r.S("field_name"), dataType = r.S("data_type"), explanation = r.S("explanation"), nullable = (bool)r["nullable"]!, isRedacted = false }).ToArray();
        return Results.Ok(Envelope(data, data.Length, 1, data.Length, new { datasetId }, datasetId, "schema"));
    }
    private static object Cell(JsonElement value)
    {
        var state = value.ValueKind switch { JsonValueKind.Null => "null", JsonValueKind.String when value.GetString() == "" => "emptyString",
            JsonValueKind.Number when value.TryGetDecimal(out var n) && n == 0 => "zero", _ => "present" };
        var full = value.ValueKind == JsonValueKind.Null ? null : value.ValueKind == JsonValueKind.String ? value.GetString() : value.GetRawText();
        return new { valueState = state, display = full is null ? "NULL" : full.Length > 180 ? full[..180] + "…" : full,
            fullValue = full, isJson = value.ValueKind is JsonValueKind.Object or JsonValueKind.Array, length = full?.Length };
    }
    private static async Task<IResult> Preview(string datasetId, WorkbenchDbContext db, CancellationToken ct, int page = 1, int pageSize = 50)
    {
        if (datasetId.Length > 128 || page is < 1 or > 100000 || pageSize is < 1 or > 200) return Results.BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var dataset = await Dataset(db, datasetId, ct); if (dataset is null) return Results.NotFound();
        var fields = await Rows(db, "SELECT field_name FROM mart.dataset_fields(@id)", new Dictionary<string, object?> { ["id"] = datasetId }, ct);
        var records = await Rows(db, "SELECT record::text AS json FROM mart.dataset_preview(@id,@page,@size)",
            new Dictionary<string, object?> { ["id"] = datasetId, ["page"] = page, ["size"] = pageSize }, ct);
        var data = records.Select(r => { using var doc = JsonDocument.Parse(r.S("json")!); return doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => Cell(p.Value)); }).ToArray();
        var envelope = Envelope(data, 0, page, pageSize, new { datasetId, page, pageSize }, datasetId, "preview");
        envelope["count"] = null; envelope["total"] = null;
        envelope["fields"] = fields.Select(f => f.S("field_name")).ToArray(); envelope["recordOrderingRule"] = dataset.S("ordering");
        envelope["warnings"] = new[] { "Preview rows are not a business-report total; raw shows published response pages, including nested data." };
        await tx.CommitAsync(ct); return Results.Ok(envelope);
    }
}
