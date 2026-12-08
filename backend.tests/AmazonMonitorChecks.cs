using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Yfn.Workbench.Api.Infrastructure;
using System.Text.Json;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;
public static class AmazonMonitorChecks
{
    public static void Run(Action<bool,string> assert)
    {
        using var source = JsonDocument.Parse("""{"run_id":"r","asin":"A","data":"{\"title\":\"Item\",\"price\":0,\"currency\":\"GBP\",\"rating\":4.5}","is_listing":1,"detail_status":"skipped","first_date":"2026-11-13"}""");
        // Mapping uses a disconnected instance; no credentials or network are needed.
        var data = (AmazonMonitorData)Activator.CreateInstance(typeof(AmazonMonitorData), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance, null, new object[]{"Host=127.0.0.1;Database=unused"}, null)!;
        var product = data.Product(source.RootElement);
        assert(product.Price == "0" && product.Currency == "GBP", "zero and original currency preserved");
        assert(product.ListPrice is null && product.ReviewsCount is null, "missing metrics remain null");
        assert(product.DetailStatus == "skipped" && product.FirstObservedDate == "2026-11-13", "detail and observation evidence retained");
        using var malformed = JsonDocument.Parse("""{"run_id":"r","asin":"B","data":"broken","is_listing":0}""");
        assert(data.Product(malformed.RootElement).Title is null && data.Warnings.Count == 1, "malformed stored JSON warns without fabricated fields");
        assert(AmazonMonitorQueries.EscapeSearch("a%_\\b") == "a\\%\\_\\\\b", "substring wildcard characters are literal");
        AmzKeywordResult Row(string asin,int position,int? organic,string placement,int sourcePage=1) => new("r",asin,position,organic,placement,null,null,null,null,null,null,null,null,null,sourcePage);
        var item = Row("A",9,3,"organic");
        assert(AmazonMonitorQueries.KeywordRank(item,"organic")==3 && AmazonMonitorQueries.KeywordRank(item,"all")==9,"organic rank distinct from result position");
        var matrix=AmazonMonitorQueries.Matrix(new[]{(17,item),(17,Row("A",5,2,"organic")),(18,Row("B",1,null,"sponsored"))},new HashSet<string>{"A"},"organic");
        assert(matrix.Length==2 && matrix[0].Cells.Length==1 && matrix[0].Cells[0].Rank==2,"same ASIN/hour deduplicated at actual minimum rank");
        assert(matrix[0].Focused && !matrix[1].Focused && matrix[1].Cells[0].Rank is null,"focus explicit and unknown natural rank not zero");
        assert(matrix.All(r=>r.Cells.All(c=>c.Hour is 17 or 18)),"missing hours never manufactured");
        var repeated = new[]{(13,Row("A",8,null,"sponsored")),(13,Row("A",1,null,"sponsored",2))};
        var bestAd = AmazonMonitorQueries.Matrix(repeated, [], "sponsored").Single().Cells.Single();
        assert(bestAd is { Rank:8, PageNumber:1 }, "page 1 position 8 precedes page 2 position 1 for fixed ASIN");
        var slots = repeated.Select(v => AmazonMonitorQueries.RankSlot(v.Item1,v.Item2,"sponsored")).ToArray();
        assert(slots[0] is { Rank:8, PageNumber:1, Asin:"A" } && slots[1] is { Rank:1, PageNumber:2, Asin:"A" }, "same ASIN occupies both actual ad coordinates in fixed-keyword projection");
        assert(AmazonMonitorQueries.RankSlot(0,Row("B",1,17,"organic",2),"organic") is { Hour:0, Rank:17, PageNumber:null }, "organic absolute rank is not the raw per-page position");
        using var offerRow=JsonDocument.Parse("""{"run_id":"day","asin":"C","is_listing":1,"data":"{\"rating\":\"3,9 von 5 Sternen\",\"reviewsCount\":\"15693\",\"dealBadge\":\"Blitzangebot\",\"isLightningDeal\":true}"}""");
        assert(data.Product(offerRow.RootElement) is { RatingValue:3.9m, ReviewsCount:"15693", DealBadge:"Blitzangebot", IsLightningDeal:true, ListPrice:null }, "fractional rating, reviews and a real deal flag; no invented list price");
        assert(data.Product(malformed.RootElement).RatingValue is null, "absent rating is unknown rather than zero stars");
        assert(AmazonMonitorQueries.ShopComparisonStatus(6,6,true)=="comparable", "six complete snapshots with a complete previous-day boundary");
        assert(AmazonMonitorQueries.ShopComparisonStatus(0,0,true)=="missingCurrent" && AmazonMonitorQueries.ShopComparisonStatus(1,1,null)=="missingPrevious", "no day or a single first-ever list does not imply empty baseline");
        assert(AmazonMonitorQueries.ShopComparisonStatus(1,0,null)=="incompleteCurrent", "lone partial first observation is not a full listing");
        assert(AmazonMonitorQueries.ShopComparisonStatus(6,5,true)=="partialDay" && AmazonMonitorQueries.ShopComparisonStatus(6,6,null)=="partialDay" && AmazonMonitorQueries.ShopComparisonStatus(1,1,false)=="partialDay", "gaps or partial baselines allow only confirmed transitions, never an exact full-day count");
        data.DisposeAsync().AsTask().GetAwaiter().GetResult();
        Switches(assert);
        NewTargets(assert);
        Routes(assert).GetAwaiter().GetResult();
    }

