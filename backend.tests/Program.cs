using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

var checks=0;
void Assert(bool ok,string name){if(!ok)throw new Exception(name);checks++;}

// Focused suite selection: `--only keyword-monitoring` runs ONLY that suite and stops before every other check in this
// file, so a targeted verification never has to run, depend on or edit the unrelated suites. An unknown suite name is
// refused instead of silently running everything.
var onlyIndex = Array.IndexOf(args, "--only");
if (onlyIndex >= 0)
{
    var only = onlyIndex + 1 < args.Length ? args[onlyIndex + 1] : "";
    if (only is "reference-migration" or "operations-monthly")
    {
        if (only == "operations-monthly") Yfn.Workbench.Checks.ReferenceMigrationChecks.RunMonthly(Assert);
        else Yfn.Workbench.Checks.ReferenceMigrationChecks.Run(Assert);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new { suite=only, offlineChecks=checks, status="passed", databaseConnections=0 }));
        return;
    }
    if (only == "domestic-inventory")
    {
        Yfn.Workbench.Checks.DomesticInventoryChecks.Run(Assert);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new { suite=only, offlineChecks=checks, status="passed", databaseConnections=0 }));
        return;
    }
    if (only == "amazon-monitor")
    {
        Yfn.Workbench.Checks.AmazonMonitorChecks.Run(Assert);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new { suite=only, offlineChecks=checks, status="passed", databaseConnections=0 }));
        return;
    }
    if (only != "keyword-monitoring" && only != "competitor-monitoring" && only != "model-translation" && only != "promotion-calendar" && only != "overview" && only != "overview-anomalies" && only != "advertising-performance" && only != "advertising-parity" && only != "advertising-cumulative" && only != "translation-automation" && only != "jev-judgements" && only != "business-diagnostics" && only != "performance-goals" && only != "daily-review" && only != "fba-distribution" && only != "fba-inventory-options" && only != "sales-personnel" && only != "sales-currency" && only != "sales-presentation" && only != "admin-auth" && only != "admin-http" && only != "feedback" && only != "read-path-performance" && only != "voc-report" && only != "daily-snapshot-history")
        throw new Exception("Unknown --only suite: '" + only + "'");
    if (only == "admin-auth") Yfn.Workbench.Checks.AdminAuthChecks.Run(Assert);
    else if (only == "admin-http") Yfn.Workbench.Checks.AdminAuthHttpChecks.Run(Assert);

    else if (only == "overview") Yfn.Workbench.Checks.OverviewChecks.Run(Assert);
    else if (only == "competitor-monitoring") Yfn.Workbench.Checks.CompetitorMonitoringChecks.Run(Assert);
    else if (only == "model-translation") Yfn.Workbench.Checks.ModelTranslationChecks.Run(Assert);
    else if (only == "promotion-calendar") Yfn.Workbench.Checks.PromotionCalendarChecks.Run(Assert);
    else if (only == "overview-anomalies") Yfn.Workbench.Checks.OverviewAnomalyChecks.Run(Assert);
    else if (only == "business-diagnostics") Yfn.Workbench.Checks.BusinessDiagnosticsChecks.Run(Assert);
    else if (only == "daily-review") Yfn.Workbench.Checks.DailyReviewChecks.Run(Assert);
    else if (only == "fba-distribution") Yfn.Workbench.Checks.FbaDistributionChecks.Run(Assert);
    else if (only == "fba-inventory-options") Yfn.Workbench.Checks.FbaInventoryOptionChecks.Run(Assert);
    else if (only == "sales-personnel") Yfn.Workbench.Checks.SalesPersonnelChecks.Run(Assert);
    else if (only == "advertising-performance") Yfn.Workbench.Checks.AdvertisingPerformanceChecks.Run(Assert);
    else if (only == "sales-currency") Yfn.Workbench.Checks.SalesCurrencyChecks.Run(Assert);
    else if (only == "sales-presentation") Yfn.Workbench.Checks.SalesPresentationChecks.Run(Assert);
    else if (only == "advertising-parity") Yfn.Workbench.Checks.AdvertisingParityChecks.Run(Assert);
    else if (only == "advertising-cumulative") Yfn.Workbench.Checks.AdvertisingCumulativeChecks.Run(Assert);
    else if (only == "performance-goals") Yfn.Workbench.Checks.PerformanceGoalChecks.Run(Assert);
    else if (only == "translation-automation") Yfn.Workbench.Checks.TranslationAutomationChecks.Run(Assert);
    else if (only == "jev-judgements") Yfn.Workbench.Checks.JevJudgementChecks.Run(Assert);
    else if (only == "feedback") Yfn.Workbench.Checks.FeedbackChecks.Run(Assert);
    else if (only == "read-path-performance") Yfn.Workbench.Checks.ReadPathPerformanceChecks.Run(Assert);
    else if (only == "voc-report") Yfn.Workbench.Checks.VocReportChecks.Run(Assert);
    else if (only == "daily-snapshot-history") Yfn.Workbench.Checks.DailySnapshotHistoryChecks.Run(Assert);
    else Yfn.Workbench.Checks.KeywordMonitoringChecks.Run(Assert);
    Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new{offlineChecks=checks,status="passed",suite=only,
        networkCalls=(object)(only=="admin-http"?"loopback-http-only":0),databaseConnections=0}));
    return;
}
Dictionary<string,object?> Row(string family,string target,string query,decimal? cost)=>new(){
    ["campaign_id"]="campaign-1",["group_id"]="group-1",["report_kind"]=family,
    ["keyword_id"]=family=="search_keyword"?target:null,["target_id"]=family=="search_target"?target:null,
    ["search_term"]=query,["cost"]=cost,["clicks"]=2m,["ad_orders"]=1m,["impressions"]=10m,["ad_sales"]=4m};
