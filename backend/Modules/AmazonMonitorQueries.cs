using System.Globalization;
using System.Text.Json;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

public static partial class AmazonMonitorQueries
{
    public static void MapAmazonMonitorQueries(this WebApplication app)
    {
        foreach (var endpoint in new[] { "options", "runs", "products", "product", "keywords", "shop-day" })
        {
            var name = endpoint;
            app.MapGet("/api/amazon-monitor/" + name, (HttpRequest request, IConfiguration config, CancellationToken ct) => Execute(name, request, config, ct));
        }
        app.MapPut("/api/amazon-monitor/automation", (HttpRequest request, IConfiguration config, CancellationToken ct) => SaveSwitch(request, config, null, ct));
        app.MapPut("/api/amazon-monitor/targets/{id}/enabled", (string id, HttpRequest request, IConfiguration config, CancellationToken ct) => SaveSwitch(request, config, id, ct));
        app.MapPost("/api/amazon-monitor/targets", CreateTarget);
        app.MapGet("/api/amazon-monitor/targets/{id}", ReadTargetConfig);
        app.MapPut("/api/amazon-monitor/targets/{id}", (string id, HttpRequest request, IConfiguration config, CancellationToken ct) => ChangeTargetConfig(id, request, config, false, ct));
        app.MapDelete("/api/amazon-monitor/targets/{id}", (string id, HttpRequest request, IConfiguration config, CancellationToken ct) => ChangeTargetConfig(id, request, config, true, ct));
    }
    private static async Task<IResult> Execute(string name, HttpRequest request, IConfiguration config, CancellationToken ct)
    {
        var connection = config.GetConnectionString("AmazonMonitor");
        if (string.IsNullOrWhiteSpace(connection)) return Error(503, "amazonMonitorNotConfigured", "浏览器竞品监控只读连接尚未配置。");
        try
        {
            await using var db = await AmazonMonitorData.Open(connection, ct);
            object response = name switch
            {
                "options" => await Options(db, config, ct),
                "runs" => await Runs(db, request, ct),
                "products" => await Products(db, request, ct),
                "product" => await ProductDetail(db, request, ct),
                "keywords" => await Keywords(db, request, ct),
                "shop-day" => await ShopDay(db, request, ct),
                _ => throw new InvalidOperationException()
            };
            return Results.Ok(response);
        }
        catch (AmazonMonitorQueryException e) { return Error(e.Status, e.Code, e.Message); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception e) when (e is NpgsqlException or TimeoutException or ArgumentException)
        { return Error(503, "amazonMonitorUnavailable", "浏览器竞品监控数据暂不可用，请检查专用只读连接或数据层。"); }
    }
    private static IResult Error(int status, string code, string message) => Results.Json(new { code, message }, statusCode: status);
    private static void Invalid(string message) => throw new AmazonMonitorQueryException(400, "invalidAmazonMonitorQuery", message);
    private static string Required(HttpRequest request, string key)
    {
        var value = request.Query[key].ToString();
        if (string.IsNullOrWhiteSpace(value) || value.Length > 200) Invalid("缺少或无效参数：" + key);
        return value;
    }
    private static int Integer(HttpRequest request, string key, int fallback, int min, int max)
    {
        var text = request.Query[key].ToString();
        if (text.Length == 0) return fallback;
        if (!int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var n) || n < min || n > max) Invalid("无效参数：" + key);
        return n;
    }
    private static async Task<object> Options(AmazonMonitorData db, IConfiguration config, CancellationToken ct)
    {
        var targets = await db.Rows("SELECT id,target_type,site,name,seller_id,asin,keyword,enabled,revision FROM public.monitor_targets WHERE deleted_at IS NULL ORDER BY target_type,site,id LIMIT @limit", ct, ("limit", AmazonMonitorTargets.ListLimit + 1));
        if (targets.Count > AmazonMonitorTargets.ListLimit) throw new AmazonMonitorQueryException(503, "amazonMonitorUnavailable", "监控目标数量超过当前展示范围。");
        var settings = await db.Rows("SELECT value,revision FROM public.settings WHERE key='automation'", ct);
        bool? enabled = null;
        if (settings.Count > 0)
        {
            var data = db.ParseData(settings[0].Text("value"), "automation");
            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("enabled", out var flag) && flag.ValueKind is JsonValueKind.True or JsonValueKind.False) enabled = flag.GetBoolean();
        }
        if (enabled is null) db.Warnings.Add("自动采集配置状态未知；不代表执行器在线状态。");
        return new { targets = targets.Select(AmazonMonitorConfig.Target), automationEnabled = enabled,
            automationRevision = settings.Count == 0 ? null : settings[0].Text("revision"), configWritable = AmazonMonitorConfig.Writable(config),
            createSites = AmazonMonitorTargets.Sites, generatedAt = DateTimeOffset.UtcNow.ToString("O"), warnings = db.Warnings };
    }
    private static async Task<object> Runs(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var targetId = Required(request, "targetId");
        await db.Target(targetId, ct);
        var rows = await db.Rows("SELECT " + AmazonMonitorData.RunColumns + " FROM public.runs r WHERE shop_id=@target ORDER BY created_at DESC,id DESC LIMIT 201", ct, ("target", targetId));
        return new { targetId, runs = rows.Take(200).Select(r => r.ToRun()), truncated = rows.Count > 200, warnings = db.Warnings };
    }
    private static async Task<(string Target, JsonElement Run)> ProductScope(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var targetId = Required(request, "targetId");
        var target = await db.Target(targetId, ct);
        if (target.Text("target_type") is not ("shop" or "asin")) Invalid("该目标不属于店铺或ASIN监控。");
        return (targetId, await db.Run(targetId, Required(request, "runId"), ct));
    }
    public static string EscapeSearch(string value) => value.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
    private static async Task<object> Products(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var (targetId, run) = await ProductScope(db, request, ct);
        var page = Integer(request, "page", 1, 1, 1000000); var pageSize = Integer(request, "pageSize", 20, 1, 100);
        var q = request.Query["q"].ToString().Trim(); if (q.Length > 100) Invalid("搜索文字最多100字符。");
        var filter = " WHERE p.run_id=@run AND (@query='' OR p.asin ILIKE @pattern ESCAPE E'\\\\' OR (" + AmazonMonitorData.ProductJson + ")->>'title' ILIKE @pattern ESCAPE E'\\\\' OR (" + AmazonMonitorData.ProductJson + ")->>'brand' ILIKE @pattern ESCAPE E'\\\\')";
        (string Key, object Value)[] args = [("run", run.Text("id")!), ("query", q), ("pattern", "%" + EscapeSearch(q) + "%")];
        var count = await db.Rows("SELECT count(*) AS count " + AmazonMonitorData.ProductFrom + filter, ct, args);
        var rows = await db.Rows("SELECT " + AmazonMonitorData.ProductColumns + " " + AmazonMonitorData.ProductFrom + filter + " ORDER BY p.asin LIMIT @limit OFFSET @offset", ct, [..args, ("limit", pageSize), ("offset", (page - 1) * pageSize)]);
        var products = rows.Select(db.Product).ToArray();
        return new { targetId, run = run.ToRun(), page, pageSize, total = count[0].Number("count"), products, warnings = db.Warnings };
    }
    private static async Task<object> ProductDetail(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var (targetId, run) = await ProductScope(db, request, ct); var asin = Required(request, "asin");
        var rows = await db.Rows("SELECT " + AmazonMonitorData.ProductColumns + " " + AmazonMonitorData.ProductFrom + " WHERE p.run_id=@run AND p.asin=@asin", ct, ("run", run.Text("id")!), ("asin", asin));
        if (rows.Count == 0) throw new AmazonMonitorQueryException(404, "amazonMonitorNotFound", "未找到该运行的商品。");
        var product = db.Product(rows[0]);
        var variantRows = await db.Rows("SELECT * FROM public.variants WHERE run_id=@run AND (asin=@asin OR source_asin=@asin) ORDER BY asin,source_asin,evidence LIMIT 201", ct, ("run", run.Text("id")!), ("asin", asin));
        if (variantRows.Count > 200) db.Warnings.Add("变体证据仅展示前200条。");
        var variants = variantRows.Take(200).Select(v => new { asin = v.Text("asin"), sourceAsin = v.Text("source_asin"), parentAsin = v.Text("parent_asin"), sourceUrl = v.Text("source_url"), evidence = v.Text("evidence") }).ToArray();
        var historyRows = await db.Rows("SELECT p.*,r.run_date,r.slot,r.updated_at,r.created_at FROM public.products p JOIN public.runs r ON r.id=p.run_id WHERE r.shop_id=@target AND p.asin=@asin AND r.state='completed' ORDER BY r.created_at DESC,r.id DESC LIMIT 61", ct, ("target", targetId), ("asin", asin));
        var history = historyRows.Take(60).Select(h => { var p = db.Product(h); return new { runId = p.RunId, runDate = h.Text("run_date"), slot = h.Text("slot"), collectedAt = h.Text("updated_at") ?? h.Text("created_at"), price = p.Price, currency = p.Currency, rating = p.Rating, reviewsCount = p.ReviewsCount }; }).ToArray();
        return new { targetId, run = run.ToRun(), product, variants, history, historyTruncated = historyRows.Count > 60, warnings = db.Warnings };
    }
    private static async Task<IResult> SaveSwitch(HttpRequest request, IConfiguration config, string? targetId, CancellationToken ct)
    {
        if (request.Headers.ContainsKey(Yfn.Workbench.Api.Infrastructure.AdminAuthPipeline.InternalServiceHeader)) return Error(403, "amazonMonitorUserRequired", "修改配置需要管理员登录。");
        if (!AmazonMonitorConfig.Writable(config)) return Error(503, "amazonMonitorConfigNotConfigured", "监控配置写连接尚未配置，当前仅可查看历史数据。");
        try
        {
            if (targetId is not null) AmazonMonitorConfig.ValidateTargetId(targetId);
            using var document = await JsonDocument.ParseAsync(request.Body, cancellationToken: ct);
            var change = AmazonMonitorConfig.Parse(document.RootElement);
            return Results.Ok(await AmazonMonitorConfig.Save(config.GetConnectionString("AmazonMonitorConfig")!, targetId, change, ct));
        }
        catch (AmazonMonitorQueryException e) { return Error(e.Status, e.Code, e.Message); }
        catch (JsonException) { return Error(400, "invalidAmazonMonitorQuery", "请提供有效的JSON开关请求。"); }
    }
}
