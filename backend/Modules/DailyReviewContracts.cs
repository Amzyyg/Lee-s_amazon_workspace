namespace Yfn.Workbench.Api.Modules;

// Daily review owns its baseline policy; the existing business-diagnostics windows are unchanged.
public sealed record DrPeriods(DateOnly Date)
{
    public (DateOnly Start, DateOnly End) Yesterday => (Date, Date);
    public (DateOnly Start, DateOnly End) D7 => (Date.AddDays(-7), Date.AddDays(-1));
    public (DateOnly Start, DateOnly End) D14 => (Date.AddDays(-14), Date.AddDays(-1));
    public (DateOnly Start, DateOnly End) Load => (Date.AddDays(-14), Date);
    public DrWindows Dto => new(BdEvaluate.Window(Yesterday), BdEvaluate.Window(D7), BdEvaluate.Window(D14), false);
}
public sealed record DrWindows(BdWindowDto Yesterday, BdWindowDto D7, BdWindowDto D14, bool BaselineIncludesAnalysisDay);
public sealed record DrValue(string Key, string Label, string? Value, string Unit);
public sealed record DrAction(string Key, string Label);
// State: triggered | clear | candidate | insufficient | notApplicable | notLoaded.
public sealed record DrNode(string Id, string Lane, string Title, string State, string Detail,
    string[] Parents, DrValue[] Operands, string[] TableIds, DrAction? Action = null);
public sealed record DrColumn(string Key, string Label, string Unit = "text");
public sealed record DrDrill(string Level, string AdType, string CampaignId, string? AdGroupId = null,
    string? TargetFamily = null, string? TargetId = null);
public sealed record DrEntity(string AdType, string CampaignId, string? AdGroupId, string? TargetFamily,
    string? TargetId, string? SearchTerm, string? MatchType, string? Currency, string Association);
public sealed record DrTableRow(string Key, string Label, Dictionary<string, string?> Values,
    string State, string? Note = null, DrEntity? Identity = null, DrDrill? Drill = null);
public sealed record DrTable(string Id, string Title, string Grain, DrColumn[] Columns, DrTableRow[] Rows, string Note);
public sealed record DrPlanning(decimal? ObservedAdShare, string? ObservedOrganicOrders7, string? TargetAdOrders,
    string? RequiredClicks, string? RequiredImpressions, string? ClickGap, string? ImpressionGap,
    string State, string Definition, string[] ReasonCodes);
public sealed record DrSummary(string Asin, string? Title, string? ImageUrl, string? Currency,
    BdWindowMetricsDto Yesterday, BdWindowMetricsDto D7, BdWindowMetricsDto D14,
    string? DailyUnits7, string? RealizedPrice, string? BaselinePrice,
    string SalesState, string ProfitState, string CvrComparison, string PriceComparison, DrPlanning Planning);
public sealed record DrLoss(string State, string? NetProfit, string? RefundAmount, string? AdSpend,
    string? AfterRefund, string? AfterAdvertising, decimal? RefundShare, decimal? AdvertisingShare, string Definition);
public sealed record DrResponse(BdQueryEcho QueryEcho, DrWindows Windows, string GeneratedAt,
    DrSummary[] Rows, int TotalRows, bool Truncated, DrSummary? Summary,
    DrNode[] Nodes, DrTable[] Tables, BdStockDto? Stock, DrLoss? Loss, object Conversion, string[] Warnings);