var term=new SimulationItem{CampaignId="campaign-1",AdGroupId="group-1",Text="  Blue   Ring ",SourceFamily="keyword"};
Assert(SimulationRules.Ineligible(term,false) is null,"Term removal does not require target ID");
Assert(SimulationRules.Ineligible(term,true) is not null,"Target removal requires target ID");
Assert(SimulationRules.Matches(Row("search_keyword","k1","BLUE ring",1),term,false),"Normalized full query keyword match");
Assert(SimulationRules.Matches(Row("search_target","t1","blue   ring",2),term,false),"Same query removes both source families");
Assert(!SimulationRules.Matches(Row("search_target","t2","blue ring box",2),term,false),"No substring removal");
var other=new SimulationItem{CampaignId="campaign-1",AdGroupId="group-1",Text="blue ring",TargetId="different",SourceFamily="productTarget"};
Assert(SimulationRules.SelectionKey(term,false)==SimulationRules.SelectionKey(other,false),"Query dedupe ignores target family");
term.TargetId="k1";
Assert(!SimulationRules.Matches(Row("search_target","k1","blue ring",2),term,true),"Target namespaces do not collide");
Assert(SimulationRules.Matches(Row("search_keyword","k1","something else",2),term,true),"Target removal uses stable ID not text");
var empty=SimulationRules.Numbers([]);
Assert(empty["cost"]==0&&empty["clicks"]==0&&empty["cvr"] is null,"Known empty set zero with undefined ratios");
var unknown=SimulationRules.Numbers([Row("search_keyword","k1","a",null),Row("search_keyword","k2","b",1)]);
Assert(unknown["cost"] is null,"Unknown inside nonempty set preserved");
Assert(unknown["cvr"]==0.5m,"Ratio from aggregate operands");
Assert(Ratio(1,0) is null&&Ratio(null,2) is null,"No fabricated divide by zero");
Assert(Dates("2026-08-24","2026-10-22",out _,out _),"Valid frozen 60-day dates");
Assert(!Dates("2026-02-30","2026-03-01",out _,out _),"Invalid calendar rejected");
Assert(!Dates("2026-10-22","2026-08-24",out _,out _),"Reversed date rejected");

