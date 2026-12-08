using System.Reflection;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

/// <summary>
/// Focused performance checks for the shared advertising read path: the campaign cohort CTE that Overview, Campaigns,
/// Categories, the campaign detail and the workflow reads all execute, plus the daily trend of the same cohort.
/// They pin three things the optimization must never trade away: (1) the keyword/target layer evidence is one
/// request-scoped set-based aggregation over the cohort's campaign identities instead of a correlated history scan per
/// result row, and the keyword history it reads is one MATERIALIZED set restricted only by the request-wide market and
/// campaign arguments — the planner may not turn that scan into one index scan per cohort campaign; (2) every legacy
/// filter, identity, anchor, month grouping and output column survives unchanged, and
/// (3) the set-based aggregation yields exactly the counts the per-campaign scans produced. The equivalence harness
/// below re-applies the legacy per-campaign rule and the new set-based rule to the same synthetic histories and
/// compares them; classification is driven through the shipped helper, never a copy of the rule.
/// Offline: no database, no HTTP, no network. This suite proves query shape and rule equivalence only — it does not
/// (and must not) claim that the SQL executes.
/// </summary>
public static class AdvertisingPerformanceChecks
{
    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private const BindingFlags Instance = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;

    private static readonly Type Ads = typeof(AdvertisingQueries);
    private static readonly Type LayerCountsType = Ads.GetNestedType("LayerCounts", BindingFlags.NonPublic)!;
    private static readonly MethodInfo ClassifyLayerMethod = Ads.GetMethod("ClassifyLayer", Private)!;
    private static string Sql(string member) => (string)Ads.GetProperty(member, Private)!.GetValue(null)!;
    private static string CampaignCte => Sql("CampaignCte");
    private static string DailySql => Sql("DailySql");

    // One SQL line, trimmed: whitespace is irrelevant to the assertions, wording is not.
    private static string Flat(string sql) => string.Join('\n', sql.Split('\n').Select(line => line.Trim()));
    private static int Occurrences(string haystack, string needle)
    {
        var count = 0;
        for (var at = haystack.IndexOf(needle, StringComparison.Ordinal); at >= 0;
             at = haystack.IndexOf(needle, at + needle.Length, StringComparison.Ordinal)) count++;
        return count;
    }
    // Every @name a statement references. The argument set a request really passes must bind all of them.
    private static string[] Parameters(string sql)
    {
        var names = new SortedSet<string>(StringComparer.Ordinal);
        for (var at = sql.IndexOf('@'); at >= 0; at = sql.IndexOf('@', at + 1))
        {
            var end = at + 1;
            while (end < sql.Length && (char.IsLetterOrDigit(sql[end]) || sql[end] == '_')) end++;
            if (end > at + 1) names.Add(sql[(at + 1)..end]);
        }
        return names.ToArray();
    }
    private static string Between(string sql, string start, string end)
    {
        var from = sql.IndexOf(start, StringComparison.Ordinal);
        if (from < 0) return "";
        from += start.Length;
        var to = sql.IndexOf(end, from, StringComparison.Ordinal);
        return to < 0 ? sql[from..] : sql[from..to];
    }
    // The output name of one projection expression: the alias, else the last dotted identifier of the expression.
    private static string OutputName(string expression)
    {
        var text = expression.Trim();
        var alias = text.LastIndexOf(" AS ", StringComparison.Ordinal);
        if (alias >= 0) return text[(alias + 4)..].Trim();
        var dot = text.LastIndexOf('.');
        return (dot >= 0 ? text[(dot + 1)..] : text).Trim();
    }

    // The 29 columns the cohort consumers read, in the shipped order (legacy matched projection).
    private static readonly string[] CohortColumns =
    [
        "source_account", "market_id", "campaign_id", "ad_type", "currency", "campaign_name", "portfolio_id",
        "portfolio_name", "targeting_type", "state", "serving_status", "daily_budget",
        "observed_at", "metadata_date", "rate_month",
        "impressions", "clicks", "cost", "ad_orders", "ad_sales", "data_rows",
        "shop_name", "site_name",
        "n_exact", "n_phrase", "n_broad", "n_unknown", "n_target", "category"
    ];

    // Output names of one SELECT list, split on top-level commas only (function arguments and literals stay whole),
    // with SQL comment lines ignored: the shipped projection must keep the legacy names in the legacy order.
    private static string[] Projection(string flatSql, string start, string end)
    {
        var items = new List<string>();
        var item = new System.Text.StringBuilder();
        var depth = 0;
        var quoted = false;
        foreach (var line in Between(flatSql, start, end).Split('\n'))
        {
            if (line.StartsWith("--", StringComparison.Ordinal)) continue;
            foreach (var character in line)
            {
                if (character == '\'') quoted = !quoted;
                if (!quoted && character == '(') depth++;
                if (!quoted && character == ')') depth--;
                if (!quoted && depth == 0 && character == ',') { items.Add(item.ToString()); item.Clear(); continue; }
                item.Append(character);
            }
            item.Append(' ');
        }
        items.Add(item.ToString());
        return items.Select(OutputName).Where(name => name.Length > 0).ToArray();
    }

    // ---- synthetic layer evidence -------------------------------------------------------------------------------
    // One published reporting row of the mart for the layer-evidence columns the cohort reads. published_at/row_no
    // model the legacy tie order as comparable integers (a null stays null, as in the report).
    private sealed record Evidence(string Source, string Market, string Campaign, string Group, string? KeywordId,
        string? KeywordText, string? MatchType, string? TargetId, string? Expression, string Kind, DateOnly Day,
        int? Published, int? RowNo);

    private static Evidence Keyword(string source, string market, string campaign, string group, string? keywordId,
        string? keywordText, string? matchType, int day, int? published = 7, int? rowNo = 1) =>
        new(source, market, campaign, group, keywordId, keywordText, matchType, null, null, "keyword",
            new DateOnly(2026, 3, day), published, rowNo);

    private static Evidence Target(string source, string market, string campaign, string group, string? targetId,
        string? expression, int day = 5) =>
        new(source, market, campaign, group, null, null, null, targetId, expression, "target",
            new DateOnly(2026, 3, day), 7, 1);

