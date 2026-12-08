namespace Yfn.Workbench.Api.Modules;

public sealed class ProductReviewSort
{
    public string Field { get; set; } = "";
    public string Direction { get; set; } = "asc";
}

// One exact product key: the source account, the market and the ASIN of one stored product row. The market may be
// null, because a source row can carry no market, and the key then matches only rows whose market is null. A key
// is never derived from a search term: a term matches identifiers across accounts, which would merge two
// accounts that happen to share a market and an ASIN.
public sealed class ProductReviewKey
{
    public string SourceAccount { get; set; } = "";
    public string? MarketId { get; set; }
    public string Asin { get; set; } = "";
}

// One request shape for the three Product Reviews sources. A key a source cannot honour is sent empty by the
// client, so an empty key is always accepted; a non-empty key that the source has no field for is rejected
// instead of being silently ignored.
public sealed class ProductReviewQuery
{
    public string[] Terms { get; set; } = [];
    public string[] MarketIds { get; set; } = [];
    // At most ProductReviewSources.MaxProductKeys exact product keys, ANDed with every other filter.
    public ProductReviewKey[] ProductKeys { get; set; } = [];
    // Both empty means unrestricted stored history: no date window is invented for a source.
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string[] Stars { get; set; } = [];
    public string[] ReturnReasons { get; set; } = [];
    public string[] Healths { get; set; } = [];
    public ProductReviewSort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}

// The published read models of the module, one per source. A review, a return order and a customer voice
// snapshot keep their own view, grain and sortable fields; nothing here merges them or totals across them.
public static class ProductReviewSources
{
    public const string Reviews = "reviews";
    public const string Returns = "returns";
    public const string Voice = "voc";

    public const string ReviewDataset = "api_059";
    public const string ReturnDataset = "api_027";
    public const string VoiceDataset = "api_057";

    public const int MaxTerms = 50;
    public const int MaxTermLength = 100;
    public const int MaxProductKeys = 20;
    public const int MaxFilterValues = 200;
    public const int MaxValueLength = 100;
    public const int MaxPage = 100000;
    public const int MaxRowKeyLength = 512;

    public static readonly int[] PageSizes = [25, 50, 100];

    private static readonly string[] ReviewColumns =
    [
        "id", "asin", "reviewId", "star", "starFinal", "title", "content", "product", "marketId",
        "reviewDate", "updateDate", "createTime", "productName", "listingTitle", "productImgUrl",
        "categoryName", "countryName", "sellingManagerName", "verified", "existImage", "existVideo",
        "helpfulNum", "state", "result", "reviewUrl", "asinUrl"
    ];

    private static readonly string[] ReturnColumns =
    [
        "id", "sku", "spu", "asin", "msku", "fnsku", "reason", "status", "orderId", "imageUrl",
        "marketId", "quantity", "createTime", "returnDate", "updateTime", "disposition", "productName",
        "categoryName", "listingTitle", "purchaseDate", "variationAsin", "returnDateTime", "customerComments"
    ];

    private static readonly string[] VoiceColumns =
    [
        "id", "sku", "asin", "msku", "fnsku", "marketId", "marketName", "imageUrl", "itemName",
        "productName", "categoryName", "pcxHealth", "ncxRate", "ncxCount", "orderCount", "lastUpdate",
        "updateTime", "mostCommonReturnReasonBucket", "mostCommonReturnReasonBucketCount",
        "mostCommonReturnReasonBucketPercent", "productReviews", "returnComments", "returnSummaries",
        "returnReasonBuckets"
    ];

    // star, starFinal, verified, state and result are source values without a documented code table, so they
    // are sorted as text; a star sort still orders numerically because the source star is a plain number.
    private static readonly Dictionary<string, string> ReviewSort = new(StringComparer.Ordinal)
    {
        ["reviewDate"] = "f.review_date",
        ["star"] = "NULLIF(f.star, '')::numeric",
        ["helpfulNum"] = "NULLIF(f.helpful_num, '')::numeric",
        ["updateDate"] = "f.update_date"
    };

    private static readonly Dictionary<string, string> ReturnSort = new(StringComparer.Ordinal)
    {
        ["returnDate"] = "f.return_date",
        ["purchaseDate"] = "f.purchase_date",
        ["quantity"] = "f.quantity"
    };

    private static readonly Dictionary<string, string> VoiceSort = new(StringComparer.Ordinal)
    {
        ["ncxRate"] = "f.ncx_rate",
        ["ncxCount"] = "f.ncx_count",
        ["orderCount"] = "f.order_count",
        ["lastUpdate"] = "f.last_update"
    };

    private static readonly string[] ReviewWarnings =
    [
        "Only known published reviews are listed; complete historical coverage is not proven.",
        "Reviews are reported per source and are never combined with customer returns or customer voice."
    ];

    private static readonly string[] ReturnWarnings =
    [
        "Only known published return orders are listed; complete historical coverage is not proven.",
        "A return order is not a review and is never counted with one."
    ];

    private static readonly string[] VoiceWarnings =
    [
        "Customer voice is a current product and market snapshot, not a history of events; only the current published snapshot is read.",
        "Snapshot rows are reported per source and are never summed with reviews or return orders."
    ];

    public static bool ValidSource(string source) => source is Reviews or Returns or Voice;

    public static string View(string source) => source switch
    {
        Reviews => "mart.product_reviews",
        Returns => "mart.product_return_orders",
        _ => "mart.product_voice_of_customer"
    };

    public static string Dataset(string source) => source switch
    {
        Reviews => ReviewDataset,
        Returns => ReturnDataset,
        _ => VoiceDataset
    };

    // Grain names the row meaning, so a review row is never read as a return row or as a snapshot.
    public static string Grain(string source) => source switch
    {
        Reviews => "review",
        Returns => "return order",
        _ => "snapshot"
    };

    public static string[] Columns(string source) => source switch
    {
        Reviews => ReviewColumns,
        Returns => ReturnColumns,
        _ => VoiceColumns
    };

    public static Dictionary<string, string> SortColumns(string source) => source switch
    {
        Reviews => ReviewSort,
        Returns => ReturnSort,
        _ => VoiceSort
    };

    public static string DefaultSort(string source) => source switch
    {
        Reviews => "f.review_date desc nulls last",
        Returns => "f.return_date desc nulls last",
        _ => "f.ncx_rate desc nulls last"
    };

    public static ProductReviewSort DefaultSortField(string source) => source switch
    {
        Reviews => new ProductReviewSort { Field = "reviewDate", Direction = "desc" },
        Returns => new ProductReviewSort { Field = "returnDate", Direction = "desc" },
        _ => new ProductReviewSort { Field = "ncxRate", Direction = "desc" }
    };

    public static string[] Warnings(string source) => source switch
    {
        Reviews => ReviewWarnings,
        Returns => ReturnWarnings,
        _ => VoiceWarnings
    };

    public static string UnavailableReason(string source) => source switch
    {
        Reviews => "No published product review scope.",
        Returns => "No published customer return scope.",
        _ => "No published customer voice snapshot."
    };
}
