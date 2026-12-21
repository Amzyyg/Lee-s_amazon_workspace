namespace Yfn.Workbench.Api.Modules;

// Server-owned catalogue of the operations dashboard: the five site codes, the fixed four-module template and
// the three ABA providers. These lists are code-owned constants; the client can never add a module, a site or a
// provider, and a provider's documented contract state is stated here instead of being guessed per request.
//
// Only the three catalogued tools are described. No vendor is contacted by this file: an adapter whose request
// or response shape is not documented is reported as unconfirmed and is refused before any billable call.
public static class OperationsCatalog
{
    public const string BusinessTimeZone = "Asia/Shanghai";
    public const string MarketTrafficModule = "marketTraffic";
    public const string Top100Module = "top100";
    public const int MaxActiveKeywords = 50;
    public const int DefaultWeeks = 5;
    public const int MaxWeeks = 52;
    public const int MaxKeywordLength = 200;
    public const int MaxTop100LabelLength = 120;
    public const int MaxCategoryNodeIdLength = 64;
    public const int MaxCategoryPathLength = 512;
    public const int Top100ExpectedCount = 100;
    public const int Top100MaxRangeDays = 366;
    public const int Top100DefaultPageSize = 20;
    public const int Top100MaxPageSize = 100;

    public static readonly string[] ModuleKeys = ["marketTraffic", "top100", "keywordMonitoring", "competitorMonitoring", "ownedAsin"];
    public static readonly string[] SiteCodes = ["UK", "DE", "FR", "IT", "ES"];
    public static readonly string[] ProviderIds = ["xydc", "sellersprite", "sorftime-legacy"];

    public sealed record Site(string SiteCode, string Label);

    public static readonly Site[] Sites =
    [
        new("UK", "英国 UK"),
        new("DE", "德国 DE"),
        new("FR", "法国 FR"),
        new("IT", "意大利 IT"),
        new("ES", "西班牙 ES"),
    ];

    public sealed record Module(string ModuleKey, string Label, string State, string? UnavailableReason);

    public static readonly Module[] Modules =
    [
        new(MarketTrafficModule, "市场流量", "implemented", null),
        new(Top100Module, "Top100", "implemented", null),
        new(KeywordMonitoringQueries.ModuleKey, "关键词监控", "implemented", null),
        new(CompetitorMonitoringQueries.ModuleKey, "竞品监控", "implemented", null),
        new("ownedAsin", "自有ASIN", "notImplemented", "该模块尚未实现，只有占位标签。"),
    ];

    // unit is the provider's native counting unit and is never converted into another provider's unit.
    // contractState 'schemaUnconfirmed' means the official MCP request/response shape has not been obtained, so
    // the adapter must fail closed before a billable business call.
    public sealed record Provider(
        string ProviderId,
        string Name,
        string InterfaceId,
        string Endpoint,
        string Unit,
        string UnitLabel,
        string CountingRule,
        string ContractState,
        string? UnavailableReason);

    public static readonly Provider[] Providers =
    [
        new("xydc", "西柚", "xydc:get_keyword_aba_trends", "https://mcp.xydc.com/mcp", "credits", "积分 (Credits)",
            "每个计费请求消耗 ceil(关键词数 × 查询周数 / 20) 积分（官方 MCP 计费规则）。",
            "schemaUnconfirmed",
            "西柚 get_keyword_aba_trends 的 MCP 输入/输出结构尚未取得，无法构造合规请求；目录中相关的 REST 字段不是 MCP 契约。"),
        new("sellersprite", "卖家精灵", "sellersprite:keyword_aba_trend", "https://mcp.sellersprite.com/v2/mcp",
            "request", "次请求",
            "每次非空成功请求消耗 1 次配额，参数错误被拒绝或空结果扣 0 次；与返回行数无关。",
            "documented", null),
        new("sorftime-legacy", "Sorftime", "sorftime-legacy:keyword_trend",
            "https://mcp.sorftime.com?key=<API_KEY>", "callConsumption", "调用消耗",
            "周粒度（type=1）每次调用消耗 10，月粒度（type=2）消耗 5；单位为调用消耗，不是积分。",
            "documented", null),
    ];

    // ------------------------------------------------------------------ competitor capability
    //
    // Product detail of exactly one watched ASIN per call. These are detail tools, never an ABA or keyword-rank tool,
    // and they are the only interfaces the competitor module may attribute a run or a usage row to.
    public sealed record CompetitorProvider(
        string ProviderId,
        string InterfaceId,
        string Unit,
        string UnitLabel,
        string CountingRule);

    public static readonly CompetitorProvider[] CompetitorProviders =
    [
        // Primary source: V2 asin_detail returns the current product detail and current coupon text in one call,
        // with no coupon history lookup, so one snapshot never needs a second paid request.
        // `price` of this tool is the listing price, which the collector records as priceBasis 'listed'.
        new("sellersprite", "sellersprite:asin_detail", "request", "次请求",
            "每次成功调用消耗 1 次配额（一次查询 1–20 个 ASIN 均为 1 次）；参数错误被拒绝或空结果不扣次。"),
        // Secondary source, used only after a failed primary attempt: one product detail, 1 callConsumption. Its
        // `price` is already after coupon, so the collector records priceBasis 'afterCoupon'.
        new("sorftime-legacy", "sorftime-legacy:product_detail", "callConsumption", "调用消耗",
            "产品详情单次调用消耗 1（官方接口说明）；价格为已扣券价，且不返回图片。"),
    ];

