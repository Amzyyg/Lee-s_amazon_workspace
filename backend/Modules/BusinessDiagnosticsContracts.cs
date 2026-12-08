using System.Globalization;
using System.Text.Json.Serialization;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// Stable reason codes of the business diagnostic contract (docs/business-diagnostics.md). A code is emitted only when it
// really applies, and an unsupported factor always carries its code instead of being silently dropped.
public static class BdCodes
{
    public const string InvalidQuery = "invalidQuery";
    public const string NotFound = "notFound";
    public const string Unavailable = "unavailable";

    public const string MissingSalesDays = "missingSalesDays";
    public const string MissingSalesValues = "missingSalesValues";
    public const string MissingFx = "missingFx";
    public const string MissingAdDays = "missingAdDays";
    public const string MissingAdValues = "missingAdValues";
    public const string MixedCurrencyOriginal = "mixedCurrencyOriginal";
    public const string MissingStock = "missingStock";
    public const string UnmappedRegion = "unmappedRegion";
    public const string AmbiguousRegion = "ambiguousRegion";
    public const string PublicationNotVerified = "publicationNotVerified";
    public const string NoPublishedScope = "noPublishedScope";
    public const string NoGroundedBreakevenAcos = "noGroundedBreakevenAcos";
    public const string NetProfitInclusionUnconfirmed = "netProfitInclusionUnconfirmed";
    public const string CogsNotTyped = "cogsNotTyped";
    public const string MixedAsinGroup = "mixedAsinGroup";
    public const string SharedGroupSpendNotAllocated = "sharedGroupSpendNotAllocated";
    public const string ReportsNotAdditive = "reportsNotAdditive";
    public const string InsufficientSample = "insufficientSample";
    public const string SegmentNotComparable = "segmentNotComparable";
    public const string CoverageIncomplete = "coverageIncomplete";
    public const string ProvisionalAttribution = "provisionalAttribution";
    public const string CohortTruncated = "cohortTruncated";
    public const string RowCap = "adRowCap";
    public const string AsinNotInScope = "asinNotInScope";
}

// Evidence states of one diagnostic finding: a confirmed contribution is proven by the listed operands of the listed
// window, a suspicion needs supporting evidence that the contract cannot fully own (shared ad groups, maturing
// attribution), and insufficient means the factor could not be assessed at all.
public static class BdEvidence
{
    public const string Confirmed = "confirmedContribution";
    public const string Suspected = "suspected";
    public const string Insufficient = "insufficient";
}

public static class BdSeverity
{
    public const string Critical = "critical";
    public const string High = "high";
    public const string Medium = "medium";
    public const string Low = "low";
    public const string Info = "info";
    public static int Rank(string severity) => severity switch
    {
        Critical => 5, High => 4, Medium => 3, Low => 2, _ => 1
    };
}

public static class BdSegments
{
    public const string Recent7 = "recent7";
    public const string Previous7 = "previous7";
    public const string Earlier16 = "earlier16";
    public static readonly string[] All = [Recent7, Previous7, Earlier16];
}

public static class BdTrendClass
{
    public const string PersistentPoor = "persistentPoor";
    public const string RecentDeterioration = "recentDeterioration";
    public const string Recovering = "recovering";
    public const string Stable = "stable";
    public const string Insufficient = "insufficient";
}

// The four drill levels of the advertising endpoint. `campaign` is the entry level; every deeper level needs the full
// parent identity, and the grain of each report is never added to another grain.
public static class BdLevels
{
    public const string Campaign = "campaign";
    public const string AdGroup = "adGroup";
    public const string Target = "target";
    public const string SearchTerm = "searchTerm";
    public static readonly string[] All = [Campaign, AdGroup, Target, SearchTerm];
    public static int Depth(string level) => level switch
    {
        AdGroup => 1, Target => 2, SearchTerm => 3, _ => 0
    };
}

public static class BdFamilies
{
    public const string All = "all";
    public const string Keyword = "keyword";
    public const string ProductTarget = "productTarget";
    public static readonly string[] Allowed = [All, Keyword, ProductTarget];
}

// The four window states of one coverage block. `noRecord` is a window whose report publication is verified complete
// while the object itself has no published row at all: an absent object, never a missing report day and never a zero.
public static class BdCoverageState
{
    public const string Complete = "complete";
    public const string Partial = "partial";
    public const string Unavailable = "unavailable";
    public const string NoRecord = "noRecord";
}

// The exact published report interfaces (collectors/raw_contracts.json) behind each drill level. The ad type is part of
// the selection: SP uses 040/042/051/043/052/053, SB 035/048/037/050 and SD 038/039, so an SP request is never judged by
// a missing SB interface and a family without any published interface for that level is refused instead of guessed.
public static class BdInterfaces
{
    public static readonly string[] CampaignAll = ["040", "035", "038"];
    public static string[] Campaign(string adType) => adType switch
    {
        "SP" => ["040"], "SB" => ["035"], "SD" => ["038"], _ => CampaignAll
    };
    public static string[] Codes(string level, string family, string adType) => level switch
    {
        BdLevels.Campaign => Campaign(adType),
        BdLevels.AdGroup => adType switch { "SP" => ["042"], "SD" => ["039"], "SB" => [], _ => ["042", "039"] },
        BdLevels.Target => family switch
        {
            BdFamilies.Keyword => adType switch { "SP" => ["051"], "SB" => ["048"], "SD" => [], _ => ["051", "048"] },
            BdFamilies.ProductTarget => adType switch { "SP" => ["043"], "SB" => ["037"], "SD" => [], _ => ["043", "037"] },
            _ => adType switch
            {
                "SP" => ["051", "043"], "SB" => ["048", "037"], "SD" => [], _ => ["051", "048", "043", "037"]
            }
        },
        _ => family switch
        {
            BdFamilies.Keyword => adType switch { "SP" => ["052"], "SB" => ["050"], "SD" => [], _ => ["052", "050"] },
            BdFamilies.ProductTarget => adType switch { "SP" => ["053"], "SD" => [], _ => ["053"] },
            _ => adType switch { "SP" => ["052", "053"], "SB" => ["050"], "SD" => [], _ => ["052", "050", "053"] }
        }
    };
}