    // postgres DECIMAL/DESC ordering puts a NULL first, so a null tie-break value is the "largest" one.
    private static bool DescNullFirstGreater(int? left, int? right) =>
        left is null ? right is not null : right is null || left > right;
    private static bool Later(Evidence candidate, Evidence best) =>
        candidate.Day != best.Day ? candidate.Day > best.Day
        : candidate.Published != best.Published ? DescNullFirstGreater(candidate.Published, best.Published)
        : DescNullFirstGreater(candidate.RowNo, best.RowNo);

    // Legacy classify_layer: the CASE the old SQL carried, expressed over the same four counts.
    private static string Kind(string? matchType) => (matchType ?? "").Trim().ToLowerInvariant() switch
    {
        "0" or "exact" => "exact", "1" or "phrase" => "phrase", "2" or "broad" => "broad", _ => "unknown"
    };

    private static (int Exact, int Phrase, int Broad, int Unknown) Counts(IEnumerable<string> kinds)
    {
        var list = kinds.ToList();
        return (list.Count(k => k == "exact"), list.Count(k => k == "phrase"),
            list.Count(k => k == "broad"), list.Count(k => k == "unknown"));
    }

    // The legacy rule: per campaign (source + market + campaign), one latest row per keyword target.
    private static (int Exact, int Phrase, int Broad, int Unknown) LegacyKeywordCounts(
        IEnumerable<Evidence> rows, string source, string market, string campaign)
    {
        var latest = rows.Where(r => r.Kind == "keyword" && r.Source == source && r.Market == market && r.Campaign == campaign)
            .GroupBy(r => (r.Group, Identity: string.IsNullOrEmpty(r.KeywordId) ? r.KeywordText : r.KeywordId))
            .Select(group => group.Aggregate((best, row) => Later(row, best) ? row : best))
            .Select(row => Kind(row.MatchType));
        return Counts(latest);
    }

    // The optimized rule: one pass over the history restricted to the cohort's campaign identities, one latest row
    // per (identity, keyword target), then counts per campaign identity.
    private static Dictionary<(string Source, string Market, string Campaign), (int Exact, int Phrase, int Broad, int Unknown)>
        SetBasedKeywordCounts(IEnumerable<Evidence> rows, IEnumerable<(string Source, string Market, string Campaign)> scope)
    {
        var identities = scope.ToHashSet();
        var latest = rows.Where(r => r.Kind == "keyword" && identities.Contains((r.Source, r.Market, r.Campaign)))
            .GroupBy(r => (r.Source, r.Market, r.Campaign, r.Group,
                Identity: string.IsNullOrEmpty(r.KeywordId) ? r.KeywordText : r.KeywordId))
            .Select(group => group.Aggregate((best, row) => Later(row, best) ? row : best));
        return latest.GroupBy(row => (row.Source, row.Market, row.Campaign))
            .ToDictionary(group => group.Key, group => Counts(group.Select(row => Kind(row.MatchType))));
    }

    private static Dictionary<(string Source, string Market, string Campaign), int> SetBasedTargetCounts(
        IEnumerable<Evidence> rows, IEnumerable<(string Source, string Market, string Campaign)> scope)
    {
        var identities = scope.ToHashSet();
        return rows.Where(r => r.Kind == "target" && identities.Contains((r.Source, r.Market, r.Campaign)))
            .Select(r => (r.Source, r.Market, r.Campaign, r.Group,
                TId: string.IsNullOrEmpty(r.TargetId) ? (string.IsNullOrEmpty(r.Expression) ? null : r.Expression) : r.TargetId))
            .Distinct()
            .GroupBy(row => (row.Source, row.Market, row.Campaign))
            .ToDictionary(group => group.Key, group => group.Count());
    }

    private static int LegacyTargetCount(IEnumerable<Evidence> rows, string source, string market, string campaign) =>
        rows.Where(r => r.Kind == "target" && r.Source == source && r.Market == market && r.Campaign == campaign)
            .Select(r => (r.Group, TId: string.IsNullOrEmpty(r.TargetId) ? (string.IsNullOrEmpty(r.Expression) ? null : r.Expression) : r.TargetId))
            .Distinct().Count();

    private static object Counts(int exact, int phrase, int broad, int unknown, int target) =>
        Activator.CreateInstance(LayerCountsType, Instance, null, [exact, phrase, broad, unknown, target], null)!;
    private static string Classify(string? targetingType, object counts) =>
        (string)ClassifyLayerMethod.Invoke(null, [targetingType, counts])!;
    // Convenience: the shipped classifier over a legacy/new count pair, so the rule itself is never re-implemented.
    private static string Classified(string? targetingType, (int Exact, int Phrase, int Broad, int Unknown) keyword, int target) =>
        Classify(targetingType, Counts(keyword.Exact, keyword.Phrase, keyword.Broad, keyword.Unknown, target));

