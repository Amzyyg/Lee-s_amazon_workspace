using System.Globalization;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public sealed record ReportSort(string Field = "cost", string Direction = "desc");
public sealed class AdsQuery
{
    public string AdType { get; set; } = "all";
    public string CampaignState { get; set; } = "all";
    public string TargetingMode { get; set; } = "all";
    public string Preset { get; set; } = "custom";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] ShopIds { get; set; } = [];
    public string[] SiteIds { get; set; } = [];
    public string CampaignText { get; set; } = "";
    public string[] CampaignIds { get; set; } = [];
    public string[] PortfolioIds { get; set; } = [];
    public string[] OwnerIds { get; set; } = [];
    // Legacy asin/sku filters: contains match on the advertised products of the campaign.
    public string AsinText { get; set; } = "";
    public string SkuText { get; set; } = "";
    // Currency the client wants the money figures in; the response states what was really applied.
    public string DisplayCurrency { get; set; } = "CNY";
    public bool ComparisonEnabled { get; set; }
    public ReportSort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}

public static class ReportingContracts
{
    public static bool Dates(string start, string end, out DateOnly from, out DateOnly to)
    {
        to = default;
        return DateOnly.TryParseExact(start, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out from)
            && DateOnly.TryParseExact(end, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out to)
            && from <= to && to.DayNumber - from.DayNumber <= 366;
    }
    public static bool Valid(AdsQuery q) => Dates(q.StartDate, q.EndDate, out _, out _) &&
        q.AdType is "all" or "SP" or "SB" or "SD" && q.CampaignState is "all" or "enabled" or "paused" or "archived" &&
        q.TargetingMode is "all" or "manual" or "automatic" && q.Page is >= 1 and <= 100000 && q.PageSize is >= 1 and <= 200 &&
        q.CampaignText is not null && q.CampaignText.Length <= 200 && new[] { q.ShopIds, q.SiteIds, q.CampaignIds, q.PortfolioIds, q.OwnerIds }.All(v => v is not null && v.Length <= 100 && v.All(s => s is not null && s.Length <= 128)) &&
        q.AsinText is not null && q.AsinText.Length <= 200 && q.SkuText is not null && q.SkuText.Length <= 200 &&
        Yfn.Workbench.Api.Infrastructure.Currency.Valid(q.DisplayCurrency) &&
        (q.Sort is null || q.Sort.Direction is "asc" or "desc");
    public static Dictionary<string, decimal?> AdNumbers(Dictionary<string, object?> row)
    {
        var cost = row.N("cost"); var impressions = row.N("impressions"); var clicks = row.N("clicks");
        var orders = row.N("ad_orders"); var sales = row.N("ad_sales");
        return new() { ["dailyBudget"] = row.N("daily_budget"), ["cost"] = cost, ["impressions"] = impressions,
            ["clicks"] = clicks, ["adOrders"] = orders, ["adSales"] = sales,
            ["ctr"] = Ratio(clicks, impressions), ["cvr"] = Ratio(orders, clicks), ["acos"] = Ratio(cost, sales),
            ["cpc"] = Ratio(cost, clicks), ["cpa"] = Ratio(cost, orders), ["roiOrRoas"] = Ratio(sales, cost) };
    }
    public static decimal? Ratio(decimal? value, decimal? denominator) => value is null || denominator is null or 0 ? null : value / denominator;
    public static Dictionary<string, object> Metrics(Dictionary<string, decimal?> values) => values.ToDictionary(k => k.Key, v => Metric(v.Value));
    public static object Changes(Dictionary<string, decimal?> current, Dictionary<string, decimal?>? previous) =>
        current.ToDictionary(k => k.Key, v => {
            var prior = previous?.GetValueOrDefault(v.Key); var delta = v.Value is not null && prior is not null ? v.Value - prior : null;
            return (object)new { current = Decimal(v.Value), previous = Decimal(prior), baselineState = prior is null ? "missing" : prior == 0 ? "zero" : "present",
                absoluteChange = Decimal(delta), relativeChange = Decimal(Ratio(delta, prior)) };
        });
    public static object State(Dictionary<string, object?> row) => new {
        stateCode = row.S("state"), deliveryStatus = row.S("serving_status"), observedAt = row.GetValueOrDefault("observed_at"),
        source = "published source report", overriddenByParent = false, parentStateCode = (string?)null, parentObservedAt = (string?)null
    };
    public static object Identity(Dictionary<string, object?> row) => new {
        marketId = row.S("market_id"), campaignId = row.S("campaign_id"), name = row.S("campaign_name") ?? row.S("campaign_id"),
        portfolioId = row.S("portfolio_id"), portfolioName = row.S("portfolio_name"), adType = row.S("ad_type"),
        targetingMode = row.S("targeting_type")?.ToLowerInvariant() switch { "1" or "auto" or "automatic" => "automatic", "0" or "manual" => "manual", _ => "unknown" },
        targetingCategory = row.S("category") ?? "unclassified",
        // Layer evidence counts (legacy classify_layer inputs): keyword match kinds and product-targeting targets.
        categoryEvidence = new { exact = Count(row, "n_exact"), phrase = Count(row, "n_phrase"), broad = Count(row, "n_broad"),
            unknown = Count(row, "n_unknown"), target = Count(row, "n_target") },
        currency = row.S("currency") ?? "unknown", shopId = row.S("market_id"),
        siteId = row.S("market_id"), status = State(row),
        // Date of the campaign record that supplied budget, state, type and portfolio (latest on or before the end).
        metadataDate = DateText(row.GetValueOrDefault("metadata_date")),
        shopName = row.S("shop_name"), siteName = row.S("site_name")
    };
    private static string? DateText(object? value) => value switch
    {
        DateOnly date => date.ToString("yyyy-MM-dd"),
        DateTime time => time.ToString("yyyy-MM-dd"),
        _ => null
    };
    private static int Count(Dictionary<string, object?> row, string field) => (int)(row.N(field) ?? 0m);
    public static string KnownSum(string column) => $"CASE WHEN count({column})=count(*) THEN sum({column}) END AS {column}";
}