// The validated request of one route. Every default and bound is fixed here, so no endpoint re-parses a client value.
public sealed record BdRequest(string SourceAccount, string MarketId, DateOnly EndDate, string DisplayCurrency, string Asin,
    string Level, string AdType, string CampaignId, string AdGroupId, string TargetFamily, string TargetId, int Page, int PageSize);

public static class BusinessDiagnosticsContract
{
    public const string TimeZone = "Asia/Shanghai";
    public const string DefaultCurrency = "original";
    public const int MaxIdLength = 128;
    public const int MaxAsinLength = 64;
    public const int MaxPage = 100_000;
    public const int DefaultPageSize = 50;
    public const int MaxPageSize = 200;
    public const int MaxCohort = 2000;
    // Hard read cap of one advertising drill read. A scope that would need more rows is refused with an explicit
    // reason instead of being silently cut, because a truncated level cannot produce a full total or a stable page.
    public const int AdRowLimit = 20000;
    public static bool RowCapExceeded(int returnedRows) => returnedRows > AdRowLimit;
    public const int TopRiskCount = 12;
    public static readonly string[] AdTypes = ["all", "SP", "SB", "SD"];

    // Reuses the shared Asia/Shanghai business date: the last complete day is the day before the current Shanghai day.
    public static DateOnly BusinessDate(DateTime utc) => AdvertisingTermQueries.ShanghaiDate(utc);
    public static DateOnly BusinessDate() => BusinessDate(DateTime.UtcNow);

    public static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    public static string NormalizeAsin(string? asin) => (asin ?? "").Trim().ToUpperInvariant();

    public static bool TryDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact((value ?? "").Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);

    // endDate defaults to yesterday and may never pass the last complete business day. The lower bound only rejects
    // values a DateOnly cannot order meaningfully; an older end date answers with real missing evidence, never zeros.
    public static bool TryEndDate(string? value, DateOnly businessDate, out DateOnly endDate, out string detail)
    {
        detail = "";
        endDate = businessDate.AddDays(-1);
        if (!string.IsNullOrWhiteSpace(value) && !TryDate(value, out endDate))
        {
            detail = "endDate must be a calendar date formatted yyyy-MM-dd";
            return false;
        }
        if (endDate > businessDate.AddDays(-1))
        {
            detail = $"endDate must not be after the last complete business day {businessDate.AddDays(-1):yyyy-MM-dd} (Asia/Shanghai)";
            return false;
        }
        if (endDate.Year < 2000)
        {
            detail = "endDate must not be before 2000-01-01";
            return false;
        }
        return true;
    }

    public static bool TryCommon(string? sourceAccount, string? marketId, string? endDate, string? displayCurrency,
        DateOnly businessDate, out BdRequest request, out string detail)
    {
        request = new BdRequest("", "", businessDate.AddDays(-1), DefaultCurrency, "", BdLevels.Campaign, "all", "", "",
            BdFamilies.All, "", 1, DefaultPageSize);
        detail = "";
        var account = Text(sourceAccount);
        if (account is null || account.Length > MaxIdLength)
        {
            detail = $"sourceAccount is required and must be at most {MaxIdLength} characters";
            return false;
        }
        var market = Text(marketId);
        if (market is null || market.Length > MaxIdLength)
        {
            detail = $"marketId is required and must be at most {MaxIdLength} characters";
            return false;
        }
        if (!TryEndDate(endDate, businessDate, out var end, out detail)) return false;
        var currency = Text(displayCurrency) ?? DefaultCurrency;
        if (!Currency.Valid(currency))
        {
            detail = $"displayCurrency must be one of: {string.Join(", ", Currency.Modes)}";
            return false;
        }
        request = request with { SourceAccount = account, MarketId = market, EndDate = end, DisplayCurrency = currency };
        return true;
    }

    public static bool TryAsin(ref BdRequest request, string? asin, out string detail)
    {
        detail = "";
        var normalized = NormalizeAsin(asin);
        if (normalized.Length == 0 || normalized.Length > MaxAsinLength)
        {
            detail = $"asin is required and must be at most {MaxAsinLength} characters";
            return false;
        }
        request = request with { Asin = normalized };
        return true;
    }

    // The lazy drill validates its own level and every parent identity of that level; a missing parent id is refused
    // instead of being substituted by the first published row.
    public static bool TryAdvertising(ref BdRequest request, string? asin, string? level, string? adType, string? campaignId,
        string? adGroupId, string? targetFamily, string? targetId, string? page, string? pageSize, out string detail)
    {
        detail = "";
        if (!TryAsin(ref request, asin, out detail)) return false;
        var canonicalLevel = BdLevels.All.FirstOrDefault(candidate =>
            string.Equals(candidate, Text(level), StringComparison.OrdinalIgnoreCase));
        if (canonicalLevel is null)
        {
            detail = $"level must be one of: {string.Join(", ", BdLevels.All)}";
            return false;
        }
        var canonicalAdType = AdTypes.FirstOrDefault(candidate =>
            string.Equals(candidate, Text(adType) ?? "all", StringComparison.OrdinalIgnoreCase));
        if (canonicalAdType is null)
        {
            detail = $"adType must be one of: {string.Join(", ", AdTypes)}";
            return false;
        }
        var campaign = Text(campaignId) ?? "";
        var group = Text(adGroupId) ?? "";
        if (campaign.Length > MaxIdLength || group.Length > MaxIdLength || (Text(targetId)?.Length ?? 0) > MaxIdLength)
        {
            detail = $"campaignId, adGroupId and targetId must be at most {MaxIdLength} characters";
            return false;
        }
        var family = BdFamilies.Allowed.FirstOrDefault(candidate =>
            string.Equals(candidate, Text(targetFamily) ?? BdFamilies.All, StringComparison.OrdinalIgnoreCase));
        if (family is null)
        {
            detail = $"targetFamily must be one of: {string.Join(", ", BdFamilies.Allowed)}";
            return false;
        }
        var depth = BdLevels.Depth(canonicalLevel);
        if (depth >= 1 && campaign.Length == 0)
        {
            detail = $"campaignId is required for level={canonicalLevel}";
            return false;
        }
        if (depth >= 2 && group.Length == 0)
        {
            detail = $"adGroupId is required for level={canonicalLevel}";
            return false;
        }
        // The two term reports carry different identifier spaces: a target family must be selected explicitly before a
        // targetId can narrow anything.
        var target = Text(targetId) ?? "";
        if (target.Length > 0 && family == BdFamilies.All)
        {
            detail = "targetId requires an explicit targetFamily (keyword or productTarget); keyword_id and target_id are different namespaces";
            return false;
        }
        var parsedPage = 1;
        if (!string.IsNullOrWhiteSpace(page) &&
            (!int.TryParse(page.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedPage) || parsedPage < 1 || parsedPage > MaxPage))
        {
            detail = $"page must be an integer between 1 and {MaxPage}";
            return false;
        }
        var parsedPageSize = DefaultPageSize;
        if (!string.IsNullOrWhiteSpace(pageSize) &&
            (!int.TryParse(pageSize.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedPageSize)
             || parsedPageSize < 1 || parsedPageSize > MaxPageSize))
        {
            detail = $"pageSize must be an integer between 1 and {MaxPageSize}";
            return false;
        }
        request = request with
        {
            Level = canonicalLevel, AdType = canonicalAdType, CampaignId = campaign, AdGroupId = group,
            TargetFamily = family, TargetId = target, Page = parsedPage, PageSize = parsedPageSize
        };
        return true;
    }
}