    // Implemented consumers only: one triple per (module, provider, interface) that this installation can really call.
    // A module whose interface is not implemented is never listed here, so no run or usage row can be attributed to a
    // service that does not exist. The market traffic module calls whichever ABA provider is the scope's primary one;
    // Top100 has its own category-BestSeller interface per provider and never reuses an ABA interface.
    //
    // Declared as a lazily resolved property AFTER every array it reads (Providers, CompetitorProviders, Modules, Top100Providers): the C#
    // static initializer order is textual, so a static field initializer here would read Top100Providers while it is
    // still null. The getter itself is the only ordering guarantee, and Top100ProviderCatalogSmoke.Check() asserts it.
    public sealed record Consumer(string ModuleKey, string Label, string ProviderId, string InterfaceId);

    public static Consumer[] Consumers => Field ??= BuildConsumers();

    private static Consumer[]? Field;

    private static Consumer[] BuildConsumers()
    {
        var consumers = new List<Consumer>();
        foreach (var module in Modules.Where(module => string.Equals(module.State, "implemented", StringComparison.Ordinal)))
        {
            if (module.ModuleKey == KeywordMonitoringQueries.ModuleKey)
            {
                consumers.Add(new Consumer(module.ModuleKey, module.Label, "xydc", "xydc:get_asin_keyword_rank_trends"));
                consumers.Add(new Consumer(module.ModuleKey, module.Label, "sorftime-legacy", "sorftime-legacy:product_ranking_trend_by_keyword"));
                continue;
            }
            if (module.ModuleKey == CompetitorMonitoringQueries.ModuleKey)
            {
                // One product detail per watched ASIN. An ABA or keyword-rank interface is never attributed here.
                foreach (var provider in CompetitorProviders)
                    consumers.Add(new Consumer(module.ModuleKey, module.Label, provider.ProviderId, provider.InterfaceId));
                continue;
            }
            if (string.Equals(module.ModuleKey, Top100Module, StringComparison.Ordinal))
            {
                // Only the providers whose category-BestSeller interface is catalogued for this module. An ABA
                // interface id is never attributed to it, and xydc offers no category BestSeller tool.
                foreach (var provider in Top100Providers)
                    consumers.Add(new Consumer(module.ModuleKey, module.Label, provider.ProviderId, provider.InterfaceId));
                continue;
            }

            foreach (var provider in Providers)
                consumers.Add(new Consumer(module.ModuleKey, module.Label, provider.ProviderId, provider.InterfaceId));
        }
        return [.. consumers];
    }

    public static Consumer[] ConsumersOf(string providerId) =>
        [.. Consumers.Where(consumer => string.Equals(consumer.ProviderId, providerId, StringComparison.Ordinal))];

    // ------------------------------------------------------------------ Top100 capability
    //
    // Category BestSeller Top100 of exactly one category per scope and business date. The interface below is the
    // provider's category BestSeller tooling, NOT an ABA tool and NOT a keyword/product search that is merely sorted
    // by sales. contractState 'documented' means the official MCP tool name and its documented request/response
    // field tables were obtained; anything else fails closed before a billable call.
    public sealed record Top100Provider(
        string ProviderId,
        string ProviderName,
        string InterfaceId,
        string Unit,
        string UnitLabel,
        string CountingRule,
        string ContractState,
        string? UnavailableReason);

    public static readonly Top100Provider[] Top100Providers =
    [
        // SellerSprite first (the user's stated preference). NOT a "bestseller tool": its documented V2 MCP tool is
        // asin_list (商品列表) with the exact categoryId, filterSub=true and a subBsr 1–100 rank window, one cursor
        // page of up to 100 rows per call. The list it returns is therefore the target category's BSR Top-N filtered
        // to that exact category, ranked by the matching returned subcategory BSR rank, never by monthly sales.
        // Documented in the official V2 tool reference (marketplace, categoryId, filterSub, subBsr.min=1,
        // subBsr.max=100, page {cursor,size} of 100, size max 100, cursor ceiling 2000); params are flat, with no V1
        // request wrapper.
        new("sellersprite", "卖家精灵", "sellersprite:asin_list", "request", "次请求",
            "每次成功调用消耗 1 次配额，翻页时每页单独计 1 次；参数错误被拒绝或空结果不扣次。",
            "documented",
            null),
        new("sorftime-legacy", "Sorftime", "sorftime-legacy:category_products", "callConsumption", "调用消耗",
            "类目全量榜单单次调用消耗 10（官方接口说明），不分页。",
            "documented", null),
    ];

    // Rank kind each catalogued interface actually produces. SellerSprite's asin_list is a filtered category
    // search whose rows carry the official sub-category BSR rank; it is reported as such instead of being called a
    // BestSeller list. Sorftime's category_products documents a category BestSeller Top100 in one call.
    public static string Top100RankKind(string providerId) => providerId is
        "sellersprite" ? "subCategoryBsrRank" : "bestSellers";

