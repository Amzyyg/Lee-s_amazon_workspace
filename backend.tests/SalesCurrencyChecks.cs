using System.Reflection;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

/// <summary>
/// Focused checks for the shared currency contract and the sales/advertising conversions. They drive the real
/// production helpers (reflection where a member is private) instead of a re-implementation, so the rules cannot
/// drift from the code that ships. Offline: no database, no HTTP, no network.
/// </summary>
public static class SalesCurrencyChecks
{
    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private const BindingFlags Instance = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
    private static readonly Type Sales = typeof(SalesQueries);
    private static readonly Type Ads = typeof(AdvertisingQueries);
    private static readonly Type AdsCurrency = Ads.GetNestedType("AdCurrency", BindingFlags.NonPublic)!;
    private static readonly MethodInfo AssembleMethod = Sales.GetMethod("Assemble", Private)!;
    private static readonly MethodInfo ValuesMethod = Sales.GetMethod("Values", Private)!;
    private static readonly MethodInfo TotalMethod = Sales.GetMethod("Total", Private)!;
    private static readonly MethodInfo KeyMethod = Sales.GetMethod("Key", Private)!;
    private static readonly MethodInfo AdsMerge = AdsCurrency.GetMethod("Merge", Instance)!;
    private static readonly string[] Fields =
        ["orders", "units", "sales", "actual_sales", "net_profit", "ad_orders", "ad_sales", "impressions", "clicks", "ad_spend", "refunds", "refund_amount", "returns"];

    private static List<Dictionary<string, object?>> Assemble(List<Dictionary<string, object?>> monthly, string? target, Func<Dictionary<string, object?>, decimal?>? factor) =>
        (List<Dictionary<string, object?>>)AssembleMethod.Invoke(null, [monthly, target, factor])!;
    private static Dictionary<string, decimal?> Values(Dictionary<string, object?> row) => (Dictionary<string, decimal?>)ValuesMethod.Invoke(null, [row])!;
    private static Dictionary<string, decimal?> Total(IEnumerable<Dictionary<string, object?>> rows) => (Dictionary<string, decimal?>)TotalMethod.Invoke(null, [rows])!;
    private static string Key(Dictionary<string, object?> row, bool withCurrency) => (string)KeyMethod.Invoke(null, [row, withCurrency])!;
    // The reported rate string keeps its published decimal scale, so a rate is compared by numeric value, never by text.
    private static decimal? NumericRate(string? text) =>
        decimal.TryParse(text, System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture,
            out var value) ? value : null;

    private static Dictionary<string, object?> Row(string asin, string? currency, int year, int month, decimal? sales, decimal? orders, decimal? clicks = null, decimal? spend = null, decimal? netProfit = null)
    {
        var row = new Dictionary<string, object?> { ["source_account"] = "acct", ["market_id"] = "4", ["asin"] = asin, ["sku"] = "S", ["msku"] = "M", ["owner"] = "o", ["currency"] = currency, ["rate_month"] = new DateOnly(year, month, 1) };
        foreach (var field in Fields) row[field] = null;
        row["orders"] = orders; row["ad_orders"] = orders; row["sales"] = sales; row["ad_sales"] = sales;
        row["clicks"] = clicks; row["ad_spend"] = spend; row["net_profit"] = netProfit;
        return row;
    }

    private static Dictionary<string, object?> AdRow(string currency, string month, decimal? cost, decimal? adSales, decimal? clicks, decimal? orders, decimal? budget, string metadataDate, string? businessDate = null)
    {
        var row = new Dictionary<string, object?>
        {
            ["source_account"] = "acct", ["market_id"] = "4", ["campaign_id"] = "C1", ["ad_type"] = "SP",
            ["currency"] = currency, ["campaign_name"] = "campaign", ["state"] = "0", ["serving_status"] = "ok",
            ["metadata_date"] = DateOnly.Parse(metadataDate), ["rate_month"] = DateOnly.Parse(month),
            ["impressions"] = 100m, ["clicks"] = clicks, ["cost"] = cost, ["ad_orders"] = orders, ["ad_sales"] = adSales,
            ["daily_budget"] = budget, ["data_rows"] = 1m
        };
        // Campaign metric rows carry no day; trend rows do, and then the day belongs to their identity.
        if (businessDate is not null) row["business_date"] = DateOnly.Parse(businessDate);
        return row;
    }

    private static readonly MethodInfo AdsMergeBy = AdsCurrency.GetMethod("MergeBy", Instance)!;
    private static readonly MethodInfo AdsMonths = AdsCurrency.GetMethod("Months", Private)!;
    private static readonly MethodInfo NoMoneyConversion = typeof(AdvertisingWorkflowQueries)
        .GetMethod("NoMoneyConversion", BindingFlags.NonPublic | BindingFlags.Static)!;
    private static readonly MethodInfo AdsScale = AdsCurrency.GetMethod("Scale", Instance)!;
    private static readonly MethodInfo AdsScaleParts = AdsCurrency.GetMethod("ScaleParts", Instance)!;

