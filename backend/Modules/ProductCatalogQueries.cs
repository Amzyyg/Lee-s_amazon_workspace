using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public sealed record ProductCatalogFilter(string Status, string? Site, string[]? Shop, string[]? Operator,
    string[]? Developer, string[]? CategoryL1, string[]? CategoryL2, int Page, int PageSize)
{
    public long Offset => (long)(Page - 1) * PageSize;
}

// Reference-compatible, read-only products workspace. Old /api/listings consumers are unchanged.
public static class ProductCatalogQueries
{
    private static readonly JsonSerializerOptions IdentityJson = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly string[] OnSale = ["0"], OffSale = ["2", "3", "4"], KnownStates = ["0", "2", "3", "4"];
    private const string UnknownStatus = "部分刊登的原始状态为空或未映射，未计入在售或非在售统计。";
    private sealed class RequestError(string code) : Exception(code) { public string Code { get; } = code; }

    public static void MapProductCatalogQueries(this WebApplication app)
    {
        app.MapGet("/api/products/overview", (WorkbenchDbContext db, CancellationToken ct) => Guard(async () =>
        {
            var rows = await Rows(db, ProductCatalogSql.Overview, new Dictionary<string, object?>
                { ["p1"] = OnSale, ["p2"] = OffSale, ["p3"] = KnownStates }, ct);
            return MapOverview(rows.Single());
        }, app.Logger, ct));
        app.MapGet("/api/products/filters", (WorkbenchDbContext db, CancellationToken ct) => Guard(async () =>
            MapFilters((await Rows(db, ProductCatalogSql.Filters, null, ct)).Single()), app.Logger, ct));
        app.MapGet("/api/products/listings", (HttpRequest request, WorkbenchDbContext db, CancellationToken ct) => Guard(async () =>
        {
            var filter = ParseFilters(Query(request, "status", "site", "shop", "operator", "developer", "categoryL1", "categoryL2", "page", "pageSize"));
            return MapListings((await Rows(db, ProductCatalogSql.Listings, Parameters(filter), ct)).Single(), filter);
        }, app.Logger, ct));
        app.MapGet("/api/products/listings/detail", (HttpRequest request, WorkbenchDbContext db, CancellationToken ct) => Guard(async () =>
        {
            var key = DecodeIdentity(Query(request, "id").GetValueOrDefault("id"), 3);
            var rows = await Rows(db, ProductCatalogSql.Detail, new Dictionary<string, object?>
                { ["p1"] = key[0], ["p2"] = key[1], ["p3"] = key[2] }, ct);
            if (rows.Count == 0) throw new RequestError("LISTING_NOT_FOUND");
            return MapDetail(rows.Single(), key);
        }, app.Logger, ct));
    }

    private static Dictionary<string, string?> Query(HttpRequest request, params string[] allowed)
    {
        if (request.Query.Any(p => !allowed.Contains(p.Key, StringComparer.Ordinal) || p.Value.Count != 1))
            throw new RequestError("INVALID_REQUEST");
        return request.Query.ToDictionary(p => p.Key, p => (string?)p.Value[0], StringComparer.Ordinal);
    }

    public static ProductCatalogFilter ParseFilters(IReadOnlyDictionary<string, string?> query)
    {
        var status = query.GetValueOrDefault("status") ?? "all";
        if (status is not ("all" or "onsale" or "offsale")) throw new RequestError("INVALID_REQUEST");
        var page = Positive(query.GetValueOrDefault("page"), 1);
        var size = Positive(query.GetValueOrDefault("pageSize"), 50);
        if (page > 100_000 || size is not (20 or 50 or 100)) throw new RequestError("INVALID_REQUEST");
        var site = query.GetValueOrDefault("site");
        if (site == "") site = null;
        if (site is not null && !SourceValue(site)) throw new RequestError("INVALID_REQUEST");
        string[]? Identity(string name) => query.GetValueOrDefault(name) is not { Length: > 0 } value ? null : DecodeIdentity(value, 2);
        var category = Identity("categoryL1");
        var child = Identity("categoryL2");
        if (child is not null && (category is null || child[0] != category[0])) throw new RequestError("INVALID_REQUEST");
        return new(status, site, Identity("shop"), Identity("operator"), Identity("developer"), category, child, page, size);
    }

