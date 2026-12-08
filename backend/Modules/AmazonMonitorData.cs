using System.Data;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

// Dedicated monitoring connection. No reader fallback, startup IO, migrations or business writes.
public sealed class AmazonMonitorData : IAsyncDisposable
{
    private readonly NpgsqlConnection connection;
    private NpgsqlTransaction? transaction;
    public List<string> Warnings { get; } = [];
    private AmazonMonitorData(string connectionString) => connection = new(connectionString);
    public static async Task<AmazonMonitorData> Open(string connectionString, CancellationToken ct)
    {
        var data = new AmazonMonitorData(connectionString);
        try
        {
            await data.connection.OpenAsync(ct);
            data.transaction = await data.connection.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
            await using var cmd = new NpgsqlCommand("SET TRANSACTION READ ONLY", data.connection, data.transaction);
            await cmd.ExecuteNonQueryAsync(ct);
            return data;
        }
        catch { await data.DisposeAsync(); throw; }
    }
    public async Task<List<JsonElement>> Rows(string sql, CancellationToken ct, params (string Key, object Value)[] args)
    {
        await using var cmd = new NpgsqlCommand("SELECT row_to_json(amz_row)::text FROM (" + sql + ") amz_row", connection, transaction) { CommandTimeout = 20 };
        foreach (var (key, value) in args) cmd.Parameters.AddWithValue(key, value);
        var rows = new List<JsonElement>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            using var doc = JsonDocument.Parse(reader.GetString(0));
            rows.Add(doc.RootElement.Clone());
        }
        return rows;
    }
    public async Task<JsonElement> Target(string id, CancellationToken ct)
    {
        var rows = await Rows("SELECT * FROM public.monitor_targets WHERE id=@id AND deleted_at IS NULL", ct, ("id", id));
        if (rows.Count == 0) throw new AmazonMonitorQueryException(404, "amazonMonitorNotFound", "未找到监控目标。");
        return rows[0];
    }
    public const string RunColumns = "r.*,EXISTS(SELECT 1 FROM public.published p WHERE p.shop_id=r.shop_id AND p.run_id=r.id) AS published";
    public async Task<JsonElement> Run(string targetId, string runId, CancellationToken ct)
    {
        var rows = await Rows("SELECT " + RunColumns + " FROM public.runs r WHERE r.id=@run AND r.shop_id=@target", ct, ("run", runId), ("target", targetId));
        if (rows.Count == 0) throw new AmazonMonitorQueryException(404, "amazonMonitorNotFound", "未找到该目标的运行记录。");
        return rows[0];
    }
    public const string ProductFrom = """
        FROM public.products p
        JOIN public.runs r ON r.id=p.run_id
        LEFT JOIN public.details d ON d.run_id=p.run_id AND d.asin=p.asin
        LEFT JOIN public.observed o ON o.site=r.site AND o.seller=r.seller AND o.asin=p.asin
        """;
    public const string ProductColumns = "p.*,d.status AS detail_status,o.first_date";
    // pg_input_is_valid avoids a malformed stored JSON string aborting the whole page/filter.
    public const string ProductJson = "CASE WHEN pg_input_is_valid(p.data,'jsonb') THEN p.data::jsonb ELSE '{}'::jsonb END";
    public AmzProduct Product(JsonElement row)
    {
        var data = ParseData(row.Text("data"), row.Text("asin"));
        return new(row.Text("run_id")!, row.Text("asin")!, data.Text("title"), data.Text("imgSrc"), data.Text("url"), data.Text("brand"),
            data.Text("price"), data.Text("listPrice"), data.Text("currency"), data.Text("rating"), data.Text("reviewsCount"),
            data.Text("coupon"), data.Text("promotionText"), data.Text("badge"), row.Text("first_date"), row.Text("detail_status"), null, row.Number("is_listing") == 1,
            RatingValue(data.Text("ratingFormatted")) ?? RatingValue(data.Text("rating")), data.Text("dealBadge"), data.Flag("isLightningDeal"), data.Flag("isLimitedTimeDeal"));
    }
    private static readonly Regex FiveStarRating = new(@"\A\s*(?<value>[0-5](?:[.,]\d+)?)\s*(?:(?:von|out of|sur|su|de|/)\s*5(?:\s+(?:Sternen|stars?|étoiles?|stelle|estrellas?))?)?\s*\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);
    private static decimal? RatingValue(string? text)
    {
        if (text is null) return null;
        var match = FiveStarRating.Match(text);
        return match.Success && decimal.TryParse(match.Groups["value"].Value.Replace(',', '.'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value) && value <= 5 ? value : null;
    }
    public AmzKeywordResult KeywordResult(JsonElement row)
    {
        var data = ParseData(row.Text("data"), row.Text("asin"));
        return new(row.Text("run_id")!, row.Text("asin")!, row.Number("position"), row.OptionalNumber("organic_position"), row.Text("placement")!,
            row.Text("title"), row.Text("url"), data.Text("image"), data.Text("price"), data.Text("listPrice"), data.Text("currency"),
            data.Text("rating"), data.Text("reviews"), data.Text("dealText") ?? data.Text("deal"), row.GetProperty("page_number").GetInt32());
    }
    public JsonElement ParseData(string? text, string? identity)
    {
        if (string.IsNullOrEmpty(text)) return default;
        try
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.ValueKind == JsonValueKind.Object) return doc.RootElement.Clone();
        }
        catch (JsonException) { }
        var warning = "商品 " + identity + " 的已存字段不是有效JSON对象，缺失字段未补值。";
        if (!Warnings.Contains(warning)) Warnings.Add(warning);
        return default;
    }
    public async ValueTask DisposeAsync()
    {
        if (transaction is not null) await transaction.DisposeAsync();
        await connection.DisposeAsync();
    }
}