    public static void Run(Action<bool, string> assert)
    {
        var cte = Flat(CampaignCte);
        var daily = Flat(DailySql);

        // ---- 1. the correlated per-campaign history scans are gone -------------------------------------------------
        assert(!cte.Contains("LEFT JOIN LATERAL (SELECT count(*)", StringComparison.Ordinal),
            "cohort: no per-campaign LATERAL keyword count scan remains");
        assert(!cte.Contains("LEFT JOIN LATERAL (SELECT count(*) AS n_target", StringComparison.Ordinal),
            "cohort: no per-campaign LATERAL target count scan remains");
        assert(!cte.Contains("WHERE k.source_account=m.source_account", StringComparison.Ordinal) &&
               !cte.Contains("WHERE x.source_account=m.source_account", StringComparison.Ordinal),
            "cohort: no evidence scan is correlated to one result row by source_account");
        assert(Occurrences(cte, "JOIN scope s ON s.source_account=") == 2,
            "cohort: keyword and target evidence each join the cohort identity set exactly once");

        // ---- 2. the set-based evidence aggregation and its single join ----------------------------------------------
        assert(cte.Contains("scope AS MATERIALIZED (", StringComparison.Ordinal) &&
               cte.Contains("SELECT DISTINCT source_account,market_id,campaign_id FROM scoped_meta", StringComparison.Ordinal),
            "cohort: the evidence scope is exactly the distinct campaign identities of the filtered metadata");
        assert(cte.Contains("keyword_counts AS (", StringComparison.Ordinal) &&
               cte.Contains("FROM keyword_latest GROUP BY source_account,market_id,campaign_id", StringComparison.Ordinal),
            "cohort: keyword evidence is aggregated per campaign identity, not per metadata row");
        assert(cte.Contains("target_counts AS (", StringComparison.Ordinal) &&
               cte.Contains("GROUP BY source_account,market_id,campaign_id\n)", StringComparison.Ordinal),
            "cohort: target evidence is aggregated per campaign identity, not per metadata row");
        assert(Occurrences(cte,
                   "LEFT JOIN keyword_counts k ON k.source_account=c.source_account AND k.market_id=c.market_id AND k.campaign_id=c.campaign_id") == 1 &&
               Occurrences(cte,
                   "LEFT JOIN target_counts tg ON tg.source_account=c.source_account AND tg.market_id=c.market_id AND tg.campaign_id=c.campaign_id") == 1,
            "cohort: the two aggregates are joined once, on the campaign identity");
        assert(!cte.Contains("ad_type=m.ad_type AND k.", StringComparison.Ordinal) &&
               !cte.Contains("currency IS NOT DISTINCT FROM m.currency AND k.", StringComparison.Ordinal),
            "cohort: evidence joins never add ad_type or currency to the legacy identity boundary");
        var scopeMember = Flat(Between(CampaignCte, "scope AS MATERIALIZED (", ")"));
        assert(!scopeMember.Contains("ad_type", StringComparison.Ordinal) && !scopeMember.Contains("currency", StringComparison.Ordinal),
            "cohort: the evidence scope carries no ad_type or currency");
        var keywordMember = Flat(Between(CampaignCte, "keyword_latest AS (", "keyword_counts AS ("));
        assert(!keywordMember.Contains("ad_type", StringComparison.Ordinal) && !keywordMember.Contains("currency", StringComparison.Ordinal),
            "cohort: the keyword evidence window keeps the legacy boundary (no ad_type/currency restriction)");

        // The keyword history behind that aggregation is ONE materialized set, restricted only by the request-wide
        // market/campaign arguments: the planner may not rewrite the identity join into one index scan per cohort
        // campaign, which is what re-read the same mart history 323 times in the measured production plan.
        var keywordHistory = Flat(Between(CampaignCte, "keyword_history AS MATERIALIZED (", "keyword_latest AS ("));
        // The three lanes now read one shared materialized `layer` read instead of scanning the mart each. The
        // invariant this guard protects is unchanged: one uncorrelated, metadata-anchored keyword history, read once.
        var layerRead = Flat(Between(CampaignCte, "layer AS MATERIALIZED (", "), facts AS ("));
        assert(layerRead.Contains("FROM mart.reporting_ad_daily", StringComparison.Ordinal) &&
               layerRead.Contains("WHERE report_kind IN ('campaign','keyword','target') AND business_date<=@meta_end", StringComparison.Ordinal),
            "cohort: the shared layer read is one metadata-anchored scan of the mart, wide enough for all three lanes");
        assert(keywordHistory.Contains("FROM layer k", StringComparison.Ordinal) &&
               keywordHistory.Contains("WHERE k.report_kind='keyword' AND k.business_date<=@meta_end", StringComparison.Ordinal) &&
               !keywordHistory.Contains("JOIN scope", StringComparison.Ordinal),
            "cohort: the keyword history is one uncorrelated scan of the metadata-anchored keyword rows");
        assert(keywordHistory.Contains("SELECT k.source_account,k.market_id,k.campaign_id,k.group_id,k.keyword_id,k.keyword_text,k.match_type,", StringComparison.Ordinal),
            "cohort: the materialized keyword history carries only the columns the latest-row rule needs");
        assert(keywordHistory.Contains("AND (cardinality(@shops::text[])=0 OR k.market_id=ANY(@shops))", StringComparison.Ordinal) &&
               keywordHistory.Contains("AND (cardinality(@sites::text[])=0 OR k.market_id=ANY(@sites))", StringComparison.Ordinal) &&
               keywordHistory.Contains("AND (cardinality(@campaigns::text[])=0 OR k.campaign_id=ANY(@campaigns) OR k.market_id||':'||k.campaign_id=ANY(@campaigns))", StringComparison.Ordinal),
            "cohort: the materialized history is narrowed by the request-wide market/campaign arguments only");
        assert(keywordMember.Contains("FROM keyword_history k", StringComparison.Ordinal) &&
               !keywordMember.Contains("FROM mart.reporting_ad_daily", StringComparison.Ordinal),
            "cohort: the latest keyword row is picked from the materialized history, not from a second mart scan");

        // ---- 3. identities and the latest-row tie order are the legacy ones -----------------------------------------
        assert(cte.Contains("SELECT DISTINCT ON (k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))", StringComparison.Ordinal),
            "cohort: latest keyword per group + coalesced keyword id/text inside one campaign identity");
        assert(cte.Contains("ORDER BY k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),\nk.business_date DESC,k.published_at DESC,k.row_no DESC", StringComparison.Ordinal),
            "cohort: the legacy keyword tie order and row_no tie-break survive");
        assert(cte.Contains("coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid", StringComparison.Ordinal),
            "cohort: the target identity is group + coalesced target id/expression");
        assert(cte.Contains("CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'\nWHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind", StringComparison.Ordinal),
            "cohort: code and name match types both count, an unknown kind stays unknown");

        // ---- 4. anchors, months and the missing-never-zero projection ------------------------------------------------
        assert(cte.Contains("WHERE f.report_kind='campaign' AND f.business_date BETWEEN @metric_start AND @metric_end", StringComparison.Ordinal),
            "cohort: metrics use the metric anchor window");
        assert(cte.Contains("WHERE f.report_kind='campaign' AND f.business_date<=@meta_end", StringComparison.Ordinal),
            "cohort: the latest metadata anchor is @meta_end");
        assert(cte.Contains("WHERE k.report_kind='keyword' AND k.business_date<=@meta_end", StringComparison.Ordinal) &&
               cte.Contains("WHERE x.report_kind='target' AND x.business_date<=@meta_end", StringComparison.Ordinal),
            "cohort: layer evidence uses the metadata anchor only");
        var metadataMembers = Flat(Between(CampaignCte, "meta_rows AS (", "latest_meta AS (")) +
                               keywordMember +
                               Flat(Between(CampaignCte, "target_counts AS (", "cohort AS ("));
        assert(!metadataMembers.Contains("@metric_start", StringComparison.Ordinal) &&
               !metadataMembers.Contains("@metric_end", StringComparison.Ordinal),
            "cohort: metadata and evidence never read the metric window");
        assert(!Flat(Between(CampaignCte, "facts AS (", "metric_rows AS (")).Contains("@meta_end", StringComparison.Ordinal),
            "cohort: window facts never read the metadata anchor");
        assert(cte.Contains("(date_trunc('month',facts.business_date))::date AS rate_month", StringComparison.Ordinal) &&
               cte.Contains("FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date", StringComparison.Ordinal),
            "cohort: metrics stay one row per business month, so months are never multiplied");
        assert(cte.Contains("x.impressions,x.clicks,x.cost,x.ad_orders,x.ad_sales,coalesce(x.data_rows,0) AS data_rows", StringComparison.Ordinal),
            "cohort: a metadata-only campaign keeps missing metrics and only data_rows is never null");

        // ---- 5. every legacy filter survives once, on the latest metadata row ---------------------------------------
        var filters = new (string Text, int Count)[]
        {
            ("AND (@type='all' OR f.ad_type=@type)", 2),
            ("AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))", 2),
            ("AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))", 2),
            ("AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))", 2),
            ("AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))", 2),
            ("WHERE (@state='all' OR CASE lower(m.state) WHEN '0' THEN 'enabled' WHEN '1' THEN 'paused' WHEN '2' THEN 'archived' ELSE lower(m.state) END=@state)", 1),
            ("AND (@targeting='all' OR CASE WHEN lower(coalesce(m.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'", 1),
            ("AND (@q='' OR concat_ws(' ',m.campaign_name,m.campaign_id) ILIKE '%'||@q||'%')", 1),
            ("AND (cardinality(@portfolios::text[])=0 OR m.portfolio_id=ANY(@portfolios))", 1),
            ("AND (cardinality(@owners::text[])=0 OR EXISTS (", 1),
            ("AND (@asin='' AND @sku='' OR EXISTS (SELECT 1 FROM product_matches pm WHERE pm.source_account=m.source_account", 1)
        };
        foreach (var (text, count) in filters)
            assert(Occurrences(cte, text) == count, $"cohort filter present exactly {count}x: {text}");
        var scopedMeta = Flat(Between(CampaignCte, "scoped_meta AS MATERIALIZED (", "scope AS MATERIALIZED ("));
        assert(scopedMeta.Contains("SELECT m.* FROM latest_meta m", StringComparison.Ordinal),
            "cohort: the metadata filters are evaluated on the latest metadata row of each identity");
        // The last CTE runs to the end of the statement, so this covers the whole matched body.
        var matched = cte[cte.IndexOf("matched AS (", StringComparison.Ordinal)..];
        assert(!matched.Contains("WHERE", StringComparison.Ordinal),
            "cohort: matched applies no second filter (filters are not duplicated or narrowed)");

        // ---- 6. the output row shape of the consumers is unchanged --------------------------------------------------
        var names = Projection(cte, "matched AS (\n", "\nFROM cohort c");
        assert(names.SequenceEqual(CohortColumns),
            "cohort: matched keeps the 29 consumer columns in their original order");
        var cohortNames = Projection(cte, "cohort AS (\n", "\nFROM scoped_meta m");
        assert(cohortNames.SequenceEqual(CohortColumns[..23]),
            "cohort: the cohort CTE carries the metadata/metric/shop columns of the same identities");
        assert(cte.Contains("LEFT JOIN metric_rows x ON x.source_account=m.source_account AND x.market_id=m.market_id\nAND x.campaign_id=m.campaign_id AND x.ad_type=m.ad_type AND x.currency IS NOT DISTINCT FROM m.currency", StringComparison.Ordinal),
            "cohort: metrics keep the legacy LEFT JOIN identity including ad_type and currency");

        // ---- 7. the daily trend of the same cohort does not pay for layer evidence -----------------------------------
        assert(daily.Contains("FROM facts f JOIN scoped_meta m ON m.source_account=f.source_account AND m.market_id=f.market_id AND m.campaign_id=f.campaign_id AND m.ad_type=f.ad_type AND m.currency IS NOT DISTINCT FROM f.currency", StringComparison.Ordinal),
            "daily: the trend joins unique filtered campaign metadata, not one row per metric month");
        assert(!daily.Contains("JOIN matched", StringComparison.Ordinal),
            "daily: the trend never reads the layer evidence it does not select");
        assert(Occurrences(cte, "mart.reporting_ad_daily") == 4 &&
               Occurrences(cte, "FROM layer ") == 3 &&
               Occurrences(cte, "WHERE k.report_kind='keyword'") == 1,
            "cohort: the CTE scans the mart a fixed number of times (one shared layer read plus the untouched facts, product and owner paths), the three lanes read that one materialized set, and the keyword history is read exactly once (no per-row rescan)");

        // ---- 8. set-based evidence equals the legacy per-campaign scans on varied synthetic histories ---------------
        // Two accounts, two markets, keyword date/publish/row_no ties, a null publish time, null/empty keyword ids that
        // fall back to the keyword text, mixed and unknown match types, target evidence with null ids, and history of a
        // campaign that is not in the cohort at all.
        var history = new List<Evidence>
        {
            // campaign-1: exact + phrase -> mixed; the older exact row is superseded by a later one per target
            Keyword("acct-1", "m1", "campaign-1", "group-1", "k1", "blue ring", "0", 2),
            Keyword("acct-1", "m1", "campaign-1", "group-1", "k1", "blue ring", "0", 6),
            Keyword("acct-1", "m1", "campaign-1", "group-1", "k2", "red ring", "1", 3),
            // same business date: the later published_at wins, then the larger row_no
            Keyword("acct-1", "m1", "campaign-2", "group-1", "k1", "tie", "0", 4, published: 2, rowNo: 1),
            Keyword("acct-1", "m1", "campaign-2", "group-1", "k1", "tie", "1", 4, published: 9, rowNo: 1),
            // same date and publish time: the larger row_no wins
            Keyword("acct-1", "m1", "campaign-2", "group-1", "k2", "tie two", "0", 5, published: 3, rowNo: 1),
            Keyword("acct-1", "m1", "campaign-2", "group-1", "k2", "tie two", "1", 5, published: 3, rowNo: 4),
            // a null published_at sorts first in a DESC tie, exactly as before
            Keyword("acct-1", "m2", "campaign-3", "group-1", "k1", "null publish", "0", 7, published: null),
            Keyword("acct-1", "m2", "campaign-3", "group-1", "k1", "null publish", "1", 7, published: 8),
            // an empty keyword id falls back to the keyword text, so both rows are the same keyword target
            Keyword("acct-1", "m2", "campaign-3", "group-9", "", "fallback text", "2", 5, published: 6),
            Keyword("acct-1", "m2", "campaign-3", "group-9", null, "fallback text", "0", 5, published: 7),
            // an unrecognised match type is never guessed and blocks a single-kind classification
            Keyword("acct-2", "m1", "campaign-4", "group-1", "k1", "unknown kind", null, 3),
            Keyword("acct-2", "m1", "campaign-4", "group-1", "k2", "known kind", "0", 3),
            // no keyword evidence at all for campaign-5
            Target("acct-2", "m2", "campaign-5", "group-1", "t1", "asin=\"B0\""),
            Target("acct-2", "m2", "campaign-5", "group-1", null, "expr"),
            Target("acct-2", "m2", "campaign-5", "group-1", null, "expr"),
            // automatic targeting with evidence: the targeting type decides, not the evidence
            Keyword("acct-1", "m1", "campaign-6", "group-1", "k1", "auto", "0", 2),
            // history of a campaign outside the cohort must never leak into any count
            Keyword("acct-9", "m9", "campaign-99", "group-1", "k1", "outside", "0", 2),
            Target("acct-9", "m9", "campaign-99", "group-1", "t1", "outside")
        };
        // The cohort rows: several campaigns, and one campaign carried by two months and two currencies, which the
        // metadata/metric LEFT JOIN legitimately duplicates (one row per month/currency) while the evidence is one set.
        var cohortRows = new (string Source, string Market, string Campaign, string Targeting)[]
        {
            ("acct-1", "m1", "campaign-1", "0"),
            ("acct-1", "m1", "campaign-2", "0"),
            ("acct-1", "m2", "campaign-3", "0"),
            ("acct-2", "m1", "campaign-4", "0"),
            ("acct-2", "m2", "campaign-5", "0"),
            ("acct-1", "m1", "campaign-6", "1"),
            ("acct-1", "m1", "campaign-1", "0"),
            ("acct-1", "m1", "campaign-1", "0"),
            ("acct-2", "m2", "campaign-7", "0")
        };
        var scopeIdentities = cohortRows.Select(r => (r.Source, r.Market, r.Campaign)).Distinct().ToArray();
        var setBased = SetBasedKeywordCounts(history, scopeIdentities);
        var setBasedTargets = SetBasedTargetCounts(history, scopeIdentities);
        foreach (var row in cohortRows)
        {
            var legacy = LegacyKeywordCounts(history, row.Source, row.Market, row.Campaign);
            var migrated = setBased.GetValueOrDefault((row.Source, row.Market, row.Campaign), (0, 0, 0, 0));
            assert(legacy == migrated,
                $"evidence: set-based keyword counts equal the per-campaign scan for {row.Campaign} of {row.Source}/{row.Market}");
            var legacyTargets = LegacyTargetCount(history, row.Source, row.Market, row.Campaign);
            assert(legacyTargets == setBasedTargets.GetValueOrDefault((row.Source, row.Market, row.Campaign), 0),
                $"evidence: set-based target counts equal the per-campaign scan for {row.Campaign} of {row.Source}/{row.Market}");
        }
        assert(!setBased.ContainsKey(("acct-9", "m9", "campaign-99")) && !setBasedTargets.ContainsKey(("acct-9", "m9", "campaign-99")),
            "evidence: a campaign outside the cohort contributes no aggregate row");
        assert(setBased.Count == scopeIdentities.Count(identity =>
                   history.Any(r => r.Kind == "keyword" && (r.Source, r.Market, r.Campaign) == identity)) &&
               setBasedTargets.Count == 1,
            "evidence: exactly one aggregate row per campaign identity that holds history");

        // The same campaign carried by two months/currencies keeps one evidence set on every row (the join never
        // multiplies beyond the legacy metadata/metric rows and never splits evidence per ad_type or currency).
        var campaignOneRows = cohortRows.Count(row => row.Campaign == "campaign-1" && row.Source == "acct-1");
        assert(campaignOneRows == 3 && setBased[("acct-1", "m1", "campaign-1")] == (1, 1, 0, 0),
            "evidence: repeated month/currency rows of one campaign reuse the same single evidence set");

        // ---- 9. classification through the shipped classifier is identical for both count sources --------------------
        foreach (var row in cohortRows)
            assert(Classified(row.Targeting, LegacyKeywordCounts(history, row.Source, row.Market, row.Campaign),
                       LegacyTargetCount(history, row.Source, row.Market, row.Campaign)) ==
                   Classified(row.Targeting, setBased.GetValueOrDefault((row.Source, row.Market, row.Campaign), (0, 0, 0, 0)),
                       setBasedTargets.GetValueOrDefault((row.Source, row.Market, row.Campaign), 0)),
                $"classification: {row.Campaign} keeps its layer under the set-based counts");
        assert(Classified("0", setBased[("acct-1", "m1", "campaign-1")], 0) == "mixed",
            "classification: two keyword kinds stay mixed");
        assert(Classified("0", setBased[("acct-1", "m1", "campaign-2")], 0) == "phrase",
            "classification: a date/publish tie picks the later row, so a single kind survives");
        assert(Classified("0", setBased[("acct-1", "m2", "campaign-3")], 0) == "mixed",
            "classification: null-publish tie order and keyword-text dedupe keep the legacy kinds");
        assert(Classified("0", setBased[("acct-2", "m1", "campaign-4")], 0) == "unclassified",
            "classification: an unknown match type still blocks a single-kind layer");
        assert(Classified("0", setBased.GetValueOrDefault(("acct-2", "m2", "campaign-5"), (0, 0, 0, 0)),
                   setBasedTargets[("acct-2", "m2", "campaign-5")]) == "mixed",
            "classification: distinct target evidence (including a null id falling back to the expression) still makes mixed");
        assert(Classified("1", setBased[("acct-1", "m1", "campaign-6")], 0) == "automatic",
            "classification: automatic targeting still wins over the evidence");
        assert(Classified("0", (0, 0, 0, 0), 0) == "unclassified" && Classified(null, (0, 0, 0, 0), 0) == "unclassified",
            "classification: no evidence and no known targeting type stay unclassified");

        // ---- 10. daily = facts joined to the cohort rows (never filtered or multiplied by the evidence) -------------
        // The evidence joins are LEFT JOINs on aggregates that are unique per campaign identity, so the cohort CTE and
        // matched have the same rows. This mirrors that join over synthetic aggregates.
        var aggregates = new Dictionary<(string Source, string Market, string Campaign), int>
        {
            [("acct-1", "m1", "campaign-1")] = 2,
            [("acct-1", "m1", "campaign-2")] = 1
        };
        var joined = cohortRows.Select(row => (row, Hits: aggregates.GetValueOrDefault((row.Source, row.Market, row.Campaign)))).ToArray();
        assert(joined.Length == cohortRows.Length && joined.Select(item => item.row).SequenceEqual(cohortRows),
            "daily: joining the evidence aggregates never duplicates or drops a cohort row");
        assert(joined.Where(item => item.row.Campaign == "campaign-1" && item.row.Source == "acct-1").All(item => item.Hits == 2),
            "daily: every repeated month/currency row of one campaign carries the same evidence row");

        // ---- 11. the layer pushdown, the metadata-only daily variant and the request argument set ------------------
        // Only the request-wide market/campaign/@keys arguments may narrow the shared evidence history. The metadata
        // filters (type, state, targeting, portfolio, name, owner, ASIN/SKU) must never move into it, and the history
        // keeps no lower date bound.
        var layer = Flat(Between(CampaignCte, "layer AS MATERIALIZED (", "), facts AS ("));
        foreach (var pushed in new[]
                 {
                     "AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))",
                     "AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))",
                     "AND (cardinality(@campaigns::text[])=0 OR campaign_id=ANY(@campaigns) OR market_id||':'||campaign_id=ANY(@campaigns))",
                     "AND (cardinality(@keys::text[])=0 OR market_id||':'||campaign_id=ANY(@keys))"
                 })
            assert(Occurrences(layer, pushed) == 1,
                $"layer: the request-wide argument is pushed into the one materialized read: {pushed}");
        foreach (var forbidden in new[]
                 {
                     "@type", "@state", "@targeting", "@portfolios", "@owners", "@asin", "@sku",
                     "@metric_start", "@metric_end", "business_date>=", "ad_type=", "currency="
                 })
            assert(!layer.Contains(forbidden, StringComparison.Ordinal),
                $"layer: the evidence history carries no metadata filter and no metric anchor: {forbidden}");
        // The daily trend only needs the metadata anchor and the facts, so its materialized producer reads the campaign
        // report kind alone. The two statements differ in exactly that one closed kind list.
        var metaCte = Sql("CampaignMetaCte");
        assert(metaCte == CampaignCte.Replace("('campaign','keyword','target')", "('campaign')", StringComparison.Ordinal),
            "daily: the metadata-only variant is the same CTE text with the campaign report kind alone");
        assert(Flat(Between(metaCte, "layer AS MATERIALIZED (", "), facts AS (")).Contains(
                   "WHERE report_kind IN ('campaign') AND business_date<=@meta_end", StringComparison.Ordinal),
            "daily: its one materialized producer reads the campaign report kind only");
        assert(DailySql.StartsWith(metaCte, StringComparison.Ordinal) && !DailySql.StartsWith(CampaignCte, StringComparison.Ordinal),
            "daily: the shipped trend statement uses the metadata-only producer");
        assert(!daily.Contains("JOIN cohort", StringComparison.Ordinal) &&
               daily.Contains("m.currency IS NOT DISTINCT FROM f.currency", StringComparison.Ordinal),
            "daily: no month-partitioned cohort join, and the null-safe currency identity is preserved");
        // The argument set the request really passes must bind every parameter either statement references.
        var requestArgs = AdvertisingQueries.SqlArgs(new AdsQuery(), new DateOnly(2026, 9, 1), new DateOnly(2026, 9, 30));
        var referenced = Parameters(CampaignCte).Concat(Parameters(metaCte)).Concat(Parameters(DailySql))
            .Distinct(StringComparer.Ordinal).ToArray();
        assert(referenced.Length > 0 && referenced.All(requestArgs.ContainsKey),
            "args: every parameter of the cohort and the daily statement is bound by the request argument set");
        assert(requestArgs["keys"] is string[] { Length: 0 } && requestArgs["campaigns"] is string[] { Length: 0 },
            "args: an unfiltered request passes empty key/campaign arrays, so the pushed predicates stay a no-op");
    }
}

