using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;
using static Yfn.Workbench.Api.Modules.AdvertisingDetailQueries;
using static Yfn.Workbench.Api.Modules.AdvertisingQueries;
using static Yfn.Workbench.Api.Modules.AdvertisingTermQueries;

namespace Yfn.Workbench.Api.Modules;

public static partial class AdvertisingWorkflowQueries
{
    // A read-only comparison of the identities already visible on the selected-period page.
    // Each additional window ends on the selected end date and starts 7/14/21 days earlier.
    public sealed class CumulativeComparisonQuery
    {
        public string Kind { get; set; } = "";
        public string StartDate { get; set; } = "";
        public string EndDate { get; set; } = "";
        public string DisplayCurrency { get; set; } = "original";
        public string? AdGroupId { get; set; }
        public string? Asin { get; set; }
        public bool Aggregate { get; set; }
        public string[] RowKeys { get; set; } = [];
        public int[] Offsets { get; set; } = [];
        public string[] RelatedCampaignIds { get; set; } = [];
    }

    internal static string CumulativeRowKey(string kind, Dictionary<string, object?> row) => kind switch
    {
        "adGroups" => string.Join('\u0000', row.S("source_account"), row.S("market_id"), row.S("campaign_id"),
            row.S("group_id") ?? "", row.S("currency") ?? ""),
        "targets" => string.Join('\u0000', row.S("source_account"), row.S("market_id"), row.S("campaign_id"),
            row.S("report_kind"), row.S("group_id") ?? "",
            row.S("keyword_id") ?? row.S("target_id") ?? row.S("keyword_text") ?? row.S("expression") ?? "",
            row.S("match_type") ?? "", row.S("currency") ?? "", row.S("asin") ?? ""),
        _ => throw new ArgumentOutOfRangeException(nameof(kind))
    };

    internal static (DateOnly Start, DateOnly End) CumulativeWindow(DateOnly start, DateOnly end, int offset) =>
        (start.AddDays(-offset), end);

    // Unknown operands remain unknown: in particular, one missing account/month FX rate must not yield a partial money sum.
    internal static Dictionary<string, decimal?> CumulativeNumbers(IReadOnlyList<Dictionary<string, object?>> rows)
    {
        decimal? Sum(string field)
        {
            if (rows.Count == 0 || rows.Any(row => row.N(field) is null)) return null;
            return rows.Sum(row => row.N(field)!.Value);
        }
        var currencies = rows.Select(row => row.S("currency")).Distinct(StringComparer.Ordinal).ToArray();
        var cost = currencies.Length == 1 && currencies[0] is not null ? Sum("cost") : null;
        var clicks = Sum("clicks");
        var orders = Sum("ad_orders");
        return new Dictionary<string, decimal?>(StringComparer.Ordinal)
        {
            ["clicks"] = clicks,
            ["cost"] = cost,
            ["cpc"] = Ratio(cost, clicks),
            ["adOrders"] = orders,
            ["cvr"] = Ratio(orders, clicks),
            ["cpa"] = Ratio(cost, orders)
        };
    }

    private static object CumulativeCell(IReadOnlyList<Dictionary<string, object?>> rows, string coverage) =>
        coverage != "complete" ? new { state = "uncovered", metrics = (object?)null }
        : rows.Count == 0 ? new { state = "noRecord", metrics = (object?)null }
        : new { state = "present", metrics = (object?)Metrics(CumulativeNumbers(rows)) };

