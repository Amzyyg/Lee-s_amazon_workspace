using System.Data;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

namespace Yfn.Workbench.Api.Modules;

public sealed class SalesQuery
{
    public string Source { get; set; } = "salesAnalysis";
    public string Preset { get; set; } = "custom";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public bool IncludeToday { get; set; }
    public string[] SiteIds { get; set; } = [];
    public string[] ShopIds { get; set; } = [];
    public string[] OwnerIds { get; set; } = [];
    // Category labels from /sales/options include descendants from the current 087 dictionary.
    // Membership stays on the business-day sales row; empty means no category filter.
    public string[] CategoryIds { get; set; } = [];
    // Terms are matched against one identifier family: asin (with parent ASIN) or sku (with MSKU).
    public string TermField { get; set; } = "asin";
    public string[] AsinSkuTerms { get; set; } = [];
    // Requested presentation currency; the response conversion block states what was actually applied.
    public string DisplayCurrency { get; set; } = "original";
    public bool ComparisonEnabled { get; set; }
    public ReportSort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}
public static class SalesQueries
{
    private static readonly string[] Fields = ["orders","units","sales","actual_sales","net_profit","ad_orders","ad_sales","impressions","clicks","ad_spend","refunds","refund_amount","returns"];
    // Only these are money amounts. They are the fields a currency conversion scales, and the ratios are
    // recomputed afterwards from the converted operands, so a ratio is never converted on its own. Orders,
    // units, ad orders, impressions, clicks, refunds and returns are currency-free and stay untouched.
    private static readonly string[] MoneyFields = ["sales","actual_sales","net_profit","ad_sales","ad_spend","refund_amount"];
    private static readonly string[] TermFields = ["asin","sku"];
    public static void MapSalesQueries(this WebApplication app)
    {
        app.MapGet("/api/sales/options", Options);
        app.MapPost("/api/sales/{source}/query", Query);
    }
    private static Dictionary<string, decimal?> Values(Dictionary<string, object?> r)
    {
        var orders=r.N("orders"); var adOrders=r.N("ad_orders"); var sales=r.N("sales");
        var cost=r.N("ad_spend") is { } spend ? Math.Abs(spend) : (decimal?)null;
        return new() { ["netProfit"]=r.N("net_profit"),["netMargin"]=Ratio(r.N("net_profit"),sales),["units"]=r.N("units"),
            ["sales"]=sales,["actualSales"]=r.N("actual_sales"),["orders"]=orders,["organicOrders"]=orders-adOrders,["adOrders"]=adOrders,
            ["impressions"]=r.N("impressions"),["clicks"]=r.N("clicks"),["ctr"]=Ratio(r.N("clicks"),r.N("impressions")),
            ["cvr"]=Ratio(adOrders,r.N("clicks")),["adSpend"]=cost,["cpc"]=Ratio(cost,r.N("clicks")),["acos"]=Ratio(cost,r.N("ad_sales")),
            ["acoas"]=Ratio(cost,sales),["refunds"]=r.N("refunds"),["refundRate"]=Ratio(r.N("refunds"),orders),
            ["refundAmount"]=r.N("refund_amount"),["returns"]=r.N("returns"),["returnRate"]=Ratio(r.N("returns"),orders) };
    }
    private static Dictionary<string, object> MetricValues(Dictionary<string, decimal?> values) => values.ToDictionary(x=>x.Key,x=>
        x.Value is null && x.Key is "returns" or "returnRate" ? (object)new { value=(string?)null,state="unknown" } : Metric(x.Value));
    private static Dictionary<string, decimal?> Total(IEnumerable<Dictionary<string, object?>> rows)
    {
        var list=rows.ToArray();var aggregate=new Dictionary<string,object?>();
        foreach(var f in Fields) aggregate[f]=list.Length==0||list.Any(r=>r.N(f) is null)?null:list.Sum(r=>r.N(f));
        return Values(aggregate);
    }
    // Rows of one currency are one identity; converted rows all carry the requested currency, so the identity
    // is currency-free in that mode and a currency switch mid-range cannot split one row into two.
    private static string Key(Dictionary<string,object?> r,bool withCurrency)=>
        string.Join('|',(withCurrency?new[]{"source_account","market_id","asin","sku","msku","owner","currency"}
                                   :new[]{"source_account","market_id","asin","sku","msku","owner"}).Select(r.S));
    // Period tags of the single tagged fact read. The current period always sorts before the previous one.
    public const string CurrentPeriod = "current";
    public const string PreviousPeriod = "previous";
    // ONE statement reads the current period and, when comparison is enabled, the directly preceding equal-length
    // period: previousEnd is start-1, so [@scan_start, @end] is exactly the union of the two windows and every row is
    // tagged by its own business date. Before this change the two windows were two separate scans of the same view
    // (and two pointer joins/plans/round trips) with identical filters; the filters, grouping and sums are unchanged,
    // the period is only an extra grouping key, so each period yields exactly the rows its separate scan produced.
    // Without comparison @scan_start=@start and every row is current.
    //
    // The grouping is per business month, because a monthly rate must be applied to the month the amount belongs to.
    // Converting after a multi-month aggregation would apply one month's rate to another month's amounts.
    //
    // @termField narrows the term list to one identifier family; @categories keeps the rows whose own published
    // category is selected. Category comes from the fact row, not from today's listing snapshot. The descendant
    // closure of the selected categories (a recursive view over the current 087 dictionary) is resolved ONCE into
    // selected_members instead of being re-derived inside the per-row, per-member subquery; the membership test is
    // the same (account, member) equality the correlated EXISTS applied, so the kept row set cannot change.
    public static string MonthlySql() => "WITH selected_members AS MATERIALIZED (\n" +
        "    SELECT DISTINCT c.source_account,c.member_category FROM mart.sales_category_descendants c\n" +
        "    WHERE c.selected_category=ANY(@categories)\n" +
        ")\n" +
        "SELECT CASE WHEN f.business_date>=@start THEN '" + CurrentPeriod + "' ELSE '" + PreviousPeriod + "' END AS period," +
        "source_account,market_id,asin,sku,msku,owner,currency,(date_trunc('month',business_date))::date AS rate_month," +
        string.Join(',',Fields.Select(KnownSum))+" FROM mart.reporting_sales_daily f "+MonthlyWhere+
        " GROUP BY 1,source_account,market_id,asin,sku,msku,owner,currency,(date_trunc('month',business_date))::date"+
        " ORDER BY 1,market_id,asin,sku,msku,owner,currency,rate_month";
    private const string MonthlyWhere = """
        WHERE source_key=@source AND dimension=@dimension AND business_date BETWEEN @scan_start AND @end
          AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
          AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))
          AND (cardinality(@owners::text[])=0 OR owner=ANY(@owners))
          AND (cardinality(@terms::text[])=0 OR EXISTS(SELECT 1 FROM unnest(@terms::text[]) term
               WHERE (@termField='sku' AND concat_ws(' ',sku,msku) ILIKE '%'||term||'%')
                  OR (@termField<>'sku' AND concat_ws(' ',asin,parent_asin) ILIKE '%'||term||'%')))
          AND (cardinality(@categories::text[])=0 OR f.category=ANY(@categories) OR EXISTS (
              SELECT 1 FROM regexp_split_to_table(f.category,'[，,]') member
              WHERE btrim(member)=ANY(@categories)
                 OR (f.source_account,btrim(member)) IN (SELECT s.source_account,s.member_category FROM selected_members s)))
        """;
    private static async Task<List<Dictionary<string,object?>>> Monthly(WorkbenchDbContext db,SalesQuery q,DateOnly scanStart,DateOnly start,DateOnly end,CancellationToken ct) =>
        await Rows(db,MonthlySql(),
            new Dictionary<string,object?> { ["source"]=q.Source,["dimension"]=q.Source=="salesAnalysis"?"asin":"source",["scan_start"]=scanStart,["start"]=start,["end"]=end,
                ["sites"]=q.SiteIds,["shops"]=q.ShopIds,["owners"]=q.OwnerIds,["terms"]=q.AsinSkuTerms,["termField"]=q.TermField,["categories"]=q.CategoryIds },ct);
    // Splits the tagged read back into the two period lists, keeping the statement order inside each period and the
    // exact row shape a separate per-period read returned (the tag column is removed). An unknown tag is a programming
    // error and fails loudly instead of silently dropping or misfiling published facts.
    public static (List<Dictionary<string,object?>> Current,List<Dictionary<string,object?>> Previous) SplitPeriods(IEnumerable<Dictionary<string,object?>> rows)
    {
        var current=new List<Dictionary<string,object?>>();var previous=new List<Dictionary<string,object?>>();
        foreach(var row in rows)
        {
            var period=row.S("period");
            row.Remove("period");
            if(period==CurrentPeriod) current.Add(row);
            else if(period==PreviousPeriod) previous.Add(row);
            else throw new InvalidOperationException("Sales period tag is not recognized.");
        }
        return (current,previous);
    }
    // Merges the per-month partial sums back into one row per identity. With a factor the money fields are
    // scaled month by month before summing; without one this is exactly the single-level aggregation the
    // original-currency mode always returned.
    private static List<Dictionary<string,object?>> Assemble(List<Dictionary<string,object?>> monthly,string? target,Func<Dictionary<string,object?>,decimal?>? factor)
    {
        var result=new List<Dictionary<string,object?>>();
        foreach(var group in monthly.GroupBy(r=>Key(r,target is null)))
        {
            var rows=group.ToArray();var acc=new Dictionary<string,object?>();
            foreach(var field in new[]{"source_account","market_id","asin","sku","msku","owner"}) acc[field]=rows[0][field];
            acc["currency"]=target??rows[0]["currency"];
            foreach(var field in Fields)
            {
                var money=target is not null&&MoneyFields.Contains(field);
                decimal? sum=0m;
                foreach(var row in rows)
                {
                    var value=row.N(field);
                    decimal? scale=money?factor?.Invoke(row):1m;
                    if(value is null||(money&&scale is null)){sum=null;break;}
                    sum+=money?value.Value*scale!.Value:value.Value;
                }
                acc[field]=sum;
            }
            result.Add(acc);
        }
        return result;
    }
    // The row currency code is used exactly as published. YUAN is the request-enum label for "original
    // currency", not a proven row code, so it is not silently read as CNY: an unrecognised code makes the
    // amount unknown until the source code is confirmed. Blank or missing means unknown as well.