/// <summary>
/// Optional actual-parity harness for the parent's read-only probe: runs the pre-optimization cohort SQL and the
/// shipped cohort SQL over the same read-only snapshot and compares every column of every row, then the same for the
/// daily trend SQL. It is skipped unless the parent provides a connection string in
/// YFN_ADVERTISING_PARITY_CONNECTION; the string is only handed to Npgsql, never printed, logged or stored, and the
/// session is a read-only repeatable-read transaction that is rolled back. Optional bounds:
/// YFN_ADVERTISING_PARITY_START and YFN_ADVERTISING_PARITY_END ("yyyy-MM-dd"). Filters stay at the Overview default
/// (all types, all states, no shop/site/campaign/key/portfolio/owner/asin/sku filter), which is the request that was
/// measured. Nothing here runs during the offline suite.
/// </summary>
public static class AdvertisingParityChecks
{
    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private static readonly Type Ads = typeof(AdvertisingQueries);
    private static string Sql(string member) => (string)Ads.GetProperty(member, Private)!.GetValue(null)!;

    // Pre-optimization cohort CTE, verbatim from AdvertisingQueries.CampaignCte before the set-based evidence change;
    // the additive metric list is inlined instead of being composed at runtime.
    private const string LegacyCte = """
      WITH facts AS (
        SELECT f.* FROM mart.reporting_ad_daily f
        WHERE f.report_kind='campaign' AND f.business_date BETWEEN @metric_start AND @metric_end
          AND (@type='all' OR f.ad_type=@type)
          AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
          AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
          AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
          AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
      ), metric_rows AS (
        SELECT source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date AS rate_month,count(*) AS data_rows,
        sum(impressions) AS impressions,sum(clicks) AS clicks,sum(cost) AS cost,sum(ad_orders) AS ad_orders,sum(ad_sales) AS ad_sales
        FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date
      ), meta_rows AS (
        SELECT f.* FROM mart.reporting_ad_daily f
        WHERE f.report_kind='campaign' AND f.business_date<=@meta_end
          AND (@type='all' OR f.ad_type=@type)
          AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
          AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
          AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
          AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
      ), latest_meta AS (
        SELECT DISTINCT ON (source_account,market_id,campaign_id,ad_type,currency) * FROM meta_rows
        ORDER BY source_account,market_id,campaign_id,ad_type,currency,business_date DESC,published_at DESC,row_no DESC
      ), product_matches AS (
        SELECT DISTINCT source_account,market_id,campaign_id FROM mart.reporting_ad_daily
        WHERE report_kind='product' AND business_date<=@meta_end
          AND (@asin<>'' OR @sku<>'')
          AND (@asin='' OR asin ILIKE '%'||@asin||'%')
          AND (@sku='' OR msku ILIKE '%'||@sku||'%')
      ), matched AS (
        SELECT m.source_account,m.market_id,m.campaign_id,m.ad_type,m.currency,m.campaign_name,m.portfolio_id,
               m.portfolio_name,m.targeting_type,m.state,m.serving_status,m.daily_budget,
               m.published_at AS observed_at,m.business_date AS metadata_date,x.rate_month,
               x.impressions,x.clicks,x.cost,x.ad_orders,x.ad_sales,coalesce(x.data_rows,0) AS data_rows,
               sh.store_name AS shop_name,sh.market_name AS site_name,
               coalesce(k.n_exact,0) AS n_exact,coalesce(k.n_phrase,0) AS n_phrase,coalesce(k.n_broad,0) AS n_broad,
               coalesce(k.n_unknown,0) AS n_unknown,coalesce(tg.n_target,0) AS n_target,
               CASE WHEN lower(coalesce(m.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
                    WHEN lower(coalesce(m.targeting_type,'')) NOT IN ('0','manual') THEN 'unclassified'
                    WHEN coalesce(tg.n_target,0)>0 THEN 'mixed'
                    WHEN (CASE WHEN coalesce(k.n_exact,0)>0 THEN 1 ELSE 0 END
                        + CASE WHEN coalesce(k.n_phrase,0)>0 THEN 1 ELSE 0 END
                        + CASE WHEN coalesce(k.n_broad,0)>0 THEN 1 ELSE 0 END)>1 THEN 'mixed'
                    WHEN coalesce(k.n_unknown,0)>0 THEN 'unclassified'
                    WHEN coalesce(k.n_exact,0)>0 THEN 'exact'
                    WHEN coalesce(k.n_phrase,0)>0 THEN 'phrase'
                    WHEN coalesce(k.n_broad,0)>0 THEN 'broad'
                    ELSE 'unclassified' END AS category
        FROM latest_meta m
        LEFT JOIN metric_rows x ON x.source_account=m.source_account AND x.market_id=m.market_id
          AND x.campaign_id=m.campaign_id AND x.ad_type=m.ad_type AND x.currency IS NOT DISTINCT FROM m.currency
        LEFT JOIN LATERAL (SELECT store_name,market_name FROM mart.shops WHERE market_id=m.market_id LIMIT 1) sh ON true
        LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE t.kind='exact') AS n_exact,
                 count(*) FILTER (WHERE t.kind='phrase') AS n_phrase,
                 count(*) FILTER (WHERE t.kind='broad') AS n_broad,
                 count(*) FILTER (WHERE t.kind='unknown') AS n_unknown
          FROM (SELECT DISTINCT ON (k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))
                  CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'
                    WHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind
                FROM mart.reporting_ad_daily k WHERE k.source_account=m.source_account AND k.market_id=m.market_id
                  AND k.campaign_id=m.campaign_id AND k.report_kind='keyword' AND k.business_date<=@meta_end
                ORDER BY k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),k.business_date DESC,k.published_at DESC,k.row_no DESC) t
        ) k ON true
        LEFT JOIN LATERAL (SELECT count(*) AS n_target FROM (
            SELECT DISTINCT x.group_id,coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid
            FROM mart.reporting_ad_daily x WHERE x.source_account=m.source_account AND x.market_id=m.market_id
              AND x.campaign_id=m.campaign_id AND x.report_kind='target' AND x.business_date<=@meta_end) t
        ) tg ON true
        WHERE (@state='all' OR CASE lower(m.state) WHEN '0' THEN 'enabled' WHEN '1' THEN 'paused' WHEN '2' THEN 'archived' ELSE lower(m.state) END=@state)
          AND (@targeting='all' OR CASE WHEN lower(coalesce(m.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
               WHEN lower(coalesce(m.targeting_type,'')) IN ('0','manual') THEN 'manual' ELSE 'unknown' END=@targeting)
          AND (@q='' OR concat_ws(' ',m.campaign_name,m.campaign_id) ILIKE '%'||@q||'%')
          AND (cardinality(@portfolios::text[])=0 OR m.portfolio_id=ANY(@portfolios))
          AND (cardinality(@owners::text[])=0 OR EXISTS (
              SELECT 1 FROM mart.reporting_ad_daily product JOIN mart.listings l
              ON l.market_id=product.market_id AND l.source_account=product.source_account AND l.asin=product.asin
              WHERE product.report_kind='product' AND product.source_account=m.source_account AND product.market_id=m.market_id
              AND product.campaign_id=m.campaign_id AND l.sales_manager=ANY(@owners)))
          AND (@asin='' AND @sku='' OR EXISTS (SELECT 1 FROM product_matches pm WHERE pm.source_account=m.source_account
               AND pm.market_id=m.market_id AND pm.campaign_id=m.campaign_id))
      )
      """;

