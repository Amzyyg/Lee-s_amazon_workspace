using System.Text;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;
using static Yfn.Workbench.Api.Modules.AdvertisingDetailQueries;
using static Yfn.Workbench.Api.Modules.TermAggregates;
using static Yfn.Workbench.Api.Modules.AdvertisingQueries;
using static Yfn.Workbench.Api.Modules.AdvertisingTermQueries;

namespace Yfn.Workbench.Api.Modules;

// Legacy-parity advertising workflow endpoints used by the rebuilt campaign-centered UI
// (frontend/API_REQUESTS.md sections 3, 4, 5, 6, 7, 8). Every number is computed from published source facts and
// report grains are never mixed: product facts back ad groups, keyword + product-target facts back targets,
// placements stand alone, search terms keep their own two sources.
// Legacy evidence: reference/legacy/backend/detail.py, delivery.py, keyword_global.py, search_terms.py.
//
// Known projection gap, reported to the parent and never substituted: core.reporting_ad_daily has no placement
// bid-adjustment column, so `bidAdjustment` is returned as {text:null, raw:null} instead of an invented value.
public static partial class AdvertisingWorkflowQueries
{
    private static readonly string[] SectionAdTypes = ["SP", "SD", "SB"];
    private static readonly string[] Categories = ["automatic", "broad", "phrase", "exact", "mixed", "unclassified"];
    private static readonly string[] ReportNames = ["adGroups", "targets", "searchTerms", "placements"];
    private static readonly string[] WindowIds = ["selected", "d7", "d14", "d30"];
    private static readonly string[] WindowMetricFields = ["clicks", "cost", "adSales", "adOrders", "cvr"];
    private static readonly string[] ReportMetricFields =
        ["impressions", "clicks", "ctr", "cost", "cpc", "adSales", "acos", "adOrders", "cvr", "cpa", "roiOrRoas"];
    private static readonly int[] ReportPageSizes = [25, 50, 100];
    private static readonly string[] GlobalModes = ["keyword", "campaignTerms", "campaignKeywords"];
    // Legacy MATCH_RANK: the fixed order of the match kinds (never the localized label).
    private static readonly string[] MatchRank = ["auto", "broad", "phrase", "exact", "product", "mixed", "unknown"];

    internal static readonly string[] AdGroupKinds = ["product"];
    internal static readonly string[] TargetKinds = ["keyword", "target"];
    internal static readonly string[] SearchTermKinds = ["search_keyword", "search_target"];
    internal static readonly string[] PlacementKinds = ["placement"];
    private static readonly string[] TermReportNotes =
    [
        "Search terms read the keyword search-term report and the automatic/product-target search-term report separately; their source coverage dates may differ.",
        "State combines the latest collected campaign, ad-group/product and keyword serving evidence up to the business today; unknown does not imply enabled.",
        "Target, bid and match values are historical snapshots of the published report, not live configuration."
    ];
    private static readonly string[] AdGroupReportNotes =
    [
        "Ad group performance is aggregated from product reports.",
        "State uses the latest collected campaign and ad-group product serving evidence up to the business today; unknown does not imply enabled.",
        "The projection has no ad-group default bid, so no bid is reported for ad groups."
    ];
    private static readonly string[] TargetReportNotes =
    [
        "Targets combine the keyword report and the automatic/product-target report; a keyword ID and a target ID are different namespaces and are never merged.",
        "Paused or archived parent evidence takes precedence over a child's live signal; unknown does not imply enabled.",
        "Target text and match label are decoded from the recorded expression fields of the source row; bid values are historical snapshots."
    ];
    private static readonly string[] PlacementReportNotes =
    [
        "Placements are their own report and are never added to campaign or product metrics.",
        "The bid adjustment is the recorded published value and its recorded name; no unit is inferred."
    ];

    public static void MapAdvertisingWorkflowQueries(this WebApplication app)
    {
        app.MapPost("/api/ads/campaigns/sections/query", Sections);
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/searchTerms/windows", TermWindows);
        app.MapPost("/api/ads/campaigns/{marketId}/{campaignId}/cumulative-comparison/query", CumulativeComparison);
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/global", Global);
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/keyword-picks", KeywordPicks);
    }

    // ---------------------------------------------------------------- shared helpers

    internal static DateOnly BusinessToday() => ShanghaiToday();
    internal static string? IsoDate(object? value) => value is DateOnly date ? date.ToString("yyyy-MM-dd") : null;
    internal static string? IsoTimestamp(object? value) => value is DateTime time ? time.ToString("O") : null;

    internal static Dictionary<string, object> MetricMap(decimal? impressions, decimal? clicks, decimal? cost,
        decimal? adSales, decimal? adOrders) => Metrics(AdNumbers(new Dictionary<string, object?>
        {
            ["impressions"] = impressions, ["clicks"] = clicks, ["cost"] = cost, ["ad_sales"] = adSales, ["ad_orders"] = adOrders
        }));
    // Additive-only map used by the same-word aggregate spellings and groups.
    internal static Dictionary<string, object> AdditiveMap(decimal? impressions, decimal? clicks, decimal? cost,
        decimal? adSales, decimal? adOrders) => new(StringComparer.Ordinal)
    {
        ["impressions"] = Metric(impressions), ["clicks"] = Metric(clicks), ["cost"] = Metric(cost),
        ["adSales"] = Metric(adSales), ["adOrders"] = Metric(adOrders)
    };
    internal static Dictionary<string, object> WindowMetricMap(decimal? clicks, decimal? cost, decimal? adSales,
        decimal? adOrders, decimal? cvr) => new(StringComparer.Ordinal)
    {
        ["clicks"] = Metric(clicks), ["cost"] = Metric(cost), ["adSales"] = Metric(adSales),
        ["adOrders"] = Metric(adOrders), ["cvr"] = Metric(cvr)
    };

    internal static Dictionary<string, decimal?> TermNumbers(IEnumerable<Dictionary<string, object?>> rows)
    {
        var list = rows as IList<Dictionary<string, object?>> ?? rows.ToList();
        return AdNumbers(new Dictionary<string, object?>
        {
            ["impressions"] = TermAggregates.Sum(list.Select(r => r.N("impressions"))),
            ["clicks"] = TermAggregates.Sum(list.Select(r => r.N("clicks"))),
            ["cost"] = TermAggregates.Sum(list.Select(r => r.N("cost"))),
            ["ad_sales"] = TermAggregates.Sum(list.Select(r => r.N("ad_sales"))),
            ["ad_orders"] = TermAggregates.Sum(list.Select(r => r.N("ad_orders")))
        });
    }