// B1-Gap1: related-ASIN scope is explicit, same-market and never a silent first choice.
var singleAsin=AdvertisingTermQueries.ResolveAsin(["B0AAA"],null,true);
Assert(singleAsin.State=="resolved"&&singleAsin.Resolution=="auto"&&singleAsin.SelectedAsin=="B0AAA","Single advertised ASIN resolves automatically");
var ambiguous=AdvertisingTermQueries.ResolveAsin(["B0AAA","B0BBB"],null,true);
Assert(ambiguous.State=="selectionRequired"&&ambiguous.SelectedAsin is null&&ambiguous.UnavailableReason is not null,"Multiple ASINs require an explicit selection");
var explicitChoice=AdvertisingTermQueries.ResolveAsin(["B0AAA","B0BBB"]," b0bbb ",true);
Assert(explicitChoice.State=="resolved"&&explicitChoice.Resolution=="explicit"&&explicitChoice.SelectedAsin=="B0BBB","Explicit ASIN is trimmed and normalized");
var invalidChoice=AdvertisingTermQueries.ResolveAsin(["B0AAA","B0BBB"],"B0CCC",true);
Assert(invalidChoice.State=="selectionInvalid"&&invalidChoice.UnavailableReason is not null,"Unknown ASIN is rejected instead of substituted");
Assert(AdvertisingTermQueries.ResolveAsin([],null,true).State=="noAsin","No advertised ASIN is unresolved");
Assert(AdvertisingTermQueries.ResolveAsin([],null,false).State=="unavailable","Missing product evidence is unavailable");
Assert(!string.Equals(AdvertisingTermQueries.ResolveAsin(["B0AAA","B0BBB"],null,true).State,"resolved"),"Unresolved scope must not be treated as related");
ProductAsinEvidence Evidence(string campaign,string asin,string market="market-1",string source="account-1",string adType="SP")=>new(source,market,adType,campaign,"group-1",asin,null,new DateOnly(2026,3,1),null);
var evidence=new[]{
    Evidence("campaign-current","B0AAA"),Evidence("campaign-related","B0AAA"),Evidence("campaign-related-lower","b0aaa"),
    Evidence("campaign-unrelated","B0ZZZ"),Evidence("campaign-other-market","B0AAA","market-2"),
    Evidence("campaign-other-source","B0AAA","market-1","account-2"),
    Evidence("campaign-other-adtype","B0AAA","market-1","account-1","SB")};
var relatedSource=new ProductSourceIdentity("account-1","market-1","SP");
var relatedCampaigns=AdvertisingTermQueries.RelatedCampaigns(evidence,relatedSource,"campaign-current","b0aaa");
Assert(relatedCampaigns.SequenceEqual(["campaign-related","campaign-related-lower"]),"Related campaigns stay inside one source account, market and ad type");
var asinSets=AdvertisingTermQueries.AsinsByCampaign(evidence,relatedSource);
Assert(asinSets["campaign-related"].SequenceEqual(["B0AAA"])&&asinSets["campaign-current"].Length==1&&!asinSets.ContainsKey("campaign-other-source"),"Campaign ASIN evidence is source-scoped and normalized");
Assert(AdvertisingTermQueries.StableAsinChoices(["b0bbb","B0AAA","B0AAA",null]).SequenceEqual(["B0AAA","B0BBB"]),"ASIN choices are deduplicated in ascending order");

