namespace Yfn.Workbench.Api.Modules;

// Pure same-word aggregation, delivery-block and figure helpers for advertising search terms.
// Legacy evidence: reference/legacy/backend/search_terms.py (aggregate_key, build_spellings, group_entries,
// cost_order, total, change_figures), reference/legacy/backend/keyword_global.py (word_key, presence) and
// reference/legacy/backend/delivery.py (BLOCKED). Everything here is deterministic, database free and side-effect
// free, so the word-multiset identity and the delivery precedence can be asserted offline.
//
// Word identity is a MULTISET of normalized words: the same words with the same repeated counts match whatever the
// word order, and nothing else does (no synonymy, no stemming). Every original spelling and every ad-group member of
// an aggregate is preserved. A row without any query word is never merged with another row.

public sealed record TermSourceRecord(
    string Source, string? GroupId, string? GroupName, string? TargetId, string? TargetText, string? MatchType,
    string? Query, decimal? Impressions, decimal? Clicks, decimal? Cost, decimal? AdSales, decimal? AdOrders,
    DateOnly? MetadataDate);

public sealed record TermGroupMember(string? GroupId, string? GroupName, int RecordCount,
    decimal? Impressions, decimal? Clicks, decimal? Cost, decimal? AdSales, decimal? AdOrders);

public sealed record TermSpelling(string Query, int RecordCount, decimal? Impressions, decimal? Clicks, decimal? Cost,
    decimal? AdSales, decimal? AdOrders, TermGroupMember[] Groups);

public sealed record TermTargetMember(string Source, string SourceFamily, string? TargetId, string? Text,
    string? MatchType, string MatchKind);

public sealed record TermAggregate(string Key, string DisplayQuery, string[] NormalizedWords, TermSpelling[] Spellings,
    TermGroupMember[] Groups, TermTargetMember[] Targets, string[] Sources, string[] MatchKinds, string MatchKind,
    int MemberCount, decimal? Impressions, decimal? Clicks, decimal? Cost, decimal? AdSales, decimal? AdOrders);

public static class TermAggregates
{
    // Prefix of a key that no real word multiset can produce: a normalized word key never starts with a space.
    public const string MissingPrefix = " missing:";