// The windows of the contract. Every performance window ends on the selected endDate; the three disjoint segments
// (7 + 7 + 16 = 30 days) never overlap and are therefore three independent evidences. The advertising term page keeps
// its own older complete-day anchor and is not reused here.
public sealed record BdPeriods(DateOnly EndDate)
{
    public (DateOnly Start, DateOnly End) PreviousDay => (EndDate.AddDays(-1), EndDate.AddDays(-1));
    public (DateOnly Start, DateOnly End) PreviousWeekSameDay => (EndDate.AddDays(-7), EndDate.AddDays(-7));
    public (DateOnly Start, DateOnly End) D7 => (EndDate.AddDays(-6), EndDate);
    public (DateOnly Start, DateOnly End) D14 => (EndDate.AddDays(-13), EndDate);
    public (DateOnly Start, DateOnly End) D30 => (EndDate.AddDays(-29), EndDate);
    public (DateOnly Start, DateOnly End) Recent7 => D7;
    public (DateOnly Start, DateOnly End) Previous7 => (EndDate.AddDays(-13), EndDate.AddDays(-7));
    public (DateOnly Start, DateOnly End) Earlier16 => (EndDate.AddDays(-29), EndDate.AddDays(-14));
    public (DateOnly Start, DateOnly End) Load => D30;
    public int DayCount((DateOnly Start, DateOnly End) window) => window.End.DayNumber - window.Start.DayNumber + 1;
    public IEnumerable<DateOnly> Days((DateOnly Start, DateOnly End) window)
    {
        for (var date = window.Start; date <= window.End; date = date.AddDays(1)) yield return date;
    }
    public (DateOnly Start, DateOnly End) Window(int days) => days switch
    {
        7 => D7, 14 => D14, 30 => D30, _ => D30
    };
    public string SegmentOf(DateOnly date) =>
        date >= Previous7.Item1 && date <= Previous7.Item2 ? BdSegments.Previous7
        : date >= Earlier16.Item1 && date <= Earlier16.Item2 ? BdSegments.Earlier16
        : BdSegments.Recent7;
    public (DateOnly Start, DateOnly End) SegmentWindow(string segment) => segment switch
    {
        BdSegments.Previous7 => Previous7, BdSegments.Earlier16 => Earlier16, _ => Recent7
    };
    public static BdPeriods Ending(DateOnly endDate) => new(endDate);
}

public static class BdText
{
    public static string? Money(decimal? value) => value?.ToString(CultureInfo.InvariantCulture);
    public static string Date(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    public static string Timestamp(DateTime value) => value.Kind == DateTimeKind.Utc
        ? value.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture)
        : value.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);
    public static string? TimestampOrNull(DateTime? value) => value is { } time ? Timestamp(time) : null;
    public static string Now(DateTime utc) => utc.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
    public static decimal? Ratio(decimal? value, decimal? denominator) =>
        value is { } numerator && denominator is { } divisor && divisor != 0 ? numerator / divisor : null;
    public static string[] Sorted(ISet<string> reasons) => reasons.OrderBy(value => value, StringComparer.Ordinal).ToArray();
    public static string[] Sorted(IEnumerable<string> reasons) =>
        reasons.Distinct(StringComparer.Ordinal).OrderBy(value => value, StringComparer.Ordinal).ToArray();
}

// ---- response DTOs: every key is always present; unknown values are explicit nulls ----

public sealed record BdWindowDto(
    [property: JsonPropertyName("start")] string Start,
    [property: JsonPropertyName("end")] string End,
    [property: JsonPropertyName("days")] int Days);

// `relativeChange` is a decimal fraction (0.05 is five percent), never a percent number. It is defined only when the
// baseline is a known positive value, so a zero or negative net-profit base keeps its absolute delta and no percentage.
public sealed record BdChangeDto(
    [property: JsonPropertyName("current")] string? Current,
    [property: JsonPropertyName("previous")] string? Previous,
    [property: JsonPropertyName("delta")] string? Delta,
    [property: JsonPropertyName("relativeChange")] decimal? RelativeChange,
    [property: JsonPropertyName("baselineState")] string BaselineState,
    [property: JsonPropertyName("deltaState")] string DeltaState)
{
    public static BdChangeDto Of(decimal? current, decimal? previous)
    {
        var delta = current is { } now && previous is { } before ? now - before : (decimal?)null;
        var baseline = previous is null ? "missing" : previous == 0 ? "zero" : previous < 0 ? "negative" : "positive";
        return new BdChangeDto(BdText.Money(current), BdText.Money(previous), BdText.Money(delta),
            baseline == "positive" && delta is { } change ? change / previous!.Value : null,
            baseline, delta is null ? "missing" : "present");
    }
}

