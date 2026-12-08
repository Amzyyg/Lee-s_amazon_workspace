using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

public sealed record AmzDayCounts(int? All, int? Added, int? Removed);
public sealed record AmzDayItem(AmzProduct Product, bool? IsNew);
public sealed record AmzShopDay(string TargetId, string? Date, string? PreviousDate, string View, string ComparisonStatus,
    AmzDayCounts Counts, int Page, int PageSize, int? Total, AmzDayItem[] Items, List<string> Warnings);

public static partial class AmazonMonitorQueries
{
    private const string ShopRunScope = "r.shop_id=@target AND r.target_type='shop' AND r.site=@site AND r.seller=@seller";

    // A hit proves presence even in a partial run. Only a complete listing can prove absence.
    // Windows walk the actual hits and the small run timeline, not a runs x ASIN cross product.
    private const string ShopMembership = $$"""
        WITH scoped AS (
            SELECT r.id AS run_id, r.run_date=@date AS today, r.created_at::timestamptz AS started,
                   (r.state='completed' AND r.listing_complete=1 AND r.error='') AS complete
            FROM public.runs r WHERE {{ShopRunScope}} AND r.run_date IN (@prev,@date)
        ), numbered AS (
            SELECT scoped.*,row_number() OVER (ORDER BY today,started,run_id) AS seq FROM scoped
        ), timeline AS (
            SELECT numbered.*,
                   max(CASE WHEN complete THEN seq END) OVER (ORDER BY seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS earlier_full,
                   min(CASE WHEN complete THEN seq END) OVER (ORDER BY seq ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS next_full
            FROM numbered
        ), meta AS (
            SELECT min(seq) FILTER (WHERE today) AS first_today,max(seq) FILTER (WHERE today) AS latest,
                   count(*) FILTER (WHERE today) AS runs,count(*) FILTER (WHERE today AND complete) AS full_runs,
                   (SELECT complete FROM numbered WHERE NOT today ORDER BY seq DESC LIMIT 1) AS prev_full,
                   (SELECT complete FROM numbered WHERE today ORDER BY seq DESC LIMIT 1) AS latest_full
            FROM numbered
        ), hits AS (
            SELECT t.seq,t.today,t.earlier_full,t.next_full,p.asin,
                   lag(t.seq,1,0) OVER w AS last_hit,lead(t.seq) OVER w AS next_hit
            FROM timeline t JOIN public.products p ON p.run_id=t.run_id AND p.is_listing=1
            WINDOW w AS (PARTITION BY p.asin ORDER BY t.seq)
        ), links AS (
            SELECT asin,max(seq) FILTER (WHERE seq=m.latest) AS all_seq,
                   max(seq) FILTER (WHERE today AND earlier_full>last_hit) AS added_seq,
                   max(seq) FILTER (WHERE next_full>=m.first_today AND (next_hit IS NULL OR next_full<next_hit)) AS removed_seq
            FROM hits CROSS JOIN meta m GROUP BY asin
        )
        """;

    public static string ShopComparisonStatus(int runs, int complete, bool? lastPreviousComplete) =>
        runs == 0 ? "missingCurrent" :
        complete == runs && lastPreviousComplete == true ? "comparable" :
        runs == 1 && lastPreviousComplete is null ? (complete == 1 ? "missingPrevious" : "incompleteCurrent") : "partialDay";

