using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.PerformanceQuarterRules;

namespace Yfn.Workbench.Api.Modules;

public static class PerformanceCurrentListingRead
{
    public sealed record Listing(string Account, string Market, string Id, string? Sku, string? Asin, string? Title,
        string? SalesState, string? Owner, DateTimeOffset? Published, long Batch, long Row);
    public sealed record Shop(string Account, string Market, string? Store, string? Site,
        DateTimeOffset? Published, long Batch, long Row);
    public sealed record Fact(string Account, string? Market, string? Sku, string? Asin, DateOnly Day,
        string? Currency, decimal? Sales, decimal? Profit, decimal? Units, decimal? Spend, bool IsHose = false);
    public sealed record Attribution(Fact Fact, Listing? Listing, string Kind)
    {
        // Raw ownership of the winning match: the current listing owner as published, or the reserved unassigned bucket
        // when no listing matched. Candidates, the roster drawer and listing-only rows read this, so excluding a name
        // from a quarter never rewrites which owner a listing physically belongs to.
        public string RawOperator => Listing?.Owner is { } owner && owner != UnassignedOperator ? owner : UnassignedOperator;

        // The bucket this fact counts in after the quarter roster projection: the unassigned bucket when the roster of
        // the fact's own quarter excludes its winner; never rematched to another owner.
        public string? EffectiveOperator { get; init; }

        public string Operator => EffectiveOperator ?? RawOperator;
    }
    public sealed record CoverageDay(string Account, string Scope, DateOnly Day, bool Projected);
    public sealed record Amount(decimal? Full, decimal? Known, string State);
    public sealed record Actual(Amount Sales, Amount Profit, Amount Units, Amount Spend);

    // The effective members of the calendar quarters one request touches, built from the roster rules. It only excludes
    // a name inside a quarter it was given: a quarter nobody supplied keeps its raw owners, so the projection never
    // invents an exclusion for a quarter that was not resolved.
    public sealed class QuarterScopes
    {
        private readonly Dictionary<int, HashSet<string>> _active;

        public QuarterScopes(IEnumerable<(int Year, int Quarter, IReadOnlyList<string> Active)> quarters)
        {
            var supplied = quarters.ToArray();
            _active = supplied.ToDictionary(q => Key(q.Year, q.Quarter), q => q.Active.ToHashSet(StringComparer.Ordinal));
            Keys = [.. supplied.Select(q => (q.Year, q.Quarter)).Distinct()];
        }

        // The quarters whose roster was supplied, in the order they arrived.
        public (int Year, int Quarter)[] Keys { get; }

        public static int Key(int year, int quarter) => year * 4 + quarter;

        // Whether an owner belongs to one quarter. The reserved unassigned bucket is not a roster name and always
        // belongs; a quarter without a supplied roster excludes nobody either.
        public bool Member((int Year, int Quarter) quarter, string owner) =>
            owner == UnassignedOperator || !_active.TryGetValue(Key(quarter.Year, quarter.Quarter), out var active)
                || active.Contains(owner);

        // The bucket one fact counts in for its own Shanghai business day: the unassigned bucket when that quarter's
        // roster excludes the winner, so the team total never changes with the roster.
        public string Bucket(DateOnly day, string rawOperator) =>
            Member((day.Year, PerformanceGoals.QuarterOf(day.Month)), rawOperator) ? rawOperator : UnassignedOperator;
    }