public sealed record BdRatiosDto(
    [property: JsonPropertyName("netMargin")] decimal? NetMargin,
    [property: JsonPropertyName("acos")] decimal? Acos,
    [property: JsonPropertyName("adCostOfSales")] decimal? AdCostOfSales,
    [property: JsonPropertyName("ctr")] decimal? Ctr,
    [property: JsonPropertyName("cvr")] decimal? Cvr,
    [property: JsonPropertyName("cpc")] decimal? Cpc,
    [property: JsonPropertyName("cpa")] decimal? Cpa,
    [property: JsonPropertyName("realizedSalesPerUnit")] decimal? RealizedSalesPerUnit,
    [property: JsonPropertyName("netProfitPerUnit")] decimal? NetProfitPerUnit,
    [property: JsonPropertyName("adSpendPerUnit")] decimal? AdSpendPerUnit,
    [property: JsonPropertyName("refundRate")] decimal? RefundRate,
    [property: JsonPropertyName("returnRate")] decimal? ReturnRate);

public sealed record BdCoverageDto(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("expectedDays")] int ExpectedDays,
    [property: JsonPropertyName("presentDays")] int PresentDays,
    [property: JsonPropertyName("missingDates")] IReadOnlyList<string> MissingDates,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

// One window of observed metrics. Money and counts are string decimals; ratios are decimal fractions. `provenance`
// states which published grain produced the numbers so two different ad totals are never read as one.
public sealed record BdMetricsDto(
    [property: JsonPropertyName("units")] string? Units,
    [property: JsonPropertyName("orders")] string? Orders,
    [property: JsonPropertyName("sales")] string? Sales,
    [property: JsonPropertyName("actualSales")] string? ActualSales,
    [property: JsonPropertyName("netProfit")] string? NetProfit,
    [property: JsonPropertyName("adSpend")] string? AdSpend,
    [property: JsonPropertyName("adSales")] string? AdSales,
    [property: JsonPropertyName("clicks")] string? Clicks,
    [property: JsonPropertyName("impressions")] string? Impressions,
    [property: JsonPropertyName("adOrders")] string? AdOrders,
    [property: JsonPropertyName("refunds")] string? Refunds,
    [property: JsonPropertyName("refundAmount")] string? RefundAmount,
    [property: JsonPropertyName("returns")] string? Returns,
    [property: JsonPropertyName("ratios")] BdRatiosDto Ratios,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("provenance")] string Provenance);

public sealed record BdWindowMetricsDto(
    [property: JsonPropertyName("window")] BdWindowDto Window,
    [property: JsonPropertyName("metrics")] BdMetricsDto Metrics);

public sealed record BdWindowsDto(
    [property: JsonPropertyName("yesterday")] BdWindowDto Yesterday,
    [property: JsonPropertyName("previousDay")] BdWindowDto PreviousDay,
    [property: JsonPropertyName("previousWeekSameDay")] BdWindowDto PreviousWeekSameDay,
    [property: JsonPropertyName("d7")] BdWindowDto D7,
    [property: JsonPropertyName("d14")] BdWindowDto D14,
    [property: JsonPropertyName("d30")] BdWindowDto D30,
    [property: JsonPropertyName("recent7")] BdWindowDto Recent7,
    [property: JsonPropertyName("previous7")] BdWindowDto Previous7,
    [property: JsonPropertyName("earlier16")] BdWindowDto Earlier16,
    [property: JsonPropertyName("trend30")] BdWindowDto Trend30,
    [property: JsonPropertyName("adAttributionNote")] string AdAttributionNote);

public sealed record BdComparisonDto(
    [property: JsonPropertyName("baseline")] BdWindowMetricsDto Baseline,
    [property: JsonPropertyName("changes")] IReadOnlyDictionary<string, BdChangeDto> Changes);

public sealed record BdComparisonsDto(
    [property: JsonPropertyName("previousDay")] BdComparisonDto PreviousDay,
    [property: JsonPropertyName("previousWeekSameDay")] BdComparisonDto PreviousWeekSameDay);

public sealed record BdTrendPointDto(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("segment")] string Segment,
    [property: JsonPropertyName("units")] string? Units,
    [property: JsonPropertyName("sales")] string? Sales,
    [property: JsonPropertyName("actualSales")] string? ActualSales,
    [property: JsonPropertyName("netProfit")] string? NetProfit,
    [property: JsonPropertyName("adSpend")] string? AdSpend,
    [property: JsonPropertyName("campaignAdSpend")] string? CampaignAdSpend,
    [property: JsonPropertyName("campaignAdSpendProvenance")] string CampaignAdSpendProvenance,
    [property: JsonPropertyName("adSales")] string? AdSales,
    [property: JsonPropertyName("clicks")] string? Clicks,
    [property: JsonPropertyName("adOrders")] string? AdOrders,
    [property: JsonPropertyName("refundAmount")] string? RefundAmount,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record BdOperandDto(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("value")] string? Value,
    [property: JsonPropertyName("unit")] string Unit);

public sealed record BdActionDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("label")] string Label);

public sealed record BdDrillDto(
    [property: JsonPropertyName("endpoint")] string Endpoint,
    [property: JsonPropertyName("level")] string Level,
    [property: JsonPropertyName("parameters")] IReadOnlyDictionary<string, string?> Parameters);

// One evidence-driven finding. `operands` are the exact numbers of `window` that produced the outcome; `threshold`
// states the fixed rule boundary; `caveat` and `reasons` state what the evidence does NOT support.
public sealed record BdFindingDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("group")] string Group,
    [property: JsonPropertyName("severity")] string Severity,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("detail")] string Detail,
    [property: JsonPropertyName("window")] BdWindowDto Window,
    [property: JsonPropertyName("operands")] IReadOnlyList<BdOperandDto> Operands,
    [property: JsonPropertyName("threshold")] string? Threshold,
    [property: JsonPropertyName("caveat")] string? Caveat,
    [property: JsonPropertyName("action")] BdActionDto? Action,
    [property: JsonPropertyName("drill")] BdDrillDto? Drill,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record BdBridgeConventionDto(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("netProfitIncludesAdSpend")] bool? NetProfitIncludesAdSpend,
    [property: JsonPropertyName("basis")] string Basis,
    [property: JsonPropertyName("caveat")] string Caveat);

