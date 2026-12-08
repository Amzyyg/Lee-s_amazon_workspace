using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.DrEvaluate;

namespace Yfn.Workbench.Api.Modules;

// Shares the proven mart readers without changing any existing diagnostic endpoint or its window policy.
public static partial class BusinessDiagnosticsQueries
{
    public static void MapDailyReviewQueries(this WebApplication app)
    {
        app.MapGet("/api/daily-review/options", Options);
        app.MapGet("/api/daily-review/screening", DailyReviewScreening);
        app.MapGet("/api/daily-review/asin", DailyReviewAsin);
        app.MapGet("/api/daily-review/advertising", DailyReviewAdvertising);
    }

    private static readonly string[] DrWarnings =
    [
        "分析日与此前7/14天基准分开；广告近期归因可能尚未成熟，结果为运营建议，不自动改价、预算或竞价。",
        "无记录、缺失字段与真实0分开。共享活动/广告组数据仅为上下文，不全额分配给当前ASIN。"
    ];
    private static BdTotals DrEmptyTotals() => new()
    {
        Units = null, Orders = null, Sales = null, ActualSales = null, NetProfit = null,
        AdSpend = null, AdSales = null, Clicks = null, Impressions = null, AdOrders = null,
        Refunds = null, RefundAmount = null, Returns = null
    };
    public static BdWindowMetricsDto DailyReviewSalesWindow((DateOnly Start, DateOnly End) window,
        IReadOnlyCollection<BdSaleFact> facts, BdMoneyContext money, IReadOnlySet<DateOnly> verified)
    {
        var selected = facts.Where(f => f.Date >= window.Start && f.Date <= window.End).ToArray();
        var totals = selected.Length == 0 ? DrEmptyTotals() : BdTotals.FromSales(selected, money);
        var published = BdEvaluate.PublicationComplete(verified, window);
        if (!published) totals.Reasons.Add(BdCodes.PublicationNotVerified);
        return new(Window(window), BdEvaluate.Metrics(totals,
            BdEvaluate.Coverage(window, selected.Select(f => f.Date), published, totals.Reasons), BdProvenance.SalesAsin));
    }
    private static BdWindowMetricsDto DrAdWindow((DateOnly Start, DateOnly End) window,
        IEnumerable<BdAdFact> facts, BdMoneyContext money, AdCoverageFacts coverage, string provenance)
    {
        var selected = facts.Where(f => f.Date >= window.Start && f.Date <= window.End).ToArray();
        var totals = selected.Length == 0 ? DrEmptyTotals() : BdTotals.FromAds(selected, money);
        var published = coverage.Codes.Count > 0 && coverage.Codes.All(code =>
            Enumerable.Range(0, window.End.DayNumber - window.Start.DayNumber + 1).All(i => coverage.Complete.Contains((code, window.Start.AddDays(i)))));
        if (!published) totals.Reasons.Add(BdCodes.PublicationNotVerified);
        return new(Window(window), BdEvaluate.Metrics(totals,
            BdEvaluate.Coverage(window, selected.Select(f => f.Date), published, totals.Reasons), provenance));
    }
    private static DrSummary DrSummaryOf(string asin, ListingLabel label, IEnumerable<BdSaleFact> rows,
        SalesFacts facts, DrPeriods periods, BdMoneyContext money)
    {
        var series = rows.ToArray();
        var currency = money.Converting ? money.Target : series.Select(f => f.Currency).Distinct().ToArray() is [var only] ? only : null;
        return Summary(asin, label.Title, HttpImageUrl(label.ImageUrl), currency,
            DailyReviewSalesWindow(periods.Yesterday, series, money, facts.VerifiedDays),
            DailyReviewSalesWindow(periods.D7, series, money, facts.VerifiedDays),
            DailyReviewSalesWindow(periods.D14, series, money, facts.VerifiedDays));
    }
    private static DrResponse DrResponseOf(string route, BdRequest request, ShopScope shop, MoneyScope money,
        DrSummary[]? rows = null, int total = 0, DrSummary? summary = null,
        DrNode[]? nodes = null, DrTable[]? tables = null, BdStockDto? stock = null, DrLoss? loss = null,
        string[]? warnings = null, bool truncated = false, bool advertising = false)
    {
        // Keep every requested parent identifier in the echo, even for the campaign-wide target view.
        var echo = Echo(route, request, shop, BusinessDiagnosticsContract.BusinessDate(), Text(request.Asin), advertising ? request.Level : null);
        if (advertising) echo = echo with
        {
            CampaignId = Text(request.CampaignId), AdGroupId = Text(request.AdGroupId),
            TargetFamily = request.TargetFamily == BdFamilies.All ? null : request.TargetFamily, TargetId = Text(request.TargetId)
        };
        return new(echo, new DrPeriods(request.EndDate).Dto, BdText.Now(DateTime.UtcNow), rows ?? [], total, truncated,
            summary, nodes ?? [], tables ?? [], stock, loss, money.Block(), DrWarnings.Concat(warnings ?? []).ToArray());
    }
    private static async Task<IResult> DailyReviewScreening(string? sourceAccount, string? marketId, string? endDate,
        string? displayCurrency, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency,
                BusinessDiagnosticsContract.BusinessDate(), out var request, out var error)) return Invalid(error);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop)) return NotFound("未找到该来源账户与站点。");
        var periods = new DrPeriods(request.EndDate);
        var facts = await ReadSales(db, shop, periods.Load, ct);
        var cohort = facts.ByAsin.Keys.OrderBy(a => a, StringComparer.Ordinal).ToArray();
        var selected = cohort.Take(BusinessDiagnosticsContract.MaxCohort).ToArray();
        var labels = await Rows(db, """
            SELECT DISTINCT ON (upper(btrim(asin))) upper(btrim(asin)) AS asin,title,image_url
            FROM mart.listings WHERE source_account=@account AND market_id=@market AND upper(btrim(asin))=ANY(@asins)
            ORDER BY upper(btrim(asin)),published_at DESC NULLS LAST,row_no DESC
            """, new Dictionary<string, object?> { ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["asins"] = selected }, ct);
        var byAsin = labels.ToDictionary(r => r.S("asin")!, r => new ListingLabel(r.S("title"), r.S("image_url")), StringComparer.Ordinal);
        var money = await MoneyContext(db, shop, request.DisplayCurrency, BdPeriods.Ending(request.EndDate), ct);
        var result = selected.Select(a => DrSummaryOf(a, byAsin.GetValueOrDefault(a) ?? new(null, null), facts.ByAsin[a], facts, periods, money.Context))
            .OrderBy(r => r.ProfitState == "loss" ? 0 : r.SalesState == "low" ? 1 : r.SalesState == "unknown" ? 3 : 2)
            .ThenBy(r => r.Asin, StringComparer.Ordinal).ToArray();
        await tx.CommitAsync(ct);
        return Results.Ok(DrResponseOf("screening", request, shop, money, result, cohort.Length,
            warnings: cohort.Length > selected.Length ? ["候选ASIN超过2000，仅展示明确标记的有界范围；筛选、排序不代表未读取ASIN。"] :
                ["候选为分析日及此前14天有销售报表记录的ASIN；没有任何记录的Listing不会被伪造为零销量。"], truncated: cohort.Length > selected.Length));
    }

    private static async Task<IResult> DailyReviewAsin(string? sourceAccount, string? marketId, string? asin,
        string? endDate, string? displayCurrency, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!BusinessDiagnosticsContract.TryCommon(sourceAccount, marketId, endDate, displayCurrency,
                BusinessDiagnosticsContract.BusinessDate(), out var request, out var error) ||
            !BusinessDiagnosticsContract.TryAsin(ref request, asin, out error)) return Invalid(error);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var shops = await Shops(db, request.SourceAccount, ct);
        if (!shops.TryGetValue((request.SourceAccount, request.MarketId), out var shop)) return NotFound("未找到该来源账户与站点。");
        var periods = new DrPeriods(request.EndDate);
        var facts = await ReadSales(db, shop, periods.Load, ct);
        var series = facts.ByAsin.GetValueOrDefault(request.Asin) ?? [];
        var label = await ReadListing(db, shop, request.Asin, ct);
        if (series.Count == 0 && label.Title is null) return NotFound("该ASIN没有已发布销售或Listing证据。");
        var money = await MoneyContext(db, shop, request.DisplayCurrency, BdPeriods.Ending(request.EndDate), ct);
        var summary = DrSummaryOf(request.Asin, label, series, facts, periods, money.Context);
        var loss = Loss(summary.Yesterday);
        var nodes = Nodes(summary, loss).ToList();
        var daily = Enumerable.Range(0, 15).Select(i => periods.Load.Start.AddDays(i)).Select(day =>
        {
            var metrics = DailyReviewSalesWindow((day, day), series, money.Context, facts.VerifiedDays).Metrics;
            return new DrTableRow(BdText.Date(day), BdText.Date(day), new()
            {
                ["units"] = metrics.Units, ["orders"] = metrics.Orders, ["actualSales"] = metrics.ActualSales,
                ["netProfit"] = metrics.NetProfit, ["adSpend"] = metrics.AdSpend, ["refundAmount"] = metrics.RefundAmount,
                ["clicks"] = metrics.Clicks, ["adOrders"] = metrics.AdOrders, ["cvr"] = S(metrics.Ratios.Cvr)
            }, metrics.Coverage.State == "complete" ? "clear" : "insufficient", string.Join(", ", metrics.Coverage.ReasonCodes));
        }).ToArray();
        var latest7 = daily.TakeLast(7).ToArray();
        var continuousLoss = latest7.All(r => r.State == "clear" && Number(r.Values["netProfit"]) is < 0m);
        var change = Covered(summary.Yesterday) && Covered(summary.D7)
            ? Compare(Number(summary.Yesterday.Metrics.NetProfit), Number(summary.D7.Metrics.NetProfit) / 7m) : "unknown";
        nodes.Add(Node("P7", "profit", "连续亏损与好转／变差", change == "unknown" ? "insufficient" : continuousLoss || change == "lower" ? "triggered" : "clear",
            (continuousLoss ? "最近7个自然日每天净利润均为负。" : "未证明最近7天每天都亏损。") +
            "昨日对比此前7天日均净利润：" + (change == "higher" ? "好转" : change == "lower" ? "变差" : CompareLabel(change)) + "。", ["P0"], tables: ["daily"]));
        foreach (var comparison in new[] { "higher", "equal", "lower" })
            nodes.Add(Node("P7-" + comparison, "profit", "净利润较7天日均" + CompareLabel(comparison),
                BranchState(change, comparison), "昨日净利润与此前7天日均比较，不声称逐日单调变化。", ["P7"], tables: ["daily"]));
        var lossStreak = latest7.Any(r => r.State != "clear" || Number(r.Values["netProfit"]) is null)
            ? "unknown" : continuousLoss ? "loss" : "notContinuous";
        nodes.Add(Node("P7-continuous", "profit", "连续7天亏损", BranchState(lossStreak, "loss"),
            "截至分析日的7个自然日每天净利润均<0，缺日或缺金额不触发。", ["P7"], tables: ["daily"]));
        nodes.Add(Node("P7-notContinuous", "profit", "并非连续7天亏损", BranchState(lossStreak, "notContinuous"),
            "已知7天证据中至少一天净利润≥0。", ["P7"], tables: ["daily"]));
        var tables = new List<DrTable>
        {
            new("daily", "逐日销售、利润与广告", BdProvenance.SalesAsin,
                [new("units", "销量", "count"), new("orders", "订单", "count"), new("actualSales", "实际销售额", "money"),
                 new("netProfit", "净利润", "money"), new("refundAmount", "退款销售额原值", "money"), new("adSpend", "广告花费", "money"),
                 new("clicks", "广告点击", "count"), new("adOrders", "广告订单", "count"), new("cvr", "广告CVR", "ratio")], daily,
                "每天原始证据；空日不补0。销量与订单分别列示，退款与退货不混用。"), PriceMatrix()
        };
        var stockFacts = await ReadStock(db, shop, [request.Asin], ct);
        var position = stockFacts.Positions.GetValueOrDefault((shop.SourceAccount, request.Asin));
        var baselinePeriods = BdPeriods.Ending(request.EndDate.AddDays(-1));
        var markets = shops.Values.Where(s => s.SourceAccount == shop.SourceAccount && shop.Region is not null && s.Region == shop.Region)
            .Select(s => s.MarketId).Distinct().ToArray();
        var regional = await ReadRegionalUnits(db, shop, baselinePeriods, [request.Asin], markets, facts.EmptyScopes, facts.VerifiedDays, ct);
        var stockEvidence = StockEvidence(baselinePeriods, shop, request.Asin, position?.Available,
            BdText.TimestampOrNull(stockFacts.AsOf), regional);
        var dailyDemand = stockEvidence.DailyUnits7;
        var sellable = position?.Available is >= 0m && dailyDemand is > 0m ? position.Available / dailyDemand : null;
        var stock = BdEvaluate.Stock(baselinePeriods, shop.SourceAccount, shop.MarketId, request.Asin, stockEvidence) with
        {
            WeightedDailyUnits = S(dailyDemand), SellableDays = S(sellable),
            SellableDaysState = sellable is not null ? "finite" : dailyDemand == 0 && position?.Available > 0 ? "infinite" : "missing",
            Definition = "当前区域可售库存 / 此前7天同来源同共享库存区域的全部映射站点日均销量；非本店单独消耗，也不使用旧诊断3/7/14加权口径。",
            LowStock = null, SlowStock = null,
            DenominatorState = dailyDemand is null ? "unavailable" : "complete"
        };
        var priceIndex = nodes.FindIndex(n => n.Id == "L2");
        nodes[priceIndex] = nodes[priceIndex] with
        {
            Operands = nodes[priceIndex].Operands.Concat([Value("available", "区域可售库存", position?.Available), Value("sellableDays", "区域可售天数", sellable, "days")]).ToArray()
        };
        await DrReviews(db, shop, request, nodes, tables, ct);
        await tx.CommitAsync(ct);
        return Results.Ok(DrResponseOf("asin", request, shop, money, total: 1, summary: summary,
            nodes: nodes.ToArray(), tables: tables.ToArray(), stock: stock, loss: loss));
    }

    private static async Task DrReviews(WorkbenchDbContext db, ShopScope shop, BdRequest request,
        List<DrNode> nodes, List<DrTable> tables, CancellationToken ct)
    {
        var reviewRows = await Rows(db, """
            SELECT review_day,star,count(*) AS reviews FROM mart.product_reviews
            WHERE source_account=@account AND market_id=@market AND upper(btrim(asin))=@asin
              AND review_day BETWEEN @start AND @end
            GROUP BY review_day,star ORDER BY review_day DESC,star
            """, new Dictionary<string, object?> { ["account"] = shop.SourceAccount, ["market"] = shop.MarketId, ["asin"] = request.Asin,
            ["start"] = request.EndDate.AddDays(-14), ["end"] = request.EndDate }, ct);
        tables.Add(new("reviews", "已存评论按日期／星级", "mart.product_reviews；评论发布日期，不是首次抓取日期",
            [new("date", "评论日期"), new("star", "来源星级"), new("count", "评论数", "count")],
            reviewRows.Select((r, i) => new DrTableRow("review:" + i, "评论分布", new()
            {
                ["date"] = r["review_day"] is DateOnly d ? BdText.Date(d) : null, ["star"] = r.S("star"), ["count"] = S(r.N("reviews"))
            }, "clear")).ToArray(), "仅读取数据库已存评论，不请求MCP、不消耗采集额度。展示所有实际星级；没有记录不证明没有差评，也不将评论均分当作商品页面总评分。"));
        // Public product observations are market+ASIN scoped, not seller-account financial facts.
        var site = shop.CountryCode?.ToUpperInvariant() == "GB" ? "UK" : shop.CountryCode?.ToUpperInvariant();
        var ratingRows = await Rows(db, """
            SELECT s.snapshot_id,s.project_id,s.provider_id,s.interface_id,s.category_node_id,s.business_date,
                   s.collected_at,s.completeness,p.rating,p.review_count
            FROM mart.top100_snapshot s JOIN mart.top100_product p ON p.snapshot_id=s.snapshot_id
            WHERE s.site_code=@site AND p.asin=@asin AND s.business_date BETWEEN @start AND @end
            ORDER BY s.business_date DESC,s.published_at DESC,s.snapshot_id LIMIT 201
            """, new Dictionary<string, object?> { ["site"] = site ?? "", ["asin"] = request.Asin, ["start"] = request.EndDate.AddDays(-14), ["end"] = request.EndDate }, ct);
        var truncated = ratingRows.Count > 200;
        var ratings = ratingRows.Take(200).ToArray();
        var dropped = !truncated && ratings.GroupBy(r => (r.S("project_id"), r.S("provider_id"), r.S("interface_id"), r.S("category_node_id")))
            .Any(group =>
            {
                var current = group.Where(r => r["business_date"] is DateOnly date && date == request.EndDate).Select(r => r.N("rating")).Distinct().ToArray();
                var previous = group.Where(r => r["business_date"] is DateOnly date && date == request.EndDate.AddDays(-1)).Select(r => r.N("rating")).Distinct().ToArray();
                return current is [var now] && previous is [var before] && now is not null && before is not null && now < before;
            });
        tables.Add(new("ratings", "已采商品评分观测", "mart.top100_snapshot + mart.top100_product；同站点同ASIN公开商品观测",
            [new("date", "采集业务日"), new("rating", "商品评分", "count"), new("reviewCount", "评论总数", "count"), new("provider", "来源"), new("project", "采集项目"), new("category", "类目节点")],
            ratings.Select(r => new DrTableRow(r.S("snapshot_id")!, r.S("snapshot_id")!, new()
            {
                ["date"] = r["business_date"] is DateOnly d ? BdText.Date(d) : null, ["rating"] = S(r.N("rating")),
                ["reviewCount"] = S(r.N("review_count")), ["provider"] = r.S("provider_id"), ["project"] = r.S("project_id"), ["category"] = r.S("category_node_id")
            }, r.N("rating") is null ? "insufficient" : "clear")).ToArray(),
            truncated ? "观测超过200条，已明确截断，不判定整体评分变化。" : "只在同项目/类目/供应商/接口且相邻分析日观测一致时比较。不是新增抓取；没有对应ASIN快照则无法判断评分下降。"));
        nodes.Add(Node("L5", "sales", "评分与新评论证据", dropped ? "candidate" : ratings.Length == 0 && reviewRows.Count == 0 ? "insufficient" : "clear",
            dropped ? "同来源相邻采集日观察到商品评分下降，可能影响转化，需结合评论日期/星级核查；不认定因果。" :
                "逐日星级分布与商品总评分分别展示。未出现可比较的下降证据不等于评分未变；评论历史覆盖未证实。", ["L2", "L3"], tables: ["reviews", "ratings"]));
    }
}