    public sealed record Data(Listing[] Listings, Shop[] Shops, Attribution[] Facts, string[] Accounts, CoverageDay[] Coverage,
        RateBook Rates, string[] Warnings, int UnknownShops = 0, string[]? OutsideOwners = null, QuarterScopes? Scopes = null)
    {
        // Current raw listings of one owner, whatever quarter bucket they land in: the roster drawer explains an excluded
        // name through these links.
        public int ListingCount(string owner) => Listings.Count(l => (l.Owner ?? UnassignedOperator) == owner);

        public bool HasUnassigned => ListingCount(UnassignedOperator) > 0 || Facts.Any(f => f.Operator == UnassignedOperator);

        // Listing-only ownership inside the requested quarter buckets: a current listing counts in a quarter only when
        // its own owner belongs there, and a physical listing is one row per bucket however it was found.
        public int ListingCount(string owner, IEnumerable<(int Year, int Quarter)> quarters) =>
            Buckets(quarters).Where(bucket => bucket.Owner == owner).Select(bucket => bucket.Key).ToHashSet().Count;

        // The team count over the whole requested period: unique physical listings of every bucket member plus the
        // unassigned bucket, so a listing that lands in two quarters is still counted once.
        public int TeamListingCount(IEnumerable<(int Year, int Quarter)> quarters) =>
            Buckets(quarters).Select(bucket => bucket.Key).ToHashSet().Count;

        // Listing-only rows of one operator in the requested quarters, deduplicated by physical key and kept in listing
        // order; the caller adds the ones no matched fact has already described.
        public Listing[] BucketListings(string owner, IEnumerable<(int Year, int Quarter)> quarters)
        {
            var keys = Buckets(quarters).Where(bucket => bucket.Owner == owner).Select(bucket => bucket.Key).ToHashSet();
            return Listings.Where(l => keys.Contains((l.Account, l.Market, l.Id))).ToArray();
        }

        // One entry per current listing and requested quarter bucket it belongs to. A listing whose owner is outside
        // that quarter's roster lands in the unassigned bucket, so team counts never change with the roster.
        private IEnumerable<(string Owner, (string Account, string Market, string Id) Key)> Buckets(
            IEnumerable<(int Year, int Quarter)> quarters) =>
            quarters.SelectMany(quarter => Listings
                .Select(l => (Quarter: quarter, Owner: l.Owner ?? UnassignedOperator, Key: (l.Account, l.Market, l.Id)))
                .Select(x => (Scopes?.Member(x.Quarter, x.Owner) ?? true ? x.Owner : UnassignedOperator, x.Key)));
    }

    public static string? ExtractPrimaryOperator(string? value) => (value ?? "").Split([',', '，', '、', ';', '；', '/'])
        .Select(s => s.Trim(' ')).FirstOrDefault(s => s.Length > 0);

    public static Listing[] Current(IEnumerable<Listing> listings) => listings.GroupBy(l => (l.Account, l.Market, l.Id))
        .Select(g => g.OrderByDescending(l => l.Published).ThenByDescending(l => l.Batch).ThenBy(l => l.Row).First()).ToArray();

    public static Shop[] CurrentShops(IEnumerable<Shop> shops) => shops.GroupBy(l => (l.Account, l.Market))
        .Select(g => g.OrderByDescending(l => l.Published).ThenByDescending(l => l.Batch).ThenBy(l => l.Row).First()).ToArray();

    private static bool Named(Listing l) => l.Owner is not null and not UnassignedOperator;
    private static bool Present(string? key) => key is not null && key.Trim(' ').Length > 0;

    public static Attribution[] Attribute(IEnumerable<Listing> listings, IEnumerable<Fact> facts)
    {
        var current = Current(listings);
        static IOrderedEnumerable<Listing> Ordered(IEnumerable<Listing> rows) => rows
            .OrderByDescending(l => l.SalesState is null ? (bool?)null : l.SalesState == "0")
            .ThenByDescending(l => l.Published).ThenBy(l => l.Id, StringComparer.Ordinal)
            .ThenByDescending(l => l.Batch).ThenBy(l => l.Row);
        var sku = current.Where(l => Named(l) && Present(l.Sku)).GroupBy(l => (l.Account, (string?)l.Market, l.Sku))
            .ToDictionary(g => g.Key, g => Ordered(g).First());
        var asin = current.Where(l => Present(l.Asin)).GroupBy(l => (l.Account, (string?)l.Market, l.Asin))
            .ToDictionary(g => g.Key, g => Ordered(g).OrderByDescending(Named).First());
        return facts.Select(f => sku.TryGetValue((f.Account, f.Market, f.Sku), out var s) ? new Attribution(f, s, "sku")
            : asin.TryGetValue((f.Account, f.Market, f.Asin), out var a) ? new(f, a, "asin") : new(f, null, "unmatched")).ToArray();
    }