public sealed record BdBridgeLineDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("amount")] string? Amount,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("change")] BdChangeDto Change,
    [property: JsonPropertyName("caveat")] string? Caveat);

public sealed record BdUnitEconomicsDto(
    [property: JsonPropertyName("units")] BdChangeDto Units,
    [property: JsonPropertyName("realizedSalesPerUnit")] BdChangeDto RealizedSalesPerUnit,
    [property: JsonPropertyName("netProfitPerUnit")] BdChangeDto NetProfitPerUnit,
    [property: JsonPropertyName("adSpendPerUnit")] BdChangeDto AdSpendPerUnit,
    [property: JsonPropertyName("volumeEffect")] string? VolumeEffect,
    [property: JsonPropertyName("unitEconomicsEffect")] string? UnitEconomicsEffect,
    [property: JsonPropertyName("reconciled")] bool Reconciled,
    [property: JsonPropertyName("interpretation")] string Interpretation,
    [property: JsonPropertyName("caveat")] string Caveat);

public sealed record BdBridgeScenarioDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("adSpendDelta")] string? AdSpendDelta,
    [property: JsonPropertyName("profitChangeBeforeAdMovement")] string? ProfitChangeBeforeAdMovement,
    [property: JsonPropertyName("profitChangeAfterAdMovement")] string? ProfitChangeAfterAdMovement,
    [property: JsonPropertyName("assumption")] string Assumption,
    [property: JsonPropertyName("caveat")] string Caveat);

public sealed record BdBridgeResidualDto(
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("formula")] string Formula,
    [property: JsonPropertyName("amount")] string? Amount,
    [property: JsonPropertyName("alternativeFormula")] string AlternativeFormula,
    [property: JsonPropertyName("alternativeAmount")] string? AlternativeAmount,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("deductionClaimed")] bool DeductionClaimed,
    [property: JsonPropertyName("reason")] string Reason,
    [property: JsonPropertyName("caveat")] string Caveat,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record BdProfitBridgeDto(
    [property: JsonPropertyName("current")] BdWindowDto Current,
    [property: JsonPropertyName("baseline")] BdWindowDto Baseline,
    [property: JsonPropertyName("convention")] BdBridgeConventionDto Convention,
    [property: JsonPropertyName("lines")] IReadOnlyList<BdBridgeLineDto> Lines,
    [property: JsonPropertyName("unitEconomics")] BdUnitEconomicsDto UnitEconomics,
    [property: JsonPropertyName("scenario")] BdBridgeScenarioDto Scenario,
    [property: JsonPropertyName("unallocatedResidual")] BdBridgeResidualDto UnallocatedResidual);

public sealed record BdLinkedAnomalyDto(
    [property: JsonPropertyName("endpoint")] string Endpoint,
    [property: JsonPropertyName("section")] string Section,
    [property: JsonPropertyName("parameters")] IReadOnlyDictionary<string, string?> Parameters,
    [property: JsonPropertyName("reason")] string Reason);

public sealed record BdStockDto(
    [property: JsonPropertyName("region")] string? Region,
    [property: JsonPropertyName("regionState")] string RegionState,
    [property: JsonPropertyName("available")] string? Available,
    [property: JsonPropertyName("availableState")] string AvailableState,
    [property: JsonPropertyName("asOf")] string? AsOf,
    [property: JsonPropertyName("asOfKind")] string AsOfKind,
    [property: JsonPropertyName("dailyUnits3")] string? DailyUnits3,
    [property: JsonPropertyName("dailyUnits7")] string? DailyUnits7,
    [property: JsonPropertyName("dailyUnits14")] string? DailyUnits14,
    [property: JsonPropertyName("weightedDailyUnits")] string? WeightedDailyUnits,
    [property: JsonPropertyName("sellableDays")] string? SellableDays,
    [property: JsonPropertyName("sellableDaysState")] string SellableDaysState,
    [property: JsonPropertyName("units7")] string? Units7,
    [property: JsonPropertyName("units14")] string? Units14,
    [property: JsonPropertyName("units30")] string? Units30,
    [property: JsonPropertyName("lowStock")] bool? LowStock,
    [property: JsonPropertyName("slowStock")] bool? SlowStock,
    [property: JsonPropertyName("noSalesWithStock")] bool? NoSalesWithStock,
    [property: JsonPropertyName("denominatorMarkets")] IReadOnlyList<string> DenominatorMarkets,
    [property: JsonPropertyName("denominatorState")] string DenominatorState,
    [property: JsonPropertyName("definition")] string Definition,
    [property: JsonPropertyName("caveat")] string Caveat,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes,
    [property: JsonPropertyName("linkedAnomaly")] BdLinkedAnomalyDto LinkedAnomaly)
{
    [JsonPropertyName("inbound")] public string? Inbound { get; init; }
    [JsonPropertyName("reserved")] public string? Reserved { get; init; }
    [JsonPropertyName("aging")] public BdAgingDto Aging { get; init; } = BdInventoryAnalysis.UnavailableAging();
}

public sealed record BdAsinIdentityDto(
    [property: JsonPropertyName("sourceAccount")] string SourceAccount,
    [property: JsonPropertyName("marketId")] string MarketId,
    [property: JsonPropertyName("asin")] string Asin,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("imageUrl")] string? ImageUrl,
    [property: JsonPropertyName("imageState")] string ImageState,
    [property: JsonPropertyName("region")] string? Region,
    [property: JsonPropertyName("regionState")] string RegionState,
    [property: JsonPropertyName("shop")] BdShopDto Shop);

public sealed record BdAssociationDto(
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("asinCount")] int AsinCount,
    [property: JsonPropertyName("asins")] IReadOnlyList<string> Asins,
    [property: JsonPropertyName("caveat")] string? Caveat);

public sealed record BdCampaignRootDto(
    [property: JsonPropertyName("campaignId")] string CampaignId,
    [property: JsonPropertyName("adType")] string AdType,
    [property: JsonPropertyName("campaignName")] string? CampaignName,
    [property: JsonPropertyName("currency")] string? Currency,
    [property: JsonPropertyName("association")] BdAssociationDto Association,
    [property: JsonPropertyName("groups")] int? GroupCount,
    [property: JsonPropertyName("spend7")] string? Spend7,
    [property: JsonPropertyName("clicks7")] string? Clicks7,
    [property: JsonPropertyName("adOrders7")] string? AdOrders7,
    [property: JsonPropertyName("impressions7")] string? Impressions7,
    [property: JsonPropertyName("ctr7")] decimal? Ctr7,
    [property: JsonPropertyName("cvr7")] decimal? Cvr7,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("caveat")] string Caveat,
    [property: JsonPropertyName("drill")] BdDrillDto Drill);

