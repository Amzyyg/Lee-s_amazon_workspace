using System.Reflection;
using System.Text.Json;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Checks;

public static class SalesPresentationChecks
{
    private static Dictionary<string, object?> Category(string id, string? parent) =>
        new() { ["category"] = id, ["parent_category"] = parent };

    private static Dictionary<string, object?> Row(string account, string market, string asin, string sku, string msku,
        decimal orders, string? image = null) => new()
        {
            ["source_account"] = account, ["market_id"] = market, ["asin"] = asin, ["sku"] = sku,
            ["msku"] = msku, ["orders"] = orders, ["image_url"] = image
        };

    public static void Run(Action<bool, string> assert)
    {
        var options = SalesPresentation.CategoryOptions([
            Category("1-Root", null), Category("2-Child", "1-Root"), Category("3-Grandchild", "2-Child"),
            Category("historical", null), Category("conflicting", "1-Root"), Category("conflicting", "2-Child")]);
        var byId = options.ToDictionary(o => o.Id);
        assert(options.Length == 5 && options.All(o => o.Id == o.Label && o.Source == SalesPresentation.CategorySource),
            "Category ids, labels and source are retained while duplicate labels stay a single option");
        assert(byId["1-Root"].ParentId is null && byId["2-Child"].ParentId == "1-Root" && byId["3-Grandchild"].ParentId == "2-Child",
            "Real parent-child-grandchild levels retain the original submitted ids");
        assert(byId["historical"].ParentId is null && byId["conflicting"].ParentId is null,
            "Fact-only and conflicting parent evidence never get an invented parent");
        var json = JsonSerializer.Serialize(options, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        using var categoryJson = JsonDocument.Parse(json);
        assert(categoryJson.RootElement.EnumerateArray().Any(o => o.GetProperty("id").GetString() == "2-Child" &&
            o.GetProperty("parentId").GetString() == "1-Root"), "Wire metadata uses parentId with label-valued ids");

        var first = Row("account", "DE", "B01", "S1", "M1", 10);
        var second = Row("account", "DE", "B02", "S2", "M2", 20);
        var page = new[] { first, second };
        SalesPresentation.AttachImages(page, [
            Row("account", "DE", "B01", "S1", "M1", 0, "https://example.invalid/product-a.png"),
            Row("account", "DE", "B01", "S1", "M1", 0, "https://example.invalid/product-a.png"),
            Row("other", "DE", "B02", "S2", "M2", 0, "https://example.invalid/wrong-account.png"),
            Row("account", "UK", "B02", "S2", "M2", 0, "https://example.invalid/wrong-site.png"),
            Row("account", "DE", "B02", "wrong", "M2", 0, "https://example.invalid/wrong-sku.png"),
            Row("account", "DE", "B02", "S2", "wrong", 0, "https://example.invalid/wrong-msku.png")]);
        assert(first.S("image_url") == "https://example.invalid/product-a.png" && second.S("image_url") is null,
            "Only exact account/site/ASIN/SKU/MSKU image metadata attaches; absent matches stay null");
        var totalMethod = typeof(SalesQueries).GetMethod("Total", BindingFlags.NonPublic | BindingFlags.Static)!;
        var totals = (Dictionary<string, decimal?>)totalMethod.Invoke(null, [page])!;
        assert(page.Length == 2 && first.N("orders") == 10 && second.N("orders") == 20 && totals["orders"] == 30,
            "Duplicate listing metadata leaves two sales rows and the original orders total of 30");
        var parameters = SalesPresentation.ImageParameters(page);
        using var identities = JsonDocument.Parse((string)parameters["page"]!);
        assert(identities.RootElement.GetArrayLength() == 2 && identities.RootElement[0].GetProperty("source_account").GetString() == "account" &&
            !identities.RootElement[0].TryGetProperty("orders", out _), "Image query sends only returned-page identity metadata");
        assert(SalesPresentation.ImageSql.Contains("l.source_account=p.source_account AND l.market_id=p.market_id AND l.asin=p.asin", StringComparison.Ordinal) &&
            SalesPresentation.ImageSql.Contains("l.sku=p.sku", StringComparison.Ordinal) && SalesPresentation.ImageSql.Contains("l.msku=p.msku", StringComparison.Ordinal) &&
            SalesPresentation.ImageSql.Contains("LIMIT 1", StringComparison.Ordinal), "Image SQL scopes each page identity and limits listing multiplicity");
    }
}
