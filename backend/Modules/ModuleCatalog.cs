namespace Yfn.Workbench.Api.Modules;

public sealed record ModuleDescriptor(string Key, string Name, string Route, string Status);

public static class ModuleCatalog
{
    public static IReadOnlyList<ModuleDescriptor> All { get; } =
    [
        new("data", "数据板块", "/data", "read-only-preview"),
        new("ads", "广告活动", "/ads/campaigns", "preview-parity-incomplete"),
        new("sales", "销售表现", "/sales", "read-only-preview"),
        new("shops", "店铺信息", "/shops", "read-only-preview"),
        new("listings", "Listing信息", "/listings", "read-only-preview")
    ];
}