    internal const string ListingsSql = """
        WITH current_listings AS (
          SELECT DISTINCT ON (l.source_account, l.market_id, l.listing_id)
            l.source_account,l.market_id,l.listing_id,l.sku,l.asin,l.title,l.sales_state,l.published_at,l.batch_id,l.row_no,
            (SELECT btrim(t.name)
             FROM regexp_split_to_table(coalesce(l.sales_manager, ''), '[,，、;；/]+') WITH ORDINALITY AS t(name, ord)
             WHERE nullif(btrim(t.name), '') IS NOT NULL ORDER BY t.ord LIMIT 1) AS owner_name
          FROM mart.listings l
          ORDER BY l.source_account,l.market_id,l.listing_id,l.published_at DESC NULLS LAST,l.batch_id DESC,l.row_no ASC
        )
        """;
    internal const string FactsSql = ListingsSql + """
        , sku_owners AS (
          SELECT DISTINCT ON (source_account,market_id,sku) * FROM current_listings
          WHERE nullif(btrim(sku),'') IS NOT NULL AND owner_name IS NOT NULL AND owner_name <> @unassigned
          ORDER BY source_account,market_id,sku,(sales_state='0') DESC NULLS LAST,published_at DESC NULLS LAST,listing_id COLLATE "C" ASC,batch_id DESC,row_no ASC
        ), asin_owners AS (
          SELECT DISTINCT ON (source_account,market_id,asin) * FROM current_listings
          WHERE nullif(btrim(asin),'') IS NOT NULL
          ORDER BY source_account,market_id,asin,(owner_name IS NOT NULL AND owner_name <> @unassigned) DESC,
            (sales_state='0') DESC NULLS LAST,published_at DESC NULLS LAST,listing_id COLLATE "C" ASC,batch_id DESC,row_no ASC
        )
        SELECT f.source_account,f.market_id,f.sku,f.asin,f.business_date,f.currency,f.sales,f.net_profit,f.units,f.ad_spend,
          strpos(coalesce(f.category, ''), '水管类') > 0 AS is_hose,
          coalesce(s.listing_id,a.listing_id) AS winner,
          CASE WHEN s.listing_id IS NOT NULL THEN 'sku' WHEN a.listing_id IS NOT NULL THEN 'asin' ELSE 'unmatched' END AS match_kind
        FROM mart.reporting_sales_daily f
        LEFT JOIN sku_owners s ON s.source_account=f.source_account AND s.market_id=f.market_id AND s.sku=f.sku
          AND f.market_id IS NOT NULL AND nullif(btrim(f.sku),'') IS NOT NULL
        LEFT JOIN asin_owners a ON a.source_account=f.source_account AND a.market_id=f.market_id AND a.asin=f.asin
          AND f.market_id IS NOT NULL AND nullif(btrim(f.asin),'') IS NOT NULL
        WHERE f.interface_code='072' AND f.dimension='asin' AND f.business_date BETWEEN @from AND @to
          AND EXISTS (SELECT 1 FROM mart.reporting_coverage c
            WHERE c.source_account=f.source_account AND c.scope_key=f.scope_key AND c.batch_id=f.batch_id
              AND c.business_date=f.business_date AND c.interface_code=f.interface_code AND c.dimension='asin'
              AND c.currency_mode='YUAN' AND c.published_at IS NOT NULL)
        """;