public sealed record BdAsinAdvertisingDto(
    [property: JsonPropertyName("asinGrain")] BdWindowMetricsDto? AsinGrain,
    [property: JsonPropertyName("segments")] IReadOnlyDictionary<string, BdWindowMetricsDto> Segments,
    [property: JsonPropertyName("trend")] BdTrendDto Trend,
    [property: JsonPropertyName("campaignRoots")] IReadOnlyList<BdCampaignRootDto> CampaignRoots,
    [property: JsonPropertyName("provenance")] string Provenance,
    [property: JsonPropertyName("caveat")] string Caveat);

public sealed record BdSegmentDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("window")] BdWindowDto Window,
    [property: JsonPropertyName("metrics")] BdMetricsDto Metrics,
    [property: JsonPropertyName("comparable")] bool Comparable,
    [property: JsonPropertyName("poorState")] string PoorState,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record BdTrendDto(
    [property: JsonPropertyName("classification")] string Classification,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("segments")] IReadOnlyList<BdSegmentDto> Segments,
    [property: JsonPropertyName("ratioChanges")] IReadOnlyDictionary<string, BdChangeDto> RatioChanges,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes,
    [property: JsonPropertyName("caveat")] string Caveat);

public sealed record BdAsinPerformanceDto(
    [property: JsonPropertyName("d7")] BdWindowMetricsDto D7,
    [property: JsonPropertyName("d14")] BdWindowMetricsDto D14,
    [property: JsonPropertyName("d30")] BdWindowMetricsDto D30,
    [property: JsonPropertyName("segments")] IReadOnlyDictionary<string, BdWindowMetricsDto> Segments,
    [property: JsonPropertyName("comparisons")] BdComparisonsDto Comparisons);

public sealed record BdRiskCandidateDto(
    [property: JsonPropertyName("asin")] string Asin,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("imageUrl")] string? ImageUrl,
    [property: JsonPropertyName("severity")] string Severity,
    [property: JsonPropertyName("score")] int Score,
    [property: JsonPropertyName("findingCodes")] IReadOnlyList<string> FindingCodes,
    [property: JsonPropertyName("assessed")] bool Assessed,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("netProfit7")] string? NetProfit7,
    [property: JsonPropertyName("netMargin7")] decimal? NetMargin7,
    [property: JsonPropertyName("units7")] string? Units7,
    [property: JsonPropertyName("sales7")] string? Sales7,
    [property: JsonPropertyName("available")] string? Available,
    [property: JsonPropertyName("sellableDays")] string? SellableDays,
    [property: JsonPropertyName("sellableDaysState")] string SellableDaysState,
    [property: JsonPropertyName("clicks7")] string? Clicks7,
    [property: JsonPropertyName("adSpend7")] string? AdSpend7,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes,
    [property: JsonPropertyName("drill")] BdDrillDto Drill);

public sealed record BdIssueGroupDto(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("group")] string Group,
    [property: JsonPropertyName("severity")] string Severity,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("asinCount")] int AsinCount,
    [property: JsonPropertyName("evidenceState")] string EvidenceState,
    [property: JsonPropertyName("caveat")] string? Caveat);

public sealed record BdSummaryDto(
    [property: JsonPropertyName("issueGroups")] IReadOnlyList<BdIssueGroupDto> IssueGroups,
    [property: JsonPropertyName("assessedAsins")] int AssessedAsins,
    [property: JsonPropertyName("unassessableAsins")] int UnassessableAsins,
    [property: JsonPropertyName("spendCaveat")] string SpendCaveat,
    [property: JsonPropertyName("reasonCodes")] IReadOnlyList<string> ReasonCodes);

public sealed record BdRiskRankingDto(
    [property: JsonPropertyName("top")] IReadOnlyList<BdRiskCandidateDto> Top,
    [property: JsonPropertyName("totalAssessed")] int TotalAssessed,
    [property: JsonPropertyName("totalUnassessable")] int TotalUnassessable,
    [property: JsonPropertyName("truncated")] bool Truncated,
    [property: JsonPropertyName("rankingNote")] string RankingNote);

public sealed record BdAdContextDto(
    [property: JsonPropertyName("campaignGrain")] BdWindowMetricsDto? CampaignGrain,
    [property: JsonPropertyName("asinGrain")] BdWindowMetricsDto? AsinGrain,
    [property: JsonPropertyName("note")] string Note);

public sealed record BdAdIdentityDto(
    [property: JsonPropertyName("level")] string Level,
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("sourceAccount")] string SourceAccount,
    [property: JsonPropertyName("marketId")] string MarketId,
    [property: JsonPropertyName("adType")] string AdType,
    [property: JsonPropertyName("campaignId")] string? CampaignId,
    [property: JsonPropertyName("adGroupId")] string? AdGroupId,
    [property: JsonPropertyName("targetFamily")] string? TargetFamily,
    [property: JsonPropertyName("targetId")] string? TargetId,
    [property: JsonPropertyName("keywordId")] string? KeywordId,
    [property: JsonPropertyName("searchTerm")] string? SearchTerm,
    [property: JsonPropertyName("normalizedSearchTerm")] string? NormalizedSearchTerm,
    [property: JsonPropertyName("reportKind")] string? ReportKind,
    [property: JsonPropertyName("currency")] string? Currency);

public sealed record BdAdLabelsDto(
    [property: JsonPropertyName("campaignName")] string? CampaignName,
    [property: JsonPropertyName("adGroupName")] string? AdGroupName,
    [property: JsonPropertyName("targetText")] string? TargetText,
    [property: JsonPropertyName("matchType")] string? MatchType,
    [property: JsonPropertyName("targetingType")] string? TargetingType,
    [property: JsonPropertyName("origin")] string? Origin,
    [property: JsonPropertyName("searchTerm")] string? SearchTerm);