    private static void Switches(Action<bool,string> assert)
    {
        void Reject(Action action, int status, string code, string name)
        {
            try { action(); assert(false, name + " must reject"); }
            catch (AmazonMonitorQueryException e) { assert(e.Status == status && e.Code == code, name); }
        }
        AmzSwitchWrite Parse(string value) { using var doc = JsonDocument.Parse(value); return AmazonMonitorConfig.Parse(doc.RootElement); }
        var change = Parse("""{"enabled":true,"expectedRevision":"3"}""");
        assert(change.Enabled && change.ExpectedRevision == 3, "switch body keeps boolean and revision");
        foreach (var value in new[] { "{}", "null", "[]", """{"expectedRevision":"3"}""", """{"enabled":"true","expectedRevision":"3"}""",
            """{"enabled":true,"expectedRevision":3}""", """{"enabled":true,"expectedRevision":"-1"}""", """{"enabled":true,"expectedRevision":"x"}""",
            """{"enabled":true,"expectedRevision":"0"}""", """{"enabled":true,"expectedRevision":"9223372036854775808"}""" })
            Reject(() => Parse(value), 400, "invalidAmazonMonitorQuery", "invalid switch body " + value);
        Reject(() => AmazonMonitorConfig.ValidateTargetId(new string('x',201)), 400, "invalidAmazonMonitorQuery", "overlong target rejected");
        Reject(() => AmazonMonitorConfig.ValidateTargetId(" "), 400, "invalidAmazonMonitorQuery", "blank target rejected");
        var valueBefore = """{"title":"店铺监控","enabled":false,"timezone":"Asia/Singapore","delay":1.20,"nested":{"enabled":false,"names":["德国",null,0]}}""";
        var patch = AmazonMonitorConfig.PatchAutomation(valueBefore, 3, change);
        using var before = JsonDocument.Parse(valueBefore);
        using var after = JsonDocument.Parse(patch.Value);
        assert(after.RootElement.GetProperty("enabled").GetBoolean() && patch.Decision == new AmzSwitchDecision(true,4), "automation enabled and revision incremented once");
        assert(before.RootElement.EnumerateObject().Select(p=>p.Name).SequenceEqual(after.RootElement.EnumerateObject().Select(p=>p.Name)), "automation property order unchanged");
        assert(before.RootElement.EnumerateObject().Where(p=>p.Name!="enabled").All(p=>JsonElement.DeepEquals(p.Value,after.RootElement.GetProperty(p.Name))), "all other JSON values including nested enabled unchanged");
        assert(patch.Value.Contains("店铺监控") && patch.Value.Contains("德国"), "non-ASCII stays unescaped");
        var noOp = AmazonMonitorConfig.PatchAutomation(valueBefore,3,new(false,3));
        assert(!noOp.Decision.Changed && noOp.Decision.Revision==3 && noOp.Value==valueBefore, "no-op keeps exact JSON and revision");
        Reject(() => AmazonMonitorConfig.PatchAutomation(valueBefore,4,new(false,3)),409,"amazonMonitorRevisionConflict","stale no-op rejected before write");
        foreach (var invalid in new[] { "broken", "[]", "null", "{}", """{"enabled":1}""", """{"enabled":"false"}""" })
            Reject(() => AmazonMonitorConfig.PatchAutomation(invalid,3,change),409,"amazonMonitorSettingInvalid","invalid automation rejected " + invalid);
        assert(AmazonMonitorConfig.Decide(false,3,change)==new AmzSwitchDecision(true,4) && AmazonMonitorConfig.Decide(true,3,change)==new AmzSwitchDecision(false,3), "target switch/no-op decisions");
        Reject(() => AmazonMonitorConfig.Decide(false,4,change),409,"amazonMonitorRevisionConflict","target revision conflict");
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        config["ConnectionStrings:AmazonMonitor"]="Host=unused";
        assert(!AmazonMonitorConfig.Writable(config), "read connection never grants write capability");
        config["ConnectionStrings:AmazonMonitorConfig"]=" ";
        assert(!AmazonMonitorConfig.Writable(config), "empty write configuration unavailable");
        config["ConnectionStrings:AmazonMonitorConfig"]="Host=unused";
        assert(AmazonMonitorConfig.Writable(config), "write capability is config presence only without connection");
        assert(AmazonMonitorConfig.WriteFailure(false).Code=="amazonMonitorUnavailable" && AmazonMonitorConfig.WriteFailure(true).Code=="amazonMonitorWriteUnknown", "failure classification distinguishes update-sent uncertainty");
        var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        using var response = JsonDocument.Parse(JsonSerializer.Serialize(new AmzAutomationResult(true,"9007199254740993"),jsonOptions));
        assert(response.RootElement.GetProperty("automationEnabled").GetBoolean() && response.RootElement.GetProperty("automationRevision").GetString()=="9007199254740993", "automation DTO preserves bigint string and frontend fields");
        using var target = JsonDocument.Parse("""{"id":"t1","target_type":"shop","site":"Amazon.de","name":"店铺","seller_id":"seller","asin":"","keyword":"","enabled":0,"revision":9007199254740993}""");
        using var targetResponse = JsonDocument.Parse(JsonSerializer.Serialize(AmazonMonitorConfig.Target(target.RootElement),jsonOptions));
        assert(targetResponse.RootElement.GetProperty("revision").GetString()=="9007199254740993" && targetResponse.RootElement.GetProperty("type").GetString()=="shop" && !targetResponse.RootElement.GetProperty("enabled").GetBoolean(), "target DTO matches GET and PUT contract");
    }

