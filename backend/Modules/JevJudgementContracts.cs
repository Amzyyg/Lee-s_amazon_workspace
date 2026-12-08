using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// JEV search-term judgement: two INDEPENDENT screening columns over the currently published search-term mart.
//
// Everything in this file is pure (no database, no network, no clock): the evidence windows, the exact-text identity,
// the aggregation of native-currency facts, the coverage classification and the cache fingerprint. The endpoint module
// only reads published rows and the provider transport only speaks the two configured JEV routes.
//
// This is not a chat model and not a profitability calculator: the semantic column is a relevance screening based only
// on documented product titles, the data column is a screening label over four measured windows. Neither column is a
// confirmed profit/loss, a bid change, a negative keyword or a launch decision.
public sealed record JevWindow(string Id, DateOnly Start, DateOnly End);

public sealed record JevCoverageState(string State, int ExpectedDays, int CoveredDays, IReadOnlyList<string> MissingDates);

// One measured window of ONE exact original spelling. The metrics are native-currency sums of the associated groups;
// ratios are computed from those summed operands. RowCount is the number of published daily rows that were usable.
// CurrencyUnknown is a missing/blank currency on at least one row, CurrencyMixed is two or more distinct known codes.
// Either one makes every money value and every money-derived ratio unknown; counts stay valid. MoneyKnown is derived
// so callers never have to remember the rule.
public sealed record JevWindowMetrics(string State, IReadOnlyDictionary<string, decimal?> Metrics, string? Currency,
    bool CurrencyMixed, bool CurrencyUnknown, int RowCount)
{
    public bool MoneyKnown => !CurrencyMixed && !CurrencyUnknown;
}

public static class JevJudgement
{
    public const int MaxTermsPerRequest = 10;
    public const int MaxTermLength = 500;
    public const string SemanticKind = "semantic";
    public const string DataKind = "data";
    public const string PromptVersion = "jev-search-term-judgement-v2";
    public const string DefaultTimeZone = "Asia/Shanghai";

    public static readonly string[] SemanticLabels = ["relevant", "irrelevant", "uncertain"];
    public static readonly string[] DataLabels = ["conversionSupported", "wasteRisk", "mixed", "insufficientEvidence"];

    // The JEV-only evidence windows: the currently applied page range plus complete-day rolling 7/30/60. Rolling
    // windows end two days before the Asia/Shanghai anchor (the existing reporting convention), NOT at the selected
    // end date: the user explicitly chose this anchoring. Existing selected/d7/d14/d30 table comparison is untouched.
    public static readonly (string Id, int Days)[] RollingWindows = [("d7", 7), ("d30", 30), ("d60", 60)];

    public static IReadOnlyList<string> Labels(string kind) => kind == SemanticKind ? SemanticLabels : DataLabels;

    // The trim-only identity of a search term, shared by NormalizeTerms, SameTerm, the published population and the
    // evidence SQL. The characters are listed explicitly (the char.IsWhiteSpace set string.Trim() removes) so the same
    // set can be bound to PostgreSQL btrim(text, characters): the SQL filter then trims exactly what .NET trims here,
    // including tab/newline, and no wider or narrower claim is made. Case, internal whitespace and word order are never
    // normalized; the first occurrence wins so one request never contains the same exact spelling twice.
    public static readonly char[] TermTrimChars =
    [
        '\u0009', '\u000A', '\u000B', '\u000C', '\u000D', '\u0020', '\u0085', '\u00A0', '\u1680',
        '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009',
        '\u200A', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000',
    ];

    // The same set as one string, for the btrim(search_term, ...) character set of the evidence query.
    public static string TermTrimText { get; } = new(TermTrimChars);

    public static string TrimTerm(string? value) => (value ?? "").Trim(TermTrimChars);