    private static async Task<IResult> CumulativeComparison(string marketId, string campaignId, CumulativeComparisonQuery q,
        WorkbenchDbContext db, CancellationToken ct)
    {
        if (q is null || q.Kind is not ("adGroups" or "targets" or "globalTerms") ||
            !Dates(q.StartDate, q.EndDate, out var start, out var end) || start.DayNumber < 21 ||
            marketId.Length is 0 or > 128 || campaignId.Length is 0 or > 128 || q.AdGroupId?.Length > 128 ||
            !Currency.Valid(q.DisplayCurrency) || q.RowKeys is null || q.RowKeys.Length > 100 ||
            q.RowKeys.Any(key => key is null || key.Length is 0 or > 4096) ||
            q.Offsets is null || !q.Offsets.Contains(7) || q.Offsets.Distinct().Count() != q.Offsets.Length ||
            q.Offsets.Any(offset => offset is not (7 or 14 or 21)) ||
            q.RelatedCampaignIds is null || q.RelatedCampaignIds.Any(id => string.IsNullOrWhiteSpace(id) || id.Length > 128))
            return Results.BadRequest(new { title = "Invalid cumulative comparison request" });
        if (q.Kind == "globalTerms" && string.IsNullOrWhiteSpace(q.Asin))
            return Results.BadRequest(new { title = "An ASIN is required for global comparison" });

        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var kinds = q.Kind == "adGroups" ? AdGroupKinds : q.Kind == "targets" ? TargetKinds : SearchTermKinds;
        var cohort = new[] { campaignId };
        if (q.Kind == "globalTerms")
        {
            var today = BusinessToday();
            var choices = (await ProductAsins(db, marketId, [campaignId], today, ct)).GetValueOrDefault(campaignId) ?? [];
            var asin = NormalizeAsin(q.Asin!);
            if (!choices.Contains(asin, StringComparer.Ordinal))
                return Results.UnprocessableEntity(new { title = "ASIN is not present in the current campaign's product records" });
            var related = await RelatedCampaignsOfAsin(db, marketId, asin, campaignId, today, ct);
            if (!related.ToHashSet(StringComparer.Ordinal).SetEquals(q.RelatedCampaignIds))
                return Results.Conflict(new { title = "Related campaign scope changed; refresh the global report" });
            cohort = related.Append(campaignId).Distinct(StringComparer.Ordinal).ToArray();
        }

        var periods = new List<object>();
        var inputs = new Dictionary<int, (string Coverage, List<Dictionary<string, object?>> Facts)>();
        foreach (var offset in q.Offsets.Order())
        {
            var window = CumulativeWindow(start, end, offset);
            var coverage = await ReportCoverage(db, kinds, window.Start, window.End, marketId, campaignId, ct, includeLatest: false);
            periods.Add(new { offset, start = window.Start.ToString("yyyy-MM-dd"), end = window.End.ToString("yyyy-MM-dd"), coverage = coverage.State });
            var facts = coverage.State != "complete" || q.RowKeys.Length == 0 ? []
                : q.Kind == "globalTerms"
                    ? await CumulativeGlobalFacts(db, marketId, cohort, window.Start, window.End, ct)
                    : await Facts(db, kinds, window.Start, window.End, marketId, campaignId,
                        q.Kind == "targets" ? q.AdGroupId ?? "" : "", "", "", [], [], ct,
                        sourceDetails: q.Kind == "targets", monthly: q.DisplayCurrency != "original");
            inputs[offset] = (coverage.State, facts);
        }
        var allFacts = inputs.Values.SelectMany(value => value.Facts).ToList();
        var money = await AdCurrency.Create(db, q.DisplayCurrency, allFacts, null, ct);
        if (q.DisplayCurrency != "original" && allFacts.Count > 0 && money.Applied != q.DisplayCurrency)
            return Results.Conflict(new { title = "Comparison currency is unavailable for these periods" });

        var wanted = q.RowKeys.ToHashSet(StringComparer.Ordinal);
        var result = wanted.ToDictionary(key => key, _ => new Dictionary<string, object?>(StringComparer.Ordinal), StringComparer.Ordinal);
        foreach (var (offset, input) in inputs)
        {
            var facts = money.Scale(input.Facts);
            var buckets = facts.GroupBy(row => q.Kind == "globalTerms" ? SearchKeyOf(row, q.Aggregate) : CumulativeRowKey(q.Kind, row), StringComparer.Ordinal)
                .Where(group => wanted.Contains(group.Key)).ToDictionary(group => group.Key, group => group.ToList(), StringComparer.Ordinal);
            foreach (var key in wanted)
            {
                var rows = buckets.GetValueOrDefault(key) ?? [];
                result[key][$"plus{offset}"] = q.Kind == "globalTerms"
                    ? new { current = CumulativeCell(rows.Where(row => row.S("campaign_id") == campaignId).ToList(), input.Coverage), global = CumulativeCell(rows, input.Coverage) }
                    : CumulativeCell(rows, input.Coverage);
            }
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new { periods, rows = result, appliedCurrency = allFacts.Count == 0 ? q.DisplayCurrency : money.Applied });
    }

    // Preserve source account, original currency and rate month before applying FX; do not multiply joined facts.
    private static Task<List<Dictionary<string, object?>>> CumulativeGlobalFacts(WorkbenchDbContext db, string market,
        string[] campaigns, DateOnly start, DateOnly end, CancellationToken ct) => Rows(db, """
            SELECT source_account,campaign_id,report_kind,group_id,keyword_id,target_id,keyword_text,expression,
              match_type,search_term,currency,(date_trunc('month',business_date))::date AS rate_month,
              sum(impressions) AS impressions,sum(clicks) AS clicks,sum(cost) AS cost,
              sum(ad_sales) AS ad_sales,sum(ad_orders) AS ad_orders
            FROM mart.reporting_ad_daily
            WHERE market_id=@market AND campaign_id=ANY(@campaigns)
              AND report_kind IN ('search_keyword','search_target') AND business_date BETWEEN @start AND @end
            GROUP BY source_account,campaign_id,report_kind,group_id,keyword_id,target_id,keyword_text,expression,
              match_type,search_term,currency,(date_trunc('month',business_date))::date
            """, new Dictionary<string, object?> { ["market"] = market, ["campaigns"] = campaigns, ["start"] = start, ["end"] = end }, ct);
}