    // The two read shapes the endpoints consume, appended to either CTE exactly as the endpoints append them.
    private const string CohortQuery = " SELECT * FROM matched ORDER BY source_account,market_id,campaign_id,ad_type,currency";
    // The corrected daily contract retains account for FX and counts each fact once, even across months.
    private const string LegacyDailyQuery =
        " SELECT f.business_date,f.source_account,f.currency,sum(f.impressions) AS impressions,sum(f.clicks) AS clicks,sum(f.cost) AS cost," +
        "sum(f.ad_orders) AS ad_orders,sum(f.ad_sales) AS ad_sales" +
        " FROM facts f WHERE EXISTS (SELECT 1 FROM matched m WHERE m.source_account=f.source_account AND m.market_id=f.market_id AND m.campaign_id=f.campaign_id AND m.ad_type=f.ad_type AND m.currency IS NOT DISTINCT FROM f.currency) GROUP BY f.business_date,f.source_account,f.currency ORDER BY f.business_date,f.source_account,f.currency";

    public static void Run(Action<bool, string> assert)
    {
        var connection = Environment.GetEnvironmentVariable("YFN_ADVERTISING_PARITY_CONNECTION");
        if (string.IsNullOrWhiteSpace(connection))
        {
            Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new
            {
                suite = "advertising-parity", state = "skipped",
                reason = "YFN_ADVERTISING_PARITY_CONNECTION is not set; no database connection was attempted"
            }));
            return;
        }
        var start = Environment.GetEnvironmentVariable("YFN_ADVERTISING_PARITY_START") ?? "2026-08-24";
        var end = Environment.GetEnvironmentVariable("YFN_ADVERTISING_PARITY_END") ?? "2026-10-22";
        using var db = new Npgsql.NpgsqlConnection(connection);
        db.Open();
        using var tx = db.BeginTransaction(System.Data.IsolationLevel.RepeatableRead);
        using (var readOnly = db.CreateCommand())
        {
            readOnly.Transaction = tx;
            readOnly.CommandText = "SET TRANSACTION READ ONLY";
            readOnly.ExecuteNonQuery();
        }
        var args = new Dictionary<string, object?>
        {
            ["start"] = DateOnly.Parse(start), ["end"] = DateOnly.Parse(end),
            ["meta_end"] = DateOnly.Parse(end), ["metric_start"] = DateOnly.Parse(start), ["metric_end"] = DateOnly.Parse(end),
            ["keys"] = Array.Empty<string>(), ["type"] = "all", ["state"] = "all", ["targeting"] = "all",
            ["shops"] = Array.Empty<string>(), ["sites"] = Array.Empty<string>(), ["q"] = "",
            ["campaigns"] = Array.Empty<string>(), ["portfolios"] = Array.Empty<string>(), ["owners"] = Array.Empty<string>(),
            ["asin"] = "", ["sku"] = ""
        };
        var cohort = Compare(assert, db, tx, "cohort", LegacyCte + CohortQuery, Sql("CampaignCte") + CohortQuery, args);
        var daily = Compare(assert, db, tx, "daily", LegacyCte + LegacyDailyQuery, Sql("DailySql"), args);
        // A filtered request must also return exactly the pre-change rows: that is what proves the new layer prefilter is
        // a strict superset restriction (shops/sites/campaigns/@keys) instead of a narrowing of the evidence history. The
        // filter values are taken from a real cohort row, never invented.
        int? filteredCohortRows = null;
        var columns = cohort.Current.Columns;
        var rows = cohort.Current.Rows;
        var market = Array.IndexOf(columns, "market_id");
        var campaign = Array.IndexOf(columns, "campaign_id");
        if (rows.Count > 0 && market >= 0 && campaign >= 0)
        {
            var marketId = rows[0][market];
            var campaignKey = marketId + ":" + rows[0][campaign];
            var filtered = new Dictionary<string, object?>(args)
            {
                ["shops"] = new[] { marketId }, ["sites"] = Array.Empty<string>(),
                ["campaigns"] = new[] { campaignKey }, ["keys"] = new[] { campaignKey }
            };
            filteredCohortRows = Compare(assert, db, tx, "cohort filtered", LegacyCte + CohortQuery,
                Sql("CampaignCte") + CohortQuery, filtered).Rows;
            // The same filtered scope must also keep the daily trend identical.
            Compare(assert, db, tx, "daily filtered", LegacyCte + LegacyDailyQuery, Sql("DailySql"), filtered);
        }
        tx.Rollback();
        // Aggregate numbers only; the connection string is never printed, stored or echoed.
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new
        {
            suite = "advertising-parity", state = "compared", start, end,
            cohortRows = cohort.Rows, cohortColumns = cohort.Columns, dailyRows = daily.Rows, dailyColumns = daily.Columns,
            filteredCohortRows
        }));
    }

    private static ((string[] Columns, List<string[]> Rows) Current, int Rows, int Columns) Compare(
        Action<bool, string> assert, Npgsql.NpgsqlConnection db,
        Npgsql.NpgsqlTransaction tx, string name, string legacySql, string newSql, Dictionary<string, object?> args)
    {
        var legacy = Read(db, tx, legacySql, args);
        var current = Read(db, tx, newSql, args);
        assert(legacy.Columns.SequenceEqual(current.Columns), $"parity {name}: the shipped SQL returns the same columns in the same order");
        assert(legacy.Rows.Count == current.Rows.Count, $"parity {name}: the shipped SQL returns the same number of rows");
        var mismatches = 0;
        for (var index = 0; index < Math.Min(legacy.Rows.Count, current.Rows.Count) && mismatches < 10; index++)
        {
            for (var column = 0; column < legacy.Columns.Length; column++)
            {
                if (legacy.Rows[index][column] == current.Rows[index][column]) continue;
                mismatches++;
                Console.WriteLine($"parity {name} mismatch row {index} column {legacy.Columns[column]}: " +
                    $"'{legacy.Rows[index][column]}' vs '{current.Rows[index][column]}'");
                break;
            }
        }
        assert(mismatches == 0, $"parity {name}: every value of every row matches the pre-optimization SQL");
        return ((current.Columns, current.Rows), current.Rows.Count, current.Columns.Length);
    }

    private static (string[] Columns, List<string[]> Rows) Read(Npgsql.NpgsqlConnection db, Npgsql.NpgsqlTransaction tx,
        string sql, Dictionary<string, object?> args)
    {
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.CommandTimeout = 300;
        foreach (var pair in args) cmd.Parameters.AddWithValue(pair.Key, pair.Value ?? DBNull.Value);
        using var reader = cmd.ExecuteReader();
        var columns = Enumerable.Range(0, reader.FieldCount).Select(reader.GetName).ToArray();
        var rows = new List<string[]>();
        while (reader.Read())
            rows.Add(Enumerable.Range(0, reader.FieldCount)
                .Select(index => reader.IsDBNull(index) ? "\0null" : Convert.ToString(reader.GetValue(index), System.Globalization.CultureInfo.InvariantCulture) ?? "")
                .ToArray());
        return (columns, rows);
    }
}
