using System.Globalization;
using System.Text.Json.Serialization;

namespace Yfn.Workbench.Api.Modules;

// Stable reason codes of the shared anomaly contract (docs/overview-anomalies.md). Only these codes are produced and a
// code is emitted only when it really applies: optional evidence that a rule does not need never adds a code.
public static class AnomalyCodes
{
    public const string MissingSalesDays = "missingSalesDays";
    public const string MissingSalesValues = "missingSalesValues";
    public const string MissingStock = "missingStock";
    public const string UnmappedMarket = "unmappedMarket";
    public const string MissingFx = "missingFx";
    public const string MissingAdDays = "missingAdDays";
    public const string MissingAdValues = "missingAdValues";
    public const string UnverifiedMarketCoverage = "unverifiedMarketCoverage";
}

// The validated request. Every default and bound below is fixed by the shared contract; nothing else is accepted.
public sealed record AnomalyQuery(string Section, string Region, string Asin, string Rule, int Page, int PageSize);

public static class OverviewAnomalyContract
{
    public const int MaxAsinLength = 50;
    public const int MaxPage = 100_000;
    public static readonly string[] Sections = ["turnover", "profit", "advertising"];
    public static readonly string[] Regions = ["all", "UK", "EU"];
    public static readonly int[] PageSizes = [25, 50, 100];
    private static readonly string[] TurnoverRules = ["slowStock", "noSales4d", "lowStock"];
    private static readonly string[] ProfitRules = ["netLoss", "lowNetMargin", "marginDrop"];
    private static readonly string[] AdvertisingRules = ["clicksNoOrders", "lowCvr", "highCpa", "highTacos", "zeroOrderWatch"];

    // Rule order is also the deterministic row priority of the contract.
    public static string[] Rules(string section) => section switch
    {
        "profit" => ProfitRules,
        "advertising" => AdvertisingRules,
        _ => TurnoverRules
    };

    // Regional money is expressed in the region currency; campaign money stays in the campaign's original currency.
    public static string CurrencyOf(string region) => region == "UK" ? "GBP" : "EUR";

    public static bool TryCreate(string? section, string? region, string? asin, string? rule, string? page, string? pageSize,
        out AnomalyQuery query, out string detail)
    {
        query = new AnomalyQuery("turnover", "all", "", "all", 1, 50);
        detail = "";
        var rawSection = string.IsNullOrWhiteSpace(section) ? "turnover" : section.Trim().ToLowerInvariant();
        if (!Sections.Contains(rawSection, StringComparer.Ordinal))
        {
            detail = "section must be one of: turnover, profit, advertising";
            return false;
        }

        var rawRegion = string.IsNullOrWhiteSpace(region) ? "all" : region.Trim();
        var canonicalRegion = Regions.FirstOrDefault(candidate => string.Equals(candidate, rawRegion, StringComparison.OrdinalIgnoreCase));
        if (canonicalRegion is null)
        {
            detail = "region must be one of: all, UK, EU";
            return false;
        }

        var rawAsin = string.IsNullOrWhiteSpace(asin) ? "" : asin.Trim().ToUpperInvariant();
        if (rawAsin.Length > MaxAsinLength)
        {
            detail = $"asin must be at most {MaxAsinLength} characters";
            return false;
        }

        var rawRule = string.IsNullOrWhiteSpace(rule) ? "all" : rule.Trim();
        var canonicalRule = rawRule == "all"
            ? "all"
            : Rules(rawSection).FirstOrDefault(code => string.Equals(code, rawRule, StringComparison.OrdinalIgnoreCase));
        if (canonicalRule is null)
        {
            detail = $"rule must be all or one applicable {rawSection} rule: {string.Join(", ", Rules(rawSection))}";
            return false;
        }

        var parsedPage = 1;
        if (!string.IsNullOrWhiteSpace(page) && (!int.TryParse(page.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedPage)
            || parsedPage < 1 || parsedPage > MaxPage))
        {
            detail = $"page must be an integer between 1 and {MaxPage}";
            return false;
        }

        var parsedPageSize = 50;
        if (!string.IsNullOrWhiteSpace(pageSize) && (!int.TryParse(pageSize.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedPageSize)
            || !PageSizes.Contains(parsedPageSize)))
        {
            detail = $"pageSize must be one of: {string.Join(", ", PageSizes)}";
            return false;
        }

        query = new AnomalyQuery(rawSection, canonicalRegion, rawAsin, canonicalRule, parsedPage, parsedPageSize);
        return true;
    }
}

public static class AnomalyText
{
    public static string? Decimal(decimal? value) => value?.ToString(CultureInfo.InvariantCulture);
    public static string Date(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}

// The rolling windows of the contract: Asia/Shanghai yesterday ends both windows, and the preceding seven days are the
// margin comparison baseline. Nothing here depends on the old Overview query.
public sealed record AnomalyPeriod(DateOnly EndDate, DateOnly D7Start, DateOnly D7End, DateOnly D14Start, DateOnly D14End,
    DateOnly PreviousStart, DateOnly PreviousEnd)
{
    public static AnomalyPeriod Ending(DateOnly endDate) => new(endDate,
        endDate.AddDays(-6), endDate, endDate.AddDays(-13), endDate, endDate.AddDays(-13), endDate.AddDays(-7));

    public (DateOnly Start, DateOnly End) Window(int periodDays) =>
        periodDays == 7 ? (D7Start, D7End) : (D14Start, D14End);
}

// ---- response DTOs: every key is always present, unknown values are explicit nulls, money is a decimal string ----

public sealed record AnomalyQueryEcho(
    [property: JsonPropertyName("section")] string Section,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("asin")] string Asin,
    [property: JsonPropertyName("rule")] string Rule,
    [property: JsonPropertyName("page")] int Page,
    [property: JsonPropertyName("pageSize")] int PageSize);

