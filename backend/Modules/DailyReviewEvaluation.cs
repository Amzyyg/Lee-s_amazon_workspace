using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

public static class DrEvaluate
{
    public static decimal? Number(string? value) => decimal.TryParse(value, NumberStyles.Number,
        CultureInfo.InvariantCulture, out var number) ? number : null;
    public static string? S(decimal? value) => BdText.Money(value);
    public static decimal? Ratio(decimal? numerator, decimal? denominator) =>
        numerator is >= 0m && denominator is > 0m ? numerator / denominator : null;
    public static string Compare(decimal? current, decimal? baseline) => current is null || baseline is null
        ? "unknown" : current > baseline ? "higher" : current < baseline ? "lower" : "equal";
    // Missing unrelated fields (e.g. refunds) do not invalidate a known click/order comparison.
    public static bool Covered(BdWindowMetricsDto window) =>
        window.Metrics.Coverage.PresentDays == window.Window.Days &&
        !window.Metrics.Coverage.ReasonCodes.Contains(BdCodes.PublicationNotVerified);
    public static decimal? Required(decimal? orders, decimal? rate) =>
        orders is >= 0m && rate is > 0m ? decimal.Ceiling(orders.Value / rate.Value) : null;
    public static DrValue Value(string key, string label, decimal? value, string unit = "count") => new(key, label, S(value), unit);
    public static DrNode Node(string id, string lane, string title, string state, string detail,
        string[] parents, DrValue[]? values = null, string[]? tables = null, DrAction? action = null) =>
        new(id, lane, title, state, detail, parents, values ?? [], tables ?? [], action);

    public static string AggregateState(IEnumerable<DrNode> nodes) => AggregateState(nodes.Select(n => n.State));
    public static string AggregateState(IEnumerable<string> values)
    {
        var states = values.ToArray();
        return states.Contains("triggered") ? "triggered" : states.Contains("candidate") ? "candidate"
            : states.Length == 0 || states.Contains("insufficient") ? "insufficient"
            : states.All(s => s == "notApplicable") ? "notApplicable" : "clear";
    }
    public static string DataNote(BdWindowMetricsDto window)
    {
        var c = window.Metrics.Coverage;
        var parts = new List<string>();
        if (c.ReasonCodes.Contains(BdCodes.PublicationNotVerified)) parts.Add("报表发布覆盖不足");
        if (c.PresentDays == 0) parts.Add("当前对象无记录（非0）");
        else if (c.PresentDays < window.Window.Days) parts.Add($"仅{c.PresentDays}/{window.Window.Days}天有记录");
        if (c.ReasonCodes.Contains(BdCodes.MissingAdValues)) parts.Add("源字段缺失");
        if (c.ReasonCodes.Contains(BdCodes.MissingFx)) parts.Add("币种或月汇率缺失");
        if (c.ReasonCodes.Contains(BdCodes.MixedCurrencyOriginal)) parts.Add("原币不可混加");
        if (parts.Count == 0 && window.Metrics.Ratios.Cvr is null) parts.Add("零点击或点击／订单未知，转化率不可算");
        return parts.Count == 0 ? "已有完整记录" : string.Join("，", parts);
    }

    public static DrTableRow[] OrderAdRows(IEnumerable<DrTableRow> rows)
    {
        static int Rank(DrTableRow row)
        {
            if (row.Key == "campaign-remainder") return 4;
            var suffixes = new[] { "", "7", "14" };
            for (var i = 0; i < suffixes.Length; i++)
                if (new[] { "clicks", "impressions", "orders", "spend" }
                    .Any(key => row.Values.GetValueOrDefault(key + suffixes[i]) is not null)) return i;
            return 3;
        }
        return rows.OrderBy(Rank).ToArray();
    }

