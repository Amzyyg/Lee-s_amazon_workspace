using System.Text.Json;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// Configuration only. Runner identity is target_type + site + its one identity field, not the display name.
public sealed record AmzNewTarget(string Type, string Site, string Name, string SellerId, string Asin, string Keyword, bool Enabled, string Settings);
public static partial class AmazonMonitorTargets
{
    public const int ListLimit = 2000; // A successful create must remain readable by /options.
    private static readonly Dictionary<string,string> Marketplaces = new(StringComparer.Ordinal) {
        ["Amazon.de"] = "A1PA6795UKMFR9", ["Amazon.co.uk"] = "A1F83G8C2ARO7P", ["Amazon.fr"] = "A13V1IB3VIYZZH",
        ["Amazon.it"] = "APJ6JRA9NG5V4", ["Amazon.es"] = "A1RKKUPIHCS9HS"
    };
    public static IEnumerable<string> Sites => Marketplaces.Keys;
    private static AmazonMonitorQueryException Invalid(string message) => new(400, "invalidAmazonMonitorTarget", message);
    private static string Text(JsonElement obj, string key, int max, bool optional = false)
    {
        if (!obj.TryGetProperty(key, out var field) && optional) return "";
        if (field.ValueKind != JsonValueKind.String) throw Invalid($"字段 {key} 格式不正确。");
        var value = field.GetString()!.Trim();
        if ((!optional && value.Length == 0) || value.Length > max || value.Any(char.IsControl)) throw Invalid($"请检查字段 {key} 的内容和长度。");
        return value;
    }
    private static string Identifier(string input, bool asin)
    {
        if ((asin ? input.Length != 10 : input.Length is 0 or > 32) || !input.All(char.IsAsciiLetterOrDigit))
            throw Invalid(asin ? "ASIN 必须是 10 位英文字母或数字。" : "请输入卖家 ID（英文字母或数字），不要填写网址。");
        return input.ToUpperInvariant();
    }
    public static AmzNewTarget Parse(JsonElement body)
    {
        if (body.ValueKind != JsonValueKind.Object) throw Invalid("请提供目标配置。");
        var type = Text(body, "type", 10);
        var site = Text(body, "site", 32);
        if (!Marketplaces.TryGetValue(site, out var marketplace)) throw Invalid("请选择支持的 Amazon 站点。");
        var key = type switch { "shop" => "sellerId", "asin" => "asin", "keyword" => "keyword", _ => throw Invalid("监控类型无效。") };
        var fields = new HashSet<string>(StringComparer.Ordinal) { "type", "site", key, "enabled", "name" };
        if (type == "keyword") { fields.Add("targetAsins"); fields.Add("maxPages"); }
        foreach (var field in body.EnumerateObject()) if (!fields.Remove(field.Name)) throw Invalid("请求含有重复或不属于此类型的字段。");
        if (!body.TryGetProperty("enabled", out var enabled) || enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) throw Invalid("请明确选择是否启用目标。");
        var identity = Text(body, key, 200);
        var name = Text(body, "name", 200, optional: true);
        string seller = "", asin = "", keyword = "", settings = "{}";
        if (type == "shop")
        {
            seller = identity = Identifier(identity, false);
            settings = JsonSerializer.Serialize(new { url = $"https://www.{site.ToLowerInvariant()}/s?me={seller}&marketplaceID={marketplace}" });
        }
        else if (type == "asin") asin = identity = Identifier(identity, true);
        else
        {
            keyword = identity;
            var pages = 3;
            if (body.TryGetProperty("maxPages", out var count) && (count.ValueKind != JsonValueKind.Number || !count.TryGetInt32(out pages) || pages is < 1 or > 3))
                throw Invalid("采集页数请选择 1 至 3 页。");
            var focus = new List<string>();
            if (body.TryGetProperty("targetAsins", out var items))
            {
                if (items.ValueKind != JsonValueKind.Array || items.GetArrayLength() > 100) throw Invalid("关注 ASIN 必须为列表，最多 100 个。");
                foreach (var item in items.EnumerateArray()) {
                    if (item.ValueKind != JsonValueKind.String) throw Invalid("关注 ASIN 格式不正确。");
                    var code = Identifier(item.GetString()!.Trim(), true);
                    if (!focus.Contains(code)) focus.Add(code);
                }
            }
            settings = JsonSerializer.Serialize(new { targetAsins = focus, maxPages = pages });
        }
        return new(type, site, name.Length == 0 ? identity : name, seller, asin, keyword, enabled.GetBoolean(), settings);
    }