    public static async Task<Data> Load(WorkbenchDbContext db, DateOnly? from, DateOnly? to, CancellationToken ct,
        bool home = false, string shop = "all", string category = "all", QuarterScopes? scopes = null)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var shopRows = await Rows(db, """
            WITH membership AS (
              SELECT source_account,market_id,
                bool_and(nullif(btrim(store_name),'') IS NOT NULL)
                  AND count(DISTINCT (store_name = ANY(@stores))) = 1 AS scope_known,
                bool_and(store_name = ANY(@stores)) AS in_home
              FROM mart.shops GROUP BY source_account, market_id
            )
            SELECT DISTINCT ON (s.source_account,s.market_id)
              s.source_account,s.market_id,s.store_name,s.country_code,s.published_at,s.batch_id,s.row_no,m.scope_known,m.in_home
            FROM mart.shops s JOIN membership m USING (source_account,market_id)
            ORDER BY s.source_account,s.market_id,s.published_at DESC NULLS LAST,s.batch_id DESC,s.row_no ASC
            """, new Dictionary<string, object?> { ["stores"] = HomeStores(shop) }, ct);
        var shops = shopRows.Select(r => new Shop(r.S("source_account")!, r.S("market_id")!, r.S("store_name"),
            r.S("country_code"), Moment(r["published_at"]), Convert.ToInt64(r["batch_id"]), Convert.ToInt64(r["row_no"]))).ToArray();
        var homeScope = shopRows.ToDictionary(r => (r.S("source_account")!, r.S("market_id")!),
            r => r["scope_known"] is true ? r["in_home"] is true : (bool?)null);
        bool InHome(string account, string? market) => market is not null && homeScope.GetValueOrDefault((account, market)) == true;
        var listingRows = await Rows(db, ListingsSql + " SELECT * FROM current_listings", new Dictionary<string, object?>(), ct);
        var listings = listingRows.Select(r => new Listing(r.S("source_account")!, r.S("market_id")!, r.S("listing_id")!,
            r.S("sku"), r.S("asin"), r.S("title"), r.S("sales_state"), r.S("owner_name"), Moment(r["published_at"]),
            Convert.ToInt64(r["batch_id"]), Convert.ToInt64(r["row_no"]))).ToArray();
        var byId = listings.ToDictionary(l => (l.Account, l.Market, l.Id));
        if (home) listings = listings.Where(l => InHome(l.Account, l.Market)).ToArray();
        var warnings = new List<string>();
        if (listings.Any(l => l.Owner == UnassignedOperator)) warnings.Add("部分链接负责人使用了保留名称 __unassigned__，已作为未分配处理。");
        if (from is not { } first || to is not { } last) return new(listings, shops, [], [], [], new(), [.. warnings]);

