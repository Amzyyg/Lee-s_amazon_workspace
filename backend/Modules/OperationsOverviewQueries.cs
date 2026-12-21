using System.Data;
using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public sealed record OperationsPeriodFilter(DateOnly StartDate, DateOnly EndDate, string Category, string Shop, string Owner = "");

// New reference workspace; the existing /api/overview/query and its inventory/advertising consumers are untouched.
public static class OperationsOverviewQueries
{
    public static void MapOperationsOverviewQueries(this WebApplication app)
    {
        OperationsMonthlyOverview.Map(app);
        app.MapGet("/api/operations/overview", async (HttpRequest request, WorkbenchDbContext db, OverviewResultCache cache, CancellationToken ct) =>
        {
            string[] allowed = ["startDate", "endDate", "category", "shop", "owner"];
            var businessDay = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
            if (request.Query.Any(p => !allowed.Contains(p.Key, StringComparer.Ordinal) || p.Value.Count != 1)
                || !TryPeriod(request.Query["startDate"].FirstOrDefault(), request.Query["endDate"].FirstOrDefault(),
                    request.Query["category"].FirstOrDefault(), request.Query["shop"].FirstOrDefault(),
                    businessDay, out var filter))
                return Error(400, "INVALID_REQUEST", "请检查日期、品类和店铺筛选参数，日期不能晚于今天。");
            var owner = request.Query["owner"].FirstOrDefault()?.Trim() ?? "";
            if (owner.Length > 64) return Error(400, "INVALID_REQUEST", "请检查日期、品类和店铺筛选参数，日期不能晚于今天。");
            filter = filter! with { Owner = owner };
            try
            {
                await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
                var key = await cache.BeginAsync(db, request.HttpContext, filter!, businessDay, ct);
                var cached = key is null ? null : await cache.ReadAsync(key, ct);
                if (cached is not null)
                {
                    await tx.CommitAsync(ct);
                    request.HttpContext.Response.Headers["X-Yfn-Overview-Cache"] = "hit";
                    return Results.Text(cached, SalesSnapshotResultCache.JsonContentType);
                }
                var rows = await Rows(db, OperationsOverviewSql.Period, new Dictionary<string, object?>
                {
                    ["p1"] = filter!.StartDate, ["p2"] = filter.EndDate, ["p3"] = filter.Category, ["p4"] = filter.Shop,
                    ["p5"] = filter.Owner,
                }, ct);
                await tx.CommitAsync(ct);
                var response = MapPeriod(rows.Single(), filter!);
                var diagnostic = "bypass";
                if (key is not null && response["dataStatus"] is "available" or "partial")
                {
                    var stored = await cache.WriteAsync(key, SalesSnapshotResultCache.Serialize(response), ct);
                    diagnostic = stored ? "stored" : "bypass";
                }
                request.HttpContext.Response.Headers["X-Yfn-Overview-Cache"] = diagnostic;
                return Results.Ok(response);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex)
            {
                app.Logger.LogWarning("Operations overview read failed ({ExceptionType})", ex.GetType().Name);
                return Error(503, "DATA_UNAVAILABLE", "经营数据读取失败或超时，请稍后重试。");
            }
        });
    }

    public static bool TryPeriod(string? start, string? end, string? category, string? shop, DateOnly today,
        out OperationsPeriodFilter? filter)
    {
        filter = null;
        category ??= "all"; shop ??= "all";
        if (category is not ("all" or "hose" or "tools") || shop is not ("all" or "01" or "12")
            || start?.Length != 10 || end?.Length != 10
            || !DateOnly.TryParseExact(start, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var from)
            || !DateOnly.TryParseExact(end, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var to)
            || from > to || to > today) return false;
        // The reference explicitly allows custom multi-year ranges; preserve that contract, without adding a span limit.
        filter = new(from, to, category, shop);
        return true;
    }

    public static Dictionary<string, object?> MapPeriod(Dictionary<string, object?> row, OperationsPeriodFilter filter)
    {
        var quality = JsonNode.Parse(row.S("quality")!)!.AsObject();
        var coverage = JsonNode.Parse(row.S("coverage")!)!.AsObject();
        var warnings = new List<string>();
        if (coverage["missingDates"]!.AsArray().Count > 0) warnings.Add("所选期间存在未发布报表的日期，缺失日期未补零。");
        if (quality["missingFx"]!.GetValue<bool>()) warnings.Add("部分记录缺少该账户当月有效汇率，受影响金额与比例暂不可用。");
        if (quality["missingSourceValues"]!.GetValue<bool>()) warnings.Add("部分记录的原始指标为空，受影响汇总暂不可用，未按零计算。");
        if (quality["shopGap"]!.GetValue<bool>()) warnings.Add("部分记录的店铺站点信息缺失或不唯一，相关展示或人员匹配不完整。");
        var result = new Dictionary<string, object?>
        {
            ["filters"] = filter, ["currency"] = "CNY", ["coverage"] = coverage, ["warnings"] = warnings,
            ["dataStatus"] = !quality["hasFacts"]!.GetValue<bool>() ? "empty" : warnings.Count > 0 ? "partial" : "available",
        };
        foreach (var key in new[] { "summary", "trend", "sites", "categories", "owners" }) result[key] = JsonNode.Parse(row.S(key)!);
        return result;
    }

    private static IResult Error(int status, string code, string message) => Results.Json(
        new { title = code, message, detail = message, error = new { code, message } }, statusCode: status);
}
