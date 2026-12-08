using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

public sealed record AmzSwitchWrite(bool Enabled, long ExpectedRevision);
public sealed record AmzSwitchDecision(bool Changed, long Revision);
public sealed record AmzAutomationPatch(string Value, AmzSwitchDecision Decision);
public sealed record AmzAutomationResult(bool AutomationEnabled, string AutomationRevision);
public sealed record AmzTarget(string Id, string Type, string Site, string Name, string? SellerId, string? Asin, string? Keyword, bool Enabled, string Revision);

// Configuration changes are separate from the amz_web read-only data path. No collector or startup IO.
public static class AmazonMonitorConfig
{
    public static bool Writable(IConfiguration config) => !string.IsNullOrWhiteSpace(config.GetConnectionString("AmazonMonitorConfig"));

    public static AmzSwitchWrite Parse(JsonElement body)
    {
        if (body.ValueKind != JsonValueKind.Object || body.EnumerateObject().Count() != 2 ||
            !body.TryGetProperty("enabled", out var enabled) || enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !body.TryGetProperty("expectedRevision", out var revision) || revision.ValueKind != JsonValueKind.String ||
            !long.TryParse(revision.GetString(), NumberStyles.None, CultureInfo.InvariantCulture, out var number) || number < 1)
            throw new AmazonMonitorQueryException(400, "invalidAmazonMonitorQuery", "请提供明确的启用状态和有效配置版本。");
        return new(enabled.GetBoolean(), number);
    }

    public static void ValidateTargetId(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Length > 200)
            throw new AmazonMonitorQueryException(400, "invalidAmazonMonitorQuery", "监控目标编号无效。");
    }

    public static AmzSwitchDecision Decide(bool currentEnabled, long revision, AmzSwitchWrite change)
    {
        if (revision != change.ExpectedRevision)
            throw new AmazonMonitorQueryException(409, "amazonMonitorRevisionConflict", "配置已被修改，请刷新后确认，不要重复提交旧版本。");
        if (currentEnabled == change.Enabled) return new(false, revision);
        if (revision == long.MaxValue)
            throw new AmazonMonitorQueryException(409, "amazonMonitorSettingInvalid", "配置版本无法递增，未修改配置。");
        return new(true, revision + 1);
    }

    public static AmzAutomationPatch PatchAutomation(string value, long revision, AmzSwitchWrite change)
    {
        // Check stale revisions even if the desired state would otherwise be a no-op.
        if (revision != change.ExpectedRevision) _ = Decide(false, revision, change);
        try
        {
            using var doc = JsonDocument.Parse(value);
            if (doc.RootElement.ValueKind != JsonValueKind.Object ||
                !doc.RootElement.TryGetProperty("enabled", out var enabled) || enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw SettingInvalid();
            var decision = Decide(enabled.GetBoolean(), revision, change);
            if (!decision.Changed) return new(value, decision);
            using var output = new MemoryStream();
            using (var writer = new Utf8JsonWriter(output, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
            {
                writer.WriteStartObject();
                foreach (var property in doc.RootElement.EnumerateObject())
                {
                    if (property.NameEquals("enabled")) writer.WriteBoolean("enabled", change.Enabled);
                    else property.WriteTo(writer);
                }
                writer.WriteEndObject();
            }
            return new(Encoding.UTF8.GetString(output.ToArray()), decision);
        }
        catch (JsonException) { throw SettingInvalid(); }
    }

    private static AmazonMonitorQueryException SettingInvalid() => new(409, "amazonMonitorSettingInvalid", "云端自动采集配置不是有效对象或启用状态不是布尔值，未修改配置。");
    public static AmazonMonitorQueryException WriteFailure(bool updateSent) => updateSent
        ? new(503, "amazonMonitorWriteUnknown", "配置写入结果未知，请刷新核对当前状态与版本后再决定，切勿直接重复提交。")
        : new(503, "amazonMonitorUnavailable", "监控配置连接暂不可用，未发送配置更新。");
    public static AmzTarget Target(JsonElement row) => new(row.Text("id")!, row.Text("target_type")!, row.Text("site")!, row.Text("name")!,
        row.Text("seller_id"), row.Text("asin"), row.Text("keyword"), row.Flag("enabled"), row.Text("revision")!);

    public static async Task<object> Save(string connectionString, string? targetId, AmzSwitchWrite change, CancellationToken ct)
    {
        var updateSent = false;
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(ct);
            await using var transaction = await connection.BeginTransactionAsync(ct);
            await using (var limits = new NpgsqlCommand("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'", connection, transaction) { CommandTimeout = 15 })
                await limits.ExecuteNonQueryAsync(ct);

            var select = targetId is null
                ? "SELECT row_to_json(s)::text FROM public.settings s WHERE key='automation' FOR UPDATE"
                : "SELECT row_to_json(t)::text FROM public.monitor_targets t WHERE id=@id AND deleted_at IS NULL FOR UPDATE";
            string? rowJson;
            await using (var command = new NpgsqlCommand(select, connection, transaction) { CommandTimeout = 15 })
            {
                if (targetId is not null) command.Parameters.AddWithValue("id", targetId);
                rowJson = await command.ExecuteScalarAsync(ct) as string;
            }
            if (rowJson is null) throw new AmazonMonitorQueryException(404, "amazonMonitorNotFound", "未找到自动采集配置或有效监控目标。");
            using var rowDocument = JsonDocument.Parse(rowJson);
            var row = rowDocument.RootElement;
            var revision = row.GetProperty("revision").GetInt64();
            var patch = targetId is null ? PatchAutomation(row.GetProperty("value").GetString()!, revision, change) : null;
            var decision = patch?.Decision ?? Decide(row.Flag("enabled"), revision, change);
            object result = targetId is null
                ? new AmzAutomationResult(change.Enabled, decision.Revision.ToString(CultureInfo.InvariantCulture))
                : Target(row) with { Enabled = change.Enabled, Revision = decision.Revision.ToString(CultureInfo.InvariantCulture) };
            if (decision.Changed)
            {
                var update = targetId is null
                    ? "UPDATE public.settings SET value=@value,revision=revision+1,updated_at=@now WHERE key='automation'"
                    : "UPDATE public.monitor_targets SET enabled=@enabled,revision=revision+1,updated_at=@now WHERE id=@id AND deleted_at IS NULL";
                await using var command = new NpgsqlCommand(update, connection, transaction) { CommandTimeout = 15 };
                command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture));
                if (targetId is null) command.Parameters.AddWithValue("value", patch!.Value);
                else { command.Parameters.AddWithValue("id", targetId); command.Parameters.AddWithValue("enabled", change.Enabled ? 1L : 0L); }
                updateSent = true;
                if (await command.ExecuteNonQueryAsync(ct) != 1) throw WriteFailure(true);
            }
            await transaction.CommitAsync(ct);
            return result;
        }
        catch (AmazonMonitorQueryException) { throw; }
        catch (OperationCanceledException) when (ct.IsCancellationRequested && !updateSent) { throw; }
        catch (Exception e) when (e is NpgsqlException or TimeoutException or ArgumentException or OperationCanceledException)
        { throw WriteFailure(updateSent); }
    }
}