    public static string Top100RankKindLabel(string providerId) => providerId is "sellersprite"
        ? "类目 BSR 排名（官方 asin_list 按精确 categoryId + filterSub 过滤和 subBsr 1–100 窗口筛选，按匹配返回的子类目 BSR 排名排序）"
        : "类目 BestSeller Top100（官方 category_products 一次返回全部 Top100）";

    public static Top100Provider? FindTop100Provider(string? providerId) =>
        providerId is null ? null : Top100Providers.FirstOrDefault(provider =>
            string.Equals(provider.ProviderId, providerId, StringComparison.Ordinal));

    public static bool IsTop100Provider(string? providerId) => FindTop100Provider(providerId) is not null;

    // The provider token each provider itself documents for the five supported sites; UK is GB for sorftime.
    public static readonly IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> Top100ProviderSite =
        new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal)
        {
            ["sellersprite"] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["UK"] = "UK", ["DE"] = "DE", ["FR"] = "FR", ["IT"] = "IT", ["ES"] = "ES",
            },
            ["sorftime-legacy"] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["UK"] = "GB", ["DE"] = "DE", ["FR"] = "FR", ["IT"] = "IT", ["ES"] = "ES",
            },
        };

    // Currency of the price column is the site's own marketplace currency; it is never converted here.
    public static string SiteCurrency(string siteCode) => string.Equals(siteCode, "UK", StringComparison.Ordinal) ? "GBP" : "EUR";

    // Safe site-specific Amazon product link. The domain is a fixed table and the ASIN must be a real ASIN shape, so
    // no path segment, query string or scheme from upstream data can reach the URL. Returns null without an ASIN.
    private static readonly IReadOnlyDictionary<string, string> AmazonDomain =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["UK"] = "www.amazon.co.uk", ["DE"] = "www.amazon.de", ["FR"] = "www.amazon.fr",
            ["IT"] = "www.amazon.it", ["ES"] = "www.amazon.es",
        };

    public static string? AsinUrl(string siteCode, string? asin)
    {
        if (asin is null || asin.Length != 10) return null;
        foreach (var character in asin)
            if (!char.IsAsciiLetterOrDigit(character)) return null;
        return AmazonDomain.TryGetValue(siteCode, out var domain) ? "https://" + domain + "/dp/" + asin : null;
    }

    public static string? CategoryIdentity(string? categoryNodeId, string? categoryPath) =>
        categoryNodeId is { Length: > 0 } ? categoryNodeId : categoryPath;

    public sealed record MetricFamily(string Family, string State, string? Unit, string? AxisRole, string? UnavailableReason);

    // ABA weekly search volume is the only connected demand metric. Google search interest is a separate family
    // that is explicitly not connected: it is neither social-media mentions nor an absolute ABA volume, and it
    // must never be plotted on, summed with or zero-filled into the ABA axis.
    public static readonly MetricFamily AbaFamily =
        new("abaWeeklySearchVolume", "available", "searchesPerWeek", "demand", null);

    public static readonly MetricFamily GoogleFamily = new("googleSearchInterest", "notConnected", null, null,
        "没有经过验证的、可查询任意关键词的免费境内直连（非 MCP）数据源；代理、境外中转、付费接口与归档的 pytrends 均未获授权。");

    public static readonly MetricFamily[] MetricFamilies = [AbaFamily, GoogleFamily];

    public static Provider? FindProvider(string? providerId) =>
        providerId is null ? null : Providers.FirstOrDefault(p => string.Equals(p.ProviderId, providerId, StringComparison.Ordinal));

    public static Module FindModule(string moduleKey) =>
        Modules.FirstOrDefault(m => string.Equals(m.ModuleKey, moduleKey, StringComparison.Ordinal)) ?? Modules[0];

    public static bool IsSite(string? siteCode) =>
        siteCode is not null && SiteCodes.Contains(siteCode, StringComparer.Ordinal);

    public static bool IsProvider(string? providerId) =>
        providerId is not null && ProviderIds.Contains(providerId, StringComparer.Ordinal);

    // Every provider id that either module can name; a run/usage filter may legitimately carry any of them.
    public static bool IsAnyProvider(string? providerId) => IsProvider(providerId) || IsTop100Provider(providerId);

    public static bool IsModule(string? moduleKey) =>
        moduleKey is not null && ModuleKeys.Contains(moduleKey, StringComparer.Ordinal);

    public static string SiteLabel(string siteCode) =>
        Sites.FirstOrDefault(s => string.Equals(s.SiteCode, siteCode, StringComparison.Ordinal))?.Label ?? siteCode;

    // The Asia/Shanghai business date of an instant; it never depends on the host time zone database, because
    // Asia/Shanghai has no daylight saving in the period this feature uses.
    public static DateOnly BusinessDate(DateTimeOffset instant) =>
        DateOnly.FromDateTime(instant.ToOffset(TimeSpan.FromHours(8)).DateTime);
}