// B1-Gap2: window dates end at Asia/Shanghai today minus two days.
var anchorDate=new DateOnly(2026,3,10);
Assert(AdvertisingTermQueries.CompleteDayWindow(anchorDate,7)==(new DateOnly(2026,3,2),new DateOnly(2026,3,8)),"d7 window is anchor-8 through anchor-2");
Assert(AdvertisingTermQueries.CompleteDayWindow(anchorDate,14)==(new DateOnly(2026,2,23),new DateOnly(2026,3,8)),"d14 window ends on the same complete day");
Assert(AdvertisingTermQueries.CompleteDayWindow(anchorDate,30)==(new DateOnly(2026,2,7),new DateOnly(2026,3,8)),"d30 window ends on the same complete day");
Assert(AdvertisingTermQueries.ShanghaiDate(new DateTime(2026,3,1,17,0,0,DateTimeKind.Utc))==new DateOnly(2026,3,2),"Shanghai date crosses UTC midnight at +08:00");
Assert(AdvertisingTermQueries.ShanghaiDate(new DateTime(2026,3,1,15,59,0,DateTimeKind.Utc))==new DateOnly(2026,3,1),"Shanghai date before +08:00 midnight stays on the previous day");

// B1-Gap2: selected-period identity population, merged vs separate identity, no-record is not zero.
Dictionary<string,object?> TermRow(string family,string target,string query,decimal? cost,string source="account-1",string adType="SP")=>new(){
    ["source_account"]=source,["market_id"]="market-1",["ad_type"]=adType,["campaign_id"]="campaign-1",["group_id"]="group-1",["report_kind"]=family,
    ["keyword_id"]=family=="search_keyword"?target:null,["target_id"]=family=="search_target"?target:null,
    ["search_term"]=query,["cost"]=cost,["clicks"]=2m,["ad_orders"]=1m,["impressions"]=10m,["ad_sales"]=4m};
var keywordTerm=TermRow("search_keyword","k1","Blue  Ring",1m);
var targetTerm=TermRow("search_target","t1","blue ring",2m);
var mergedKeyword=AdvertisingTermQueries.IdentityOf(keywordTerm,"merged");
var mergedTarget=AdvertisingTermQueries.IdentityOf(targetTerm,"merged");
var separateKeyword=AdvertisingTermQueries.IdentityOf(keywordTerm,"separate");
var separateTarget=AdvertisingTermQueries.IdentityOf(targetTerm,"separate");
Assert(mergedKeyword.Key==mergedTarget.Key&&mergedKeyword.NormalizedQuery=="blue ring","Merged identity collapses keyword and product-target rows of one normalized query");
Assert(separateKeyword.Key!=separateTarget.Key&&separateKeyword.SourceFamily=="keyword"&&separateTarget.SourceFamily=="productTarget","Separate identity keeps source family and target");
Assert(mergedKeyword.Key!=separateKeyword.Key,"Identity keys differ between modes");
var otherSourceRow=TermRow("search_target","t1","blue ring",2m,"account-2");
var otherAdTypeRow=TermRow("search_target","t1","blue ring",2m,"account-1","SB");
Assert(AdvertisingTermQueries.IdentityOf(otherSourceRow,"merged").Key!=mergedTarget.Key,"Merged identity does not cross source accounts");
Assert(AdvertisingTermQueries.IdentityOf(otherAdTypeRow,"merged").Key!=mergedTarget.Key,"Merged identity does not cross ad types");
Assert(AdvertisingTermQueries.IdentityOf(otherSourceRow,"separate").SourceAccount=="account-2","Separate identity keeps the source account");
var mergedGroup=AdvertisingTermQueries.GroupByIdentity([keywordTerm,targetTerm],"merged",null);
Assert(mergedGroup.Count==1&&mergedGroup[mergedKeyword.Key].Count==2,"Merged member count combines both source families");
var historicalOnly=TermRow("search_keyword","k9","historic only",5m);
var population=new HashSet<string>([mergedKeyword.Key],StringComparer.Ordinal);
var windowRecords=AdvertisingTermQueries.GroupByIdentity([keywordTerm,targetTerm,historicalOnly],"merged",population);
Assert(windowRecords.Count==1&&windowRecords[mergedKeyword.Key].Count==2,"Comparison window never adds a historical-only term");
var summed=AdvertisingTermQueries.SummedNumbers([keywordTerm,targetTerm]);
Assert(summed["cost"]==3m&&summed["clicks"]==4m&&summed["cvr"]==2m/4m,"Window values are ratios of summed operands, not averaged ratios");
Assert(AdvertisingTermQueries.WindowState(false,false)=="uncovered","An incompletely collected window is uncovered");
Assert(AdvertisingTermQueries.WindowState(true,false)=="noRecord","A covered window without a record is noRecord");
Assert(AdvertisingTermQueries.WindowState(true,true)=="present","A window with records is present");
Assert(AdvertisingTermQueries.NullsLastCompare(null,5,"asc")>0&&AdvertisingTermQueries.NullsLastCompare(null,5,"desc")>0,"Window sort puts nulls last in both directions");
Assert(AdvertisingTermQueries.NullsLastCompare(5,3,"desc")<0&&AdvertisingTermQueries.NullsLastCompare(5,3,"asc")>0,"Window sort keeps the requested direction");
Assert(AdvertisingTermQueries.TextOrderCompare("alpha","beta","asc","k1","k2")<0,"Text ascending keeps ascending order");
Assert(AdvertisingTermQueries.TextOrderCompare("alpha","beta","desc","k1","k2")>0,"Text descending inverts ascending order");
Assert(AdvertisingTermQueries.TextOrderCompare("alpha","alpha","asc","k1","k2")<0&&AdvertisingTermQueries.TextOrderCompare("alpha","alpha","desc","k1","k2")<0,"Text ties break by stable key ascending");