public static class AmazonMonitorJson
{
    public static string? Text(this JsonElement row, string key)
    {
        if (row.ValueKind != JsonValueKind.Object || !row.TryGetProperty(key, out var value) || value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
        return value.ValueKind == JsonValueKind.String ? value.GetString() : value.GetRawText();
    }
    public static int Number(this JsonElement row, string key) => row.OptionalNumber(key) ?? 0;
    public static int? OptionalNumber(this JsonElement row, string key) => int.TryParse(row.Text(key), NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : null;
    public static bool Flag(this JsonElement row, string key) => row.Text(key) is "true" or "1";
    public static AmzRun ToRun(this JsonElement r) => new(r.Text("id")!, r.Text("shop_id")!, r.Text("target_type")!, r.Text("site")!,
        r.Text("run_date")!, r.Text("slot")!, r.Text("created_at")!, r.Text("updated_at"), r.Text("state")!, r.Flag("listing_complete"), r.Flag("published"), string.IsNullOrEmpty(r.Text("error")) ? null : r.Text("error"));
}
public sealed record AmzRun(string Id, string TargetId, string TargetType, string Site, string RunDate, string Slot, string CreatedAt, string? UpdatedAt, string State, bool ListingComplete, bool Published, string? Error);
public sealed record AmzProduct(string RunId, string Asin, string? Title, string? ImageUrl, string? Url, string? Brand, string? Price, string? ListPrice, string? Currency, string? Rating, string? ReviewsCount, string? Coupon, string? Promotion, string? Badge, string? FirstObservedDate, string? DetailStatus, string? DetailReason, bool IsListing, decimal? RatingValue, string? DealBadge, bool IsLightningDeal, bool IsLimitedTimeDeal);
public sealed record AmzKeywordResult(string RunId, string Asin, int Position, int? OrganicPosition, string Placement, string? Title, string? Url, string? ImageUrl, string? Price, string? ListPrice, string? Currency, string? Rating, string? ReviewsCount, string? Deal, int PageNumber);
public sealed record AmzKeywordCell(int Hour, int? Rank, string[] Placements, int? PageNumber);
public sealed record AmzMatrixRow(string Asin, string? Title, string? ImageUrl, bool Focused, AmzKeywordCell[] Cells);
public sealed class AmazonMonitorQueryException(int status, string code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
