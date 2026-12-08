using System.Data;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.DrEvaluate;

namespace Yfn.Workbench.Api.Modules;

public static partial class BusinessDiagnosticsQueries
{
    private sealed record DrAdWindows(BdWindowMetricsDto Y, BdWindowMetricsDto B7, BdWindowMetricsDto B14);
    private static DrAdWindows DrWindowsOf(IEnumerable<BdAdFact> facts, DrPeriods p, BdMoneyContext money,
        AdCoverageFacts coverage, string provenance) => new(DrAdWindow(p.Yesterday, facts, money, coverage, provenance),
        DrAdWindow(p.D7, facts, money, coverage, provenance), DrAdWindow(p.D14, facts, money, coverage, provenance));
    private static Dictionary<string, string?> DrAdValues(DrAdWindows w) => new()
    {
        ["impressions"] = w.Y.Metrics.Impressions, ["clicks"] = w.Y.Metrics.Clicks, ["orders"] = w.Y.Metrics.AdOrders,
        ["spend"] = w.Y.Metrics.AdSpend, ["cvr"] = S(w.Y.Metrics.Ratios.Cvr), ["ctr"] = S(w.Y.Metrics.Ratios.Ctr), ["cpc"] = S(w.Y.Metrics.Ratios.Cpc),
        ["clicks7"] = w.B7.Metrics.Clicks, ["orders7"] = w.B7.Metrics.AdOrders, ["spend7"] = w.B7.Metrics.AdSpend,
        ["cvr7"] = S(w.B7.Metrics.Ratios.Cvr), ["ctr7"] = S(w.B7.Metrics.Ratios.Ctr), ["cpc7"] = S(w.B7.Metrics.Ratios.Cpc),
        ["clicks14"] = w.B14.Metrics.Clicks, ["orders14"] = w.B14.Metrics.AdOrders, ["cvr14"] = S(w.B14.Metrics.Ratios.Cvr),
        ["coverage"] = w.Y.Metrics.Coverage.State, ["coverage7"] = w.B7.Metrics.Coverage.State, ["coverage14"] = w.B14.Metrics.Coverage.State,
        ["dataNote"] = "昨日：" + DataNote(w.Y) + "；7天：" + DataNote(w.B7) +
            (w.Y.Metrics.Coverage.PresentDays == 0 && w.B7.Metrics.Coverage.PresentDays == 0 ? "；14天：" + DataNote(w.B14) : "")
    };
    private static readonly DrColumn[] DrAdColumns =
    [new("impressions", "昨日曝光", "count"), new("clicks", "昨日点击", "count"), new("orders", "昨日广告单", "count"),
     new("spend", "昨日花费", "money"), new("cvr", "昨日CVR", "ratio"), new("cpc", "昨日CPC", "money"),
     new("clicks7", "7天点击", "count"), new("orders7", "7天广告单", "count"), new("cvr7", "7天CVR", "ratio"),
     new("cpc7", "7天加权CPC", "money"), new("coverage", "昨日覆盖"), new("coverage7", "7天覆盖"), new("dataNote", "数据说明")];
    private static readonly DrColumn[] DrAdHistoryColumns =
    [new("clicks14", "14天点击", "count"), new("orders14", "14天广告单", "count"),
     new("cvr14", "14天CVR", "ratio"), new("coverage14", "14天覆盖")];
    private static string DrCampaignKey(AdFactRow r) => r.AdType + "|" + r.CampaignId;
    private static DrEntity DrEntityOf(AdFactRow row, string association) => new(row.AdType, row.CampaignId, row.GroupId,
        BdAdIdentity.Family(row.ReportKind), BdAdIdentity.TargetId(row.ReportKind, row.KeywordId, row.TargetId), row.SearchTerm,
        row.MatchType, row.Currency, association);
    private static string DrMatch(AdFactRow row) => row.ReportKind is "keyword" or "search_keyword"
        ? TermAggregates.MatchKind(row.MatchType)
        : AdvertisingWorkflowQueries.LabelKind(AdvertisingWorkflowQueries.DescribeTarget(new()
        { ["expression"] = row.Expression, ["match_type"] = row.MatchType, ["keyword_text"] = row.KeywordText }).Label);
    private static string DrTargetLabel(AdFactRow row) => row.KeywordText ?? row.Expression ?? row.TargetId ?? row.KeywordId ?? "未命名投放";
    private static DrDrill? DrTargetDrill(AdFactRow row) => Text(row.GroupId) is { } group &&
        Text(BdAdIdentity.TargetId(row.ReportKind, row.KeywordId, row.TargetId)) is { } target
        ? new("searchTerm", row.AdType, row.CampaignId, group, BdAdIdentity.Family(row.ReportKind), target) : null;