    // Ordinary normalization only: trim, collapse whitespace runs, case-fold. Nothing else.
    public static string NormalizeText(string? value) =>
        string.Join(' ', (value ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).ToLowerInvariant();

    public static string[] Words(string? value) => NormalizeText(value).Split(' ', StringSplitOptions.RemoveEmptyEntries);

    // Sorted word multiset. Words never contain whitespace, so distinct multisets always differ.
    public static string WordKey(string? value) => string.Join(' ', Words(value).OrderBy(w => w, StringComparer.Ordinal));

    public static string AggregateKey(string? query, string fallbackIdentity)
    {
        var words = Words(query);
        return words.Length == 0 ? MissingPrefix + fallbackIdentity : string.Join(' ', words.OrderBy(w => w, StringComparer.Ordinal));
    }

    public static string SourceFamily(string? source) => source is "keyword" or "search_keyword" ? "keyword" : "productTarget";

    // Keyword match types are recorded as codes or as names; anything else is unknown and is never guessed.
    public static string MatchKind(string? matchType) => (matchType ?? "").Trim().ToLowerInvariant() switch
    {
        "0" or "exact" => "exact",
        "1" or "phrase" => "phrase",
        "2" or "broad" => "broad",
        _ => "unknown"
    };
    // One distinct kind stays itself; several different kinds are mixed; none is unknown.
    public static string CombinedKind(IEnumerable<string?> kinds)
    {
        var distinct = kinds.Where(k => !string.IsNullOrEmpty(k)).Select(k => k!).Distinct(StringComparer.Ordinal).ToArray();
        return distinct.Length == 1 ? distinct[0] : distinct.Length > 1 ? "mixed" : "unknown";
    }
    public static readonly string[] PresenceKinds = ["broad", "phrase", "exact"];

    // Legacy total(): sum of the KNOWN values, null only when no value is known (never a silent zero).
    public static decimal? Sum(IEnumerable<decimal?> values)
    {
        decimal sum = 0m;
        var known = false;
        foreach (var value in values)
        {
            if (value is null) continue;
            sum += value.Value;
            known = true;
        }
        return known ? sum : null;
    }

    public static TermAggregate[] Build(IEnumerable<TermSourceRecord> records, Func<TermSourceRecord, string> identity)
    {
        var buckets = new Dictionary<string, List<TermSourceRecord>>(StringComparer.Ordinal);
        foreach (var record in records)
        {
            var key = AggregateKey(record.Query, identity(record));
            if (!buckets.TryGetValue(key, out var list)) { list = []; buckets[key] = list; }
            list.Add(record);
        }
        return buckets.Select(pair => BuildOne(pair.Key, pair.Value)).ToArray();
    }

    private static TermAggregate BuildOne(string key, List<TermSourceRecord> records)
    {
        var spellings = Spellings(records);
        var groups = GroupMembers(records);
        var targets = records.Select(record => new TermTargetMember(record.Source, SourceFamily(record.Source),
                record.TargetId, record.TargetText, record.MatchType, MatchKind(record.MatchType)))
            .OrderBy(t => t.Source, StringComparer.Ordinal).ThenBy(t => t.Text ?? "", StringComparer.Ordinal)
            .ThenBy(t => t.TargetId ?? "", StringComparer.Ordinal).ToArray();
        var kinds = records.Select(record => MatchKind(record.MatchType)).ToArray();
        return new TermAggregate(key, spellings.Length > 0 ? spellings[0].Query : "", Words(records[0].Query),
            spellings, groups, targets,
            records.Select(record => record.Source).Distinct(StringComparer.Ordinal).OrderBy(s => s, StringComparer.Ordinal).ToArray(),
            kinds.Distinct(StringComparer.Ordinal).OrderBy(k => k, StringComparer.Ordinal).ToArray(),
            CombinedKind(kinds), records.Count,
            Sum(records.Select(r => r.Impressions)), Sum(records.Select(r => r.Clicks)), Sum(records.Select(r => r.Cost)),
            Sum(records.Select(r => r.AdSales)), Sum(records.Select(r => r.AdOrders)));
    }

    // One spelling per distinct normalized word sequence; its display query is the highest-spend original text.
    public static TermSpelling[] Spellings(IEnumerable<TermSourceRecord> records)
    {
        var buckets = new Dictionary<string, List<TermSourceRecord>>(StringComparer.Ordinal);
        foreach (var record in records)
        {
            var normalized = NormalizeText(record.Query);
            if (normalized.Length == 0) continue;
            if (!buckets.TryGetValue(normalized, out var list)) { list = []; buckets[normalized] = list; }
            list.Add(record);
        }
        return buckets.Values
            .Select(items => new TermSpelling(BestText(items), items.Count, Sum(items.Select(r => r.Impressions)),
                Sum(items.Select(r => r.Clicks)), Sum(items.Select(r => r.Cost)), Sum(items.Select(r => r.AdSales)),
                Sum(items.Select(r => r.AdOrders)), GroupMembers(items)))
            .OrderBy(s => s.Cost is null ? 1 : 0).ThenByDescending(s => s.Cost ?? 0m)
            .ThenBy(s => s.Query, StringComparer.Ordinal)
            .ToArray();
    }

    // Ad-group membership of one aggregate. A group without an ID is never merged into an ID'd group; its name is
    // the latest recorded name (by metadata date), matching the legacy latest_value behaviour.
    public static TermGroupMember[] GroupMembers(IEnumerable<TermSourceRecord> records)
    {
        var buckets = new Dictionary<string, List<TermSourceRecord>>(StringComparer.Ordinal);
        foreach (var record in records)
        {
            var key = string.IsNullOrEmpty(record.GroupId) ? "\u0001name\u0001" + (record.GroupName ?? "") : "\u0001id\u0001" + record.GroupId;
            if (!buckets.TryGetValue(key, out var list)) { list = []; buckets[key] = list; }
            list.Add(record);
        }
        return buckets.Values.Select(items =>
        {
            var latest = items.OrderByDescending(r => r.MetadataDate ?? DateOnly.MinValue).First();
            return new TermGroupMember(items[0].GroupId, latest.GroupName, items.Count, Sum(items.Select(r => r.Impressions)),
                Sum(items.Select(r => r.Clicks)), Sum(items.Select(r => r.Cost)), Sum(items.Select(r => r.AdSales)),
                Sum(items.Select(r => r.AdOrders)));
        })
        .OrderBy(g => g.Cost is null ? 1 : 0).ThenByDescending(g => g.Cost ?? 0m)
        .ThenBy(g => g.GroupId ?? g.GroupName ?? "", StringComparer.Ordinal)
        .ToArray();
    }

    private static string BestText(List<TermSourceRecord> records) =>
        records.OrderBy(r => r.Cost is null ? 1 : 0).ThenByDescending(r => r.Cost ?? 0m)
            .ThenBy(r => r.Query ?? "", StringComparer.Ordinal).First().Query ?? "";

    // ---- Delivery precedence (reference/legacy/backend/delivery.py) ----

    // Explicit parent stops override a child's LIVE signal. Only recorded codes are used; nothing is inferred from a
    // missing value, and an unknown code never becomes "enabled".
    public static readonly IReadOnlyDictionary<string, (string State, string Reason)> Blocked =
        new Dictionary<string, (string, string)>(StringComparer.Ordinal)
        {
            ["CAMPAIGN_PAUSED"] = ("paused", "Campaign paused"),
            ["CAMPAIGN_ARCHIVED"] = ("archived", "Campaign archived"),
            ["AD_GROUP_PAUSED"] = ("paused", "Ad group paused"),
            ["TARGETING_CLAUSE_PAUSED"] = ("paused", "Keyword paused")
        };

    // Paused/archived when the campaign snapshot says so or when a recorded serving status is an explicit stop.
    // Everything else (including a missing campaign snapshot) is not a stop, so it keeps the record in the
    // confirmed-active population as "unknown" and never as "enabled".
    public static string? DeliveryBlock(string? campaignState, string? campaignServingStatus, string? childServingStatus)
    {
        var state = (campaignState ?? "").Trim();
        if (state == "1") return "paused";
        if (state == "2") return "archived";
        foreach (var code in new[] { campaignServingStatus, childServingStatus })
            if (code is not null && Blocked.TryGetValue(code.Trim(), out var blocked)) return blocked.State;
        return null;
    }

    // Confirmed active: the campaign snapshot is enabled and the child record itself reports a live serving status.
    public static bool ConfirmedEnabled(string? campaignState, string? campaignServingStatus, string? childServingStatus,
        string liveStatus)
    {
        if (DeliveryBlock(campaignState, campaignServingStatus, childServingStatus) is not null) return false;
        return (campaignState ?? "").Trim() == "0" &&
               (campaignServingStatus ?? "").Trim() == "CAMPAIGN_STATUS_ENABLED" &&
               (childServingStatus ?? "").Trim() == liveStatus;
    }

    // ---- Figure differences (reference/legacy/backend/search_terms.py change_figures) ----

    public static readonly string[] AdditiveFigures = ["cost", "impressions", "clicks", "adOrders", "adSales"];
    public static readonly string[] RatioFigures = ["ctr", "cvr", "acos", "cpc", "cpa", "roiOrRoas"];

    // after - before for each additive figure; a ratio figure is the difference of the two ratios, recomputed from
    // their own operands. Nothing is filled in when either side is unknown.
    public static Dictionary<string, decimal?> ChangeFigures(IReadOnlyDictionary<string, decimal?> before,
        IReadOnlyDictionary<string, decimal?> after)
    {
        var result = new Dictionary<string, decimal?>(StringComparer.Ordinal);
        foreach (var key in AdditiveFigures)
            result[key] = Difference(before.GetValueOrDefault(key), after.GetValueOrDefault(key));
        foreach (var key in RatioFigures)
            result[key] = Difference(before.GetValueOrDefault(key), after.GetValueOrDefault(key));
        return result;
    }
    public static decimal? Difference(decimal? before, decimal? after) =>
        before is null || after is null ? null : after.Value - before.Value;
}