    private static async Task<object> ShopDay(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var targetId = Required(request, "targetId");
        var view = request.Query.ContainsKey("view") ? Required(request, "view") : "all";
        if (view is not ("all" or "added" or "removed")) Invalid("商品范围须为全部、新增或下架。");
        var q = request.Query["q"].ToString().Trim();
        if (q.Length > 100) Invalid("搜索文字最多100字符。");
        var page = Integer(request, "page", 1, 1, 1000000); var pageSize = Integer(request, "pageSize", 20, 1, 100);
        var date = request.Query.ContainsKey("date") ? Required(request, "date") : null;
        if (date is not null && !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) Invalid("日期必须是有效的YYYY-MM-DD。");

        var target = await db.Target(targetId, ct);
        if (target.Text("target_type") != "shop") Invalid("请选择店铺目标。");
        (string Key,object Value)[] scope = [("target", targetId), ("site", target.Text("site")!), ("seller", target.Text("seller_id")!)];
        if (date is null)
        {
            var latest = await db.Rows($$"""
                SELECT max(r.run_date) AS day FROM public.runs r WHERE {{ShopRunScope}}
                  AND (r.listing_complete=1 OR EXISTS (SELECT 1 FROM public.products p WHERE p.run_id=r.id AND p.is_listing=1))
                """, ct, scope);
            date = latest[0].Text("day");
        }
        AmzShopDay Empty(string? prev, string status) => new(targetId,date,prev,view,status,new(null,null,null),page,pageSize,null,[],db.Warnings);
        if (date is null) return Empty(null, "missingCurrent");
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            throw new AmazonMonitorQueryException(503, "amazonMonitorUnavailable", "店铺记录的业务日期无效。");
        var previousDate = day == DateOnly.MinValue ? null : day.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var sourceSeq = view switch { "added" => "l.added_seq", "removed" => "l.removed_seq", _ => "l.all_seq" };
        // Added: latest appearance transition. Removed: last positive row before the latest confirmed disappearance.
        var filter = q.Length == 0 ? "" : " AND (p.asin ILIKE @pattern ESCAPE E'\\\\' OR (" + AmazonMonitorData.ProductJson + ")->>'title' ILIKE @pattern ESCAPE E'\\\\' OR (" + AmazonMonitorData.ProductJson + ")->>'brand' ILIKE @pattern ESCAPE E'\\\\')";
        var sql = ShopMembership + $$"""
            , visible AS (
                SELECT p.run_id,p.asin,l.added_seq IS NOT NULL AS added
                FROM links l JOIN numbered n ON n.seq={{sourceSeq}} JOIN public.products p ON p.run_id=n.run_id AND p.asin=l.asin
                WHERE TRUE{{filter}}
              ), page_keys AS (SELECT * FROM visible ORDER BY asin LIMIT @limit OFFSET @offset),
              page_rows AS (
                SELECT {{AmazonMonitorData.ProductColumns}},k.added {{AmazonMonitorData.ProductFrom}}
                JOIN page_keys k ON k.run_id=p.run_id AND k.asin=p.asin
              )
            SELECT m.runs,m.full_runs,m.prev_full,m.latest_full,
                   (SELECT count(all_seq) FROM links) AS all_count,
                   (SELECT count(added_seq) FROM links) AS added_count,
                   (SELECT count(removed_seq) FROM links) AS removed_count,
                   (SELECT count(*) FROM visible) AS total,
                   (SELECT coalesce(json_agg(x ORDER BY x.asin),'[]'::json) FROM page_rows x) AS rows
            FROM meta m
            """;
        var rows = await db.Rows(sql, ct, [..scope, ("date",date), ("prev",previousDate ?? ""),
            ("pattern","%" + EscapeSearch(q) + "%"), ("limit",pageSize), ("offset",(page-1)*pageSize)]);
        var agg = rows[0];
        var status = ShopComparisonStatus(agg.Number("runs"), agg.Number("full_runs"), agg.Text("prev_full") is null ? null : agg.Flag("prev_full"));
        if (status == "missingCurrent") return Empty(previousDate,status);
        bool covered = status == "comparable";
        int? Confirmed(string key) => covered || agg.Number(key)>0 ? agg.Number(key) : null;
        var counts = new AmzDayCounts(agg.Flag("latest_full") ? agg.Number("all_count") : null, Confirmed("added_count"), Confirmed("removed_count"));
        var items = agg.GetProperty("rows").EnumerateArray().Select(r => new AmzDayItem(db.Product(r), r.Flag("added") ? true : covered ? false : null)).ToArray();
        var knownRows = view switch { "added" => counts.Added.HasValue, "removed" => counts.Removed.HasValue, _ => counts.All.HasValue || agg.Number("all_count")>0 };
        return new AmzShopDay(targetId,date,previousDate,view,status,counts,page,pageSize,knownRows ? agg.Number("total") : null,items,db.Warnings);
    }
}
