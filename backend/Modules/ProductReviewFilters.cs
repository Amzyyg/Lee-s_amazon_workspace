using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

// One filter set for the module. A list request and an aggregate request apply exactly the same matching:
// exact product keys, exact case-insensitive identifier equality, source calendar dates, and exact market
// membership. A filter a source has no field for is excluded by the caller explicitly, never dropped silently.
internal sealed class ProductReviewFilter
{
    public string[] Terms { get; init; } = [];
    public string[] MarketIds { get; init; } = [];
    public ProductReviewKey[] ProductKeys { get; init; } = [];
    public DateOnly? Start { get; init; }
    public DateOnly? End { get; init; }
    public string[] Stars { get; init; } = [];
    public string[] ReturnReasons { get; init; } = [];
    public string[] Healths { get; init; } = [];
}

internal static class ProductReviewFilters
{
    // Resolved once per request instead of once per source row through the expanded listing view.
    private const string ListingPrefix =
        "WITH matched_listings AS MATERIALIZED (SELECT DISTINCT source_account, market_id, lower(asin) AS asin " +
        "FROM mart.listings WHERE asin IS NOT NULL AND asin <> '' AND lower(sku) = ANY(@terms_lower::text[])) ";

    // The exact key filter. Every key is (source account, market, ASIN) of one stored row; the market may be null,
    // which matches only rows whose market is null. ASIN equality is case-sensitive on purpose: the key comes from
    // the same stored row, so no case folding is needed and the served ASIN index stays usable.
    private const string KeyMatch =
        "EXISTS (SELECT 1 FROM unnest(@pk_accounts::text[], @pk_markets::text[], @pk_asins::text[]) " +
        "AS k(acct, mkt, asin) WHERE k.acct = f.source_account" +
        " AND k.mkt IS NOT DISTINCT FROM f.market_id AND k.asin = f.asin)";

    public static ProductReviewFilter Create(string[] terms, string[] marketIds, ProductReviewKey[] productKeys,
        string startText, string endText, string[] stars, string[] returnReasons, string[] healths)
    {
        DateOnly? start = null;
        DateOnly? end = null;
        if (startText.Length > 0 && Dates(startText, endText, out var from, out var to))
        {
            start = from;
            end = to;
        }
        return new ProductReviewFilter
        {
            Terms = terms,
            MarketIds = marketIds,
            ProductKeys = productKeys,
            Start = start,
            End = end,
            Stars = stars,
            ReturnReasons = returnReasons,
            Healths = healths
        };
    }

    // Key validation shared by every request type, so a detail list and an aggregate accept exactly the same keys.
    public static string? KeyProblem(ProductReviewKey[] keys)
    {
        if (keys.Length > ProductReviewSources.MaxProductKeys)
            return "At most " + ProductReviewSources.MaxProductKeys + " product keys are accepted.";
        foreach (var key in keys)
        {
            if (key is null) return "A product key is missing.";
            if (string.IsNullOrEmpty(key.SourceAccount) ||
                key.SourceAccount.Length > ProductReviewSources.MaxValueLength)
                return "A product key needs a sourceAccount of at most 100 characters.";
            if (string.IsNullOrEmpty(key.Asin) || key.Asin.Length > ProductReviewSources.MaxValueLength)
                return "A product key needs an asin of at most 100 characters.";
            if (key.MarketId is { Length: > ProductReviewSources.MaxValueLength })
                return "A product key marketId is longer than 100 characters.";
        }
        return null;
    }

    public static string Prefix(ProductReviewFilter filter, Dictionary<string, object?> args)
    {
        args["terms_lower"] = filter.Terms.Select(term => term.ToLowerInvariant()).ToArray();
        return filter.Terms.Length == 0 ? "" : ListingPrefix;
    }

    public static string Where(string source, ProductReviewFilter filter, Dictionary<string, object?> args,
        bool applyDates = true, bool applyStars = true, bool applyReasons = true, bool applyHealths = true)
    {
        var parts = new List<string>();
        args["markets"] = filter.MarketIds;
        parts.Add("(cardinality(@markets::text[]) = 0 OR f.market_id = ANY(@markets))");

        if (filter.ProductKeys.Length > 0)
        {
            args["pk_accounts"] = filter.ProductKeys.Select(key => key.SourceAccount).ToArray();
            args["pk_markets"] = filter.ProductKeys.Select(key => key.MarketId).ToArray();
            args["pk_asins"] = filter.ProductKeys.Select(key => key.Asin).ToArray();
            parts.Add(KeyMatch);
        }

        if (filter.Terms.Length > 0) parts.Add(TermMatch(source));

        if (applyDates && DayColumn(source) is { } column && filter.Start is { } start && filter.End is { } end)
        {
            args["startDate"] = start;
            args["endDate"] = end;
            // The source calendar date was derived once by the projector from the first ISO date of the stored
            // value and is compared as a date, so no value is reinterpreted in another time zone and a stored
            // value that is not an ISO date simply does not match.
            parts.Add("(f." + column + " IS NOT NULL AND f." + column + " BETWEEN @startDate AND @endDate)");
        }

        if (applyStars && filter.Stars.Length > 0)
        {
            args["stars"] = filter.Stars;
            parts.Add("f.star = ANY(@stars)");
        }
        if (applyReasons && filter.ReturnReasons.Length > 0)
        {
            args["reasons"] = filter.ReturnReasons;
            parts.Add("f.reason = ANY(@reasons)");
        }
        if (applyHealths && filter.Healths.Length > 0)
        {
            args["healths"] = filter.Healths;
            parts.Add("f.pcx_health = ANY(@healths)");
        }
        return string.Join(" AND ", parts);
    }

    // Only the two event sources carry a source calendar date; a customer voice row is a current snapshot.
    // Each column names the calendar date the projector derived from that source value.
    public static string? DayColumn(string source) => source switch
    {
        ProductReviewSources.Reviews => "review_day",
        ProductReviewSources.Returns => "return_day",
        _ => null
    };

    // A term matches the row's own identifier exactly (case-insensitive) where the source has that identifier,
    // and otherwise only through a listing that carries the same source account, the same market, exactly this
    // row's non-empty ASIN and the term as its SKU. EXISTS keeps one source row one row: the listing snapshot
    // can never fan a review or a return order out into duplicates.
    private static string TermMatch(string source)
    {
        var direct = source == ProductReviewSources.Reviews
            ? "lower(f.asin) = ANY(@terms_lower::text[])"
            : "lower(f.asin) = ANY(@terms_lower::text[]) OR lower(f.sku) = ANY(@terms_lower::text[])";
        return "(" + direct + " OR EXISTS (SELECT 1 FROM matched_listings l" +
               " WHERE l.source_account = f.source_account AND l.market_id = f.market_id" +
               " AND l.asin = lower(f.asin)))";
    }

    // Both empty means an unrestricted stored history; a range is accepted only as two ISO dates in order.
    public static bool Dates(string startText, string endText, out DateOnly start, out DateOnly end)
    {
        start = default;
        end = default;
        if (startText.Length == 0 && endText.Length == 0) return true;
        if (!DateOnly.TryParseExact(startText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start))
            return false;
        if (!DateOnly.TryParseExact(endText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out end))
            return false;
        return start <= end;
    }
}
