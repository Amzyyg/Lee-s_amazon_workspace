using System.Data;
using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.FbaDistributionCalculator;

namespace Yfn.Workbench.Api.Modules;

public static class FbaDistributionQueries
{
    public static void MapFbaDistributionQueries(this WebApplication app)
    {
        app.MapGet("/api/inventory/fba/distribution/options", Options);
        app.MapGet("/api/inventory/fba/distribution/query", Query);
        app.MapGet("/api/inventory/fba/distribution/detail", DetailQuery);
    }
    private static IResult Error(string code, string message, int status = 400) =>
        Results.Json(new { code, message }, statusCode: status);
    private static bool ValidScope(string? account, string? warehouse) =>
        !string.IsNullOrWhiteSpace(account) && account.Length <= 200 && !string.IsNullOrWhiteSpace(warehouse) && warehouse.Length <= 200;
    private sealed class ReadLimitException : Exception { }
    private static void CheckLimit(int count) { if (count > ReadLimit) throw new ReadLimitException(); }
    private static IResult LimitError() => Error("readLimit", "必要来源记录超过20000行，本次不返回不完整的库存合计；请联系维护人员处理该仓库范围。", 503);
    private static string? Iso(Dictionary<string, object?> r, string field) =>
        r.TryGetValue(field, out var value) && value is DateTime date ? date.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture) : null;

    // Dates come from actual rows, not publication dates. Publications also retain known empty scopes.
    private const string ScopeSql = """
        WITH d AS (
          SELECT source_account,warehouse_id,max(warehouse_name) warehouse_name,max(report_date) report_date,
                 max(published_at) published_at
          FROM mart.fba_daily_ledger
          WHERE warehouse_id IS NOT NULL AND (@account::text IS NULL OR source_account=@account::text)
            AND (@warehouse::text IS NULL OR warehouse_id=@warehouse::text)
          GROUP BY source_account,warehouse_id
        ), m AS (
          SELECT source_account,warehouse_id,max(warehouse_name) warehouse_name,max(report_date) report_date,
                 max(published_at) published_at
          FROM mart.fba_movement_event
          WHERE warehouse_id IS NOT NULL AND (@account::text IS NULL OR source_account=@account::text)
            AND (@warehouse::text IS NULL OR warehouse_id=@warehouse::text)
          GROUP BY source_account,warehouse_id
        ), p AS (
          SELECT source_account,w.warehouse_id,
                 max(business_date) FILTER(WHERE dataset='api_177') ledger_date,
                 max(business_date) FILTER(WHERE dataset='api_180') movement_date,
                 max(published_at) FILTER(WHERE dataset='api_177') ledger_at,
                 max(published_at) FILTER(WHERE dataset='api_180') movement_at
          FROM mart.fba_publications CROSS JOIN LATERAL unnest(warehouse_ids) w(warehouse_id)
          WHERE dataset IN ('api_177','api_180') AND (@account::text IS NULL OR source_account=@account::text)
            AND (@warehouse::text IS NULL OR w.warehouse_id=@warehouse::text)
          GROUP BY source_account,w.warehouse_id
        ), k AS (
          SELECT source_account,warehouse_id FROM d UNION SELECT source_account,warehouse_id FROM m
          UNION SELECT source_account,warehouse_id FROM p
        )
        SELECT k.source_account,k.warehouse_id,coalesce(d.warehouse_name,m.warehouse_name) warehouse_name,
               d.report_date,m.report_date movement_date,p.ledger_date ledger_publication_date,
               p.movement_date movement_publication_date,
               greatest(d.published_at,p.ledger_at) ledger_at,greatest(m.published_at,p.movement_at) movement_at
        FROM k LEFT JOIN d USING(source_account,warehouse_id) LEFT JOIN m USING(source_account,warehouse_id)
        LEFT JOIN p USING(source_account,warehouse_id)
        ORDER BY k.source_account,k.warehouse_id
        """;
    private static async Task<FbdScope[]> Scopes(WorkbenchDbContext db, string? account, string? warehouse, CancellationToken ct)
    {
        var rows = await Rows(db, ScopeSql, new Dictionary<string, object?> { ["account"] = account, ["warehouse"] = warehouse }, ct);
        return rows.Select(r => new FbdScope(r.S("source_account")!, r.S("warehouse_id")!, r.S("warehouse_name"),
            RowDay(r), RowDay(r, "movement_date"), RowDay(r, "ledger_publication_date"), RowDay(r, "movement_publication_date"),
            Iso(r, "ledger_at"), Iso(r, "movement_at"), "options-only")).ToArray();
    }
    private static async Task<IResult> Options(WorkbenchDbContext db, CancellationToken ct)
    {
        var scopes = await Scopes(db, null, null, ct);
        return Results.Ok(new FbdOptions(scopes, TodayStamp(),
            ["每次查询一个来源账户及一个库存仓库池；国家表示库存所在国家，不是销售站点分配。"]));
    }
    private sealed record Snapshot(FbdScope Scope, Dictionary<string, object?>[] Ledger,
        List<Dictionary<string, object?>> Publications, DateOnly? Start, DateOnly? End);
    private static async Task<Snapshot?> LoadSnapshot(WorkbenchDbContext db, string account, string warehouse, CancellationToken ct)
    {
        var scope = (await Scopes(db, account, warehouse, ct)).SingleOrDefault();
        if (scope is null) return null;
        if (scope.ReportDate is null) return new(scope with { SnapshotVersion = "unavailable" }, [], [], null, null);
        var start = DateOnly.ParseExact(scope.ReportDate, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var endText = new[] { scope.ReportDate, scope.LatestMovementDate, scope.LatestMovementPublicationDate,
            scope.LatestLedgerPublicationDate }.Where(d => d is not null).Max(StringComparer.Ordinal)!;
        var end = DateOnly.ParseExact(endText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var args = new Dictionary<string, object?> { ["account"] = account, ["warehouse"] = warehouse, ["start"] = start, ["end"] = end };
        var ledger = await Rows(db, """
            SELECT DISTINCT ON (batch_id,page_no,ordinal) * FROM mart.fba_daily_ledger
            WHERE source_account=@account AND warehouse_id=@warehouse AND report_date=@start
            ORDER BY batch_id,page_no,ordinal LIMIT 20001
            """, args, ct);
        CheckLimit(ledger.Count);
        var publications = await Rows(db, """
            SELECT dataset,source_account,batch_id,business_date,published_at,warehouse_ids
            FROM mart.fba_publications
            WHERE source_account=@account AND @warehouse=ANY(warehouse_ids) AND dataset IN ('api_177','api_180')
              AND business_date BETWEEN @start AND @end
            ORDER BY dataset,business_date,batch_id LIMIT 20001
            """, args, ct);
        CheckLimit(publications.Count);
        var movementBatches = await Rows(db, """
            SELECT DISTINCT batch_id FROM mart.fba_movement_event
            WHERE source_account=@account AND warehouse_id=@warehouse AND report_date BETWEEN @start AND @end
            ORDER BY batch_id LIMIT 20001
            """, args, ct);
        CheckLimit(movementBatches.Count);
        var version = JsonSerializer.Serialize(new object?[]
        {
            scope.ReportDate, scope.LatestMovementDate, scope.LatestLedgerPublicationDate, scope.LatestMovementPublicationDate,
            ledger.Select(r => r.S("batch_id")).Distinct().Order(StringComparer.Ordinal).ToArray(),
            movementBatches.Select(r => r.S("batch_id")).Order(StringComparer.Ordinal).ToArray(),
            publications.Select(r => new[] { r.S("dataset"), r.S("batch_id"), RowDay(r, "business_date") }).ToArray()
        });
        return new(scope with { SnapshotVersion = version }, ledger.ToArray(), publications, start, end);
    }
    private static async Task<IResult> Query(HttpRequest request, WorkbenchDbContext db, CancellationToken ct)
    {
        var account = request.Query["sourceAccount"].ToString();
        var warehouse = request.Query["warehouseId"].ToString();
        var text = request.Query["text"].ToString().Trim();
        if (!ValidScope(account, warehouse)) return Error("invalidScope", "必须选择一个来源账户和库存仓库。");
        if (text.Length > 200) return Error("invalidText", "商品搜索最多200字符。");
        if (!int.TryParse(request.Query["page"].FirstOrDefault() ?? "1", out var page) || page < 1 || page > 100000 ||
            !int.TryParse(request.Query["pageSize"].FirstOrDefault() ?? "50", out var pageSize) || pageSize is not (25 or 50 or 100 or 200))
            return Error("invalidPage", "page须为1至100000，pageSize可选25、50、100或200。");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        try
        {
            var snapshot = await LoadSnapshot(db, account, warehouse, ct);
            if (snapshot is null) return Error("unknownScope", "未找到该账户／仓库的已发布报表。", 404);
            var covered = snapshot.Publications.Any(r => r.S("dataset") == "api_177" && RowDay(r, "business_date") == snapshot.Scope.ReportDate);
            return Results.Ok(List(snapshot.Scope, new(account, warehouse, text, page, pageSize), snapshot.Ledger, covered));
        }
        catch (ReadLimitException) { return LimitError(); }
    }
    private static async Task<IResult> DetailQuery(HttpRequest request, WorkbenchDbContext db, CancellationToken ct)
    {
        var account = request.Query["sourceAccount"].ToString();
        var warehouse = request.Query["warehouseId"].ToString();
        var key = request.Query["key"].ToString();
        var version = request.Query["snapshotVersion"].ToString();
        if (!ValidScope(account, warehouse)) return Error("invalidScope", "必须选择一个来源账户和库存仓库。");
        var identity = ParseKey(key, account, warehouse);
        if (identity is null || string.IsNullOrEmpty(version)) return Error("invalidIdentity", "请原样使用列表商品key和snapshotVersion。");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        try
        {
            var snapshot = await LoadSnapshot(db, account, warehouse, ct);
            if (snapshot is null) return Error("unknownScope", "未找到该账户／仓库的已发布报表。", 404);
            if (version != snapshot.Scope.SnapshotVersion) return Error("staleSnapshot", "报表快照已更新，请刷新库存列表后重试。", 409);
            if (snapshot.Start is not { } start || snapshot.End is not { } end || !snapshot.Ledger.Any(r => Identity(r) == identity))
                return Error("notFound", "该商品不在当前确认日的库存快照中。", 404);
            var args = new Dictionary<string, object?>
            {
                ["account"] = account, ["warehouse"] = warehouse, ["start"] = start, ["end"] = end,
                ["sku"] = identity.Sku, ["msku"] = identity.Msku, ["asin"] = identity.Asin,
                ["fnsku"] = identity.Fnsku, ["sourceMsku"] = identity.SourceMsku
            };
            var movements = await Rows(db, """
                SELECT DISTINCT ON(batch_id,page_no,ordinal) * FROM mart.fba_movement_event
                WHERE source_account=@account AND warehouse_id=@warehouse AND report_date BETWEEN @start AND @end
                  AND sku IS NOT DISTINCT FROM @sku::text AND msku IS NOT DISTINCT FROM @msku::text
                  AND asin IS NOT DISTINCT FROM @asin::text AND fnsku IS NOT DISTINCT FROM @fnsku::text
                  AND source_msku IS NOT DISTINCT FROM @sourceMsku::text
                ORDER BY batch_id,page_no,ordinal LIMIT 20001
                """, args, ct);
            CheckLimit(snapshot.Ledger.Length + movements.Count);
            // Movement coverage ends at the latest movement/publication date, not a later ledger-only publication.
            var movementEnd = new[] { snapshot.Scope.ReportDate, snapshot.Scope.LatestMovementDate, snapshot.Scope.LatestMovementPublicationDate }
                .Where(d => d is not null).Max(StringComparer.Ordinal)!;
            var coverage = Coverage(account, warehouse, start, DateOnly.ParseExact(movementEnd, "yyyy-MM-dd", CultureInfo.InvariantCulture), snapshot.Publications);
            return Results.Ok(Detail(snapshot.Scope, identity, key, snapshot.Ledger, movements, coverage));
        }
        catch (ReadLimitException) { return LimitError(); }
    }
}
