using System.Globalization;
using System.Text.Json;
using System.Xml;
using DocumentFormat.OpenXml.Packaging;
using Microsoft.AspNetCore.Mvc;
using Npgsql;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Api.Modules;

public static class SalesPersonnelQueries
{
    public static void MapSalesPersonnelQueries(this WebApplication app)
    {
        var actor = app.Environment.IsEnvironment("ServerPreview") ? "server-preview" : "local-preview";
        var group = app.MapGroup("/api/sales-personnel");
        group.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (SalesPersonnelException ex)
            {
                return ex.Status == 409
                    ? Results.Json(new { blockCode = ex.Code, detail = ex.Message, context = ex.Context }, statusCode: 409)
                    : Results.Problem(statusCode: ex.Status, title: ex.Code, detail: ex.Message);
            }
            catch (OperationsStore.StoreUnavailableException)
            {
                return Results.Problem(statusCode: 503, title: "moduleUnavailable", detail: "运营管理数据库连接不可用，请核对 OperationsConfig 配置。未确认的写入请先刷新核对，不要直接重复提交。");
            }
            catch (PostgresException ex) when (ex.SqlState is "42P01" or "42501" or "3F000")
            {
                return Results.Problem(statusCode: 503, title: "moduleNotReady", detail: "运营管理数据表或权限未就绪，请先按授权执行 0033_sales_personnel.sql 迁移。");
            }
            catch (NpgsqlException)
            {
                return Results.Problem(statusCode: 503, title: "databaseUnavailable", detail: "运营管理数据库操作未确认完成，请刷新核对后再决定是否提交；不会自动重试。");
            }
        });
        group.MapGet("/settings", async (SalesPersonnelStore store, CancellationToken ct) => Results.Ok(await store.SettingsAsync(ct)));
        group.MapPut("/settings", async (SpSettingsWrite body, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.SaveSettingsAsync(body, actor, ct)));
        group.MapGet("/months", async (SalesPersonnelStore store, CancellationToken ct) => Results.Ok(await store.MonthsAsync(ct)));
        group.MapGet("/rows", async (string? month, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.RowsAsync(month, ct)));
        group.MapGet("/rows/{rowId}", async (string rowId, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.DetailAsync(rowId, ct)));
        group.MapPost("/imports/preview", async (HttpRequest request, SalesPersonnelStore store, CancellationToken ct) =>
        {
            var (upload, _) = await Upload(request, ct);
            return Results.Ok(await WorkbookAction(() => store.PreviewAsync(upload, ct)));
        });
        group.MapPost("/imports", async (HttpRequest request, SalesPersonnelStore store, CancellationToken ct) =>
        {
            var (upload, form) = await Upload(request, ct);
            var mode = form["mode"].ToString();
            return Results.Ok(await WorkbookAction(() => store.ImportAsync(upload, form["revision"],
                string.IsNullOrEmpty(mode) ? "reject" : mode, actor, ct)));
        });
        group.MapPatch("/operators", async (SpOperatorsWrite body, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.AssignAsync(body, actor, ct)));
        group.MapDelete("/rows", async ([FromBody] SpDeleteWrite body, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.DeleteAsync(body, actor, ct)));
        group.MapDelete("/months/{month}", async (string month, string? revision, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.DeleteMonthAsync(month, revision, actor, ct)));
        group.MapPut("/rows/{rowId}", async (string rowId, SpCellsWrite body, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.SaveRowAsync(rowId, body, actor, ct)));
        group.MapPost("/rows", async (SpCellsWrite body, SalesPersonnelStore store, CancellationToken ct) =>
            Results.Ok(await store.SaveRowAsync(null, body, actor, ct)));
        group.MapGet("/export", async (string? months, string? revision, SalesPersonnelStore store, CancellationToken ct) =>
        {
            var file = await store.ExportAsync(months, revision, ct);
            return Results.File(file.Bytes, file.ContentType, file.FileName);
        });
    }

    private static async Task<(SpUpload Upload, IFormCollection Form)> Upload(HttpRequest request, CancellationToken ct)
    {
        if (!request.HasFormContentType) throw Bad("invalidUpload", "请使用 multipart/form-data 上传 Excel。");
        IFormCollection form;
        try { form = await request.ReadFormAsync(ct); }
        catch (InvalidDataException) { throw Bad("invalidUpload", "上传表单无效或超出文件大小限制。"); }
        var file = form.Files.GetFile("file");
        if (file is null || file.Length is <= 0 or > MaxFileBytes) throw Bad("invalidFile", "请选择不超过 20 MiB 的非空 XLSX 文件。");
        var name = file.FileName.Replace('\\', '/').Split('/').Last();
        if (!name.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)) throw Bad("invalidFile", "仅支持 XLSX 文件，请先转换后上传。");
        var headerRow = 1;
        if (form.ContainsKey("headerRow") && !int.TryParse(form["headerRow"], NumberStyles.None, CultureInfo.InvariantCulture, out headerRow))
            throw Bad("invalidHeader", "表头行必须是正整数。");
        Dictionary<string, int>? mapping = null;
        if (!string.IsNullOrEmpty(form["mapping"]))
        {
            try { mapping = JsonSerializer.Deserialize<Dictionary<string, int>>(form["mapping"].ToString(), Json)
                    ?? throw Bad("invalidMapping", "映射必须是字段到列号的 JSON 对象。"); }
            catch (JsonException) { throw Bad("invalidMapping", "映射必须是字段到列号的 JSON 对象。"); }
        }
        using var bytes = new MemoryStream();
        await file.CopyToAsync(bytes, ct);
        return (new(bytes.ToArray(), name, form["sheetName"], headerRow, mapping), form);
    }

    private static async Task<object> WorkbookAction(Func<Task<object>> action)
    {
        try { return await action(); }
        catch (Exception ex) when (ex is InvalidDataException or OpenXmlPackageException or XmlException or FormatException)
        {
            throw Bad("invalidWorkbook", "无法读取此 XLSX 的数据或格式，请在 Excel 中确认文件有效、未加密后重新保存。");
        }
    }
}
