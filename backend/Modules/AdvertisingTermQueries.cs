using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;
using static Yfn.Workbench.Api.Modules.AdvertisingDetailQueries;

namespace Yfn.Workbench.Api.Modules;

// Related-ASIN scope (Gap 1) and search-term period windows / identity mode (Gap 2) live in this module.
// Campaign budget utilization (daily cost / budget ratio, period sums over paired days) is a separate seam
// owned elsewhere. This module intentionally exposes no budget-usage field or placeholder for it.
// New scope fields are additive and optional; defaults keep the previous target/report behavior.
// Source identity (source account, market, ad type) is never dropped when identities or related campaigns
// are grouped: only explicit, same-source evidence is aggregated.

public sealed class TermQuery
{
    public string Preset { get; set; } = "custom";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] ShopIds { get; set; } = [];
    public string[] SiteIds { get; set; } = [];
    public string? MarketId { get; set; }
    public string? CampaignId { get; set; }
    public string KeywordText { get; set; } = "";
    public string Kind { get; set; } = "targets";
    public string? GroupKey { get; set; }
    public ReportSort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
    // Related-campaign scope: one advertised ASIN of the current campaign, validated against product evidence.
    public string? SelectedAsin { get; set; }
    // Search-term identity population: "separate" (source-level, default) or "merged".
    public string IdentityMode { get; set; } = "separate";
    // Same-word aggregation (legacy aggregate=True): collapse rows that share a word multiset, search terms only.
    public bool Aggregate { get; set; }
    // Requested complete-day comparison windows: d7, d14, d30. Empty means none.
    public string[] Windows { get; set; } = [];
    // Accepted for contract uniformity. Term rows aggregate several report identities and count records before
    // returning, so the month is not preserved here yet: the response says applied=original with the reason.
    public string DisplayCurrency { get; set; } = "original";
}
public sealed class SimulationScope
{
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] ShopIds { get; set; } = [];
    public string[] SiteIds { get; set; } = [];
}
public sealed class SimulationItem
{
    public string ItemKey { get; set; } = "";
    public string Text { get; set; } = "";
    public string? TargetId { get; set; }
    public string CampaignId { get; set; } = "";
    public string? AdGroupId { get; set; }
    public string SourceFamily { get; set; } = "";
}
public sealed class SimulationQuery
{
    public string SimulationType { get; set; } = "";
    public SimulationScope Scope { get; set; } = new();
    public string? MarketId { get; set; }
    public string? CampaignId { get; set; }
    public string? Query { get; set; }
    public SimulationItem[] Items { get; set; } = [];
    // Accepted for contract uniformity; the what-if arithmetic runs on window totals, so the result stays in the
    // campaign currency and the response says so instead of converting after a multi-month aggregation.
    public string DisplayCurrency { get; set; } = "original";
}

// Pure ASIN-scope resolution result. "selectionInvalid" is mapped to HTTP 422 by the endpoints.
public sealed record AsinResolution(string State, string? Resolution, string? SelectedAsin, string? UnavailableReason, string[] Choices);
// Report source identity that owns an advertised-product fact. Related evidence never crosses it.
public sealed record ProductSourceIdentity(string SourceAccount, string MarketId, string AdType);
// One row of product-source evidence, at or before the evidence cutoff date.
public sealed record ProductAsinEvidence(string SourceAccount, string MarketId, string AdType, string CampaignId, string? AdGroupId, string? Asin, string? State, DateOnly? LastSeen, DateTime? ObservedAt);
// Source-level or merged search-term identity. Key is opaque and stable within {scope, identityMode}.
// Source account, market, ad type and currency are part of the identity so different sources never merge.
public sealed record TermIdentity(string Mode, string? SourceAccount, string? MarketId, string? AdType, string? CampaignId, string? GroupId,
    string? SourceFamily, string? TargetId, string? Currency, string NormalizedQuery)
{
    public string Key => AdvertisingTermQueries.IdentityKey(Mode, SourceAccount, MarketId, AdType, CampaignId, GroupId, SourceFamily, TargetId, Currency, NormalizedQuery);
}

public static class AdvertisingTermQueries
{
    // Legacy PERIOD_METRICS: a period sort field accepts only these five comparison metrics.
    private static readonly string[] PeriodSortMetrics = ["clicks", "cost", "adSales", "adOrders", "cvr"];
    private static readonly string[] SimulationTypes=["queryCompare","singleSearchTermRemoval","batchSearchTermRemoval","batchTargetRemoval"];
    private static readonly string[] WindowNames=["d7","d14","d30"];
    private sealed record RelatedScopeState(string State,string? Resolution,string? SelectedAsin,string? UnavailableReason,
        string[] Choices,string[] IncludedCampaigns,Dictionary<string,string[]> AsinsByCampaign,string? SourceAccount,string? AdType);
    public static void MapAdvertisingTermQueries(this WebApplication app)
    {
        app.MapPost("/api/ads/terms/groups/query", Groups);
        app.MapGet("/api/ads/terms/asin-options", AsinOptions);
        app.MapPost("/api/ads/terms/items/query", Items);
        app.MapPost("/api/ads/simulations/{simulationType}", Simulate);
        app.MapGet("/api/capabilities",()=>Results.Ok(new{capabilities=SimulationTypes.Select(t=>new{key="ads.sim."+t,available=true,unavailableReason=(string?)null}).ToArray()}));
    }

    // ---- Pure helpers (offline-testable, no database) ----

    public static string NormalizeAsin(string? asin)=>(asin??"").Trim().ToUpperInvariant();
    public static string[] StableAsinChoices(IEnumerable<string?> asins)=>
        asins.Select(NormalizeAsin).Where(a=>a.Length>0).Distinct(StringComparer.Ordinal).OrderBy(a=>a,StringComparer.Ordinal).ToArray();
    public static AsinResolution ResolveAsin(string[] choices,string? selectedAsin,bool evidenceAvailable)
    {
        var selected=string.IsNullOrWhiteSpace(selectedAsin)?null:NormalizeAsin(selectedAsin);
        if(selected is not null&&!choices.Contains(selected,StringComparer.Ordinal))
            return new("selectionInvalid",null,selected,"ASIN is not advertised by this campaign",choices);
        if(choices.Length==0)
            return evidenceAvailable
                ?new("noAsin",null,null,"No advertised ASIN found for this campaign",choices)
                :new("unavailable",null,null,"Current campaign product evidence is unavailable",choices);
        if(selected is not null)return new("resolved","explicit",selected,null,choices);
        // A single ASIN may resolve automatically; several ASINs always require the caller's explicit choice.
        return choices.Length==1?new("resolved","auto",choices[0],null,choices)
            :new("selectionRequired",null,null,"该广告活动包含多个 ASIN；需先明确选择 ASIN 才能做关联活动分析",choices);
    }
    // Evidence is always filtered to one report source identity before ASIN sets or related campaigns are derived.
    public static Dictionary<string,string[]> AsinsByCampaign(IEnumerable<ProductAsinEvidence> evidence,ProductSourceIdentity source)=>
        evidence.Where(e=>e.SourceAccount==source.SourceAccount&&e.MarketId==source.MarketId&&e.AdType==source.AdType)
            .Where(e=>NormalizeAsin(e.Asin).Length>0).GroupBy(e=>e.CampaignId,StringComparer.Ordinal)
            .ToDictionary(g=>g.Key,g=>g.Select(e=>NormalizeAsin(e.Asin)).Distinct(StringComparer.Ordinal).OrderBy(a=>a,StringComparer.Ordinal).ToArray(),StringComparer.Ordinal);
    public static string[] RelatedCampaigns(IEnumerable<ProductAsinEvidence> evidence,ProductSourceIdentity source,string? currentCampaignId,string selectedAsin)
    {
        var asin=NormalizeAsin(selectedAsin);
        return evidence.Where(e=>e.SourceAccount==source.SourceAccount&&e.MarketId==source.MarketId&&e.AdType==source.AdType)
            .Where(e=>NormalizeAsin(e.Asin)==asin&&e.CampaignId!=currentCampaignId)
            .Select(e=>e.CampaignId).Distinct(StringComparer.Ordinal).OrderBy(c=>c,StringComparer.Ordinal).ToArray();
    }

