using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

namespace Yfn.Workbench.Api.Modules;

public static class AdvertisingDetailQueries
{
    internal static readonly string[] Additive = ["impressions","clicks","cost","ad_orders","ad_sales"];
    internal static readonly Dictionary<string,string[]> Kinds = new() { ["adGroups"]=["product"],["products"]=["product"],
        ["keywords"]=["keyword"],["targets"]=["target"],["searchTerms"]=["search_keyword","search_target"],["placements"]=["placement"] };
    public static void MapAdvertisingDetailQueries(this WebApplication app)
    {
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}", Detail);
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/usage-evidence", Usage);
        // Budget usage is its own module; only the route registration is shared here.
        BudgetUsageQueries.MapBudgetUsage(app);
        app.MapGet("/api/ads/campaigns/{marketId}/{campaignId}/{subset}", Subset);
        app.MapGet("/api/ads/keyword-options", KeywordOptions);
        // Rebuilt workflow routes (sections, search-term windows, global modes, keyword picker).
        AdvertisingWorkflowQueries.MapAdvertisingWorkflowQueries(app);
    }
    internal static object UnknownState()=>new{stateCode=(string?)null,deliveryStatus=(string?)null,observedAt=(string?)null,
        source="No ad-group state source",overriddenByParent=false,parentStateCode=(string?)null,parentObservedAt=(string?)null};
    internal static string Family(Dictionary<string,object?> row)=>row.S("report_kind") is "keyword" or "search_keyword"?"keyword":"productTarget";
    internal static string Origin(Dictionary<string,object?> row)=>Family(row)=="keyword"?"manual":
        row.S("campaign_targeting")?.ToLowerInvariant() is "auto" or "automatic"?"automatic":"manual";
    internal static string? Target(Dictionary<string,object?> row)=>Family(row)=="keyword"?row.S("keyword_id"):row.S("target_id");
    internal static string ItemKey(Dictionary<string,object?> row)=>Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(JsonSerializer.Serialize(
        new[]{row.S("source_account"),row.S("market_id"),row.S("campaign_id"),row.S("group_id"),row.S("report_kind"),Target(row),row.S("search_term"),row.S("keyword_text"),row.S("expression"),row.S("currency")})));
    internal static string GroupKey(Dictionary<string,object?> row)=>$"{row.S("market_id")}:{row.S("campaign_id")}:{row.S("group_id")??"-"}";
    internal static string Match(Dictionary<string,object?> row)=>TermAggregates.MatchKind(row.S("match_type"));
    internal static object SafeState(Dictionary<string,object?> row)
    {
        var parent = row.S("parent_state"); var parentTime = row["parent_observed"] as DateTime?; var observed = row["observed_at"] as DateTime?;
        var overrideParent = parent?.ToLowerInvariant() is "1" or "2" or "paused" or "archived" && parentTime is not null && (observed is null || parentTime > observed);
        return new{stateCode=overrideParent?parent:row.S("state"),deliveryStatus=overrideParent?null:row.S("serving_status"),observedAt=observed,
            source="published child report",overriddenByParent=overrideParent,parentStateCode=parent,parentObservedAt=parentTime};
    }
    internal static async Task<List<Dictionary<string,object?>>> Facts(WorkbenchDbContext db,string[] kinds,DateOnly start,DateOnly end,
        string market,string campaign,string group,string target,string text,string[] shops,string[] sites,CancellationToken ct,
        string family="",bool sourceDetails=false,bool monthly=false)
    {
        // Every dimension used in aggregation is source identity. No report kinds or currencies are merged.
        // sourceDetails reads the authorized read-only mart.reporting_ad_details view, which adds the original placement
        // bid adjustment and the recorded target expression fields at the exact published batch/page/raw_path.
        var sums=string.Join(',',Additive.Select(AdvertisingQueries.AdSum));
        var source=sourceDetails?"mart.reporting_ad_details":"mart.reporting_ad_daily";
        const string detailsTemplate="""
                     (array_agg(bid_adjustment ORDER BY business_date DESC,published_at DESC))[1] AS bid_adjustment,
                     (array_agg(bid_adjustment_name ORDER BY business_date DESC,published_at DESC))[1] AS bid_adjustment_name,
                     (array_agg(source_expression ORDER BY business_date DESC,published_at DESC))[1] AS source_expression,
                     (array_agg(expression_value ORDER BY business_date DESC,published_at DESC))[1] AS expression_value,
                     (array_agg(resolved_expression ORDER BY business_date DESC,published_at DESC))[1] AS resolved_expression,
                     (array_agg(resolved_expression_value ORDER BY business_date DESC,published_at DESC))[1] AS resolved_expression_value,
            """;
        var detailsColumns=sourceDetails?detailsTemplate:"";
        var query="""
            WITH facts AS (
              SELECT f.* FROM /*source*/ f WHERE report_kind=ANY(@kinds) AND business_date BETWEEN @start AND @end
               AND (@market='' OR market_id=@market) AND (@campaign='' OR campaign_id=@campaign)
               AND (@grp='' OR group_id=@grp)
               -- A family scope applies to its own source before aggregation (legacy search_scope).
               AND ((@family='' AND (@target='' OR keyword_id=@target OR target_id=@target))
                    OR (@family='keyword' AND report_kind IN ('keyword','search_keyword') AND keyword_id=@target)
                    OR (@family='productTarget' AND report_kind IN ('target','search_target') AND target_id=@target))
               AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops)) AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
               AND (@text='' OR concat_ws(' ',keyword_text,expression,search_term) ILIKE '%'||@text||'%')
            ), grouped AS (
              SELECT source_account,market_id,campaign_id,ad_type,report_kind,group_id,currency,asin,msku,keyword_id,keyword_text,
                     target_id,expression,search_term,placement,match_type,
                     (array_agg(campaign_name ORDER BY business_date DESC,published_at DESC))[1] AS campaign_name,
                     (array_agg(group_name ORDER BY business_date DESC,published_at DESC))[1] AS group_name,
                     (array_agg(source_id ORDER BY business_date DESC,published_at DESC))[1] AS source_id,
                     (array_agg(state ORDER BY business_date DESC,published_at DESC))[1] AS state,
                     (array_agg(serving_status ORDER BY business_date DESC,published_at DESC))[1] AS serving_status,
                     (array_agg(bid ORDER BY business_date DESC,published_at DESC))[1] AS bid,
            /*details*/
                     /*month*/
                     max(published_at) AS observed_at,min(business_date) AS first_seen,max(business_date) AS last_seen,
            """+"\n"+sums+"\n"+"""
              FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,report_kind,group_id,currency,asin,msku,
                 keyword_id,keyword_text,target_id,expression,search_term,placement,match_type/*month_group*/
            ) SELECT g.*,c.state AS parent_state,c.serving_status AS parent_serving_status,c.published_at AS parent_observed,c.targeting_type AS campaign_targeting
              FROM grouped g LEFT JOIN LATERAL (
                SELECT state,serving_status,published_at,targeting_type FROM mart.reporting_ad_daily c WHERE c.report_kind='campaign'
                 AND c.source_account=g.source_account AND c.market_id=g.market_id AND c.campaign_id=g.campaign_id
                 AND c.ad_type=g.ad_type AND c.business_date<=@end ORDER BY c.business_date DESC,c.published_at DESC LIMIT 1
              ) c ON true ORDER BY g.source_account,g.market_id,g.campaign_id,g.group_id,g.report_kind,g.keyword_id,g.target_id,g.search_term,g.asin
            """;
        // The two placeholders are the only dynamic parts: the fact source (view or base table) and the optional
        // source-detail aggregate columns.
        // monthly: keep the business month of each partial sum, so a monthly rate can be applied to its own month.
        // Only callers that convert ask for it; every other caller keeps the single-level aggregation it had.
        query=query.Replace("/*source*/",source).Replace("/*details*/",detailsColumns)
            .Replace("/*month*/",monthly?"(date_trunc('month',business_date))::date AS rate_month,":"")
            .Replace("/*month_group*/",monthly?",(date_trunc('month',business_date))::date":"");
        return await Rows(db,query,new Dictionary<string,object?>{["kinds"]=kinds,["start"]=start,["end"]=end,["market"]=market,
            ["campaign"]=campaign,["grp"]=group,["target"]=target,["text"]=text,["shops"]=shops,["sites"]=sites,["family"]=family},ct);
    }
    internal static async Task<(string State,object Coverage,object? AsOf)> SourceCoverage(WorkbenchDbContext db,string[] kinds,DateOnly start,DateOnly end,string[] markets,CancellationToken ct)
    {
        var codeMap=new Dictionary<string,string[]>{["product"]=["042","039"],["keyword"]=["051","048"],["target"]=["043","037"],
            ["search_keyword"]=["052","050"],["search_target"]=["053"],["placement"]=["041","049"]};
        var codes=kinds.SelectMany(k=>codeMap[k]).Distinct().ToArray();
        var input=await Rows(db,"SELECT interface_code,market_id,business_date,projected_at FROM mart.reporting_coverage WHERE interface_code=ANY(@codes) AND business_date BETWEEN @start AND @end AND (cardinality(@markets::text[])=0 OR market_id=ANY(@markets))",
            new Dictionary<string,object?>{["codes"]=codes,["start"]=start,["end"]=end,["markets"]=markets},ct);
        if(markets.Length==0)markets=(await Rows(db,"SELECT DISTINCT market_id FROM mart.shops",null,ct)).Select(r=>r.S("market_id")!).ToArray();
        var complete=input.Where(r=>r["projected_at"] is not null).Select(r=>(r.S("interface_code"),r.S("market_id"),(DateOnly)r["business_date"]!)).ToHashSet();
        var days=Enumerable.Range(0,end.DayNumber-start.DayNumber+1).Select(start.AddDays).ToArray();
        var missing=days.Where(d=>codes.Any(c=>markets.Any(m=>!complete.Contains((c,m,d))))).Select(d=>d.ToString("yyyy-MM-dd")).ToArray();
        return(complete.Count==0?"unavailable":missing.Length==0?"complete":"partial",
            new{expected=new{start=start.ToString("yyyy-MM-dd"),end=end.ToString("yyyy-MM-dd")},coveredDays=days.Length-missing.Length,
                expectedDays=days.Length,missingDates=missing,sources=Array.Empty<object>()},input.Select(r=>r["projected_at"] as DateTime?).Max());
    }
    private static async Task<IResult> Detail(string marketId,string campaignId,string startDate,string endDate,WorkbenchDbContext db,CancellationToken ct,
        string? displayCurrency = "original", bool includeTrend = true)
    {
        if(!Dates(startDate,endDate,out var start,out var end)||marketId.Length>128||campaignId.Length>128||!Currency.Valid(displayCurrency))return Results.BadRequest();
        // The header exists whenever the campaign has any metadata on or before the end date, even without facts in the
        // selected range (legacy campaign_header). The overview is then null instead of an invented empty trend.
        var meta=await Rows(db,"""
            SELECT f.*,s.store_name AS shop_name,s.market_name AS site_name FROM mart.reporting_ad_daily f
            LEFT JOIN LATERAL (SELECT store_name,market_name FROM mart.shops WHERE market_id=f.market_id LIMIT 1) s ON true
            WHERE f.report_kind='campaign' AND f.market_id=@market AND f.campaign_id=@campaign AND f.business_date<=@end
            ORDER BY f.business_date DESC,f.published_at DESC,f.row_no DESC LIMIT 1
            """,new Dictionary<string,object?>{["market"]=marketId,["campaign"]=campaignId,["end"]=end},ct);
        if(meta.Count==0)return Results.NotFound();
        var evidence=await AdvertisingQueries.LayerEvidence(db,meta[0],end,ct);
        var identityRow=meta[0];
        identityRow["category"]=AdvertisingQueries.ClassifyLayer(identityRow.S("targeting_type"),evidence);
        identityRow["n_exact"]=(decimal)evidence.Exact;identityRow["n_phrase"]=(decimal)evidence.Phrase;
        identityRow["n_broad"]=(decimal)evidence.Broad;identityRow["n_unknown"]=(decimal)evidence.Unknown;
        identityRow["n_target"]=(decimal)evidence.Target;
        identityRow["metadata_date"]=identityRow["business_date"];
        var q=new AdsQuery{StartDate=startDate,EndDate=endDate,SiteIds=[marketId],CampaignIds=[campaignId],AdType="all",DisplayCurrency=displayCurrency!};
        var rows=await AdvertisingQueries.Cohort(db,q,start,end,ct);
        var cover=await AdvertisingQueries.Coverage(db,q,start,end,ct);
        // The cohort and the daily series both carry the business month, so one rate book converts the header trend
        // and the totals consistently; each trend point uses the rate of its own month.
        var currency=await AdvertisingQueries.AdCurrency.Create(db,q.DisplayCurrency,rows,[],ct);
        var response=Envelope(Array.Empty<object>(),1,1,1,new{marketId,campaignId,startDate,endDate,displayCurrency},"mart.reporting_ad_daily","campaign",cover.AsOf,cover.State);
        response["conversion"]=Currency.Block(q.DisplayCurrency,currency.Applied,currency.Tracker,
            Currency.Unconverted(q.DisplayCurrency,currency.Tracker,currency.Converted));
        object? overview=null;
        // The cohort is now metadata-anchored, so overview exists only when the selected range really holds facts (a
        // metadata-only campaign still answers with its identity and a null overview).
        if(rows.Any(r=>(r.N("data_rows")??0m)>0m))
        {
            rows=currency.Merge(rows);
            object[] trend = [];
            if (includeTrend)
            {
                var daily=currency.MergeBy(await AdvertisingQueries.Daily(db,q,start,end,ct),"business_date");
                trend=daily.GroupBy(r=>r.S("currency")).Select(g=>(object)new{currency=g.Key,
                    points=g.Select(r=>new{date=((DateOnly)r["business_date"]!).ToString("yyyy-MM-dd"),metrics=Metrics(AdNumbers(r))}).ToArray(),
                    previousPoints=(object?)null}).ToArray();
            }
            overview=new{totals=AdvertisingQueries.CurrencyTotals(rows,null),trend,coverage=cover.Coverage};
        }
        response["item"]=new{identity=Identity(identityRow),overview};
        response["aggregationScope"]=new{marketId,campaignId,allMatchingSourceAccounts=true};
        response["coverage"]=cover.Coverage;return Results.Ok(response);
    }
    // The four reports used by the rebuilt workflow keep the legacy grains and shapes; the older subset names stay
    // available for the previous consumers (`products`, `keywords`).
    private static async Task<IResult> Subset(string marketId,string campaignId,string subset,string startDate,string endDate,
        WorkbenchDbContext db,CancellationToken ct,string? adGroupId=null,string? targetId=null,string? sortField=null,
        string? sortDirection=null,int page=1,int pageSize=50,string? targetFamily=null,bool aggregate=false,
        string? displayCurrency="original",bool includeTermWindows=true)
    {
        if(subset is "adGroups" or "targets" or "searchTerms" or "placements")
            return await AdvertisingWorkflowQueries.Report(marketId,campaignId,subset,startDate,endDate,db,ct,adGroupId,targetFamily,
                targetId,sortField,sortDirection,aggregate,page,pageSize,displayCurrency,includeTermWindows);
        if(!Kinds.TryGetValue(subset,out var kinds)||!Dates(startDate,endDate,out var start,out var end)||page<1||page>100000||pageSize<1||pageSize>200||
            new[]{marketId,campaignId,adGroupId,targetId}.Any(s=>s?.Length>128)||sortDirection is not(null or "asc" or "desc")||
            !Currency.Valid(displayCurrency))return Results.BadRequest();
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // The month is preserved only when a conversion is requested, so the unconverted path keeps its exact rows.
        var converting=displayCurrency is not (null or "original");
        var rows=await Facts(db,kinds,start,end,marketId,campaignId,adGroupId??"",targetId??"","",[],[],ct,monthly:converting);
        var currency=await AdvertisingQueries.AdCurrency.Create(db,displayCurrency ?? "original",rows,[],ct);
        if(currency.Converted)rows=currency.MergeBy(rows,FactsIdentity);
        if(subset=="adGroups")rows=GroupAdGroups(rows);
        if(sortField is not null&&!AdNumbers(new()).ContainsKey(sortField))return Results.BadRequest();
        IEnumerable<Dictionary<string,object?>> ordered=sortDirection=="asc"?rows.OrderBy(r=>AdNumbers(r).GetValueOrDefault(sortField??"cost")):rows.OrderByDescending(r=>AdNumbers(r).GetValueOrDefault(sortField??"cost"));
        object Map(Dictionary<string,object?> r)
        {
            var metrics=Metrics(AdNumbers(r));var group=r.S("group_id")??"unknown";
            return subset switch {
                "adGroups"=>new{adGroupId=group,name=r.S("group_name")??group,state=UnknownState(),metrics},
                "products"=>new{productAdId=r.S("source_id"),asin=r.S("asin")??"unknown",sku=r.S("msku"),adGroupId=group,adGroupName=r.S("group_name"),productState=SafeState(r),adGroupState=UnknownState(),metrics},
                "keywords"=>new{keywordId=r.S("keyword_id"),keywordText=r.S("keyword_text")??"",matchType=Match(r),adGroupId=group,adGroupName=r.S("group_name"),origin=Origin(r),state=SafeState(r),metrics},
                "targets"=>new{targetId=r.S("target_id"),targetExpression=r.S("expression")??"",targetType=r.S("campaign_targeting")??"unknown",adGroupId=group,adGroupName=r.S("group_name"),origin=Origin(r),state=SafeState(r),metrics},
                "searchTerms"=>new{itemKey=ItemKey(r),searchTerm=r.S("search_term")??"",sourceFamily=Family(r),targetId=Target(r),targetText=r.S("keyword_text")??r.S("expression"),adGroupId=r.S("group_id"),adGroupName=r.S("group_name"),origin=Origin(r),metrics},
                _=>new{placementName=r.S("placement")??"unknown",metrics}
            };
        }
        var coverage=await SourceCoverage(db,kinds,start,end,[marketId],ct);
        var response=Envelope(ordered.Skip((page-1)*pageSize).Take(pageSize).Select(Map).ToArray(),rows.Count,page,pageSize,
            new{address=new{marketId,campaignId,startDate,endDate},adGroupId,targetId,sort=sortField is null?null:new ReportSort(sortField,sortDirection??"desc"),page,pageSize},
            "mart.reporting_ad_daily",subset,coverage.AsOf,coverage.State);
        response["totals"]=AdvertisingQueries.CurrencyTotals(rows,null);response["coverage"]=coverage.Coverage;
        response["warnings"]=new[]{"Ad-group state is unknown; product state is not substituted.","Report kinds are separate and must not be added to campaign totals."};
        response["conversion"]=Currency.Block(displayCurrency ?? "original",currency.Applied,currency.Tracker,
            Currency.Unconverted(displayCurrency ?? "original",currency.Tracker,currency.Converted));
        await tx.CommitAsync(ct);return Results.Ok(response);
    }
    // The identity columns of the fact aggregation: merging must never join two of these rows.
    internal static readonly string[] FactsIdentity=["source_account","market_id","campaign_id","ad_type","report_kind","group_id",
        "asin","msku","keyword_id","keyword_text","target_id","expression","search_term","placement","match_type"];
    private static List<Dictionary<string,object?>> GroupAdGroups(List<Dictionary<string,object?>> rows)=>rows.GroupBy(r=>
        JsonSerializer.Serialize(new[]{r.S("source_account"),r.S("market_id"),r.S("campaign_id"),r.S("group_id"),r.S("currency")})).Select(g=>{
        var result=new Dictionary<string,object?>(g.First());foreach(var key in Additive)result[key]=g.Any(r=>r.N(key) is null)?null:g.Sum(r=>r.N(key));return result;}).ToList();
    private static async Task<IResult> Usage(string marketId,string campaignId,string startDate,string endDate,WorkbenchDbContext db,CancellationToken ct)
    {
        if(!Dates(startDate,endDate,out var start,out var end)||marketId.Length>128||campaignId.Length>128)return Results.BadRequest();
        var rows=await Facts(db,["keyword","target"],start,end,marketId,campaignId,"","","",[],[],ct);
        var result=rows.Select(r=>new{targetId=Target(r),targetType=Family(r),text=r.S("keyword_text")??r.S("expression")??"",sourceFamily=Family(r),
            firstSeen=((DateOnly)r["first_seen"]!).ToString("yyyy-MM-dd"),lastSeen=((DateOnly)r["last_seen"]!).ToString("yyyy-MM-dd"),source=r.S("report_kind")}).ToArray();
        var coverage=await SourceCoverage(db,["keyword","target"],start,end,[marketId],ct);
        var response=Envelope(result,result.Length,1,Math.Max(1,result.Length),new{marketId,campaignId,startDate,endDate},"mart.reporting_ad_daily","usage",coverage.AsOf,coverage.State);
        response["coverage"]=coverage.Coverage;return Results.Ok(response);
    }
    private static async Task<IResult> KeywordOptions(WorkbenchDbContext db,CancellationToken ct,string text,string? marketId=null,string? campaignId=null)
    {
        if(text.Length<2||text.Length>200||marketId?.Length>128||campaignId?.Length>128)return Results.BadRequest();
        var rows=await Rows(db,"SELECT DISTINCT keyword_text FROM mart.reporting_ad_daily WHERE report_kind='keyword' AND keyword_text ILIKE '%'||@q||'%' AND (@market='' OR market_id=@market) AND (@campaign='' OR campaign_id=@campaign) ORDER BY keyword_text LIMIT 200",
            new Dictionary<string,object?>{["q"]=text,["market"]=marketId??"",["campaign"]=campaignId??""},ct);
        return Results.Ok(OptionSet(rows.Select(r=>(r.S("keyword_text")!,r.S("keyword_text")!)),"published keyword reports (up to 200 suggestions)"));
    }
}