    public static (string[]? Terms, string? Code, string? Reason) NormalizeTerms(IEnumerable<string?>? terms)
    {
        var list = terms?.ToList() ?? [];
        if (list.Count == 0) return (null, "invalidTerms", "必须提供 1 到 10 个原始搜索词。");
        if (list.Count > MaxTermsPerRequest)
            return (null, "tooManyTerms", $"单次最多判断 {MaxTermsPerRequest} 个原始搜索词。");
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var normalized = new List<string>(list.Count);
        foreach (var raw in list)
        {
            var text = TrimTerm(raw);
            if (text.Length == 0) return (null, "invalidTerms", "搜索词不能为空。");
            if (text.Length > MaxTermLength)
                return (null, "termTooLong", $"单个搜索词最多 {MaxTermLength} 个字符。");
            if (seen.Add(text)) normalized.Add(text);
        }
        return (normalized.ToArray(), null, null);
    }

    public static IReadOnlyList<JevWindow> Windows(DateOnly selectedStart, DateOnly selectedEnd, DateOnly anchorToday)
    {
        var windows = new List<JevWindow>(4) { new("selected", selectedStart, selectedEnd) };
        foreach (var (id, days) in RollingWindows)
        {
            var (start, end) = AdvertisingTermQueries.CompleteDayWindow(anchorToday, days);
            windows.Add(new JevWindow(id, start, end));
        }
        return windows;
    }

    // The expected coverage interface codes are the ones belonging to the campaign's own ad type. A single-ad-type
    // SP market is therefore not permanently "partial" because SB search-term collection is absent, and an SB campaign
    // is not judged against the SP codes.
    public static string[] SearchTermInterfaceCodes(string? adType) => adType switch
    {
        "SP" => ["052", "053"],
        "SB" => ["050"],
        _ => [],
    };

    public static bool SameTerm(string? published, string term) =>
        string.Equals(TrimTerm(published), term, StringComparison.Ordinal);

    // A day is covered only when every code expected for this ad type was projected for it. `complete` keeps its
    // existing meaning, `partial` lists the real missing dates and `unavailable` means nothing was published at all.
    // Rows are restricted to the relevant interface codes and the requested date range here as well, so a row of
    // another code, another day or another source can never make a window look complete.
    public static JevCoverageState Coverage(IEnumerable<Dictionary<string, object?>> rows, IReadOnlyList<string> codes,
        DateOnly start, DateOnly end)
    {
        var expected = codes.ToHashSet(StringComparer.Ordinal);
        var complete = new HashSet<(string Code, DateOnly Day)>();
        foreach (var row in rows)
        {
            if (row["projected_at"] is null) continue;
            if (row.S("interface_code") is not { Length: > 0 } code || !expected.Contains(code)) continue;
            if (row["business_date"] is not DateOnly day || day < start || day > end) continue;
            complete.Add((code, day));
        }
        var days = Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(start.AddDays).ToArray();
        var missing = codes.Count == 0
            ? days.Select(day => day.ToString("yyyy-MM-dd")).ToArray()
            : days.Where(day => codes.Any(code => !complete.Contains((code, day))))
                .Select(day => day.ToString("yyyy-MM-dd")).ToArray();
        var state = codes.Count == 0 || complete.Count == 0 ? "unavailable"
            : missing.Length == 0 ? "complete" : "partial";
        return new JevCoverageState(state, days.Length, days.Length - missing.Length, missing);
    }

    // The projection warnings the collector actually recorded for the relevant codes and days. They are shown to the
    // user and stated to the model instead of inventing completeness; an empty list means no recorded warning.
    public static string[] ProjectionWarnings(IEnumerable<Dictionary<string, object?>> rows, IReadOnlyList<string> codes,
        DateOnly start, DateOnly end)
    {
        var expected = codes.ToHashSet(StringComparer.Ordinal);
        var warnings = new List<string>();
        foreach (var row in rows)
        {
            if (row.S("interface_code") is not { Length: > 0 } code || !expected.Contains(code)) continue;
            if (row["business_date"] is not DateOnly day || day < start || day > end) continue;
            if (row.TryGetValue("warnings", out var value) && value is string[] recorded)
                foreach (var warning in recorded)
                {
                    var text = (warning ?? "").Trim();
                    if (text.Length > 0 && !warnings.Contains(text, StringComparer.Ordinal)) warnings.Add(text);
                }
        }
        return warnings.ToArray();
    }