    public static DrSummary Summary(string asin, string? title, string? image, string? currency,
        BdWindowMetricsDto yesterday, BdWindowMetricsDto d7, BdWindowMetricsDto d14)
    {
        var y = yesterday.Metrics; var b = d7.Metrics;
        var daily = Covered(d7) && Number(b.Units) is >= 0m ? Number(b.Units) / 7m : null;
        var units = Covered(yesterday) ? Number(y.Units) : null;
        var price = Covered(yesterday) ? Ratio(Number(y.ActualSales), Number(y.Units)) : null;
        var basePrice = Covered(d7) ? Ratio(Number(b.ActualSales), Number(b.Units)) : null;
        var np = Covered(yesterday) ? Number(y.NetProfit) : null;
        return new(asin, title, image, currency, yesterday, d7, d14, S(daily), S(price), S(basePrice),
            units is null || daily is null ? "unknown" : units >= daily ? "normal" : "low",
            np is null ? "unknown" : np > 0 ? "profit" : np < 0 ? "loss" : "breakeven",
            Covered(yesterday) && Covered(d7) ? Compare(y.Ratios.Cvr, b.Ratios.Cvr) : "unknown",
            Compare(price, basePrice), Planning(yesterday, d7, daily));
    }

    public static DrPlanning Planning(BdWindowMetricsDto yesterday, BdWindowMetricsDto d7, decimal? daily)
    {
        var y = yesterday.Metrics; var b = d7.Metrics;
        var reasons = new List<string>();
        var totalOrders = Number(b.Orders); var adOrders = Number(b.AdOrders);
        var share = Covered(d7) ? Ratio(adOrders, totalOrders) : null;
        if (share > 1) { share = null; reasons.Add("adOrdersExceedTotalOrders"); }
        var organic = Covered(d7) && totalOrders is >= 0m && adOrders is >= 0m && adOrders <= totalOrders
            ? totalOrders - adOrders : null;
        decimal? target = daily is >= 0m and <= 1m ? 1m
            : daily is > 1m && share is not null ? decimal.Round(daily.Value * share.Value, 0, MidpointRounding.AwayFromZero) : null;
        var clicks = Covered(d7) ? Required(target, b.Ratios.Cvr) : null;
        var impressions = Covered(d7) ? Required(clicks, b.Ratios.Ctr) : null;
        if (daily is null) reasons.Add("dailyUnitsUnavailable");
        if (daily > 1 && share is null) reasons.Add("orderShareUnavailable");
        if (clicks is null) reasons.Add("positiveBaselineCvrRequired");
        if (impressions is null) reasons.Add("positiveBaselineCtrRequired");
        var clickGap = Covered(yesterday) && Number(y.Clicks) is { } c && clicks is { } nc ? Math.Max(0, nc - c) : (decimal?)null;
        var impressionGap = Covered(yesterday) && Number(y.Impressions) is { } i && impressions is { } ni ? Math.Max(0, ni - i) : (decimal?)null;
        return new(share, S(organic), S(target), S(clicks), S(impressions), S(clickGap), S(impressionGap),
            clickGap is null || impressionGap is null ? "insufficient" : clickGap > 0 || impressionGap > 0 ? "shortfall" : "adequate",
            "基准不含分析日；日均≤1按争取1单广告成交，日均>1按日均销量×真实广告订单占比四舍五入。占比用广告订单/总订单，不改写历史归因。点击与曝光向上取整；期望值不是成交保证。",
            reasons.ToArray());
    }

    public static DrLoss Loss(BdWindowMetricsDto window)
    {
        var m = window.Metrics;
        var np = Covered(window) ? Number(m.NetProfit) : null;
        var refund = Number(m.RefundAmount);
        var ad = Number(m.AdSpend);
        // Source refund sign is retained in metrics; an addback is the magnitude of the reported refund amount.
        var r = refund is { } rf ? Math.Abs(rf) : (decimal?)null;
        var a = ad is { } spend ? Math.Abs(spend) : (decimal?)null;
        var afterRefund = np + r;
        var afterAds = afterRefund + a;
        var state = np is null ? "insufficient" : np == 0 ? "breakeven" : np > 0 ? "notLoss"
            : r is null ? "insufficient"
            : afterRefund > 0 ? "refund" : afterRefund == 0 ? "breakeven"
            : a is null ? "insufficient" : afterAds > 0 ? r > 0 ? "refundAndAdvertising" : "advertising"
            : afterAds == 0 ? "breakeven" : "pricingCandidate";
        return new(state, S(np), S(r), S(a), S(afterRefund), S(afterAds), Ratio(r, r + a), Ratio(a, r + a),
            "用户已确认净利润包含退款销售金额和广告费；按同日同ASIN同币种依次加回，不再次扣减。占比为退款/(退款+广告)与广告/(退款+广告)，不是唯一因果分摊。加回仍亏仅提示定价/成本待核实；来源退款正负号原值保留于指标表。恰好为0单列盈亏平衡。");
    }