public sealed record AnomalyWindowDto(
    [property: JsonPropertyName("start")] string Start,
    [property: JsonPropertyName("end")] string End);

public sealed record AnomalyWindowsDto(
    [property: JsonPropertyName("d7")] AnomalyWindowDto D7,
    [property: JsonPropertyName("d14")] AnomalyWindowDto D14);

public sealed record AnomalyQualityDto(
    [property: JsonPropertyName("assessedCount")] int AssessedCount,
    [property: JsonPropertyName("unassessableCount")] int UnassessableCount,
    [property: JsonPropertyName("reasons")] IReadOnlyList<string> Reasons);

// One product of a campaign window: exactly one entry per ASIN of `campaign.asins`, in that same stable order. The image
// and title are the stored listing values of the exact source account + marketplace + ASIN pair; anything else is null.
public sealed record AnomalyCampaignProductDto(
    [property: JsonPropertyName("asin")] string Asin,
    [property: JsonPropertyName("imageUrl")] string? ImageUrl,
    [property: JsonPropertyName("title")] string? Title);

public sealed record AnomalyCampaignDto(
    [property: JsonPropertyName("marketId")] string MarketId,
    [property: JsonPropertyName("campaignId")] string CampaignId,
    [property: JsonPropertyName("adType")] string AdType,
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("asins")] IReadOnlyList<string> Asins,
    // Additive display labels resolved by the exact source account + marketplace pair of mart.shops. They are nullable
    // so an old runtime or an unmapped marketplace never shows a guessed identity.
    [property: JsonPropertyName("shopName")] string? ShopName,
    [property: JsonPropertyName("siteCode")] string? SiteCode,
    [property: JsonPropertyName("siteName")] string? SiteName,
    [property: JsonPropertyName("marketName")] string? MarketName,
    // Additive product display evidence of this window; entries and their order always match `asins` one to one.
    [property: JsonPropertyName("products")] IReadOnlyList<AnomalyCampaignProductDto> Products);

public sealed record AnomalyMetricsDto(
    [property: JsonPropertyName("impressions")] string? Impressions,
    [property: JsonPropertyName("clicks")] string? Clicks,
    [property: JsonPropertyName("ctr")] string? Ctr,
    [property: JsonPropertyName("adOrders")] string? AdOrders,
    [property: JsonPropertyName("cvr")] string? Cvr,
    [property: JsonPropertyName("adSpend")] string? AdSpend,
    [property: JsonPropertyName("cpa")] string? Cpa,
    [property: JsonPropertyName("sales")] string? Sales,
    [property: JsonPropertyName("netProfit")] string? NetProfit,
    [property: JsonPropertyName("netMargin")] string? NetMargin,
    [property: JsonPropertyName("tacos")] string? Tacos);

public sealed record AnomalyDailySaleDto(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("units")] string? Units);

public sealed record AnomalyCoverageDto(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("missingDates")] IReadOnlyList<string> MissingDates,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

// Additive per-triggered-rule proof: the exact operands and window that made the rule match, so a confirmed alert is
// never contradicted by older dates its own proof does not need. `row.coverage` stays the broader metrics evidence.
public sealed record AnomalyRuleCoverageDto(
    [property: JsonPropertyName("ruleCode")] string RuleCode,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("missingDates")] IReadOnlyList<string> MissingDates,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record AnomalyRow(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("sourceAccount")] string SourceAccount,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("asin")] string? Asin,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("imageUrl")] string? ImageUrl,
    [property: JsonPropertyName("campaign")] AnomalyCampaignDto? Campaign,
    [property: JsonPropertyName("ruleCodes")] IReadOnlyList<string> RuleCodes,
    [property: JsonPropertyName("periodDays")] int? PeriodDays,
    [property: JsonPropertyName("currency")] string? Currency,
    [property: JsonPropertyName("available")] string? Available,
    [property: JsonPropertyName("weightedDailyUnits")] string? WeightedDailyUnits,
    [property: JsonPropertyName("sellableDays")] string? SellableDays,
    [property: JsonPropertyName("sellableDaysState")] string SellableDaysState,
    [property: JsonPropertyName("zeroSalesDays")] int? ZeroSalesDays,
    [property: JsonPropertyName("dailySales")] IReadOnlyList<AnomalyDailySaleDto> DailySales,
    [property: JsonPropertyName("metrics")] AnomalyMetricsDto Metrics,
    [property: JsonPropertyName("previousNetMargin")] string? PreviousNetMargin,
    [property: JsonPropertyName("coverage")] AnomalyCoverageDto Coverage,
    [property: JsonPropertyName("ruleCoverage")] IReadOnlyList<AnomalyRuleCoverageDto> RuleCoverage);

public sealed record AnomalyResponse(
    [property: JsonPropertyName("queryEcho")] AnomalyQueryEcho QueryEcho,
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("endDate")] string EndDate,
    [property: JsonPropertyName("stockAsOf")] string? StockAsOf,
    [property: JsonPropertyName("windows")] AnomalyWindowsDto Windows,
    [property: JsonPropertyName("total")] int Total,
    [property: JsonPropertyName("ruleMatchCounts")] IReadOnlyDictionary<string, int> RuleMatchCounts,
    [property: JsonPropertyName("completeness")] string Completeness,
    [property: JsonPropertyName("quality")] AnomalyQualityDto Quality,
    [property: JsonPropertyName("warnings")] IReadOnlyList<string> Warnings,
    [property: JsonPropertyName("rows")] IReadOnlyList<AnomalyRow> Rows);