    // Native-currency aggregation of ONE exact spelling over the associated (campaign, group) pairs. Rows of groups
    // that are not associated with the chosen ASIN are excluded by the caller before this call, so a search-term total
    // is never divided, copied or allocated across ASINs.
    //
    // Native-currency aggregation of ONE exact spelling over the associated (campaign, group) pairs. Rows of groups
    // that are not associated with the chosen ASIN are excluded by the caller before this call, so a search-term total
    // is never divided, copied or allocated across ASINs.
    //
    // Money: two or more currencies in one window cannot be added, and a row with a missing/blank currency makes the
    // money unknown even when every other row has the same known code. Counts stay usable, every monetary value and
    // every money-derived ratio becomes unknown (null) and the explicit flag states why. A missing operand keeps its
    // value unknown instead of turning it into zero; a published zero stays zero.
    public static JevWindowMetrics Aggregate(IEnumerable<Dictionary<string, object?>> termRows)
    {
        var rows = termRows.ToList();
        if (rows.Count == 0)
            return new JevWindowMetrics("noRecord",
                new[] { "impressions", "clicks", "cost", "adOrders", "adSales", "ctr", "cvr", "acos", "cpc", "roas" }
                    .ToDictionary(key => key, _ => (decimal?)null, StringComparer.Ordinal), null, false, false, 0);
        var rawCurrencies = rows.Select(row => (row.S("currency") ?? "").Trim()).ToArray();
        var known = rawCurrencies.Where(code => code.Length > 0).Distinct(StringComparer.Ordinal).ToArray();
        var currencyUnknown = rawCurrencies.Any(code => code.Length == 0);
        var mixed = known.Length > 1;
        var moneyKnown = !currencyUnknown && !mixed;
        var currency = known.Length == 1 && !currencyUnknown ? known[0] : null;

        decimal? Sum(string column)
        {
            if (rows.Any(row => row.N(column) is null)) return null;
            return rows.Sum(row => row.N(column)!.Value);
        }

        var impressions = Sum("impressions");
        var clicks = Sum("clicks");
        var orders = Sum("ad_orders");
        var cost = moneyKnown ? Sum("cost") : null;
        var sales = moneyKnown ? Sum("ad_sales") : null;
        var metrics = new Dictionary<string, decimal?>(StringComparer.Ordinal)
        {
            ["impressions"] = impressions,
            ["clicks"] = clicks,
            ["cost"] = cost,
            ["adOrders"] = orders,
            ["adSales"] = sales,
            ["ctr"] = ReportingContracts.Ratio(clicks, impressions),
            ["cvr"] = ReportingContracts.Ratio(orders, clicks),
            ["acos"] = ReportingContracts.Ratio(cost, sales),
            ["cpc"] = ReportingContracts.Ratio(cost, clicks),
            ["roas"] = ReportingContracts.Ratio(sales, cost),
        };
        return new JevWindowMetrics("present", metrics, currency, mixed, currencyUnknown, rows.Count);
    }

    // Product membership per ad group, deduplicated BEFORE any join: duplicate product rows (or the same ASIN repeated as
    // child listings) never multiply a search-term metric. Only campaigns inside the resolved scope are considered, and a
    // group with two or more ASINs stays ONE mixed group. A product row without a group id is NOT a membership key: it
    // cannot be associated with a search-term group and the caller counts it as unknown instead.
    public static Dictionary<(string Campaign, string? Group), HashSet<string>> GroupAsins(
        IEnumerable<(string Campaign, string? Group, string Asin)> products, IEnumerable<string> campaigns)
    {
        var scope = campaigns.ToHashSet(StringComparer.Ordinal);
        var groups = new Dictionary<(string Campaign, string? Group), HashSet<string>>();
        foreach (var (campaign, group, asin) in products)
        {
            if (!scope.Contains(campaign)) continue;
            var normalizedGroup = (group ?? "").Trim();
            if (normalizedGroup.Length == 0) continue;
            var normalized = AdvertisingTermQueries.NormalizeAsin(asin);
            if (normalized.Length == 0) continue;
            var key = (campaign, (string?)normalizedGroup);
            if (!groups.TryGetValue(key, out var asins))
            {
                asins = new HashSet<string>(StringComparer.Ordinal);
                groups[key] = asins;
            }
            asins.Add(normalized);
        }
        return groups;
    }