    public static string PriceAdvice(string vs7, string vs14) => (vs7, vs14) switch
    {
        ("higher", "higher") => "raise",
        ("higher", "lower") => "suggestRaise",
        ("equal", "equal") => "smallRaise",
        ("lower", "lower") => "none",
        ("unknown", _) or (_, "unknown") => "insufficient",
        _ => "undefined"
    };
    public static string PriceAdviceLabel(string value) => value switch
    {
        "raise" => "涨价动作", "suggestRaise" => "建议涨价", "smallRaise" => "建议小幅涨价",
        "none" => "不建议涨价", "undefined" => "该组合未定义涨价规则", _ => "数据不足"
    };
    public static bool Ineffective(IReadOnlyList<(DateOnly Date, decimal? Clicks, decimal? Orders)> days,
        DateOnly date, decimal? baselineCvr)
    {
        var threshold = Required(2m, baselineCvr);
        if (threshold is null) return false;
        decimal clicks = 0;
        for (var offset = 0; offset < 4; offset++)
        {
            var matching = days.Where(d => d.Date == date.AddDays(-offset)).ToArray();
            if (matching.Length != 1 || matching[0].Clicks is not > 0 || matching[0].Orders != 0) return false;
            clicks += matching[0].Clicks!.Value;
        }
        return clicks >= threshold;
    }
    public static decimal? SearchThreshold(decimal? parentCvr) => parentCvr is > 0m
        ? Required(1m, parentCvr + .01m) : null;

