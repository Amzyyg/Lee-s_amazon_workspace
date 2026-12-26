using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Exact drill identity for domestic current stock. A null or absent field imposes no constraint, a
// supplied field is an exact AND match; text search is never used to stand in for an exact drill.
public sealed class DomesticExactIdentity
{
    public string? SourceAccount { get; set; }
    public string? WarehouseId { get; set; }
    public string? Sku { get; set; }
    public string? Msku { get; set; }
    public string? Asin { get; set; }
    public string? Fnsku { get; set; }
}

public sealed class DomesticInventorySort
{
    public string Field { get; set; } = "";
    public string Direction { get; set; } = "asc";
}

// One request shape for domestic current stock. Every applied value is echoed back through queryEcho,
// and a filter this read model cannot honour is rejected instead of being silently dropped.
public sealed class DomesticInventoryQuery
{
    public DomesticExactIdentity ExactIdentity { get; set; } = new();
    public string? SourceAccount { get; set; }
    public string[] WarehouseIds { get; set; } = [];
    // Current category selection is a list of category codes from the published dictionary; the server
    // expands each selected code to its published descendants.
    public string[] CategoryIds { get; set; } = [];
    public string[] OwnerIds { get; set; } = [];
    public string Text { get; set; } = "";
    public string StockPresence { get; set; } = "all";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] DispositionIds { get; set; } = [];
    public string[] EventTypes { get; set; } = [];
    public string[] ReferenceIds { get; set; } = [];
    public string[] RegionIds { get; set; } = [];
    public string[] CountryIds { get; set; } = [];
    public string Reconciliation { get; set; } = "all";
    public DomesticInventorySort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}

public static class DomesticInventoryQueries
{
    private const string View = "mart.domestic_inventory_current";
    private const string PublicationsView = "mart.domestic_inventory_publications";
    private const string Dataset = "api_107";
    private const string Grain = "current";
    private const string SkuGrain = "sku";
    private const int MaxPage = 100000;
    private const int MaxFilterValues = 200;
    private const int MaxTextLength = 200;
    private const string CostsUnavailable =
        "The source provides purchaseCost and arrivedCost without a currency, and no landed cost is verified; costs are not shown.";

    private static readonly int[] PageSizes = [25, 50, 100, 200];

    // The quantity columns the "has stock" and "zero or missing" filters cover, under their source field
    // names. A negative value is not stock and is not zero, so it stays visible under "all" only. The
    // filter tests each column independently; no two balances are added together.
    private static readonly string[] StockFields =
    [
        "available_quantity", "inbound_quantity", "reserved_quantity", "reserved_fc_transfer",
        "erp_inbound_working", "erp_inbound_wait_shipped", "inventory_quantity", "defective_quantity"
    ];

    // The balances a SKU group reports, one published source column each. A group sum is formed inside one
    // balance only: the response never carries a figure that adds two of them.
    private static readonly (string Key, string Column)[] SkuQuantityFields =
    [
        ("availableQuantity", "available_quantity"), ("inventoryQuantity", "inventory_quantity"),
        ("reservedQuantity", "reserved_quantity"), ("reservedFCTransfer", "reserved_fc_transfer"),
        ("erpInboundWorking", "erp_inbound_working"), ("erpInboundWaitShipped", "erp_inbound_wait_shipped"),
        ("inboundQuantity", "inbound_quantity"), ("defectiveQuantity", "defective_quantity"),
        ("poQuantity", "po_quantity"), ("purchaseQuantity", "purchase_quantity"), ("plQuantity", "pl_quantity")
    ];

    private static readonly string[] Columns =
    [
        "image", "brand", "productName", "sku", "warehouse", "unit", "warehouseCountry",
        "availableQuantity", "inventoryQuantity", "reservedQuantity", "reservedFCTransfer",
        "erpInboundWorking", "erpInboundWaitShipped", "inboundQuantity", "defectiveQuantity", "poQuantity", "purchaseQuantity", "plQuantity",
        "category", "owner", "productState", "sourceCreatedAt", "sourceUpdatedAt"
    ];