    // The group membership of the chosen ASIN. Because GroupAsins never stores a blank group key, a null/blank search
    // term group can never become an association key here either.
    public static HashSet<(string Campaign, string? Group)> AssociatedGroups(
        IReadOnlyDictionary<(string Campaign, string? Group), HashSet<string>> groupAsins, string selectedAsin)
    {
        var asin = AdvertisingTermQueries.NormalizeAsin(selectedAsin);
        var associated = new HashSet<(string Campaign, string? Group)>();
        foreach (var pair in groupAsins)
        {
            var group = (pair.Key.Group ?? "").Trim();
            if (group.Length == 0) continue;
            if (asin.Length > 0 && pair.Value.Contains(asin)) associated.Add((pair.Key.Campaign, group));
        }
        return associated;
    }

    // Product evidence is filtered to the exact report source identity BEFORE choices, related campaigns or group
    // membership are derived. A row of another source account, market or ad type is never re-labelled with the selected
    // identity: that would silently associate another account's product with this campaign's search terms.
    public static ProductAsinEvidence[] ScopedProductEvidence(IEnumerable<ProductAsinEvidence> rows,
        string sourceAccount, string marketId, string adType) =>
        rows.Where(row => string.Equals(row.SourceAccount, sourceAccount, StringComparison.Ordinal) &&
                          string.Equals(row.MarketId, marketId, StringComparison.Ordinal) &&
                          string.Equals(row.AdType, adType, StringComparison.Ordinal)).ToArray();

    // The single authoritative report source of a scope. An empty identity (blank source account or blank ad type) is
    // rejected exactly like a conflicting one: it is never ignored, defaulted or taken from the first row.
    public static (string SourceAccount, string AdType, string? Reason) ResolveSourceIdentity(
        IEnumerable<(string? SourceAccount, string? AdType)> rows)
    {
        var pairs = rows.Select(row => ((row.SourceAccount ?? "").Trim(), (row.AdType ?? "").Trim())).ToArray();
        if (pairs.Length == 0) return ("", "", "missing");
        if (pairs.Any(pair => pair.Item1.Length == 0 || pair.Item2.Length == 0)) return ("", "", "missing");
        var distinct = pairs.Distinct().ToArray();
        return distinct.Length == 1 ? (distinct[0].Item1, distinct[0].Item2, null) : ("", "", "ambiguous");
    }

    // A cell is `uncovered` when its window was not completely projected, `noRecord` only when a covered window really
    // has no published row for this spelling ("the source reports activity rows only"), never a fabricated zero.
    public static string WindowState(JevCoverageState coverage, JevWindowMetrics metrics) =>
        coverage.State != "complete" ? "uncovered" : metrics.State;

    public static bool HasUsableTitle(IEnumerable<string?> titles) =>
        titles.Any(title => !string.IsNullOrWhiteSpace(title));

    public static bool HasUsableWindow(IEnumerable<JevWindowMetrics> metrics) => metrics.Any(window => window.RowCount > 0);

    // Stable question names inside one request: q0..q9, aligned with the request's distinct spellings.
    public static string QuestionKey(int index) => "q" + index.ToString(CultureInfo.InvariantCulture);

    public static string Fingerprint(string canonicalJson) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonicalJson))).ToLowerInvariant();

    public static string CanonicalJson(object payload) => System.Text.Json.JsonSerializer.Serialize(payload);
}