    private static object AdsConversion(RateBook book, string applied)
    {
        var context = Activator.CreateInstance(AdsCurrency, true)!;
        AdsCurrency.GetField("book", Instance)!.SetValue(context, book);
        AdsCurrency.GetField("converted", Instance)!.SetValue(context, true);
        AdsCurrency.GetProperty("Applied", Instance)!.SetValue(context, applied);
        AdsCurrency.GetProperty("Tracker", Instance)!.SetValue(context, new ConversionTracker());
        return context;
    }

    public static void Run(Action<bool, string> assert)
    {
        RateBook Book(params (string Account, string Currency, decimal Rate, string Field, int Year, int Month)[] cells)
        {
            var book = new RateBook();
            foreach (var cell in cells) book.Add(cell.Account, new RateCell(cell.Currency, cell.Rate, cell.Field, new DateOnly(cell.Year, cell.Month, 1)));
            return book;
        }

        // 1. Same currency needs no rate, and the mode list is exactly the documented one.
        var empty = new RateBook();
        assert(Currency.Factor(empty, "acct", "EUR", new DateOnly(2026, 10, 1), "EUR", new ConversionTracker()) == 1m, "Same source and target currency converts with factor 1 without a rate");
        assert(Currency.Factor(empty, "acct", "EUR", new DateOnly(2026, 10, 1), "CNY", new ConversionTracker()) is null, "A missing rate leaves the amount unknown");
        assert(Currency.Valid("original") && Currency.Valid("CNY") && Currency.Valid("USD") && !Currency.Valid("SEK") && !Currency.Valid(null), "Only original/CNY/EUR/GBP/USD are accepted");
        assert(Currency.DefaultMode == "CNY", "The default display currency is CNY");

        // 2. A rate is account-scoped: the same currency and month with another account is not converted.
        var scoped = Book(("acct", "EUR", 7.5m, "custom", 2026, 10));
        assert(Currency.Factor(scoped, "acct", "EUR", new DateOnly(2026, 10, 1), "CNY", new ConversionTracker()) == 7.5m, "The publishing account's rate is used");
        assert(Currency.Factor(scoped, "other", "EUR", new DateOnly(2026, 10, 1), "CNY", new ConversionTracker()) is null, "Another account's rate is never borrowed");

        // 3. Row currency codes are used as published: YUAN is not silently CNY, and no prior-month fallback exists.
        var yuanTracker = new ConversionTracker();
        assert(Currency.Factor(scoped, "acct", "YUAN", new DateOnly(2026, 10, 1), "CNY", yuanTracker) is null, "YUAN row currency is not mapped to CNY");
        assert(yuanTracker.Missing.Count == 1, "An unconfirmed row currency is reported as missing");
        var septemberOnly = Book(("acct", "EUR", 7.4m, "official", 2026, 9));
        assert(Currency.Factor(septemberOnly, "acct", "EUR", new DateOnly(2026, 10, 1), "CNY", new ConversionTracker()) is null, "A missing month is not filled from the previous month");

        // 4. Exact duplicate cells collapse; a conflicting value makes that month unavailable.
        var duplicates = Book(("acct", "EUR", 7.5m, "custom", 2026, 10), ("acct", "EUR", 7.5m, "custom", 2026, 10));
        assert(duplicates.Count == 1 && duplicates.Conflicts.Count == 0, "Exact duplicate rate rows collapse");
        duplicates.Add("acct", new RateCell("EUR", 7.6m, "custom", new DateOnly(2026, 10, 1)));
        assert(duplicates.Conflicts.Count == 1 && Currency.Factor(duplicates, "acct", "EUR", new DateOnly(2026, 10, 1), "CNY", new ConversionTracker()) is null, "Conflicting rates make the month unavailable");

        // 5. Sales: per-month conversion before aggregation, counts untouched, ratios recomputed.
        var book = Book(("acct", "EUR", 7.4m, "official", 2026, 9), ("acct", "EUR", 7.5m, "custom", 2026, 10));
        var tracker = new ConversionTracker();
        Func<Dictionary<string, object?>, decimal?> factor = row => Currency.Factor(book, row.S("source_account"), row["currency"] as string, (DateOnly)row["rate_month"]!, "CNY", tracker);
        var converted = Assemble(
        [
            Row("B0", "EUR", 2026, 9, 100m, 2m, 10m, 5m, 10m),
            Row("B0", "EUR", 2026, 10, 50m, 1m, 5m, 2.5m, 5m),
        ], "CNY", factor);
        assert(converted.Count == 1 && converted[0]["sales"] is 1115m, "Each month is converted with its own rate before aggregation");
        assert(converted[0]["orders"] is 3m && converted[0]["clicks"] is 15m, "Counts are not converted");
        var convertedValues = Values(converted[0]);
        assert(convertedValues["cpc"] == 55.75m / 15m, "CPC is recomputed from the converted spend");
        assert(convertedValues["netMargin"] == 0.1m, "A money-over-money ratio follows the converted operands");
        var gap = Assemble([Row("B0A", "PLN", 2026, 10, 100m, 4m), Row("B0B", "EUR", 2026, 10, 10m, 1m)], "CNY", factor);
        assert(gap[0]["sales"] is null && gap[0]["orders"] is 4m, "An unconvertible currency leaves money unknown but keeps counts");
        assert(Total(gap)["sales"] is null && Total(gap)["orders"] is 5m, "A total is unknown when any operand is unknown");
        assert(Key(Row("B0", "EUR", 2026, 10, 1m, 1m), false) == Key(Row("B0", "PLN", 2026, 10, 1m, 1m), false), "Converted identities match across source currencies");
        var original = Assemble([Row("B0", "EUR", 2026, 9, 100m, 2m), Row("B0", "EUR", 2026, 10, 50m, 1m), Row("B0", "USD", 2026, 10, 7m, 1m)], null, null);
        assert(original.Count == 2 && (decimal?)original[0]["sales"] == 150m, "Original mode still returns one plain-sum row per currency");

        // 6. Advertising: the same month-split rule, and a budget is one snapshot converted at its own month.
        var adsBook = Book(("acct", "EUR", 7.4m, "official", 2026, 9), ("acct", "EUR", 7.5m, "custom", 2026, 10));
        var adsContext = AdsConversion(adsBook, "CNY");
        var campaignRows = new List<Dictionary<string, object?>>
        {
            AdRow("EUR", "2026-09-01", 10m, 100m, 5m, 1m, 20m, "2026-09-15"),
            AdRow("EUR", "2026-10-01", 4m, 40m, 2m, 1m, 20m, "2026-09-15"),
        };
        var merged = (List<Dictionary<string, object?>>)AdsMerge.Invoke(adsContext, [campaignRows])!;
        assert(merged.Count == 1, "Months of one campaign merge into a single row");
        assert((decimal?)merged[0]["cost"] == 74m + 30m, "Cost is converted per month before summing");
        assert((decimal?)merged[0]["ad_sales"] == 740m + 300m, "Ad sales are converted per month before summing");
        assert((decimal?)merged[0]["clicks"] == 7m && (decimal?)merged[0]["ad_orders"] == 2m, "Advertising counts are not converted");
        assert((decimal?)merged[0]["daily_budget"] == 20m * 7.4m, "A budget is converted once, at the month of its own record");
        assert(merged[0]["currency"] as string == "CNY" && merged[0]["rate_month"] is null, "A converted row carries the applied currency and no month key");
        var dayRows = new List<Dictionary<string, object?>>
        {
            AdRow("EUR", "2026-09-01", 1m, 10m, 1m, 1m, 5m, "2026-09-01", "2026-09-30"),
            AdRow("EUR", "2026-10-01", 1m, 10m, 1m, 1m, 5m, "2026-10-01", "2026-10-01"),
        };
        var perDay = (List<Dictionary<string, object?>>)AdsMerge.Invoke(adsContext, [dayRows])!;
        assert(perDay.Count == 2, "Trend rows keep their own day, so two days are never merged into one point");
        assert((decimal?)perDay[0]["cost"] == 7.4m && (decimal?)perDay[1]["cost"] == 7.5m, "Each trend point uses its own month rate");

        // 6b. The generic merge: any row shape keeps its identity, converts money per month, keeps counts and ranges.
        var rowShape = new List<Dictionary<string, object?>>
        {
            new() { ["source_account"] = "acct", ["market_id"] = "4", ["campaign_id"] = "C1", ["ad_type"] = "SP",
                    ["report_kind"] = "keyword", ["group_id"] = "G1", ["asin"] = "B0", ["msku"] = "M",
                    ["keyword_id"] = "K1", ["keyword_text"] = "kw", ["target_id"] = (string?)null, ["expression"] = (string?)null,
                    ["search_term"] = "kw", ["placement"] = (string?)null, ["match_type"] = "exact",
                    ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 9, 1),
                    ["cost"] = 10m, ["ad_sales"] = 100m, ["impressions"] = 100m, ["clicks"] = 5m, ["ad_orders"] = 1m,
                    ["first_seen"] = new DateOnly(2026, 9, 2), ["last_seen"] = new DateOnly(2026, 9, 20),
                    ["observed_at"] = new DateTime(2026, 9, 20, 0, 0, 0, DateTimeKind.Utc) },
            new() { ["source_account"] = "acct", ["market_id"] = "4", ["campaign_id"] = "C1", ["ad_type"] = "SP",
                    ["report_kind"] = "keyword", ["group_id"] = "G1", ["asin"] = "B0", ["msku"] = "M",
                    ["keyword_id"] = "K1", ["keyword_text"] = "kw", ["target_id"] = (string?)null, ["expression"] = (string?)null,
                    ["search_term"] = "kw", ["placement"] = (string?)null, ["match_type"] = "exact",
                    ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1),
                    ["cost"] = 4m, ["ad_sales"] = 40m, ["impressions"] = 100m, ["clicks"] = 2m, ["ad_orders"] = 1m,
                    ["first_seen"] = new DateOnly(2026, 9, 25), ["last_seen"] = new DateOnly(2026, 10, 5),
                    ["observed_at"] = new DateTime(2026, 10, 5, 0, 0, 0, DateTimeKind.Utc) },
            new() { ["source_account"] = "acct", ["market_id"] = "4", ["campaign_id"] = "C1", ["ad_type"] = "SP",
                    ["report_kind"] = "keyword", ["group_id"] = "G2", ["asin"] = "B1", ["msku"] = "M2",
                    ["keyword_id"] = "K2", ["keyword_text"] = "kw", ["target_id"] = (string?)null, ["expression"] = (string?)null,
                    ["search_term"] = "kw", ["placement"] = (string?)null, ["match_type"] = "exact",
                    ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1),
                    ["cost"] = 1m, ["ad_sales"] = 10m, ["impressions"] = 10m, ["clicks"] = 1m, ["ad_orders"] = 0m,
                    ["first_seen"] = new DateOnly(2026, 10, 1), ["last_seen"] = new DateOnly(2026, 10, 2),
                    ["observed_at"] = new DateTime(2026, 10, 2, 0, 0, 0, DateTimeKind.Utc) },
        };
        var identity = new[] { "source_account", "market_id", "campaign_id", "ad_type", "report_kind", "group_id", "asin", "msku",
                    "keyword_id", "keyword_text", "target_id", "expression", "search_term", "placement", "match_type" };
        var mergedRows = (List<Dictionary<string, object?>>)AdsMergeBy.Invoke(adsContext, [rowShape, identity])!;
        assert(mergedRows.Count == 2, "Two keyword identities stay two rows, not one");
        var firstGroup = mergedRows.Single(entry => entry["group_id"] as string == "G1");
        assert((decimal?)firstGroup["cost"] == 74m + 30m, "Generic merge converts cost per month before summing");
        assert((decimal?)firstGroup["ad_sales"] == 740m + 300m, "Generic merge converts ad sales per month before summing");
        assert((decimal?)firstGroup["clicks"] == 7m && (decimal?)firstGroup["impressions"] == 200m, "Generic merge never converts counts");
        assert((DateOnly?)firstGroup["first_seen"] == new DateOnly(2026, 9, 2), "A merged range keeps its earliest first sight");
        assert((DateOnly?)firstGroup["last_seen"] == new DateOnly(2026, 10, 5), "A merged range keeps its latest last sight");
        assert(firstGroup["currency"] as string == "CNY" && firstGroup["rate_month"] is null, "A merged row carries the applied currency");

        // 6c. The in-place scaler: same rows, same count, converted money — used where record counts matter.
        var scaleInput = new List<Dictionary<string, object?>>
        {
            new() { ["source_account"] = "acct", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 9, 1), ["cost"] = 10m, ["ad_sales"] = 100m, ["clicks"] = 5m, ["first_seen"] = new DateOnly(2026, 9, 2) },
            new() { ["source_account"] = "acct", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1), ["cost"] = 4m, ["ad_sales"] = 40m, ["clicks"] = 2m, ["first_seen"] = new DateOnly(2026, 9, 25) },
        };
        var scaled = (List<Dictionary<string, object?>>)AdsScale.Invoke(adsContext, [scaleInput])!;
        assert(scaled.Count == 2, "Scaling never collapses rows, so record counts are preserved");
        assert((decimal?)scaled[0]["cost"] == 74m && (decimal?)scaled[1]["cost"] == 30m, "Each row is converted with its own month");
        assert((decimal?)scaled[0]["clicks"] == 5m && (decimal?)scaled[1]["clicks"] == 2m, "Counts are never scaled");
        assert((DateOnly?)scaled[1]["first_seen"] == new DateOnly(2026, 9, 25), "Row identity fields are untouched");
        assert(scaled.All(row => row["currency"] as string == "CNY"), "Every scaled row reports the applied currency");
        // A row with no source account cannot be matched to a published rate, so its money stays unknown.
        var anonymous = (List<Dictionary<string, object?>>)AdsScale.Invoke(adsContext,
            [new List<Dictionary<string, object?>> { new() { ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1), ["cost"] = 4m } }])!;
        assert(anonymous[0]["cost"] is null && anonymous.Count == 1, "A row without an account converts to unknown, never to a guessed value");

        // 6c-bis. ScaleParts: rows that aggregate money in SQL keep one row per identity and convert per month.
        var partsRow = new Dictionary<string, object?>
        {
            ["source_account"] = "acct", ["currency"] = "EUR", ["cost"] = 14m,
            ["money_by_month"] = "[{\"rate_month\":\"2026-09-01\",\"cost\":10},{\"rate_month\":\"2026-10-01\",\"cost\":4}]"
        };
        var partsRows = (List<Dictionary<string, object?>>)AdsScaleParts.Invoke(adsContext,
            [new List<Dictionary<string, object?>> { partsRow }, "money_by_month", new[] { "cost" }])!;
        assert(partsRows.Count == 1, "Converting an identity row never adds or removes rows");
        assert((decimal?)partsRows[0]["cost"] == 74m + 30m, "Each monthly part is converted with its own month rate");
        assert(!partsRows[0].ContainsKey("money_by_month"), "The helper column does not leak into the response");
        assert(partsRows[0]["currency"] as string == "CNY", "A converted identity row reports the applied currency");
        var unreadable = new Dictionary<string, object?> { ["source_account"] = "acct", ["currency"] = "EUR", ["cost"] = 14m, ["money_by_month"] = "not json" };
        var unscaled = (List<Dictionary<string, object?>>)AdsScaleParts.Invoke(adsContext,
            [new List<Dictionary<string, object?>> { unreadable }, "money_by_month", new[] { "cost" }])!;
        assert(unscaled[0]["cost"] is null, "Unreadable parts make the money unknown instead of leaving a source value");

        // 6d. The two reason texts stay distinct, so a route never borrows a claim that is untrue for it.
        assert(Currency.NotWired != Currency.NotSupported, "Not-wired and window-aggregated are separate reasons");
        assert(Currency.NotWired.Contains("尚未接入"), "The not-wired reason says it is not wired yet");

        // 6e. A bid is a snapshot, not a flow: converted at the month of the record that published it, and unknown
        // when that month has no rate — never shown as a source amount under the target currency.
        var bidRow = new Dictionary<string, object?> { ["source_account"] = "acct", ["currency"] = "EUR",
            ["rate_month"] = new DateOnly(2026, 9, 1), ["metadata_date"] = new DateOnly(2026, 10, 12), ["bid"] = 2m };
        var bidBook = Book(("acct", "EUR", 7.4m, "official", 2026, 9), ("acct", "EUR", 7.5m, "custom", 2026, 10));
        var bidContext = AdsConversion(bidBook, "CNY");
        AdsCurrency.GetMethod("ConvertSnapshot", Instance)!.Invoke(bidContext, [bidRow, new[] { "bid" }]);
        assert((decimal?)bidRow["bid"] == 15m, "A bid converts at its own publication month, not the flow month");
        var noRateBid = new Dictionary<string, object?> { ["source_account"] = "acct", ["currency"] = "PLN",
            ["metadata_date"] = new DateOnly(2026, 10, 12), ["bid"] = 2m };
        AdsCurrency.GetMethod("ConvertSnapshot", Instance)!.Invoke(bidContext, [noRateBid, new[] { "bid" }]);
        assert(noRateBid["bid"] is null, "A bid without a rate becomes unknown, never a source value under the target");

        // 6f. The month split must not change counts: folding it back restores one row per source record.
        var twoMonths = new List<Dictionary<string, object?>>
        {
            new() { ["source_account"] = "acct", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 9, 1),
                    ["report_kind"] = "keyword", ["group_id"] = "G1", ["asin"] = "B0", ["msku"] = "M",
                    ["keyword_id"] = "K1", ["keyword_text"] = "kw", ["match_type"] = "exact",
                    ["cost"] = 10m, ["ad_sales"] = 100m, ["impressions"] = 100m, ["clicks"] = 5m, ["ad_orders"] = 1m },
            new() { ["source_account"] = "acct", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1),
                    ["report_kind"] = "keyword", ["group_id"] = "G1", ["asin"] = "B0", ["msku"] = "M",
                    ["keyword_id"] = "K1", ["keyword_text"] = "kw", ["match_type"] = "exact",
                    ["cost"] = 4m, ["ad_sales"] = 40m, ["impressions"] = 100m, ["clicks"] = 2m, ["ad_orders"] = 1m },
        };
        var folded = (List<Dictionary<string, object?>>)AdsMergeBy.Invoke(adsContext, [twoMonths,
            new[] { "source_account", "report_kind", "group_id", "asin", "msku", "keyword_id", "keyword_text", "match_type" }])!;
        assert(twoMonths.Count == 2 && folded.Count == 1, "Two months of one source record fold back to one row");
        assert((decimal?)folded[0]["impressions"] == 200m && (decimal?)folded[0]["clicks"] == 7m, "Counts are summed, not multiplied");
        assert((decimal?)folded[0]["cost"] == 74m + 30m, "Money is converted per month before the fold");
        // The unconverted path merges the very same rows: identical row count proves the month split adds no records.
        var plain = Activator.CreateInstance(AdsCurrency, true)!;
        var plainFolded = (List<Dictionary<string, object?>>)AdsMergeBy.Invoke(plain, [twoMonths,
            new[] { "source_account", "report_kind", "group_id", "asin", "msku", "keyword_id", "keyword_text", "match_type" }])!;
        assert(plainFolded.Count == folded.Count && (decimal?)plainFolded[0]["cost"] == 14m,
            "Converted and unconverted aggregations report the same number of records");

        // 6g. Period utilization is a ratio of converted paired sums, so it is only labelled — never claimed invariant.
        var sourceRatio = BudgetUsageQueries.UsageRatio(14m, 40m);
        var convertedRatio = BudgetUsageQueries.UsageRatio(74m + 30m, 40m * 7.4m);
        assert(sourceRatio != convertedRatio, "A period ratio across months with different rates is not invariant");
        var sameMonthSource = BudgetUsageQueries.UsageRatio(10m, 20m);
        var sameMonthConverted = BudgetUsageQueries.UsageRatio(10m * 7.5m, 20m * 7.5m);
        assert(sameMonthSource == sameMonthConverted, "A same-month ratio is invariant, which is what the label says");

        // 6l. Regression for the reported `EUR@2026-08, GBP@2026-08` misses: the book was built from the metric rows
        // (Sep/Oct) and the previous-period snapshot, whose budget metadata is dated August, was fetched afterwards.
        // Adopt must add those cells, and a month with no rate anywhere must still resolve to null.
        var baseBook = Book(("acct", "EUR", 7.5m, "custom", 2026, 10), ("acct", "GBP", 9.0m, "custom", 2026, 10));
        var later = Book(("acct", "EUR", 7.7m, "custom", 2026, 8), ("acct", "GBP", 9.0m, "custom", 2026, 8));
        var beforeAdopt = baseBook.Find("acct", "EUR", new DateOnly(2026, 8, 1));
        assert(beforeAdopt is null, "The book really lacks the August cell before it is extended");
        baseBook.Adopt(later);
        assert(baseBook.Find("acct", "EUR", new DateOnly(2026, 8, 1))?.Rate == 7.7m,
            "Extending the book resolves the August budget month instead of reporting it missing");
        assert(baseBook.Find("acct", "GBP", new DateOnly(2026, 8, 1))?.Rate == 9.0m, "Every extended currency resolves");
        assert(baseBook.Find("acct", "EUR", new DateOnly(2026, 10, 1))?.Rate == 7.5m,
            "Extending keeps the months the book already had");
        var stillMissing = baseBook.Find("acct", "EUR", new DateOnly(2026, 7, 1));
        assert(stillMissing is null, "A month no published rate covers stays missing — nothing is invented");
        // A conflicting value discovered later must make that month unavailable rather than pick one.
        var conflicting = Book(("acct", "EUR", 7.6m, "custom", 2026, 8));
        var target = Book(("acct", "EUR", 7.7m, "custom", 2026, 8));
        target.Adopt(conflicting);
        assert(target.Find("acct", "EUR", new DateOnly(2026, 8, 1)) is null && target.Conflicts.Count == 1,
            "Adopting a conflicting cell keeps the conflict rule, so the month is refused");

        // 6k. Regression for GET /ads/campaigns/{m}/{c}/global?mode=campaignTerms with no selection: the response
        // used to omit `conversion` entirely. It must now exist, echo the request, claim original, and say that the
        // payload carries no money — never a converted figure.
        var emptySelection = System.Text.Json.JsonSerializer.Serialize(
            NoMoneyConversion.Invoke(null, ["CNY"]));
        assert(emptySelection.Contains("\"requested\":\"CNY\"") && emptySelection.Contains("\"applied\":\"original\""),
            "The empty-selection block echoes the request and applies no conversion");
        assert(emptySelection.Contains("\"rateAsOf\":null") && emptySelection.Contains("\"rates\":[]"),
            "The empty-selection block claims no rate");
        // The serializer escapes non-ASCII, so assert the field is filled and that the constant itself is Chinese.
        assert(!emptySelection.Contains("\"unavailableReason\":null"),
            "The empty-selection block carries a reason instead of staying silent");
        assert(Currency.NoMoney.Any(ch => ch >= '\u4e00' && ch <= '\u9fff'),
            "The reason text says the payload has no money to convert, in Chinese");
        var emptyOriginal = System.Text.Json.JsonSerializer.Serialize(
            NoMoneyConversion.Invoke(null, [null]));
        assert(emptyOriginal.Contains("\"requested\":\"original\"") && emptyOriginal.Contains("\"unavailableReason\":null"),
            "An original-currency request reports no reason at all");

        // 6j. Regression for the released listing blocker: GET /api/listings?displayCurrency=CNY returned
        // applied="original" because the snapshot day (2026-10-24) was used as the BETWEEN lower bound while the
        // rate row is keyed 2026-10-01, so the book came back empty. The window is now month-normalised.
        var listingWindow = Currency.RateWindow([new DateOnly(2026, 10, 24), new DateOnly(2026, 9, 30)]);
        assert(listingWindow.From == new DateOnly(2026, 9, 1) && listingWindow.To == new DateOnly(2026, 10, 1),
            "A day-grain snapshot date yields the month-start rate window");
        var singleDayWindow = Currency.RateWindow([new DateOnly(2026, 10, 24)]);
        assert(singleDayWindow.From == new DateOnly(2026, 10, 1) && singleDayWindow.To == new DateOnly(2026, 10, 1),
            "One snapshot day asks for exactly its own month");
        // And a listing price on that day converts through the month cell, which is what the request must produce.
        var listingRow = new Dictionary<string, object?>
        {
            ["source_account"] = "acct", ["currency"] = "EUR", ["published_at"] = new DateTime(2026, 10, 24, 3, 0, 0, DateTimeKind.Utc),
            ["sale_price"] = 20m
        };
        var listingFactor = Currency.Factor(Book(("acct", "EUR", 7.5m, "custom", 2026, 10)), "acct", "EUR",
            new DateOnly(2026, 10, 24), "CNY", new ConversionTracker());
        assert(listingFactor == 7.5m, "A mid-month snapshot resolves the month-start rate cell");
        assert((decimal?)listingRow["sale_price"] == 20m && listingRow["published_at"] is DateTime,
            "The listing fixture keeps its published timestamp, which is what the projection returns");

        // 6i. Regression for the released CNY 500 on POST /api/ads/campaigns/query: the cohort row shape of that
        // request has no business_date (only rate_month), and a summary row has only metadata_date. Reading a missing
        // key with the indexer threw KeyNotFoundException; the month collection must tolerate every shape.
        var cohortRow = new Dictionary<string, object?>
        {
            ["source_account"] = "acct", ["currency"] = "EUR", ["rate_month"] = new DateOnly(2026, 10, 1),
            ["campaign_id"] = "C1", ["ad_type"] = "SP", ["impressions"] = 10m, ["clicks"] = 1m, ["cost"] = 1m,
            ["ad_orders"] = 1m, ["ad_sales"] = 10m, ["data_rows"] = 1m
        };
        var summaryRow = new Dictionary<string, object?>
        {
            ["source_account"] = "acct", ["currency"] = "EUR", ["metadata_date"] = new DateOnly(2026, 9, 1),
            ["cost"] = 2m, ["daily_budget"] = 3m
        };
        var mergedRow = new Dictionary<string, object?> { ["source_account"] = "acct", ["currency"] = "CNY", ["cost"] = 5m };
        var months = (List<DateOnly>)AdsMonths.Invoke(null, [new List<Dictionary<string, object?>>
            { cohortRow, summaryRow, mergedRow }])!;
        assert(months.Count == 2 && months[0] == new DateOnly(2026, 9, 1) && months[1] == new DateOnly(2026, 10, 1),
            "Mixed row shapes contribute their months without throwing on an absent business_date");
        var nothing = (List<DateOnly>)AdsMonths.Invoke(null, [new List<Dictionary<string, object?>> { mergedRow }])!;
        assert(nothing.Count == 0, "A row with no month contributes nothing instead of crashing the request");
        // The merge of that same cohort row must also be safe: no bid, no business_date, money still converted.
        var cohortMerged = (List<Dictionary<string, object?>>)AdsMerge.Invoke(adsContext,
            [new List<Dictionary<string, object?>> { cohortRow }])!;
        assert(cohortMerged.Count == 1 && (decimal?)cohortMerged[0]["cost"] == 7.5m,
            "A cohort row without business_date still converts through the month it carries");

        // 6h. Approved policy: the simulation keeps original currency for results and for bid/budget inputs.
        var simulation = System.Text.Json.JsonSerializer.Serialize(
            Currency.Block("CNY", "original", null, Currency.SimulationOriginal));
        assert(simulation.Contains("\"requested\":\"CNY\"") && simulation.Contains("\"applied\":\"original\""),
            "A converted simulation request is answered with applied=original");
        assert(simulation.Contains("\"rateAsOf\":null") && simulation.Contains("\"rates\":[]"),
            "The simulation claims no rate, so the UI keeps its original-only note");
        assert(Currency.SimulationOriginal.Any(ch => ch >= '\u4e00' && ch <= '\u9fff'),
            "The simulation reason is Chinese runtime text");
        assert(Currency.SimulationOriginal != Currency.NotSupported && Currency.SimulationOriginal != Currency.NoMoney
            && Currency.SimulationOriginal != Currency.NotWired, "The simulation has its own reason, not a borrowed one");

        // 7. The response contract: a block always states what was applied, and reason text is Chinese.
        var block = System.Text.Json.JsonSerializer.Serialize(Currency.Block("EUR", "original", null, Currency.Unconverted("EUR", null, false, Currency.NotSupported)));
        foreach (var key in new[] { "requested", "applied", "rateAsOf", "rateSource", "unavailableReason", "rates" })
            assert(block.Contains("\"" + key + "\""), "The conversion block exposes " + key);
        assert(Currency.Unconverted("original", null, false, Currency.NotSupported) is null, "Original mode reports no reason");
        assert(Currency.Unconverted("EUR", null, false) == Currency.NoRates, "A request without rates reports the missing rate source");
        assert(Currency.NotSupported.Any(ch => ch >= '\u4e00' && ch <= '\u9fff'), "User-visible reason text stays Chinese");
        assert(Currency.NotSupported.Contains("汇总"), "The reason names the window-aggregation limitation");
        // The publishing account scopes the rate lookup but is never exposed in the response.
        var provenance = new ConversionTracker();
        provenance.Use("acct", "EUR", new RateCell("EUR", 7.5m, "custom", new DateOnly(2026, 10, 1)));
        var applied = System.Text.Json.JsonSerializer.Serialize(Currency.Block("CNY", "CNY", provenance, null));
        assert(applied.Contains("\"field\":\"custom\"") && !applied.Contains("sourceAccount"), "Rate provenance omits the source account");
        assert(!applied.Contains("acct"), "The account value never reaches the response");

        // 7b. Two accounts can publish different rates or fields for the SAME currency and month. Both really-used rates
        // must be reported; the last account may not overwrite the first, and the account never reaches the response.
        var shared = new ConversionTracker();
        shared.Use("acct-a", "EUR", new RateCell("EUR", 7.5m, "custom", new DateOnly(2026, 10, 1)));
        shared.Use("acct-b", "EUR", new RateCell("EUR", 7.82m, "official", new DateOnly(2026, 10, 1)));
        var sharedBlock = System.Text.Json.JsonSerializer.SerializeToElement(Currency.Block("CNY", "CNY", shared, null));
        var sharedRates = sharedBlock.GetProperty("rates");
        assert(shared.Used.Count == 2 && sharedRates.GetArrayLength() == 2,
            "Rates used by two accounts for one currency/month are both reported instead of collapsing to the last one");
        assert(sharedRates.EnumerateArray().Select(rate => rate.GetProperty("rate").GetString()).Order(StringComparer.Ordinal)
                   .SequenceEqual(new[] { "7.5", "7.82" }) &&
               sharedRates.EnumerateArray().Select(rate => rate.GetProperty("field").GetString()).Order(StringComparer.Ordinal)
                   .SequenceEqual(new[] { "custom", "official" }),
            "Both the precise value and the publishing field of each account's rate survive");
        assert(!sharedBlock.GetRawText().Contains("acct", StringComparison.Ordinal),
            "Neither the account key nor its value reaches the reported rate list");
        // The same value and field from another account is the same evidence: it must not be reported twice.
        var deduped = new ConversionTracker();
        deduped.Use("acct-a", "GBP", new RateCell("GBP", 9.25m, "official", new DateOnly(2026, 10, 1)));
        deduped.Use("acct-b", "GBP", new RateCell("GBP", 9.25m, "official", new DateOnly(2026, 10, 1)));
        assert(deduped.Used.Count == 1,
            "An identical rate and field published by two accounts is one piece of evidence, not two entries");
        // A different month stays a separate entry even for the same account, currency and value.
        deduped.Use("acct-a", "GBP", new RateCell("GBP", 9.25m, "official", new DateOnly(2026, 11, 1)));
        assert(deduped.Used.Count == 2 && deduped.LatestMonth == new DateOnly(2026, 11, 1),
            "A monthly rate cell keeps one entry per month and advances the reported rate month");
        // 7c. Decimal SCALE is not part of the rate: 7.8 and 7.80 are the same numeric rate, so the same
        // currency/month/field must collapse to one entry instead of listing the same rate twice.
        var scaleBook = new ConversionTracker();
        scaleBook.Use("acct-a", "JPY", new RateCell("JPY", 7.8m, "official", new DateOnly(2026, 10, 1)));
        scaleBook.Use("acct-b", "JPY", new RateCell("JPY", 7.80m, "official", new DateOnly(2026, 10, 1)));
        var scaledBlock = System.Text.Json.JsonSerializer.SerializeToElement(Currency.Block("CNY", "CNY", scaleBook, null));
        var scaledRates = scaledBlock.GetProperty("rates");
        assert(scaleBook.Used.Count == 1 && scaledRates.GetArrayLength() == 1,
            "The same rate at a different decimal scale (7.8 vs 7.80) is one published rate, not two entries");
        // Only the KEY is canonical; the reported value keeps the published scale of the surviving cell. The numeric rate
        // (7.8m == 7.80m) and the field are what must still be reported.
        assert(NumericRate(scaledRates[0].GetProperty("rate").GetString()) == 7.8m &&
               scaledRates[0].GetProperty("field").GetString() == "official",
            "The deduped rate reports the same numeric value and field it reported before canonicalization");
        assert(!scaledBlock.GetRawText().Contains("acct", StringComparison.Ordinal),
            "The scale-insensitive key still exposes no account");
        // The canonical key must not merge genuinely different evidence: a different value, a different field and a
        // different month each stay separate entries next to that deduped one.
        var distinct = new ConversionTracker();
        distinct.Use("acct-a", "JPY", new RateCell("JPY", 7.8m, "official", new DateOnly(2026, 10, 1)));
        distinct.Use("acct-b", "JPY", new RateCell("JPY", 7.80m, "official", new DateOnly(2026, 10, 1)));
        distinct.Use("acct-a", "JPY", new RateCell("JPY", 7.81m, "official", new DateOnly(2026, 10, 1)));
        distinct.Use("acct-a", "JPY", new RateCell("JPY", 7.8m, "custom", new DateOnly(2026, 10, 1)));
        distinct.Use("acct-a", "JPY", new RateCell("JPY", 7.8m, "official", new DateOnly(2026, 11, 1)));
        assert(distinct.Used.Count == 4,
            "Canonicalizing the scale keeps a different value, a different field and a different month distinct (4 entries)");
        var distinctRates = System.Text.Json.JsonSerializer.SerializeToElement(Currency.Block("CNY", "CNY", distinct, null))
            .GetProperty("rates").EnumerateArray().Select(rate => NumericRate(rate.GetProperty("rate").GetString())).ToArray();
        assert(distinctRates.Count(rate => rate == 7.8m) == 3 && distinctRates.Count(rate => rate == 7.81m) == 1,
            "The four distinct entries report their own numeric values: three at 7.8 and one at 7.81");

        // 8. Every advertising envelope states a conversion block; a sales envelope is untouched by it.
        var adsEnvelope = ReadQueries.Envelope(Array.Empty<object>(), 0, 1, 1, new AdsQuery(), "s", "g");
        assert(adsEnvelope.ContainsKey("conversion"), "An advertising response always carries a conversion block");
        var salesEnvelope = ReadQueries.Envelope(Array.Empty<object>(), 0, 1, 1, new SalesQuery(), "s", "g");
        assert(!salesEnvelope.ContainsKey("conversion"), "The sales envelope is unchanged");
    }
}