// B1 correction: target items keep their single-record metric map (including last known daily budget).
var budgetTargetRow=new Dictionary<string,object?>{["source_account"]="account-1",["market_id"]="market-1",["ad_type"]="SP",["campaign_id"]="campaign-1",["group_id"]="group-1",
    ["report_kind"]="target",["target_id"]="t1",["search_term"]=null,["daily_budget"]=25m,["cost"]=10m,["clicks"]=4m,["ad_orders"]=2m,["impressions"]=100m,["ad_sales"]=40m};
var targetNumbers=AdvertisingTermQueries.ItemNumbers("targets",[budgetTargetRow]);
Assert(targetNumbers["dailyBudget"]==25m&&targetNumbers["cost"]==10m&&targetNumbers["cvr"]==0.5m,"Target items keep single-record metrics including daily budget");
Assert(AdvertisingTermQueries.ItemNumbers("searchTerms",[budgetTargetRow])["dailyBudget"] is null,"Only search-term identities aggregate additive metrics");

// B1 correction: an ASIN selection needs an explicit campaign and market scope.
Assert(!AdvertisingTermQueries.Validate(new TermQuery{Kind="searchTerms",StartDate="2026-08-24",EndDate="2026-10-22",SelectedAsin="B0AAA"}),"selectedAsin without campaign scope is invalid");
Assert(AdvertisingTermQueries.Validate(new TermQuery{Kind="searchTerms",StartDate="2026-08-24",EndDate="2026-10-22",SelectedAsin="B0AAA",MarketId="market-1",CampaignId="campaign-1"}),"selectedAsin with campaign and market is valid");
// B2-Gap3: campaign budget usage aggregates already projected campaign daily facts only. Same-day budget per day,
// paired sums instead of averaged ratios, explicit missing/zero/invalid states, no budget carry-forward. Ratios keep
// full decimal precision (no invented display scale); conflicting duplicate rows are never resolved by publish order.
BudgetUsageFact BudgetFact(int day,decimal? cost,decimal? budget)=>new(new DateOnly(2026,3,day),cost,budget);
var unequalBudgetPeriod=BudgetUsageQueries.BuildPeriod(new DateOnly(2026,3,1),new DateOnly(2026,3,2),
    [BudgetFact(1,10m,10m),BudgetFact(2,80m,1000m)]);
Assert(unequalBudgetPeriod.State=="ratio"&&unequalBudgetPeriod.PairedDays==2&&unequalBudgetPeriod.SumCost==90m&&unequalBudgetPeriod.SumBudget==1010m&&
    unequalBudgetPeriod.Usage==90m/1010m&&unequalBudgetPeriod.Usage!=0.54m,"Period usage is the unrounded paired sum ratio, not the mean of daily ratios");