    private static readonly Dictionary<string, string> SortColumns = new(StringComparer.Ordinal)
    {
        ["sku"] = "f.sku", ["msku"] = "f.msku", ["asin"] = "f.asin", ["fnsku"] = "f.fnsku",
        ["productName"] = "f.product_name", ["brand"] = "f.brand_name", ["warehouseName"] = "f.warehouse_name",
        ["warehouseId"] = "f.warehouse_id", ["warehouseCountry"] = "f.warehouse_country", ["category"] = "f.category_code",
        ["owner"] = "f.owner_name", ["productState"] = "f.product_state",
        ["availableQuantity"] = "f.available_quantity", ["inventoryQuantity"] = "f.inventory_quantity",
        ["reservedQuantity"] = "f.reserved_quantity", ["reservedFCTransfer"] = "f.reserved_fc_transfer",
        ["erpInboundWorking"] = "f.erp_inbound_working", ["erpInboundWaitShipped"] = "f.erp_inbound_wait_shipped",
        ["inboundQuantity"] = "f.inbound_quantity", ["defectiveQuantity"] = "f.defective_quantity",
        ["poQuantity"] = "f.po_quantity", ["purchaseQuantity"] = "f.purchase_quantity", ["plQuantity"] = "f.pl_quantity",
        ["sourceUpdatedAt"] = "f.source_updated_at"
    };

    // The SKU view sorts grouped rows, so its whitelist names group aliases: the SKU, the group name, the
    // number of matched warehouse rows, and one sum per balance. A row column that has no group value
    // (warehouse name, msku, updated time) is deliberately absent.
    private static readonly Dictionary<string, string> SkuSortColumns = BuildSkuSortColumns();

