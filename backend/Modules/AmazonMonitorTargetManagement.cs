using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

public sealed record AmzTargetConfig(AmzTarget Target, string[]? TargetAsins, int? MaxPages);

public static partial class AmazonMonitorTargets
{
    private static JsonObject StoredSettings(JsonElement row)
    {
        try { if (JsonNode.Parse(row.GetProperty("settings_json").GetString()!) is JsonObject obj) return obj; }
        catch (JsonException) { }
        throw new AmazonMonitorQueryException(409,"amazonMonitorSettingInvalid","目标参数无法解析，未修改配置。");
    }

    public static AmzTargetConfig Detail(JsonElement row)
    {
        var target = AmazonMonitorConfig.Target(row);
        if (target.Type != "keyword") return new(target,null,null);
        var settings = StoredSettings(row);
        string[]? asins = null; int? pages = null;
        if (settings["targetAsins"] is JsonArray list && list.All(a=>a is JsonValue v && v.TryGetValue<string>(out _)))
            asins = list.Select(a=>a!.GetValue<string>()).ToArray();
        if (settings["maxPages"] is JsonValue p && p.TryGetValue<int>(out var value)) pages=value;
        return new(target,asins,pages);
    }

    public static bool SameIdentity(AmzTarget stored, AmzNewTarget edit) => stored.Type==edit.Type && stored.Site==edit.Site &&
        (edit.Type switch { "shop" => string.Equals(stored.SellerId,edit.SellerId,StringComparison.OrdinalIgnoreCase), "asin" => string.Equals(stored.Asin,edit.Asin,StringComparison.OrdinalIgnoreCase), _ => stored.Keyword==edit.Keyword });

    // PUT may omit unchanged keyword settings, including keys absent in legacy configurations.
    public static AmzNewTarget ParseEdit(JsonElement body)
    {
        var edit = Parse(body);
        if (edit.Type != "keyword") return edit;
        var patch = JsonNode.Parse(edit.Settings)!.AsObject();
        foreach (var key in new[] { "targetAsins", "maxPages" })
            if (!body.TryGetProperty(key, out _)) patch.Remove(key);
        return edit with { Settings = patch.ToJsonString() };
    }

    public static string MergeSettings(JsonElement row, AmzNewTarget edit, bool replace)
    {
        var source=StoredSettings(row); var patch=JsonNode.Parse(edit.Settings)!.AsObject();
        // Preserve the exact saved shop URL on rename; a new identity needs its own verified marketplace URL.
        foreach (var (key,value) in patch) if (edit.Type=="keyword" || replace) source[key]=value?.DeepClone();
        return source.ToJsonString();
    }

    public static async Task<object> Change(string connection, string id, long expected, AmzNewTarget? edit, CancellationToken ct)
    {
        var committing=false;
        try {
            await using var db = new NpgsqlConnection(connection); await db.OpenAsync(ct);
            await using var tx = await db.BeginTransactionAsync(ct);
            await using (var limits=new NpgsqlCommand("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'; LOCK TABLE public.monitor_targets IN SHARE ROW EXCLUSIVE MODE",db,tx)) await limits.ExecuteNonQueryAsync(ct);
            await using var select=new NpgsqlCommand("SELECT row_to_json(t)::text FROM public.monitor_targets t WHERE id=@id AND deleted_at IS NULL FOR UPDATE",db,tx);
            select.Parameters.AddWithValue("id",id);
            if(await select.ExecuteScalarAsync(ct) is not string text) throw new AmazonMonitorQueryException(404,"amazonMonitorNotFound","目标不存在或已删除。");
            using var doc=JsonDocument.Parse(text); var row=doc.RootElement; var original=AmazonMonitorConfig.Target(row);
            if(row.GetProperty("revision").GetInt64()!=expected) throw new AmazonMonitorQueryException(409,"amazonMonitorRevisionConflict","目标已被修改，请重新查看后再操作。");
            if(edit is not null && edit.Type!=original.Type) throw Invalid("不能更改目标类型。");
            var replace=edit is not null && !SameIdentity(original,edit);
            var merged=edit is null ? null : MergeSettings(row,edit,replace);
            var retire=edit is null || replace;
            if(!retire && original.Name==edit!.Name && original.Enabled==edit.Enabled && JsonNode.DeepEquals(StoredSettings(row),JsonNode.Parse(merged!))) return original;
            var update=retire
                ? "UPDATE public.monitor_targets AS t SET enabled=0,deleted_at=@now,updated_at=@now,revision=revision+1 WHERE id=@id AND deleted_at IS NULL RETURNING row_to_json(t)::text"
                : "UPDATE public.monitor_targets AS t SET name=@name,enabled=@enabled,settings_json=@settings,updated_at=@now,revision=revision+1 WHERE id=@id AND deleted_at IS NULL RETURNING row_to_json(t)::text";
            await using var cmd=new NpgsqlCommand(update,db,tx);
            cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("now",DateTimeOffset.UtcNow.ToString("O"));
            if(!retire){cmd.Parameters.AddWithValue("name",edit!.Name);cmd.Parameters.AddWithValue("enabled",edit.Enabled?1L:0L);cmd.Parameters.AddWithValue("settings",merged!);}
            var updated=(string)(await cmd.ExecuteScalarAsync(ct))!; using var resultDoc=JsonDocument.Parse(updated);
            object result=edit is null ? new {id,deleted=true} : replace ? await InsertRow(db,tx,edit with {Settings=merged!},ct) : AmazonMonitorConfig.Target(resultDoc.RootElement);
            committing=true;await tx.CommitAsync(ct);return result;
        }
        catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation && e.ConstraintName is "target_shop_identity" or "target_asin_identity" or "target_keyword_identity")
        { throw new AmazonMonitorQueryException(409,"amazonMonitorTargetExists","该站点已有相同目标，原配置未修改。"); }
        catch(OperationCanceledException) when(ct.IsCancellationRequested && !committing){throw;}
        catch(Exception e) when(e is NpgsqlException or TimeoutException or ArgumentException or OperationCanceledException){throw AmazonMonitorConfig.WriteFailure(committing);}
    }
}