    // Nulls last in both directions, then the stable identity ascending.
    internal static int CompareNumbers(decimal? left, decimal? right, bool descending)
    {
        if (left is null && right is null) return 0;
        if (left is null) return 1;
        if (right is null) return -1;
        return descending ? right.Value.CompareTo(left.Value) : left.Value.CompareTo(right.Value);
    }
    internal static int CompareText(string? left, string? right, bool descending)
    {
        if (left is null && right is null) return 0;
        if (left is null) return 1;
        if (right is null) return -1;
        var cmp = string.Compare(left, right, StringComparison.Ordinal);
        return descending ? -cmp : cmp;
    }
    internal static int Rank(string? matchKind)
    {
        var index = Array.IndexOf(MatchRank, matchKind ?? "unknown");
        return index < 0 ? MatchRank.Length : index;
    }
    internal static string MatchLabel(string? matchType, string matchKind) => matchKind switch
    {
        "exact" => "Exact match",
        "phrase" => "Phrase match",
        "broad" => "Broad match",
        _ => string.IsNullOrWhiteSpace(matchType) ? "Unknown match type" : matchType!
    };
    // describe_target labels (translated legacy source): known automatic kinds keep their label.
    internal static readonly IReadOnlyDictionary<string, string> AutoTargetLabels =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["close-match"] = "Close match", ["queryHighRelMatches"] = "Close match",
            ["loose-match"] = "Loose match", ["queryBroadRelMatches"] = "Loose match",
            ["substitutes"] = "Substitutes", ["asinSubstituteRelated"] = "Substitutes",
            ["complements"] = "Complements", ["asinAccessoryRelated"] = "Complements"
        };

    // ---- legacy describe_target (reference/legacy/backend/detail.py) over the authorized source-detail fields ----

    // Non-empty text that is not a JSON-looking structure.
    internal static string? PlainText(string? raw)
    {
        if (raw is null) return null;
        var value = raw.Trim();
        return value.Length == 0 || value[0] is '[' or '{' ? null : value;
    }

    // Known JSON structure only (object or array); anything else is not structure and yields no items.
    private static List<(string? Kind, string? Value)> ExpressionItems(string? raw)
    {
        var items = new List<(string? Kind, string? Value)>();
        if (string.IsNullOrWhiteSpace(raw)) return items;
        var text = raw.Trim();
        if (text[0] is not ('[' or '{')) return items;
        System.Text.Json.JsonDocument document;
        try { document = System.Text.Json.JsonDocument.Parse(text); }
        catch (System.Text.Json.JsonException) { return items; }
        using (document)
        {
            var root = document.RootElement;
            var elements = root.ValueKind switch
            {
                System.Text.Json.JsonValueKind.Array => root.EnumerateArray().ToArray(),
                System.Text.Json.JsonValueKind.Object => [root],
                _ => []
            };
            foreach (var element in elements)
            {
                if (element.ValueKind != System.Text.Json.JsonValueKind.Object) continue;
                string? kind = element.TryGetProperty("type", out var typeElement) &&
                               typeElement.ValueKind == System.Text.Json.JsonValueKind.String
                    ? typeElement.GetString()
                    : null;
                string? value = null;
                if (element.TryGetProperty("value", out var valueElement))
                {
                    value = valueElement.ValueKind switch
                    {
                        System.Text.Json.JsonValueKind.String => valueElement.GetString(),
                        System.Text.Json.JsonValueKind.Number => valueElement.GetRawText(),
                        _ => null
                    };
                    if (value is { Length: 0 }) value = null;
                }
                items.Add((kind, value));
            }
        }
        return items;
    }

    internal sealed record TargetDescription(string? Text, string? Label);

    // The recorded expression fields are preferred in the legacy order; every original value is preserved as text.
    private static string? FirstExpression(Dictionary<string, object?> row) =>
        row.S("source_expression") ?? row.S("expression");

    internal static TargetDescription DescribeTarget(Dictionary<string, object?> row)
    {
        foreach (var candidate in new[]
                 {
                     row.S("resolved_expression_value"), row.S("expression_value"), row.S("match_type"), row.S("keyword_text")
                 })
        {
            var known = PlainText(candidate);
            if (known is not null && AutoTargetLabels.TryGetValue(known, out var autoLabel))
                return new TargetDescription(autoLabel, "Automatic targeting");
        }
        var items = ExpressionItems(row.S("resolved_expression")).Concat(ExpressionItems(FirstExpression(row))).ToArray();
        foreach (var (kind, _) in items)
            if (kind is not null && AutoTargetLabels.TryGetValue(kind, out var autoLabel))
                return new TargetDescription(autoLabel, "Automatic targeting");
        var values = items.Where(item => !string.IsNullOrEmpty(item.Value)).ToArray();
        if (values.Length > 0)
        {
            var kind = (values[0].Kind ?? "").ToLowerInvariant();
            var label = kind.Contains("category", StringComparison.Ordinal) ? "Category targeting"
                : kind.StartsWith("asin", StringComparison.Ordinal) ? "Product targeting"
                : "Target expression(Raw record)";
            var text = string.Join(", ", values.Select(item => item.Value!).Distinct(StringComparer.Ordinal));
            return new TargetDescription(text, label);
        }
        var plain = new[]
            {
                row.S("resolved_expression_value"), row.S("expression_value"), row.S("resolved_expression"),
                FirstExpression(row)
            }
            .Select(PlainText).FirstOrDefault(value => value is not null);
        var recorded = new[] { row.S("resolved_expression"), FirstExpression(row) }
            .Select(value => value?.Trim()).FirstOrDefault(value => !string.IsNullOrEmpty(value));
        return new TargetDescription(plain ?? recorded, PlainText(row.S("match_type")) ?? "Target expression(Raw record)");
    }

    // label_kind of the legacy source: automatic / product / unknown.
    internal static string LabelKind(string? label)
    {
        if (label == "Automatic targeting") return "auto";
        if (label is "Product targeting" or "Category targeting" or "Target expression(Raw record)") return "product";
        return (label ?? "").ToUpperInvariant().Contains("EXPRESSION") ? "product" : "unknown";
    }

    // record_match_kind: keyword codes 0/1/2; product-target records are classified from the described label.
    internal static string TargetMatchKind(Dictionary<string, object?> row)
    {
        if (Family(row) == "keyword") return TermAggregates.MatchKind(row.S("match_type"));
        return LabelKind(DescribeTarget(row).Label);
    }
    internal static string? TargetText(Dictionary<string, object?> row) => Family(row) == "keyword"
        ? row.S("keyword_text")
        : DescribeTarget(row).Text;
    internal static string? TargetMatchLabel(Dictionary<string, object?> row) => Family(row) == "keyword"
        ? MatchLabel(row.S("match_type"), TermAggregates.MatchKind(row.S("match_type")))
        : DescribeTarget(row).Label;
    internal static string? PlacementName(string? placement) => placement switch
    {
        "Top of Search on-Amazon" => "Top of search",
        "Detail Page on-Amazon" => "Product detail page",
        "Other on-Amazon" => "Other placements",
        _ => placement
    };

    // ---------------------------------------------------------------- coverage and per-source latest dates

    private sealed record CoverageView(string State, object Json, DateTime? AsOf, object[] Sources);

    private static async Task<CoverageView> ReportCoverage(WorkbenchDbContext db, string[] kinds, DateOnly start, DateOnly end,
        string market, string campaign, CancellationToken ct, bool includeLatest = true)
    {
        var codeMap = new Dictionary<string, string[]>
        {
            ["product"] = ["042", "039"], ["keyword"] = ["051", "048"], ["target"] = ["043", "037"],
            ["search_keyword"] = ["052", "050"], ["search_target"] = ["053"], ["placement"] = ["041", "049"]
        };
        var codes = kinds.SelectMany(kind => codeMap[kind]).Distinct().ToArray();
        var input = await Rows(db, """
            SELECT interface_code,business_date,projected_at FROM mart.reporting_coverage
            WHERE interface_code=ANY(@codes) AND business_date BETWEEN @start AND @end AND market_id=@market
            """, new Dictionary<string, object?>
        {
            ["codes"] = codes, ["start"] = start, ["end"] = end, ["market"] = market
        }, ct);
        var complete = input.Where(r => r["projected_at"] is not null)
            .Select(r => (r.S("interface_code"), (DateOnly)r["business_date"]!)).ToHashSet();
        var days = Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(start.AddDays).ToArray();
        var missing = days.Where(day => codes.Any(code => !complete.Contains((code, day))))
            .Select(day => day.ToString("yyyy-MM-dd")).ToArray();
        var latest = includeLatest ? await SourcesLatest(db, kinds, market, campaign, end, ct) : [];
        var state = complete.Count == 0 ? "unavailable" : missing.Length == 0 ? "complete" : "partial";
        return new CoverageView(state, new
        {
            expected = new { start = start.ToString("yyyy-MM-dd"), end = end.ToString("yyyy-MM-dd") },
            coveredDays = days.Length - missing.Length,
            expectedDays = days.Length,
            missingDates = missing,
            sources = latest
        }, input.Select(r => r["projected_at"] as DateTime?).Max(), latest);
    }

    // Latest business date per source on or before the end date; null = that source has no record in the range.
    private static async Task<object[]> SourcesLatest(WorkbenchDbContext db, string[] kinds, string market, string campaign,
        DateOnly end, CancellationToken ct)
    {
        var rows = await Rows(db, """
            SELECT report_kind,max(business_date) AS latest FROM mart.reporting_ad_daily
            WHERE market_id=@market AND campaign_id=@campaign AND report_kind=ANY(@kinds) AND business_date<=@end
            GROUP BY report_kind
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["campaign"] = campaign, ["kinds"] = kinds, ["end"] = end
        }, ct);
        var byKind = rows.ToDictionary(r => r.S("report_kind") ?? "", r => IsoDate(r["latest"]), StringComparer.Ordinal);
        return kinds.Select(kind => (object)new { source = kind, latestDate = byKind.GetValueOrDefault(kind) }).ToArray();
    }

    // ---------------------------------------------------------------- delivery (legacy delivery.py)

    internal sealed record DeliverySignal(string State, string? Reason, object[] Evidence);

    internal sealed class DeliveryLookup
    {
        public Dictionary<string, (string? State, string? Serving, DateOnly? Date, DateTime? Published)> Campaigns { get; } = new(StringComparer.Ordinal);
        public Dictionary<(string Campaign, string Group), List<(string? Serving, DateOnly? Date, DateTime? Published)>> Groups { get; } = new();
        public Dictionary<(string Campaign, string Group, string Target), (string? Serving, DateOnly? Date, DateTime? Published)> Keywords { get; } = new();
    }

    // Latest collected delivery evidence through the business "today" (never the selected end date), batched for the
    // displayed rows only: three bounded queries, no per-row query (legacy attach_delivery).
    internal static async Task<DeliveryLookup> LoadDelivery(WorkbenchDbContext db, string market, string[] campaignIds,
        string[] groupIds, bool includeKeywords, CancellationToken ct)
    {
        var lookup = new DeliveryLookup();
        if (campaignIds.Length == 0) return lookup;
        var today = BusinessToday();
        var campaigns = await Rows(db, """
            WITH ranked AS (
              SELECT campaign_id,state,serving_status,business_date,published_at,
                ROW_NUMBER() OVER (PARTITION BY campaign_id ORDER BY business_date DESC,published_at DESC,row_no DESC) AS rn
              FROM mart.reporting_ad_daily WHERE report_kind='campaign' AND market_id=@market
                AND campaign_id=ANY(@ids) AND business_date<=@today)
            SELECT * FROM ranked WHERE rn=1
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["ids"] = campaignIds, ["today"] = today
        }, ct);
        foreach (var row in campaigns)
            lookup.Campaigns[row.S("campaign_id") ?? ""] = (row.S("state"), row.S("serving_status"),
                row["business_date"] as DateOnly?, row["published_at"] as DateTime?);
        if (groupIds.Length == 0) return lookup;
        var products = await Rows(db, """
            WITH ranked AS (
              SELECT campaign_id,group_id,asin,serving_status,business_date,published_at,
                DENSE_RANK() OVER (PARTITION BY campaign_id,group_id,asin ORDER BY business_date DESC,published_at DESC) AS rn
              FROM mart.reporting_ad_daily WHERE report_kind='product' AND market_id=@market
                AND campaign_id=ANY(@ids) AND group_id=ANY(@groups) AND business_date<=@today)
            SELECT * FROM ranked WHERE rn=1
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["ids"] = campaignIds, ["groups"] = groupIds, ["today"] = today
        }, ct);
        foreach (var row in products)
        {
            var key = (row.S("campaign_id") ?? "", row.S("group_id") ?? "");
            if (!lookup.Groups.TryGetValue(key, out var list)) { list = []; lookup.Groups[key] = list; }
            list.Add((row.S("serving_status"), row["business_date"] as DateOnly?, row["published_at"] as DateTime?));
        }
        if (!includeKeywords) return lookup;
        var keywords = await Rows(db, """
            WITH ranked AS (
              SELECT campaign_id,group_id,keyword_id,keyword_text,serving_status,business_date,published_at,
                ROW_NUMBER() OVER (PARTITION BY campaign_id,group_id,coalesce(nullif(keyword_id,''),keyword_text)
                  ORDER BY business_date DESC,published_at DESC,row_no DESC) AS rn
              FROM mart.reporting_ad_daily WHERE report_kind='keyword' AND market_id=@market
                AND campaign_id=ANY(@ids) AND group_id=ANY(@groups) AND business_date<=@today)
            SELECT * FROM ranked WHERE rn=1
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["ids"] = campaignIds, ["groups"] = groupIds, ["today"] = today
        }, ct);
        foreach (var row in keywords)
            lookup.Keywords[(row.S("campaign_id") ?? "", row.S("group_id") ?? "", row.S("keyword_id") ?? row.S("keyword_text") ?? "")] =
                (row.S("serving_status"), row["business_date"] as DateOnly?, row["published_at"] as DateTime?);
        return lookup;
    }

    // Legacy delivery.resolve: explicit parent stops override a child's LIVE; product-level stops are not group pauses.
    internal static DeliverySignal Resolve(DeliveryLookup lookup, string campaign, string? groupId, string? targetId,
        bool groupOnly, bool keywordRow)
    {
        var evidence = new List<object>();
        var hasCampaign = lookup.Campaigns.TryGetValue(campaign, out var campaignEvidence);
        var campaignState = hasCampaign ? campaignEvidence.State : null;
        var campaignServing = hasCampaign ? campaignEvidence.Serving : null;
        if (hasCampaign)
            evidence.Add(new { level = "campaign", raw = campaignServing, businessDate = IsoDate(campaignEvidence.Date), observedAt = IsoTimestamp(campaignEvidence.Published) });
        var groupProducts = groupId is not null && lookup.Groups.TryGetValue((campaign, groupId), out var products) ? products : [];
        foreach (var product in groupProducts)
            evidence.Add(new { level = "adGroupProduct", raw = product.Serving, businessDate = IsoDate(product.Date), observedAt = IsoTimestamp(product.Published) });
        (string? Serving, DateOnly? Date, DateTime? Published)? keyword = null;
        if (keywordRow && groupId is not null && targetId is not null &&
            lookup.Keywords.TryGetValue((campaign, groupId, targetId), out var keywordEvidence))
        {
            keyword = keywordEvidence;
            evidence.Add(new { level = "keyword", raw = keywordEvidence.Serving, businessDate = IsoDate(keywordEvidence.Date), observedAt = IsoTimestamp(keywordEvidence.Published) });
        }
        var evidenceArray = evidence.ToArray();
        var state = (campaignState ?? "").Trim();
        if (state == "1") return new("paused", "Campaign paused", evidenceArray);
        if (state == "2") return new("archived", "Campaign archived", evidenceArray);
        var codes = new List<string?> { campaignServing };
        codes.AddRange(groupProducts.Select(product => product.Serving));
        if (keyword is not null) codes.Add(keyword.Value.Serving);
        foreach (var code in codes)
        {
            if (code is null || !TermAggregates.Blocked.TryGetValue(code.Trim(), out var blocked)) continue;
            return new(blocked.State, blocked.Reason, evidenceArray);
        }
        var groupLive = groupProducts.Any(product => (product.Serving ?? "").Trim() == "AD_STATUS_LIVE");
        if (state != "0" || (campaignServing ?? "").Trim() != "CAMPAIGN_STATUS_ENABLED")
            return new("unknown", "Insufficient active-campaign evidence or delivery restricted", evidenceArray);
        if (!groupLive) return new("unknown", "No ad-group activation evidence obtained", evidenceArray);
        if (groupOnly) return new("enabled", "Product report contains AD_STATUS_LIVE records", evidenceArray);
        if (keyword is not null && (keyword.Value.Serving ?? "").Trim() == "TARGETING_CLAUSE_STATUS_LIVE")
            return new("enabled", "Campaign, ad group and keyword have enabled evidence", evidenceArray);
        return new("unknown", "No enabled evidence for the target itself", evidenceArray);
    }

    private static object DeliveryJson(DeliverySignal signal) => new { state = signal.State, reason = signal.Reason, evidence = signal.Evidence };

    // ---------------------------------------------------------------- section 3: ad-type sections

    private static Dictionary<string, object?> ShareMap(List<Dictionary<string, object?>> scope, List<Dictionary<string, object?>> rows)
    {
        var totals = Totals(scope);
        var layer = Totals(rows);
        // Cost share needs one currency in the scope; clicks and orders are currency-free quantities.
        var singleCurrency = scope.Select(row => row.S("currency")).Distinct().Count() <= 1;
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["costShare"] = Metric(singleCurrency ? Ratio(layer["cost"], totals["cost"]) : null),
            ["clicksShare"] = Metric(Ratio(layer["clicks"], totals["clicks"])),
            ["ordersShare"] = Metric(Ratio(layer["adOrders"], totals["adOrders"]))
        };
    }

    private static async Task<IResult> Sections(AdsQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!Valid(q)) return Results.BadRequest(new { title = "Invalid advertising query" });
        Dates(q.StartDate, q.EndDate, out var start, out var end);
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var spConnected = q.AdType is "all" or "SP";
        var spQuery = new AdsQuery
        {
            AdType = "SP", CampaignState = q.CampaignState, TargetingMode = q.TargetingMode, Preset = q.Preset,
            StartDate = q.StartDate, EndDate = q.EndDate, ShopIds = q.ShopIds, SiteIds = q.SiteIds,
            CampaignText = q.CampaignText, CampaignIds = q.CampaignIds, PortfolioIds = q.PortfolioIds,
            OwnerIds = q.OwnerIds, AsinText = q.AsinText, SkuText = q.SkuText, ComparisonEnabled = q.ComparisonEnabled
        };
        var scopeRows = spConnected ? await Cohort(db, spQuery, start, end, ct) : [];
        // Legacy campaign_layers: the sections' previous period is the SAME current SP cohort with its metrics summed
        // over the previous window (and the budget as of the previous end date), never a re-filtered campaign set.
        List<Dictionary<string, object?>>? previousRows = null;
        if (spConnected && q.ComparisonEnabled)
        {
            var previousStart = start.AddDays(-(end.DayNumber - start.DayNumber + 1));
            var previousEnd = start.AddDays(-1);
            previousRows = await CohortForMetrics(db, spQuery, end, previousStart, previousEnd, ct);
            await ApplyBudgetsAsOf(db, previousRows, previousEnd, ct);
        }
        // One rate book for the whole payload: the current cohort and its previous window are converted the same way,
        // so each section's figures and its comparison are in one currency.
        var money = await AdCurrency.Create(db, q.DisplayCurrency, scopeRows, previousRows, ct);
        scopeRows = money.Merge(scopeRows);
        if (previousRows is not null) previousRows = money.Merge(previousRows);
        var coverage = await Coverage(db, spQuery, start, end, ct);
        var sections = new List<object>();
        foreach (var adType in SectionAdTypes)
        {
            var connected = adType == "SP" && spConnected;
            var status = connected ? "connected" : q.AdType is "all" || q.AdType == adType ? "notConnected" : "excluded";
            var reason = connected ? null
                : status == "excluded" ? $"The applied ad type filter excludes {adType}"
                : $"No {adType} campaign report is connected or collected";
            var rows = connected ? scopeRows : [];
            var categories = new List<object>();
            if (connected)
                foreach (var category in Categories)
                {
                    var picked = rows.Where(row => row.S("category") == category).ToList();
                    categories.Add(new
                    {
                        category, campaignCount = picked.Count, totals = CurrencyTotals(picked, previousRows),
                        share = ShareMap(rows, picked)
                    });
                }
            sections.Add(new
            {
                adType, status, reason, campaignCount = connected ? rows.Count : 0,
                totals = connected ? CurrencyTotals(rows, previousRows) : Array.Empty<object>(),
                share = connected && rows.Count > 0 ? ShareMap(rows, rows) : null,
                categories
            });
        }
        var response = Envelope(Array.Empty<object>(), 0, 1, 1, q, "mart.reporting_ad_daily", "adTypeSection", coverage.AsOf, coverage.State);
        response["item"] = new
        {
            overall = new { campaignCount = scopeRows.Count, totals = CurrencyTotals(scopeRows, previousRows) },
            sections
        };
        response["coverage"] = coverage.Coverage;
        response["comparison"] = AdvertisingQueries.Comparison(q, start, end);
        response["conversion"] = Currency.Block(q.DisplayCurrency, money.Applied, money.Tracker,
            Currency.Unconverted(q.DisplayCurrency, money.Tracker, money.Converted));
        await tx.CommitAsync(ct);
        return Results.Ok(response);
    }

    // ---------------------------------------------------------------- sections 4/5: detail reports

    internal sealed record ReportScope(string? AdGroupId, string? TargetFamily, string? TargetId);

    private static string[] KindsOf(string report) => report switch
    {
        "adGroups" => AdGroupKinds, "targets" => TargetKinds, "searchTerms" => SearchTermKinds, _ => PlacementKinds
    };
    private static string[] NotesOf(string report) => report switch
    {
        "adGroups" => AdGroupReportNotes, "targets" => TargetReportNotes, "searchTerms" => TermReportNotes, _ => PlacementReportNotes
    };

    // Stable identity of one raw search-term row (legacy search_detail_key) and its word-multiset counterpart.
    internal static string TermIdentityKey(Dictionary<string, object?> row) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join('\u0000', new[]
        {
            row.S("report_kind") ?? "", row.S("market_id") ?? "", row.S("campaign_id") ?? "", row.S("group_id") ?? "",
            Target(row) ?? row.S("keyword_text") ?? row.S("expression") ?? "", row.S("match_type") ?? "", row.S("search_term") ?? ""
        })));
    internal static string TermAggregateKeyOf(Dictionary<string, object?> row) =>
        "agg:" + TermAggregates.AggregateKey(row.S("search_term"), TermIdentityKey(row));

    // Collapse raw facts onto the legacy search-term identity, keeping the selected-period sums and the last metadata.
    internal static List<Dictionary<string, object?>> CollapseTerms(IEnumerable<Dictionary<string, object?>> raw)
    {
        var buckets = new Dictionary<string, List<Dictionary<string, object?>>>(StringComparer.Ordinal);
        foreach (var row in raw)
        {
            var key = TermIdentityKey(row);
            if (!buckets.TryGetValue(key, out var list)) { list = []; buckets[key] = list; }
            list.Add(row);
        }
        var result = new List<Dictionary<string, object?>>();
        foreach (var (key, rows) in buckets)
        {
            var collapsed = new Dictionary<string, object?>(rows[0], StringComparer.Ordinal) { ["st_key"] = key };
            foreach (var field in Additive) collapsed[field] = TermAggregates.Sum(rows.Select(row => row.N(field)));
            collapsed["bid"] = rows.Select(row => row.N("bid")).FirstOrDefault(value => value is not null);
            collapsed["last_seen"] = rows.Max(row => row["last_seen"] as DateOnly?);
            result.Add(collapsed);
        }
        return result;
    }

    private static object DetailTermRow(Dictionary<string, object?> row) => new
    {
        rowKind = "detail",
        rowId = row.S("st_key"),
        stKey = row.S("st_key"),
        searchTerm = row.S("search_term"),
        sourceFamily = Family(row),
        targetId = Target(row),
        targetText = row.S("keyword_text") ?? row.S("expression"),
        matchKind = TargetMatchKind(row),
        matchType = row.S("match_type"),
        matchLabel = TargetMatchLabel(row),
        adGroupId = row.S("group_id"),
        adGroupName = row.S("group_name"),
        metadataDate = IsoDate(row["last_seen"]),
        metrics = MetricMap(row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"), row.N("ad_orders"))
    };

    private static object AggregateTermRow(TermAggregate aggregate) => new
    {
        rowKind = "aggregate",
        rowId = "agg:" + aggregate.Key,
        stKey = "agg:" + aggregate.Key,
        aggregateKey = aggregate.Key,
        displayQuery = aggregate.DisplayQuery,
        matchKind = aggregate.MatchKind,
        recordCount = aggregate.MemberCount,
        sources = aggregate.Sources,
        spellings = aggregate.Spellings.Select(spelling => new
        {
            query = spelling.Query,
            additive = AdditiveMap(spelling.Impressions, spelling.Clicks, spelling.Cost, spelling.AdSales, spelling.AdOrders),
            groups = spelling.Groups.Select(group => new
            {
                adGroupId = group.GroupId, adGroupName = group.GroupName,
                additive = AdditiveMap(group.Impressions, group.Clicks, group.Cost, group.AdSales, group.AdOrders)
            }).ToArray()
        }).ToArray(),
        groups = aggregate.Groups.Select(group => new { adGroupId = group.GroupId, adGroupName = group.GroupName }).ToArray(),
        targets = aggregate.Targets.Select(target => new
        {
            sourceFamily = target.SourceFamily, adGroupId = (string?)null, adGroupName = (string?)null,
            targetId = target.TargetId, text = target.Text, matchType = target.MatchType,
            matchLabel = target.MatchType, matchKind = target.MatchKind
        }).ToArray(),
        metrics = MetricMap(aggregate.Impressions, aggregate.Clicks, aggregate.Cost, aggregate.AdSales, aggregate.AdOrders)
    };

    private static List<Dictionary<string, object?>> GroupRows(List<Dictionary<string, object?>> facts, Func<Dictionary<string, object?>, string> keyOf)
    {
        var buckets = new Dictionary<string, List<Dictionary<string, object?>>>(StringComparer.Ordinal);
        foreach (var row in facts)
        {
            var key = keyOf(row);
            if (!buckets.TryGetValue(key, out var list)) { list = []; buckets[key] = list; }
            list.Add(row);
        }
        var result = new List<Dictionary<string, object?>>();
        foreach (var (key, rows) in buckets)
        {
            var collapsed = new Dictionary<string, object?>(rows[0], StringComparer.Ordinal) { ["row_id"] = key };
            foreach (var field in Additive) collapsed[field] = TermAggregates.Sum(rows.Select(row => row.N(field)));
            collapsed["bid"] = rows.Select(row => row.N("bid")).FirstOrDefault(value => value is not null);
            result.Add(collapsed);
        }
        return result;
    }

    private static object AdGroupRowJson(Dictionary<string, object?> row, DeliveryLookup delivery, string campaign) => new
    {
        rowId = row.S("row_id"),
        adGroupId = row.S("group_id"),
        name = row.S("group_name"),
        delivery = DeliveryJson(Resolve(delivery, campaign, row.S("group_id"), null, true, false)),
        metrics = MetricMap(row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"), row.N("ad_orders"))
    };

    private static object TargetRowJson(Dictionary<string, object?> row, DeliveryLookup delivery, string campaign) => new
    {
        rowId = row.S("row_id"),
        targetFamily = Family(row),
        targetId = Target(row),
        text = TargetText(row),
        matchKind = TargetMatchKind(row),
        matchType = row.S("match_type"),
        matchLabel = TargetMatchLabel(row),
        adGroupId = row.S("group_id"),
        adGroupName = row.S("group_name"),
        bid = Decimal(row.N("bid")),
        delivery = DeliveryJson(Resolve(delivery, campaign, row.S("group_id"), Target(row), false, Family(row) == "keyword")),
        metrics = MetricMap(row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"), row.N("ad_orders"))
    };

    private static object PlacementRowJson(Dictionary<string, object?> row)
    {
        // Both recorded values are preserved exactly as published; the unit is never guessed. The name is the label
        // when the source supplied one, otherwise the recorded adjustment itself.
        var raw = row.S("bid_adjustment");
        var name = row.S("bid_adjustment_name");
        return new
        {
            rowId = row.S("row_id"),
            placement = PlacementName(row.S("placement")),
            bidAdjustment = new { text = name ?? raw, raw },
            metrics = MetricMap(row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"), row.N("ad_orders"))
        };
    }

    // Legacy bid_adjustment sorting: numeric only when the recorded adjustment parses as a number, never coerced.
    private static decimal? BidAdjustmentNumber(Dictionary<string, object?> row) =>
        decimal.TryParse(row.S("bid_adjustment"), System.Globalization.NumberStyles.Number,
            System.Globalization.CultureInfo.InvariantCulture, out var value) ? value : null;

    // Sorts the whole scoped population by the requested field (nulls last, stable tie-break).
    private static List<Dictionary<string, object?>> OrderRows(List<Dictionary<string, object?>> rows,
        Func<Dictionary<string, object?>, Dictionary<string, decimal?>> numbers, Func<Dictionary<string, object?>, string?> text,
        Func<Dictionary<string, object?>, string?> matchKind, Func<Dictionary<string, object?>, string> tie,
        string field, bool descending, string? metricField,
        Func<Dictionary<string, object?>, Dictionary<string, decimal?>>? periodNumbers)
    {
        var decorated = rows.Select(row => new
        {
            Row = row,
            Numbers = numbers(row),
            Text = text(row),
            Rank = Rank(matchKind(row)),
            Period = metricField is null ? (decimal?)null : periodNumbers?.Invoke(row).GetValueOrDefault(metricField),
            Tie = tie(row)
        }).ToList();
        decorated.Sort((left, right) =>
        {
            int cmp;
            if (metricField is not null) cmp = CompareNumbers(left.Period, right.Period, descending);
            else if (field is "text" or "name" or "adGroupName" or "placement" or "targetText")
                cmp = CompareText(left.Text, right.Text, descending);
            else if (field is "matchKind" or "matchType" or "matchLabel")
                cmp = descending ? right.Rank.CompareTo(left.Rank) : left.Rank.CompareTo(right.Rank);
            else cmp = CompareNumbers(left.Numbers.GetValueOrDefault(field), right.Numbers.GetValueOrDefault(field), descending);
            return cmp != 0 ? cmp : string.CompareOrdinal(left.Tie, right.Tie);
        });
        return decorated.Select(item => item.Row).ToList();
    }

    private static bool IsPeriodSort(string report, string field, out string period, out string metric)
    {
        period = "";
        metric = "";
        if (report != "searchTerms" || !field.Contains('.', StringComparison.Ordinal)) return false;
        var parts = field.Split('.', 2);
        if (!WindowIds.Contains(parts[0]) || !WindowMetricFields.Contains(parts[1])) return false;
        period = parts[0];
        metric = parts[1];
        return true;
    }

    private sealed record TermReportData(List<Dictionary<string, object?>> Population, List<object> PageRows,
        Dictionary<string, Dictionary<string, object?>> Cells, Dictionary<string, object?> Totals,
        Dictionary<string, object?> WithRecordCount, List<object> Periods, int PopulationCount, AdCurrency Money);

    // Shared search-term population: scope applied to the raw records BEFORE aggregation, sorting, paging and totals.
    private static async Task<TermReportData> BuildTermReport(WorkbenchDbContext db, string market, string campaign,
        DateOnly start, DateOnly end, ReportScope scope, bool aggregate, string field, bool descending, int page, int pageSize,
        CancellationToken ct, string? displayCurrency = "original", bool includeWindows = true)
    {
        // Money is converted on the records themselves, so the collapsed term rows, the identity counts and the
        // window record counts keep their exact meaning; every sum and ratio is then built from converted operands.
        var converting = displayCurrency is not (null or "original");
        var facts = await Facts(db, SearchTermKinds, start, end, market, campaign, scope.AdGroupId ?? "", scope.TargetId ?? "", "",
            [], [], ct, scope.TargetFamily ?? "", monthly: converting);
        var money = await AdCurrency.Create(db, displayCurrency ?? "original", facts, null, ct);
        facts = money.Scale(facts);
        // Fold the month split back to the source fact grain, so member counts, recordCount and the window record
        // counts below are identical to the unconverted report while the money stays converted.
        facts = money.MergeBy(facts, AdvertisingDetailQueries.FactsIdentity);
        var collapsed = CollapseTerms(facts);
        Func<Dictionary<string, object?>, string> keyOf = aggregate ? TermAggregateKeyOf : row => row.S("st_key") ?? "";
        var identities = collapsed.Select(keyOf).ToHashSet(StringComparer.Ordinal);
        var selectedNumbers = collapsed.GroupBy(keyOf, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => TermNumbers(g), StringComparer.Ordinal);
        var periods = new List<object>
        {
            new { key = "selected", start = start.ToString("yyyy-MM-dd"), end = end.ToString("yyyy-MM-dd"), coverage = (string?)"complete" }
        };
        var windowBuckets = new Dictionary<string, Dictionary<string, Dictionary<string, decimal?>>>(StringComparer.Ordinal);
        var windowCoverage = new Dictionary<string, string>(StringComparer.Ordinal);
        var windowRecords = new Dictionary<string, int>(StringComparer.Ordinal);
        var windowRanges = new Dictionary<string, (DateOnly Start, DateOnly End)>(StringComparer.Ordinal);
        foreach (var windowId in WindowIds.Where(id => includeWindows && id != "selected"))
        {
            var (windowStart, windowEnd) = CompleteDayWindow(BusinessToday(), windowId == "d7" ? 7 : windowId == "d14" ? 14 : 30);
            windowRanges[windowId] = (windowStart, windowEnd);
            var coverage = await ReportCoverage(db, SearchTermKinds, windowStart, windowEnd, market, campaign, ct, includeLatest: false);
            windowCoverage[windowId] = coverage.State;
            periods.Add(new
            {
                key = windowId, start = windowStart.ToString("yyyy-MM-dd"), end = windowEnd.ToString("yyyy-MM-dd"),
                coverage = (string?)coverage.State
            });
            // A window never enlarges the selected population and an uncovered window cannot become zero.
            var buckets = new Dictionary<string, Dictionary<string, decimal?>>(StringComparer.Ordinal);
            if (coverage.State == "complete")
            {
                var windowFacts = await Facts(db, SearchTermKinds, windowStart, windowEnd, market, campaign,
                    scope.AdGroupId ?? "", scope.TargetId ?? "", "", [], [], ct, scope.TargetFamily ?? "", monthly: converting);
                windowFacts = money.Scale(windowFacts);
                windowFacts = money.MergeBy(windowFacts, AdvertisingDetailQueries.FactsIdentity);
                foreach (var group in CollapseTerms(windowFacts).GroupBy(keyOf, StringComparer.Ordinal))
                    if (identities.Contains(group.Key)) buckets[group.Key] = TermNumbers(group);
            }
            windowBuckets[windowId] = buckets;
            windowRecords[windowId] = buckets.Count;
        }
        // Aggregates are built before sorting so the population, the paging and the text sort all use the aggregate row.
        var aggregates = aggregate
            ? TermAggregates.Build(collapsed.Select(row => new TermSourceRecord(row.S("report_kind") ?? "", row.S("group_id"),
                    row.S("group_name"), Target(row), row.S("keyword_text") ?? row.S("expression"), row.S("match_type"),
                    row.S("search_term"), row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"),
                    row.N("ad_orders"), row["last_seen"] as DateOnly?)),
                record => string.Join('\u0000', record.Source, record.GroupId, record.TargetId, record.TargetText, record.MatchType, record.Query))
                .ToDictionary(aggregateRow => "agg:" + aggregateRow.Key, StringComparer.Ordinal)
            : new Dictionary<string, TermAggregate>(StringComparer.Ordinal);
        var periodSort = IsPeriodSort("searchTerms", field, out var sortPeriod, out var sortMetric);
        // One population entry per identity (raw row) or per word multiset (aggregate). A multiset is never paged as
        // several raw rows, and its text sort uses the display spelling.
        var entries = collapsed.GroupBy(keyOf, StringComparer.Ordinal).Select(group =>
        {
            var first = group.First();
            var aggregateRow = aggregates.GetValueOrDefault(group.Key);
            var periodNumbers = periodSort
                ? sortPeriod == "selected"
                    ? selectedNumbers.GetValueOrDefault(group.Key) ?? new Dictionary<string, decimal?>()
                    : windowBuckets.GetValueOrDefault(sortPeriod)?.GetValueOrDefault(group.Key)
                : null;
            return new
            {
                Key = group.Key, First = first, Aggregate = aggregateRow,
                Numbers = selectedNumbers.GetValueOrDefault(group.Key) ?? new Dictionary<string, decimal?>(),
                Text = aggregateRow?.DisplayQuery ?? first.S("search_term"),
                Rank = Rank(aggregateRow?.MatchKind ?? TargetMatchKind(first)),
                Period = periodSort ? periodNumbers?.GetValueOrDefault(sortMetric) : null
            };
        }).ToList();
        entries.Sort((left, right) =>
        {
            int cmp;
            if (periodSort) cmp = CompareNumbers(left.Period, right.Period, descending);
            else if (field is "text" or "targetText") cmp = CompareText(left.Text, right.Text, descending);
            else if (field is "matchKind" or "matchType" or "matchLabel")
                cmp = descending ? right.Rank.CompareTo(left.Rank) : left.Rank.CompareTo(right.Rank);
            else if (field is "adGroupName") cmp = CompareText(left.First.S("group_name"), right.First.S("group_name"), descending);
            else cmp = CompareNumbers(left.Numbers.GetValueOrDefault(field), right.Numbers.GetValueOrDefault(field), descending);
            return cmp != 0 ? cmp : string.CompareOrdinal(left.Key, right.Key);
        });
        var pageEntries = entries.Skip((page - 1) * pageSize).Take(pageSize).ToList();
        var pageRows = pageEntries.Select(entry => entry.First).ToList();
        var cells = new Dictionary<string, Dictionary<string, object?>>(StringComparer.Ordinal);
        foreach (var entry in pageEntries)
        {
            var key = entry.Key;
            var perPeriod = new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["selected"] = selectedNumbers.TryGetValue(key, out var selected)
                    ? new { state = "present", metrics = (object?)WindowMetricMap(selected["clicks"], selected["cost"],
                        selected["adSales"], selected["adOrders"], selected["cvr"]) }
                    : new { state = "noRecord", metrics = (object?)null }
            };
            foreach (var windowId in WindowIds.Where(id => includeWindows && id != "selected"))
            {
                if (windowCoverage[windowId] != "complete")
                    perPeriod[windowId] = new { state = "uncovered", metrics = (object?)null };
                else if (windowBuckets[windowId].TryGetValue(key, out var numbers))
                    perPeriod[windowId] = new { state = "present", metrics = (object?)WindowMetricMap(numbers["clicks"], numbers["cost"],
                        numbers["adSales"], numbers["adOrders"], numbers["cvr"]) };
                else perPeriod[windowId] = new { state = "noRecord", metrics = (object?)null };
            }
            cells[key] = perPeriod;
        }
        var totals = new Dictionary<string, object?>(StringComparer.Ordinal);
        var selectedTotals = TermNumbers(collapsed);
        totals["selected"] = new { state = collapsed.Count > 0 ? "present" : "noRecord", metrics = collapsed.Count > 0
            ? (object?)WindowMetricMap(selectedTotals["clicks"], selectedTotals["cost"], selectedTotals["adSales"],
                selectedTotals["adOrders"], selectedTotals["cvr"]) : null };
        foreach (var windowId in WindowIds.Where(id => includeWindows && id != "selected"))
        {
            if (windowCoverage[windowId] != "complete")
            {
                totals[windowId] = new { state = "uncovered", metrics = (object?)null };
                continue;
            }
            var rows = windowBuckets[windowId].Values.Select(numbers => new Dictionary<string, object?>
            {
                ["impressions"] = null, ["clicks"] = numbers["clicks"], ["cost"] = numbers["cost"],
                ["ad_sales"] = numbers["adSales"], ["ad_orders"] = numbers["adOrders"]
            }).ToList();
            var numbersOut = TermNumbers(rows);
            totals[windowId] = rows.Count > 0
                ? new { state = "present", metrics = (object?)WindowMetricMap(numbersOut["clicks"], numbersOut["cost"],
                    numbersOut["adSales"], numbersOut["adOrders"], numbersOut["cvr"]) }
                : new { state = "noRecord", metrics = (object?)null };
        }
        var withRecordCount = windowRecords.ToDictionary(pair => pair.Key, pair => (object?)pair.Value, StringComparer.Ordinal);
        var rendered = pageEntries.Select(entry => entry.Aggregate is TermAggregate aggregateRow
            ? AggregateTermRow(aggregateRow)
            : DetailTermRow(entry.First)).ToList();
        return new TermReportData(collapsed, rendered, cells, totals, withRecordCount, periods, identities.Count, money);
    }

    private static async Task<object?> ScopeEcho(WorkbenchDbContext db, string market, string campaign, string report,
        ReportScope scope, DateOnly start, DateOnly end, CancellationToken ct)
    {
        if (scope.AdGroupId is null) return null;
        var kinds = report switch { "targets" => TargetKinds, "searchTerms" => SearchTermKinds, _ => AdGroupKinds };
        var groupName = (await Rows(db, """
            SELECT group_name FROM mart.reporting_ad_daily WHERE report_kind=ANY(@kinds) AND market_id=@market
              AND campaign_id=@campaign AND group_id=@group AND business_date<=@end AND group_name IS NOT NULL AND group_name<>''
            ORDER BY business_date DESC,published_at DESC LIMIT 1
            """, new Dictionary<string, object?>
        {
            ["kinds"] = kinds, ["market"] = market, ["campaign"] = campaign, ["group"] = scope.AdGroupId, ["end"] = end
        }, ct)).FirstOrDefault()?.S("group_name");
        string? label = null;
        if (scope.TargetId is not null)
        {
            var rows = await Rows(db, """
                SELECT keyword_text,expression,match_type,bid_adjustment,bid_adjustment_name,source_expression,
                       expression_value,resolved_expression,resolved_expression_value
                FROM mart.reporting_ad_details
                WHERE report_kind=ANY(@kinds) AND market_id=@market AND campaign_id=@campaign AND group_id=@group
                  AND business_date<=@end AND ((report_kind='keyword' AND keyword_id=@target) OR (report_kind='target' AND target_id=@target))
                ORDER BY business_date DESC,published_at DESC,row_no DESC LIMIT 1
                """, new Dictionary<string, object?>
            {
                ["kinds"] = TargetKinds, ["market"] = market, ["campaign"] = campaign, ["group"] = scope.AdGroupId,
                ["target"] = scope.TargetId, ["end"] = end
            }, ct);
            if (rows.Count > 0)
                label = scope.TargetFamily == "keyword" ? rows[0].S("keyword_text") : TargetText(rows[0]);
        }
        var matched = (await Rows(db, """
            SELECT 1 AS found FROM mart.reporting_ad_daily WHERE report_kind=ANY(@kinds) AND market_id=@market
              AND campaign_id=@campaign AND group_id=@group AND business_date BETWEEN @start AND @end
              AND (@target='' OR (@family='keyword' AND report_kind IN ('keyword','search_keyword') AND keyword_id=@target)
                              OR (@family='productTarget' AND report_kind IN ('target','search_target') AND target_id=@target))
            LIMIT 1
            """, new Dictionary<string, object?>
        {
            ["kinds"] = kinds, ["market"] = market, ["campaign"] = campaign, ["group"] = scope.AdGroupId,
            ["start"] = start, ["end"] = end, ["target"] = scope.TargetId ?? "", ["family"] = scope.TargetFamily ?? ""
        }, ct)).Count > 0;
        return new
        {
            adGroupId = scope.AdGroupId, adGroupName = groupName, targetFamily = scope.TargetFamily,
            targetId = scope.TargetId, targetLabel = label, matched
        };
    }

    internal static async Task<IResult> Report(string marketId, string campaignId, string report, string startDate,
        string endDate, WorkbenchDbContext db, CancellationToken ct, string? adGroupId = null, string? targetFamily = null,
        string? targetId = null, string? sortField = null, string? sortDirection = null, bool aggregate = false,
        int page = 1, int pageSize = 50, string? displayCurrency = "original", bool includeTermWindows = true)
    {
        if (!ReportNames.Contains(report) || !Dates(startDate, endDate, out var start, out var end) || page < 1 || page > 100000 ||
            !ReportPageSizes.Contains(pageSize) || sortDirection is not (null or "asc" or "desc") ||
            marketId.Length is 0 or > 128 || campaignId.Length is 0 or > 128 || adGroupId?.Length > 128 || targetId?.Length > 128 ||
            !Currency.Valid(displayCurrency))
            return Results.BadRequest(new { title = "Invalid campaign report request" });
        if (aggregate && report != "searchTerms")
            return Results.BadRequest(new { title = "aggregation is a search-term report capability" });
        if ((targetFamily is null) != (targetId is null))
            return Results.BadRequest(new { title = "targetFamily and targetId must be sent together" });
        if (targetFamily is not null && targetFamily is not ("keyword" or "productTarget"))
            return Results.BadRequest(new { title = "targetFamily must be keyword or productTarget" });
        if (targetFamily is not null && string.IsNullOrWhiteSpace(adGroupId))
            return Results.BadRequest(new { title = "A target scope requires its ad group ID" });
        var field = sortField ?? "cost";
        var descending = sortDirection != "asc";
        var periodSort = IsPeriodSort(report, field, out var sortPeriod, out _);
        var needsTermWindows = includeTermWindows || (periodSort && sortPeriod != "selected");
        if (!periodSort && field is not ("name" or "text" or "targetText" or "matchKind" or "matchType" or "matchLabel" or
                "adGroupName" or "placement" or "bid" or "bidAdjustment") && !ReportMetricFields.Contains(field))
            return Results.BadRequest(new { title = "Invalid report sort field" });
        // Legacy search_scope: ad groups and placements ignore the scope; targets use the ad group only; search terms
        // also apply the family + target ID to the raw records before aggregation, sorting, paging and totals.
        var scope = new ReportScope(report is "adGroups" or "placements" ? null : adGroupId,
            report is "searchTerms" ? targetFamily : null, report is "searchTerms" ? targetId : null);
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var kinds = KindsOf(report);
        var coverage = await ReportCoverage(db, kinds, start, end, marketId, campaignId, ct);
        var response = Envelope(Array.Empty<object>(), 0, page, pageSize,
            new
            {
                marketId, campaignId, report, startDate, endDate, adGroupId, targetFamily, targetId,
                sortField = field, sortDirection = descending ? "desc" : "asc", aggregate, page, pageSize
            }, "mart.reporting_ad_daily", report, coverage.AsOf, coverage.State,
            NotesOf(report));
        response["coverage"] = coverage.Json;
        response["scope"] = await ScopeEcho(db, marketId, campaignId, report, scope, start, end, ct);
        response["sourcesLatest"] = coverage.Sources;
        object[] pageRows;
        int populationCount;
        object totals;
        Dictionary<string, object?>? totalsByIdentity = null;
        Dictionary<string, Dictionary<string, object?>>? cells = null;
        int populationCountForWindows = 0;
        List<object>? periods = null;
        Dictionary<string, object?>? withRecordCount = null;
        // Money is converted on the fact rows before grouping, so record counts, identity counts and the ordering
        // inputs all keep their meaning while every sum, ratio and total is computed from converted operands.
        AdCurrency? money = null;
        switch (report)
        {
            case "adGroups":
            {
                var facts = await Facts(db, AdGroupKinds, start, end, marketId, campaignId, "", "", "", [], [], ct,
                    monthly: displayCurrency is not (null or "original"));
                money = await AdCurrency.Create(db, displayCurrency ?? "original", facts, null, ct);
                facts = money.Scale(facts);
                var rows = GroupRows(facts, row => CumulativeRowKey("adGroups", row));
                var ordered = OrderRows(rows, AdNumbers, row => row.S("group_name"), _ => "unknown",
                    row => row.S("group_id") ?? "", field, descending, null, null);
                var pageRowsRaw = ordered.Skip((page - 1) * pageSize).Take(pageSize).ToList();
                var delivery = await LoadDelivery(db, marketId, [campaignId],
                    pageRowsRaw.Select(row => row.S("group_id") ?? "").Where(g => g.Length > 0).Distinct().ToArray(), false, ct);
                pageRows = pageRowsRaw.Select(row => AdGroupRowJson(row, delivery, campaignId)).ToArray();
                populationCount = ordered.Count;
                totals = CurrencyTotals(ordered, null);
                break;
            }
            case "targets":
            {
                var facts = await Facts(db, TargetKinds, start, end, marketId, campaignId, scope.AdGroupId ?? "", "", "", [], [], ct,
                    "", sourceDetails: true, monthly: displayCurrency is not (null or "original"));
                money = await AdCurrency.Create(db, displayCurrency ?? "original", facts, null, ct);
                facts = money.Scale(facts);
                var rows = GroupRows(facts, row => CumulativeRowKey("targets", row));
                var ordered = OrderRows(rows, row =>
                {
                    var numbers = AdNumbers(row);
                    numbers["bid"] = row.N("bid");
                    return numbers;
                }, TargetText, TargetMatchKind,
                    row => string.Join('\u0000', Family(row), Target(row) ?? "", row.S("group_id") ?? ""), field, descending, null, null);
                var pageRowsRaw = ordered.Skip((page - 1) * pageSize).Take(pageSize).ToList();
                var delivery = await LoadDelivery(db, marketId, [campaignId],
                    pageRowsRaw.Select(row => row.S("group_id") ?? "").Where(g => g.Length > 0).Distinct().ToArray(), true, ct);
                pageRows = pageRowsRaw.Select(row => TargetRowJson(row, delivery, campaignId)).ToArray();
                populationCount = ordered.Count;
                totals = CurrencyTotals(ordered, null);
                break;
            }
            case "placements":
            {
                var facts = await Facts(db, PlacementKinds, start, end, marketId, campaignId, "", "", "", [], [], ct, "",
                    sourceDetails: true, monthly: displayCurrency is not (null or "original"));
                money = await AdCurrency.Create(db, displayCurrency ?? "original", facts, null, ct);
                facts = money.Scale(facts);
                var rows = GroupRows(facts, row => string.Join('\u0000', row.S("source_account"), row.S("market_id"),
                    row.S("campaign_id"), row.S("placement") ?? "", row.S("currency") ?? ""));
                var ordered = OrderRows(rows, row =>
                {
                    var numbers = AdNumbers(row);
                    numbers["bidAdjustment"] = BidAdjustmentNumber(row);
                    return numbers;
                }, row => PlacementName(row.S("placement")), _ => "unknown",
                    row => row.S("placement") ?? "", field, descending, null, null);
                pageRows = ordered.Skip((page - 1) * pageSize).Take(pageSize).Select(PlacementRowJson).ToArray();
                populationCount = ordered.Count;
                totals = CurrencyTotals(ordered, null);
                break;
            }
            default:
            {
                var data = await BuildTermReport(db, marketId, campaignId, start, end, scope, aggregate, field, descending,
                    page, pageSize, ct, displayCurrency, needsTermWindows);
        money = data.Money;
                pageRows = data.PageRows.ToArray();
                // In aggregate mode the population size is the number of word multisets, not the raw row count.
                populationCount = data.PopulationCount;
                totals = CurrencyTotals(data.Population, null);
                cells = needsTermWindows ? data.Cells : null;
                totalsByIdentity = data.Totals;
                withRecordCount = data.WithRecordCount;
                periods = data.Periods;
                populationCountForWindows = data.PopulationCount;
                break;
            }
        }
        response["conversion"] = Currency.Block(displayCurrency ?? "original", money?.Applied ?? "original", money?.Tracker,
            Currency.Unconverted(displayCurrency ?? "original", money?.Tracker, money?.Converted ?? false));
        response["rows"] = pageRows;
        response["count"] = populationCount;
        response["total"] = populationCount;
        response["totals"] = totals;
        if (cells is not null)
        {
            response["periodComparison"] = new
            {
                timezone = "Asia/Shanghai",
                anchorDate = BusinessToday().ToString("yyyy-MM-dd"),
                populationCount = populationCountForWindows,
                periods,
                rows = cells,
                totals = totalsByIdentity,
                withRecordCount
            };
        }
        await tx.CommitAsync(ct);
        return Results.Ok(response);
    }

    // ---------------------------------------------------------------- section 6: search-term period comparison

    private static async Task<IResult> TermWindows(string marketId, string campaignId, string startDate, string endDate,
        WorkbenchDbContext db, CancellationToken ct, string? adGroupId = null, string? targetFamily = null, string? targetId = null,
        string? sortField = null, string? sortDirection = null, bool aggregate = false, int page = 1, int pageSize = 50,
        string? displayCurrency = "original")
    {
        // The comparison answers exactly the same page as the search-term report: same scope, sort, aggregate and paging.
        if (!Currency.Valid(displayCurrency)) return Results.BadRequest(new { title = "Invalid display currency" });
        // The comparison answers the same page as the search-term report, including its conversion block.
        var report = await Report(marketId, campaignId, "searchTerms", startDate, endDate, db, ct, adGroupId, targetFamily,
            targetId, sortField, sortDirection, aggregate, page, pageSize, displayCurrency);
        if (report is not IValueHttpResult<Dictionary<string, object?>> ok) return report;
        var payload = ok.Value!;
        if (payload.GetValueOrDefault("periodComparison") is not { } comparison) return Results.BadRequest(new { title = "Invalid comparison request" });
        payload["item"] = comparison;
        payload["rows"] = Array.Empty<object>();
        payload["count"] = 0L;
        payload["total"] = 0L;
        payload.Remove("periodComparison");
        return Results.Ok(payload);
    }

    // ---------------------------------------------------------------- section 7: global modes (legacy keyword_global)

    private sealed record GlobalCampaign(string CampaignId, string? Name, string? StateCode, string? MetadataDate, string[] Asins);

    private static async Task<IResult> Global(string marketId, string campaignId, string startDate, string endDate,
        string mode, WorkbenchDbContext db, CancellationToken ct, string? adGroupId = null, string? targetId = null,
        string? asin = null, bool aggregate = false, string? text = null, int page = 1, int pageSize = 50,
        string? displayCurrency = "original")
    {
        if (!Dates(startDate, endDate, out var start, out var end) || !Currency.Valid(displayCurrency))
            return Results.BadRequest(new { title = "Invalid date range" });
        if (!GlobalModes.Contains(mode)) return Results.BadRequest(new { title = "Unsupported global mode" });
        if (page < 1 || page > 100000 || !ReportPageSizes.Contains(pageSize)) return Results.BadRequest(new { title = "Invalid paging" });
        if (mode == "keyword" && (string.IsNullOrWhiteSpace(adGroupId) || string.IsNullOrWhiteSpace(targetId)))
            return Results.BadRequest(new { title = "Global keyword analysis requires an ad group and a keyword ID" });
        if (mode != "keyword" && (adGroupId is not null || targetId is not null))
            return Results.BadRequest(new { title = "A campaign-global scope cannot include a keyword filter" });
        var today = BusinessToday();
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var contexts = await CampaignContexts(db, marketId, [campaignId], today, ct);
        if (!contexts.TryGetValue(campaignId, out var selectedCampaign))
            return Results.NotFound(new { title = "Selected campaign not found" });
        var currentAsins = (await ProductAsins(db, marketId, [campaignId], today, ct)).GetValueOrDefault(campaignId) ?? [];
        var options = StableAsinChoices(currentAsins);
        var selected = string.IsNullOrWhiteSpace(asin) ? options.Length == 1 ? options[0] : null : NormalizeAsin(asin);
        if (selected is not null && !options.Contains(selected, StringComparer.Ordinal))
            return Results.UnprocessableEntity(new { title = "ASIN is not present in the current campaign's product records" });
        var relatedIds = selected is null ? [] : await RelatedCampaignsOfAsin(db, marketId, selected, campaignId, today, ct);
        var cohortIds = relatedIds.Append(campaignId).Distinct(StringComparer.Ordinal).ToArray();
        var cohortContexts = await CampaignContexts(db, marketId, cohortIds, today, ct);
        var asinsByCampaign = await ProductAsins(db, marketId, cohortIds, today, ct);
        var item = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["mode"] = mode,
            ["businessToday"] = today.ToString("yyyy-MM-dd"),
            ["relatedScope"] = RelatedScopeJson(marketId, campaignId, selected, options, relatedIds, cohortContexts, asinsByCampaign),
            ["campaign"] = GlobalCampaignJson(selectedCampaign with { Asins = options }),
            ["current"] = null,
            ["matches"] = Array.Empty<object>(),
            ["keywords"] = Array.Empty<object>(),
            ["searchTerms"] = Array.Empty<object>(),
            ["totalKeywords"] = 0,
            ["totalTerms"] = 0,
            ["hasMore"] = false,
            ["includesMultiAsin"] = cohortIds.Any(id => (asinsByCampaign.GetValueOrDefault(id) ?? []).Length > 1)
        };
        var response = Envelope(Array.Empty<object>(), 0, page, pageSize,
            new { marketId, campaignId, startDate, endDate, mode, adGroupId, targetId, asin = selected, aggregate, text, page, pageSize, displayCurrency },
            "mart.reporting_ad_daily", "global", null, "complete");
        response["item"] = item;
        if (selected is null)
        {
            // No ASIN is selected yet, so this payload carries no money at all. The block states that instead of
            // omitting the field: there is nothing to convert, and no converted figure is claimed.
            response["conversion"] = NoMoneyConversion(displayCurrency);
            await tx.CommitAsync(ct);
            return Results.Ok(response);
        }
        var activeIds = cohortContexts.Where(pair => (pair.Value.StateCode ?? "").Trim() == "0").Select(pair => pair.Key).ToArray();
        var currentKeywords = mode == "campaignTerms"
            ? []
            : await KeywordRecords(db, marketId, [campaignId], start, end, mode == "keyword" ? adGroupId : null,
                mode == "keyword" ? targetId : null, [], ct);
        // Money is converted per business month on the records themselves: one row per identity stays one row, so
        // totalKeywords/totalTerms/hasMore and every identity are unchanged while cost/ad_sales become converted.
        var accounts = currentKeywords.Select(row => row.S("source_account")).Where(account => account is not null)
            .Distinct().ToArray();
        var monthRows = new List<Dictionary<string, object?>>();
        for (var month = new DateOnly(start.Year, start.Month, 1); month <= end; month = month.AddMonths(1))
            foreach (var account in accounts)
                monthRows.Add(new Dictionary<string, object?>(StringComparer.Ordinal)
                    { ["rate_month"] = month, ["source_account"] = account });
        var money = await AdCurrency.Create(db, displayCurrency ?? "original", monthRows, null, ct);
        currentKeywords = money.ScaleParts(currentKeywords, "money_by_month", "cost", "ad_sales");
        var current = mode == "keyword" ? currentKeywords.FirstOrDefault() : null;
        if (mode == "keyword" && current is null) return Results.NotFound(new { title = "Selected keyword target not found" });
        var keywordDelivery = await LoadDelivery(db, marketId, cohortIds,
            currentKeywords.Select(row => row.S("group_id") ?? "").Where(g => g.Length > 0).Distinct().ToArray(), true, ct);
        if (current is not null) item["current"] = GlobalDetailJson(current, cohortContexts, asinsByCampaign, campaignId, keywordDelivery);
        var pageKeywords = new List<Dictionary<string, object?>>();
        var words = new List<string>();
        var terms = new Dictionary<string, List<Dictionary<string, object?>>>(StringComparer.Ordinal);
        var pageTermKeys = new List<string>();
        if (mode == "campaignKeywords")
        {
            var needle = TermAggregates.NormalizeText(text);
            var filtered = currentKeywords.Where(row =>
                    TermAggregates.NormalizeText(row.S("keyword_text")).Length > 0 &&
                    (needle.Length == 0 || TermAggregates.NormalizeText(row.S("keyword_text")).Contains(needle, StringComparison.Ordinal) ||
                     TermAggregates.NormalizeText(row.S("group_name")).Contains(needle, StringComparison.Ordinal)))
                .OrderBy(row => row.N("cost") is null ? 1 : 0).ThenByDescending(row => row.N("cost") ?? 0m)
                .ThenBy(row => row.S("keyword_id") ?? "", StringComparer.Ordinal).ToList();
            item["totalKeywords"] = filtered.Count;
            item["hasMore"] = filtered.Count > page * pageSize;
            pageKeywords = filtered.Skip((page - 1) * pageSize).Take(pageSize).ToList();
            words = pageKeywords.Select(row => TermAggregates.NormalizeText(row.S("keyword_text")))
                .Where(word => word.Length > 0).Distinct(StringComparer.Ordinal).ToList();
        }
        else
        {
            var scopedGroup = mode == "keyword" ? adGroupId : null;
            var scopedTarget = mode == "keyword" ? targetId : null;
            var currentSearch = money.ScaleParts(
                await SearchRecords(db, marketId, [campaignId], start, end, scopedGroup, scopedTarget,
                    mode == "keyword" ? "keyword" : "", ct), "money_by_month", "cost", "ad_sales");
            foreach (var row in currentSearch)
            {
                var key = SearchKeyOf(row, aggregate);
                if (!terms.TryGetValue(key, out var list)) { list = []; terms[key] = list; }
                list.Add(row);
            }
            var orderedKeys = terms.Keys.OrderBy(key => TermAggregates.Sum(terms[key].Select(row => row.N("cost"))) is null ? 1 : 0)
                .ThenByDescending(key => TermAggregates.Sum(terms[key].Select(row => row.N("cost"))) ?? 0m)
                .ThenBy(key => key, StringComparer.Ordinal).ToList();
            item["totalTerms"] = orderedKeys.Count;
            item["hasMore"] = orderedKeys.Count > page * pageSize;
            pageTermKeys = orderedKeys.Skip((page - 1) * pageSize).Take(pageSize).ToList();
            words = pageTermKeys.SelectMany(key => terms[key].Select(row => TermAggregates.NormalizeText(row.S("search_term"))))
                .Where(word => word.Length > 0).Distinct(StringComparer.Ordinal).ToList();
            if (mode == "keyword" && current is not null) words.Add(TermAggregates.NormalizeText(current.S("keyword_text")));
        }
        // Same-text keyword presence over ACTIVE related campaigns, excluding explicit paused/archived delivery.
        var knownKeywords = activeIds.Length > 0 && words.Count > 0
            ? money.ScaleParts(
                await KeywordRecords(db, marketId, activeIds, start, end, null, null, words.ToArray(), ct),
                "money_by_month", "cost", "ad_sales")
            : [];
        var presenceDelivery = await LoadDelivery(db, marketId, activeIds,
            knownKeywords.Select(row => row.S("group_id") ?? "").Where(g => g.Length > 0).Distinct().ToArray(), true, ct);
        var keptKeywords = new List<Dictionary<string, object?>>();
        foreach (var row in knownKeywords)
        {
            var signal = Resolve(presenceDelivery, row.S("campaign_id") ?? "", row.S("group_id"), row.S("keyword_id"), false, true);
            if (signal.State is "paused" or "archived") continue;
            var copy = new Dictionary<string, object?>(row, StringComparer.Ordinal)
            {
                ["delivery_state"] = signal.State, ["delivery_reason"] = signal.Reason
            };
            keptKeywords.Add(copy);
        }
        var byKeywordText = keptKeywords.GroupBy(row => TermAggregates.NormalizeText(row.S("keyword_text")), StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToList(), StringComparer.Ordinal);
        if (mode == "campaignKeywords")
        {
            item["keywords"] = pageKeywords.Select(row => new
            {
                current = GlobalDetailJson(row, cohortContexts, asinsByCampaign, campaignId, keywordDelivery),
                matches = MatchGroups(byKeywordText.GetValueOrDefault(TermAggregates.NormalizeText(row.S("keyword_text"))) ?? [],
                    cohortContexts, asinsByCampaign, campaignId, presenceDelivery)
            }).ToArray();
            response["conversion"] = Currency.Block(displayCurrency ?? "original", money.Applied, money.Tracker,
                Currency.Unconverted(displayCurrency ?? "original", money.Tracker, money.Converted));
            await tx.CommitAsync(ct);
            return Results.Ok(response);
        }
        if (mode == "keyword" && current is not null)
            item["matches"] = MatchGroups(byKeywordText.GetValueOrDefault(TermAggregates.NormalizeText(current.S("keyword_text"))) ?? [],
                cohortContexts, asinsByCampaign, campaignId, presenceDelivery);
        if (pageTermKeys.Count > 0)
        {
            var requestedKeys = pageTermKeys.ToHashSet(StringComparer.Ordinal);
            var globalRows = money.ScaleParts(
                await SearchRecords(db, marketId, cohortIds, start, end, null, null, "", ct), "money_by_month", "cost", "ad_sales");
            var globalByKey = globalRows
                .Where(row => requestedKeys.Contains(SearchKeyOf(row, aggregate)))
                .GroupBy(row => SearchKeyOf(row, aggregate), StringComparer.Ordinal)
                .ToDictionary(group => group.Key, group => group.ToList(), StringComparer.Ordinal);
            var detailGroups = globalByKey.Values.SelectMany(rows => rows).ToList();
            var detailDelivery = await LoadDelivery(db, marketId, cohortIds,
                detailGroups.Select(row => row.S("group_id") ?? "").Where(g => g.Length > 0).Distinct().ToArray(), true, ct);
            item["searchTerms"] = pageTermKeys.Select(key =>
            {
                var currentRows = terms[key];
                var details = globalByKey.GetValueOrDefault(key) ?? [];
                var spellings = currentRows.Select(row => (row.S("search_term") ?? "").Trim())
                    .Where(spelling => spelling.Length > 0).Distinct(StringComparer.Ordinal).ToArray();
                var targetRows = spellings.SelectMany(spelling =>
                    byKeywordText.GetValueOrDefault(TermAggregates.NormalizeText(spelling)) ?? []).ToList();
                return (object)new
                {
                    query = spellings.Length > 0 ? spellings[0] : "",
                    termKey = key,
                    spellings,
                    current = MetricMap(TermAggregates.Sum(currentRows.Select(r => r.N("impressions"))),
                        TermAggregates.Sum(currentRows.Select(r => r.N("clicks"))), TermAggregates.Sum(currentRows.Select(r => r.N("cost"))),
                        TermAggregates.Sum(currentRows.Select(r => r.N("ad_sales"))), TermAggregates.Sum(currentRows.Select(r => r.N("ad_orders")))),
                    global = MetricMap(TermAggregates.Sum(details.Select(r => r.N("impressions"))),
                        TermAggregates.Sum(details.Select(r => r.N("clicks"))), TermAggregates.Sum(details.Select(r => r.N("cost"))),
                        TermAggregates.Sum(details.Select(r => r.N("ad_sales"))), TermAggregates.Sum(details.Select(r => r.N("ad_orders")))),
                    includesMultiAsin = details.Any(row => (asinsByCampaign.GetValueOrDefault(row.S("campaign_id") ?? "") ?? []).Length > 1),
                    targeting = Presence(targetRows).ToArray(),
                    details = details.Select(row => GlobalDetailJson(row, cohortContexts, asinsByCampaign, campaignId, detailDelivery)).ToArray()
                };
            }).ToArray();
        }
        response["conversion"] = Currency.Block(displayCurrency ?? "original", money.Applied, money.Tracker,
            Currency.Unconverted(displayCurrency ?? "original", money.Tracker, money.Converted));
        await tx.CommitAsync(ct);
        return Results.Ok(response);
    }

    // Global comparison matches the query, not the campaign/group/target that produced it.
    private static string SearchKeyOf(Dictionary<string, object?> row, bool aggregate)
    {
        if (aggregate) return "agg:" + TermAggregates.AggregateKey(row.S("search_term"), TermIdentityKey(row));
        var query = TermAggregates.NormalizeText(row.S("search_term"));
        return query.Length > 0 ? "query:" + query : "missing:" + TermIdentityKey(row);
    }

    private static object GlobalCampaignJson(GlobalCampaign campaign) => new
    {
        campaignId = campaign.CampaignId, name = campaign.Name, stateCode = campaign.StateCode,
        metadataDate = campaign.MetadataDate, asins = campaign.Asins, multiAsin = campaign.Asins.Length > 1
    };

    private static object GlobalDetailJson(Dictionary<string, object?> row, Dictionary<string, GlobalCampaign> contexts,
        Dictionary<string, string[]> asinsByCampaign, string currentCampaign, DeliveryLookup delivery)
    {
        var campaignId = row.S("campaign_id") ?? "";
        var context = contexts.TryGetValue(campaignId, out var known)
            ? known with { Asins = asinsByCampaign.GetValueOrDefault(campaignId) ?? known.Asins }
            : new GlobalCampaign(campaignId, row.S("campaign_name"), row.S("state"), IsoDate(row["metadata_date"]),
                asinsByCampaign.GetValueOrDefault(campaignId) ?? []);
        var signal = row.S("delivery_state") is { } state && delivery.Campaigns.Count == 0
            ? new DeliverySignal(state, row.S("delivery_reason"), [])
            : Resolve(delivery, campaignId, row.S("group_id"),
                Family(row) == "keyword" ? row.S("keyword_id") : row.S("target_id"), false, Family(row) == "keyword");
        var groupSignal = Resolve(delivery, campaignId, row.S("group_id"), null, true, false);
        return new
        {
            rowId = Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join('\u0000', campaignId, row.S("report_kind") ?? "",
                row.S("group_id") ?? "", Target(row) ?? "", row.S("match_type") ?? "", row.S("search_term") ?? ""))),
            campaign = GlobalCampaignJson(context),
            currentSource = campaignId == currentCampaign,
            adGroupId = row.S("group_id"), adGroupName = row.S("group_name"), targetId = Target(row),
            text = row.S("keyword_text") ?? row.S("expression"), searchTerm = row.S("search_term"),
            matchKind = TargetMatchKind(row), matchType = row.S("match_type"), matchLabel = TargetMatchLabel(row),
            bid = Decimal(row.N("bid")), metadataDate = IsoDate(row["metadata_date"]),
            delivery = DeliveryJson(signal), groupDelivery = DeliveryJson(groupSignal),
            metrics = MetricMap(row.N("impressions"), row.N("clicks"), row.N("cost"), row.N("ad_sales"), row.N("ad_orders"))
        };
    }

    private static object[] MatchGroups(List<Dictionary<string, object?>> rows, Dictionary<string, GlobalCampaign> contexts,
        Dictionary<string, string[]> asinsByCampaign, string currentCampaign, DeliveryLookup delivery) =>
        TermAggregates.PresenceKinds.Select(kind =>
        {
            var matches = rows.Where(row => TermAggregates.MatchKind(row.S("match_type")) == kind).ToList();
            var enabled = matches.Count(row => (row.S("delivery_state") ?? "").Trim() == "enabled");
            var latest = matches.Select(row => row["metadata_date"] as DateOnly?).Max();
            return (object)new
            {
                matchKind = kind, recordCount = matches.Count, enabledCount = enabled,
                status = enabled > 0 ? "enabled" : "unknown", latestRecordDate = IsoDate(latest),
                metrics = MetricMap(TermAggregates.Sum(matches.Select(r => r.N("impressions"))),
                    TermAggregates.Sum(matches.Select(r => r.N("clicks"))), TermAggregates.Sum(matches.Select(r => r.N("cost"))),
                    TermAggregates.Sum(matches.Select(r => r.N("ad_sales"))), TermAggregates.Sum(matches.Select(r => r.N("ad_orders")))),
                details = matches.Select(row => GlobalDetailJson(row, contexts, asinsByCampaign, currentCampaign, delivery)).ToArray()
            };
        }).ToArray();

    private static object[] Presence(List<Dictionary<string, object?>> rows) =>
        TermAggregates.PresenceKinds.Select(kind =>
        {
            var matches = rows.Where(row => TermAggregates.MatchKind(row.S("match_type")) == kind).ToList();
            var enabled = matches.Count(row => (row.S("delivery_state") ?? "").Trim() == "enabled");
            var latest = matches.Select(row => row["metadata_date"] as DateOnly?).Max();
            return (object)new
            {
                matchKind = kind, recordCount = matches.Count, enabledCount = enabled,
                status = enabled > 0 ? "enabled" : "unknown", latestRecordDate = IsoDate(latest)
            };
        }).ToArray();

    // A response that carries no monetary value still states the currency contract: nothing was converted because
    // there is nothing to convert, and the requested currency is echoed so the client sees no silent omission.
    internal static object NoMoneyConversion(string? requested) =>
        Currency.Block(requested ?? "original", "original", null,
            Currency.Unconverted(requested ?? "original", null, false, Currency.NoMoney));
    private static object RelatedScopeJson(string marketId, string currentCampaign, string? selected, string[] choices,
        string[] relatedIds, Dictionary<string, GlobalCampaign> contexts, Dictionary<string, string[]> asinsByCampaign)
    {
        if (selected is null)
            return new
            {
                state = choices.Length == 0 ? "noAsin" : "selectionRequired", resolution = (string?)null,
                selectedAsin = (string?)null, choices, includedCampaigns = Array.Empty<object>(),
                mixedAsinCoverage = (object?)null, currentCampaignAdvertisesOtherAsins = (bool?)null,
                unavailableReason = choices.Length == 0
                    ? "该广告活动未找到已投放的 ASIN"
                    : "该广告活动包含多个 ASIN；需先明确选择 ASIN 才能做关联活动分析"
            };
        var included = relatedIds.Select(id =>
        {
            var context = contexts.GetValueOrDefault(id);
            var asins = asinsByCampaign.GetValueOrDefault(id) ?? [];
            var other = asins.Count(asin => asin != selected);
            return (object)new
            {
                marketId, campaignId = id, name = context?.Name ?? id,
                status = new
                {
                    stateCode = context?.StateCode, deliveryStatus = (string?)null, observedAt = (string?)null,
                    source = (string?)null, overriddenByParent = false, parentStateCode = (string?)null,
                    parentObservedAt = (string?)null
                },
                alsoAdvertisesOtherAsins = (bool?)(other > 0), otherAsinCount = (int?)other
            };
        }).ToArray();
        return new
        {
            state = "resolved", resolution = "explicit", selectedAsin = selected, choices,
            includedCampaigns = included,
            mixedAsinCoverage = new
            {
                includedCampaignCount = relatedIds.Length,
                withOtherAsinsCount = (int?)relatedIds.Count(id => (asinsByCampaign.GetValueOrDefault(id) ?? []).Any(asin => asin != selected)),
                unknownCount = 0
            },
            currentCampaignAdvertisesOtherAsins = (bool?)(asinsByCampaign.GetValueOrDefault(currentCampaign) ?? []).Any(asin => asin != selected),
            unavailableReason = (string?)null
        };
    }

    private static async Task<Dictionary<string, GlobalCampaign>> CampaignContexts(WorkbenchDbContext db, string market,
        string[] campaignIds, DateOnly asOf, CancellationToken ct)
    {
        if (campaignIds.Length == 0) return new(StringComparer.Ordinal);
        var rows = await Rows(db, """
            WITH ranked AS (
              SELECT campaign_id,campaign_name,state,business_date,
                ROW_NUMBER() OVER (PARTITION BY campaign_id ORDER BY business_date DESC,published_at DESC,row_no DESC) AS rn
              FROM mart.reporting_ad_daily WHERE report_kind='campaign' AND market_id=@market
                AND campaign_id=ANY(@ids) AND business_date<=@asof)
            SELECT * FROM ranked WHERE rn=1
            """, new Dictionary<string, object?> { ["market"] = market, ["ids"] = campaignIds, ["asof"] = asOf }, ct);
        return rows.GroupBy(row => row.S("campaign_id") ?? "", StringComparer.Ordinal).ToDictionary(group => group.Key,
            group => new GlobalCampaign(group.Key, group.First().S("campaign_name"), group.First().S("state"),
                IsoDate(group.First()["business_date"]), []), StringComparer.Ordinal);
    }

    private static async Task<Dictionary<string, string[]>> ProductAsins(WorkbenchDbContext db, string market,
        string[] campaignIds, DateOnly asOf, CancellationToken ct)
    {
        if (campaignIds.Length == 0) return new(StringComparer.Ordinal);
        var rows = await Rows(db, """
            SELECT DISTINCT campaign_id,upper(trim(asin)) AS asin FROM mart.reporting_ad_daily
            WHERE report_kind='product' AND market_id=@market AND campaign_id=ANY(@ids) AND business_date<=@asof
              AND asin IS NOT NULL AND trim(asin)<>''
            """, new Dictionary<string, object?> { ["market"] = market, ["ids"] = campaignIds, ["asof"] = asOf }, ct);
        return rows.GroupBy(row => row.S("campaign_id") ?? "", StringComparer.Ordinal).ToDictionary(group => group.Key,
            group => group.Select(row => row.S("asin")!).Distinct(StringComparer.Ordinal)
                .OrderBy(asin => asin, StringComparer.Ordinal).ToArray(), StringComparer.Ordinal);
    }

    private static async Task<string[]> RelatedCampaignsOfAsin(WorkbenchDbContext db, string market, string asin,
        string currentCampaign, DateOnly asOf, CancellationToken ct)
    {
        var rows = await Rows(db, """
            SELECT DISTINCT campaign_id FROM mart.reporting_ad_daily
            WHERE report_kind='product' AND market_id=@market AND business_date<=@asof
              AND upper(trim(asin))=@asin AND campaign_id IS NOT NULL
            """, new Dictionary<string, object?> { ["market"] = market, ["asin"] = asin, ["asof"] = asOf }, ct);
        return rows.Select(row => row.S("campaign_id")!).Where(id => id != currentCampaign)
            .Distinct(StringComparer.Ordinal).OrderBy(id => id, StringComparer.Ordinal).ToArray();
    }

    // Latest keyword metadata per identity with all selected-period metrics and monthly money parts.
    private static async Task<List<Dictionary<string, object?>>> KeywordRecords(WorkbenchDbContext db, string market,
        string[] campaignIds, DateOnly start, DateOnly end, string? groupId, string? targetId, string[] words,
        CancellationToken ct)
    {
        if (campaignIds.Length == 0) return [];
        var rows = await Rows(db, """
            WITH scoped AS (
              SELECT campaign_id,group_id,group_name,keyword_id,keyword_text,match_type,max(bid) AS bid,
                (date_trunc('month',business_date))::date AS rate_month,max(business_date) AS last_date,
                max(published_at) AS last_published,max(source_account) AS source_account,max(currency) AS currency,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN impressions END) AS impressions,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN clicks END) AS clicks,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN cost END) AS cost,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN ad_sales END) AS ad_sales,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN ad_orders END) AS ad_orders
              FROM mart.reporting_ad_daily
              WHERE report_kind='keyword' AND market_id=@market AND campaign_id=ANY(@ids) AND business_date<=@end
                AND (@group='' OR group_id=@group) AND (@target='' OR keyword_id=@target)
                AND (cardinality(@words::text[])=0 OR lower(trim(keyword_text))=ANY(@words))
              GROUP BY campaign_id,group_id,group_name,keyword_id,keyword_text,match_type,
                (date_trunc('month',business_date))::date),
            -- The newest actual source record supplies the snapshot fields (bid and its date); the monthly rows only
            -- supply the money splits, so a bid can never come from an older month with a newer label.
            latest AS (
              SELECT DISTINCT ON (campaign_id,group_id,coalesce(nullif(keyword_id,''),keyword_text),match_type)
                campaign_id,group_id,keyword_id,keyword_text,match_type,bid,business_date,
                published_at,row_no
              FROM mart.reporting_ad_daily
              WHERE report_kind='keyword' AND market_id=@market AND campaign_id=ANY(@ids) AND business_date<=@end
                AND (@group='' OR group_id=@group) AND (@target='' OR keyword_id=@target)
                AND (cardinality(@words::text[])=0 OR lower(trim(keyword_text))=ANY(@words))
              ORDER BY campaign_id,group_id,coalesce(nullif(keyword_id,''),keyword_text),match_type,
                business_date DESC,published_at DESC,row_no DESC),
            windowed AS (
              SELECT scoped.*,
                sum(impressions) OVER keyword_identity AS total_impressions,
                sum(clicks) OVER keyword_identity AS total_clicks,
                sum(cost) OVER keyword_identity AS total_cost,
                sum(ad_sales) OVER keyword_identity AS total_ad_sales,
                sum(ad_orders) OVER keyword_identity AS total_ad_orders,
                jsonb_agg(jsonb_build_object('rate_month',rate_month,'cost',cost,'ad_sales',ad_sales))
                  OVER keyword_identity AS money_by_month,
                ROW_NUMBER() OVER (PARTITION BY campaign_id,group_id,
                  coalesce(nullif(keyword_id,''),keyword_text),match_type
                  ORDER BY last_date DESC,last_published DESC) AS rn
              FROM scoped
              WINDOW keyword_identity AS (PARTITION BY campaign_id,group_id,
                coalesce(nullif(keyword_id,''),keyword_text),match_type))
            SELECT 'keyword' AS report_kind,w.campaign_id,w.group_id,w.group_name,w.keyword_id,w.keyword_text,w.match_type,
              latest.bid,latest.business_date AS metadata_date,
              w.total_impressions AS impressions,w.total_clicks AS clicks,w.total_cost AS cost,
              w.total_ad_sales AS ad_sales,w.total_ad_orders AS ad_orders,w.money_by_month,w.source_account,w.currency
            FROM windowed w
            JOIN latest USING (campaign_id,group_id,keyword_id,keyword_text,match_type)
            WHERE w.rn=1
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["ids"] = campaignIds, ["start"] = start, ["end"] = end,
            ["group"] = groupId ?? "", ["target"] = targetId ?? "", ["words"] = words
        }, ct);
        return rows;
    }

    // Search-term sums over the selected dates for the scoped sources (legacy fetch_raw / search_records).
    private static async Task<List<Dictionary<string, object?>>> SearchRecords(WorkbenchDbContext db, string market,
        string[] campaignIds, DateOnly start, DateOnly end, string? groupId, string? targetId, string family,
        CancellationToken ct)
    {
        if (campaignIds.Length == 0) return [];
        return await Rows(db, """
            WITH monthly AS (
              SELECT campaign_id,report_kind,group_id,group_name,target_id,keyword_id,keyword_text,expression,match_type,
                search_term,(date_trunc('month',business_date))::date AS rate_month,
                sum(impressions) AS impressions,sum(clicks) AS clicks,sum(cost) AS cost,
                sum(ad_sales) AS ad_sales,sum(ad_orders) AS ad_orders,max(business_date) AS metadata_date,
                max(source_account) AS source_account,max(currency) AS currency
              FROM mart.reporting_ad_daily
              WHERE report_kind IN ('search_keyword','search_target') AND market_id=@market AND campaign_id=ANY(@ids)
                AND business_date BETWEEN @start AND @end
                AND (@group='' OR group_id=@group)
                AND (@target='' OR (@family='keyword' AND report_kind='search_keyword' AND keyword_id=@target)
                                OR (@family='target' AND report_kind='search_target' AND target_id=@target))
              GROUP BY campaign_id,report_kind,group_id,group_name,target_id,keyword_id,keyword_text,expression,
                match_type,search_term,(date_trunc('month',business_date))::date)
            SELECT campaign_id,report_kind,group_id,group_name,target_id,keyword_id,keyword_text,expression,match_type,
              search_term,max(metadata_date) AS metadata_date,sum(impressions) AS impressions,sum(clicks) AS clicks,
              sum(cost) AS cost,sum(ad_sales) AS ad_sales,sum(ad_orders) AS ad_orders,
              -- One row per identity as before; the monthly parts let the API convert each month at its own rate.
              jsonb_agg(jsonb_build_object('rate_month',rate_month,'cost',cost,'ad_sales',ad_sales)
                        ORDER BY rate_month) AS money_by_month,
              max(source_account) AS source_account,max(currency) AS currency
            FROM monthly
            GROUP BY campaign_id,report_kind,group_id,group_name,target_id,keyword_id,keyword_text,expression,
              match_type,search_term
            """, new Dictionary<string, object?>
        {
            ["market"] = market, ["ids"] = campaignIds, ["start"] = start, ["end"] = end,
            ["group"] = groupId ?? "", ["target"] = targetId ?? "", ["family"] = family
        }, ct);
    }

    // ---------------------------------------------------------------- section 8: keyword picker

    private static async Task<IResult> KeywordPicks(string marketId, string campaignId, string startDate, string endDate,
        WorkbenchDbContext db, CancellationToken ct, string? text = null, int page = 1, int pageSize = 25,
        string? displayCurrency = "original")
    {
        if (!Dates(startDate, endDate, out var start, out var end) || page < 1 || page > 100000 ||
            !ReportPageSizes.Contains(pageSize) || text?.Length > 200 || !Currency.Valid(displayCurrency))
            return Results.BadRequest(new { title = "Invalid keyword picker request" });
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var rows = await Rows(db, """
            WITH base AS (
              SELECT group_id,group_name,keyword_id,keyword_text,match_type,business_date,published_at,
                sum(CASE WHEN business_date BETWEEN @start AND @end THEN cost END)
                  OVER (PARTITION BY group_id,coalesce(nullif(keyword_id,''),keyword_text),match_type) AS cost,
                ROW_NUMBER() OVER (PARTITION BY group_id,coalesce(nullif(keyword_id,''),keyword_text),match_type
                  ORDER BY business_date DESC,published_at DESC,row_no DESC) AS rn
              FROM mart.reporting_ad_daily
              WHERE report_kind='keyword' AND market_id=@market AND campaign_id=@campaign AND business_date<=@end)
            SELECT * FROM base WHERE rn=1
            """, new Dictionary<string, object?>
        {
            ["market"] = marketId, ["campaign"] = campaignId, ["start"] = start, ["end"] = end
        }, ct);
        var needle = TermAggregates.NormalizeText(text);
        var filtered = rows.Where(row => !string.IsNullOrWhiteSpace(row.S("keyword_text")) &&
                (needle.Length == 0 || TermAggregates.NormalizeText(row.S("keyword_text")).Contains(needle, StringComparison.Ordinal) ||
                 TermAggregates.NormalizeText(row.S("group_name")).Contains(needle, StringComparison.Ordinal)))
            .OrderBy(row => row.N("cost") is null ? 1 : 0).ThenByDescending(row => row.N("cost") ?? 0m)
            .ThenBy(row => row.S("keyword_id") ?? "", StringComparer.Ordinal).ToList();
        var data = filtered.Skip((page - 1) * pageSize).Take(pageSize).Select(row => new
        {
            rowId = Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join('\u0000', row.S("group_id") ?? "",
                row.S("keyword_id") ?? row.S("keyword_text") ?? "", row.S("match_type") ?? ""))),
            adGroupId = row.S("group_id"), adGroupName = row.S("group_name"), targetId = row.S("keyword_id"),
            text = row.S("keyword_text"), matchKind = TermAggregates.MatchKind(row.S("match_type")),
            matchType = row.S("match_type"),
            matchLabel = MatchLabel(row.S("match_type"), TermAggregates.MatchKind(row.S("match_type")))
        }).ToArray();
        var response = Envelope(data, filtered.Count, page, pageSize,
            new { marketId, campaignId, startDate, endDate, text, page, pageSize, displayCurrency }, "mart.reporting_ad_daily", "keywordPick");
        // The picker returns identity text only (ad group, keyword, match kind): its cost column exists for ordering,

        response["conversion"] = Currency.Block(displayCurrency ?? "original", "original", null,
            Currency.Unconverted(displayCurrency ?? "original", null, false, Currency.NoMoney));
        await tx.CommitAsync(ct);
        return Results.Ok(response);
    }
}
