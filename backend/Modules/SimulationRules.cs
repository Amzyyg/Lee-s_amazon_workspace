using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;
using static Yfn.Workbench.Api.Modules.AdvertisingDetailQueries;

namespace Yfn.Workbench.Api.Modules;

public static class SimulationRules
{
    // Legacy normalization only: trim, collapse whitespace runs, case-fold. One implementation is shared with the
    // same-word multiset so a simulation selection and an aggregated row can never disagree on the term identity.
    public static string Normalize(string? value)=>TermAggregates.NormalizeText(value);
    // Search-term removal identity: campaign + ad group + the normalized COMPLETE query, never a target id.
    public static string SelectionKey(SimulationItem item,bool targets)=>JsonSerializer.Serialize(targets
        ?new[]{item.CampaignId,item.AdGroupId,item.SourceFamily,item.TargetId}
        :new[]{item.CampaignId,item.AdGroupId,Normalize(item.Text)});
    public static string? Ineligible(SimulationItem item,bool targets)
    {
        if(string.IsNullOrWhiteSpace(item.CampaignId)||string.IsNullOrWhiteSpace(item.AdGroupId))return "A stable campaign and ad-group identity is required";
        if(targets&&string.IsNullOrWhiteSpace(item.TargetId))return "A stable source target ID is required";
        if(!targets&&Normalize(item.Text).Length==0)return "A complete search query is required";
        return null;
    }
    // Target removal identity: source family + target ID (keyword and target ids are different namespaces).
    public static bool Matches(Dictionary<string,object?> row,SimulationItem item,bool targets)=>
        row.S("campaign_id")==item.CampaignId&&row.S("group_id")==item.AdGroupId&&
        (targets?Target(row)==item.TargetId&&Family(row)==item.SourceFamily:Normalize(row.S("search_term"))==Normalize(item.Text));
    public static Dictionary<string,decimal?> Numbers(IEnumerable<Dictionary<string,object?>> rows)
    {
        var records=rows as IList<Dictionary<string,object?>>??rows.ToList();
        // Each side of a simulation is summed from its own records: an empty set is a known zero, otherwise the sum of
        // the known values; it stays unknown only when no record of that side carries the value.
        var aggregate=new Dictionary<string,object?>();
        foreach(var key in Additive)aggregate[key]=records.Any(r=>r.N(key) is null)?null:records.Sum(r=>r.N(key));
        var result=AdNumbers(aggregate);result.Remove("dailyBudget");result.Remove("roiOrRoas");return result;
    }
    // Legacy batch_status: a group is matched when at least one of its records was removed.
    public static string Status(int removedCount)=>removedCount>0?"matched":"noData";
    // A baseline that does not exist is unknown, never a zero: every figure of an unavailable side stays missing.
    public static Dictionary<string,decimal?> Unknown()
    {
        var result=AdNumbers(new Dictionary<string,object?>());
        result.Remove("dailyBudget");result.Remove("roiOrRoas");return result;
    }
    public static string BaselineName(bool targets)=>targets
        ?"Ad group targeting report (keyword, automatic and product targeting, selected dates)"
        :"This ad group's search term report (selected dates)";
}