    // The owner list and the fact-only category members both come from the full published fact history; they used to
    // be two separate full scans of mart.reporting_sales_daily, and the category scan ran the member split once per
    // fact ROW. One materialized DISTINCT (owner, category) read now feeds both parts, the split runs once per
    // distinct published category string, and the 087 dictionary view (a raw JSON expansion) is read once instead
    // of three times. The sets are unchanged: owners are the distinct non-null owners, and the category part is the
    // same UNION of active dictionary entries (with their parent) and fact-only members not in the active dictionary.
    // No history bound is added. Owners are now returned in a deterministic order instead of hash order.
    public const string OwnerPart = "owner";
    public const string CategoryPart = "category";
    public static string OptionsFactSql() => """
        WITH fact_values AS MATERIALIZED (
            SELECT DISTINCT owner,category FROM mart.reporting_sales_daily
        ), dictionary AS MATERIALIZED (
            SELECT source_account,category_code,parent_code,state,category FROM mart.product_categories
        ), fact_members AS (
            SELECT DISTINCT btrim(member) AS category
            FROM (SELECT DISTINCT category FROM fact_values WHERE category IS NOT NULL) f
            CROSS JOIN LATERAL regexp_split_to_table(f.category,'[，,]') member
            WHERE NULLIF(btrim(member),'') IS NOT NULL
        ), categories AS (
            SELECT c.category,p.category AS parent_category
            FROM dictionary c
            LEFT JOIN dictionary p
              ON p.source_account=c.source_account AND p.category_code=c.parent_code
            WHERE c.state='Active'
            UNION
            SELECT m.category,NULL::text FROM fact_members m
            WHERE NOT EXISTS (SELECT 1 FROM dictionary c
                WHERE c.state='Active' AND c.category=m.category)
        )
        SELECT 'owner' AS part,owner,NULL::text AS category,NULL::text AS parent_category
        FROM fact_values WHERE owner IS NOT NULL GROUP BY owner
        UNION ALL
        SELECT 'category',NULL::text,category,parent_category FROM categories
        ORDER BY 1,2,3,4
        """;
    public static (List<Dictionary<string,object?>> Owners,List<Dictionary<string,object?>> Categories) SplitOptionRows(IEnumerable<Dictionary<string,object?>> rows)
    {
        var owners=new List<Dictionary<string,object?>>();var categories=new List<Dictionary<string,object?>>();
        foreach(var row in rows)
        {
            var part=row.S("part");
            if(part==OwnerPart) owners.Add(new Dictionary<string,object?>{["owner"]=row["owner"]});
            else if(part==CategoryPart) categories.Add(new Dictionary<string,object?>{["category"]=row["category"],["parent_category"]=row["parent_category"]});
            else throw new InvalidOperationException("Sales option part is not recognized.");
        }
        return (owners,categories);
    }
    private static async Task<IResult> Options(WorkbenchDbContext db,CancellationToken ct)
    {
        // One repeatable-read snapshot, so the shop, owner, category and rate capability parts describe one state.
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        var shops=await Rows(db,"SELECT market_id,market_name,store_name FROM mart.shops",null,ct);
        // Keep existing label-valued URLs; add ancestors even when no fact is assigned directly to them.
        var (owners,categories)=SplitOptionRows(await Rows(db,OptionsFactSql(),null,ct));
        var categoryOptions=SalesPresentation.CategoryOptions(categories);
        // Conversion is stated from real data: no rate rows for any account means it stays off, with the reason.
        var (conversion,_)=await Currency.Capability(db,null,ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { sites=OptionSet(shops.Select(r=>(r.S("market_id")!,r.S("market_name")??r.S("market_id")!)),"mart.shops"),
            shops=OptionSet(shops.Select(r=>(r.S("market_id")!,r.S("store_name")??r.S("market_id")!)),"mart.shops"),
            owners=OptionSet(owners.Select(r=>(r.S("owner")!,r.S("owner")!)),"mart.reporting_sales_daily"),
            categories=new { state=categoryOptions.Length==0?"empty":"available",options=categoryOptions,unavailableReason=(string?)null },
            conversion=conversion,asOf=(string?)null });
    }
    private static async Task<IResult> Query(string source,SalesQuery q,WorkbenchDbContext db,CancellationToken ct)
    {
        if(new[]{q.SiteIds,q.ShopIds,q.OwnerIds,q.CategoryIds,q.AsinSkuTerms}.Any(a=>a is null||a.Any(v=>v is null)))return Results.BadRequest();
        if(source!=q.Source||source is not("salesAnalysis" or "productAnalyzeMultiIndex")||!Dates(q.StartDate,q.EndDate,out var start,out var end)||
            q.Page is <1 or >100000||q.PageSize is <1 or >200||q.AsinSkuTerms.Length>200||q.CategoryIds.Length>200||
            !TermFields.Contains(q.TermField)||!Currency.Valid(q.DisplayCurrency)||
            new[]{q.SiteIds,q.ShopIds,q.OwnerIds,q.CategoryIds,q.AsinSkuTerms}.Any(x=>x.Length>200||x.Any(v=>v.Length>200))||
            q.Sort is not null&&q.Sort.Direction is not("asc" or "desc"))return Results.BadRequest(new { title="Invalid sales query" });
        var today=DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow,"Asia/Shanghai"));
        if(end>today||(!q.IncludeToday&&end==today))return Results.BadRequest(new { title="Date scope conflicts with includeToday" });
        // The sort field is validated before any database work; an unknown field is rejected exactly as before.
        var sort=q.Sort?.Field??"sales";var direction=q.Sort?.Direction??"desc";
        if(sort is not("asin" or "sku")&&!Values(new()).ContainsKey(sort))return Results.BadRequest(new { title="Unknown sort field" });
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // Verified-current reuse (SalesSnapshotResultCache): the snapshot probe is the FIRST statement of this
        // repeatable-read transaction, so it reports exactly the visibility every later read in Execute uses. A stored
        // answer is returned only for the identical complete snapshot, request and business day, after this read
        // transaction commits; otherwise the unchanged pipeline below runs. Errors propagate with no fallback.
        return await SalesSnapshotResultCache.Shared.ServeAsync(source,q,today,ReadSnapshot,Execute,()=>tx.CommitAsync(ct));
        async Task<(string? Snapshot,bool InRecovery)> ReadSnapshot()
        {
            var probe=(await Rows(db,SalesSnapshotResultCache.SnapshotSql,null,ct)).Single();
            return (probe.S("snapshot"),probe["in_recovery"] is true);
        }
        async Task<(Dictionary<string,object?> Response,string Completeness)> Execute()
        {
        var span=end.DayNumber-start.DayNumber+1;
        var previousStart=start.AddDays(-span);var previousEnd=start.AddDays(-1);
        // One tagged read covers the current period and, with comparison, the adjacent previous period.
        var (monthly,previousRows)=SplitPeriods(await Monthly(db,q,q.ComparisonEnabled?previousStart:start,start,end,ct));
        var monthlyPrevious=q.ComparisonEnabled?previousRows:null;
        var applied=q.DisplayCurrency;
        var tracker=new ConversionTracker();
        RateBook? book=null;
        Func<Dictionary<string,object?>,decimal?>? factor=null;
        string? conversionReason=null;
        if(applied is not "original")
        {
            var months=Currency.Months(start,end).ToList();
            if(q.ComparisonEnabled) months.AddRange(Currency.Months(previousStart,previousEnd));
            // Rates are per source account, so every account present in the window is loaded.
            book=await Currency.Load(db,monthly.Select(r=>r.S("source_account")).Concat(monthlyPrevious is null?[]:monthlyPrevious.Select(r=>r.S("source_account"))),months,ct);
            if(book.Count==0){applied="original";conversionReason=Currency.NoRates;}
            else
            {
                var target=applied;
                var rates=book;
                // Each partial sum is converted in the month it belongs to, using its own account's rate.
                factor=row=>Currency.Factor(rates,row.S("source_account"),row.S("currency"),row["rate_month"] is DateOnly month?month:start,target,tracker);
            }
        }
        var converted=applied is not "original";
        var rows=Assemble(monthly,converted?applied:null,factor);
        var previous=monthlyPrevious is null?null:Assemble(monthlyPrevious,converted?applied:null,factor);
        var previousMap=previous?.ToDictionary(r=>Key(r,!converted));
        IEnumerable<Dictionary<string,object?>> ordered=sort is "asin" or "sku"?
            direction=="asc"?rows.OrderBy(r=>r.S(sort)):rows.OrderByDescending(r=>r.S(sort)):
            direction=="asc"?rows.OrderBy(r=>Values(r)[sort]):rows.OrderByDescending(r=>Values(r)[sort]);
        var page=ordered.Skip((q.Page-1)*q.PageSize).Take(q.PageSize).ToArray();
        if(page.Length>0)
        {
            var images=await Rows(db,SalesPresentation.ImageSql,SalesPresentation.ImageParameters(page),ct);
            SalesPresentation.AttachImages(page,images);
        }
        var data=page.Select(r=>new {
            identity=new { sourceId=source+"/page",sourceAccount=r.S("source_account"),shopId=r.S("market_id")??"unknown",siteId=r.S("market_id")??"unknown",marketId=r.S("market_id"),
                asin=r.S("asin"),sku=r.S("sku")??r.S("msku"),owner=r.S("owner"),currency=r.S("currency")??"unknown" },
            imageUrl=r.S("image_url"),
            metrics=MetricValues(Values(r)),comparison=previousMap is null?null:Changes(Values(r),previousMap.TryGetValue(Key(r,!converted),out var p)?Values(p):null)
        }).ToArray();
        var cover=await Rows(db,"SELECT business_date,projected_at,warnings FROM mart.reporting_coverage WHERE interface_code=@code AND business_date BETWEEN @start AND @end AND (@dimension='' OR dimension=@dimension)",
            new Dictionary<string,object?> { ["code"]=source=="salesAnalysis"?"072":"070",["start"]=start,["end"]=end,["dimension"]=source=="salesAnalysis"?"asin":"" },ct);
        var complete=cover.Where(r=>r["projected_at"] is not null).Select(r=>(DateOnly)r["business_date"]!).ToHashSet();
        var missing=Enumerable.Range(0,end.DayNumber-start.DayNumber+1).Select(start.AddDays).Where(d=>!complete.Contains(d)).Select(d=>d.ToString("yyyy-MM-dd")).ToArray();
        var asof=cover.Select(r=>r["projected_at"] as DateTime?).Max();var state=complete.Count==0?"unavailable":missing.Length==0?"complete":"partial";
        var coverage=new {expected=new{start=q.StartDate,end=q.EndDate},coveredDays=end.DayNumber-start.DayNumber+1-missing.Length,
            expectedDays=end.DayNumber-start.DayNumber+1,missingDates=missing,sources=Array.Empty<object>()};
        var response=Envelope(data,rows.Count,q.Page,q.PageSize,q,source+"/page",source=="salesAnalysis"?"asin":"source",asof,state);
        response["coverage"]=coverage;
        response["totals"]=rows.GroupBy(r=>r.S("currency")).Select(g=>new {currency=g.Key,metrics=MetricValues(Total(g)),
            comparison=previous is null?null:Changes(Total(g),Total(previous.Where(p=>p.S("currency")==g.Key)))}).ToArray();
        response["comparison"]=new {enabled=q.ComparisonEnabled,currentPeriod=new{start=q.StartDate,end=q.EndDate},previousPeriod=q.ComparisonEnabled?
            new{start=previousStart.ToString("yyyy-MM-dd"),end=previousEnd.ToString("yyyy-MM-dd")}:null,unavailableReason=(string?)null};
        // A converted response states the currency it really applied, the months and rate fields it used, and
        // every month/currency it could not convert; an unconverted one claims nothing.
        response["conversion"]=Currency.Block(q.DisplayCurrency,applied,converted?tracker:null,
            Currency.Unconverted(q.DisplayCurrency,converted?tracker:null,converted,conversionReason));
        var available=rows.SelectMany(r=>Values(r).Where(k=>k.Value is not null).Select(k=>k.Key)).Distinct().ToArray();
        response["sourceCoverage"]=new {sourceId=source+"/page",fieldsAvailable=available,fieldsMissing=Values(new()).Keys.Except(available)
            .Select(f=>new{field=f,reason="Not supplied by the published source rows in this scope"}).ToArray(),datesCovered=coverage,asOf=asof};
        var warnings=cover.SelectMany(r=>r["warnings"] as string[]??[]).Distinct().ToList();
        if(tracker.Missing.Count>0) warnings.Add("部分金额无法换算（缺少对应月份的汇率，或币种代码尚未确认），已按未知处理："+string.Join("、",tracker.Missing));
        if(book is { Conflicts.Count: > 0 }) warnings.Add("接口 012 快照中存在同币种、同月份但数值不同的汇率，该月按未知处理："+string.Join("、",book.Conflicts));
        response["warnings"]=warnings.Distinct().ToArray();
        return (response,state);
        }
    }
}