    // Complete-day windows end two days before the Asia/Shanghai anchor date; start is inclusive.
    public static DateOnly ShanghaiDate(DateTime utc)=>DateOnly.FromDateTime(utc.AddHours(8));
    public static DateOnly ShanghaiToday()=>ShanghaiDate(DateTime.UtcNow);
    public static int WindowDays(string name)=>name switch{"d7"=>7,"d14"=>14,"d30"=>30,_=>0};
    public static (DateOnly Start,DateOnly End) CompleteDayWindow(DateOnly anchorDate,int days)
    {
        var end=anchorDate.AddDays(-2);
        return (end.AddDays(-(days-1)),end);
    }

    public static string IdentityKey(string mode,string? sourceAccount,string? marketId,string? adType,string? campaignId,string? groupId,
        string? sourceFamily,string? targetId,string? currency,string? normalizedQuery)=>
        Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new[]{mode,sourceAccount,marketId,adType,campaignId,groupId,sourceFamily,targetId,currency,normalizedQuery})));
    public static TermIdentity IdentityOf(Dictionary<string,object?> row,string identityMode)
    {
        var query=SimulationRules.Normalize(row.S("search_term"));
        // Merged combines keyword and product-target rows only within the same source identity.
        return identityMode=="merged"
            ?new TermIdentity("merged",row.S("source_account"),row.S("market_id"),row.S("ad_type"),row.S("campaign_id"),row.S("group_id"),null,null,row.S("currency"),query)
            :new TermIdentity("separate",row.S("source_account"),row.S("market_id"),row.S("ad_type"),row.S("campaign_id"),row.S("group_id"),Family(row),Target(row),row.S("currency"),query);
    }
    public static Dictionary<string,List<Dictionary<string,object?>>> GroupByIdentity(IEnumerable<Dictionary<string,object?>> rows,string identityMode,ISet<string>? population)=>
        GroupByKey(rows,row=>IdentityOf(row,identityMode).Key,population);
    // The same population rule for any server-issued row key (identity, aggregate key or row key).
    public static Dictionary<string,List<Dictionary<string,object?>>> GroupByKey(IEnumerable<Dictionary<string,object?>> rows,
        Func<Dictionary<string,object?>,string> keyOf,ISet<string>? population)
    {
        var groups=new Dictionary<string,List<Dictionary<string,object?>>>(StringComparer.Ordinal);
        foreach(var row in rows)
        {
            var key=keyOf(row);
            // The population is the selected-period identity set; comparison windows never add identities.
            if(population is not null&&!population.Contains(key))continue;
            if(!groups.TryGetValue(key,out var list)){list=[];groups[key]=list;}
            list.Add(row);
        }
        return groups;
    }
    public static string WindowState(bool covered,bool hasRecord)=>!covered?"uncovered":hasRecord?"present":"noRecord";
    public static int NullsLastCompare(decimal? left,decimal? right,string? direction)
    {
        if(left is null&&right is null)return 0;
        if(left is null)return 1;
        if(right is null)return -1;
        return string.Equals(direction,"asc",StringComparison.OrdinalIgnoreCase)?left.Value.CompareTo(right.Value):right.Value.CompareTo(left.Value);
    }
    // Text ordering: ascending keeps the ascending comparison; descending inverts it. Ties use the stable key.
    public static int TextOrderCompare(string? leftText,string? rightText,string? direction,string leftKey,string rightKey)
    {
        var cmp=string.Compare(leftText??"",rightText??"",StringComparison.Ordinal);
        if(string.Equals(direction,"desc",StringComparison.OrdinalIgnoreCase))cmp=-cmp;
        return cmp!=0?cmp:string.CompareOrdinal(leftKey,rightKey);
    }
    public static Dictionary<string,decimal?> SummedNumbers(IEnumerable<Dictionary<string,object?>> rows)
    {
        // Ratios come from summed operands, never from averaging per-row ratios. Each figure is the sum of the known
        // values of the set (legacy total()); an empty set stays unknown rather than zero.
        var values=rows as IList<Dictionary<string,object?>>??rows.ToList();var aggregate=new Dictionary<string,object?>();
        foreach(var key in Additive)aggregate[key]=values.Count==0?null:TermAggregates.Sum(values.Select(r=>r.N(key)));
        return AdNumbers(aggregate);
    }
    // Item metrics keep the existing single-record metric map for target rows (including the last known daily
    // budget) and aggregate only for search-term identities.
    public static Dictionary<string,decimal?> ItemNumbers(string kind,IEnumerable<Dictionary<string,object?>> rows)
    {
        var values=rows as IList<Dictionary<string,object?>>??rows.ToList();
        return kind=="targets"?AdNumbers(values[0]):SummedNumbers(values);
    }

    // ---- Endpoints ----

    private static TermQuery Normalize(TermQuery q)
    {
        q.MarketId=string.IsNullOrWhiteSpace(q.MarketId)?null:q.MarketId.Trim();
        q.CampaignId=string.IsNullOrWhiteSpace(q.CampaignId)?null:q.CampaignId.Trim();
        q.SelectedAsin=string.IsNullOrWhiteSpace(q.SelectedAsin)?null:NormalizeAsin(q.SelectedAsin);
        q.Windows??=[];if(string.IsNullOrWhiteSpace(q.IdentityMode))q.IdentityMode="separate";
        // Identity mode only selects a search-term population; target rows keep the previous separate identity.
        if(q.Kind=="targets")q.IdentityMode="separate";
        return q;
    }
    public static bool Validate(TermQuery q)=>Dates(q.StartDate,q.EndDate,out _,out _)&&q.Kind is "targets" or "searchTerms"&&
        q.Page is >=1 and <=100000&&q.PageSize is >=1 and <=200&&q.KeywordText is not null&&q.KeywordText.Length<=200&&q.MarketId?.Length is not >128&&q.CampaignId?.Length is not >128&&
        q.SelectedAsin?.Length is not >64&&q.IdentityMode is "separate" or "merged"&&
        q.Windows is not null&&q.Windows.Length<=3&&q.Windows.Distinct(StringComparer.Ordinal).Count()==q.Windows.Length&&q.Windows.All(w=>WindowDays(w)>0)&&
        (q.Windows.Length==0||q.Kind=="searchTerms")&&(q.CampaignId is null||q.MarketId is not null)&&
        // Same-word aggregation is a search-term report capability only.
        (q.Aggregate is false||q.Kind=="searchTerms")&&
        // An ASIN selection is only meaningful inside one campaign scope; it is never silently ignored.
        (q.SelectedAsin is null||(q.CampaignId is not null&&q.MarketId is not null))&&
        new[]{q.ShopIds,q.SiteIds}.All(a=>a is not null&&a.Length<=100&&a.All(x=>x is not null&&x.Length<=128))&&(q.Sort?.Direction is null or "asc" or "desc");
    private static string[] SourceKinds(string kind)=>kind=="targets"?["keyword","target"]:["search_keyword","search_target"];
    private static string[] SelectedMarkets(TermQuery q)=>q.MarketId is not null?[q.MarketId]:q.SiteIds.Length>0?q.SiteIds:q.ShopIds;
    private static string TextOf(Dictionary<string,object?> r,string kind)=>kind=="searchTerms"?r.S("search_term")??"":r.S("keyword_text")??r.S("expression")??"";

    // Echo mirrors the request with the normalized values the server actually applied, without rewriting the
    // bound request object to server-resolved values.
    private static Dictionary<string,object?> Echo(TermQuery q,string? appliedSelectedAsin)=>new(StringComparer.Ordinal)
    {
        ["preset"]=q.Preset,["startDate"]=q.StartDate,["endDate"]=q.EndDate,["shopIds"]=q.ShopIds,["siteIds"]=q.SiteIds,
        ["marketId"]=q.MarketId,["campaignId"]=q.CampaignId,["keywordText"]=q.KeywordText,["kind"]=q.Kind,["groupKey"]=q.GroupKey,
        ["sort"]=q.Sort,["page"]=q.Page,["pageSize"]=q.PageSize,["selectedAsin"]=appliedSelectedAsin,
        ["identityMode"]=q.IdentityMode,["windows"]=q.Windows,["aggregate"]=q.Aggregate
    };

    private static async Task<List<Dictionary<string,object?>>> QueryFacts(WorkbenchDbContext db,TermQuery q,DateOnly start,DateOnly end,CancellationToken ct,bool monthly=false)=>
        await Facts(db,SourceKinds(q.Kind),start,end,q.MarketId??"","","","",q.KeywordText,q.ShopIds,q.SiteIds,ct,monthly:monthly);

    // Product evidence is bounded by an explicit cutoff date. There is no all-dates read.
    private static async Task<List<ProductAsinEvidence>> ProductEvidence(WorkbenchDbContext db,string marketId,DateOnly end,CancellationToken ct)
    {
        var rows=await Rows(db,"""
            SELECT DISTINCT ON (source_account,ad_type,campaign_id,group_id,asin) source_account,market_id,ad_type,campaign_id,group_id,asin,state,serving_status,business_date,published_at FROM (
              SELECT source_account,market_id,ad_type,campaign_id,group_id,upper(trim(asin)) AS asin,state,serving_status,business_date,published_at
              FROM mart.reporting_ad_daily WHERE report_kind='product' AND market_id=@market AND business_date<=@end
              AND asin IS NOT NULL AND trim(asin)<>'') e
            ORDER BY source_account,ad_type,campaign_id,group_id,asin,business_date DESC,published_at DESC
            """,new Dictionary<string,object?>{["market"]=marketId,["end"]=end},ct);
        return rows.Select(r=>new ProductAsinEvidence(r.S("source_account")??"",r.S("market_id")!,r.S("ad_type")??"",r.S("campaign_id")!,r.S("group_id"),r.S("asin"),r.S("state"),
            r["business_date"] is DateOnly d?d:null,r["published_at"] as DateTime?)).ToList();
    }

    private static async Task<RelatedScopeState> ResolveRelatedScope(WorkbenchDbContext db,TermQuery q,DateOnly end,CancellationToken ct)
    {
        if(q.CampaignId is null)return new("notApplicable",null,null,null,[],[],new(StringComparer.Ordinal),null,null);
        var evidence=await ProductEvidence(db,q.MarketId!,end,ct);
        var campaignEvidence=evidence.Where(e=>e.CampaignId==q.CampaignId).ToArray();
        var sources=campaignEvidence.Select(e=>new ProductSourceIdentity(e.SourceAccount,e.MarketId,e.AdType)).Distinct().ToArray();
        if(sources.Length>1)
            // The request has no source-account/ad-type selector, so related scope cannot be resolved without merging sources.
            return new("unavailable",null,null,"Current campaign product evidence spans multiple source accounts or ad types; related scope is ambiguous and no related campaigns are inferred",[],[],new(StringComparer.Ordinal),null,null);
        var source=sources.Length==1?sources[0]:null;
        var choices=StableAsinChoices(campaignEvidence.Select(e=>e.Asin));
        var resolution=ResolveAsin(choices,q.SelectedAsin,evidence.Count>0);
        if(resolution.State=="selectionInvalid")throw new BadHttpRequestException(resolution.UnavailableReason??"Invalid ASIN selection",422);
        var included=resolution.State=="resolved"&&source is not null?RelatedCampaigns(evidence,source,q.CampaignId,resolution.SelectedAsin!):[];
        var asins=source is null?new(StringComparer.Ordinal):AsinsByCampaign(evidence,source);
        return new(resolution.State,resolution.Resolution,resolution.SelectedAsin,resolution.UnavailableReason,resolution.Choices,included,asins,source?.SourceAccount,source?.AdType);
    }
    private static List<Dictionary<string,object?>> ScopeRows(List<Dictionary<string,object?>> rows,TermQuery q,RelatedScopeState scope)
    {
        if(q.CampaignId is null)return rows;
        if(scope.State=="resolved")
        {
            var allowed=scope.IncludedCampaigns.Append(q.CampaignId).ToHashSet(StringComparer.Ordinal);
            // Same source identity only: the scope is one source account, market and ad type.
            return rows.Where(r=>r.S("campaign_id") is { } c&&allowed.Contains(c)&&r.S("source_account")==scope.SourceAccount
                &&r.S("market_id")==q.MarketId&&r.S("ad_type")==scope.AdType).ToList();
        }
        // Unresolved related scope keeps the current campaign (never a silent first choice or an unrelated campaign).
        return rows.Where(r=>r.S("campaign_id")==q.CampaignId).ToList();
    }
    private static async Task<object?> RelatedScopeBlock(WorkbenchDbContext db,TermQuery q,RelatedScopeState scope,DateOnly end,CancellationToken ct)
    {
        if(q.CampaignId is null)return new{state="notApplicable",resolution=(string?)null,selectedAsin=(string?)null,choices=Array.Empty<string>(),
            includedCampaigns=Array.Empty<object>(),mixedAsinCoverage=(object?)null,currentCampaignAdvertisesOtherAsins=(bool?)null,
            sourceAccount=(string?)null,adType=(string?)null,unavailableReason=(string?)null};
        var resolved=scope.State=="resolved";
        var ids=scope.IncludedCampaigns.Append(q.CampaignId).Distinct(StringComparer.Ordinal).ToArray();
        var meta=await Rows(db,"SELECT DISTINCT ON (campaign_id) campaign_id,campaign_name,state,serving_status,published_at AS observed_at FROM mart.reporting_ad_daily WHERE report_kind='campaign' AND market_id=@market AND campaign_id=ANY(@ids) AND business_date<=@end AND (@source='' OR source_account=@source) AND (@adtype='' OR ad_type=@adtype) ORDER BY campaign_id,business_date DESC,published_at DESC",
            new Dictionary<string,object?>{["market"]=q.MarketId,["ids"]=ids,["end"]=end,["source"]=scope.SourceAccount??"",["adtype"]=scope.AdType??""},ct);
        var byId=meta.Where(r=>r.S("campaign_id") is not null).ToDictionary(r=>r.S("campaign_id")!,r=>r,StringComparer.Ordinal);
        var selected=scope.SelectedAsin;
        var included=resolved?scope.IncludedCampaigns.Select(id=>{
            var asins=scope.AsinsByCampaign.GetValueOrDefault(id)??(selected is null?[]:[selected]);
            var otherCount=asins.Count(a=>a!=selected);
            var row=byId.GetValueOrDefault(id);
            return (object)new{marketId=q.MarketId,campaignId=id,name=row?.S("campaign_name")??id,status=row is null?UnknownState():State(row),
                sourceAccount=scope.SourceAccount,adType=scope.AdType,
                alsoAdvertisesOtherAsins=(bool?)(otherCount>0),otherAsinCount=(int?)otherCount};}).ToArray():Array.Empty<object>();
        var withOther=resolved?scope.IncludedCampaigns.Count(id=>(scope.AsinsByCampaign.GetValueOrDefault(id)??[]).Any(a=>a!=selected)):0;
        return new{state=scope.State,resolution=scope.Resolution,selectedAsin=selected,choices=scope.Choices,includedCampaigns=included,
            mixedAsinCoverage=resolved?new{includedCampaignCount=scope.IncludedCampaigns.Length,withOtherAsinsCount=withOther,unknownCount=0}:(object?)null,
            currentCampaignAdvertisesOtherAsins=scope.Choices.Length==0?(bool?)null:scope.Choices.Any(a=>a!=selected),
            sourceAccount=scope.SourceAccount,adType=scope.AdType,unavailableReason=scope.UnavailableReason};
    }

    private static async Task<IResult> AsinOptions(string? marketId,string? campaignId,WorkbenchDbContext db,CancellationToken ct)
    {
        marketId=string.IsNullOrWhiteSpace(marketId)?null:marketId.Trim();
        campaignId=string.IsNullOrWhiteSpace(campaignId)?null:campaignId.Trim();
        if(marketId is null||campaignId is null||marketId.Length>128||campaignId.Length>128)
            return Results.BadRequest(new{title="marketId and campaignId are required"});
        // Documented evidence cutoff: the latest complete day (Asia/Shanghai today minus two days).
        var evidenceThrough=ShanghaiToday().AddDays(-2);
        var evidence=await ProductEvidence(db,marketId,evidenceThrough,ct);
        var campaignEvidence=evidence.Where(e=>e.CampaignId==campaignId).ToArray();
        var known=await Rows(db,"SELECT 1 AS found FROM mart.reporting_ad_daily WHERE report_kind='campaign' AND market_id=@market AND campaign_id=@campaign AND business_date<=@end LIMIT 1",
            new Dictionary<string,object?>{["market"]=marketId,["campaign"]=campaignId,["end"]=evidenceThrough},ct);
        var (coverageStart,coverageEnd)=CompleteDayWindow(ShanghaiToday(),30);
        var coverage=await SourceCoverage(db,["product"],coverageStart,coverageEnd,[marketId],ct);
        var result=Envelope(Array.Empty<object>(),0,1,1,new{marketId,campaignId},"mart.reporting_ad_daily","asin",coverage.AsOf,coverage.State);
        result["coverage"]=coverage.Coverage;
        result["evidenceThrough"]=evidenceThrough.ToString("yyyy-MM-dd");
        if(known.Count==0&&campaignEvidence.Length==0)
        {
            // A campaign that does not exist in this market has no option item. Nothing is inferred.
            result["item"]=null;return Results.Ok(result);
        }
        var sources=campaignEvidence.Select(e=>new ProductSourceIdentity(e.SourceAccount,e.MarketId,e.AdType)).Distinct()
            .OrderBy(s=>s.SourceAccount,StringComparer.Ordinal).ThenBy(s=>s.AdType,StringComparer.Ordinal).ToArray();
        var sourceIdentities=sources.Select(s=>new{sourceAccount=s.SourceAccount,adType=s.AdType}).ToArray();
        if(sources.Length>1)
        {
            // Never merge ASIN evidence that belongs to different source accounts or ad types.
            var ambiguousReason="该广告活动的商品证据涉及多个来源账号或广告类型；未明确来源范围时无法确定 ASIN 选项";
            result["item"]=new{marketId,campaignId,state="unavailable",options=Array.Empty<object>(),autoSelectedAsin=(string?)null,
                unavailableReason=ambiguousReason,evidenceThrough=evidenceThrough.ToString("yyyy-MM-dd"),stateBasis="observed",sourceIdentities};
            result["completeness"]=coverage.State=="complete"?"complete":"partial";
            result["unavailableReason"]=ambiguousReason;
            return Results.Ok(result);
        }
        var source=sources.Length==1?sources[0]:null;
        var scopedEvidence=source is null?[]:evidence.Where(e=>e.SourceAccount==source.SourceAccount&&e.MarketId==source.MarketId&&e.AdType==source.AdType).ToArray();
        var options=campaignEvidence.GroupBy(e=>NormalizeAsin(e.Asin),StringComparer.Ordinal).Where(g=>g.Key.Length>0)
            .OrderBy(g=>g.Key,StringComparer.Ordinal).Select(g=>
            {
                var latest=g.OrderByDescending(e=>e.LastSeen??DateOnly.MinValue).ThenByDescending(e=>e.ObservedAt??DateTime.MinValue).First();
                // No authoritative "current product state" source exists here: report state is an observed basis.
                var basis=g.Any(e=>e.LastSeen is not null)?"observed":"unknown";
                var relatedCount=source is null?0:scopedEvidence.Where(e=>NormalizeAsin(e.Asin)==g.Key&&e.CampaignId!=campaignId)
                    .Select(e=>e.CampaignId).Distinct(StringComparer.Ordinal).Count();
                return new{asin=g.Key,adGroupIds=g.Select(e=>e.AdGroupId).Where(x=>x is not null).Distinct(StringComparer.Ordinal).OrderBy(x=>x,StringComparer.Ordinal).ToArray(),
                    productState=latest.State,productStateObservedAt=latest.ObservedAt,stateBasis=basis,evidenceThrough=evidenceThrough.ToString("yyyy-MM-dd"),
                    relatedCampaignCount=(int?)relatedCount};
            }).ToArray();
        var state=options.Length==0?(evidence.Count==0?"unavailable":"none"):options.Length==1?"single":"multiple";
        var reason=state switch{"unavailable"=>"该站点暂无商品来源证据","none"=>"该广告活动未找到已投放的 ASIN",_=>null};
        result["item"]=new{marketId,campaignId,state,options,autoSelectedAsin=state=="single"?options[0].asin:null,unavailableReason=reason,
            evidenceThrough=evidenceThrough.ToString("yyyy-MM-dd"),stateBasis=options.Length==0?"unknown":"observed",sourceIdentities};
        result["completeness"]=state=="unavailable"?"unavailable":coverage.State=="complete"?"complete":"partial";
        if(coverage.State!="complete")
            result["warnings"]=((string[])result["warnings"]!).Append("Product source coverage is incomplete for this market; ASIN evidence is reported as observed, not extrapolated.").ToArray();
        result["unavailableReason"]=reason;
        return Results.Ok(result);
    }

    private static string? Relation(Dictionary<string,object?> row,TermQuery q)=>q.CampaignId is null?null:row.S("campaign_id")==q.CampaignId?"current":"related";
    private static async Task<IResult> Groups(TermQuery q,WorkbenchDbContext db,CancellationToken ct)
    {
        q=Normalize(q);if(!Validate(q))return Results.BadRequest();Dates(q.StartDate,q.EndDate,out var start,out var end);
        // Period windows are a search-term item concept; there is no group-level window aggregate to serve.
        if(q.Windows.Length>0)return Results.BadRequest(new{title="windows are only supported on /api/ads/terms/items/query"});
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        var scope=await ResolveRelatedScope(db,q,end,ct);
        var rows=ScopeRows(await QueryFacts(db,q,start,end,ct),q,scope);
        var data=rows.GroupBy(GroupKey).Select(g=>{var r=g.First();var itemCount=q.Kind=="searchTerms"
            ?g.Select(x=>q.Aggregate?AggregateRowKey(x):IdentityOf(x,q.IdentityMode).Key).Distinct(StringComparer.Ordinal).Count()
            :g.Count();return new{groupKey=g.Key,campaignId=r.S("campaign_id"),campaignName=r.S("campaign_name"),
            adGroupId=r.S("group_id"),adGroupName=r.S("group_name"),relationToCurrent=Relation(r,q),itemCount};}).ToArray();
        var cover=await SourceCoverage(db,SourceKinds(q.Kind),start,end,SelectedMarkets(q),ct);
        var result=Envelope(data,data.Length,1,Math.Max(1,data.Length),Echo(q,scope.SelectedAsin),"mart.reporting_ad_daily",q.Kind+"Groups",cover.AsOf,cover.State);
        result["coverage"]=cover.Coverage;
        result["relatedScope"]=await RelatedScopeBlock(db,q,scope,end,ct);
        await tx.CommitAsync(ct);return Results.Ok(result);
    }

    private static async Task<IResult> Items(TermQuery q,WorkbenchDbContext db,CancellationToken ct)
    {
        q=Normalize(q);if(!Validate(q))return Results.BadRequest();Dates(q.StartDate,q.EndDate,out var start,out var end);
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        var scope=await ResolveRelatedScope(db,q,end,ct);
        // Money is converted on the rows themselves, before any aggregation, so record counts and identity counts
        // are untouched while every sum, ratio, total and sort works on converted operands.
        var converting=q.DisplayCurrency is not ("original");
        var facts=await QueryFacts(db,q,start,end,ct,monthly:converting);
        var money=await AdvertisingQueries.AdCurrency.Create(db,q.DisplayCurrency,facts,null,ct);
        var all=ScopeRows(facts,q,scope);
        if(money.Converted)
        {
            // The month split exists only so money can be converted: after conversion the rows are folded back to
            // the source fact grain, so record counts, member counts and spelling counts stay exactly as before.
            all=money.MergeBy(money.Scale(all),AdvertisingDetailQueries.FactsIdentity);
        }
        var windowOrder0=q.Kind=="searchTerms"?q.Windows.Distinct(StringComparer.Ordinal).OrderBy(WindowDays).ToArray():[];
        var windowMonths=windowOrder0.Select(name=>CompleteDayWindow(ShanghaiToday(),WindowDays(name)).Start)
            .Select(a=>new DateOnly(a.Year,a.Month,1)).Distinct().ToArray();
        var accounts=all.Select(row=>row.S("source_account")).Where(account=>account is not null).Distinct().ToArray();
        var monthRows=windowMonths.SelectMany(month=>accounts.Select(account=>(Dictionary<string,object?>)new Dictionary<string,object?>
            { ["rate_month"]=month, ["source_account"]=account })).Concat(all).ToList();
        var currency=await AdvertisingQueries.AdCurrency.Create(db,q.DisplayCurrency,monthRows,[],ct);
        if(currency.Converted)all=currency.Scale(all);
        var rows=q.GroupKey is null?all:all.Where(r=>GroupKey(r)==q.GroupKey).ToList();
        var metricKeys=AdNumbers(new()).Keys.ToHashSet(StringComparer.Ordinal);
        var field=q.Sort?.Field??"cost";var direction=q.Sort?.Direction??"desc";
        string? windowField=null;var metricField=field;
        if(field!="text"&&field.Contains('.',StringComparison.Ordinal))
        {
            var parts=field.Split('.',2);
            if(q.Kind!="searchTerms"||!q.Windows.Contains(parts[0])||!PeriodSortMetrics.Contains(parts[1]))return Results.BadRequest();
            windowField=parts[0];metricField=parts[1];
        }
        else if(field!="text"&&!metricKeys.Contains(field))return Results.BadRequest();

        var identityMode=q.Kind=="searchTerms"?q.IdentityMode:"separate";
        var aggregateMode=q.Kind=="searchTerms"&&q.Aggregate;
        // Same-word aggregation keys a row by its word multiset (legacy aggregate=True); a row without any query
        // word keeps its own source identity and is never merged with another row.
        Func<Dictionary<string,object?>,string> keyOf=aggregateMode
            ?AggregateRowKey
            :q.Kind=="searchTerms"?row=>IdentityOf(row,identityMode).Key:ItemKey;
        var population=rows.Where(_=>q.Kind=="searchTerms").Select(keyOf).ToHashSet(StringComparer.Ordinal);
        var groups=new Dictionary<string,List<Dictionary<string,object?>>>(StringComparer.Ordinal);
        var identities=new Dictionary<string,TermIdentity>(StringComparer.Ordinal);
        var keys=new List<string>();
        foreach(var r in rows)
        {
            var identity=q.Kind=="searchTerms"&&!aggregateMode?IdentityOf(r,identityMode):null;
            var key=keyOf(r);
            if(groups.TryGetValue(key,out var existing)){existing.Add(r);continue;}
            groups[key]=[r];keys.Add(key);
            if(identity is not null)identities[key]=identity;
        }
        var aggregates=aggregateMode
            ?TermAggregates.Build(rows.Select(SourceRecord),r=>string.Join('\u0000',new[]{r.Source,r.GroupId,r.TargetId,r.TargetText,r.MatchType,r.Query}))
                .ToDictionary(a=>AggregatePrefix+a.Key,StringComparer.Ordinal)
            :new Dictionary<string,TermAggregate>(StringComparer.Ordinal);

        // Windows are anchored to Asia/Shanghai today minus two days and joined onto the selected-period population.
        var anchor=ShanghaiToday();
        var windowOrder=q.Kind=="searchTerms"?q.Windows.Distinct(StringComparer.Ordinal).OrderBy(WindowDays).ToArray():[];
        var windowSlices=new Dictionary<string,(DateOnly Start,DateOnly End,string CoverageState,object? Coverage)>(StringComparer.Ordinal);
        var windowGroups=new Dictionary<string,Dictionary<string,List<Dictionary<string,object?>>>>(StringComparer.Ordinal);
        foreach(var name in windowOrder)
        {
            var (ws,we)=CompleteDayWindow(anchor,WindowDays(name));
            var coverage=await SourceCoverage(db,SourceKinds(q.Kind),ws,we,SelectedMarkets(q),ct);
            windowSlices[name]=(ws,we,coverage.State,coverage.Coverage);
            var windowRows=ScopeRows(await Facts(db,SourceKinds(q.Kind),ws,we,q.MarketId??"","","","",q.KeywordText,q.ShopIds,q.SiteIds,ct,monthly:converting),q,scope);
            if(currency.Converted)windowRows=currency.Scale(windowRows);
            windowGroups[name]=coverage.State=="complete"?GroupByKey(windowRows,keyOf,population)
                :new(StringComparer.Ordinal);
        }
        var windowNumbers=windowGroups.ToDictionary(g=>g.Key,g=>g.Value.ToDictionary(x=>x.Key,x=>SummedNumbers(x.Value),StringComparer.Ordinal),StringComparer.Ordinal);
        var numbers=groups.ToDictionary(g=>g.Key,g=>ItemNumbers(q.Kind,g.Value),StringComparer.Ordinal);

        // A text sort uses the display spelling of an aggregate row and the row text otherwise.
        string TextFor(string key)=>aggregates.TryGetValue(key,out var aggregate)?aggregate.DisplayQuery:TextOf(groups[key][0],q.Kind);
        keys.Sort((a,b)=>
        {
            int cmp;
            if(field=="text")
                return TextOrderCompare(TextFor(a),TextFor(b),direction,a,b);
            if(windowField is not null)
                cmp=NullsLastCompare(windowNumbers[windowField].TryGetValue(a,out var wa)?wa.GetValueOrDefault(metricField):null,
                    windowNumbers[windowField].TryGetValue(b,out var wb)?wb.GetValueOrDefault(metricField):null,direction);
            else
                cmp=NullsLastCompare(numbers[a].GetValueOrDefault(metricField),numbers[b].GetValueOrDefault(metricField),direction);
            return cmp!=0?cmp:string.CompareOrdinal(a,b);
        });

        var relatedAllowed=scope.State is "resolved" or "notApplicable";
        // Related rows share the same report source identity (account, market, ad type) and currency; the term text is
        // compared as normalized full text, never by target id.
        string RelatedKey(Dictionary<string,object?> r)=>q.Kind=="searchTerms"
            ?string.Join("\u0000",new[]{r.S("source_account"),r.S("market_id"),r.S("ad_type"),r.S("currency"),TermAggregates.NormalizeText(r.S("search_term"))})
            :string.Join("\u0000",new[]{r.S("source_account"),r.S("market_id"),r.S("ad_type"),r.S("currency"),Family(r),TermAggregates.NormalizeText(TextOf(r,q.Kind))});
        var relatedLookup=all.GroupBy(RelatedKey,StringComparer.Ordinal).ToDictionary(g=>g.Key,g=>g.ToList(),StringComparer.Ordinal);
        // Confirmed-active keyword evidence per normalized target text (legacy keyword_global presence).
        var presenceLookup=q.Kind=="targets"
            ?all.Where(x=>Family(x)=="keyword"&&!DeliveryBlocked(x))
                .GroupBy(x=>TermAggregates.NormalizeText(TextOf(x,"targets")),StringComparer.Ordinal)
                .ToDictionary(g=>g.Key,g=>g.ToList(),StringComparer.Ordinal)
            :new Dictionary<string,List<Dictionary<string,object?>>>(StringComparer.Ordinal);

        var data=keys.Skip((q.Page-1)*q.PageSize).Take(q.PageSize).Select(key=>
        {
            var group=groups[key];var r=group[0];var identity=identities.GetValueOrDefault(key);var aggregate=aggregates.GetValueOrDefault(key);
            // An aggregate row is described by every member record; its own metrics are the current campaign's members.
            var itemRows=aggregate is not null&&q.CampaignId is not null?group.Where(x=>x.S("campaign_id")==q.CampaignId).ToList():group;
            List<Dictionary<string,object?>> relatedRows;
            if(aggregate is not null)relatedRows=q.CampaignId is null?[]:group.Where(x=>x.S("campaign_id")!=q.CampaignId).ToList();
            else relatedRows=relatedLookup.TryGetValue(RelatedKey(r),out var pool)?pool.Where(x=>x.S("campaign_id")!=r.S("campaign_id")).ToList():[];
            // A paused or archived source record is never related-target evidence; an unknown one stays.
            if(q.Kind=="targets")relatedRows=relatedRows.Where(x=>!DeliveryBlocked(x)).ToList();
            if(!relatedAllowed)relatedRows=[];
            var relatedNumbers=q.Kind=="targets"?AdvertisingQueries.Totals(relatedRows):SummedNumbers(relatedRows);
            var families=group.Select(Family).Distinct(StringComparer.Ordinal).OrderBy(f=>f,StringComparer.Ordinal).ToArray();
            var item=new Dictionary<string,object?>(StringComparer.Ordinal)
            {
                ["itemKey"]=key,["kind"]=q.Kind,["text"]=aggregate?.DisplayQuery??TextOf(r,q.Kind),["origin"]=Origin(r),
                ["sourceFamily"]=Family(r),["matchType"]=q.Kind=="targets"&&Family(r)=="keyword"?Match(r):null,
                ["campaignId"]=r.S("campaign_id"),["campaignName"]=r.S("campaign_name"),["adGroupId"]=r.S("group_id"),["adGroupName"]=r.S("group_name"),
                ["groupKey"]=GroupKey(r),["targetId"]=identityMode=="merged"||aggregate is not null?null:Target(r),["relationToCurrent"]=Relation(r,q),
                ["metrics"]=Metrics(aggregate is not null?SummedNumbers(itemRows):numbers[key]),
                ["related"]=relatedAllowed?new{relatedCampaignCount=relatedRows.Select(x=>x.S("campaign_id")).Distinct(StringComparer.Ordinal).Count(),
                    relatedMetrics=Metrics(relatedNumbers)}:(object?)null,
                ["sourceDetail"]=new Dictionary<string,string?>{["marketId"]=r.S("market_id"),["currency"]=r.S("currency"),["reportKind"]=r.S("report_kind"),
                    ["sourceAccount"]=r.S("source_account"),["adType"]=r.S("ad_type"),
                    ["firstSeen"]=((DateOnly)r["first_seen"]!).ToString("yyyy-MM-dd"),["lastSeen"]=((DateOnly)r["last_seen"]!).ToString("yyyy-MM-dd")}
            };
            if(aggregate is not null)
            {
                item["aggregation"]=Aggregation(aggregate);
                item["normalizedQuery"]=string.Join(' ',aggregate.NormalizedWords);
                item["memberCount"]=group.Count;item["memberFamilies"]=families;
            }
            else if(q.Kind=="searchTerms")
            {
                item["identityMode"]=identityMode;item["normalizedQuery"]=identity!.NormalizedQuery;item["memberCount"]=group.Count;item["memberFamilies"]=families;
            }
            if(q.Kind=="targets")
                item["matchPresence"]=MatchPresence(presenceLookup.GetValueOrDefault(TermAggregates.NormalizeText(TextOf(r,"targets")))??[]);
            if(windowOrder.Length>0)
                item["windowMetrics"]=windowOrder.ToDictionary(w=>w,w=>
                {
                    var slice=windowSlices[w];
                    var has=windowGroups[w].TryGetValue(key,out _);
                    var state=WindowState(slice.CoverageState=="complete",has);
                    return (object)new{state,coverageState=slice.CoverageState,metrics=state=="present"?Metrics(windowNumbers[w][key]):null};
                },StringComparer.Ordinal);
            return (object)item;
        }).ToArray();

        var cover=await SourceCoverage(db,SourceKinds(q.Kind),start,end,SelectedMarkets(q),ct);
        var result=Envelope(data,groups.Count,q.Page,q.PageSize,Echo(q,scope.SelectedAsin),"mart.reporting_ad_daily",q.Kind,cover.AsOf,cover.State);
        result["totals"]=AdvertisingQueries.CurrencyTotals(rows,null);
        result["coverage"]=cover.Coverage;
        result["relatedScope"]=await RelatedScopeBlock(db,q,scope,end,ct);
        // One block for the whole payload: the page rows, the totals and every window slice share this rate book.
        result["conversion"]=Currency.Block(q.DisplayCurrency,currency.Applied,currency.Tracker,
            Currency.Unconverted(q.DisplayCurrency,currency.Tracker,currency.Converted));
        if(windowOrder.Length>0)
        {
            var windowMeta=new Dictionary<string,object?>(StringComparer.Ordinal)
            {
                ["timezone"]="Asia/Shanghai",["anchorDate"]=anchor.ToString("yyyy-MM-dd"),
                ["selected"]=new{start=start.ToString("yyyy-MM-dd"),end=end.ToString("yyyy-MM-dd")}
            };
            var windowTotals=new Dictionary<string,object?>(StringComparer.Ordinal){["selected"]=AdvertisingQueries.CurrencyTotals(rows,null)};
            var partial=false;
            foreach(var name in windowOrder)
            {
                var slice=windowSlices[name];
                var withRecord=windowGroups[name].Count;
                var state=WindowState(slice.CoverageState=="complete",withRecord>0);
                var populationRows=windowGroups[name].Values.SelectMany(v=>v).ToList();
                windowMeta[name]=new{start=slice.Start.ToString("yyyy-MM-dd"),end=slice.End.ToString("yyyy-MM-dd"),coverageState=slice.CoverageState,coverage=slice.Coverage};
                // Window totals state describes the population's records only; coverage and counts stay explicit.
                windowTotals[name]=new{state,coverageState=slice.CoverageState,totals=state=="present"?AdvertisingQueries.CurrencyTotals(populationRows,null):null,
                    populationCount=groups.Count,withRecordCount=withRecord,missingRecordCount=groups.Count-withRecord};
                if(slice.CoverageState!="complete")partial=true;
            }
            result["windows"]=windowMeta;result["windowTotals"]=windowTotals;
            if(partial)
            {
                // A window failure never blanks the selected-period result and never becomes a zero value.
                if(result["completeness"] is "complete")result["completeness"]="partial";
                result["warnings"]=((string[])result["warnings"]!).Append("A requested comparison window is not fully collected; its values are unavailable rather than zero.").ToArray();
            }
        }
        await tx.CommitAsync(ct);return Results.Ok(result);
    }

    // ---- Server-issued aggregate row support (same-word aggregation) ----

    public const string AggregatePrefix = "agg:";
    // Target text of a search-term row: the matched keyword text, else the recorded target expression. It is never the
    // search term itself, so a row's source identity never depends on the query it is grouped by.
    public static string? TargetTextOf(Dictionary<string,object?> row)=>row.S("keyword_text")??row.S("expression");
    // One source record of the search-term read model; the word multiset is computed from its Query only.
    public static TermSourceRecord SourceRecord(Dictionary<string,object?> row)=>new(
        row.S("report_kind")??"",row.S("group_id"),row.S("group_name"),Target(row),TargetTextOf(row),
        row.S("match_type"),row.S("search_term"),row.N("impressions"),row.N("clicks"),row.N("cost"),row.N("ad_sales"),
        row.N("ad_orders"),row["last_seen"] is DateOnly seen?seen:null);
    // Stable source identity of one raw search-term row (the legacy search_detail_key fields).
    public static string SourceIdentityOfRecord(TermSourceRecord record)=>string.Join('\u0000',new[]{record.Source,
        record.GroupId,record.TargetId,record.TargetText,record.MatchType,record.Query});
    public static string SourceIdentity(Dictionary<string,object?> row)=>SourceIdentityOfRecord(SourceRecord(row));
    public static string AggregateRowKey(Dictionary<string,object?> row)=>
        AggregatePrefix+TermAggregates.AggregateKey(row.S("search_term"),SourceIdentity(row));
    // Paused/archived when the campaign snapshot or a recorded serving status is an explicit stop.
    public static bool DeliveryBlocked(Dictionary<string,object?> row)=>
        TermAggregates.DeliveryBlock(row.S("parent_state"),row.S("parent_serving_status"),row.S("serving_status")) is not null;
    private static Dictionary<string,decimal?> FigureNumbers(decimal? impressions,decimal? clicks,decimal? cost,
        decimal? adSales,decimal? adOrders)=>AdNumbers(new Dictionary<string,object?>
        {
            ["impressions"]=impressions,["clicks"]=clicks,["cost"]=cost,["ad_sales"]=adSales,["ad_orders"]=adOrders
        });
    private static object Aggregation(TermAggregate aggregate)=>new
    {
        key=aggregate.Key,normalizedQuery=string.Join(' ',aggregate.NormalizedWords),recordCount=aggregate.MemberCount,
        memberCount=aggregate.MemberCount,sources=aggregate.Sources,matchKinds=aggregate.MatchKinds,matchKind=aggregate.MatchKind,
        spellings=aggregate.Spellings.Select(s=>new{query=s.Query,recordCount=s.RecordCount,
            metrics=Metrics(FigureNumbers(s.Impressions,s.Clicks,s.Cost,s.AdSales,s.AdOrders)),
            groups=s.Groups.Select(g=>new{adGroupId=g.GroupId,adGroupName=g.GroupName,recordCount=g.RecordCount,
                metrics=Metrics(FigureNumbers(g.Impressions,g.Clicks,g.Cost,g.AdSales,g.AdOrders))}).ToArray()}).ToArray(),
        groups=aggregate.Groups.Select(g=>new{adGroupId=g.GroupId,adGroupName=g.GroupName,recordCount=g.RecordCount,
            metrics=Metrics(FigureNumbers(g.Impressions,g.Clicks,g.Cost,g.AdSales,g.AdOrders))}).ToArray(),
        targets=aggregate.Targets.Select(t=>new{source=t.Source,sourceFamily=t.SourceFamily,targetId=t.TargetId,text=t.Text,
            matchType=t.MatchType,matchKind=t.MatchKind}).ToArray()
    };
    // Per match kind of the confirmed-active related keyword evidence (legacy presence()). Unknown delivery stays
    // reported as unknown, never as enabled.
    private static object[] MatchPresence(List<Dictionary<string,object?>> pool)=>TermAggregates.PresenceKinds.Select(kind=>
    {
        var matches=pool.Where(row=>Match(row)==kind).ToList();
        var enabled=matches.Count(row=>TermAggregates.ConfirmedEnabled(row.S("parent_state"),row.S("parent_serving_status"),
            row.S("serving_status"),"TARGETING_CLAUSE_STATUS_LIVE"));
        var latest=matches.Select(row=>row["last_seen"] as DateOnly?).Max();
        return (object)new{matchKind=kind,recordCount=matches.Count,enabledCount=enabled,status=enabled>0?"enabled":"unknown",
            latestRecordDate=latest is null?null:latest.Value.ToString("yyyy-MM-dd"),metrics=Metrics(AdvertisingQueries.Totals(matches))};
    }).ToArray();

    private static Dictionary<string,decimal?> SimNumbers(IEnumerable<Dictionary<string,object?>> rows)
    {
        return SimulationRules.Numbers(rows);
    }
    private static Dictionary<string,object?> Triple(List<Dictionary<string,object?>> before,List<Dictionary<string,object?>> removed,bool compare,bool baselineAvailable=true)
    {
        if(!baselineAvailable)
        {
            // An absent baseline is unknown, never a zero: no figure of an unavailable side is invented.
            var unknown=Metrics(SimulationRules.Unknown());
            return new Dictionary<string,object?>(StringComparer.Ordinal)
            {
                ["before"]=unknown,["removed"]=unknown,["after"]=unknown,["change"]=unknown
            };
        }
        var beforeNumbers=SimNumbers(before);
        var block=new Dictionary<string,object?>(StringComparer.Ordinal)
        {
            ["before"]=Metrics(beforeNumbers),["removed"]=null,["after"]=null,["change"]=null
        };
        if(compare)return block;
        var keys=removed.Select(ItemKey).ToHashSet();
        var removedNumbers=SimNumbers(removed);
        var afterNumbers=SimNumbers(before.Where(r=>!keys.Contains(ItemKey(r))));
        block["removed"]=Metrics(removedNumbers);block["after"]=Metrics(afterNumbers);
        // Legacy change_figures: after - before per figure; ratios are the difference of their own recomputed ratios.
        // The change block is a metric map of MetricValue objects (the API rejects bare decimal strings here).
        block["change"]=Metrics(TermAggregates.ChangeFigures(beforeNumbers,afterNumbers));
        return block;
    }
    private static async Task<IResult> Simulate(string simulationType,SimulationQuery q,WorkbenchDbContext db,CancellationToken ct)
    {
        if(q.Scope is null||q.Items is null||q.Scope.ShopIds is null||q.Scope.SiteIds is null||q.Items.Any(i=>i is null||i.ItemKey is null||i.Text is null||i.CampaignId is null))return Results.BadRequest();
        var kind=simulationType=="batchTargetRemoval"?"targets":"searchTerms";
        if(!SimulationTypes.Contains(simulationType)||q.SimulationType!=simulationType||!Dates(q.Scope.StartDate,q.Scope.EndDate,out var start,out var end)||
            // Whole-row selections of a 100-row aggregate page: up to 2000 explicit candidates (never truncated).
            q.Items.Length>2000||q.Query?.Length>200||q.MarketId?.Length>128||q.CampaignId?.Length>128||
            new[]{q.Scope.ShopIds,q.Scope.SiteIds}.Any(a=>a.Length>100||a.Any(v=>v is null||v.Length>128))||
            !Currency.Valid(q.DisplayCurrency)||
            q.Items.Any(i=>i.ItemKey.Length>4096||i.Text.Length>1000||i.CampaignId.Length>128||i.TargetId?.Length>128||i.AdGroupId?.Length>128||
                (i.SourceFamily is not null&&i.SourceFamily is not("keyword" or "productTarget")))||
            // A search-term removal identifies by ad group + complete query only; a target removal needs its family.
            (kind=="targets"&&q.Items.Any(i=>i.SourceFamily is not("keyword" or "productTarget"))))return Results.BadRequest();
        var compare=simulationType=="queryCompare";
        if(compare&&string.IsNullOrWhiteSpace(q.Query)||!compare&&q.Items.Length==0||simulationType=="singleSearchTermRemoval"&&q.Items.Length!=1)return Results.BadRequest();
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // Approved policy: the what-if stays a source-currency calculator. Its results and its bid/budget inputs are
        // the campaign currency, so no month split and no rate lookup happen here at all.
        var rows=await Facts(db,SourceKinds(kind),start,end,q.MarketId??"",q.CampaignId??"","","","",q.Scope.ShopIds,q.Scope.SiteIds,ct);
        var input=q.Items.DistinctBy(i=>SimulationRules.SelectionKey(i,kind=="targets")).ToArray();
        var removed=new List<Dictionary<string,object?>>();var excluded=new List<object>();
        if(compare)rows=rows.Where(r=>SimulationRules.Normalize(r.S("search_term"))==SimulationRules.Normalize(q.Query)).ToList();
        else foreach(var item in input)
        {
            var reason=SimulationRules.Ineligible(item,kind=="targets");
            if(reason is not null){excluded.Add(new{itemKey=item.ItemKey,reason});continue;}
            var matches=rows.Where(r=>SimulationRules.Matches(r,item,kind=="targets")).ToList();
            // The client key is not an authorization token. All submitted identities must match source records within server scope.
            if(matches.Select(r=>r.S("market_id")).Distinct().Count()>1){excluded.Add(new{itemKey=item.ItemKey,reason="Ambiguous market identity; choose one market"});continue;}
            if(matches.Count==0){excluded.Add(new{itemKey=item.ItemKey,reason="No published source match in the selected scope"});continue;}
            removed.AddRange(matches);
        }
        removed=removed.DistinctBy(ItemKey).ToList();
        // Legacy baselines are the WHOLE selected ad groups (all their relevant records for the dates), never the
        // matched rows and never only the visible page. A selected group without any published record keeps an honest
        // empty baseline with unknown figures instead of being dropped or zero-filled.
        var selectedPairs=compare?[]:input.Select(i=>(Campaign:i.CampaignId,Group:i.AdGroupId??"")).Distinct().ToArray();
        var before=compare
            ?rows.ToList()
            :rows.Where(r=>selectedPairs.Contains((r.S("campaign_id")??"",r.S("group_id")??""))).ToList();
        // The combined result has one metric map, so never silently add different or unknown currencies.
        var currencies=before.Select(r=>r.S("currency")).Distinct().ToArray();
        if(before.Count>0&&(currencies.Length>1||currencies.Contains(null)))return Results.UnprocessableEntity(new{unavailableReason="合并模拟需要一个已知的币种/站点；系统不做隐式汇率换算。"});
        var baselineAvailable=before.Count>0;
        var groupEntries=new List<(string Key,string Campaign,string Group,string? Name,string? CampaignName,List<Dictionary<string,object?>> Rows)>();
        if(compare)
        {
            foreach(var grouping in rows.GroupBy(GroupKey))
                groupEntries.Add((grouping.Key,grouping.First().S("campaign_id")??"",grouping.First().S("group_id")??"",
                    grouping.First().S("group_name"),grouping.First().S("campaign_name"),grouping.ToList()));
        }
        else
        {
            var seen=new HashSet<string>(StringComparer.Ordinal);
            foreach(var pair in selectedPairs)
            {
                var groupRows=before.Where(r=>(r.S("campaign_id")??"")==pair.Campaign&&(r.S("group_id")??"")==pair.Group).ToList();
                var key=groupRows.Count>0?GroupKey(groupRows[0]):$"{q.MarketId??""}:{pair.Campaign}:{(pair.Group.Length==0?"-":pair.Group)}";
                if(!seen.Add(key))continue;
                groupEntries.Add((key,pair.Campaign,pair.Group,groupRows.FirstOrDefault()?.S("group_name"),
                    groupRows.FirstOrDefault()?.S("campaign_name"),groupRows));
            }
        }
        var cover=await SourceCoverage(db,SourceKinds(kind),start,end,before.Select(r=>r.S("market_id")!).Distinct().ToArray(),ct);
        var groupResults=groupEntries.Select(entry=>{
            var part=compare?[]:removed.Where(r=>GroupKey(r)==entry.Key).ToList();
            var selected=compare?entry.Rows.Count:input.Count(i=>i.CampaignId==entry.Campaign&&(i.AdGroupId??"")==entry.Group);
            return new{groupKey=entry.Key,campaignId=entry.Campaign,campaignName=entry.CampaignName,
                adGroupId=entry.Group.Length==0?null:entry.Group,adGroupName=entry.Name,
                matchedItemCount=compare?entry.Rows.Count:part.Count,status=SimulationRules.Status(part.Count),
                recordCount=entry.Rows.Count,removedRecordCount=part.Count,selectedCount=selected,
                baselineAvailable=entry.Rows.Count>0,
                metrics=Triple(entry.Rows,part,compare,entry.Rows.Count>0)};}).ToArray();
        // The combined block is the union of the involved ad groups' records, each record classified once.
        var combined=Triple(before,removed,compare,baselineAvailable);
        combined["status"]=SimulationRules.Status(removed.Count);
        combined["groupIds"]=groupEntries.Select(entry=>entry.Group).Where(group=>group.Length>0)
            .Distinct(StringComparer.Ordinal).OrderBy(group=>group,StringComparer.Ordinal).ToArray();
        combined["groupCount"]=groupEntries.Count;
        combined["selectedCount"]=compare?0:input.Length;
        combined["recordCount"]=before.Count;
        combined["removedRecordCount"]=removed.Count;
        combined["baselineAvailable"]=baselineAvailable;
        var warnings=new List<string>
        {
            "Arithmetic what-if only: selected source rows are excluded, not a forecast. No ERP changes were made.",
            "Coverage may be partial while backfill is running. Unknown values are not replaced with zero."
        };
        if(!compare&&removed.Count==0)
            warnings.Add("No selected term or target matched a published record in the selected dates; each baseline is reported unchanged with status noData.");
        if(!baselineAvailable)
            warnings.Add("The selected ad groups have no published baseline records in the selected dates; their figures are reported as unknown instead of zero.");
        var result=Envelope(Array.Empty<object>(),0,1,1,q,"read-only simulation of published advertising facts","what-if",cover.AsOf,cover.State);
        // Approved policy: results and inputs stay in the source currency, so a converted request is answered with
        // applied="original" and the reason, never with a converted figure.
        result["conversion"]=Currency.Block(q.DisplayCurrency??"original","original",null,
            Currency.Unconverted(q.DisplayCurrency??"original",null,false,Currency.SimulationOriginal));
        result["item"]=new{mode="what-if",simulationType,baselineName=SimulationRules.BaselineName(kind=="targets"),combined,groups=groupResults,
            matchedSourceCoverage=cover.Coverage,baselineAvailable,
            deduplication=new{inputCount=q.Items.Length,uniqueCount=input.Length,duplicatesRemoved=q.Items.Length-input.Length},excludedItems=excluded.ToArray(),
            warnings=warnings.ToArray(),asOf=cover.AsOf};
        result["coverage"]=cover.Coverage;await tx.CommitAsync(ct);return Results.Ok(result);
    }
}
