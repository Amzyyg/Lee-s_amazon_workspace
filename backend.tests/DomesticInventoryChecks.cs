using System.Reflection;
using System.Text.Json;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

public static class DomesticInventoryChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var type = typeof(DomesticInventoryQueries);
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Static;
        T Field<T>(string name) => (T)type.GetField(name, flags)!.GetValue(null)!;
        object Call(string name, params object[] args) => type.GetMethod(name, flags)!.Invoke(null, args)!;
        JsonElement Json(object value) => JsonSerializer.SerializeToElement(value);

        var columns = Field<string[]>("Columns");
        assert(new[] { "owner", "poQuantity", "purchaseQuantity" }.All(columns.Contains), "Domestic published columns include owner and both purchase quantities");
        assert(!new[] { "asin", "msku", "fnsku" }.Any(columns.Contains), "Marketplace identifiers are removed from domestic table columns only");
        var stock = Field<string[]>("StockFields");
        assert(stock.Length == 8 && !stock.Contains("po_quantity") && !stock.Contains("purchase_quantity"), "Purchase balances do not change physical stock-presence filters");
        var sorts = Field<Dictionary<string, string>>("SortColumns");
        var skuSorts = Field<Dictionary<string, string>>("SkuSortColumns");
        foreach (var (key, column) in new[] { ("poQuantity", "po_quantity"), ("purchaseQuantity", "purchase_quantity") })
        {
            assert(sorts[key] == "f." + column, "Warehouse sort uses " + column);
            assert(skuSorts[key] == column + "_sum", "SKU sort uses independent " + column + " sum");
        }

        var row = new Dictionary<string, object?>
        {
            ["batch_id"] = 1L, ["page_no"] = 1, ["ordinal"] = 1,
            ["category_matched"] = false, ["published_at"] = null,
            ["sku"] = "SYN-SKU", ["owner_name"] = "Owner A",
            ["msku"] = "SYN-MSKU", ["asin"] = "SYN-ASIN", ["fnsku"] = "SYN-FNSKU",
            ["available_quantity"] = 0m, ["po_quantity"] = 200m, ["purchase_quantity"] = 200m
        };
        var mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("poQuantity").GetString() == "200", "PO quantity is mapped as its own decimal string");
        assert(mapped.GetProperty("quantities").GetProperty("purchaseQuantity").GetString() == "200", "Purchase quantity is mapped independently, never 400");
        assert(mapped.GetProperty("quantities").GetProperty("availableQuantity").GetString() == "0", "Physical zero stock remains zero");
        assert(mapped.GetProperty("identity").GetProperty("ownerName").GetString() == "Owner A", "Warehouse owner is preserved");
        assert(mapped.GetProperty("identity").GetProperty("asin").GetString() == "SYN-ASIN", "Hidden identifiers remain available for exact identity and inspector");
        row["po_quantity"] = null;
        row["purchase_quantity"] = 0m;
        mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("poQuantity").ValueKind == JsonValueKind.Null, "Missing PO quantity is not zero");
        assert(mapped.GetProperty("quantities").GetProperty("purchaseQuantity").GetString() == "0", "Reported purchase zero is retained");

        var fields = Field<(string Key, string Column)[]>("SkuQuantityFields");
        var group = new Dictionary<string, object?> { ["warehouse_count"] = 2, ["unit_variants"] = 1 };
        foreach (var (_, column) in fields)
        {
            group[column + "_sum"] = null;
            group[column + "_reported"] = 0;
        }
        group["po_quantity_sum"] = 200m;
        group["po_quantity_reported"] = 1;
        group["purchase_quantity_sum"] = 200m;
        group["purchase_quantity_reported"] = 2;
        var totals = Json(Call("MapSkuGroup", group, new List<object>())).GetProperty("totals");
        assert(totals.GetProperty("poQuantity").GetProperty("sum").GetString() == "200", "SKU PO sum remains independent");
        assert(totals.GetProperty("poQuantity").GetProperty("missing").GetInt32() == 1, "SKU PO missing count is retained");
        assert(totals.GetProperty("purchaseQuantity").GetProperty("sum").GetString() == "200" && totals.GetProperty("purchaseQuantity").GetProperty("missing").GetInt32() == 0, "SKU purchase sum and completeness remain independent");
        assert(totals.GetProperty("availableQuantity").GetProperty("sum").ValueKind == JsonValueKind.Null, "All-missing group stock remains null");
        var sql = (string)Call("SkuGroupSelect");
        assert(sql.Contains("sum(m.po_quantity) AS po_quantity_sum, count(m.po_quantity) AS po_quantity_reported"), "PO SQL aggregates only its source column");
        assert(sql.Contains("sum(m.purchase_quantity) AS purchase_quantity_sum, count(m.purchase_quantity) AS purchase_quantity_reported"), "Purchase SQL aggregates only its source column");
    }
}