    private static async Task<IResult> DailyReviewAdvertising(string? sourceAccount, string? marketId, string? asin,
        string? endDate, string? displayCurrency, string? level, string? adType, string? campaignId, string? adGroupId,
        string? targetFamily, string? targetId, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency,
                BusinessDiagnosticsContract.BusinessDate(), out var request, out var error) ||
            !BusinessDiagnosticsContract.TryAsin(ref request, asin, out error)) return Invalid(error);
        var requestedLevel = level ?? "campaign";
        if (requestedLevel is not ("campaign" or "target" or "searchTerm")) return Invalid("level只能为campaign/target/searchTerm。");
        var type = adType ?? "all";
        if (!BusinessDiagnosticsContract.AdTypes.Contains(type)) return Invalid("广告类型无效。");
        if (requestedLevel != "campaign" && (type == "all" || string.IsNullOrWhiteSpace(campaignId))) return Invalid("下钻必须提供实际广告类型与活动ID。");
        if (new[] { campaignId, adGroupId, targetId }.Any(v => v?.Length > BusinessDiagnosticsContract.MaxIdLength)) return Invalid("广告标识过长。");
        if (requestedLevel == "searchTerm" && (string.IsNullOrWhiteSpace(adGroupId) || string.IsNullOrWhiteSpace(targetId) || targetFamily is not ("keyword" or "productTarget")))
            return Invalid("搜索词下钻必须提供广告组、投放family及准确ID。");
        request = request with { Level = requestedLevel, AdType = type, CampaignId = campaignId?.Trim() ?? "",
            AdGroupId = adGroupId?.Trim() ?? "", TargetFamily = targetFamily ?? BdFamilies.All, TargetId = targetId?.Trim() ?? "" };
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop)) return NotFound("未找到该来源账户与站点。");
        var p = new DrPeriods(request.EndDate);
        var periods = BdPeriods.Ending(request.EndDate);
        var product = await ReadProductEvidence(db, shop, p.Load, type, ct);
        var scope = BdAdScope.Of(product, request.Asin);
        if (requestedLevel != "campaign" && !scope.AllowsCampaign(type, request.CampaignId)) return NotFound("该活动没有当前ASIN关联证据。");
        if (requestedLevel == "searchTerm" && !scope.AllowsGroup(type, request.CampaignId, request.AdGroupId)) return NotFound("该广告组没有当前ASIN关联证据。");
        var money = await MoneyContext(db, shop, request.DisplayCurrency, periods, ct);
        var nodes = new List<DrNode>(); var tables = new List<DrTable>();
        string? unavailable;
        if (requestedLevel == "campaign") unavailable = await DrCampaigns(db, shop, request, p, periods, product, scope, money.Context, nodes, tables, ct);
        else if (requestedLevel == "target") unavailable = await DrTargets(db, shop, request, p, periods, product, scope, money.Context, nodes, tables, ct);
        else unavailable = await DrSearchTerms(db, shop, request, p, periods, product, scope, money.Context, nodes, tables, ct);
        if (unavailable is not null) return Unavailable(unavailable, [BdCodes.RowCap]);
        await tx.CommitAsync(ct);
        return Results.Ok(DrResponseOf("advertising", request, shop, money, nodes: nodes.ToArray(), tables: tables.ToArray(), advertising: true));
    }

    private sealed record DrBudget(BudgetUsagePeriod Y, BudgetUsagePeriod B7);
    private static async Task<Dictionary<string, DrBudget>> DrBudgets(WorkbenchDbContext db, ShopScope shop,
        BdAdScopeSet scope, DrPeriods p, BdMoneyContext money, CancellationToken ct)
    {
        var rows = await Rows(db, """
            SELECT ad_type,campaign_id,business_date,currency,daily_budget,cost
            FROM mart.reporting_ad_daily WHERE source_account=@account AND market_id=@market AND report_kind='campaign'
              AND business_date BETWEEN @start AND @end AND (ad_type||'|'||campaign_id)=ANY(@scope)
            ORDER BY ad_type,campaign_id,business_date
            """, new Dictionary<string, object?> { ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["start"] = p.D7.Start,
                ["end"] = p.Date, ["scope"] = scope.CampaignKeys() }, ct);
        var result = new Dictionary<string, DrBudget>(StringComparer.Ordinal);
        foreach (var group in rows.GroupBy(r => r.S("ad_type") + "|" + r.S("campaign_id")))
        {
            var facts = new List<BudgetUsageFact>();
            var currencies = group.Select(r => Currency.Normalize(r.S("currency"))).Distinct().ToArray();
            foreach (var day in group.GroupBy(r => (DateOnly)r["business_date"]!))
            {
                var values = day.Select(r => (Currency: Currency.Normalize(r.S("currency")), Cost: r.N("cost"), Budget: r.N("daily_budget"))).Distinct().ToArray();
                if (values.Length != 1) { facts.Add(new(day.Key, null, null, true)); continue; }
                var value = values[0];
                var factor = money.Converting ? Currency.Factor(money.Book, shop.SourceAccount, value.Currency, Currency.Month(day.Key), money.Target, money.Tracker)
                    : currencies is [not null] ? 1m : (decimal?)null;
                facts.Add(new(day.Key, value.Cost * factor, value.Budget * factor));
            }
            result[group.Key] = new(BudgetUsageQueries.BuildPeriod(p.Date, p.Date, facts), BudgetUsageQueries.BuildPeriod(p.D7.Start, p.D7.End, facts));
        }
        return result;
    }
    private static decimal? DrUsage(BudgetUsagePeriod? period) => period is not null && period.PairedDays == period.ExpectedDays &&
        period.InvalidDates.Length == 0 && period.MissingCostDates.Length == 0 && period.MissingBudgetDates.Length == 0 ? period.Usage : null;
    private static async Task<string?> DrCampaigns(WorkbenchDbContext db, ShopScope shop, BdRequest request, DrPeriods p,
        BdPeriods periods, IReadOnlyList<BdAdEvidence> product, BdAdScopeSet scope, BdMoneyContext money,
        List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var read = await ReadAdFacts(db, shop, periods, request, scope, ct, p.Load);
        if (read.RowCapReached) return "关联活动证据超过有界读取上限，未用截断结果生成结论。";
        var budgets = await DrBudgets(db, shop, scope, p, money, ct);
        var rows = new List<DrTableRow>(); var coverages = new Dictionary<string, AdCoverageFacts>();
        var combinedFacts = new List<BdAdFact>();
        var overallComparable = true;
        decimal? sumBudget = 0, sumCost = 0;
        foreach (var group in read.Facts.GroupBy(DrCampaignKey))
        {
            var first = group.First();
            if (!coverages.TryGetValue(first.AdType, out var coverage))
                coverages[first.AdType] = coverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Campaign(first.AdType), ct);
            var w = DrWindowsOf(group.Select(r => r.Fact), p, money, coverage, BdProvenance.AdsCampaign);
            var budget = budgets.GetValueOrDefault(group.Key);
            var usage = DrUsage(budget?.Y); var usage7 = DrUsage(budget?.B7);
            var comparable = Covered(w.Y) && Covered(w.B7) && w.Y.Metrics.Ratios.Cvr is not null && w.B7.Metrics.Ratios.Cvr is not null;
            var increase = comparable && usage > .8m && usage7 > .7m && w.Y.Metrics.Ratios.Cvr >= w.B7.Metrics.Ratios.Cvr;
            var association = Association(product, request, first).Status;
            var values = DrAdValues(w);
            values["budget"] = S(budget?.Y.SumBudget); values["usage"] = S(usage); values["usage7"] = S(usage7);
            values["paired7"] = budget?.B7.PairedDays.ToString(); values["association"] = association;
            values["recommendation"] = increase ? "建议增加本活动预算" : comparable && usage is not null && usage7 is not null ? "未触发" : "证据不足";
            rows.Add(new(first.Key, first.CampaignName ?? first.CampaignId, values,
                increase ? "triggered" : comparable && usage is not null && usage7 is not null ? "clear" : "insufficient",
                association == "mixed" ? "共享活动，预算调整影响其他ASIN；不是当前ASIN独占预算。" : null,
                DrEntityOf(first, association), new("target", first.AdType, first.CampaignId)));
            nodes.Add(Node("G2:" + group.Key, "advertising", (first.CampaignName ?? first.CampaignId) + " · 预算", rows[^1].State,
                "此前7天总花费/总预算>70%，昨日>80%，且活动自身昨日CVR≥此前7天CVR，才触发增加预算建议。", ["G2"],
                [Value("usage", "昨日预算使用率", usage, "ratio"), Value("usage7", "7天加权使用率", usage7, "ratio"), Value("cvr", "昨日CVR", w.Y.Metrics.Ratios.Cvr, "ratio"), Value("cvr7", "7天CVR", w.B7.Metrics.Ratios.Cvr, "ratio")], ["budget"],
                increase ? new("budget:" + group.Key, "增加该活动预算（人工确认）") : null));
            combinedFacts.AddRange(group.Select(r => r.Fact));
            overallComparable &= comparable && usage is not null;
            sumBudget = usage is null ? null : sumBudget + budget!.Y.SumBudget;
            sumCost = usage is null ? null : sumCost + budget!.Y.SumCost;
        }
        var sameCurrency = money.Converting || combinedFacts.Select(f => f.Currency).Distinct().ToArray() is [not null];
        var yTotal = combinedFacts.Any(f => f.Date == p.Date) ? BdTotals.FromAds(combinedFacts.Where(f => f.Date == p.Date), money) : DrEmptyTotals();
        var bTotal = combinedFacts.Any(f => f.Date >= p.D7.Start && f.Date <= p.D7.End) ? BdTotals.FromAds(combinedFacts.Where(f => f.Date >= p.D7.Start && f.Date <= p.D7.End), money) : DrEmptyTotals();
        var totalUsage = sameCurrency ? Ratio(sumCost, sumBudget) : null;
        var ycvr = Ratio(yTotal.AdOrders, yTotal.Clicks); var bcvr = Ratio(bTotal.AdOrders, bTotal.Clicks);
        var grow = rows.Count > 0 && overallComparable && totalUsage > .8m && ycvr is not null && bcvr is not null && ycvr >= bcvr;
        nodes.Insert(0, Node("G1", "advertising", "整体关联活动预算增长", grow ? "triggered" : rows.Count == 0 || !overallComparable || totalUsage is null ? "insufficient" : "clear",
            "当前ASIN关联活动去重后整体使用率>80%，且同一活动集合的昨日CVR不低于7天CVR。这里只评估增长空间，预算仍按单活动调整；共享活动整段证据不分摊给ASIN。", ["S-normal", "P-profit", "A0"],
            [Value("usage", "整体预算使用率", totalUsage, "ratio"), Value("cvr", "活动集合昨日CVR", ycvr, "ratio"), Value("cvr7", "同集合7天CVR", bcvr, "ratio")], ["budget"],
            grow ? new("budget:overall", "检查可增加预算的关联活动") : null));
        nodes.Add(Node("G2", "advertising", "单活动预算增长条件", AggregateState(nodes.Where(n => n.Id.StartsWith("G2:", StringComparison.Ordinal))),
            "逐活动检查昨日>80%、7天加权>70%及CVR不降；每个活动的分支与证据全部保留。", ["G1"], tables: ["budget"]));
        tables.Add(new("budget", "关联活动预算与增长", BdProvenance.AdsCampaign,
            [..DrAdColumns, new("budget", "昨日预算", "money"), new("usage", "昨日使用率", "ratio"), new("usage7", "7天加权使用率", "ratio"), new("paired7", "有预算配对天数", "count"), new("association", "ASIN归属"), new("recommendation", "建议")],
            OrderAdRows(rows), "每个活动每天使用当天记录预算，不以前值填充。缺预算/缺日不视作0；活动预算不跨币种盲加。昨日有记录的活动优先，点击查看同活动投放与广告位。"));
        return null;
    }

    private static async Task<string?> DrTargets(WorkbenchDbContext db, ShopScope shop, BdRequest request, DrPeriods p,
        BdPeriods periods, IReadOnlyList<BdAdEvidence> product, BdAdScopeSet scope, BdMoneyContext money,
        List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var read = await ReadAdFacts(db, shop, periods, request, scope, ct, p.Load);
        if (read.RowCapReached) return "投放词证据超过读取上限，未生成不完整活动分析。";
        var campRequest = request with { Level = "campaign", AdGroupId = "", TargetFamily = BdFamilies.All, TargetId = "" };
        var campaignRead = await ReadAdFacts(db, shop, periods, campRequest, scope, ct, p.Load);
        if (campaignRead.RowCapReached) return "活动证据超过读取上限。";
        var campaignCoverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Campaign(request.AdType), ct);
        var campaign = DrWindowsOf(campaignRead.Facts.Select(r => r.Fact), p, money, campaignCoverage, BdProvenance.AdsCampaign);
        var coverageByFamily = new Dictionary<string, AdCoverageFacts>();
        var rows = new List<DrTableRow>(); var dailyRows = new List<DrTableRow>();
        var starvation = false; var waste = false; decimal? targetSpend = read.Facts.Count == 0 ? null : 0m;
        foreach (var group in read.Facts.GroupBy(r => r.Key))
        {
            var first = group.First(); var family = BdAdIdentity.Family(first.ReportKind);
            if (!coverageByFamily.TryGetValue(family, out var coverage))
                coverageByFamily[family] = coverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Codes("target", family, request.AdType), ct);
            var w = DrWindowsOf(group.Select(r => r.Fact), p, money, coverage, BdProvenance.AdsTarget);
            var comparable = Covered(w.Y) && Covered(w.B7);
            var need = Covered(w.B7) ? Required(1m, w.B7.Metrics.Ratios.Cvr) : null;
            var clicks = Covered(w.Y) ? Number(w.Y.Metrics.Clicks) : null;
            var shortfall = need is not null && clicks is not null && clicks < need;
            var costShare = Covered(campaign.Y) && Covered(w.Y) ? Ratio(Number(w.Y.Metrics.AdSpend), Number(campaign.Y.Metrics.AdSpend)) : null;
            var orderShare = Covered(campaign.Y) && Covered(w.Y) ? Ratio(Number(w.Y.Metrics.AdOrders), Number(campaign.Y.Metrics.AdOrders)) : null;
            var inefficientShare = costShare is not null && orderShare is not null && costShare > orderShare;
            var bid = comparable && w.Y.Metrics.Ratios.Cvr is not null && w.B7.Metrics.Ratios.Cvr is not null &&
                w.Y.Metrics.Ratios.Cpc is not null && w.B7.Metrics.Ratios.Cpc is not null &&
                w.Y.Metrics.Ratios.Cvr >= w.B7.Metrics.Ratios.Cvr && w.Y.Metrics.Ratios.Cpc <= w.B7.Metrics.Ratios.Cpc;
            var consecutive = new List<(DateOnly Date, decimal? Clicks, decimal? Orders)>();
            for (var i = 3; i >= 0; i--)
            {
                var day = p.Date.AddDays(-i);
                var metric = DrAdWindow((day, day), group.Select(r => r.Fact), money, coverage, BdProvenance.AdsTarget);
                var valid = Covered(metric);
                consecutive.Add((day, valid ? Number(metric.Metrics.Clicks) : null, valid ? Number(metric.Metrics.AdOrders) : null));
                dailyRows.Add(new(first.Key + ":" + BdText.Date(day), DrTargetLabel(first), new()
                { ["date"] = BdText.Date(day), ["clicks"] = metric.Metrics.Clicks, ["orders"] = metric.Metrics.AdOrders }, valid ? "clear" : "insufficient", Identity: DrEntityOf(first, Association(product, request, first).Status)));
            }
            var ineffective = Covered(w.B7) && Ineffective(consecutive, p.Date, w.B7.Metrics.Ratios.Cvr);
            var association = Association(product, request, first).Status;
            var values = DrAdValues(w); var match = DrMatch(first);
            values["match"] = match; values["group"] = first.GroupName ?? first.GroupId;
            values["costShare"] = S(costShare); values["orderShare"] = S(orderShare);
            values["costShare7"] = Covered(campaign.B7) && Covered(w.B7) ? S(Ratio(Number(w.B7.Metrics.AdSpend), Number(campaign.B7.Metrics.AdSpend))) : null;
            values["orderShare7"] = Covered(campaign.B7) && Covered(w.B7) ? S(Ratio(Number(w.B7.Metrics.AdOrders), Number(campaign.B7.Metrics.AdOrders))) : null;
            values["needClicks"] = S(need); values["neededSpend"] = S(need * w.B7.Metrics.Ratios.Cpc);
            values["bidAdvice"] = bid ? "可尝试提高竞价" : "未触发或证据不足";
            values["ineffective"] = ineffective ? "连续4天零订单且达到2单点击门槛" : "未证明连续无效";
            values["searchApplicability"] = match is "auto" or "broad" or "phrase" ? "applicable" : match == "unknown" ? "unknown" : "notApplicable";
            rows.Add(new(first.Key, DrTargetLabel(first), values, ineffective ? "triggered" : shortfall || inefficientShare ? "candidate" : comparable ? "clear" : "insufficient",
                "花费占比高于订单占比仅是效率信号，不证明抢走某个词的预算。", DrEntityOf(first, association), DrTargetDrill(first)));
            nodes.Add(Node("C1:" + first.Key, "advertising", DrTargetLabel(first) + " · 点击充分性", need is null || clicks is null ? "insufficient" : shortfall ? "candidate" : "clear",
                "先按该投放词7天CVR推算一单所需点击，未达门槛不能仅凭昨天0单认定无效。", ["C1"],
                [Value("clicks", "昨日点击", clicks), Value("needed", "一单所需点击", need)], ["targets"]));
            nodes.Add(Node("G4:" + first.Key, "advertising", DrTargetLabel(first) + " · 提高竞价机会", bid ? "triggered" : !comparable || w.Y.Metrics.Ratios.Cvr is null || w.B7.Metrics.Ratios.Cvr is null || w.Y.Metrics.Ratios.Cpc is null || w.B7.Metrics.Ratios.Cpc is null ? "insufficient" : "clear",
                "昨日CVR≥7天CVR，同时昨日CPC≤7天总花费/总点击。满足时只建议尝试提高投放竞价，不把竞价等同于实际CPC。", ["G4"],
                [Value("cpc", "昨日CPC", w.Y.Metrics.Ratios.Cpc, "money"), Value("cpc7", "7天CPC", w.B7.Metrics.Ratios.Cpc, "money")], ["targets"],
                bid ? new("bid:" + first.Key, "尝试小幅提高该投放竞价") : null));
            nodes.Add(Node("C3:" + first.Key, "advertising", DrTargetLabel(first) + " · 持续无效投放", ineffective ? "triggered" : consecutive.Any(d => d.Clicks is null || d.Orders is null) || !Covered(w.B7) || w.B7.Metrics.Ratios.Cvr is not > 0m ? "insufficient" : "clear",
                "连续4个自然日每天有点击、每天订单0，且累计点击≥ceil(2/该词7天CVR)。缺日不计作零订单；最近归因仍可能变化。", ["C3", "C1:" + first.Key],
                [Value("threshold", "预期两单所需点击", Covered(w.B7) ? Required(2m, w.B7.Metrics.Ratios.Cvr) : null)], ["target-daily"],
                ineffective ? new("target:" + first.Key, "核查持续无效投放并考虑收缩") : null));
            starvation |= shortfall && comparable && w.Y.Metrics.Ratios.Cvr >= w.B7.Metrics.Ratios.Cvr;
            waste |= inefficientShare;
            targetSpend += Number(w.Y.Metrics.AdSpend);
        }
        var difference = Number(campaign.Y.Metrics.AdSpend) - targetSpend;
        rows.Add(new("campaign-remainder", "活动花费与已关联投放明细差额", new() { ["spend"] = S(difference) }, "candidate",
            "差额可能来自非当前ASIN广告组、其他报表归因或缺失明细；不能分摊、补平或指定由某个词抢走。"));
        nodes.Insert(0, Node("C0", "advertising", "当前活动转化表现", Covered(campaign.Y) && Covered(campaign.B7) && campaign.Y.Metrics.Ratios.Cvr is not null && campaign.B7.Metrics.Ratios.Cvr is not null ? campaign.Y.Metrics.Ratios.Cvr < campaign.B7.Metrics.Ratios.Cvr ? "triggered" : "clear" : "insufficient",
            "该活动自身昨日与此前7天比较；下方按广告组＋投放ID保留身份。", ["A2", "G1"],
            [Value("cvr", "昨日活动CVR", campaign.Y.Metrics.Ratios.Cvr, "ratio"), Value("cvr7", "7天活动CVR", campaign.B7.Metrics.Ratios.Cvr, "ratio")], ["targets"]));
        nodes.Add(Node("G3", "advertising", "同活动投放花费与订单占比", rows.Count > 1 ? "clear" : "insufficient",
            "昨日与7天并列查看花费占比、订单占比、转化率、所需点击和所需花费。仅同一活动内比较；订单份额不必与花费份额相等。", ["G1", "C0"], tables: ["targets"]));
        nodes.Add(Node("C2", "advertising", "活动内部预算竞争", starvation && waste ? "candidate" : "insufficient",
            "高效率词点击不足与低效率花费占用并存时提示竞争候选；仍需预算实际约束证据，不能仅由份额认定因果。新词历史未知时不直接判为抢预算者。", ["C0", "G3"],
            [Value("campaignSpend", "活动花费", Number(campaign.Y.Metrics.AdSpend), "money"), Value("targetSpend", "已关联投放明细花费", targetSpend, "money"), Value("remainder", "尚未对应差额", difference, "money")], ["targets"]));
        foreach (var rule in new[] { (Id: "C1", Title: "投放一单所需点击与花费", Table: "targets"),
            (Id: "G4", Title: "转化不降且CPC不升 → 提高竞价", Table: "targets"),
            (Id: "C3", Title: "连续4天零单与两单点击门槛", Table: "target-daily") })
            nodes.Add(Node(rule.Id, "advertising", rule.Title,
                AggregateState(nodes.Where(n => n.Id.StartsWith(rule.Id + ":", StringComparison.Ordinal))),
                "按当前活动内的真实投放逐项判定；数据不足与未触发分别保留。", [rule.Id == "G4" ? "G3" : rule.Id == "C3" ? "C1" : "C0"], tables: [rule.Table]));
        tables.Add(new("targets", "同活动广告组与投放词", BdProvenance.AdsTarget,
            [new("group", "广告组"), new("match", "匹配类型"), ..DrAdColumns, ..DrAdHistoryColumns, new("orderShare", "昨日订单占比", "ratio"), new("costShare", "昨日花费占比", "ratio"), new("orderShare7", "7天订单占比", "ratio"), new("costShare7", "7天花费占比", "ratio"), new("needClicks", "一单所需点击", "count"), new("neededSpend", "一单预计花费", "money"), new("bidAdvice", "竞价建议"), new("ineffective", "持续无效")],
            OrderAdRows(rows), "按昨日、7天、14天有记录优先排列，历史投放完整保留；无记录不是0。仅纳入当前ASIN关联组，共享组不拆分；活动预算为整活动，差额单列。"));
        tables.Add(new("target-daily", "连续4天点击／订单证据", BdProvenance.AdsTarget,
            [new("date", "日期"), new("clicks", "点击", "count"), new("orders", "订单", "count")], dailyRows.ToArray(), "必须4天都有真实点击和零订单记录；缺失不当作0。"));
        await DrPlacements(db, shop, request, p, money, nodes, tables, ct);
        await DrCampaignTerms(db, shop, request, p, periods, product, scope, money, nodes, tables, ct);
        return null;
    }

    private static async Task DrPlacements(WorkbenchDbContext db, ShopScope shop, BdRequest request, DrPeriods p,
        BdMoneyContext money, List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var codes = request.AdType == "SP" ? new[] { "041" } : request.AdType == "SB" ? ["049"] : Array.Empty<string>();
        if (codes.Length == 0)
        {
            nodes.Add(Node("C5", "advertising", "广告位变化", "notApplicable", "当前广告类型没有已定义的广告位报表，不用其他类型替代。", ["C0"]));
            return;
        }
        var raw = await Rows(db, """
            SELECT placement,business_date,currency,
                CASE WHEN count(clicks)=count(*) THEN sum(clicks) END AS clicks,
                CASE WHEN count(impressions)=count(*) THEN sum(impressions) END AS impressions,
                CASE WHEN count(ad_orders)=count(*) THEN sum(ad_orders) END AS ad_orders,
                CASE WHEN count(cost)=count(*) THEN sum(abs(cost)) END AS cost,
                CASE WHEN count(ad_sales)=count(*) THEN sum(ad_sales) END AS ad_sales
            FROM mart.reporting_ad_daily WHERE source_account=@account AND market_id=@market AND campaign_id=@campaign
                AND ad_type=@type AND report_kind='placement' AND business_date BETWEEN @start AND @end
            GROUP BY placement,business_date,currency ORDER BY placement,business_date
            """, new Dictionary<string, object?> { ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["campaign"] = request.CampaignId,
                ["type"] = request.AdType, ["start"] = p.Load.Start, ["end"] = p.Date }, ct);
        var coverage = await ReadAdCoverage(db, shop, p.Load, codes, ct);
        var rows = new List<DrTableRow>(); var missingOpportunity = false;
        foreach (var group in raw.GroupBy(r => r.S("placement") ?? "unknown"))
        {
            var facts = group.Select(r => new BdAdFact((DateOnly)r["business_date"]!, r.S("currency"), Currency.Month((DateOnly)r["business_date"]!),
                r.N("impressions"), r.N("clicks"), r.N("ad_orders"), r.N("cost"), r.N("ad_sales"))).ToArray();
            var w = DrWindowsOf(facts, p, money, coverage, "mart.reporting_ad_daily report_kind=placement");
            var missed = Covered(w.Y) && Covered(w.B7) && Number(w.Y.Metrics.Clicks) == 0 && Number(w.B7.Metrics.Clicks) > 0;
            missingOpportunity |= missed;
            var values = DrAdValues(w); values["dailyClicks7"] = Covered(w.B7) ? S(Number(w.B7.Metrics.Clicks) / 7m) : null;
            values["dailyClicks14"] = Covered(w.B14) ? S(Number(w.B14.Metrics.Clicks) / 14m) : null;
            var label = group.Key switch { "Top of Search on-Amazon" => "搜索顶部", "Other on-Amazon" => "其余搜索位置", "Detail Page on-Amazon" => "商品页面", _ => group.Key };
            rows.Add(new(group.Key, label, values, missed ? "candidate" : Covered(w.Y) ? "clear" : "insufficient",
                "活动级广告位上下文，不按投放词或ASIN分配。", new(request.AdType, request.CampaignId, null, null, null, null, null, facts.Select(f => f.Currency).Distinct().ToArray() is [var currency] ? currency : null, "campaignContext")));
        }
        tables.Add(new("placements", "广告位：昨日／7天／14天", "同活动placement粒度，三个窗口不相加",
            [..DrAdColumns, new("dailyClicks7", "7天日均点击", "count"), new("clicks14", "14天点击", "count"), new("orders14", "14天订单", "count"), new("cvr14", "14天CVR", "ratio"), new("dailyClicks14", "14天日均点击", "count")],
            rows.ToArray(), "顶部／其余／商品页面按来源位置展示。昨日已知0点击且基准有点击时标为机会缺口；缺行不是0，不认定它必然导致少单。"));
        nodes.Add(Node("C5", "advertising", "广告位流量与转化迁移", missingOpportunity ? "candidate" : rows.Count == 0 ? "insufficient" : "clear",
            "对比各广告位昨日、此前7/14天的点击、订单和CVR，区分位置流量缺口与转化下降；这里只形成机会提示。", ["C0"], tables: ["placements"]));
    }
}
