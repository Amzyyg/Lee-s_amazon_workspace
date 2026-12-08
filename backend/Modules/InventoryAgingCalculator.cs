using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

public sealed record InventoryAgingRow(
    string SourceAccount, string? Sku, string? CategoryCode, string? CategoryName,
    decimal? Available, decimal? Reserved, decimal? Inbound, decimal? AwaitingOut,
    decimal? AwaitingShipment, decimal? Unsellable, decimal? PurchaseCost, decimal? FirstLegCost,
    decimal? Age0To30, decimal? Age31To60, decimal? Age61To90, decimal? Age91To180, decimal? AgeOver180)
{
    public decimal? Selling => Available + Reserved;
    public decimal? Transit => Inbound + AwaitingOut + AwaitingShipment;
    public decimal? Total => Selling + Transit + Unsellable;
    public decimal? UnitValue => PurchaseCost + FirstLegCost;
    public decimal? Over90 => Age91To180 + AgeOver180;
    public decimal? AgeTotal => Age0To30 + Age31To60 + Age61To90 + Age91To180 + AgeOver180;
}

public sealed record InventoryAgingMetric(string? Value, string KnownValue, int MissingRows);
public sealed record InventoryAgingScope(string Shop, string Region);
public sealed record InventoryAgingQuality(int AgeBalanceMismatchRows, int MissingSkuRows);
public sealed record InventoryAgingSummary(
    InventoryAgingMetric InventoryValue, InventoryAgingMetric SellingValue, InventoryAgingMetric TransitValue,
    InventoryAgingMetric SellingQuantity, InventoryAgingMetric Over90Quantity, InventoryAgingMetric Over180Quantity,
    string? Over90Ratio, string? Over180Ratio, int? Over90SkuCount, int? Over180SkuCount);
public sealed record InventoryAgingBucket(string Key, int MinDays, int? MaxDays,
    InventoryAgingMetric Quantity, InventoryAgingMetric Value);
public sealed record InventoryAgingCategory(string? CategoryCode, string? CategoryName,
    InventoryAgingMetric Quantity, int? SkuCount);
public sealed record InventoryAgingResponse(
    InventoryAgingScope QueryEcho, string Currency, string Unit, string? AsOf, string Completeness,
    int RowCount, string[] Warnings, InventoryAgingQuality Quality, InventoryAgingSummary Summary,
    InventoryAgingBucket[] Buckets, InventoryAgingCategory[] Categories);

public static class InventoryAgingCalculator
{
    private static string Text(decimal value) => value.ToString(CultureInfo.InvariantCulture);

    // A known zero quantity has zero value even when this SKU has no cost yet.
    private static decimal? Value(decimal? quantity, decimal? unitValue) =>
        quantity == 0 ? 0 : quantity * unitValue;

    private static InventoryAgingMetric Sum(IEnumerable<InventoryAgingRow> rows,
        Func<InventoryAgingRow, decimal?> select, bool published)
    {
        decimal known = 0;
        var missing = 0;
        foreach (var row in rows)
        {
            if (select(row) is { } value) known += value;
            else missing++;
        }
        return new(published && missing == 0 ? Text(known) : null, Text(known), missing);
    }

    private static string? Ratio(InventoryAgingMetric numerator, InventoryAgingMetric denominator)
    {
        if (numerator.Value is null || denominator.Value is null) return null;
        var d = decimal.Parse(denominator.Value, CultureInfo.InvariantCulture);
        return d <= 0 ? null : Text(decimal.Parse(numerator.Value, CultureInfo.InvariantCulture) / d);
    }

    private static int? SkuCount(IEnumerable<InventoryAgingRow> rows,
        Func<InventoryAgingRow, decimal?> select, bool published)
    {
        if (!published) return null;
        var keys = new HashSet<(string Account, string Sku)>();
        foreach (var row in rows)
        {
            var quantity = select(row);
            if (quantity is null) return null;
            if (quantity <= 0) continue;
            if (string.IsNullOrEmpty(row.Sku)) return null;
            keys.Add((row.SourceAccount, row.Sku));
        }
        return keys.Count;
    }

    public static InventoryAgingResponse Calculate(IReadOnlyList<InventoryAgingRow> rows,
        bool published, string? asOf, string shop, string region)
    {
        var sellingQuantity = Sum(rows, r => r.Selling, published);
        var over90 = Sum(rows, r => r.Over90, published);
        var over180 = Sum(rows, r => r.AgeOver180, published);
        var summary = new InventoryAgingSummary(
            Sum(rows, r => Value(r.Total, r.UnitValue), published),
            Sum(rows, r => Value(r.Selling, r.UnitValue), published),
            Sum(rows, r => Value(r.Transit, r.UnitValue), published),
            sellingQuantity, over90, over180, Ratio(over90, sellingQuantity), Ratio(over180, sellingQuantity),
            SkuCount(rows, r => r.Over90, published), SkuCount(rows, r => r.AgeOver180, published));
        (string Key, int Min, int? Max, Func<InventoryAgingRow, decimal?> Quantity)[] definitions =
        [
            ("age0To30", 0, 30, r => r.Age0To30),
            ("age31To60", 31, 60, r => r.Age31To60),
            ("age61To90", 61, 90, r => r.Age61To90),
            ("age91To180", 91, 180, r => r.Age91To180),
            ("ageOver180", 181, null, r => r.AgeOver180)
        ];
        var buckets = definitions.Select(d => new InventoryAgingBucket(d.Key, d.Min, d.Max,
            Sum(rows, d.Quantity, published), Sum(rows, r => Value(d.Quantity(r), r.UnitValue), published))).ToArray();
        var categories = rows.GroupBy(r => r.CategoryCode, StringComparer.Ordinal)
            .Select(g => new InventoryAgingCategory(g.Key, g.First().CategoryName,
                Sum(g, r => r.Over90, published), SkuCount(g, r => r.Over90, published)))
            .Where(c => c.Quantity.Value != "0")
            .OrderByDescending(c => decimal.Parse(c.Quantity.KnownValue, CultureInfo.InvariantCulture))
            .ThenBy(c => c.CategoryCode, StringComparer.Ordinal).ToArray();
        var mismatch = rows.Count(r => r.AgeTotal is { } age && r.Selling is { } selling && age != selling);
        var missingSku = rows.Count(r => string.IsNullOrEmpty(r.Sku) && (r.Over90 is null or > 0));
        var metrics = new[] { summary.InventoryValue, summary.SellingValue, summary.TransitValue,
            sellingQuantity, over90, over180 }.Concat(buckets.SelectMany(b => new[] { b.Quantity, b.Value }));
        var warnings = new List<string>();
        if (!published) warnings.Add("noPublishedSnapshot");
        if (metrics.Any(m => m.MissingRows > 0)) warnings.Add("missingValues");
        if (mismatch > 0) warnings.Add("ageBalanceMismatch");
        if (missingSku > 0) warnings.Add("missingSku");
        var completeness = !published ? "unavailable" : rows.Count == 0 ? "empty"
            : warnings.Count > 0 ? "partial" : "complete";
        return new(new(shop, region), "CNY", "yuan", asOf, completeness, rows.Count,
            warnings.ToArray(), new(mismatch, missingSku), summary, buckets, categories);
    }
}