public sealed record BdAdMetricsDto(
    [property: JsonPropertyName("d7")] BdWindowMetricsDto D7,
    [property: JsonPropertyName("d14")] BdWindowMetricsDto D14,
    [property: JsonPropertyName("d30")] BdWindowMetricsDto D30,
    [property: JsonPropertyName("segments")] IReadOnlyDictionary<string, BdWindowMetricsDto> Segments);

public sealed record BdAdChildDto(
    [property: JsonPropertyName("identity")] BdAdIdentityDto Identity,
    [property: JsonPropertyName("labels")] BdAdLabelsDto Labels,
    [property: JsonPropertyName("metrics")] BdAdMetricsDto Metrics,
    [property: JsonPropertyName("trend")] BdTrendDto Trend,
    [property: JsonPropertyName("association")] BdAssociationDto Association,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("drill")] BdDrillDto? Drill);

public sealed record BdAdParentDto(
    [property: JsonPropertyName("level")] string Level,
    [property: JsonPropertyName("identity")] BdAdIdentityDto Identity,
    [property: JsonPropertyName("labels")] BdAdLabelsDto Labels,
    [property: JsonPropertyName("association")] BdAssociationDto Association,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("note")] string Note);

public sealed record BdAdTotalsDto(
    [property: JsonPropertyName("d7")] BdWindowMetricsDto D7,
    [property: JsonPropertyName("d14")] BdWindowMetricsDto D14,
    [property: JsonPropertyName("d30")] BdWindowMetricsDto D30,
    [property: JsonPropertyName("additive")] bool Additive,
    [property: JsonPropertyName("note")] string Note);

public sealed record BdShopDto(
    [property: JsonPropertyName("sourceAccount")] string SourceAccount,
    [property: JsonPropertyName("marketId")] string MarketId,
    [property: JsonPropertyName("label")] string? Label,
    [property: JsonPropertyName("shopName")] string? ShopName,
    [property: JsonPropertyName("marketName")] string? MarketName,
    [property: JsonPropertyName("siteCode")] string? SiteCode,
    [property: JsonPropertyName("countryName")] string? CountryName,
    [property: JsonPropertyName("region")] string? Region,
    [property: JsonPropertyName("regionState")] string RegionState,
    [property: JsonPropertyName("currency")] string? Currency,
    [property: JsonPropertyName("currencyReason")] string? CurrencyReason);

public sealed record BdAiDto(
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("nextVersion")] bool NextVersion,
    [property: JsonPropertyName("available")] bool Available,
    [property: JsonPropertyName("reason")] string Reason,
    [property: JsonPropertyName("reservedCapabilities")] IReadOnlyList<string> ReservedCapabilities);

public sealed record BdSelectionPolicyDto(
    [property: JsonPropertyName("mode")] string Mode,
    [property: JsonPropertyName("multiSelect")] bool MultiSelect,
    [property: JsonPropertyName("mixedScopeSum")] bool MixedScopeSum,
    [property: JsonPropertyName("note")] string Note);

public sealed record BdCurrencyDto(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("modes")] IReadOnlyList<string> Modes,
    [property: JsonPropertyName("default")] string Default,
    [property: JsonPropertyName("rateAsOf")] string? RateAsOf,
    [property: JsonPropertyName("rateSource")] string? RateSource,
    [property: JsonPropertyName("unavailableReason")] string? UnavailableReason);

public sealed record BdSourceDto(
    [property: JsonPropertyName("sales")] string Sales,
    [property: JsonPropertyName("ads")] string Ads,
    [property: JsonPropertyName("stock")] string Stock,
    [property: JsonPropertyName("coverage")] string Coverage,
    [property: JsonPropertyName("shops")] string Shops,
    [property: JsonPropertyName("exchangeRates")] string ExchangeRates);

public sealed record BdPublicationDto(
    [property: JsonPropertyName("salesAsOf")] string? SalesAsOf,
    [property: JsonPropertyName("adsAsOf")] string? AdsAsOf,
    [property: JsonPropertyName("stockAsOf")] string? StockAsOf,
    [property: JsonPropertyName("note")] string Note);

public sealed record BdQueryEcho(
    [property: JsonPropertyName("route")] string Route,
    [property: JsonPropertyName("sourceAccount")] string SourceAccount,
    [property: JsonPropertyName("marketId")] string MarketId,
    [property: JsonPropertyName("shop")] BdShopDto Shop,
    [property: JsonPropertyName("asin")] string? Asin,
    [property: JsonPropertyName("endDate")] string EndDate,
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("displayCurrency")] string DisplayCurrency,
    [property: JsonPropertyName("level")] string? Level,
    [property: JsonPropertyName("adType")] string? AdType,
    [property: JsonPropertyName("campaignId")] string? CampaignId,
    [property: JsonPropertyName("adGroupId")] string? AdGroupId,
    [property: JsonPropertyName("targetFamily")] string? TargetFamily,
    [property: JsonPropertyName("targetId")] string? TargetId,
    [property: JsonPropertyName("page")] int? Page,
    [property: JsonPropertyName("pageSize")] int? PageSize);

public sealed record BdOptionsResponse(
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("timeZone")] string TimeZone,
    [property: JsonPropertyName("defaultEndDate")] string DefaultEndDate,
    [property: JsonPropertyName("lastCompleteDay")] string LastCompleteDay,
    [property: JsonPropertyName("endDateRule")] string EndDateRule,
    [property: JsonPropertyName("selectionPolicy")] BdSelectionPolicyDto SelectionPolicy,
    [property: JsonPropertyName("ai")] BdAiDto Ai,
    [property: JsonPropertyName("currencies")] BdCurrencyDto Currencies,
    [property: JsonPropertyName("shops")] IReadOnlyList<BdShopDto> Shops,
    [property: JsonPropertyName("shopCount")] int ShopCount,
    [property: JsonPropertyName("generatedAt")] string GeneratedAt,
    [property: JsonPropertyName("source")] BdSourceDto Source,
    [property: JsonPropertyName("warnings")] IReadOnlyList<string> Warnings);

