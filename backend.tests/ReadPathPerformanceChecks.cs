using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Focused offline checks for the fresh read-path reductions (Sales, Overview inventory, FBA inventory list, Sales and
// advertising options) and for the removal of the unversioned Overview result cache. No database, no network: the SQL
// that will run is checked for one shared scan with unchanged filters/grouping, and the production split/merge helpers
// are driven with synthetic rows to prove the response is built from exactly the rows the former separate statements
// returned. This proves statement shape and C# assembly parity, NOT execution time or a live query plan.
public static class ReadPathPerformanceChecks
{
    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private static readonly Type Sales = typeof(SalesQueries);
    private static readonly MethodInfo AssembleMethod = Sales.GetMethod("Assemble", Private)!;
    private static readonly MethodInfo TotalMethod = Sales.GetMethod("Total", Private)!;
    private static readonly string[] Fields =
        ["orders", "units", "sales", "actual_sales", "net_profit", "ad_orders", "ad_sales", "impressions", "clicks", "ad_spend", "refunds", "refund_amount", "returns"];

    private static List<Dictionary<string, object?>> Assemble(List<Dictionary<string, object?>> monthly, string? target,
        Func<Dictionary<string, object?>, decimal?>? factor) =>
        (List<Dictionary<string, object?>>)AssembleMethod.Invoke(null, [monthly, target, factor])!;
    private static Dictionary<string, decimal?> Total(IEnumerable<Dictionary<string, object?>> rows) =>
        (Dictionary<string, decimal?>)TotalMethod.Invoke(null, [rows])!;

    private static int Count(string text, string part)
    {
        var seen = 0;
        for (var index = 0; (index = text.IndexOf(part, index, StringComparison.Ordinal)) >= 0; index += part.Length) seen++;
        return seen;
    }

    private static Dictionary<string, object?> SalesRow(string account, string asin, string? currency, int year, int month,
        decimal? sales, decimal? orders, decimal? spend = null)
    {
        var row = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["source_account"] = account, ["market_id"] = "DE", ["asin"] = asin, ["sku"] = "S-" + asin, ["msku"] = "M-" + asin,
            ["owner"] = "owner-1", ["currency"] = currency, ["rate_month"] = new DateOnly(year, month, 1)
        };
        foreach (var field in Fields) row[field] = 1m;
        row["sales"] = sales; row["actual_sales"] = sales; row["orders"] = orders; row["ad_spend"] = spend;
        row["returns"] = null;
        return row;
    }

    private static Dictionary<string, object?> Tagged(Dictionary<string, object?> row, string period)
    {
        var copy = new Dictionary<string, object?>(row, StringComparer.Ordinal) { ["period"] = period };
        return copy;
    }

    private static bool SameRow(Dictionary<string, object?> left, Dictionary<string, object?> right) =>
        left.Count == right.Count && left.All(pair => right.TryGetValue(pair.Key, out var value) && Equals(pair.Value, value));

    private static bool SameRows(IReadOnlyList<Dictionary<string, object?>> left, IReadOnlyList<Dictionary<string, object?>> right) =>
        left.Count == right.Count && left.Zip(right).All(pair => SameRow(pair.First, pair.Second));

    private static bool SameTotals(Dictionary<string, decimal?> left, Dictionary<string, decimal?> right) =>
        left.Count == right.Count && left.All(pair => right.TryGetValue(pair.Key, out var value) && pair.Value == value);

    public static void Run(Action<bool, string> assert)
    {
        SalesMonthly(assert);
        SalesOptions(assert);
        OverviewInventory(assert);
        OverviewFreshness(assert);
        FbaInventoryPage(assert);
        AdvertisingOptions(assert);
        SalesSnapshotReuse(assert);
    }

    // Verified-current Sales reuse: the complete MVCC snapshot is read first, a stored answer is returned only for the
    // identical snapshot + full request + business day after commit, and no failure ever falls back to a stored value.
    private static void SalesSnapshotReuse(Action<bool, string> assert)
    {
        var day = new DateOnly(2026, 11, 19);
        SalesQuery Query() => new()
        {
            Source = "salesAnalysis", StartDate = "2026-10-01", EndDate = "2026-10-30", SiteIds = ["DE", "UK"],
            DisplayCurrency = "CNY", ComparisonEnabled = true, Page = 1, PageSize = 50
        };
        const string snap = "100:105:101,103";
        var baseKey = SalesSnapshotResultCache.KeyFor("salesAnalysis", Query(), day, snap);
        assert(SalesSnapshotResultCache.KeyFor("salesAnalysis", Query(), day, snap) == baseKey,
            "The same complete snapshot, full request and day produce the same key");
        var variants = new (string Name, string Key)[]
        {
            ("in-progress list", SalesSnapshotResultCache.KeyFor("salesAnalysis", Query(), day, "100:105:101")),
            ("xmin", SalesSnapshotResultCache.KeyFor("salesAnalysis", Query(), day, "101:105:101,103")),
            ("source", SalesSnapshotResultCache.KeyFor("productAnalyzeMultiIndex", Query(), day, snap)),
            ("site order", SalesSnapshotResultCache.KeyFor("salesAnalysis", new SalesQuery { Source = "salesAnalysis", StartDate = "2026-10-01", EndDate = "2026-10-30", SiteIds = ["UK", "DE"], DisplayCurrency = "CNY", ComparisonEnabled = true }, day, snap)),
            ("currency", SalesSnapshotResultCache.KeyFor("salesAnalysis", Mutate(q => q.DisplayCurrency = "USD"), day, snap)),
            ("page", SalesSnapshotResultCache.KeyFor("salesAnalysis", Mutate(q => q.Page = 2), day, snap)),
            ("comparison", SalesSnapshotResultCache.KeyFor("salesAnalysis", Mutate(q => q.ComparisonEnabled = false), day, snap)),
            ("sort", SalesSnapshotResultCache.KeyFor("salesAnalysis", Mutate(q => q.Sort = new ReportSort("units", "asc")), day, snap)),
            ("day", SalesSnapshotResultCache.KeyFor("salesAnalysis", Query(), day.AddDays(1), snap)),
        };
        SalesQuery Mutate(Action<SalesQuery> change) { var q = Query(); change(q); return q; }
        foreach (var (name, key) in variants)
            assert(key != baseKey, $"A different {name} never reuses another answer");
        assert(SalesSnapshotResultCache.Verifiable(snap, false) && SalesSnapshotResultCache.Verifiable("100:100:", false)
            && !SalesSnapshotResultCache.Verifiable(snap, true) && !SalesSnapshotResultCache.Verifiable(null, false)
            && !SalesSnapshotResultCache.Verifiable("100:105", false),
            "Only a complete, well-formed primary snapshot is usable; recovery or malformed text disables reuse");
        assert(SalesSnapshotResultCache.SnapshotSql.Contains("pg_current_snapshot()::text", StringComparison.Ordinal)
            && SalesSnapshotResultCache.SnapshotSql.Contains("pg_is_in_recovery()", StringComparison.Ordinal)
            && !SalesSnapshotResultCache.SnapshotSql.Contains("xmax(", StringComparison.Ordinal),
            "The probe reads the complete snapshot text, not only xmax");

        // ---- bounded deterministic eviction and immutable payloads ----
        var small = new SalesSnapshotResultCache(2);
        small.Admit("a", "A"); small.Admit("b", "B"); small.Admit("a", "A2"); small.Admit("c", "C");
        assert(small.Count == 2 && !small.TryGet("a", out _) && small.TryGet("b", out var b) && b == "B" && small.TryGet("c", out _),
            "Capacity is fixed, the oldest entry is evicted first and a repeated key is not duplicated or overwritten");
        small.Admit("huge", new string('x', SalesSnapshotResultCache.MaxPayloadChars + 1));
        assert(!small.TryGet("huge", out _) && small.Count == 2, "An oversized payload is served fresh but never admitted");
        var response = ReadQueries.Envelope(new[] { new { asin = "B01" } }, 1, 1, 50, Query(), "salesAnalysis/page", "asin", null, "partial");
        var serialized = SalesSnapshotResultCache.Serialize(response);
        small.Admit("frozen", serialized);
        response["warnings"] = new[] { "mutated after admission" };
        assert(small.TryGet("frozen", out var frozen) && frozen == serialized && !frozen.Contains("mutated", StringComparison.Ordinal),
            "A stored payload is an immutable serialized string, unaffected by later changes to the response object");

        // ---- read order, hit only after commit, and no fallback on any failure ----
        var cache = new SalesSnapshotResultCache(SalesSnapshotResultCache.Capacity);
        var events = new List<string>();
        IResult Serve(string? snapshot, string completeness = "partial", bool recovery = false, bool failSnapshot = false,
            bool failExecute = false, bool failCommit = false) =>
            cache.ServeAsync("salesAnalysis", Query(), day,
                () => { events.Add("snapshot"); if (failSnapshot) throw new InvalidOperationException("snapshot"); return Task.FromResult((snapshot, recovery)); },
                () => { events.Add("execute"); if (failExecute) throw new InvalidOperationException("execute");
                        return Task.FromResult((ReadQueries.Envelope(new[] { new { asin = "B01" } }, 1, 1, 50, Query(), "salesAnalysis/page", "asin", null, completeness), completeness)); },
                () => { events.Add("commit"); if (failCommit) throw new InvalidOperationException("commit"); return Task.CompletedTask; })
                .GetAwaiter().GetResult();
        bool Throws(Func<IResult> run) { try { run(); return false; } catch (InvalidOperationException) { return true; } }

        var fresh = Serve(snap);
        assert(events.SequenceEqual(["snapshot", "execute", "commit"]) && fresh is Ok<Dictionary<string, object?>> && cache.Count == 1,
            "A miss reads the snapshot first, runs the normal pipeline, commits, then admits the settled answer");
        var freshJson = SalesSnapshotResultCache.Serialize(((Ok<Dictionary<string, object?>>)fresh).Value!);
        events.Clear();
        var hit = Serve(snap);
        assert(events.SequenceEqual(["snapshot", "commit"]) && hit is ContentHttpResult content
            && content.ResponseContent == freshJson && content.ContentType == SalesSnapshotResultCache.JsonContentType,
            "An identical snapshot is a verified hit: no pipeline, commit before return, byte-identical JSON");
        events.Clear();
        assert(Serve("100:106:101,103") is Ok<Dictionary<string, object?>> && events.Contains("execute"),
            "A changed snapshot is a miss and runs the normal pipeline");
        events.Clear();
        assert(Throws(() => Serve(snap, failSnapshot: true)) && events.SequenceEqual(["snapshot"]),
            "A snapshot read failure propagates; the stored answer for that query is not used and nothing else runs");
        var before = cache.Count;
        assert(Throws(() => Serve("200:201:", failExecute: true)) && cache.Count == before,
            "A pipeline failure propagates and admits nothing");
        assert(Throws(() => Serve("300:301:", failCommit: true)) && cache.Count == before,
            "A failed commit propagates and admits nothing");
        Serve("400:401:", completeness: "unavailable");
        assert(cache.Count == before, "An unavailable answer is never admitted");
        events.Clear();
        assert(Serve(snap, recovery: true) is Ok<Dictionary<string, object?>> && events.Contains("execute") && cache.Count == before,
            "During recovery there is no lookup and no admission, even for a snapshot text that is stored");
    }

    private static void SalesMonthly(Action<bool, string> assert)
    {
        var sql = SalesQueries.MonthlySql();
        bool Has(string text) => sql.Contains(text, StringComparison.Ordinal);

        // ---- one scan for current + previous, tagged by the row's own business date ----
        assert(Count(sql, "FROM mart.reporting_sales_daily") == 1, "Sales current and comparison periods share one fact scan");
        assert(Has("business_date BETWEEN @scan_start AND @end"), "The scan covers exactly [scanStart, end]");
        assert(Has("CASE WHEN f.business_date>=@start THEN 'current' ELSE 'previous' END AS period"),
            "Every row is tagged by its own business date relative to the selected start");
        assert(Has(" GROUP BY 1,source_account,market_id,asin,sku,msku,owner,currency,(date_trunc('month',business_date))::date"),
            "The period is an extra grouping key next to the unchanged identity, currency and business-month keys");
        assert(Has(" ORDER BY 1,market_id,asin,sku,msku,owner,currency,rate_month"),
            "Rows keep the former per-period order, grouped by period first");
        assert(string.CompareOrdinal(SalesQueries.CurrentPeriod, SalesQueries.PreviousPeriod) < 0,
            "The current tag sorts before the previous tag");
        foreach (var field in Fields)
            assert(Count(sql, $"CASE WHEN count({field})=count(*) THEN sum({field}) END AS {field}") == 1,
                $"Sales {field} keeps its known-count gate, so one missing value stays unknown instead of zero");

        // ---- every filter dimension is unchanged ----
        assert(Has("WHERE source_key=@source AND dimension=@dimension"), "The source and dimension still pin every fact");
        assert(Has("(cardinality(@sites::text[])=0 OR market_id=ANY(@sites))") && Has("(cardinality(@shops::text[])=0 OR market_id=ANY(@shops))")
            && Has("(cardinality(@owners::text[])=0 OR owner=ANY(@owners))"), "Site, shop and owner filters are unchanged");
        assert(Has("(@termField='sku' AND concat_ws(' ',sku,msku) ILIKE '%'||term||'%')")
            && Has("(@termField<>'sku' AND concat_ws(' ',asin,parent_asin) ILIKE '%'||term||'%')"),
            "ASIN/SKU terms still match one identifier family");
        assert(Has("(cardinality(@categories::text[])=0 OR f.category=ANY(@categories) OR EXISTS (")
            && Has("regexp_split_to_table(f.category,'[") && Has("]') member") && Has("WHERE btrim(member)=ANY(@categories)"),
            "Direct and per-member category matches on the fact row are unchanged");
        assert(Has("WITH selected_members AS MATERIALIZED (") && Count(sql, "mart.sales_category_descendants") == 1
            && Has("WHERE c.selected_category=ANY(@categories)")
            && Has("OR (f.source_account,btrim(member)) IN (SELECT s.source_account,s.member_category FROM selected_members s)"),
            "The descendant closure is resolved once and matched by the same account and member equality");
        assert(!Has("c.source_account=f.source_account"), "The descendant view is no longer correlated per fact row");

        // ---- split parity: the tagged read yields exactly the rows the two separate reads produced ----
        var current = new List<Dictionary<string, object?>>
        {
            SalesRow("acct-a", "B01", "EUR", 2026, 9, 100m, 2m, 5m), SalesRow("acct-a", "B01", "EUR", 2026, 10, 50m, 1m, 2.5m),
            SalesRow("acct-b", "B01", "EUR", 2026, 10, 70m, 1m, 1m), SalesRow("acct-a", "B02", "USD", 2026, 10, null, 3m, 2m),
            SalesRow("acct-a", "B03", "PLN", 2026, 10, 10m, 1m, 0m),
        };
        var previous = new List<Dictionary<string, object?>>
        {
            SalesRow("acct-a", "B01", "EUR", 2026, 8, 40m, 1m, 1m), SalesRow("acct-a", "B01", "EUR", 2026, 9, 10m, 1m, 1m),
            SalesRow("acct-a", "B04", "EUR", 2026, 9, 0m, 0m, 0m),
        };
        var tagged = current.Select(r => Tagged(r, SalesQueries.CurrentPeriod))
            .Concat(previous.Select(r => Tagged(r, SalesQueries.PreviousPeriod))).ToList();
        var (splitCurrent, splitPrevious) = SalesQueries.SplitPeriods(tagged);
        assert(SameRows(splitCurrent, current) && SameRows(splitPrevious, previous),
            "Each period receives exactly its own rows, in statement order, with the former row shape");
        assert(splitCurrent.Concat(splitPrevious).All(r => !r.ContainsKey("period")), "The period tag never reaches assembly");

        var book = new RateBook();
        book.Add("acct-a", new RateCell("EUR", 7.4m, "official", new DateOnly(2026, 9, 1)));
        book.Add("acct-a", new RateCell("EUR", 7.5m, "custom", new DateOnly(2026, 10, 1)));
        book.Add("acct-a", new RateCell("EUR", 7.3m, "official", new DateOnly(2026, 8, 1)));
        book.Add("acct-b", new RateCell("EUR", 7.8m, "custom", new DateOnly(2026, 10, 1)));
        book.Add("acct-a", new RateCell("USD", 7.1m, "official", new DateOnly(2026, 10, 1)));
        Func<Dictionary<string, object?>, decimal?> Factor(ConversionTracker tracker) => row =>
            Currency.Factor(book, row.S("source_account"), row.S("currency"), (DateOnly)row["rate_month"]!, "CNY", tracker);
        foreach (var target in new[] { (string?)null, "CNY" })
        {
            var oldTracker = new ConversionTracker(); var newTracker = new ConversionTracker();
            var oldCurrent = Assemble(current, target, target is null ? null : Factor(oldTracker));
            var oldPrevious = Assemble(previous, target, target is null ? null : Factor(oldTracker));
            var newCurrent = Assemble(splitCurrent, target, target is null ? null : Factor(newTracker));
            var newPrevious = Assemble(splitPrevious, target, target is null ? null : Factor(newTracker));
            var label = target ?? "original";
            assert(SameRows(newCurrent, oldCurrent) && SameRows(newPrevious, oldPrevious),
                $"Assembled rows ({label}) are identical to the separate-read assembly, per account and business month");
            assert(SameTotals(Total(newCurrent), Total(oldCurrent)) && SameTotals(Total(newPrevious), Total(oldPrevious)),
                $"Full-scope totals ({label}) are identical, including unknown sums");
            assert(newTracker.Used.Keys.SequenceEqual(oldTracker.Used.Keys, StringComparer.Ordinal)
                && newTracker.Missing.OrderBy(x => x, StringComparer.Ordinal).SequenceEqual(oldTracker.Missing.OrderBy(x => x, StringComparer.Ordinal)),
                $"Conversion evidence ({label}) is identical: the same rates are used and the same months stay missing");
        }
        var convertedCurrent = Assemble(splitCurrent, "CNY", Factor(new ConversionTracker()));
        assert(convertedCurrent.Count(r => r.S("asin") == "B01") == 2,
            "Two source accounts of one ASIN stay two identities after the shared read");
        assert(convertedCurrent.Single(r => r.S("asin") == "B03")["sales"] is null,
            "An unconvertible currency still leaves money unknown after the shared read");

        var (onlyCurrent, noPrevious) = SalesQueries.SplitPeriods(current.Select(r => Tagged(r, SalesQueries.CurrentPeriod)).ToList());
        assert(onlyCurrent.Count == current.Count && noPrevious.Count == 0, "Without comparison every scanned row is current");
        var (emptyCurrent, emptyPrevious) = SalesQueries.SplitPeriods([]);
        assert(emptyCurrent.Count == 0 && emptyPrevious.Count == 0, "An empty scope yields two empty periods, never a fabricated row");
        var rejected = false;
        try { SalesQueries.SplitPeriods([Tagged(SalesRow("a", "B", "EUR", 2026, 1, 1m, 1m), "other")]); }
        catch (InvalidOperationException) { rejected = true; }
        assert(rejected, "An unknown period tag fails loudly instead of misfiling facts");
    }

    private static void SalesOptions(Action<bool, string> assert)
    {
        var sql = SalesQueries.OptionsFactSql();
        bool Has(string text) => sql.Contains(text, StringComparison.Ordinal);
        assert(!Has("mart.reporting_sales_daily") && !Has("fact_values") && !Has("business_date") && !Has("source_key")
            && Count(sql, "FROM mart.reporting_sales_option_members") == 1 && Has("members AS MATERIALIZED ("),
            "Owners and fact category members come from one stored option-member read, with no history or source bound");
        assert(Count(sql, "regexp_split_to_table") == 0,
            "No member split runs at query time: stored members are already split");
        assert(Count(sql, "FROM mart.product_categories") == 1 && Has("dictionary AS MATERIALIZED ("),
            "The category dictionary view is read once");
        assert(Count(sql, "c.state='Active'") == 2 && Count(sql, "UNION") == 2 && Count(sql, "UNION ALL") == 1,
            "Active dictionary entries and fact-only members keep the former UNION and global active-name suppression");
        assert(Has("FROM members WHERE part='owner' AND value IS NOT NULL GROUP BY value") && Has("ORDER BY 1,2,3,4"),
            "Owners stay the distinct non-null set, in a deterministic order");

        var (owners, categories) = SalesQueries.SplitOptionRows(
        [
            new() { ["part"] = "category", ["owner"] = null, ["category"] = "1-Root", ["parent_category"] = null },
            new() { ["part"] = "category", ["owner"] = null, ["category"] = "2-Child", ["parent_category"] = "1-Root" },
            new() { ["part"] = "category", ["owner"] = null, ["category"] = "historical", ["parent_category"] = null },
            new() { ["part"] = "owner", ["owner"] = "Alice", ["category"] = null, ["parent_category"] = null },
            new() { ["part"] = "owner", ["owner"] = "Bob", ["category"] = null, ["parent_category"] = null },
        ]);
        assert(owners.Select(r => r.S("owner")).SequenceEqual(["Alice", "Bob"]) && owners.All(r => r.Count == 1),
            "Owner rows keep the former single-column shape");
        var fromSplit = SalesPresentation.CategoryOptions(categories);
        var fromFormer = SalesPresentation.CategoryOptions(
        [
            new() { ["category"] = "1-Root", ["parent_category"] = null },
            new() { ["category"] = "2-Child", ["parent_category"] = "1-Root" },
            new() { ["category"] = "historical", ["parent_category"] = null },
        ]);
        assert(fromSplit.SequenceEqual(fromFormer), "Category options built from the shared read equal the former category rows");
        var rejected = false;
        try { SalesQueries.SplitOptionRows([new() { ["part"] = "x" }]); }
        catch (InvalidOperationException) { rejected = true; }
        assert(rejected, "An unknown option part fails loudly");
    }

    private static readonly Regex GatePattern = new(@"CASE WHEN count\(f\.(\w+)\)=count\(\*\) THEN sum\(f\.\1\) END AS \1", RegexOptions.CultureInvariant);

    private static void OverviewInventory(Action<bool, string> assert)
    {
        foreach (var fba in new[] { true, false })
        {
            var (totals, categories) = OverviewQueries.StockSql(fba);
            var label = fba ? "FBA" : "domestic";
            var view = fba ? "mart.fba_inventory_current" : "mart.domestic_inventory_current";
            // FILTER (WHERE ...) inside aggregates is expected; what must not exist is an OUTER row filter. Each statement
            // has exactly one FROM, and everything from that FROM to the end is pinned exactly: the snapshot view alone,
            // then (category statement only) the grouping sets and ordering — no WHERE, JOIN or subquery can sit there.
            var totalsTail = "\nFROM " + view + " f";
            var categoriesTail = "\nFROM " + view + " f\n" +
                "GROUP BY GROUPING SETS ((f.category_code), (NULLIF(btrim(f.unit), '')), ())" +
                "\nORDER BY GROUPING(f.category_code), GROUPING(NULLIF(btrim(f.unit), '')), " +
                "f.category_code NULLS LAST, unit_key NULLS LAST";
            assert(Count(totals, "FROM") == 1 && totals.EndsWith(totalsTail, StringComparison.Ordinal)
                && Count(categories, "FROM") == 1 && categories.EndsWith(categoriesTail, StringComparison.Ordinal),
                $"{label}: both statements aggregate the same unfiltered snapshot, and the category one carries the grand total");
            assert(Count(totals, "WHERE") == Count(totals, "FILTER (WHERE")
                && Count(categories, "WHERE") == Count(categories, "FILTER (WHERE"),
                $"{label}: every WHERE is an aggregate FILTER clause, never an outer row filter");
            foreach (var expression in new[]
                     {
                         "count(*) AS row_count", "count(DISTINCT NULLIF(btrim(f.unit), '')) AS unit_variants",
                         "count(*) FILTER (WHERE btrim(coalesce(f.unit, '')) = '') AS rows_without_unit"
                     })
                assert(totals.Contains(expression, StringComparison.Ordinal) && categories.Contains(expression, StringComparison.Ordinal),
                    $"{label}: the totals expression '{expression}' is selected identically by the category statement");
            var totalGates = GatePattern.Matches(totals).Select(m => m.Value).ToArray();
            var categoryGates = GatePattern.Matches(categories).Select(m => m.Value).ToArray();
            assert(totalGates.Length == (fba ? 13 : 11) && totalGates.SequenceEqual(categoryGates),
                $"{label}: every gated balance sum of the totals statement is the same expression in the category statement");
            assert(categories.Contains("GROUPING(f.category_code) AS category_grouping", StringComparison.Ordinal)
                && categories.Contains("GROUPING(NULLIF(btrim(f.unit), '')) AS unit_grouping", StringComparison.Ordinal)
                && categories.Contains("GROUP BY GROUPING SETS ((f.category_code), (NULLIF(btrim(f.unit), '')), ())", StringComparison.Ordinal),
                $"{label}: category, unit and grand-total rows are distinct GROUPING() sets in one scan");
        }

        var bucket = new Dictionary<string, object?>
        {
            ["category_grouping"] = 0, ["unit_grouping"] = 1, ["category_code"] = "C1",
            ["unit_key"] = null, ["row_count"] = 2L, ["unit_variants"] = 2L, ["rows_without_unit"] = 0L,
            ["label_variants"] = 1L, ["rows_without_label"] = 0L, ["label_name"] = "Cat", ["available"] = 10m
        };
        var unclassified = new Dictionary<string, object?>
        {
            ["category_grouping"] = 0, ["unit_grouping"] = 1, ["category_code"] = null,
            ["unit_key"] = null, ["row_count"] = 1L, ["unit_variants"] = 1L, ["rows_without_unit"] = 0L,
            ["label_variants"] = 0L, ["rows_without_label"] = 1L, ["label_name"] = null, ["available"] = 1m
        };
        var unitBucket = new Dictionary<string, object?>
        {
            ["category_grouping"] = 1, ["unit_grouping"] = 0, ["category_code"] = null,
            ["unit_key"] = "pcs", ["row_count"] = 2L, ["unit_variants"] = 1L, ["rows_without_unit"] = 0L,
            ["available"] = 8m
        };
        var unknownUnit = new Dictionary<string, object?>
        {
            ["category_grouping"] = 1, ["unit_grouping"] = 0, ["category_code"] = null,
            ["unit_key"] = null, ["row_count"] = 1L, ["unit_variants"] = 0L, ["rows_without_unit"] = 1L,
            ["available"] = 5m
        };
        var grand = new Dictionary<string, object?>
        {
            ["category_grouping"] = 1, ["unit_grouping"] = 1, ["category_code"] = null,
            ["unit_key"] = null, ["row_count"] = 3L, ["unit_variants"] = 2L, ["rows_without_unit"] = 1L,
            ["available"] = 15m
        };
        assert(ReferenceEquals(OverviewQueries.StockTotalRow([bucket, unclassified, unitBucket, unknownUnit, grand]), grand),
            "The grand total is the only row where both GROUPING() flags are 1; NULL category and NULL unit buckets are distinct from it");
        assert(Equals(OverviewQueries.StockTotalRow([new() { ["category_grouping"] = 1L, ["unit_grouping"] = 1L, ["row_count"] = 0L }])["row_count"], 0L),
            "An empty snapshot's grand-total row is used as a zero-row total");
        var missingRejected = false;
        try { OverviewQueries.StockTotalRow([bucket, unclassified, unitBucket, unknownUnit]); }
        catch (InvalidOperationException) { missingRejected = true; }
        var emptyRejected = false;
        try { OverviewQueries.StockTotalRow([]); }
        catch (InvalidOperationException) { emptyRejected = true; }
        var duplicateRejected = false;
        try { OverviewQueries.StockTotalRow([grand, new() { ["category_grouping"] = 1, ["unit_grouping"] = 1, ["row_count"] = 3L }]); }
        catch (InvalidOperationException) { duplicateRejected = true; }
        assert(missingRejected && emptyRejected && duplicateRejected,
            "A missing or repeated grand-total row is a broken statement contract and fails explicitly; no other query replaces it");

        var unitsMethod = typeof(OverviewQueries).GetMethod("StockUnits", Private)!;
        var categoriesMethod = typeof(OverviewQueries).GetMethod("StockCategories", Private)!;
        var balances = new (string Key, string Column)[] { ("available", "available") };
        List<object> Units(params Dictionary<string, object?>[] rows) =>
            (List<object>)unitsMethod.Invoke(null, [rows.ToList(), balances])!;
        List<object> Categories(params Dictionary<string, object?>[] rows) =>
            (List<object>)categoriesMethod.Invoke(null, [rows.ToList(), balances])!;

        var units = Units(bucket, unclassified, unitBucket, unknownUnit, grand);
        var knownUnitEntry = (Dictionary<string, object?>)units[0];
        var unknownUnitEntry = (Dictionary<string, object?>)units[1];
        assert(units.Count == 2 && Equals(knownUnitEntry["unit"], "pcs") && Equals(knownUnitEntry["unitState"], "single")
            && Equals(knownUnitEntry["rows"], 2L)
            && System.Text.Json.JsonSerializer.Serialize(knownUnitEntry["totals"]) == "{\"available\":{\"value\":\"8\",\"state\":\"present\"}}",
            "Each exact unit keeps its own single-unit totals; category and grand-total rows are never selected as unit buckets");
        assert(Equals(unknownUnitEntry["unit"], null) && Equals(unknownUnitEntry["unitState"], "missing")
            && Equals(unknownUnitEntry["rows"], 1L)
            && System.Text.Json.JsonSerializer.Serialize(unknownUnitEntry["totals"]) == "{\"available\":{\"value\":null,\"state\":\"missing\"}}",
            "The unknown-unit bucket keeps its row count with all metrics missing, even when its rows carry values");

        var categoryBuckets = Categories(bucket, unclassified, unitBucket, unknownUnit, grand);
        assert(categoryBuckets.Count == 2
            && Equals(((Dictionary<string, object?>)categoryBuckets[0])["key"], "C1")
            && Equals(((Dictionary<string, object?>)categoryBuckets[1])["key"], "unclassified")
            && categoryBuckets.Cast<Dictionary<string, object?>>().All(c => Equals(c["kind"], "category") || Equals(c["kind"], "unclassified")),
            "Unit buckets and the grand total never leak into byCategory; a NULL category stays an unclassified bucket");
    }

    private static void OverviewFreshness(Action<bool, string> assert)
    {
        var query = typeof(OverviewQueries).GetMethods(Private).Where(m => m.Name == "Query").ToArray();
        assert(query.Length == 1 && query[0].GetParameters().Any(p => p.ParameterType == typeof(OverviewResultCache)),
            "The Overview endpoint receives the singleton versioned result cache");

        const string prefix = "yfn:cache:v2:overview:";
        const string route = "/api/overview/query";
        const string operationsRoute = "/api/operations/overview";
        const string admin = "admin";
        const string snapshot = "100:105:101,103";
        var day = new DateOnly(2026, 12, 15);
        OverviewQuery Overview() => new()
        {
            Preset = "custom", StartDate = "2026-11-01", EndDate = "2026-11-30", IncludeToday = false,
            DisplayCurrency = "CNY", SiteIds = ["UK", "FR"]
        };
        OverviewQuery MutateOverview(Action<OverviewQuery> change) { var q = Overview(); change(q); return q; }
        var filter = new OperationsPeriodFilter(new DateOnly(2026, 11, 1), new DateOnly(2026, 11, 30), "hose", "01");
        var overviewKey = OverviewResultCache.KeyFor(route, admin, Overview(), day, snapshot);
        var operationsKey = OverviewResultCache.KeyFor(operationsRoute, admin, filter, day, snapshot);
        assert(overviewKey == OverviewResultCache.KeyFor(route, admin, Overview(), day, snapshot)
            && operationsKey == OverviewResultCache.KeyFor(operationsRoute, admin,
                new OperationsPeriodFilter(filter.StartDate, filter.EndDate, filter.Category, filter.Shop), day, snapshot),
            "The same normalized query, scope, day and complete snapshot always produce the same key");
        assert(overviewKey.StartsWith(prefix, StringComparison.Ordinal) && operationsKey.StartsWith(prefix, StringComparison.Ordinal),
            "Both Overview keys use the versioned overview cache prefix");
        assert(!overviewKey.Contains("2026-11-30", StringComparison.Ordinal) && !overviewKey.Contains("CNY", StringComparison.Ordinal)
            && !overviewKey.Contains("UK", StringComparison.Ordinal) && !operationsKey.Contains("hose", StringComparison.Ordinal)
            && !operationsKey.Contains("2026-11-30", StringComparison.Ordinal),
            "Keys carry only the digest, never raw filter values");

        var variants = new (string Name, string Key)[]
        {
            ("site order", OverviewResultCache.KeyFor(route, admin, MutateOverview(q => q.SiteIds = ["FR", "UK"]), day, snapshot)),
            ("query", OverviewResultCache.KeyFor(route, admin, MutateOverview(q => q.DisplayCurrency = "USD"), day, snapshot)),
            ("business day", OverviewResultCache.KeyFor(route, admin, Overview(), day.AddDays(1), snapshot)),
            ("snapshot in-progress list", OverviewResultCache.KeyFor(route, admin, Overview(), day, "100:105:101")),
            ("route", OverviewResultCache.KeyFor(operationsRoute, admin, Overview(), day, snapshot)),
            ("scope", OverviewResultCache.KeyFor(route, "agent", Overview(), day, snapshot)),
            ("operations filter", operationsKey)
        };
        foreach (var (name, key) in variants)
            assert(key != overviewKey, $"A different {name} never reuses another Overview answer");

        const string payload = "{\"title\":\"经营概览\",\"rows\":[{\"name\":\"店铺\"}]}";
        var blob = OverviewResultCache.Seal(overviewKey, payload);
        assert(blob is { Length: > 0 } && OverviewResultCache.Open(overviewKey, blob) == payload,
            "A sealed answer opens byte-identically for its own key, including Unicode text");
        assert(OverviewResultCache.Open(overviewKey, null) is null && OverviewResultCache.Open(overviewKey, []) is null
            && OverviewResultCache.Open(overviewKey, [1, 2, 3]) is null && OverviewResultCache.Open(overviewKey, blob![..^1]) is null,
            "Missing, empty, invalid or truncated bytes are never usable");
        var tampered = (byte[])blob!.Clone();
        tampered[^1] = (byte)(tampered[^1] ^ 0x01);
        assert(OverviewResultCache.Open(overviewKey, tampered) is null && OverviewResultCache.Open(operationsKey, blob) is null,
            "Tampered bytes or a different key are rejected");

        bool Usable(string key, string json)
        {
            var bytes = OverviewResultCache.Seal(key, json);
            return bytes is not null && OverviewResultCache.Open(key, bytes) is not null;
        }
        assert(!Usable(overviewKey, "") && !Usable(overviewKey, "not json") && !Usable(overviewKey, "[]") && !Usable(overviewKey, "null"),
            "Empty, malformed or non-object JSON is never usable as a stored answer");
        var oversized = "{\"text\":\"" + new string('\u6C49', 349_526) + "\"}";
        assert(System.Text.Encoding.UTF8.GetByteCount(oversized) > 1024 * 1024 && !Usable(overviewKey, oversized),
            "A payload larger than 1 MiB of UTF-8 is rejected even when its character count is below 1 MiB");
    }

    private static void FbaInventoryPage(Action<bool, string> assert)
    {
        const string view = "mart.fba_inventory_current";
        const string where = " WHERE f.source_account = @account AND (cardinality(@warehouses::text[]) = 0 OR f.warehouse_id = ANY(@warehouses))";
        const string order = "f.available desc nulls last, f.batch_id asc, f.page_no asc, f.ordinal asc";
        var sql = FbaInventoryQueries.PageSql(view, where, order);
        assert(Count(sql, "FROM " + view) == 1 && sql.Contains(" f" + where + " ORDER BY " + order + " LIMIT @take OFFSET @skip", StringComparison.Ordinal),
            "The page statement keeps the exact filter, order and paging and expands the view once");
        assert(sql.StartsWith("SELECT f.*, count(*) OVER () AS " + FbaInventoryQueries.PageTotalColumn + " FROM ", StringComparison.Ordinal),
            "The filtered count is a window over every kept row, computed before ORDER BY/LIMIT/OFFSET");

        // Window semantics on synthetic rows: every page row carries the full filtered count, whatever the page.
        var filtered = Enumerable.Range(1, 7).Select(i => new Dictionary<string, object?> { ["id"] = i, [FbaInventoryQueries.PageTotalColumn] = 7L }).ToList();
        foreach (var (skip, take) in new[] { (0, 3), (3, 3), (6, 3) })
        {
            var page = filtered.Skip(skip).Take(take).ToList();
            assert(FbaInventoryQueries.PageTotal(page, skip) == filtered.Count,
                $"Page at offset {skip} reports the exact filtered total, never the page size");
        }
        assert(FbaInventoryQueries.PageTotal([], 0) == 0L, "An empty first page proves a zero total");
        assert(FbaInventoryQueries.PageTotal([], 9) is null, "An empty page past the end asks for the separate count instead of guessing");
    }

    private static void AdvertisingOptions(Action<bool, string> assert)
    {
        var sql = AdvertisingQueries.OptionsCampaignSql();
        assert(Count(sql, "FROM mart.reporting_ad_daily") == 1 && sql.Contains("WHERE report_kind='campaign'", StringComparison.Ordinal)
            && !sql.Contains("business_date", StringComparison.Ordinal),
            "Campaign options and collected ad types share one unbounded read of the campaign report history");
        assert(sql.Contains("GROUP BY market_id,campaign_id,campaign_name,portfolio_id,portfolio_name", StringComparison.Ordinal)
            && sql.Contains("GROUP BY ad_type", StringComparison.Ordinal),
            "Each part keeps its former distinct key set");
        var (campaigns, adTypes) = AdvertisingQueries.SplitOptionRows(
        [
            new() { ["part"] = "campaign", ["market_id"] = "DE", ["campaign_id"] = "C1", ["campaign_name"] = "one", ["portfolio_id"] = null, ["portfolio_name"] = null, ["ad_type"] = null },
            new() { ["part"] = "campaign", ["market_id"] = "DE", ["campaign_id"] = "C2", ["campaign_name"] = null, ["portfolio_id"] = "P1", ["portfolio_name"] = "pf", ["ad_type"] = null },
            new() { ["part"] = "adType", ["market_id"] = null, ["campaign_id"] = null, ["campaign_name"] = null, ["portfolio_id"] = null, ["portfolio_name"] = null, ["ad_type"] = "SP" },
            new() { ["part"] = "adType", ["market_id"] = null, ["campaign_id"] = null, ["campaign_name"] = null, ["portfolio_id"] = null, ["portfolio_name"] = null, ["ad_type"] = "SB" },
        ]);
        assert(campaigns.Count == 2 && campaigns.All(r => r.Count == 5 && !r.ContainsKey("ad_type") && !r.ContainsKey("part")),
            "Campaign rows keep the former five-column shape");
        assert(adTypes.Select(r => r.S("ad_type")).SequenceEqual(["SP", "SB"]) && adTypes.All(r => r.Count == 1),
            "Ad type rows keep the former single-column shape");
        var rejected = false;
        try { AdvertisingQueries.SplitOptionRows([new() { ["part"] = "x" }]); }
        catch (InvalidOperationException) { rejected = true; }
        assert(rejected, "An unknown advertising option part fails loudly");
    }
}