    private static void NewTargets(Action<bool,string> assert)
    {
        static AmzNewTarget Parse(string body) { using var doc = JsonDocument.Parse(body); return AmazonMonitorTargets.Parse(doc.RootElement); }
        var shop = Parse("""{"type":"shop","site":"Amazon.fr","sellerId":" a123abc ","enabled":true}""");
        using var url = JsonDocument.Parse(shop.Settings);
        assert(shop is { SellerId:"A123ABC", Asin:"", Keyword:"", Name:"A123ABC", Enabled:true } && url.RootElement.GetProperty("url").GetString()=="https://www.amazon.fr/s?me=A123ABC&marketplaceID=A13V1IB3VIYZZH", "shop has matching site/seller URL for runner");
        var asin = Parse("""{"type":"asin","site":"Amazon.co.uk","asin":"b000000001","name":" My product ","enabled":false}""");
        assert(asin is { Asin:"B000000001", SellerId:"", Keyword:"", Name:"My product", Settings:"{}", Enabled:false }, "single ASIN normalized, name retained, can start disabled");
        var keyword = Parse("""{"type":"keyword","site":"Amazon.de","keyword":"  Akku Laubbläser  ","targetAsins":["b000000001","B000000001"],"maxPages":2,"enabled":true}""");
        using var settings = JsonDocument.Parse(keyword.Settings);
        assert(keyword is { Keyword:"Akku Laubbläser", Name:"Akku Laubbläser", Asin:"", SellerId:"" } && settings.RootElement.GetProperty("targetAsins").GetArrayLength()==1 && settings.RootElement.GetProperty("targetAsins")[0].GetString()=="B000000001" && settings.RootElement.GetProperty("maxPages").GetInt32()==2, "keyword preserves exact term, normalized focus and page budget");
        var storedShop = JsonSerializer.SerializeToElement(new {id="shop",target_type="shop",site=shop.Site,name="Alias",seller_id=shop.SellerId,asin="",keyword="",enabled=1,revision=3,settings_json="{\"url\":\"specific-shop-url\",\"carry\":2}"});
        var stored = AmazonMonitorTargets.Detail(storedShop).Target;
        assert(AmazonMonitorTargets.SameIdentity(stored,shop with {Name="New alias"}) && !AmazonMonitorTargets.SameIdentity(stored,shop with {Site="Amazon.es"}),"rename keeps identity, changing marketplace replaces the target");
        using var rename = JsonDocument.Parse(AmazonMonitorTargets.MergeSettings(storedShop,shop,false));
        using var replace = JsonDocument.Parse(AmazonMonitorTargets.MergeSettings(storedShop,shop,true));
        assert(rename.RootElement.GetProperty("url").GetString()=="specific-shop-url" && replace.RootElement.GetProperty("url").GetString()==url.RootElement.GetProperty("url").GetString() && replace.RootElement.GetProperty("carry").GetInt32()==2,"rename preserves original shop URL; replacement changes only identity-specific settings");
        var storedKeyword = JsonSerializer.SerializeToElement(new {id="kw",target_type="keyword",site=keyword.Site,name="alias",seller_id="",asin="",keyword=keyword.Keyword,enabled=0,revision=9,settings_json=keyword.Settings});
        var detail=AmazonMonitorTargets.Detail(storedKeyword);
        assert(detail.Target.Revision=="9" && !detail.Target.Enabled && detail.TargetAsins!.SequenceEqual(new[]{"B000000001"}) && detail.MaxPages==2,"read configuration exposes actual keyword settings and revision");
        var edit=AmazonMonitorTargets.ParseEdit(JsonSerializer.SerializeToElement(new {type="keyword",site=keyword.Site,keyword=keyword.Keyword,name="change",enabled=false}));
        using var kept=JsonDocument.Parse(AmazonMonitorTargets.MergeSettings(storedKeyword,edit,false));
        assert(JsonElement.DeepEquals(settings.RootElement,kept.RootElement),"omitting optional keyword settings while renaming preserves originals");
        foreach (var body in new[]{"""{"type":"asin","site":"Amazon.de","asin":"B00000000!","enabled":true}""", """{"type":"shop","site":"other.example","sellerId":"A123","enabled":true}""", """{"type":"keyword","site":"Amazon.de","keyword":" ","enabled":true}""", """{"type":"shop","site":"Amazon.de","sellerId":"A123","url":"https://other.example","enabled":true}"""})
        {
            try { Parse(body); assert(false,"invalid target must be rejected"); }
            catch (AmazonMonitorQueryException e) { assert(e.Status==400 && e.Code=="invalidAmazonMonitorTarget","invalid target rejected before database"); }
        }
    }

