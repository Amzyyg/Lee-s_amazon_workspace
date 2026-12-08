using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Focused offline checks for the Overview sales read path after it was reduced to ONE scoped fact scan. No network and no
// database: the SQL that will run is checked for the exact scoping, grouping and per-field unknown rules it must keep,
// and the production mapping helpers (part split, metric mapping, per-month conversion) are driven with synthetic rows.
// This proves the code that builds the response, not the execution of the SQL against a database.
public static class OverviewChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var sql = OverviewQueries.FactsAggregateSql();
        bool Has(string text) => sql.Contains(text, StringComparison.Ordinal);
        int Count(string text)
        {
            var seen = 0;
            for (var index = 0; (index = sql.IndexOf(text, index, StringComparison.Ordinal)) >= 0; index += text.Length)
                seen++;
            return seen;
        }

        // ---- one statement, one scan of the scoped facts ----
        assert(Count("FROM mart.reporting_sales_daily") == 1,
            "The four sales parts share one scoped read of mart.reporting_sales_daily");
        assert(Has("WITH facts AS MATERIALIZED ("),
            "The scoped facts are materialized so every part sees the same rows and the table is scanned once");
        assert(Count("FROM facts") == 4 && Count("FROM categorized") == 1,
            "Every part reads the shared facts CTE instead of the base table");
        assert(Count("UNION ALL") == 3 && Count("regexp_split_to_table") == 1,
            "One result set carries the four parts and one category split; no part repeats the split");
        assert(!Has("JOIN mart.reporting_sales_daily"), "No part joins the fact view again");

        // ---- the scope and its parameters are unchanged ----
        assert(Has("f.source_key=@source") && Has("f.dimension=@dimension"),
            "The published 072 source and ASIN dimension still pin every fact row");
        assert(Has("f.business_date BETWEEN @start AND @end"), "The requested period still scopes every part");
        assert(Has("cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites)"),
            "The requested marketplaces still scope every part, and an empty list keeps every market");

        // ---- the four groupings and the per-month rate key are unchanged ----
        assert(Count("(date_trunc('month', business_date))::date AS rate_month") == 4,
            "Every part still carries the business month as its rate month");
        assert(Has("GROUP BY source_account, currency, (date_trunc('month', business_date))::date"),
            "Totals still group by source account, currency and business month");
        assert(Has("GROUP BY business_date, (date_trunc('month', business_date))::date, source_account, currency"),
            "The trend still groups by business date, month, source account and currency");
        assert(Has("GROUP BY bucket_kind, bucket_key, source_account, currency, (date_trunc('month', business_date))::date"),
            "Categories still group by bucket identity, source account, currency and business month");
        assert(Has("GROUP BY market_id, source_account, currency, (date_trunc('month', business_date))::date"),
            "Marketplaces still group by market id, source account, currency and business month");
        assert(Count("count(*) AS fact_rows") == 4, "Every part still reports exactly one fact-row count per group");

        // ---- a missing value keeps ONLY its own sum unknown, in every part ----
        foreach (var field in new[] { "units", "orders", "sales", "actual_sales", "net_profit" })
        {
            assert(Count($"CASE WHEN count({field})=count(*) THEN sum({field}) END AS {field}") == 4,
                $"Every part gates {field} by its own known count: one missing value makes only {field} unknown");
        }

        // ---- category membership is decided per fact row, without multiplying facts ----
        assert(Has("CROSS JOIN LATERAL (") && Has("count(DISTINCT btrim(m)) AS members"),
            "Repeated identical category members still collapse to one member per fact row");
        assert(Has("WHEN c.members = 0 THEN 'unclassified'") && Has("WHEN c.members = 1 THEN 'category'")
            && Has("ELSE 'ambiguous' END AS bucket_kind") && Has("WHEN c.members = 1 THEN c.member")
            && Has("WHEN c.members = 0 THEN 'unclassified'") && Has("ELSE 'ambiguous' END AS bucket_key"),
            "Zero, one and several members stay unclassified, category and ambiguous");
        assert(!Has("JOIN regexp_split_to_table"),
            "The split members are aggregated in one lateral row, so a category list never multiplies the facts");

        // ---- the parts are returned under their own tags ----
        assert(Has("'totals' AS part") && Has("SELECT 'trend',") && Has("SELECT 'categories',")
            && Has("SELECT 'marketplaces',"),
            "The single result set names each part, so splitting cannot mix two parts");

        // ---- splitting the result set keeps every row and refuses an unknown tag ----
        Dictionary<string, object?> ResultRow(string part, decimal? units) => new(StringComparer.Ordinal)
        {
            ["part"] = part, ["source_account"] = "A", ["currency"] = "EUR",
            ["rate_month"] = new DateOnly(2026, 11, 1), ["business_date"] = new DateOnly(2026, 11, 4),
            ["market_id"] = "DE", ["bucket_kind"] = "category", ["bucket_key"] = "Home",
            ["fact_rows"] = 1L, ["units"] = units, ["orders"] = 2m, ["sales"] = units * 10m,
            ["actual_sales"] = units * 9m, ["net_profit"] = units * 2m,
        };
        var all = new[]
        {
            ResultRow("totals", 10m), ResultRow("totals", 20m), ResultRow("trend", 10m),
            ResultRow("categories", 10m), ResultRow("marketplaces", 10m), ResultRow("marketplaces", 20m),
        };
        var (totals, trend, categories, marketplaces) = OverviewQueries.SplitFacts(all);
        assert(totals.Count == 2 && trend.Count == 1 && categories.Count == 1 && marketplaces.Count == 2,
            "Every returned row reaches exactly its own part and is never dropped or duplicated");
        assert(ReferenceEquals(totals[0], all[0]) && ReferenceEquals(marketplaces[1], all[5]),
            "The split passes the decoded rows through unchanged and preserves their order");
        var (emptyTotals, emptyTrend, emptyCategories, emptyMarketplaces) = OverviewQueries.SplitFacts([]);
        assert(emptyTotals.Count == 0 && emptyTrend.Count == 0 && emptyCategories.Count == 0 && emptyMarketplaces.Count == 0,
            "An empty period has four empty parts, never a fabricated row");
        var rejected = false;
        try { OverviewQueries.SplitFacts([ResultRow("unknown", 1m)]); }
        catch (InvalidOperationException) { rejected = true; }
        assert(rejected, "An unrecognized part tag fails loudly instead of silently dropping published facts");

        // ---- the metric mapping: sums, per-field unknown and derived margin ----
        Dictionary<string, object?> SalesRow(decimal? units, decimal? sales, decimal? actualSales, decimal? netProfit,
            decimal? orders) => new(StringComparer.Ordinal)
        {
            ["source_account"] = "A", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 11, 1),
            ["units"] = units, ["sales"] = sales, ["actual_sales"] = actualSales, ["net_profit"] = netProfit,
            ["orders"] = orders,
        };
        (string? Value, string? State) MetricOf(Dictionary<string, object> metrics, string key)
        {
            var element = JsonSerializer.SerializeToElement(metrics[key]);
            return (element.GetProperty("value").GetString(), element.GetProperty("state").GetString());
        }

        var known = OverviewSales.PeriodMetrics(
            [SalesRow(10m, 100m, 90m, 20m, 2m), SalesRow(20m, 200m, 180m, 40m, 3m)], null);
        assert(MetricOf(known, "units") == ("30", "present"), "Known units 10 and 20 sum to 30");
        assert(MetricOf(known, "sales") == ("300", "present") && MetricOf(known, "actualSales") == ("270", "present")
            && MetricOf(known, "netProfit") == ("60", "present") && MetricOf(known, "orders") == ("5", "present"),
            "Every known metric is the sum of its own grouped rows");
        assert(MetricOf(known, "netMargin") == ("0.2", "present"),
            "The margin is derived once from the summed profit and sales, never averaged per row");

        var hole = OverviewSales.PeriodMetrics(
            [SalesRow(10m, null, 90m, 20m, 2m), SalesRow(20m, 200m, 180m, 40m, 3m)], null);
        assert(MetricOf(hole, "sales") == (null, "missing") && MetricOf(hole, "netMargin") == (null, "missing"),
            "One missing sales value keeps only sales (and its derived margin) unknown");
        assert(MetricOf(hole, "units") == ("30", "present") && MetricOf(hole, "actualSales") == ("270", "present")
            && MetricOf(hole, "netProfit") == ("60", "present") && MetricOf(hole, "orders") == ("5", "present"),
            "A missing field never makes the other known fields unknown and never turns them into zero");

        // ---- the monthly rate is applied per row (per business month) before the rows are merged ----
        var book = new RateBook();
        book.Add("A", new RateCell("EUR", 8m, "test", new DateOnly(2026, 11, 1)));
        book.Add("A", new RateCell("EUR", 9m, "test", new DateOnly(2026, 12, 1)));
        var tracker = new ConversionTracker();
        Func<Dictionary<string, object?>, decimal?> factor = row => Currency.Factor(book, row.S("source_account"),
            row.S("currency"), row["rate_month"] is DateOnly month ? month : new DateOnly(2026, 11, 1), "CNY", tracker);
        Dictionary<string, object?> MonthRow(decimal? sales) => new(StringComparer.Ordinal)
        {
            ["source_account"] = "A", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 11, 1),
            ["units"] = 1m, ["sales"] = sales, ["actual_sales"] = sales, ["net_profit"] = 0m, ["orders"] = 1m,
        };
        var november = MonthRow(10m);
        var december = MonthRow(10m);
        december["rate_month"] = new DateOnly(2026, 12, 1);
        var converted = OverviewSales.PeriodMetrics([november, december], factor);
        assert(MetricOf(converted, "sales") == ("170", "present"),
            "10 EUR at the November rate (80) and 10 EUR at the December rate (90) merge to 170, so each month is converted before the merge");
        assert(MetricOf(converted, "netProfit") == ("0", "zero") && tracker.Used.Count == 2,
            "Both monthly rates are recorded and a converted real zero stays a zero");
        var unknownRateRow = SalesRow(1m, 10m, 10m, 1m, 1m);
        unknownRateRow["currency"] = "GBP";
        var unknownRate = OverviewSales.PeriodMetrics([unknownRateRow], factor);
        assert(MetricOf(unknownRate, "sales") == (null, "missing"),
            "An amount with no rate for its month is unknown, never added unconverted");

        // ---- the bucket mapping keeps its own field set ----
        var bucket = OverviewSales.BucketMetrics(
            [SalesRow(10m, 100m, 90m, 20m, 2m), SalesRow(20m, 200m, 180m, 40m, 3m)], null);
        assert(bucket.Keys.Order(StringComparer.Ordinal).SequenceEqual(new[] { "netMargin", "netProfit", "sales", "units" }),
            "A category or marketplace bucket still reports exactly units, sales, netProfit and netMargin");
        assert(MetricOf(bucket, "units") == ("30", "present") && MetricOf(bucket, "sales") == ("300", "present")
            && MetricOf(bucket, "netMargin") == ("0.2", "present"),
            "The bucket metrics are the same sums under the same unknown rule");
    }
}
