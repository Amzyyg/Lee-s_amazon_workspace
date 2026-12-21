using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

// Read-only 经营分析 board: the fixed site list, each tab's windows and the exact mart.ba_pack keys it reads.
// Wire keys stay snake_case and match tmp/经营分析草稿-20261212/spec.md, so the frontend reads the draft dictionary directly.
public sealed record BaRequest(string Site, string Window, string Grain);

public readonly record struct BaPackKey(string Dataset, string Site, string Window, string Grain);

public static class BusinessAnalysisContract
{
    public const string AllSite = "ALL";
    public const string SharedWindow = "shared";
    public const string BaseGrain = "base";
    public const string AsinGrain = "asin";
    public const string OperationsWindow = "12m";
    public const string CountryWindow = "24m";

    // Dataset names are the YFN.data keys: a payload is served under the key its tab publishes.
    public const string AsinSite12m = "asin_site_12m";
    public const string SkuSitePeriods = "sku_site_periods";
    public const string SkuUnitCosts = "sku_unit_costs";
    public const string CountryMonthSales = "country_month_sales";
    public const string SiteCategoryMonth = "site_category_month";
    public const string FxMonthly = "fx_monthly";
    public const string TransitStats = "transit_stats";
    public const string Fin063AsinMonth = "fin063_asin_month";
    public const string Fin063Waterfall = "fin063_waterfall";
    public const string FinanceMonths = "finance_months";

    public static readonly string[] Sites = ["ALL", "UK", "DE", "FR", "IT", "ES", "NL", "SE", "PL", "BE", "IE"];
    public static readonly string[] Grains = ["asin", "category", "father_asin", "spu", "sku", "msku"];

    // Window keys per tab in contract order; the first one is the default.
    public static string[] Windows(string tab) => tab switch
    {
        "pareto" => ["12m"],
        "quadrant" or "decomp" => ["6m", "3m", "12m"],
        "breakeven" => ["6m"],
        "profit" => ["3m"],
        _ => ["24m"]
    };

    public static string[] ResponseKeys(string tab) => tab switch
    {
        "pareto" => [AsinSite12m],
        "quadrant" or "decomp" => [SkuSitePeriods],
        "breakeven" => [SkuSitePeriods, SkuUnitCosts],
        "profit" => [Fin063Waterfall, Fin063AsinMonth, CountryMonthSales, FxMonthly, AsinSite12m],
        _ => [CountryMonthSales, SiteCategoryMonth, TransitStats]
    };

    // Country packs carry the scoped keys; costs, transit and FX are one shared ALL pack; country months are one 24m
    // ALL pack shared by profit and season. Operations packs use grain=base, finance asin months use grain=asin.
    public static BaPackKey[] PackKeys(string tab, BaRequest request) => tab switch
    {
        "pareto" => [new BaPackKey(AsinSite12m, request.Site, request.Window, BaseGrain)],
        "quadrant" or "decomp" => [new BaPackKey(SkuSitePeriods, request.Site, request.Window, BaseGrain)],
        "breakeven" =>
        [
            new BaPackKey(SkuSitePeriods, request.Site, request.Window, BaseGrain),
            new BaPackKey(SkuUnitCosts, AllSite, SharedWindow, BaseGrain)
        ],
        "profit" =>
        [
            new BaPackKey(Fin063Waterfall, request.Site, request.Window, request.Grain),
            new BaPackKey(Fin063AsinMonth, request.Site, request.Window, AsinGrain),
            new BaPackKey(FinanceMonths, AllSite, request.Window, BaseGrain),
            new BaPackKey(CountryMonthSales, AllSite, CountryWindow, BaseGrain),
            new BaPackKey(FxMonthly, AllSite, SharedWindow, BaseGrain),
            new BaPackKey(AsinSite12m, request.Site, OperationsWindow, BaseGrain)
        ],
        _ =>
        [
            new BaPackKey(CountryMonthSales, AllSite, CountryWindow, BaseGrain),
            new BaPackKey(SiteCategoryMonth, request.Site, request.Window, BaseGrain),
            new BaPackKey(TransitStats, AllSite, SharedWindow, BaseGrain)
        ]
    };