var zeroBudgetPeriod=BudgetUsageQueries.BuildPeriod(new DateOnly(2026,3,1),new DateOnly(2026,3,2),
    [BudgetFact(1,5m,0m),BudgetFact(2,null,0m)]);
Assert(zeroBudgetPeriod.State=="zeroBudget"&&zeroBudgetPeriod.Usage is null&&zeroBudgetPeriod.SumBudget==0m&&zeroBudgetPeriod.PairedDays==1&&
    zeroBudgetPeriod.Days[0].State=="zeroBudget"&&zeroBudgetPeriod.Days[0].Usage is null&&zeroBudgetPeriod.Days[1].State=="missingCost"&&
    zeroBudgetPeriod.ZeroBudgetDates.SequenceEqual(["2026-03-01","2026-03-02"])&&zeroBudgetPeriod.MissingCostDates.SequenceEqual(["2026-03-02"]),
    "A zero-budget day is paired and non-ratio, and zero-budget dates reflect the budget value independently of state precedence");
Assert(BudgetUsageQueries.DayState(null,100m)=="missingCost"&&BudgetUsageQueries.DayState(100m,null)=="missingBudget"&&
    BudgetUsageQueries.DayState(null,null)=="missingBoth","Missing cost, budget and both stay distinct states");
var noCarryForward=BudgetUsageQueries.BuildPeriod(new DateOnly(2026,3,1),new DateOnly(2026,3,4),
    [BudgetFact(1,10m,100m),BudgetFact(3,5m,null)]);
Assert(noCarryForward.Days.Length==4&&noCarryForward.ExpectedDays==4&&noCarryForward.PairedDays==1&&noCarryForward.Days[1].Budget is null&&
    noCarryForward.Days[1].BudgetSourceDate is null&&noCarryForward.Days[2].State=="missingBudget"&&noCarryForward.MissingBudgetDates.SequenceEqual(["2026-03-02","2026-03-03","2026-03-04"]),
    "One record per day with gaps retained; budget is never carried forward");
Assert(BudgetUsageQueries.DayState(0m,100m)=="ratio"&&BudgetUsageQueries.UsageRatio(0m,100m)==0m,"Zero spend with a positive budget is a real ratio 0");
var invalidPeriod=BudgetUsageQueries.BuildPeriod(new DateOnly(2026,3,1),new DateOnly(2026,3,2),[BudgetFact(1,-5m,null)]);
Assert(BudgetUsageQueries.DayState(-5m,null)=="invalidInput"&&invalidPeriod.InvalidDates.SequenceEqual(["2026-03-01"])&&invalidPeriod.PairedDays==0&&
    invalidPeriod.State=="noPairedDays"&&invalidPeriod.Usage is null&&invalidPeriod.SumCost is null&&invalidPeriod.SumBudget is null,
    "An invalid day is not paired and unknown period sums are not zero");
Assert(BudgetUsageQueries.TryPreviousPeriod(new DateOnly(2026,3,10),new DateOnly(2026,3,21),out var budgetPreviousStart,out var budgetPreviousEnd)&&
    budgetPreviousStart==new DateOnly(2026,2,26)&&budgetPreviousEnd==new DateOnly(2026,3,9)&&
    !BudgetUsageQueries.TryPreviousPeriod(new DateOnly(1,1,1),new DateOnly(1,1,2),out _,out _),
    "Previous period is the equal-length range immediately before the selected range and an underflowing window is rejected");