    private static int Positive(string? text, int fallback)
    {
        if (text is null) return fallback;
        if (text.Length == 0 || !text.All(char.IsAsciiDigit) || !int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var value) || value < 1)
            throw new RequestError("INVALID_REQUEST");
        return value;
    }

    private static bool SourceValue(string? value) => !string.IsNullOrWhiteSpace(value) && value.Length <= 1024 && !value.Contains('\0');
    public static string EncodeIdentity(params string[] values) => WebEncoders.Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(values, IdentityJson));

    public static string[] DecodeIdentity(string? text, int length)
    {
        try
        {
            if (string.IsNullOrEmpty(text) || text.Length > 8192 || text.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('_' or '-')))
                throw new RequestError("INVALID_REQUEST");
            var values = JsonSerializer.Deserialize<string[]>(StrictUtf8.GetString(WebEncoders.Base64UrlDecode(text)));
            if (values is null || values.Length != length || values.Any(value => !SourceValue(value)) || EncodeIdentity(values) != text)
                throw new RequestError("INVALID_REQUEST");
            return values;
        }
        catch (Exception ex) when (ex is FormatException or JsonException or DecoderFallbackException)
        {
            throw new RequestError("INVALID_REQUEST");
        }
    }

    public static Dictionary<string, object?> Parameters(ProductCatalogFilter f) => new()
    {
        ["p1"] = f.Site, ["p2"] = f.Shop?[0], ["p3"] = f.Shop?[1],
        ["p4"] = f.Operator?[0], ["p5"] = f.Operator?[1], ["p6"] = f.Developer?[0], ["p7"] = f.Developer?[1],
        ["p8"] = f.CategoryL1?[0], ["p9"] = f.CategoryL1?[1], ["p10"] = f.CategoryL2?[1],
        ["p11"] = f.PageSize, ["p12"] = f.Offset,
        ["p13"] = f.Status == "all" ? null : f.Status == "onsale" ? OnSale : OffSale, ["p14"] = KnownStates,
    };

    public static (string Status, string Label) MapStatus(string? raw) => raw switch
    {
        "0" => ("onsale", "在售"), "2" => ("offsale", "停售"), "3" => ("offsale", "不完整（暂定）"), "4" => ("offsale", "删除"),
        _ => ("unknown", string.IsNullOrEmpty(raw) ? "状态待核实（无原值）" : $"状态待核实（原值{raw}）"),
    };

    private static string? Timestamp(object? value) => value switch
    {
        null => null,
        DateTime date => date.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
        DateTimeOffset date => date.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
        _ => throw new InvalidOperationException("Invalid publication timestamp"),
    };
    private static JsonArray ArrayOf(Dictionary<string, object?> row, string key) => JsonNode.Parse(row.S(key)!)!.AsArray();
    private static string Text(JsonNode node, string key) => node[key]!.GetValue<string>();
    private static bool Flag(Dictionary<string, object?> row, string key) => (bool)row[key]!;
    private static Dictionary<string, object?> Meta(object? publishedAt, bool hasRows, List<string> warnings) => new()
    {
        ["status"] = !hasRows ? "empty" : publishedAt is null || warnings.Count > 0 ? "partial" : "ready",
        ["publishedAt"] = Timestamp(publishedAt), ["warnings"] = warnings, ["statusMappingAvailable"] = true,
    };

    public static Dictionary<string, object?> MapFilters(Dictionary<string, object?> row)
    {
        var result = Meta(row["published_at"], Flag(row, "has_listings"), []);
        result["sites"] = ArrayOf(row, "sites");
        foreach (var (source, target) in new[] { ("shops", "shops"), ("operators", "operators"), ("developers", "developers"), ("category_l1", "categoryL1"), ("category_l2", "categoryL2") })
        {
            result[target] = ArrayOf(row, source).Select(item =>
            {
                var option = new Dictionary<string, object?> { ["value"] = EncodeIdentity(Text(item!, "account"), Text(item!, "value")), ["label"] = Text(item!, "label") };
                if (source == "category_l2") option["parentValue"] = EncodeIdentity(Text(item!, "account"), Text(item!, "parent"));
                return option;
            }).ToArray();
        }
        return result;
    }

    public static Dictionary<string, object?> MapListings(Dictionary<string, object?> row, ProductCatalogFilter filter)
    {
        if (!Flag(row, "valid")) throw new RequestError("INVALID_REQUEST");
        var total = long.Parse(row.S("total")!, CultureInfo.InvariantCulture);
        if (total is < 0 or > 9_007_199_254_740_991L) throw new OverflowException("Listing count cannot be represented exactly by the client");
        var result = Meta(row["published_at"], total > 0, Flag(row, "has_unknown_status") ? [UnknownStatus] : []);
        var rows = ArrayOf(row, "rows");
        foreach (var item in rows)
        {
            var record = item!.AsObject();
            record["id"] = EncodeIdentity(Text(record, "source_account"), Text(record, "market_id"), Text(record, "listing_id"));
            record.Remove("source_account"); record.Remove("market_id"); record.Remove("listing_id");
            var state = MapStatus(record["rawStatus"]?.GetValue<string>());
            record["status"] = state.Status; record["statusLabel"] = state.Label;
        }
        result["rows"] = rows; result["total"] = total; result["page"] = filter.Page; result["pageSize"] = filter.PageSize;
        result["salesMetric"] = "daily_average";
        return result;
    }

    public static Dictionary<string, object?> MapOverview(Dictionary<string, object?> row)
    {
        var hasRows = row.S("listing_total") != "0";
        var missingDates = (string[])row["missing_sales_dates"]!;
        List<string> warnings = [];
        if (Flag(row, "has_unknown_status")) warnings.Add(UnknownStatus);
        if (row.S("missing_sku_rows") != "0") warnings.Add($"{row.S("missing_sku_rows")} 条刊登缺少 SKU，未计入 SKU 总数及类目分布。");
        if (hasRows && row["inventory_total"] is null) warnings.Add("当前刊登范围的 FBA 可售库存缺失或不完整。");
        if (missingDates.Length > 0) warnings.Add("近30天部分当前刊登账号缺少已发布的日报覆盖，累计销量暂不可用。");
        if (Flag(row, "missing_units")) warnings.Add("近30天部分日报事实缺少销量，累计销量暂不可用。");
        var result = Meta(row["published_at"], hasRows, warnings);
        foreach (var (source, target) in new[] { ("asin_total", "asinTotal"), ("listing_total", "listingTotal"), ("on_sale_total", "onSaleListingTotal"), ("off_sale_total", "offSaleListingTotal"), ("inventory_total", "fbaSellableTotal"), ("sales_total", "sales30dTotal"), ("sku_total", "totalSkuCount") })
            result[target] = row.S(source);
        result["fbaPublishedAt"] = Timestamp(row["inventory_published_at"]);
        result["fbaSource"] = "mart.fba_inventory_current.available";
        result["salesRange"] = new { startDate = row.S("start_date"), endDate = row.S("end_date"), missingDates };
        result["categoriesBySku"] = ArrayOf(row, "categories").Select(item => new
        {
            key = Text(item!, "kind") == "root" ? EncodeIdentity(Text(item!, "account"), Text(item!, "root_code")) : Text(item!, "kind"),
            label = Text(item!, "label"), skuCount = Text(item!, "sku_count"), shareRatio = item!["share_ratio"]?.GetValue<string>(),
        }).ToArray();
        result["operatorsOnSale"] = ArrayOf(row, "operators").Select(item => new
        {
            key = EncodeIdentity(Text(item!, "account"), Text(item!, "value")), operatorName = Text(item!, "label"), onSaleCount = Text(item!, "on_sale_count"),
        }).ToArray();
        result["sitesOnSale"] = ArrayOf(row, "sites").Select(item => new
        {
            key = Text(item!, "value"), siteLabel = Text(item!, "label"), onSaleCount = Text(item!, "on_sale_count"),
        }).ToArray();
        return result;
    }

    public static Dictionary<string, object?> MapDetail(Dictionary<string, object?> row, string[] key)
    {
        var inches = row.S("dimensionUnit") == "inches";
        var pounds = row.S("weightUnit") == "pounds";
        List<string> warnings = [];
        if (new[] { "fee", "feeCurrency", "length", "width", "height", "weight" }.Any(field => row[field] is null))
            warnings.Add("部分商品补充详情缺失，保留为空。");
        if (!inches && new[] { "dimensionUnit", "length", "width", "height" }.Any(field => row[field] is not null))
            warnings.Add("尺寸原单位缺失或不是 inches，未提供英寸值。");
        if (!pounds && (row["weightUnit"] is not null || row["weight"] is not null))
            warnings.Add("重量原单位缺失或不是 pounds，未提供磅值。");
        var result = Meta(row["published_at"], true, warnings);
        result["id"] = EncodeIdentity(key);
        foreach (var field in new[] { "fee", "feeCurrency", "feeSource", "dimensionUnit", "weightUnit" }) result[field] = row.S(field);
        result["lengthInches"] = inches ? row.S("length") : null;
        result["widthInches"] = inches ? row.S("width") : null;
        result["heightInches"] = inches ? row.S("height") : null;
        result["weightPounds"] = pounds ? row.S("weight") : null;
        result["updatedAt"] = Timestamp(row["attributes_projected_at"]);
        return result;
    }

    private static async Task<IResult> Guard(Func<Task<object>> read, ILogger log, CancellationToken ct)
    {
        try { return Results.Ok(await read()); }
        catch (RequestError ex)
        {
            var missing = ex.Code == "LISTING_NOT_FOUND";
            return Error(missing ? 404 : 400, ex.Code, missing ? "未找到当前商品刊登。" : "请检查商品筛选、分页或详情参数。");
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            log.LogWarning("Product catalog read failed ({ExceptionType})", ex.GetType().Name);
            return Error(503, "DATA_UNAVAILABLE", "商品数据读取失败或超时，请稍后重试。");
        }
    }

    private static IResult Error(int status, string code, string message) => Results.Json(
        new { title = code, message, detail = message, error = new { code, message } }, statusCode: status);
}