    public static bool TryRequest(string tab, string? site, string? window, string? grain,
        out BaRequest request, out string detail)
    {
        detail = "";
        var windows = Windows(tab);
        request = new BaRequest(AllSite, windows[0], AsinGrain);
        var siteName = Sites.FirstOrDefault(value =>
            string.Equals(value, Text(site) ?? AllSite, StringComparison.OrdinalIgnoreCase));
        if (siteName is null)
        {
            detail = $"site must be one of: {string.Join(", ", Sites)}";
            return false;
        }
        var windowKey = windows.FirstOrDefault(value =>
            string.Equals(value, Text(window) ?? windows[0], StringComparison.OrdinalIgnoreCase));
        if (windowKey is null)
        {
            detail = $"{tab} window must be one of: {string.Join(", ", windows)}";
            return false;
        }
        var grainName = Grains.FirstOrDefault(value =>
            string.Equals(value, Text(grain) ?? AsinGrain, StringComparison.OrdinalIgnoreCase));
        if (grainName is null)
        {
            detail = $"grain must be one of: {string.Join(", ", Grains)}";
            return false;
        }
        request = new BaRequest(siteName, windowKey, grainName);
        return true;
    }

    // Rolling windows end at the pack date inclusively and start the day after the date N months earlier. prev shifts
    // cur one calendar year back, last3/prev3 are adjacent rolling quarters, and cur stays at 6m for pareto.
    public static Dictionary<string, object?> BuildMeta(string tab, string window, DateOnly dataAsOf,
        string? financeMonths)
    {
        var curMonths = tab == "pareto" ? 6 : MonthCount(window);
        var curStart = dataAsOf.AddMonths(-curMonths).AddDays(1);
        var last3Start = dataAsOf.AddMonths(-3).AddDays(1);
        var windows = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["pareto_12m"] = Range(dataAsOf.AddMonths(-12).AddDays(1), dataAsOf),
            ["cur"] = Range(curStart, dataAsOf),
            ["prev"] = Range(curStart.AddYears(-1), dataAsOf.AddYears(-1)),
            ["last3"] = Range(last3Start, dataAsOf),
            ["prev3"] = Range(last3Start.AddMonths(-3), last3Start.AddDays(-1)),
            ["clearance_months"] = ClosedMonths(dataAsOf, 3),
            ["season"] = ClosedMonths(dataAsOf, 24)
        };
        if (tab == "profit" && financeMonths is not null)
            windows["finance_months"] = System.Text.Json.Nodes.JsonNode.Parse(financeMonths);
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["data_as_of"] = dataAsOf.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ["windows"] = windows,
            ["vat"] = Vat,
            ["commission_rate"] = 0.15,
            ["margin_line"] = 0.10,
            ["production_days_default"] = 20,
            ["peak_start_defaults"] = PeakStartDefaults
        };
    }

    private static readonly Dictionary<string, object?> Vat = new(StringComparer.Ordinal)
    {
        ["UK"] = 0.20, ["DE"] = 0.19, ["FR"] = 0.20, ["IT"] = 0.22, ["ES"] = 0.21, ["NL"] = 0.21,
        ["BE"] = 0.21, ["IE"] = 0.23, ["PL"] = 0.23, ["SE"] = 0.25
    };

    private static readonly object[] PeakStartDefaults =
    [
        new Dictionary<string, object?> { ["site"] = "UK", ["month"] = 4 },
        new Dictionary<string, object?> { ["site"] = "DE", ["month"] = 4 },
        new Dictionary<string, object?> { ["site"] = "DE", ["month"] = 10 },
        new Dictionary<string, object?> { ["site"] = "FR", ["month"] = 5 },
        new Dictionary<string, object?> { ["site"] = "IT", ["month"] = 5 },
        new Dictionary<string, object?> { ["site"] = "ES", ["month"] = 5 }
    ];

    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static int MonthCount(string window) => int.Parse(window[..^1], CultureInfo.InvariantCulture);

    private static string[] Range(DateOnly start, DateOnly end) =>
    [
        start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        end.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
    ];

    // The most recent calendar months that had already ended at the pack date, ascending.
    private static string[] ClosedMonths(DateOnly dataAsOf, int count)
    {
        var month = new DateOnly(dataAsOf.Year, dataAsOf.Month, 1);
        if (month.AddMonths(1).AddDays(-1) > dataAsOf) month = month.AddMonths(-1);
        return Enumerable.Range(0, count)
            .Select(index => month.AddMonths(index - count + 1).ToString("yyyy-MM", CultureInfo.InvariantCulture))
            .ToArray();
    }
}