public sealed record BdDashboardResponse(
    [property: JsonPropertyName("queryEcho")] BdQueryEcho QueryEcho,
    [property: JsonPropertyName("generatedAt")] string GeneratedAt,
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("endDate")] string EndDate,
    [property: JsonPropertyName("source")] BdSourceDto Source,
    [property: JsonPropertyName("publication")] BdPublicationDto Publication,
    [property: JsonPropertyName("windows")] BdWindowsDto Windows,
    [property: JsonPropertyName("yesterday")] BdWindowMetricsDto Yesterday,
    [property: JsonPropertyName("comparisons")] BdComparisonsDto Comparisons,
    [property: JsonPropertyName("trend30")] IReadOnlyList<BdTrendPointDto> Trend30,
    [property: JsonPropertyName("adContext")] BdAdContextDto AdContext,
    [property: JsonPropertyName("profitBridge")] BdProfitBridgeDto ProfitBridge,
    [property: JsonPropertyName("summary")] BdSummaryDto Summary,
    [property: JsonPropertyName("risks")] BdRiskRankingDto Risks,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("completeness")] string Completeness,
    [property: JsonPropertyName("conversion")] object Conversion,
    [property: JsonPropertyName("warnings")] IReadOnlyList<string> Warnings,
    [property: JsonPropertyName("ai")] BdAiDto Ai);

public sealed record BdAsinResponse(
    [property: JsonPropertyName("queryEcho")] BdQueryEcho QueryEcho,
    [property: JsonPropertyName("generatedAt")] string GeneratedAt,
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("endDate")] string EndDate,
    [property: JsonPropertyName("source")] BdSourceDto Source,
    [property: JsonPropertyName("publication")] BdPublicationDto Publication,
    [property: JsonPropertyName("identity")] BdAsinIdentityDto Identity,
    [property: JsonPropertyName("windows")] BdWindowsDto Windows,
    [property: JsonPropertyName("trend30")] IReadOnlyList<BdTrendPointDto> Trend30,
    [property: JsonPropertyName("performance")] BdAsinPerformanceDto Performance,
    [property: JsonPropertyName("findings")] IReadOnlyList<BdFindingDto> Findings,
    [property: JsonPropertyName("profitBridge")] BdProfitBridgeDto ProfitBridge,
    [property: JsonPropertyName("stock")] BdStockDto Stock,
    [property: JsonPropertyName("advertising")] BdAsinAdvertisingDto Advertising,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("completeness")] string Completeness,
    [property: JsonPropertyName("conversion")] object Conversion,
    [property: JsonPropertyName("warnings")] IReadOnlyList<string> Warnings,
    [property: JsonPropertyName("ai")] BdAiDto Ai,
    [property: JsonPropertyName("profitDiagnosis")] BdProfitDiagnosisDto? ProfitDiagnosis = null);

public sealed record BdAdvertisingResponse(
    [property: JsonPropertyName("queryEcho")] BdQueryEcho QueryEcho,
    [property: JsonPropertyName("generatedAt")] string GeneratedAt,
    [property: JsonPropertyName("businessDate")] string BusinessDate,
    [property: JsonPropertyName("endDate")] string EndDate,
    [property: JsonPropertyName("source")] BdSourceDto Source,
    [property: JsonPropertyName("publication")] BdPublicationDto Publication,
    [property: JsonPropertyName("parent")] BdAdParentDto Parent,
    [property: JsonPropertyName("children")] IReadOnlyList<BdAdChildDto> Children,
    [property: JsonPropertyName("page")] int Page,
    [property: JsonPropertyName("pageSize")] int PageSize,
    [property: JsonPropertyName("total")] int Total,
    [property: JsonPropertyName("count")] int Count,
    [property: JsonPropertyName("totals")] BdAdTotalsDto Totals,
    [property: JsonPropertyName("coverage")] BdCoverageDto Coverage,
    [property: JsonPropertyName("completeness")] string Completeness,
    [property: JsonPropertyName("conversion")] object Conversion,
    [property: JsonPropertyName("warnings")] IReadOnlyList<string> Warnings,
    [property: JsonPropertyName("ai")] BdAiDto Ai);

// Shared text constants. They are part of the response contract, so a client never has to guess a caveat wording.
public static class BdNotes
{
    public const string AdAttribution =
        "All 7/14/30-day windows end on the selected endDate (never silently shifted back two days); the most recent days of ad attribution may still be maturing, so recent-7 advertising results are treated as provisional evidence.";
    public const string StockCurrentOnly =
        "Stock is a current regional snapshot (latest published api_107 batch), not the stock of a historical day; the historical sales endDate and the inventory timestamp are two different things.";
    public const string StockDenominator =
        "Sellable days divide the current regional stock by the demand of every actually mapped marketplace of the same source account and inventory region (UK independent, EU shared), not by the selected shop's demand alone. When that regional denominator cannot be built safely the stock stays explicitly unassessable instead of inventing days.";
    public const string NetProfitInclusion =
        "User-confirmed business convention: net_profit is final profit after ALL expenses, including advertising and refunds. Adding back the same ASIN advertising expense is accounting only, not a forecast of profit after stopping ads. Never deduct an expense twice.";
    public const string CogsNotTyped =
        "COGS, platform fees and other expense components are not individually typed in this mart. The residual salesDelta - adSpendDelta - netProfitDelta is their combined net movement, not a measured fee breakdown or causal attribution.";
    public const string ReportsNotAdditive =
        "campaign/adGroup/target/searchTerm are separate report grains and are never added across levels. Spend of a multi-ASIN ad group or of its search terms is shared context and is never allocated to a single ASIN.";
    public const string RefundSupporting =
        "Refund and return figures are supporting observations only and are never deducted a second time as an expense.";
    public const string AiPending =
        "V1 has no model integration: no model or provider call is made and no model-setting CRUD exists. Only the evidence-oriented ai placeholder and evidence contract are reserved for the next version.";
    public const string NoHighAcosThreshold =
        "No published campaign objective or break-even ACoS threshold is grounded, so only the ACoS ratio and its changes are returned; no guessed 30% default is applied.";
    public static readonly BdAiDto Ai = new("pending", true, false, AiPending,
        ["evidence.explain", "evidence.nextAction", "evidence.drillSuggestion"]);
}
