using System.Text.Json;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Presentation metadata only: neither category values nor sales facts are rewritten.
public static class SalesPresentation
{
    public const string CategorySource = "mart.product_categories + mart.reporting_sales_daily";
    public sealed record CategoryOption(string Id, string Label, string Source, string? ParentId);

    public static CategoryOption[] CategoryOptions(IEnumerable<Dictionary<string, object?>> rows)
    {
        var groups = rows.GroupBy(r => r.S("category")!, StringComparer.Ordinal).ToArray();
        var ids = groups.Select(g => g.Key).ToHashSet(StringComparer.Ordinal);
        return groups.OrderBy(g => g.Key, StringComparer.Ordinal).Select(group =>
        {
            var parents = group.Select(r => r.S("parent_category")).Distinct(StringComparer.Ordinal).ToArray();
            var parent = parents.Length == 1 ? parents[0] : null;
            return new CategoryOption(group.Key, group.Key, CategorySource,
                parent is not null && ids.Contains(parent) ? parent : null);
        }).ToArray();
    }

    // Only the returned page is read. Lateral LIMIT 1 keeps listing multiplicity outside sales aggregation.
    public const string ImageSql = """
        WITH page AS (
            SELECT DISTINCT source_account,market_id,asin,sku,msku
            FROM jsonb_to_recordset(CAST(@page AS jsonb))
                AS p(source_account text,market_id text,asin text,sku text,msku text)
        )
        SELECT p.source_account,p.market_id,p.asin,p.sku,p.msku,image.image_url
        FROM page p
        LEFT JOIN LATERAL (
            SELECT l.image_url FROM mart.listings l
            WHERE l.source_account=p.source_account AND l.market_id=p.market_id AND l.asin=p.asin
              AND (NULLIF(p.sku,'') IS NULL OR l.sku=p.sku)
              AND (NULLIF(p.msku,'') IS NULL OR l.msku=p.msku)
              AND NULLIF(btrim(l.image_url),'') IS NOT NULL
            ORDER BY l.published_at DESC,l.listing_id,l.image_url
            LIMIT 1
        ) image ON TRUE
        """;

    public static Dictionary<string, object?> ImageParameters(IEnumerable<Dictionary<string, object?>> page) => new()
    {
        ["page"] = JsonSerializer.Serialize(page.Select(r => new
        {
            source_account = r.S("source_account"), market_id = r.S("market_id"), asin = r.S("asin"),
            sku = r.S("sku"), msku = r.S("msku")
        }))
    };

    private readonly record struct ImageKey(string? Account, string? Market, string? Asin, string? Sku, string? Msku);
    private static ImageKey Key(Dictionary<string, object?> row) =>
        new(row.S("source_account"), row.S("market_id"), row.S("asin"), row.S("sku"), row.S("msku"));

    public static void AttachImages(IReadOnlyList<Dictionary<string, object?>> page, IEnumerable<Dictionary<string, object?>> images)
    {
        var lookup = images.GroupBy(Key).ToDictionary(g => g.Key,
            g => g.Select(r => r.S("image_url")).Where(url => !string.IsNullOrWhiteSpace(url))
                .OrderBy(url => url, StringComparer.Ordinal).FirstOrDefault());
        foreach (var row in page) row["image_url"] = lookup.GetValueOrDefault(Key(row));
    }
}