        var coverageRows = await Rows(db, """
            SELECT source_account,market_id,scope_key,business_date,projected_at IS NOT NULL AS projected
            FROM mart.reporting_coverage WHERE interface_code='072' AND dimension='asin' AND currency_mode='YUAN'
              AND published_at IS NOT NULL AND business_date IS NOT NULL
            """, new Dictionary<string, object?>(), ct);
        var homeAccounts = shops.Where(s => InHome(s.Account, s.Market)).Select(s => s.Account).ToHashSet(StringComparer.Ordinal);
        var coverage = coverageRows.Where(r => !home || (r.S("market_id") is { } market
            ? InHome(r.S("source_account")!, market) : homeAccounts.Contains(r.S("source_account")!)))
            .Select(r => new CoverageDay(r.S("source_account")!, CoverageScope(r.S("scope_key")!, (DateOnly)r["business_date"]!),
                (DateOnly)r["business_date"]!, r["projected"] is true)).ToArray();
        var accounts = listings.Select(l => l.Account).Concat(home ? homeAccounts : shops.Select(s => s.Account))
            .Concat(coverage.Select(c => c.Account)).Distinct(StringComparer.Ordinal).ToArray();
        var factRows = await Rows(db, FactsSql, new Dictionary<string, object?>
            { ["from"] = first, ["to"] = last, ["unassigned"] = UnassignedOperator }, ct);
        var attributed = factRows.Select(r =>
        {
            var account = r.S("source_account")!;
            var market = r.S("market_id");
            var winner = r.S("winner") is { } id && market is not null ? byId[(account, market, id)] : null;
            var f = new Fact(account, market, r.S("sku"), r.S("asin"), (DateOnly)r["business_date"]!, r.S("currency"),
                r.N("sales"), r.N("net_profit"), r.N("units"), r.N("ad_spend"), r["is_hose"] is true);
            return new Attribution(f, winner, r.S("match_kind")!);
        });
        // Project the winning match onto the effective roster of the fact's own Shanghai business-day quarter. An
        // excluded winner counts for nobody: the row is dropped here, once, and is never rematched to another owner nor
        // copied into another bucket, so every surviving fact keeps its own currency, coverage and scope evidence.
        var projected = scopes is null ? attributed : attributed
            .Select(row => row with { EffectiveOperator = scopes.Bucket(row.Fact.Day, row.RawOperator) })
            .Where(row => row.EffectiveOperator is not null);
        var (facts, unknown, outside) = home ? FilterHomeFacts(projected, homeScope, category) : (projected.ToArray(), 0, []);
        var convert = facts.Where(a => Currency.Normalize(a.Fact.Currency) is not (null or "CNY") &&
            (a.Fact.Sales is not null || a.Fact.Profit is not null || home && a.Fact.Spend is not null)).ToArray();
        var rates = convert.Length == 0 ? new RateBook() : await Currency.Load(db, convert.Select(a => a.Fact.Account),
            convert.Select(a => a.Fact.Day), ct);
        return new(listings, shops, facts, accounts, coverage, rates, [.. warnings], unknown, outside, scopes);
    }

    private static string CoverageScope(string scope, DateOnly day) =>
        scope.StartsWith(PerformanceGoals.FormatDate(day) + ":", StringComparison.Ordinal) ? scope[11..] : scope;
    private static DateTimeOffset? Moment(object? value) => value switch
    {
        DateTimeOffset timestamp => timestamp,
        DateTime timestamp => new DateTimeOffset(timestamp),
        _ => null
    };
    public static string[] HomeStores(string shop) => shop switch
    {
        "all" => ["AZ01EU", "AZ01UK", "AZ12EU", "AZ12UK"],
        "01" => ["AZ01EU", "AZ01UK"],
        "12" => ["AZ12EU", "AZ12UK"],
        _ => throw new ArgumentOutOfRangeException(nameof(shop)),
    };

    public static (Attribution[] Facts, int UnknownShops, string[] OutsideOwners) FilterHomeFacts(
        IEnumerable<Attribution> attributed, IReadOnlyDictionary<(string Account, string Market), bool?> homeScope, string category)
    {
        var facts = new List<Attribution>();
        var outside = new HashSet<string>(StringComparer.Ordinal);
        var unknown = 0;
        foreach (var row in attributed)
        {
            var fact = row.Fact;
            var inCategory = category == "all" || category == (fact.IsHose ? "hose" : "tools");
            var inHome = fact.Market is { } market ? homeScope.GetValueOrDefault((fact.Account, market)) : null;
            if (inCategory && inHome == true) facts.Add(row);
            else if (row.Operator != UnassignedOperator) outside.Add(row.Operator);
            if (inCategory && inHome is null) unknown++;
        }
        return ([.. facts], unknown, [.. outside]);
    }

    public sealed class Window
    {
        private readonly RateBook _rates;
        private readonly QuarterScopes? _scopes;
        private readonly (int Year, int Quarter)[] _quarters;
        public bool Started { get; }
        public DateOnly[] Days { get; }
        public DateOnly[] MissingDays { get; }
        public bool HasProjection { get; }
        public bool Complete => Started && MissingDays.Length == 0;

        // Reference amounts of an operator the window's quarter roster does not hold: unavailable, never a measured zero,
        // so a previous-quarter reference cannot fabricate a figure for a name that was not in that roster.
        private static readonly Actual Unavailable = new(new Amount(null, null, "unknown"), new Amount(null, null, "unknown"),
            new Amount(null, null, "unknown"), new Amount(null, null, "unknown"));

        // The quarter buckets this window covers, taken from its own business days.
        public (int Year, int Quarter)[] Quarters => _quarters;

        // True when the day lies inside this window; a window that has not started restricts no day yet.
        public bool Covers(DateOnly day) => !Started || day >= Days[0] && day <= Days[^1];

        public Window(Data data, DateOnly? from, DateOnly? to)
        {
            _rates = data.Rates;
            _scopes = data.Scopes;
            Started = from is not null && to is not null;
            Days = from is { } first && to is { } last ? Enumerable.Range(0, last.DayNumber - first.DayNumber + 1).Select(first.AddDays).ToArray() : [];
            _quarters = Days.Select(d => (d.Year, PerformanceGoals.QuarterOf(d.Month))).Distinct().ToArray();
            var scopes = data.Coverage.GroupBy(c => c.Account).ToDictionary(g => g.Key, g => g.Select(c => c.Scope).Distinct().ToArray());
            var projected = data.Coverage.Where(c => c.Projected).Select(c => (c.Account, c.Scope, c.Day)).ToHashSet();
            var unprojected = data.Coverage.Where(c => !c.Projected).Select(c => (c.Account, c.Scope, c.Day)).ToHashSet();
            MissingDays = Days.Where(d => data.Accounts.Length == 0 || data.Accounts.Any(a => !scopes.TryGetValue(a, out var expected)
                || expected.Any(s => !projected.Contains((a, s, d)) || unprojected.Contains((a, s, d))))).ToArray();
            HasProjection = Days.Length > 0 && data.Coverage.Any(c => c.Projected && c.Day >= Days[0] && c.Day <= Days[^1]);
        }

        // Aggregate one bucket's rows. When the caller names the operator, a name the window's quarter roster does not
        // hold reports unavailable reference amounts instead of a complete zero, and every measure of the surviving rows
        // is still summed together from the rates and coverage the data was loaded with.
        public Actual Aggregate(IEnumerable<Attribution> rows, ICollection<string>? warnings = null, bool home = false,
            string? owner = null)
        {
            if (owner is not null && _scopes is { } scopes && _quarters.Length > 0
                && !_quarters.Any(quarter => scopes.Member(quarter, owner))) return Unavailable;
            if (!Started)
            {
                var pending = new Amount(null, null, "notStarted");
                return new(pending, pending, pending, pending);
            }
            var facts = rows.Select(r => r.Fact).Where(f => f.Day >= Days[0] && f.Day <= Days[^1]).ToArray();
            if (!Complete) warnings?.Add("部分来源范围缺少已投影的业务日覆盖，实际值未按零推算。");
            var tracker = new ConversionTracker();
            var converted = facts.Select(f => (Fact: f, Factor: f.Sales is not null || f.Profit is not null || home && f.Spend is not null
                ? Currency.Factor(_rates, f.Account, f.Currency, f.Day, "CNY", tracker) : null)).ToArray();
            Amount Sum(IEnumerable<decimal?> values)
            {
                decimal total = 0;
                var known = 0;
                foreach (var value in values)
                    if (value is { } amount) { total += amount; known++; }
                if (Complete && known == facts.Length) return new(total, total, "complete");
                return new(null, known == 0 ? null : total, known > 0 || HasProjection ? "partialCoverage" : "unknown");
            }
            var result = new Actual(Sum(converted.Select(f => f.Fact.Sales * f.Factor)),
                Sum(converted.Select(f => f.Fact.Profit * f.Factor)), Sum(facts.Select(f => f.Units)),
                home ? Sum(converted.Select(f => f.Fact.Spend * f.Factor)) : new(null, null, "unknown"));
            if (converted.Any(f => f.Fact.Sales is null || f.Fact.Profit is null || home && f.Fact.Spend is null
                || f.Factor is null && (f.Fact.Sales is not null || f.Fact.Profit is not null || home && f.Fact.Spend is not null)))
                warnings?.Add("部分金额、币种或账户月汇率缺失或冲突，已保留可折算实际值。");
            return result;
        }
    }

    public static PerformanceListingRowDto[] ListingRows(Data data, Window window, string owner, ICollection<string> warnings)
    {
        var shops = data.Shops.ToDictionary(s => (s.Account, s.Market));
        // Facts of the effective bucket this window asks for: the fact's own business day already picked its quarter
        // roster, and the window's days pick which of those facts this period reports.
        var facts = data.Facts.Where(f => f.Operator == owner && window.Covers(f.Fact.Day)).ToArray();
        var quarters = window.Quarters.Length > 0 ? window.Quarters : data.Scopes?.Keys ?? Array.Empty<(int Year, int Quarter)>();
        var seen = facts.Where(f => f.Listing is not null)
            .Select(f => (f.Listing!.Account, f.Listing.Market, f.Listing.Id)).ToHashSet();
        var rows = new List<(PerformanceListingRowDto Row, decimal? Sales, decimal? Known)>();
        void Add(string account, string? market, string? sku, string? asin, Listing? listing, string kind, Actual? actual)
        {
            var shop = market is null ? null : shops.GetValueOrDefault((account, market));
            var sales = actual?.Sales.Full;
            var profit = actual?.Profit.Full;
            var known = actual?.Sales.Known;
            var units = actual?.Units.Full;
            rows.Add((new(account, shop?.Store, shop?.Site, market, listing?.Id, sku, asin, listing?.Title, listing?.SalesState,
                kind, units is { } u && decimal.Truncate(u) == u && u >= long.MinValue && u <= long.MaxValue ? (long)u : null,
                DecimalText(sales), DecimalText(profit), DecimalText(known), DecimalText(actual?.Profit.Known),
                RateText(sales is > 0 && profit is not null ? profit / sales : null)), sales, known));
        }
        foreach (var g in facts.GroupBy(a => (a.Fact.Account, a.Fact.Market, a.Listing, a.Kind,
                     Sku: a.Listing is { } l ? l.Sku : a.Fact.Sku, Asin: a.Listing is { } w ? w.Asin : a.Fact.Asin)))
            Add(g.Key.Account, g.Key.Market, g.Key.Sku, g.Key.Asin, g.Key.Listing, g.Key.Kind, window.Aggregate(g, warnings));
        foreach (var l in data.BucketListings(owner, quarters).Where(l => !seen.Contains((l.Account, l.Market, l.Id))))
            Add(l.Account, l.Market, l.Sku, l.Asin, l, "listingOnly", null);
        var ordinalNullLast = Comparer<string?>.Create((a, b) => a is null ? b is null ? 0 : 1 : b is null ? -1 : StringComparer.Ordinal.Compare(a, b));
        return rows.OrderByDescending(r => r.Sales).ThenByDescending(r => r.Known)
            .ThenBy(r => r.Row.SourceAccount, ordinalNullLast).ThenBy(r => r.Row.MarketId, ordinalNullLast)
            .ThenBy(r => r.Row.ListingId, ordinalNullLast).ThenBy(r => r.Row.MatchKind, ordinalNullLast)
            .ThenBy(r => r.Row.Sku, ordinalNullLast).ThenBy(r => r.Row.Asin, ordinalNullLast).Select(r => r.Row).ToArray();
    }
}