    private static async Task Routes(Action<bool,string> assert)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Configuration.Sources.Clear();
        builder.Configuration.AddInMemoryCollection();
        await using var app = builder.Build(); // no Start: no listener, private config, DB or provider
        app.MapAmazonMonitorQueries();
        var routes = ((IEndpointRouteBuilder)app).DataSources.SelectMany(s=>s.Endpoints).OfType<RouteEndpoint>().ToArray();
        var puts = routes.Where(r=>r.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Contains("PUT")).ToArray();
        var create=routes.Single(r=>r.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Contains("POST"));
        const string itemPath="/api/amazon-monitor/targets/{id}";
        var delete=routes.Single(r=>r.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Contains("DELETE"));
        var edit=puts.Single(r=>r.RoutePattern.RawText==itemPath);
        var gets=routes.Where(r=>r.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Contains("GET")).ToArray();
        assert(routes.Length==12 && gets.Length==7 && gets.Any(r=>r.RoutePattern.RawText==itemPath) && gets.Any(r=>r.RoutePattern.RawText=="/api/amazon-monitor/shop-day") && create.RoutePattern.RawText=="/api/amazon-monitor/targets" && delete.RoutePattern.RawText==itemPath && puts.Select(r=>r.RoutePattern.RawText).Order().SequenceEqual(new[]{"/api/amazon-monitor/automation",itemPath,itemPath+"/enabled"}), "seven reads, create, update, soft delete, and two switches");
        assert(puts.Append(create).Append(delete).All(r=>AdminAuthPipeline.RequiresSession(new PathString(r.RoutePattern.RawText!),false)), "all configuration writes require admin session");
        async Task Check(RouteEndpoint endpoint, string body, string? id, int status, string code, bool internalCaller = false)
        {
            using var scope = app.Services.CreateScope();
            var context = new DefaultHttpContext { RequestServices=scope.ServiceProvider };
            context.Request.Method=endpoint.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Single();
            if(internalCaller) context.Request.Headers[AdminAuthPipeline.InternalServiceHeader]="agent";
            context.Request.ContentType="application/json";
            context.Request.Body=new MemoryStream(Encoding.UTF8.GetBytes(body));
            context.Response.Body=new MemoryStream();
            if(id is not null) context.Request.RouteValues["id"]=id;
            await endpoint.RequestDelegate!(context);
            context.Response.Body.Position=0;
            using var response=await JsonDocument.ParseAsync(context.Response.Body);
            assert(context.Response.StatusCode==status && response.RootElement.GetProperty("code").GetString()==code, "actual " + context.Request.Method + " route rejection: " + code);
        }
        var automation=puts.Single(r=>r.RoutePattern.RawText!.EndsWith("/automation"));
        var target=puts.Single(r=>r.RoutePattern.RawText!.EndsWith("/enabled"));
        await Check(automation,"{}",null,503,"amazonMonitorConfigNotConfigured");
        await Check(target,"{}","t1",503,"amazonMonitorConfigNotConfigured");
        await Check(create,"{}",null,503,"amazonMonitorConfigNotConfigured");
        await Check(edit,"{}","t1",503,"amazonMonitorConfigNotConfigured");
        await Check(delete,"{}","t1",503,"amazonMonitorConfigNotConfigured");
        await Check(gets.Single(r=>r.RoutePattern.RawText==itemPath),"","t1",503,"amazonMonitorNotConfigured");
        builder.Configuration["ConnectionStrings:AmazonMonitorConfig"]="Host=unused";
        await Check(automation,"broken",null,400,"invalidAmazonMonitorQuery");
        await Check(automation,"{}",null,400,"invalidAmazonMonitorQuery");
        await Check(target,"{}",new string('x',201),400,"invalidAmazonMonitorQuery");
        await Check(create,"{}",null,400,"invalidAmazonMonitorTarget");
        await Check(create,"{}",null,403,"amazonMonitorUserRequired",internalCaller:true);
        foreach(var endpoint in puts.Append(delete)) await Check(endpoint,"{}","t1",403,"amazonMonitorUserRequired",internalCaller:true);
        await Check(edit,"{}","t1",400,"invalidAmazonMonitorTarget");
        await Check(delete,"""{"expectedRevision":"0"}""","t1",400,"invalidAmazonMonitorTarget");
    }
}
