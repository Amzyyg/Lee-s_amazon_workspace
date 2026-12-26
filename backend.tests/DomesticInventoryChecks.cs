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
        assert(columns.Contains("plQuantity"), "Domestic published columns include independent plan quantity");
        assert(!new[] { "asin", "msku", "fnsku" }.Any(columns.Contains), "Marketplace identifiers are removed from domestic table columns only");
        var stock = Field<string[]>("StockFields");
        assert(stock.Length == 8 && !stock.Contains("po_quantity") && !stock.Contains("purchase_quantity"), "Purchase balances do not change physical stock-presence filters");
        assert(!stock.Contains("pl_quantity"), "Plan quantity does not change physical stock-presence filters");
        var sorts = Field<Dictionary<string, string>>("SortColumns");
        var skuSorts = Field<Dictionary<string, string>>("SkuSortColumns");
        foreach (var (key, column) in new[] { ("poQuantity", "po_quantity"), ("purchaseQuantity", "purchase_quantity"), ("plQuantity", "pl_quantity") })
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
            ["available_quantity"] = 0m, ["po_quantity"] = 200m, ["purchase_quantity"] = 200m, ["pl_quantity"] = 75m
        };
        var mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("poQuantity").GetString() == "200", "PO quantity is mapped as its own decimal string");
        assert(mapped.GetProperty("quantities").GetProperty("purchaseQuantity").GetString() == "200", "Purchase quantity is mapped independently, never 400");
        assert(mapped.GetProperty("quantities").GetProperty("plQuantity").GetString() == "75", "Plan quantity is mapped as its own decimal string");
        assert(mapped.GetProperty("quantities").GetProperty("availableQuantity").GetString() == "0", "Physical zero stock remains zero");
        assert(mapped.GetProperty("identity").GetProperty("ownerName").GetString() == "Owner A", "Warehouse owner is preserved");
        assert(mapped.GetProperty("identity").GetProperty("asin").GetString() == "SYN-ASIN", "Hidden identifiers remain available for exact identity and inspector");
        row["po_quantity"] = null;
        row["purchase_quantity"] = 0m;
        mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("poQuantity").ValueKind == JsonValueKind.Null, "Missing PO quantity is not zero");
        assert(mapped.GetProperty("quantities").GetProperty("purchaseQuantity").GetString() == "0", "Reported purchase zero is retained");
        row["pl_quantity"] = 0m;
        mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("plQuantity").GetString() == "0", "Reported plan zero is retained");
        row["pl_quantity"] = null;
        mapped = Json(Call("MapRow", row));
        assert(mapped.GetProperty("quantities").GetProperty("plQuantity").ValueKind == JsonValueKind.Null, "Missing plan quantity is not zero");

        string GroupKey(string? account, string? sku) => (string)Call("SkuGroupKey", new Dictionary<string, object?>
        {
            ["source_account"] = account, ["sku"] = sku
        });
        const string groupAccount = "account:仓库";
        const string groupSku = "SKU:https://example.invalid/商品";
        var groupKey = GroupKey(groupAccount, groupSku);
        assert(groupKey == GroupKey(groupAccount, groupSku), "The same exact account and SKU produce a stable group key");
        assert(groupKey != GroupKey("other", groupSku) && groupKey != GroupKey(groupAccount, "other"),
            "The group key distinguishes both account and SKU scope");
        assert(GroupKey(null, groupSku) != GroupKey("", groupSku) && GroupKey(groupAccount, null) != GroupKey(groupAccount, ""),
            "Null and empty account or SKU retain distinct group keys");
        assert(GroupKey("a\u001fb", "c") != GroupKey("a", "b\u001fc") && GroupKey("a:b", "c") != GroupKey("a", "b:c"),
            "Embedded delimiters do not conflate distinct account and SKU pairs");
        assert(GroupKey(groupAccount, "\u00e9") != GroupKey(groupAccount, "e\u0301"), "The group key preserves exact Unicode identity");
        var longKey = GroupKey(new string('仓', 300), groupSku + "\u001f" + new string('品', 300));
        assert(longKey.StartsWith("sku:", StringComparison.Ordinal) && longKey.Length == 68 &&
            longKey[4..].All(Uri.IsHexDigit) && !longKey.Any(char.IsControl) && !longKey.Contains("://", StringComparison.Ordinal),
            "The group key stays below the catalog length limit and carries no controls or URL markers");

        var fields = Field<(string Key, string Column)[]>("SkuQuantityFields");
        var group = new Dictionary<string, object?>
        {
            ["warehouse_count"] = 2, ["unit_variants"] = 1, ["group_unit"] = "pcs",
            ["source_account"] = groupAccount, ["sku"] = groupSku
        };
        foreach (var (_, column) in fields)
        {
            group[column + "_sum"] = null;
            group[column + "_reported"] = 0;
        }
        group["po_quantity_sum"] = 200m;
        group["po_quantity_reported"] = 1;
        group["purchase_quantity_sum"] = 200m;
        group["purchase_quantity_reported"] = 2;
        group["pl_quantity_sum"] = 75m;
        group["pl_quantity_reported"] = 1;
        var mappedGroup = Json(Call("MapSkuGroup", group, new List<object>()));
        assert(mappedGroup.GetProperty("groupKey").GetString() == groupKey &&
            mappedGroup.GetProperty("sourceAccount").GetString() == groupAccount &&
            mappedGroup.GetProperty("sku").GetString() == groupSku,
            "SKU group projection emits the production key and preserves the exact account and SKU");
        var totals = mappedGroup.GetProperty("totals");
        assert(totals.GetProperty("poQuantity").GetProperty("sum").GetString() == "200", "SKU PO sum remains independent");
        assert(totals.GetProperty("poQuantity").GetProperty("missing").GetInt32() == 1, "SKU PO missing count is retained");
        assert(totals.GetProperty("purchaseQuantity").GetProperty("sum").GetString() == "200" && totals.GetProperty("purchaseQuantity").GetProperty("missing").GetInt32() == 0, "SKU purchase sum and completeness remain independent");
        assert(totals.GetProperty("plQuantity").GetProperty("sum").GetString() == "75", "SKU plan sum remains independent");
        assert(totals.GetProperty("plQuantity").GetProperty("reported").GetInt32() == 1 && totals.GetProperty("plQuantity").GetProperty("missing").GetInt32() == 1, "SKU plan reported and missing counts are retained");
        assert(totals.GetProperty("availableQuantity").GetProperty("sum").ValueKind == JsonValueKind.Null, "All-missing group stock remains null");
        var sql = (string)Call("SkuGroupSelect");
        assert(sql.Contains("sum(m.po_quantity) AS po_quantity_sum, count(m.po_quantity) AS po_quantity_reported"), "PO SQL aggregates only its source column");
        assert(sql.Contains("sum(m.purchase_quantity) AS purchase_quantity_sum, count(m.purchase_quantity) AS purchase_quantity_reported"), "Purchase SQL aggregates only its source column");
        assert(sql.Contains("sum(m.pl_quantity) AS pl_quantity_sum, count(m.pl_quantity) AS pl_quantity_reported"), "Plan SQL aggregates only its source column");

        assert(sql.Contains("nullif(btrim(m.unit), '') COLLATE \"C\"") &&
            sql.Contains("count(DISTINCT nullif(btrim(m.unit), '') COLLATE \"C\") AS unit_variants") &&
            sql.Contains("count(nullif(btrim(m.unit), '') COLLATE \"C\") = count(*)"),
            "SKU group unit normalization matches reconciliation and stays case sensitive");

        var conflict = new Dictionary<string, object?> { ["warehouse_count"] = 2, ["unit_variants"] = 2 };
        foreach (var (_, column) in fields)
        {
            conflict[column + "_sum"] = 9m;
            conflict[column + "_reported"] = 2;
        }
        var conflictGroup = Json(Call("MapSkuGroup", conflict, new List<object>()));
        assert(conflictGroup.GetProperty("unitConflict").GetBoolean(), "Different trimmed units set unitConflict");
        assert(conflictGroup.GetProperty("unit").ValueKind == JsonValueKind.Null, "Conflicting units leave no group unit");
        assert(conflictGroup.GetProperty("totals").EnumerateObject().All(t => t.Value.GetProperty("sum").ValueKind == JsonValueKind.Null),
            "Conflicting units suppress every group sum");
        assert(conflictGroup.GetProperty("totals").GetProperty("availableQuantity").GetProperty("reported").GetInt32() == 2 &&
            conflictGroup.GetProperty("totals").GetProperty("availableQuantity").GetProperty("missing").GetInt32() == 0,
            "Conflicting units keep reported and missing counts");

        var blank = new Dictionary<string, object?> { ["warehouse_count"] = 2, ["unit_variants"] = 1, ["group_unit"] = "   " };
        foreach (var (_, column) in fields)
        {
            blank[column + "_sum"] = 0m;
            blank[column + "_reported"] = 2;
        }
        var blankGroup = Json(Call("MapSkuGroup", blank, new List<object>()));
        assert(!blankGroup.GetProperty("unitConflict").GetBoolean(), "A blank unit is missing, not a conflict");
        assert(blankGroup.GetProperty("unit").ValueKind == JsonValueKind.Null, "Whitespace unit is not reported as a unit");
        assert(blankGroup.GetProperty("totals").EnumerateObject().All(t => t.Value.GetProperty("sum").ValueKind == JsonValueKind.Null),
            "Whitespace unit suppresses every group sum including zero sums");

        var partial = new Dictionary<string, object?> { ["warehouse_count"] = 2, ["unit_variants"] = 1, ["group_unit"] = " pcs " };
        foreach (var (_, column) in fields)
        {
            partial[column + "_sum"] = 0m;
            partial[column + "_reported"] = 2;
        }
        partial["po_quantity_sum"] = 200m;
        partial["po_quantity_reported"] = 1;
        var partialGroup = Json(Call("MapSkuGroup", partial, new List<object>()));
        assert(partialGroup.GetProperty("unit").GetString() == "pcs", "Comparable group trims its unit");
        assert(partialGroup.GetProperty("totals").GetProperty("poQuantity").GetProperty("sum").GetString() == "200" &&
            partialGroup.GetProperty("totals").GetProperty("poQuantity").GetProperty("missing").GetInt32() == 1,
            "Partial balance observations keep the reported sum and missing count");
        assert(partialGroup.GetProperty("totals").GetProperty("availableQuantity").GetProperty("sum").GetString() == "0",
            "Comparable group keeps a known zero sum");

        var missingUnit = new Dictionary<string, object?> { ["warehouse_count"] = 2, ["unit_variants"] = 0 };
        foreach (var (_, column) in fields)
        {
            missingUnit[column + "_sum"] = 5m;
            missingUnit[column + "_reported"] = 1;
        }
        var missingGroup = Json(Call("MapSkuGroup", missingUnit, new List<object>()));
        assert(!missingGroup.GetProperty("unitConflict").GetBoolean() &&
            missingGroup.GetProperty("unit").ValueKind == JsonValueKind.Null &&
            missingGroup.GetProperty("totals").GetProperty("availableQuantity").GetProperty("sum").ValueKind == JsonValueKind.Null &&
            missingGroup.GetProperty("totals").GetProperty("availableQuantity").GetProperty("missing").GetInt32() == 1,
            "Missing units suppress sums and keep partial missing counts");

        var evidence = typeof(InventoryEvidenceQueries);
        var problem = evidence.GetMethod("Problem", flags)!;
        bool Valid(string query, int page = 1, int pageSize = 50)
        {
            var request = new Microsoft.AspNetCore.Http.DefaultHttpContext().Request;
            request.QueryString = new Microsoft.AspNetCore.Http.QueryString("?" + query);
            object?[] args = [request.Query, null, null, null];
            if (problem.Invoke(null, args) is not null) return false;
            assert((string)args[3]! == (request.Query["groupBy"].FirstOrDefault() ?? "warehouse"),
                "Evidence keeps the requested grouping and defaults to warehouse");
            return (int)args[1]! == page && (int)args[2]! == pageSize;
        }

        const string identity = "sourceAccount=A&sku=S&warehouseId=12";
        const string plan = identity + "&kind=plan";
        const string skuScope = "sourceAccount=A&sku=S&groupBy=sku";
        foreach (var kind in new[] { "plan", "order", "delivery" })
        {
            assert(Valid(identity + "&kind=" + kind), "Domestic evidence accepts " + kind);
            assert(Valid(skuScope + "&kind=" + kind), "Account/SKU evidence spans warehouses for " + kind);
        }
        assert(Valid(plan + "&groupBy=warehouse") && !Valid("sourceAccount=A&sku=S&kind=order&groupBy=warehouse"),
            "Explicit warehouse scope still requires an exact warehouse");
        assert(!Valid(plan + "&groupBy=sku") && !Valid(skuScope + "&kind=order&warehouseId=") &&
            !Valid(skuScope + "&kind=shipment") && !Valid(skuScope + "&kind=shipment&warehouseId=21"),
            "SKU grouping rejects warehouse overrides and shipment evidence");
        assert(!Valid("sku=S&kind=order&groupBy=sku") && !Valid("sourceAccount=A&kind=plan&groupBy=sku") &&
            !Valid(skuScope + "&kind=order&sku=S") && !Valid(skuScope + "&kind=order&sourceAccount=B"),
            "SKU evidence requires one exact account and SKU");
        assert(!Valid(skuScope + "&kind=order&groupBy=sku") && !Valid(plan + "&groupBy=warehouse&groupBy=sku") &&
            !Valid(plan + "&groupBy=") && !Valid(plan + "&groupBy=all"), "Reject duplicate, empty and unknown groupings");
        foreach (var warehouse in new[] { "21", "22", "37", "38" })
            assert(Valid("kind=shipment&sku=S&sourceAccount=A&warehouseId=" + warehouse), "Shipment scope includes " + warehouse);
        assert(!Valid(identity + "&kind=shipment") && !Valid(identity + "&kind=other"), "Reject unauthorized warehouse or kind");
        assert(!Valid("sku=S&warehouseId=21&kind=shipment") && !Valid("sourceAccount=A&sku=S&kind=plan") &&
            !Valid("sourceAccount=A&warehouseId=12&kind=order"), "Every evidence identity field is required");
        assert(!Valid(plan + "&sourceAccount=B") && !Valid(plan + "&warehouseId=12") &&
            !Valid(plan.Replace("sku=S", "sku=%20")) && !Valid(plan.Replace("sku=S", "sku=" + new string('S', 201))),
            "Evidence refuses duplicate, blank and oversized identity fields");
        assert(Valid(plan + "&page=100000&pageSize=100", 100000, 100), "Bounded evidence page is accepted");
        foreach (var invalid in new[] { "page=0", "page=100001", "pageSize=0", "pageSize=101", "pageSize=x", "page=1&page=2" })
            assert(!Valid(plan + "&" + invalid), "Reject invalid evidence pagination " + invalid);

        var evidenceSql = evidence.GetMethod("EvidenceSql", flags)!;
        var purchase = (string)evidenceSql.Invoke(null, [false, false])!;
        var shipment = (string)evidenceSql.Invoke(null, [true, false])!;
        var skuEvidence = (string)evidenceSql.Invoke(null, [false, true])!;
        assert(purchase.Contains("FROM mart.inventory_purchase_lines") && !purchase.Contains("in_transit") &&
            shipment.Contains("FROM mart.inventory_shipment_lines"), "Evidence sources are isolated by kind");
        assert(skuEvidence.Contains("warehouse_id AS \"warehouseId\"") &&
            !purchase.Contains("AS \"warehouseId\"") && !shipment.Contains("AS \"warehouseId\"") &&
            purchase == (string)evidenceSql.Invoke(null, [false, false])!,
            "SKU evidence exposes original warehouse IDs and leaves warehouse projections unchanged");
        assert(skuEvidence.Split("FROM mart.inventory_purchase_lines").Length == 2 &&
            !skuEvidence.Contains("JOIN", StringComparison.OrdinalIgnoreCase) &&
            !skuEvidence.Contains("UNION", StringComparison.OrdinalIgnoreCase),
            "SKU drill reads published lines once without multiplying unmapped or mapped evidence");
        foreach (var statement in new[] { purchase, shipment, skuEvidence })
        {
            assert(statement.Contains("source_account = @account AND sku = @sku AND kind = @kind") &&
                statement.Contains("(@warehouse::text IS NULL OR warehouse_id = @warehouse OR warehouse_id IS NULL)") &&
                statement.Split('\n').Any(line => line.Trim() == "FROM scoped WHERE @warehouse::text IS NULL OR warehouse_id = @warehouse") &&
                statement.Contains("FROM scoped WHERE warehouse_id IS NULL) AS unmapped_rows"),
                "Only SKU mode includes unmapped lines in matched rows and both modes count them separately");
            assert(statement.Contains("document_code AS \"documentCode\", line_id AS \"lineId\", observed_at AS \"observedAt\", detail") &&
                statement.Contains("ORDER BY observed_at DESC NULLS LAST, document_code, line_id") &&
                statement.Contains("LIMIT @take OFFSET @skip") && statement.Contains("count(*) AS total"),
                "Evidence pages preserve line identity, stable order and the full count");
        }
        assert(shipment.Contains("sum(in_transit) FILTER (WHERE bucket = 'active')") &&
            shipment.Contains("sum(over_received) FILTER (WHERE bucket = 'active')") &&
            shipment.Contains("in_transit IS NULL OR over_received IS NULL") &&
            shipment.Contains("detail->>'inTransit'") && shipment.Contains("detail->>'overReceived'"),
            "Active shipment balances are independent with explicit missing quantities");

        var reconciliation = evidence.Assembly.GetType("Yfn.Workbench.Api.Modules.InventoryReconciliationQueries")!;
        var pageKeys = reconciliation.GetMethod("PageKeys", flags)!;
        var web = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        string? Batch(string kind, string groupBy, params object?[] keys)
        {
            var body = Json(new { kind, groupBy, keys }).Deserialize(pageKeys.GetParameters()[0].ParameterType, web);
            return (string?)pageKeys.Invoke(null, [body]);
        }
        object Key(string? warehouseId, string sourceAccount = "A", string sku = "S") =>
            new { sourceAccount, warehouseId, sku };
        var exactKey = Key("21");
        var deduplicated = Batch("domestic", "warehouse", exactKey, exactKey, Key("22"), Key("21", "B"), Key("21", sku: "s"));
        assert(JsonSerializer.Deserialize<JsonElement>(deduplicated!).GetArrayLength() == 4,
            "Page lookup deduplicates complete keys while retaining distinct accounts, warehouses and SKU case");
        assert(Batch("domestic", "warehouse") is null &&
            Batch("domestic", "warehouse", Enumerable.Repeat(exactKey, 100).ToArray()) is not null &&
            Batch("domestic", "warehouse", Enumerable.Repeat(exactKey, 101).ToArray()) is null,
            "Page size is bounded before deduplication");
        foreach (var invalid in new object?[] { null, Key(null), Key(" "), Key("21", ""), Key("21", " A"),
                     Key("21", sku: "S "), Key("21", sku: "S\nX"), Key("21", sku: new string('S', 201)) })
            assert(Batch("domestic", "warehouse", exactKey, invalid) is null,
                "A malformed key rejects the entire page");
        assert(Batch("domestic", "sku", Key(null)) is not null &&
            Batch("domestic", "sku", exactKey) is null && Batch("fba", "sku", Key(null)) is null &&
            Batch("other", "warehouse", exactKey) is null && Batch("domestic", "all", exactKey) is null &&
            Batch("fba", "warehouse", Key("12")) is null &&
            Batch("fba", "warehouse", exactKey, Key("22"), Key("37"), Key("38")) is not null,
            "Only domestic SKU pages omit warehouse identity and FBA requires allowed warehouses");

        var scopedSql = reconciliation.GetMethod("ScopedComparisonSql", flags)!;
        foreach (var (isFba, bySku) in new[] { (false, false), (false, true), (true, false) })
        {
            var statement = (string)scopedSql.Invoke(null, [isFba, bySku, true])!;
            var keys = bySku ? "source_account, sku" : "source_account, warehouse_id, sku";
            var filter = $"({keys}) IN (SELECT {keys} FROM requested)";
            var lineKind = isFba ? "shipment" : "order";
            assert(statement.Split("jsonb_to_recordset(@keys::jsonb)").Length == 2 &&
                statement.Contains("WHERE " + filter) && statement.Contains($"WHERE kind = '{lineKind}' AND {filter}") &&
                statement.IndexOf(filter, StringComparison.Ordinal) < statement.IndexOf("GROUP BY " + keys, StringComparison.Ordinal) &&
                statement.LastIndexOf(filter, StringComparison.Ordinal) < statement.IndexOf("), lines AS (", StringComparison.Ordinal),
                "Both stock and evidence are scoped to parameterized tuples before aggregation");
            assert(statement.Split("GROUP BY " + keys).Length == 3 && statement.Contains($"e USING ({keys})") &&
                (bySku ? statement.Contains("FULL JOIN evidence e") && statement.Contains("NULL::text AS warehouse_id")
                       : statement.Contains("FULL JOIN (SELECT * FROM evidence WHERE warehouse_id IS NOT NULL) e")),
                "Batch grouping matches the requested identity and unmapped lines never join warehouse rows");
        }

        var comparisonSql = reconciliation.GetMethod("ComparisonSql", flags)!;
        var domestic = (string)comparisonSql.Invoke(null, [false, false])!;
        var skuComparison = (string)comparisonSql.Invoke(null, [false, true])!;
        var fba = (string)comparisonSql.Invoke(null, [true, false])!;
        assert(skuComparison.Split("GROUP BY source_account, sku").Length == 3 &&
            skuComparison.Contains("FULL JOIN evidence e USING (source_account, sku)") &&
            skuComparison.Contains("NULL::text AS warehouse_id") &&
            skuComparison.Contains("count(*) FILTER (WHERE warehouse_id IS NULL) AS unmapped_rows"),
            "SKU reconciliation groups stock and all evidence once per account/SKU without assigning a warehouse");
        foreach (var statement in new[] { domestic, fba })
            assert(statement.Split("GROUP BY source_account, warehouse_id, sku").Length == 3 &&
                statement.Contains("FULL JOIN (SELECT * FROM evidence WHERE warehouse_id IS NOT NULL) e USING (source_account, warehouse_id, sku)") &&
                !statement.Contains("NULL::text AS warehouse_id"),
                "Warehouse reconciliation keeps exact keys and excludes unmapped documents from the join");
        foreach (var statement in new[] { domestic, skuComparison, fba })
        {
            assert(statement.Contains("greatest(erp - observed, 0)") && statement.Contains("greatest(observed - erp, 0)") &&
                statement.Contains("sum(positive_gap)::text END AS \"positiveGap\"") &&
                statement.Contains("sum(excess)::text END AS excess"),
                "Positive gaps and excess are calculated per key and summed separately");
            assert(statement.Contains("WHEN observed IS NULL THEN greatest(erp, 0)") &&
                statement.Contains("WHEN NOT partial_observation THEN erp - observed END AS difference") &&
                statement.Contains("WHEN erp IS NOT NULL AND observed IS NOT NULL") &&
                !statement.Contains("coalesce(observed, 0)", StringComparison.OrdinalIgnoreCase),
                "Missing observations retain pending ERP and partial evidence cannot produce a difference");
            assert(statement.Contains("nullif(btrim(unit), '') COLLATE \"C\"") &&
                statement.Contains("count(u) = count(*) AND min(u) = max(u) THEN min(u)") &&
                statement.Contains("count(unit) = count(*) AND min(unit) = max(unit) THEN sum(observed)") &&
                statement.Contains("GROUP BY unit, unit_state") && statement.Contains("FROM by_unit b) AS \"byUnit\""),
                "Only a single complete unit permits totals and unit buckets remain case sensitive");
            assert(statement.Contains("s.stock_present IS NULL AS stock_missing") &&
                statement.Split("FROM compared WHERE NOT stock_missing").Length == 3 &&
                statement.Contains("count(*) FROM compared WHERE stock_missing) AS \"documentOnlyKeys\"") &&
                statement.Contains("sum(evidence_rows), 0) FROM compared WHERE stock_missing) AS \"documentOnlyRows\"") &&
                statement.Contains("WHERE NOT @gapsOnly OR stock_missing") &&
                statement.Contains("(SELECT count(*) FROM candidates) AS total"),
                "Document-only keys remain pageable and outside both stock summaries");
        }
    }
}