    public static DrNode[] Nodes(DrSummary row, DrLoss loss)
    {
        var y = row.Yesterday.Metrics; var b = row.D7.Metrics;
        var n = new List<DrNode>
        {
            Node("S0", "sales", "销量筛查", row.SalesState == "unknown" ? "insufficient" : row.SalesState == "low" ? "triggered" : "clear",
                row.SalesState == "normal" ? "销量正常，进入增长与广告预算分析。" : row.SalesState == "low" ? "销量低于此前7天日均，同时检查价格、转化和流量。" : "缺少完整同范围销量证据。", [],
                [Value("units", "昨日销量", Number(y.Units)), Value("dailyUnits7", "7天日均销量", Number(row.DailyUnits7))]),
            Node("L1", "sales", "广告／自然订单结构", row.Planning.ObservedAdShare is null ? "insufficient" : "clear",
                "观察归因与经营目标分别展示；不把自然订单改写为广告订单。", ["S0"],
                [Value("share", "真实广告订单占比", row.Planning.ObservedAdShare, "ratio"), Value("organic", "7天自然订单", Number(row.Planning.ObservedOrganicOrders7))]),
            Node("L2", "sales", "成交均价与库存", row.PriceComparison == "unknown" ? "insufficient" : row.PriceComparison == "higher" ? "candidate" : "clear",
                "实际销售额÷销量与此前7天加权成交均价比较。成交均价变化不直接证明挂牌价修改，也不能推测人为涨价动机；库存与可售天数作为联合证据，60天不是自动涨价阈值。", ["S0"],
                [Value("price", "昨日成交均价", Number(row.RealizedPrice), "money"), Value("basePrice", "7天成交均价", Number(row.BaselinePrice), "money")]),
            Node("L3", "sales", "转化率变化", row.CvrComparison == "unknown" ? "insufficient" : row.CvrComparison == "lower" ? "triggered" : "clear",
                "订单合计÷点击合计，直接比较，不平均每日转化率、不加容差。下降时联动价格、口碑与广告活动。", ["S0"],
                [Value("yCvr", "昨日广告转化率", y.Ratios.Cvr, "ratio"), Value("bCvr", "7天广告转化率", b.Ratios.Cvr, "ratio")]),
            Node("L4", "sales", "成交流量是否足够", row.Planning.State == "insufficient" ? "insufficient" : row.Planning.State == "shortfall" ? "triggered" : "clear",
                row.Planning.Definition, ["S0", "L1"],
                [Value("targetOrders", "目标广告单", Number(row.Planning.TargetAdOrders)), Value("needClicks", "所需点击", Number(row.Planning.RequiredClicks)), Value("clicks", "昨日点击", Number(y.Clicks)), Value("needImpressions", "所需曝光", Number(row.Planning.RequiredImpressions)), Value("impressions", "昨日曝光", Number(y.Impressions))]),
            Node("L7", "sales", "低销量经营目标假设", Number(row.DailyUnits7) is null ? "insufficient" : "clear",
                "≤1单日均按争取1单广告成交；其他按日均销量×实际广告订单占比四舍五入（1.2→1，1.5→2）。这不是观测订单。", ["L1"],
                [Value("plannedOrders", "规划广告单", Number(row.Planning.TargetAdOrders))]),
            Node("P0", "profit", "利润与7天变化", row.ProfitState == "unknown" ? "insufficient" : row.ProfitState == "loss" ? "triggered" : "clear",
                "昨日盈亏独立显示，7天逐日净利润可识别持续亏损；好转/变差用昨日净利润对比此前7天日均，不声称每天单调变化。", [],
                [Value("profit", "昨日净利润", Number(y.NetProfit), "money"), Value("dailyProfit7", "7天日均净利润", Covered(row.D7) ? Number(b.NetProfit) / 7m : null, "money")], ["daily"]),
            Node("R0", "profit", "退款→广告→定价亏损分析", row.ProfitState == "unknown" ? "insufficient" : row.ProfitState != "loss" ? "notApplicable" : loss.State == "insufficient" ? "insufficient" : loss.State == "pricingCandidate" ? "candidate" : "triggered",
                loss.Definition, ["P0"], [Value("refund", "退款金额加回", Number(loss.RefundAmount), "money"), Value("afterRefund", "加回退款后", Number(loss.AfterRefund), "money"), Value("ads", "广告费加回", Number(loss.AdSpend), "money"), Value("afterAds", "再加回广告后", Number(loss.AfterAdvertising), "money"), Value("refundShare", "退款加回项占比", loss.RefundShare, "ratio"), Value("adShare", "广告加回项占比", loss.AdvertisingShare, "ratio")]),
            Node("A0", "advertising", "广告表现", !Covered(row.Yesterday) || Number(y.Impressions) is null || Number(y.Clicks) is null || y.Ratios.Cvr is null ? "insufficient" : "clear", "曝光→点击→转化，与销量和利润复用同一广告诊断链。近期归因可能尚未成熟。", [],
                [Value("impressions", "曝光", Number(y.Impressions)), Value("clicks", "点击", Number(y.Clicks)), Value("cvr", "转化率", y.Ratios.Cvr, "ratio")]),
            Node("A1", "advertising", "曝光与点击缺口", row.Planning.State == "insufficient" ? "insufficient" : row.Planning.State == "shortfall" ? "triggered" : "clear",
                "所需点击=ceil(目标广告单/7天CVR)；所需曝光=ceil(所需点击/7天CTR)。零/未知转化率不能推算有限点击数。", ["A0", "L4"],
                [Value("clickGap", "点击缺口", Number(row.Planning.ClickGap)), Value("impressionGap", "曝光缺口", Number(row.Planning.ImpressionGap))]),
            Node("A2", "advertising", "转化下降定位", row.CvrComparison == "lower" ? "triggered" : row.CvrComparison == "unknown" ? "insufficient" : "clear",
                "活动→广告组／投放词→预算分配、持续无效投放、搜索词、广告位，逐层读取。", ["A0", "L3"]),
            Node("G1", "advertising", "预算增长机会", "notLoaded", "展开关联活动后，检查整体及单活动预算使用率与同粒度转化率。", ["S0", "P0", "A0"], tables: ["budget"]),
            Node("C0", "advertising", "活动与投放诊断", "notLoaded", "点击一个活动读取其投放词和广告位；不同活动预算不混算。", ["A2", "G1"])
        };
        var external = row.SalesState == "low" && row.PriceComparison == "equal" && row.CvrComparison is "higher" or "equal" && row.Planning.State == "adequate";
        n.Add(Node("L6", "sales", "市场大盘／新竞对待核实", external ? "candidate" : "clear",
            "售价未变、转化不降且广告流量足够但销量下降时进入此分支；这只能形成候选解释，不能排除自然流量变化或随机波动。需对应站点/品类的独立市场或竞品证据，当前不自动采集。", ["L2", "L3", "L4"],
            action: external ? new("market:" + row.Asin, "核查市场趋势与新竞对") : null));
        var vs14 = Covered(row.Yesterday) && Covered(row.D14) ? Compare(y.Ratios.Cvr, row.D14.Metrics.Ratios.Cvr) : "unknown";
        var advice = PriceAdvice(row.CvrComparison, vs14);
        n.Add(Node("P1", "profit", "售价增长矩阵", row.ProfitState == "unknown" ? "insufficient" : row.ProfitState != "profit" ? "notApplicable" : advice is "insufficient" or "undefined" ? "insufficient" : advice == "none" ? "clear" : "triggered",
            PriceAdviceLabel(advice) + "；只给运营建议，不自动改价。未定义的5种组合不补猜规则。", ["P0", "L3"],
            [Value("yCvr", "昨日CVR", y.Ratios.Cvr, "ratio"), Value("d7Cvr", "此前7天CVR", b.Ratios.Cvr, "ratio"), Value("d14Cvr", "此前14天CVR", row.D14.Metrics.Ratios.Cvr, "ratio")], ["price-matrix"],
            row.ProfitState == "profit" && advice is "raise" or "suggestRaise" or "smallRaise" ? new("price:" + row.Asin, PriceAdviceLabel(advice)) : null));
        AddBranches(n, row, loss);
        return n.ToArray();
    }

