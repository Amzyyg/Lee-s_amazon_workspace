using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Modules.DrEvaluate;

namespace Yfn.Workbench.Api.Modules;

public static partial class BusinessDiagnosticsQueries
{
    private static async Task DrCampaignTerms(WorkbenchDbContext db, ShopScope shop, BdRequest request,
        DrPeriods p, BdPeriods periods, IReadOnlyList<BdAdEvidence> product, BdAdScopeSet scope, BdMoneyContext money,
        List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var query = request with { Level = "searchTerm", AdGroupId = "", TargetFamily = BdFamilies.All, TargetId = "" };
        var read = await ReadAdFacts(db, shop, periods, query, scope, ct, p.Load);
        var coverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Codes("searchTerm", BdFamilies.All, request.AdType), ct);
        var rows = new List<DrTableRow>();
        if (!read.RowCapReached)
        foreach (var group in read.Facts.Where(r => r.Fact.Date >= p.Load.Start).GroupBy(r => DailyReviewTermKey(r.SearchTerm), StringComparer.Ordinal))
        {
            if (group.Key.Length == 0) continue;
            var w = DrWindowsOf(group.Select(r => r.Fact), p, money, coverage, BdProvenance.AdsSearchTerm);
            var association = group.Any(r => Association(product, query, r).Status == "mixed") ? "mixed" : "single";
            var currency = money.Converting ? money.Target : group.Select(r => r.Currency).Distinct().ToArray() is [var only] ? only : null;
            rows.Add(new(BdAdIdentity.Key(request.AdType, request.CampaignId, group.Key), group.Key, DrAdValues(w),
                Covered(w.Y) ? "clear" : "insufficient", "同一活动的全部当前ASIN关联广告组/投放合并；不是单个投放词子集。",
                new(request.AdType, request.CampaignId, null, null, null, group.Key, null, currency, association)));
        }
        tables.Add(new("campaign-search-terms", "本活动整体搜索词与JEV词义", BdProvenance.AdsSearchTerm,
            [..DrAdColumns, ..DrAdHistoryColumns], OrderAdRows(rows), read.RowCapReached ? "超过广告读取上限，未返回截断统计，无法计算本活动整体词义占比。" :
                "当前ASIN关联组内按精确搜索词汇总，JEV需显式读取缓存/判断；不相关点击占比以当前完整已返回词集合为分母，并单列未判断点击占比。共享组不拆分。"));
        nodes.Add(Node("C4campaign", "advertising", "活动整体搜索词与词义相关性", read.RowCapReached || rows.Count == 0 ? "insufficient" : "clear",
            "在本活动所有已关联投放来源中判断搜索词整体表现；词义未知必须单列，不能当作相关。JEV不会因打开页面自动付费。", ["C0"], tables: ["campaign-search-terms"]));
    }

    // Comparison key deliberately excludes campaign/group/target IDs. Source identities remain on every evidence row.
    public static string DailyReviewTermKey(string? term) => (term ?? "").Trim();
    private static async Task<string?> DrSearchTerms(WorkbenchDbContext db, ShopScope shop, BdRequest request,
        DrPeriods p, BdPeriods periods, IReadOnlyList<BdAdEvidence> product, BdAdScopeSet scope, BdMoneyContext money,
        List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var parentRead = await ReadAdFacts(db, shop, periods, request with { Level = "target" }, scope, ct, p.Load);
        var currentRead = await ReadAdFacts(db, shop, periods, request, scope, ct, p.Load);
        if (parentRead.RowCapReached || currentRead.RowCapReached) return "搜索词或父投放证据超过读取上限，未以截断数据计算占比。";
        var parents = parentRead.Facts.Where(r => r.Fact.Date >= p.Load.Start).ToArray();
        var parent = parents.FirstOrDefault();
        var targetCoverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Codes("target", request.TargetFamily, request.AdType), ct);
        var pw = DrWindowsOf(parents.Select(r => r.Fact), p, money, targetCoverage, BdProvenance.AdsTarget);
        var match = parent is null ? "unknown" : DrMatch(parent);
        var applicable = match is "auto" or "broad" or "phrase";
        var parentCvr = Covered(pw.Y) ? pw.Y.Metrics.Ratios.Cvr : null;
        var threshold = applicable ? SearchThreshold(parentCvr) : null;
        var current = currentRead.Facts.Where(r => r.Fact.Date >= p.Load.Start).ToArray();
        var terms = current.Select(r => DailyReviewTermKey(r.SearchTerm)).Where(t => t.Length > 0).ToHashSet(StringComparer.Ordinal);
        var full = terms.Count == 0 ? new AdFactRead([], false) : await ReadAdFacts(db, shop, periods,
            request with { CampaignId = "", AdGroupId = "", TargetId = "", TargetFamily = BdFamilies.All }, scope, ct, p.Load);
        if (full.RowCapReached) return "同ASIN跨活动搜索词证据超过读取上限，未把当前活动数值冒充全局值。";
        var related = full.Facts.Where(r => r.Fact.Date >= p.Load.Start && terms.Contains(DailyReviewTermKey(r.SearchTerm))).ToArray();
        var currentCoverage = await ReadAdCoverage(db, shop, p.Load, BdInterfaces.Codes("searchTerm", request.TargetFamily, request.AdType), ct);
        var allCodes = BdInterfaces.Codes("searchTerm", BdFamilies.All, request.AdType);
        var allCoverage = await ReadAdCoverage(db, shop, p.Load, allCodes, ct);
        var searchRows = new List<DrTableRow>(); var crossRows = new List<DrTableRow>(); var sourceRows = new List<DrTableRow>();
        var aggregate = current.GroupBy(r => DailyReviewTermKey(r.SearchTerm), StringComparer.Ordinal).Where(g => g.Key.Length > 0)
            .Select(g => (Term: g.Key, Rows: g.ToArray(), Windows: DrWindowsOf(g.Select(r => r.Fact), p, money, currentCoverage, BdProvenance.AdsSearchTerm)))
            .ToArray();
        var maxClicks = aggregate.Select(g => Number(g.Windows.Y.Metrics.Clicks)).Where(v => v is not null).DefaultIfEmpty(null).Max();
        decimal? inefficientClicks = aggregate.Length == 0 ? null : 0m;
        var counted = true;
        var crossBranches = new Dictionary<string, List<string>>(StringComparer.Ordinal)
            { ["zero"] = [], ["preserve"] = [], ["poor"] = [] };
        foreach (var item in aggregate)
        {
            var first = item.Rows[0]; var w = item.Windows;
            var allRows = related.Where(r => DailyReviewTermKey(r.SearchTerm) == item.Term).ToArray();
            var campaignRows = allRows.Where(r => r.CampaignId == request.CampaignId).ToArray();
            var aw = DrWindowsOf(allRows.Select(r => r.Fact), p, money, allCoverage, BdProvenance.AdsSearchTerm);
            var cw = DrWindowsOf(campaignRows.Select(r => r.Fact), p, money, allCoverage, BdProvenance.AdsSearchTerm);
            var clicks = Number(w.Y.Metrics.Clicks); var orders = Number(w.Y.Metrics.AdOrders);
            var share = Covered(pw.Y) && Covered(w.Y) ? Ratio(clicks, Number(pw.Y.Metrics.Clicks)) : null;
            var enough = applicable && Covered(w.Y) && threshold is not null && clicks >= threshold && orders == 0;
            var concentration = applicable && Covered(w.Y) && parentCvr == 0 && orders == 0 && clicks is > 0 && clicks == maxClicks;
            var candidate = enough || concentration;
            if (!Covered(w.Y) || clicks is null) counted = false;
            if (candidate) inefficientClicks += clicks;
            var values = DrAdValues(w);
            values["clickShare"] = S(share); values["threshold"] = S(threshold); values["parentCvr"] = S(parentCvr);
            values["assessment"] = !applicable ? match == "unknown" ? "匹配类型未知" : "精准/非适用投放不套此规则"
                : enough ? "达到点击门槛且零订单，待核无效来源" : concentration ? "父投放零转化，主要点击集中来源待核" : "未触发或样本不足";
            var association = Association(product, request, first).Status;
            var identity = DrEntityOf(first, association) with { SearchTerm = item.Term };
            var key = BdAdIdentity.Key(first.Key, item.Term);
            searchRows.Add(new(key, item.Term, values,
                !applicable ? match == "unknown" ? "insufficient" : "notApplicable" : candidate ? "candidate" : Covered(w.Y) ? "clear" : "insufficient",
                "同一原文去首尾空白后比较，保留大小写、内部空格和词序；不可把精准投放套用扩词门槛。", identity));
            var baseParentCvr = Covered(pw.B7) ? pw.B7.Metrics.Ratios.Cvr : null;
            var zeroAcross = Covered(aw.B7) && Number(aw.B7.Metrics.AdOrders) == 0 && Number(aw.B7.Metrics.Clicks) is > 0m;
            var preserve = Number(aw.Y.Metrics.AdOrders) > 0 && Covered(aw.B7) && aw.B7.Metrics.Ratios.Cvr is not null && baseParentCvr is not null && aw.B7.Metrics.Ratios.Cvr >= baseParentCvr;
            var poor = Covered(aw.B7) && aw.B7.Metrics.Ratios.Cvr is not null && baseParentCvr is not null && aw.B7.Metrics.Ratios.Cvr < baseParentCvr;
            foreach (var branch in new[] { (Id: "zero", Hit: zeroAcross, Known: Covered(aw.B7) && Number(aw.B7.Metrics.AdOrders) is not null && Number(aw.B7.Metrics.Clicks) is not null),
                (Id: "preserve", Hit: preserve, Known: Covered(aw.Y) && Number(aw.Y.Metrics.AdOrders) is not null && Covered(aw.B7) && aw.B7.Metrics.Ratios.Cvr is not null && baseParentCvr is not null),
                (Id: "poor", Hit: poor, Known: Covered(aw.B7) && aw.B7.Metrics.Ratios.Cvr is not null && baseParentCvr is not null) })
                crossBranches[branch.Id].Add(!branch.Known ? "insufficient" : branch.Hit ? branch.Id == "preserve" ? "triggered" : "candidate" : "clear");
            var verdict = zeroAcross ? "7天已知点击但无订单：无效候选" : preserve ? "跨活动有成交且基准表现不低：保留观察"
                : poor ? "7天表现低于父投放基准：健康度待核" : "证据不足以判定去留";
            crossRows.Add(new(key, item.Term, new()
            {
                ["campaignClicks"] = cw.Y.Metrics.Clicks, ["campaignOrders"] = cw.Y.Metrics.AdOrders,
                ["allClicks"] = aw.Y.Metrics.Clicks, ["allOrders"] = aw.Y.Metrics.AdOrders, ["allCvr"] = S(aw.Y.Metrics.Ratios.Cvr),
                ["allClicks7"] = aw.B7.Metrics.Clicks, ["allOrders7"] = aw.B7.Metrics.AdOrders, ["allCvr7"] = S(aw.B7.Metrics.Ratios.Cvr),
                ["parentCvr7"] = S(baseParentCvr), ["coverage7"] = aw.B7.Metrics.Coverage.State, ["verdict"] = verdict
            }, zeroAcross || poor ? "candidate" : preserve ? "clear" : "insufficient", "当前活动范围与全ASIN范围是两组独立汇总，不是同一个活动的两份副本。共享广告组只计一次。", identity));
            foreach (var source in allRows.GroupBy(r => BdAdIdentity.Key(r.AdType, r.CampaignId, r.GroupId, BdAdIdentity.Family(r.ReportKind), BdAdIdentity.TargetId(r.ReportKind, r.KeywordId, r.TargetId), item.Term)))
            {
                var sf = source.First();
                var sw = DrWindowsOf(source.Select(r => r.Fact), p, money, allCoverage, BdProvenance.AdsSearchTerm);
                var sv = DrAdValues(sw); sv["campaign"] = sf.CampaignName ?? sf.CampaignId;
                sv["group"] = sf.GroupName ?? sf.GroupId; sv["target"] = DrTargetLabel(sf); sv["term"] = item.Term;
                sourceRows.Add(new(source.Key, item.Term, sv, Covered(sw.Y) ? "clear" : "insufficient", Identity: DrEntityOf(sf, Association(product, request, sf).Status)));
            }
        }
        var badShare = counted ? Ratio(inefficientClicks, Number(pw.Y.Metrics.Clicks)) : null;
        nodes.Add(Node("C4", "advertising", "搜索词来源诊断", !applicable ? match == "unknown" ? "insufficient" : "notApplicable" : searchRows.Any(r => r.State == "candidate") ? "candidate" : parentCvr is null ? "insufficient" : "clear",
            "仅自动/广泛/词组。父投放昨日CVR>0时加1个百分点，所需点击向上取整（5%→6%→17）；父CVR=0则展示点击集中来源，不凭空设置全词无效阈值。", ["C0"],
            [Value("parentCvr", "父投放昨日CVR", parentCvr, "ratio"), Value("threshold", "搜索词所需点击", threshold), Value("candidateShare", "达到规则的零转化来源点击占比", badShare, "ratio")], ["search-terms"]));
        nodes.Add(Node("C4a", "advertising", "跨活动健康度与JEV词义", crossRows.Count == 0 ? "insufficient" : "candidate",
            "当前活动与同ASIN全部关联活动并列，结合7天历史判断，不能因某活动昨天0单就否定整个词。JEV语义判断只读已有缓存，人工点击才调用；未判断不是相关，也不是不相关。JEV自己的7/30/60天日期另列，不冒充本模块7/14天。", ["C4"], tables: ["cross-campaign", "term-sources"]));
        var mode = match == "unknown" || applicable && parentCvr is null ? "unknown" : !applicable ? "exact" : parentCvr > 0 ? "positive" : "zero";
        foreach (var branch in new[] { (Id: "positive", Title: "父投放CVR>0：加1个百分点筛词"),
            (Id: "zero", Title: "父投放CVR=0：查看点击集中来源"), (Id: "exact", Title: "精准／非适用投放：不套扩词门槛") })
            nodes.Add(Node("C4-" + branch.Id, "advertising", branch.Title, BranchState(mode, branch.Id),
                "只按当前精确投放的匹配方式和昨日CVR选择分支；数据不足不补0。", ["C4"], tables: ["search-terms"]));
        foreach (var branch in new[] { (Id: "zero", Title: "整体7天有点击零单 → 无效候选"),
            (Id: "preserve", Title: "跨活动有成交且历史不低 → 保留观察"), (Id: "poor", Title: "历史低于父投放基准 → 健康度待核") })
            nodes.Add(Node("C4a-" + branch.Id, "advertising", branch.Title, AggregateState(crossBranches[branch.Id]),
                "当前活动、ASIN关联活动整体和7天历史分别比较；搜索词原文及真实来源保留，不自动否定。", ["C4a"], tables: ["cross-campaign", "term-sources"]));
        tables.Add(new("search-terms", "当前投放词的搜索来源", BdProvenance.AdsSearchTerm,
            [..DrAdColumns, ..DrAdHistoryColumns, new("clickShare", "占父投放点击", "ratio"), new("parentCvr", "父投放CVR", "ratio"), new("threshold", "点击筛查门槛", "count"), new("assessment", "筛查结果")],
            OrderAdRows(searchRows), "按昨日、7天、14天有记录优先排列，不丢弃历史词；点击足够不保证成交，规则筛查、JEV词义与跨活动实绩分别呈现。"));
        tables.Add(new("cross-campaign", "同词跨活动：当前活动／ASIN整体／7天", "同来源账户+站点+ASIN关联组+实际广告类型+精确搜索词；去除活动ID作为比较键",
            [new("campaignClicks", "当前活动昨日点击", "count"), new("campaignOrders", "当前活动昨日订单", "count"), new("allClicks", "ASIN整体昨日点击", "count"), new("allOrders", "ASIN整体昨日订单", "count"), new("allCvr", "ASIN整体昨日CVR", "ratio"), new("allClicks7", "整体7天点击", "count"), new("allOrders7", "整体7天订单", "count"), new("allCvr7", "整体7天CVR", "ratio"), new("parentCvr7", "父投放7天CVR", "ratio"), new("coverage7", "7天覆盖"), new("verdict", "判断")],
            crossRows.ToArray(), "例：当前活动30/1、整体60/1、7天100/1需关注；单活动15/0但整体有成交可能保留；整体7天60/0需排查。不是固定点击数字的硬编码规则。"));
        tables.Add(new("term-sources", "跨活动搜索词来源明细", BdProvenance.AdsSearchTerm,
            [new("campaign", "活动"), new("group", "广告组"), new("target", "投放"), new("term", "搜索词"), ..DrAdColumns], sourceRows.ToArray(),
            "保留真实活动、广告组、family、投放ID；同名不同ID不误合并。同ASIN共享广告组仍为整组上下文，不拆分花费。"));
        return null;
    }
}
