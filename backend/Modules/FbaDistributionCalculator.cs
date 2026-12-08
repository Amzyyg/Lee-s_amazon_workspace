using System.Globalization;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class FbaDistributionCalculator
{
    public const int ReadLimit = 20000;
    public const int DisplayMovementLimit = 200;
    public static string TodayStamp() => DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture);
    public static string Day(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    public static string? RowDay(Dictionary<string, object?> row, string field = "report_date") =>
        row.TryGetValue(field, out var value) && value is DateOnly day ? Day(day) : row.S(field);
    public static FbdIdentity Identity(Dictionary<string, object?> r) => new(r.S("source_account")!,
        r.S("warehouse_id")!, r.S("sku"), r.S("msku"), r.S("asin"), r.S("fnsku"), r.S("source_msku"));
    public static string Key(FbdIdentity i) => JsonSerializer.Serialize(new[]
        { i.SourceAccount, i.WarehouseId, i.Sku, i.Msku, i.Asin, i.Fnsku, i.SourceMsku });
    public static FbdIdentity? ParseKey(string? key, string account, string warehouse)
    {
        try
        {
            var parts = JsonSerializer.Deserialize<string?[]>(key ?? "");
            return parts is { Length: 7 } && parts[0] == account && parts[1] == warehouse
                ? new(account, warehouse, parts[2], parts[3], parts[4], parts[5], parts[6]) : null;
        }
        catch (JsonException) { return null; }
    }
    public static string RowKey(Dictionary<string, object?> r) =>
        JsonSerializer.Serialize(new[] { r.S("batch_id"), r.S("page_no"), r.S("ordinal") });
    public static Dictionary<string, object?>[] DistinctRows(IEnumerable<Dictionary<string, object?>> rows) =>
        rows.DistinctBy(r => (r.S("source_account"), r.S("warehouse_id"), RowKey(r))).ToArray();
    public static Dictionary<string, object?>[] SnapshotRows(IEnumerable<Dictionary<string, object?>> rows, FbdScope scope) =>
        DistinctRows(rows.Where(r => r.S("source_account") == scope.SourceAccount &&
            r.S("warehouse_id") == scope.WarehouseId && RowDay(r) == scope.ReportDate));
    public static decimal? Sum(IEnumerable<decimal?> values)
    {
        var items = values.ToArray();
        return items.Length == 0 || items.Any(n => n is null) ? null : items.Sum(n => n!.Value);
    }
    private static decimal? End(IEnumerable<Dictionary<string, object?>> rows) => Sum(rows.Select(r => r.N("ending_balance")));
    private static bool Sellable(Dictionary<string, object?> row) => row.S("disposition") == "SELLABLE";

    public static FbdList List(FbdScope scope, FbdQueryEcho query, IEnumerable<Dictionary<string, object?>> source,
        bool ledgerCovered)
    {
        var rows = SnapshotRows(source, scope);
        var products = rows.GroupBy(Identity).Where(g => query.Text.Length == 0 || g.Any(r =>
            new[] { "sku", "msku", "asin", "fnsku", "product_name", "source_msku" }
                .Any(f => r.S(f)?.Contains(query.Text, StringComparison.OrdinalIgnoreCase) == true))).ToArray();
        var matchedRows = products.SelectMany(g => g).ToArray();
        var result = products.Select(g =>
        {
            var sellable = End(g.Where(Sellable));
            var validShare = sellable > 0 && g.Where(Sellable).All(r => r.N("ending_balance") >= 0);
            var countries = g.GroupBy(r => r.S("country")).Select(c =>
            {
                var amount = End(c.Where(Sellable));
                return new FbdCountry(c.Key, Decimal(amount), Decimal(End(c.Where(r => !Sellable(r)))), Decimal(End(c)),
                    validShare && amount >= 0 ? amount / sellable : null, c.Count(), c.Any(r => r.N("ending_balance") is null));
            }).OrderByDescending(c => Number(c.Sellable)).ThenBy(c => c.Country, StringComparer.Ordinal).ToArray();
            return new FbdProduct(Key(g.Key), g.Key, g.Select(r => r.S("product_name")).FirstOrDefault(n => n is not null),
                Decimal(sellable), Decimal(End(g.Where(r => !Sellable(r)))), Decimal(End(g)), countries,
                g.Any(r => r.N("ending_balance") is null));
        }).OrderByDescending(p => Number(p.Sellable)).ThenBy(p => p.Key, StringComparer.Ordinal).ToArray();
        var warnings = ScopeWarnings(scope).ToList();
        if (!ledgerCovered && scope.ReportDate is not null) warnings.Add("确认日缺少该账户、该仓库的完整发布范围证明；展示已报告余额，不宣称完整覆盖。");
        if (matchedRows.Any(r => r.N("ending_balance") is null)) warnings.Add("部分期末数量缺失；相关合计及占比保持未知，未用已知部分补全。");
        if (matchedRows.Any(r => r.S("disposition") is null)) warnings.Add("存在未标库存状态，已归入其他／未分类，不等同于明确不可售。");
        if (matchedRows.Any(r => r.S("country") is null)) warnings.Add("存在未标库存所在国家的余额，保留为未知国家。");
        var state = scope.ReportDate is null ? "unavailable" : !ledgerCovered || result.Any(p => p.HasMissingQuantities)
            ? "partial" : result.Length == 0 ? "empty" : "complete";
        return new(scope, query, result.Skip((query.Page - 1) * query.PageSize).Take(query.PageSize).ToArray(), result.Length,
            new(Decimal(End(matchedRows.Where(Sellable))), Decimal(End(matchedRows.Where(r => !Sellable(r)))),
                Decimal(End(matchedRows)), result.Length, matchedRows.Select(r => r.S("country")).Distinct().Count()),
            state, warnings.ToArray(), TodayStamp());
    }
    public static decimal? Number(string? value) => value is null ? null : decimal.Parse(value, CultureInfo.InvariantCulture);
    public static string[] ScopeWarnings(FbdScope scope)
    {
        var notes = new List<string>
        {
            "库存所在国家不是销售站点专属库存；欧洲共享仓未按站点重复分配。",
            "可售状态余额来自亚马逊日账SELLABLE，不保证等于扣除预留后的实时可立即销售数；仓间在途未另加至期末余额。"
        };
        if (scope.ReportDate is null) notes.Add("该账户／仓库没有已发布的有效日账余额；不将空报表或流水推算为零库存。");
        else if (string.CompareOrdinal(scope.LatestLedgerPublicationDate, scope.ReportDate) > 0)
            notes.Add("最新发布业务日晚于最新有余额日；主库存仍采用有记录的日账确认日，不将较新空切片视为零。");
        if (string.CompareOrdinal(scope.LatestMovementDate, scope.ReportDate) > 0)
            notes.Add("存在确认日之后的库存变动，单列为证据，未计入确认库存。");
        return notes.ToArray();
    }
    public static FbdCoverage Coverage(string account, string warehouse, DateOnly start, DateOnly end,
        IEnumerable<Dictionary<string, object?>> publications)
    {
        var days = publications.Where(r => r.S("dataset") == "api_180" && r.S("source_account") == account &&
            r.TryGetValue("warehouse_ids", out var ids) && ids is string[] warehouses && warehouses.Contains(warehouse, StringComparer.Ordinal))
            .Select(r => RowDay(r, "business_date")).ToHashSet(StringComparer.Ordinal);
        var missing = Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(i => Day(start.AddDays(i)))
            .Where(day => !days.Contains(day)).ToArray();
        var expected = end.DayNumber - start.DayNumber + 1;
        return new(Day(start), Day(end), expected, expected - missing.Length, missing);
    }
    public static FbdReconciliation[] Reconcile(IEnumerable<Dictionary<string, object?>> ledger,
        IEnumerable<Dictionary<string, object?>> movements, string date, bool dayCovered)
    {
        var balances = DistinctRows(ledger.Where(r => RowDay(r) == date));
        var events = DistinctRows(movements.Where(r => RowDay(r) == date));
        var l = balances.ToLookup(r => (r.S("country"), r.S("disposition")));
        var m = events.ToLookup(r => (r.S("country"), r.S("disposition")));
        return l.Select(g => g.Key).Union(m.Select(g => g.Key)).OrderBy(k => k.Item1, StringComparer.Ordinal)
            .ThenBy(k => k.Item2, StringComparer.Ordinal).Select(k =>
            {
                var start = Sum(l[k].Select(r => r.N("starting_balance")));
                var end = End(l[k]);
                var net = end - start;
                var movement = !dayCovered ? null : !m[k].Any() ? (decimal?)0 : Sum(m[k].Select(r => r.N("quantity")));
                var diff = net - movement;
                return new FbdReconciliation(k.Item1, k.Item2, Decimal(start), Decimal(end), Decimal(net), Decimal(movement),
                    Decimal(diff), diff is null ? "insufficient" : diff == 0 ? "matched" : "difference");
            }).ToArray();
    }
    private static readonly (string Wire, string Column)[] FlowFields =
    [
        ("receipts", "receipts"), ("customerShipments", "customer_shipments"), ("customerReturns", "customer_returns"),
        ("vendorReturns", "vendor_returns"), ("warehouseTransfers", "warehouse_transfers"), ("found", "found"),
        ("lost", "lost"), ("damaged", "damaged"), ("disposed", "disposed"), ("otherEvents", "other_events"), ("unknownEvents", "unknown_events")
    ];
    public static FbdDetail Detail(FbdScope scope, FbdIdentity identity, string key,
        IEnumerable<Dictionary<string, object?>> ledger, IEnumerable<Dictionary<string, object?>> movements, FbdCoverage coverage)
    {
        var balances = SnapshotRows(ledger, scope).Where(r => Identity(r) == identity).ToArray();
        var events = DistinctRows(movements.Where(r => Identity(r) == identity &&
            string.CompareOrdinal(RowDay(r), scope.ReportDate) >= 0 && string.CompareOrdinal(RowDay(r), coverage.EndDate) <= 0))
            .OrderByDescending(r => RowDay(r), StringComparer.Ordinal).ThenBy(RowKey, StringComparer.Ordinal).ToArray();
        var warnings = ScopeWarnings(scope).ToList();
        if (coverage.MissingDates.Length > 0) warnings.Add("部分日期没有该账户／仓库的事件发布覆盖，不能把缺失流水按零处理。");
        if (events.Length > DisplayMovementLimit) warnings.Add("流水只展示前200行；同日算术核对使用全部必要事件，并非展示页小计。");
        warnings.Add("同日差额仅用于日账与流水的算术核对，不替代亚马逊确认，也不据此改写库存。");
        return new(scope, new(scope.SourceAccount, scope.WarehouseId, key, scope.SnapshotVersion), identity,
            balances.Select(r => new FbdLedgerEvidence(RowKey(r), r.S("country"), r.S("disposition"),
                Decimal(r.N("starting_balance")), Decimal(r.N("ending_balance")), Decimal(r.N("ending_balance") - r.N("starting_balance")),
                FlowFields.ToDictionary(f => f.Wire, f => Decimal(r.N(f.Column))), Decimal(r.N("in_transit_between_warehouses")))).ToArray(),
            events.Take(DisplayMovementLimit).Select(r => new FbdMovementEvidence(RowKey(r), RowDay(r)!,
                RowDay(r) == scope.ReportDate ? "snapshotDay" : "afterSnapshot", r.S("country"), r.S("disposition"), r.S("event_type"),
                Decimal(r.N("quantity")), r.S("fulfillment_center"), r.S("reference_id"), r.S("reason"),
                Decimal(r.N("reconciled_quantity")), Decimal(r.N("unreconciled_quantity")))).ToArray(),
            Reconcile(balances, events, scope.ReportDate!, !coverage.MissingDates.Contains(scope.ReportDate, StringComparer.Ordinal)),
            coverage, events.Length, events.Length > DisplayMovementLimit, warnings.ToArray(), TodayStamp());
    }
}
