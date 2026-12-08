using System.Reflection;
using System.Text.Json;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

public static class AdvertisingCumulativeChecks
{
    private const BindingFlags Flags = BindingFlags.Static | BindingFlags.NonPublic;
    private static readonly Type Workflow = typeof(AdvertisingWorkflowQueries);
    private static object Invoke(string name, params object?[] args) => Workflow.GetMethod(name, Flags)!.Invoke(null, args)!;

    public static void Run(Action<bool, string> assert)
    {
        var start = new DateOnly(2026, 11, 1);
        var end = new DateOnly(2026, 11, 7);
        foreach (var offset in new[] { 7, 14, 21 })
        {
            var window = ((DateOnly Start, DateOnly End))Invoke("CumulativeWindow", start, end, offset);
            assert(window.Start == start.AddDays(-offset) && window.End == end && window.End.DayNumber - window.Start.DayNumber + 1 == 7 + offset,
                $"cumulative {offset}: preserve end and extend the selected seven-day range");
        }

        Dictionary<string, object?> Row(string account, string group, string kind, string target, string currency, decimal? clicks, decimal? cost, decimal? orders) => new()
        {
            ["source_account"] = account, ["market_id"] = "DE", ["campaign_id"] = "C1", ["group_id"] = group,
            ["report_kind"] = kind, ["keyword_id"] = kind == "keyword" ? target : null,
            ["target_id"] = kind == "target" ? target : null, ["match_type"] = "exact", ["currency"] = currency,
            ["asin"] = "B000", ["clicks"] = clicks, ["cost"] = cost, ["ad_orders"] = orders
        };
        var first = Row("a", "g", "keyword", "id1", "EUR", 4, 3, 1);
        var second = Row("a", "g", "keyword", "id1", "EUR", 6, 7, 1);
        var otherAccount = Row("b", "g", "keyword", "id1", "EUR", 6, 7, 1);
        var otherFamily = Row("a", "g", "target", "id1", "EUR", 6, 7, 1);
        var key = (string)Invoke("CumulativeRowKey", "targets", first);
        assert(key == (string)Invoke("CumulativeRowKey", "targets", second), "identical target identity matches across periods");
        assert(key != (string)Invoke("CumulativeRowKey", "targets", otherAccount), "account identity never crosses");
        assert(key != (string)Invoke("CumulativeRowKey", "targets", otherFamily), "keyword and product-target namespaces never cross");
        var numbers = (Dictionary<string, decimal?>)Invoke("CumulativeNumbers", new List<Dictionary<string, object?>> { first, second });
        assert(numbers["clicks"] == 10m && numbers["cost"] == 10m && numbers["cpc"] == 1m && numbers["adOrders"] == 2m && numbers["cvr"] == 0.2m && numbers["cpa"] == 5m,
            "ratios use totals of the same identity and period");
        var missing = Row("a", "g", "keyword", "id1", "EUR", 6, null, 1);
        numbers = (Dictionary<string, decimal?>)Invoke("CumulativeNumbers", new List<Dictionary<string, object?>> { first, missing });
        assert(numbers["clicks"] == 10m && numbers["cost"] is null && numbers["cpc"] is null && numbers["cpa"] is null, "unknown money is not silently added as zero");
        var mixed = Row("a", "g", "keyword", "id1", "GBP", 6, 7, 1);
        numbers = (Dictionary<string, decimal?>)Invoke("CumulativeNumbers", new List<Dictionary<string, object?>> { first, mixed });
        assert(numbers["clicks"] == 10m && numbers["cost"] is null && numbers["cpc"] is null && numbers["cpa"] is null, "different original currencies never mix in money ratios");
        var empty = new List<Dictionary<string, object?>>();
        var noRecord = JsonSerializer.SerializeToElement(Invoke("CumulativeCell", empty, "complete"));
        var uncovered = JsonSerializer.SerializeToElement(Invoke("CumulativeCell", new List<Dictionary<string, object?>> { first }, "partial"));
        assert(noRecord.GetProperty("state").GetString() == "noRecord" && noRecord.GetProperty("metrics").ValueKind == JsonValueKind.Null,
            "covered period with no rows is noRecord, not zero");
        assert(uncovered.GetProperty("state").GetString() == "uncovered" && uncovered.GetProperty("metrics").ValueKind == JsonValueKind.Null,
            "incomplete period remains uncovered, even with some rows");
    }
}