public static partial class AmazonMonitorQueries
{
    private static async Task<IResult> ReadTargetConfig(string id,IConfiguration config,CancellationToken ct)
    {
        var connection=config.GetConnectionString("AmazonMonitor");if(string.IsNullOrWhiteSpace(connection)) return Error(503,"amazonMonitorNotConfigured","监控只读连接尚未配置。");
        try { AmazonMonitorConfig.ValidateTargetId(id);await using var db=await AmazonMonitorData.Open(connection,ct);return Results.Ok(AmazonMonitorTargets.Detail(await db.Target(id,ct))); }
        catch(AmazonMonitorQueryException e){return Error(e.Status,e.Code,e.Message);}
        catch(Exception e) when(e is NpgsqlException or TimeoutException or ArgumentException){return Error(503,"amazonMonitorUnavailable","目标配置暂不可读。");}
    }
    private static async Task<IResult> ChangeTargetConfig(string id,HttpRequest request,IConfiguration config,bool delete,CancellationToken ct)
    {
        if(request.Headers.ContainsKey(AdminAuthPipeline.InternalServiceHeader)) return Error(403,"amazonMonitorUserRequired","修改目标需要管理员登录。");
        var connection=config.GetConnectionString("AmazonMonitorConfig");if(string.IsNullOrWhiteSpace(connection))return Error(503,"amazonMonitorConfigNotConfigured","监控配置写连接尚未配置。");
        if(!request.HasJsonContentType()) return Error(400,"invalidAmazonMonitorTarget","请提交 JSON 格式的配置请求。");
        try {
            AmazonMonitorConfig.ValidateTargetId(id);using var doc=await JsonDocument.ParseAsync(request.Body,cancellationToken:ct);var body=doc.RootElement;
            if(body.ValueKind!=JsonValueKind.Object || body.EnumerateObject().Count()!=(delete?1:2) || !body.TryGetProperty("expectedRevision",out var rev) || rev.ValueKind!=JsonValueKind.String || !long.TryParse(rev.GetString(),NumberStyles.None,CultureInfo.InvariantCulture,out var n) || n<1 || (!delete&&!body.TryGetProperty("target",out _)))return Error(400,"invalidAmazonMonitorTarget","请提供有效配置版本和目标参数。");
            var edit=delete?null:AmazonMonitorTargets.ParseEdit(body.GetProperty("target"));
            return Results.Ok(await AmazonMonitorTargets.Change(connection,id,n,edit,ct));
        }
        catch(JsonException){return Error(400,"invalidAmazonMonitorTarget","目标配置格式无效。");}
        catch(AmazonMonitorQueryException e){return Error(e.Status,e.Code,e.Message);}
    }
}