    private static Dictionary<string, string> BuildSkuSortColumns()
    {
        var sorts = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["sku"] = "sku", ["productName"] = "group_product_name", ["warehouseCount"] = "warehouse_count"
        };
        foreach (var (key, column) in SkuQuantityFields) sorts[key] = column + "_sum";
        return sorts;
    }

    public static void MapDomesticInventoryQueries(this WebApplication app)
    {
        app.MapGet("/api/inventory/domestic/options", Options);
        app.MapPost("/api/inventory/domestic/query", Query);
        app.MapPost("/api/inventory/domestic/skus", Skus);
    }

    private static string? Iso(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);

    private static void Normalize(DomesticInventoryQuery q)
    {
        q.ExactIdentity ??= new DomesticExactIdentity();
        q.WarehouseIds ??= [];
        q.CategoryIds ??= [];
        q.OwnerIds ??= [];
        q.Text ??= "";
        q.StartDate ??= "";
        q.EndDate ??= "";
        q.StockPresence ??= "all";
        q.DispositionIds ??= [];
        q.EventTypes ??= [];
        q.ReferenceIds ??= [];
        q.RegionIds ??= [];
        q.CountryIds ??= [];
        q.Reconciliation ??= "all";
    }

    private static async Task<IResult> Options(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db,
            "SELECT DISTINCT warehouse_id, warehouse_name FROM " + View, null, ct);
        var owners = await Rows(db,
            "SELECT DISTINCT owner_id, owner_name FROM " + View + " WHERE owner_id IS NOT NULL", null, ct);
        var categories = await Rows(db,
            "SELECT category_code, category_name, parent_code, state FROM mart.product_categories ORDER BY category_code", null, ct);
        var publications = await Rows(db,
            "SELECT dataset, source_account, batch_id, published_at, warehouse_ids FROM " + PublicationsView, null, ct);

        var published = publications.Count > 0;
        var asOf = MaxPublished(publications);
        var publishedIds = publications.SelectMany(p => p["warehouse_ids"] as string[] ?? [])
            .Where(id => !string.IsNullOrEmpty(id)).Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal).ToArray();

        return Results.Ok(new
        {
            asOf = Iso(asOf),
            warehouses = new
            {
                state = publishedIds.Length > 0 || rows.Count > 0 ? "available" : published ? "empty" : "unavailable",
                options = WarehouseOptions(rows, publishedIds),
                unavailableReason = publishedIds.Length > 0 || rows.Count > 0 || published
                    ? null
                    : "No published domestic inventory snapshot."
            },
            owners = OptionValues(owners.Where(r => r.S("owner_id") is not null)
                    .Select(r => (r.S("owner_id")!, r.S("owner_name") ?? r.S("owner_id")!)),
                View, published, "No published domestic inventory snapshot."),
            categories = CategoryValues(categories),
            columns = Columns,
            sortableFields = SortColumns.Keys.ToArray(),
            // The SKU view groups rows, so the fields it may sort by are its own list: the warehouse-row
            // sortable fields are not a superset and the client never substitutes one for the other.
            skuSortableFields = SkuSortColumns.Keys.ToArray(),
            capabilities = new object[]
            {
                Capability("category", categories.Count > 0, "No published category dictionary for this source account."),
                Capability("owner", owners.Count > 0, "Published domestic rows carry no product manager ID."),
                Capability("costs", false, CostsUnavailable)
            },
            paging = new { sizes = PageSizes, defaultSize = 50 }
        });
    }

    private static DateTime? MaxPublished(List<Dictionary<string, object?>> publications)
    {
        var values = publications.Select(p => p["published_at"] as DateTime?)
            .Where(v => v is not null).Select(v => v!.Value).ToArray();
        return values.Length == 0 ? null : values.Max();
    }

    private static object Capability(string key, bool available, string reason) =>
        new { key, available, unavailableReason = available ? null : reason };

    private static object OptionValues(IEnumerable<(string Id, string Label)> values, string source, bool published, string reason)
    {
        var options = values.Distinct()
            .OrderBy(v => v.Label, StringComparer.Ordinal).ThenBy(v => v.Id, StringComparer.Ordinal)
            .Select(v => new { id = v.Id, label = v.Label, source })
            .ToArray();
        return new
        {
            state = options.Length > 0 ? "available" : published ? "empty" : "unavailable",
            options,
            unavailableReason = options.Length > 0 || published ? null : reason
        };
    }

    // Warehouses come from published rows and from the published scope itself, so a warehouse covered by
    // the scope is still offered when its current stock is empty. An id without a published name is
    // labelled with the id rather than hidden.
    private static object[] WarehouseOptions(List<Dictionary<string, object?>> rows, string[] publishedIds)
    {
        var labels = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in rows)
            if (row.S("warehouse_id") is { } id) labels[id] = row.S("warehouse_name") ?? id;
        foreach (var id in publishedIds) labels.TryAdd(id, id);
        return labels
            .Select(pair => (Id: pair.Key, Label: pair.Value == pair.Key ? pair.Key : pair.Value + " (" + pair.Key + ")"))
            .OrderBy(v => v.Label, StringComparer.Ordinal).ThenBy(v => v.Id, StringComparer.Ordinal)
            .Select(v => (object)new { id = v.Id, label = v.Label, source = View })
            .ToArray();
    }

    private static object CategoryValues(List<Dictionary<string, object?>> rows)
    {
        var options = rows.Where(r => r.S("category_code") is not null)
            .Select(r => new
            {
                id = r.S("category_code")!,
                label = r.S("category_name") is { } name ? r.S("category_code") + "-" + name : r.S("category_code")!,
                source = "mart.product_categories",
                parentCode = r.S("parent_code"),
                state = r.S("state") ?? "unknown"
            })
            .ToArray();
        return new
        {
            state = options.Length > 0 ? "available" : "unavailable",
            options,
            unavailableReason = options.Length > 0 ? null : "No published category dictionary for this source account."
        };
    }

    private static async Task<IResult> Query(DomesticInventoryQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(q, SortColumns);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var account = string.IsNullOrEmpty(q.SourceAccount) ? q.ExactIdentity.SourceAccount : q.SourceAccount;

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?>
        {
            ["take"] = q.PageSize, ["skip"] = (q.Page - 1) * q.PageSize
        };
        var where = " WHERE " + Where(q, args);
        var total = (await Rows(db, "SELECT count(*) AS count FROM " + View + " f" + where, args, ct))[0];
        var order = string.Join(", ", SortExpression(q, SortColumns), "f.batch_id asc, f.page_no asc, f.ordinal asc");
        var data = await Rows(db, "SELECT * FROM " + View + " f" + where + " ORDER BY " + order + " LIMIT @take OFFSET @skip", args, ct);
        var publications = await Rows(db,
            "SELECT dataset, source_account, batch_id, published_at, warehouse_ids FROM " + PublicationsView, null, ct);
        await tx.CommitAsync(ct);

        var batches = BatchIds(publications, account);
        var dataVersion = Grain + ":" + Dataset + ":" + string.Join(",", batches.Select(FormatBatch));
        var rows = data.Select(MapRow).ToArray();
        var state = publications.Count > 0 ? "complete" : "unavailable";

        var response = Envelope(rows, Convert.ToInt64(total["count"], CultureInfo.InvariantCulture), q.Page, q.PageSize,
            Echo(q), View, Grain, MaxPublished(publications), state);
        response["coverage"] = null;
        response["dataVersion"] = dataVersion;
        response["batchIds"] = batches.Select(FormatBatch).ToArray();
        response["columns"] = Columns;
        if (state == "unavailable") response["unavailableReason"] = "No published domestic inventory snapshot.";
        return Results.Ok(response);
    }

    // One group per published (source account, sku). The page selects groups over the whole filtered set and
    // the matched warehouse rows of exactly those groups come back inline, so a parent and its children
    // always describe one publication and one filter. A sum is formed inside one balance only, and a
    // group-level name, image, brand or unit is published only when every matched row agrees on it.
    private static async Task<IResult> Skus(DomesticInventoryQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(q, SkuSortColumns);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var account = string.IsNullOrEmpty(q.SourceAccount) ? q.ExactIdentity.SourceAccount : q.SourceAccount;

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?>
        {
            ["take"] = q.PageSize, ["skip"] = (q.Page - 1) * q.PageSize
        };
        var where = Where(q, args);
        var total = (await Rows(db,
            "SELECT count(*) AS count FROM (SELECT 1 FROM " + View + " f WHERE " + where +
            " GROUP BY f.source_account, f.sku) groups", args, ct))[0];
        var sql =
            "WITH matched AS (SELECT * FROM " + View + " f WHERE " + where + "), " +
            "grouped AS (SELECT m.source_account, m.sku, " + SkuGroupSelect() +
            " FROM matched m GROUP BY m.source_account, m.sku ORDER BY " + SkuOrderBy(q, "") +
            ", sku asc, source_account asc LIMIT @take OFFSET @skip) " +
            "SELECT m.*, g.warehouse_count, g.unit_variants, g.group_product_name, g.group_image_url, " +
            "g.group_brand_name, g.group_unit, " + SkuGroupColumns() +
            " FROM grouped g JOIN matched m " +
            "ON m.source_account = g.source_account AND m.sku IS NOT DISTINCT FROM g.sku" +
            " ORDER BY " + SkuOrderBy(q, "g.") + ", g.sku asc, g.source_account asc, m.warehouse_name asc NULLS LAST, m.warehouse_id asc";
        var data = await Rows(db, sql, args, ct);
        var publications = await Rows(db,
            "SELECT dataset, source_account, batch_id, published_at, warehouse_ids FROM " + PublicationsView, null, ct);
        await tx.CommitAsync(ct);

        var batches = BatchIds(publications, account);
        var dataVersion = Grain + ":" + Dataset + ":" + string.Join(",", batches.Select(FormatBatch));
        var groups = new List<object>();
        var warehouses = new List<object>();
        string? currentKey = null;
        foreach (var row in data)
        {
            var key = SkuGroupKey(row);
            if (!string.Equals(key, currentKey, StringComparison.Ordinal))
            {
                warehouses = [];
                groups.Add(MapSkuGroup(row, warehouses));
                currentKey = key;
            }
            warehouses.Add(MapRow(row));
        }

        var state = publications.Count > 0 ? "complete" : "unavailable";
        var response = Envelope(groups, Convert.ToInt64(total["count"], CultureInfo.InvariantCulture), q.Page, q.PageSize,
            Echo(q), View, SkuGrain, MaxPublished(publications), state);
        response["coverage"] = null;
        response["dataVersion"] = dataVersion;
        response["batchIds"] = batches.Select(FormatBatch).ToArray();
        response["columns"] = Columns;
        if (state == "unavailable") response["unavailableReason"] = "No published domestic inventory snapshot.";
        return Results.Ok(response);
    }

    // Group columns are built from the one quantity list so a key, its sum alias and its reported alias can
    // never drift apart.
    private static string SkuGroupSelect()
    {
        var unit = "nullif(btrim(m.unit), '') COLLATE \"C\"";
        var parts = new List<string>
        {
            "count(*) AS warehouse_count",
            "count(DISTINCT " + unit + ") AS unit_variants",
            "CASE WHEN count(DISTINCT m.product_name) = 1 AND count(m.product_name) = count(*) " +
            "THEN min(m.product_name) END AS group_product_name",
            "CASE WHEN count(DISTINCT m.image_url) = 1 AND count(m.image_url) = count(*) " +
            "THEN min(m.image_url) END AS group_image_url",
            "CASE WHEN count(DISTINCT m.brand_name) = 1 AND count(m.brand_name) = count(*) " +
            "THEN min(m.brand_name) END AS group_brand_name",
            "CASE WHEN count(DISTINCT " + unit + ") = 1 AND count(" + unit + ") = count(*) " +
            "THEN min(" + unit + ") END AS group_unit"
        };
        foreach (var (_, column) in SkuQuantityFields)
            parts.Add("sum(m." + column + ") AS " + column + "_sum, count(m." + column + ") AS " + column + "_reported");
        return string.Join(", ", parts);
    }

    private static string SkuGroupColumns() =>
        string.Join(", ", SkuQuantityFields.SelectMany(f => new[] { "g." + f.Column + "_sum", "g." + f.Column + "_reported" }));

    private static string SkuOrderBy(DomesticInventoryQuery q, string prefix)
    {
        var field = q.Sort is null ? "sku" : SkuSortColumns[q.Sort.Field];
        var direction = q.Sort?.Direction ?? "asc";
        return prefix + field + " " + direction + " NULLS LAST";
    }

    // Hash the JSON tuple to preserve nulls and separators in the exact account and SKU while emitting a short opaque key.
    private static string SkuGroupKey(Dictionary<string, object?> r) =>
        SkuGrain + ":" + Convert.ToHexString(SHA256.HashData(
            JsonSerializer.SerializeToUtf8Bytes(new[] { r.S("source_account"), r.S("sku") })));

    private static object MapSkuGroup(Dictionary<string, object?> r, List<object> warehouses)
    {
        var count = Convert.ToInt32(r["warehouse_count"], CultureInfo.InvariantCulture);
        var rawUnit = r.S("group_unit");
        var unit = string.IsNullOrWhiteSpace(rawUnit) ? null : rawUnit.Trim();
        var unitConflict = Convert.ToInt32(r["unit_variants"], CultureInfo.InvariantCulture) > 1;
        var comparable = !unitConflict && unit is not null;
        var totals = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var (key, column) in SkuQuantityFields)
        {
            var reported = Convert.ToInt32(r[column + "_reported"], CultureInfo.InvariantCulture);
            totals[key] = new
            {
                sum = comparable ? Decimal(r.N(column + "_sum")) : null,
                reported,
                missing = count - reported
            };
        }
        return new
        {
            groupKey = SkuGroupKey(r),
            sourceAccount = r.S("source_account"),
            sku = r.S("sku"),
            productName = r.S("group_product_name"),
            imageUrl = r.S("group_image_url"),
            brandName = r.S("group_brand_name"),
            unit = comparable ? unit : null,
            // Two different units in one group mean the per-balance sums are not comparable as one quantity;
            // the flag travels with the group so the UI can say so instead of labelling the sum with a unit.
            unitConflict,
            warehouseCount = count,
            totals,
            warehouses
        };
    }

    private static string? Problem(DomesticInventoryQuery q, IReadOnlyDictionary<string, string> sorts)
    {
        var lists = new[] { q.WarehouseIds, q.CategoryIds, q.OwnerIds, q.DispositionIds, q.EventTypes, q.ReferenceIds, q.RegionIds, q.CountryIds };
        if (lists.Any(list => list.Length > MaxFilterValues)) return "Too many filter values.";
        if (lists.Any(list => list.Any(value => value.Length > MaxTextLength))) return "A filter value is too long.";
        if (q.Text.Length > MaxTextLength) return "Search text is too long.";
        if (q.Page is < 1 or > MaxPage || !PageSizes.Contains(q.PageSize)) return "Invalid page or page size.";
        if (q.Sort is not null && q.Sort.Direction is not ("asc" or "desc")) return "Invalid sort direction.";
        if (q.Sort is not null && (q.Sort.Field is null || !sorts.ContainsKey(q.Sort.Field)))
            return "Unknown sort field.";
        var identity = q.ExactIdentity;
        var identityValues = new[]
        {
            identity.SourceAccount, identity.WarehouseId, identity.Sku, identity.Msku, identity.Asin, identity.Fnsku
        };
        if (identityValues.Any(value => value is { Length: > MaxTextLength })) return "An exact identity value is too long.";
        if (q.SourceAccount is { Length: > MaxTextLength }) return "Source account is too long.";
        if (q.StockPresence is not ("all" or "hasStock" or "zeroOrMissing")) return "Unknown stock presence filter.";
        if (!string.IsNullOrEmpty(q.SourceAccount) && !string.IsNullOrEmpty(identity.SourceAccount) &&
            q.SourceAccount != identity.SourceAccount) return "Conflicting source accounts.";

        // Domestic stock is one published snapshot of the current quantities. A date range, a ledger
        // country or disposition, a movement event and a reconciliation state are different sources and
        // are rejected rather than approximated from the snapshot.
        if (q.StartDate.Length > 0 || q.EndDate.Length > 0) return "Domestic stock is one published snapshot and takes no date range.";
        if (q.DispositionIds.Length > 0) return "Domestic stock rows carry no disposition.";
        if (q.CountryIds.Length > 0 || q.RegionIds.Length > 0) return "Domestic stock has no ledger country or region filter.";
        if (q.EventTypes.Length > 0 || q.ReferenceIds.Length > 0) return "Domestic stock has no movement event filter.";
        if (q.Reconciliation != "all") return "Domestic stock has no reconciliation filter.";
        return null;
    }

    private static string Where(DomesticInventoryQuery q, Dictionary<string, object?> args)
    {
        var parts = new List<string>();
        args["warehouses"] = q.WarehouseIds;
        args["categories"] = q.CategoryIds;
        args["owners"] = q.OwnerIds;
        args["text"] = q.Text;

        var account = string.IsNullOrEmpty(q.SourceAccount) ? q.ExactIdentity.SourceAccount : q.SourceAccount;
        if (!string.IsNullOrEmpty(account))
        {
            parts.Add("f.source_account = @account");
            args["account"] = account;
        }
        parts.Add("(@text = '' OR concat_ws(' ', f.sku, f.msku, f.asin, f.fnsku) ILIKE '%' || @text || '%')");

        AddSet(parts, "warehouses", "f.warehouse_id");
        AddSet(parts, "owners", "f.owner_id");
        parts.Add("(cardinality(@categories::text[]) = 0 OR EXISTS (SELECT 1 FROM mart.sales_category_descendants d " +
                  "JOIN mart.product_categories ancestor ON ancestor.source_account = d.source_account AND ancestor.category = d.selected_category " +
                  "JOIN mart.product_categories member ON member.source_account = d.source_account AND member.category = d.member_category " +
                  "WHERE d.source_account = f.source_account AND ancestor.category_code = ANY(@categories) " +
                  "AND member.category_code = f.category_code))");
        parts.Add(StockPresence(q.StockPresence));

        var identity = q.ExactIdentity;
        AddExact(parts, args, "source_account", "exactAccount", identity.SourceAccount);
        AddExact(parts, args, "warehouse_id", "exactWarehouse", identity.WarehouseId);
        AddExact(parts, args, "sku", "exactSku", identity.Sku);
        AddExact(parts, args, "msku", "exactMsku", identity.Msku);
        AddExact(parts, args, "asin", "exactAsin", identity.Asin);
        AddExact(parts, args, "fnsku", "exactFnsku", identity.Fnsku);
        return string.Join(" AND ", parts);
    }

    private static void AddSet(List<string> parts, string key, string column) =>
        parts.Add($"(cardinality(@{key}::text[]) = 0 OR {column} = ANY(@{key}))");

    private static void AddExact(List<string> parts, Dictionary<string, object?> args, string column, string key, string? value)
    {
        if (string.IsNullOrEmpty(value)) return;
        parts.Add($"f.{column} = @{key}");
        args[key] = value;
    }

    private static string StockPresence(string presence) => presence switch
    {
        "hasStock" => "(" + string.Join(" OR ", StockFields.Select(field => $"COALESCE(f.{field}, 0) > 0")) + ")",
        "zeroOrMissing" => "(" + string.Join(" AND ", StockFields.Select(field => $"COALESCE(f.{field}, 0) = 0")) + ")",
        _ => "TRUE"
    };

    private static string SortExpression(DomesticInventoryQuery q, IReadOnlyDictionary<string, string> sorts)
    {
        if (q.Sort is null) return "f.sku asc";
        return sorts[q.Sort.Field] + " " + q.Sort.Direction + " NULLS LAST";
    }

    private static object Echo(DomesticInventoryQuery q)
    {
        var sort = q.Sort ?? new DomesticInventorySort { Field = "sku", Direction = "asc" };
        return new
        {
            exactIdentity = new
            {
                sourceAccount = q.ExactIdentity.SourceAccount,
                warehouseId = q.ExactIdentity.WarehouseId,
                sku = q.ExactIdentity.Sku,
                msku = q.ExactIdentity.Msku,
                asin = q.ExactIdentity.Asin,
                fnsku = q.ExactIdentity.Fnsku
            },
            sourceAccount = q.SourceAccount,
            warehouseIds = q.WarehouseIds,
            categoryIds = q.CategoryIds,
            ownerIds = q.OwnerIds,
            text = q.Text,
            stockPresence = q.StockPresence,
            sort = new { field = sort.Field, direction = sort.Direction },
            page = q.Page,
            pageSize = q.PageSize
        };
    }

    private static string FormatBatch(long batchId) => batchId.ToString(CultureInfo.InvariantCulture);

    // Ordered published batch ids for the requested account. Page and page size are excluded: a new page
    // of the same publication keeps the version, a newly published batch changes it.
    private static long[] BatchIds(List<Dictionary<string, object?>> publications, string? account)
    {
        IEnumerable<Dictionary<string, object?>> scoped = publications;
        if (!string.IsNullOrEmpty(account)) scoped = scoped.Where(p => p.S("source_account") == account);
        return scoped.Select(p => Convert.ToInt64(p["batch_id"], CultureInfo.InvariantCulture))
            .Distinct().Order().ToArray();
    }

    private static object MapRow(Dictionary<string, object?> r) => new
    {
        rowKey = Grain + ":" + r.S("batch_id") + ":" + r.S("page_no") + ":" + r.S("ordinal"),
        batchId = r.S("batch_id"),
        identity = new
        {
            sourceAccount = r.S("source_account"),
            warehouseId = r.S("warehouse_id"),
            warehouseName = r.S("warehouse_name"),
            warehouseCountry = r.S("warehouse_country"),
            sku = r.S("sku"),
            msku = r.S("msku"),
            asin = r.S("asin"),
            fnsku = r.S("fnsku"),
            productId = r.S("product_id"),
            productName = r.S("product_name"),
            imageUrl = r.S("image_url"),
            brandName = r.S("brand_name"),
            categoryCode = r.S("category_code"),
            categoryName = r.S("category_name") ?? r.S("source_category_name"),
            categoryMatched = r["category_matched"] is true,
            categoryState = r.S("category_state"),
            ownerId = r.S("owner_id"),
            ownerName = r.S("owner_name"),
            productState = r.S("product_state"),
            unit = r.S("unit")
        },
        // Source field names, one published value each. These are separate source balances and are never
        // combined, compared or summed by the API.
        quantities = new
        {
            availableQuantity = Decimal(r.N("available_quantity")),
            inventoryQuantity = Decimal(r.N("inventory_quantity")),
            reservedQuantity = Decimal(r.N("reserved_quantity")),
            reservedFCTransfer = Decimal(r.N("reserved_fc_transfer")),
            erpInboundWorking = Decimal(r.N("erp_inbound_working")),
            erpInboundWaitShipped = Decimal(r.N("erp_inbound_wait_shipped")),
            inboundQuantity = Decimal(r.N("inbound_quantity")),
            defectiveQuantity = Decimal(r.N("defective_quantity")),
            poQuantity = Decimal(r.N("po_quantity")),
            purchaseQuantity = Decimal(r.N("purchase_quantity")),
            plQuantity = Decimal(r.N("pl_quantity"))
        },
        sourceCreatedAt = r.S("source_created_at"),
        sourceUpdatedAt = r.S("source_updated_at"),
        snapshotPublishedAt = Iso(r["published_at"] as DateTime?)
    };
}