var ambiguousIdentity=BudgetUsageQueries.ResolveIdentity([("account-1","SP","USD"),("account-1","SP","EUR")],[]);
var singleIdentity=BudgetUsageQueries.ResolveIdentity([("account-1","SP","USD"),("account-1","SP","USD")],[]);
var historyOnlyIdentity=BudgetUsageQueries.ResolveIdentity([],[("account-1","SP","USD")]);
var noEvidenceIdentity=BudgetUsageQueries.ResolveIdentity([],[]);
Assert(!ambiguousIdentity.Present&&ambiguousIdentity.UnavailableReason is not null&&singleIdentity.Present&&singleIdentity.Currency=="USD"&&
    historyOnlyIdentity.Present&&historyOnlyIdentity.Currency=="USD"&&!noEvidenceIdentity.Present&&noEvidenceIdentity.UnavailableReason is null,
    "Identity resolution uses the requested range, else the bounded previous window, and never merges identities");
var missingBaseline=BudgetUsageQueries.ComparisonValue(0.5m,null);
var zeroBaseline=BudgetUsageQueries.ComparisonValue(0.5m,0m);
Assert(missingBaseline.BaselineState=="missing"&&missingBaseline.Previous is null&&missingBaseline.AbsoluteChange is null&&missingBaseline.RelativeChange is null&&
    zeroBaseline.BaselineState=="zero"&&zeroBaseline.RelativeChange is null&&zeroBaseline.AbsoluteChange=="0.5",
    "A missing comparison baseline is reported as missing rather than zero");
Dictionary<string,object?> BudgetRow(int day,decimal? cost,decimal? budget)=>new(){
    ["business_date"]=new DateOnly(2026,3,day),["cost"]=cost,["daily_budget"]=budget};
var identicalDayRows=BudgetUsageQueries.DayFacts([BudgetRow(1,50m,100m),BudgetRow(1,50m,100m),BudgetRow(2,30m,null)]);
var conflictingDayRows=BudgetUsageQueries.DayFacts([BudgetRow(3,40m,80m),BudgetRow(3,60m,80m)]);
var conflictPeriod=BudgetUsageQueries.BuildPeriod(new DateOnly(2026,3,3),new DateOnly(2026,3,3),conflictingDayRows.Facts);
var lastKnownConflict=BudgetUsageQueries.LastKnownBudget([BudgetRow(2,40m,80m),BudgetRow(3,40m,80m),BudgetRow(3,60m,90m)]);
var lastKnownSingle=BudgetUsageQueries.LastKnownBudget([BudgetRow(2,40m,80m)]);
Assert(identicalDayRows.Facts.Length==2&&identicalDayRows.Facts[0].Cost==50m&&identicalDayRows.Facts[0].Budget==100m&&
    identicalDayRows.IdenticalDuplicateDates.SequenceEqual(["2026-03-01"])&&identicalDayRows.ConflictDates.Length==0&&
    conflictingDayRows.ConflictDates.SequenceEqual(["2026-03-03"])&&conflictPeriod.Days[0].State=="invalidInput"&&conflictPeriod.Days[0].Cost is null&&
    conflictPeriod.Days[0].Budget is null&&conflictPeriod.PairedDays==0&&conflictPeriod.InvalidDates.SequenceEqual(["2026-03-03"])&&
    lastKnownConflict.Conflicting&&lastKnownConflict.Value is null&&lastKnownSingle.Value==80m&&lastKnownSingle.AsOfDate==new DateOnly(2026,3,2),
    "Identical duplicate day rows collapse with a warning, while conflicting day rows and conflicting latest budgets stay unresolved");
Yfn.Workbench.Checks.PerformanceGoalChecks.Run(Assert);
Yfn.Workbench.Checks.SalesCurrencyChecks.Run(Assert);
Yfn.Workbench.Checks.ReadPathPerformanceChecks.Run(Assert);
Yfn.Workbench.Checks.Top100Checks.Run(Assert);
Yfn.Workbench.Checks.KeywordMonitoringChecks.Run(Assert);
Yfn.Workbench.Checks.ModelTranslationChecks.Run(Assert);

Yfn.Workbench.Checks.CompetitorMonitoringChecks.Run(Assert);

Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new{offlineChecks=checks,status="passed",networkCalls=0,databaseConnections=0}));