    public static async Task<AmzTarget> Insert(string connectionString, AmzNewTarget target, CancellationToken ct)
    {
        // Before COMMIT the single insert is still inside this transaction. Never retry an uncertain commit.
        bool committing = false;
        try
        {
            await using var db = new NpgsqlConnection(connectionString);
            await db.OpenAsync(ct);
            await using var tx = await db.BeginTransactionAsync(ct);
            await using (var guard = new NpgsqlCommand("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'; LOCK TABLE public.monitor_targets IN SHARE ROW EXCLUSIVE MODE", db, tx))
                await guard.ExecuteNonQueryAsync(ct);
            var saved = await InsertRow(db, tx, target, ct);
            committing = true;
            await tx.CommitAsync(ct);
            return saved;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation && e.ConstraintName is "target_shop_identity" or "target_asin_identity" or "target_keyword_identity")
        { throw new AmazonMonitorQueryException(409, "amazonMonitorTargetExists", "该站点已有相同目标，未修改原配置。"); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested && !committing) { throw; }
        catch (Exception e) when (e is NpgsqlException or TimeoutException or ArgumentException or OperationCanceledException)
        { throw new AmazonMonitorQueryException(503, committing ? "amazonMonitorWriteUnknown" : "amazonMonitorUnavailable", committing ? "提交结果未知，请先核对目标列表，不要重复新增。" : "目标未保存，监控配置暂不可用。"); }
    }

    private static async Task<AmzTarget> InsertRow(NpgsqlConnection db, NpgsqlTransaction tx, AmzNewTarget target, CancellationToken ct)
    {
        const string sql = """
            INSERT INTO public.monitor_targets AS t
                (id,target_type,site,seller_id,asin,keyword,name,enabled,settings_json,revision,created_at,updated_at,deleted_at)
            SELECT @id,@type,@site,@seller,@asin,@keyword,@name,@enabled,@settings,1,@now,@now,NULL
             WHERE (SELECT count(*) FROM public.monitor_targets WHERE deleted_at IS NULL) < @limit
            RETURNING row_to_json(t)::text
            """;
        await using var cmd = new NpgsqlCommand(sql, db, tx);
        cmd.Parameters.AddWithValue("id", Guid.NewGuid().ToString("D"));
        cmd.Parameters.AddWithValue("type", target.Type); cmd.Parameters.AddWithValue("site", target.Site);
        cmd.Parameters.AddWithValue("seller", target.SellerId); cmd.Parameters.AddWithValue("asin", target.Asin);
        cmd.Parameters.AddWithValue("keyword", target.Keyword); cmd.Parameters.AddWithValue("name", target.Name);
        cmd.Parameters.AddWithValue("enabled", target.Enabled ? 1L : 0L); cmd.Parameters.AddWithValue("settings", target.Settings);
        cmd.Parameters.AddWithValue("now", DateTimeOffset.UtcNow.ToString("O")); cmd.Parameters.AddWithValue("limit", ListLimit);
        if (await cmd.ExecuteScalarAsync(ct) is not string row) throw new AmazonMonitorQueryException(409, "amazonMonitorTargetLimit", "目标列表已达上限，未新增。");
        using var doc = JsonDocument.Parse(row);
        return AmazonMonitorConfig.Target(doc.RootElement);
    }
}

public static partial class AmazonMonitorQueries
{
    private static async Task<IResult> CreateTarget(HttpRequest request, IConfiguration config, CancellationToken ct)
    {
        // The Agent service identity is for workbench reads, never target creation.
        if (request.Headers.ContainsKey(AdminAuthPipeline.InternalServiceHeader)) return Error(403, "amazonMonitorUserRequired", "新增目标需要管理员登录。");
        var connection = config.GetConnectionString("AmazonMonitorConfig");
        if (string.IsNullOrWhiteSpace(connection)) return Error(503, "amazonMonitorConfigNotConfigured", "监控配置写连接尚未配置。");
        if (!request.HasJsonContentType()) return Error(400, "invalidAmazonMonitorTarget", "请提交 JSON 格式的监控目标。");
        try
        {
            using var document = await JsonDocument.ParseAsync(request.Body, cancellationToken: ct);
            var target = AmazonMonitorTargets.Parse(document.RootElement);
            var saved = await AmazonMonitorTargets.Insert(connection, target, ct);
            return Results.Json(saved, statusCode: StatusCodes.Status201Created);
        }
        catch (JsonException) { return Error(400, "invalidAmazonMonitorTarget", "监控目标 JSON 格式不正确。"); }
        catch (AmazonMonitorQueryException e) { return Error(e.Status, e.Code, e.Message); }
    }
}