    public static string BranchState(string observed, string expected, bool? applicable = true,
        string matchedState = "triggered") => applicable == false ? "notApplicable"
        : applicable is null || observed is "unknown" or "insufficient" ? "insufficient"
        : observed == expected ? matchedState : "clear";

    private static void AddBranches(List<DrNode> nodes, DrSummary row, DrLoss loss)
    {
        bool? low = row.SalesState == "unknown" ? null : row.SalesState == "low";
        bool? profitable = row.ProfitState == "unknown" ? null : row.ProfitState == "profit";
        bool? losing = row.ProfitState == "unknown" ? null : row.ProfitState == "loss";
        void Branch(string id, string lane, string title, string observed, string expected, string parent,
            string detail, bool? applicable = true, string hit = "triggered", string[]? tables = null) =>
            nodes.Add(Node(id, lane, title, BranchState(observed, expected, applicable, hit), detail, [parent], tables: tables));
        void Link(string id, params string[] parents)
        {
            var index = nodes.FindIndex(n => n.Id == id);
            nodes[index] = nodes[index] with { Parents = parents };
        }
        var sales = nodes.FindIndex(n => n.Id == "S0");
        nodes[sales] = nodes[sales] with { Title = "销量筛查：" + (row.SalesState == "normal" ? "销量正常" : row.SalesState == "low" ? "销量不足" : "数据不足") };
        Branch("S-normal", "sales", "销量正常 → 增长", row.SalesState, "normal", "S0", "昨日销量≥此前7天日均，检查预算与高效投放增长机会。");
        Branch("S-low", "sales", "销量不足 → 排查", row.SalesState, "low", "S0", "昨日销量<此前7天日均，依次查看订单结构、价格、转化与流量。");
        foreach (var id in new[] { "L1", "L2", "L3", "L4", "L7" })
        {
            var index = nodes.FindIndex(n => n.Id == id);
            if (low != true) nodes[index] = nodes[index] with { State = low is null ? "insufficient" : "notApplicable" };
        }
        Link("L1", "S-low"); Link("L2", "S-low"); Link("L3", "S-low"); Link("L4", "S-low", "L7");
        foreach (var comparison in new[] { "higher", "equal", "lower" })
        {
            Branch("L2-" + comparison, "sales", "成交均价" + CompareLabel(comparison) + "7天", row.PriceComparison,
                comparison, "L2", "成交均价=实际销售额÷销量；与7天加权均价比较，不能直接证明挂牌价调整。", low,
                comparison == "higher" ? "candidate" : "triggered");
            Branch("L3-" + comparison, "sales", "转化率" + CompareLabel(comparison) + "7天", row.CvrComparison,
                comparison, "L3", "广告订单合计÷点击合计；下降联动价格、口碑与广告链，不自动认定因果。", low);
        }
        Branch("L4-shortfall", "sales", "广告流量不足", row.Planning.State, "shortfall", "L4", "点击或曝光低于规划所需，进入同一广告链定位缺口。", low);
        Branch("L4-adequate", "sales", "广告流量足够", row.Planning.State, "adequate", "L4", "达到期望流量不保证成交；结合价格与转化再核查市场和自然流量。", low);
        var daily = Number(row.DailyUnits7);
        var planning = daily is null ? "unknown" : daily <= 1m ? "one" : "share";
        Branch("L7-one", "sales", "日均≤1：规划1单广告成交", planning, "one", "L7", "经营目标假设，不改变已观察到的广告／自然订单归因。", low);
        Branch("L7-share", "sales", "日均>1：按真实广告订单占比规划", planning, "share", "L7", "日均销量×广告订单/总订单，四舍五入；缺订单占比时不猜测。", low);
        var external = nodes.FindIndex(n => n.Id == "L6");
        if (low != true || row.PriceComparison == "unknown" || row.CvrComparison == "unknown" || row.Planning.State == "insufficient")
            nodes[external] = nodes[external] with { State = low == false ? "notApplicable" : "insufficient" };

        Branch("P-profit", "profit", "昨日盈利 → 增长", row.ProfitState, "profit", "P0", "净利润>0，检查涨价矩阵和广告增长机会。");
        Branch("P-loss", "profit", "昨日亏损 → 加回排查", row.ProfitState, "loss", "P0", "净利润<0，依次加回退款、广告费，保留数据不足与恰好0。");
        Branch("P-even", "profit", "昨日盈亏平衡", row.ProfitState, "breakeven", "P0", "净利润恰好0，不当成盈利或亏损。");
        Link("P1", "P-profit"); Link("R0", "P-loss");
        var vs14 = Covered(row.Yesterday) && Covered(row.D14) ? Compare(row.Yesterday.Metrics.Ratios.Cvr, row.D14.Metrics.Ratios.Cvr) : "unknown";
        var selectedPrice = row.CvrComparison == "unknown" || vs14 == "unknown" ? "unknown" : row.CvrComparison + ":" + vs14;
        foreach (var matrix in PriceMatrix().Rows)
            Branch("P1-" + matrix.Key, "profit", matrix.Label + "：" + matrix.Values["advice"], selectedPrice, matrix.Key,
                "P1", matrix.State == "insufficient" ? "该组合没有已确认的涨价规则，保持待判断。" : "仅在盈利且该组合满足时采用；不自动改价。",
                profitable, matrix.State == "insufficient" ? "insufficient" : "triggered", ["price-matrix"]);
        Branch("R-refund", "profit", "退款加回后转正", loss.State, "refund", "R0", "净利润+退款金额>0；提示退款相关，不是唯一因果证明。", losing);
        Branch("R-both", "profit", "退款后仍亏，再加广告后转正", loss.State, "refundAndAdvertising", "R0", "退款>0，加回退款仍<0，再加广告费>0；同时核查两项。", losing);
        Branch("R-ads", "profit", "无退款，加回广告后转正", loss.State, "advertising", "R0", "退款明确为0，加回广告后>0；广告相关待核查。", losing);
        Branch("R-pricing", "profit", "全部加回仍亏 → 定价／成本候选", loss.State, "pricingCandidate", "R0", "两项加回仍<0，核查定价与成本，不虚构成本明细。", losing, "candidate");
        Branch("R-even", "profit", "加回后恰好盈亏平衡", loss.State, "breakeven", "R0", "任一步加回后恰好0，独立显示，不当作转正。", losing);
        Link("G1", "S-normal", "P-profit", "A0");
        Branch("A1-shortfall", "advertising", "曝光／点击存在缺口", row.Planning.State, "shortfall", "A1", "按7天CVR/CTR向上取整推算需求，流量不足时查看活动和投放。");
        Branch("A1-adequate", "advertising", "曝光与点击已达规划需求", row.Planning.State, "adequate", "A1", "达到需求只说明期望流量足够，不保证成交。");
        Branch("A2-lower", "advertising", "转化下降 → 活动／投放定位", row.CvrComparison, "lower", "A2", "进入广告组、预算竞争、无效投放、搜索词及广告位分支。");
        foreach (var comparison in new[] { "higher", "equal" })
            Branch("A2-" + comparison, "advertising", "转化率" + CompareLabel(comparison) + "7天", row.CvrComparison, comparison, "A2", "仍可查看广告证据，不将未触发当成数据未加载。");
        foreach (var spec in new (string Id, string Title, string Parent, string Table)[]
        {
            ("G2", "单活动预算增长条件", "G1", "budget"),
            ("G3", "同活动投放花费／订单占比", "C0", "targets"),
            ("G4", "转化不降且CPC不升 → 提高竞价", "G3", "targets"),
            ("C1", "投放一单所需点击与花费", "C0", "targets"),
            ("C2", "同活动预算竞争候选", "C0", "targets"),
            ("C3", "连续4天零单与两单点击门槛", "C1", "target-daily"),
            ("C4", "搜索词来源诊断", "C0", "search-terms"),
            ("C4-positive", "父投放CVR>0：加1个百分点筛词", "C4", "search-terms"),
            ("C4-zero", "父投放CVR=0：查看点击集中来源", "C4", "search-terms"),
            ("C4-exact", "精准／非适用投放：不套扩词门槛", "C4", "search-terms"),
            ("C4a", "同词跨活动健康度", "C4", "cross-campaign"),
            ("C4a-zero", "整体7天有点击零单 → 无效候选", "C4a", "cross-campaign"),
            ("C4a-preserve", "跨活动有成交且历史不低 → 保留观察", "C4a", "cross-campaign"),
            ("C4a-poor", "历史低于父投放基准 → 健康度待核", "C4a", "cross-campaign"),
            ("C4campaign", "活动整体搜索词与JEV词义", "C0", "campaign-search-terms"),
            ("C5", "广告位曝光／点击／转化变化", "C0", "placements")
        })
            nodes.Add(Node(spec.Id, "advertising", spec.Title, "notLoaded", "点击加载广告链后读取对应层级的已存数据库证据；不触发采集或模型调用。", [spec.Parent], tables: [spec.Table]));
    }

    public static DrTable PriceMatrix() => new("price-matrix", "涨价规则矩阵", "同ASIN广告转化率", [new("vs7", "对比7天"), new("vs14", "对比14天"), new("advice", "建议")],
        (from a in new[] { "higher", "equal", "lower" } from b in new[] { "higher", "equal", "lower" }
         let advice = PriceAdvice(a, b)
         select new DrTableRow(a + ":" + b, "7天" + CompareLabel(a) + "／14天" + CompareLabel(b), new() { ["vs7"] = CompareLabel(a), ["vs14"] = CompareLabel(b), ["advice"] = PriceAdviceLabel(advice) }, advice == "undefined" ? "insufficient" : "clear")).ToArray(),
        "仅盈利时采用；未定义组合保持待判断，不自动涨价。");
    public static string CompareLabel(string comparison) => comparison switch
    {
        "higher" => "高于", "lower" => "低于", "equal" => "持平", _ => "未知"
    };
}
