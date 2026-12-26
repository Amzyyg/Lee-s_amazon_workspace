using System.Data;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.ReportingContracts;

namespace Yfn.Workbench.Api.Modules;

public static class AdvertisingQueries
{
    private static readonly string[] Additive = ["impressions", "clicks", "cost", "ad_orders", "ad_sales"];
    // Only these two scale with a conversion; impressions, clicks and orders are counts.
    private static readonly string[] AdMoney = ["cost", "ad_sales"];
    public static void MapAdvertisingQueries(this WebApplication app)
    {
        app.MapGet("/api/ads/options", Options);
        app.MapPost("/api/ads/campaigns/query", Campaigns);
        app.MapPost("/api/ads/overview/query", Overview);
        app.MapPost("/api/ads/categories/query", Categories);
        app.MapPost("/api/ads/categories/{category}/campaigns/query", CategoryCampaigns);
    }
    // One request-wide conversion context. Campaign metrics arrive as per-business-month partial sums (so a
    // monthly rate can be applied to its own month); Merge puts them back into one row per identity, scaling
    // only money fields. A campaign budget is one record observed on metadata_date, not a monthly flow, so it
    // is converted at that month. With original mode nothing is scaled and rows merge by plain addition, which
    // is exactly the single-level aggregation these endpoints used before.
    internal sealed class AdCurrency
    {
        public string Requested { get; private init; } = "original";
        public string Applied { get; private set; } = "original";
        public ConversionTracker? Tracker { get; private set; }
        private RateBook? book;
        private bool converted;
        // Rows fetched after the book was created (a previous-period page snapshot, whose budget metadata can be
        // months older than the metric window) need their own months loaded too. Without this the budget converts
        // to unknown and the response reports the missing month even though the rate row exists.
        public async Task Extend(WorkbenchDbContext db, IEnumerable<Dictionary<string, object?>> rows, CancellationToken ct)
        {
            if (!converted || book is null) return;
            var list = rows.ToList();
            var months = Months(list);
            if (months.Count == 0) return;
            var loaded = await Currency.Load(db, list.Select(row => row.S("source_account")), months, ct);
            book.Adopt(loaded);
        }
        public static async Task<AdCurrency> Create(WorkbenchDbContext db, string requested,
            IEnumerable<Dictionary<string, object?>> rows, IEnumerable<Dictionary<string, object?>>? extra, CancellationToken ct)
        {
            var self = new AdCurrency { Requested = requested };
            if (requested == "original") return self;
            var all = rows.Concat(extra ?? []).ToList();
            // Rows differ in shape: a campaign cohort row carries rate_month, while a summary or budget snapshot row
            // may carry only metadata_date, and a merged campaign row carries no month at all. Each key is read
            // null-safely because an absent key is not an error: it just means that row contributes no month.
            var months = Months(all);
            if (months.Count == 0) return self;
            var loaded = await Currency.Load(db, all.Select(r => r.S("source_account")), months, ct);
            if (loaded.Count == 0) return self;
            self.book = loaded; self.Applied = requested; self.Tracker = new ConversionTracker(); self.converted = true;
            return self;
        }
        // The months a set of rows can be converted at. A row without any of these keys contributes nothing, which is
        // why this must never use the dictionary indexer: a cohort or summary row legitimately has no business_date.
        internal static List<DateOnly> Months(IEnumerable<Dictionary<string, object?>> rows) =>
            rows.SelectMany(r => new[]
                {
                    r.GetValueOrDefault("rate_month") as DateOnly?,
                    r.GetValueOrDefault("metadata_date") as DateOnly?,
                    r.GetValueOrDefault("business_date") as DateOnly?
                })
                .Where(month => month is not null).Select(month => month!.Value).Distinct().OrderBy(month => month).ToList();
        public bool Converted => converted;
        // A snapshot field (a keyword or target bid) is not a flow: it is the value published by one record, so it is
        // converted at that record's month, never at a flow month, and never left as a source-currency number under
        // the applied currency. An unknown month or currency makes it unknown instead.
        public void ConvertSnapshot(Dictionary<string, object?> row, params string[] fields)
        {
            if (!converted) return;
            var month = SnapshotMonth(row);
            foreach (var field in fields)
            {
                if (row.N(field) is not { } value) continue;
                var scale = month is null ? null : Factor(row, month);
                row[field] = scale is null ? null : value * scale.Value;
            }
        }
        private static DateOnly? SnapshotMonth(Dictionary<string, object?> row) =>
            (row.GetValueOrDefault("metadata_date") as DateOnly?)
            ?? (row.GetValueOrDefault("business_date") as DateOnly?)
            ?? (row.GetValueOrDefault("rate_month") as DateOnly?);
        // The record that published the newest snapshot of an identity: the only one whose bid is current.
        private static Dictionary<string, object?>? LatestSnapshot(IEnumerable<Dictionary<string, object?>> rows) =>
            rows.Where(row => SnapshotMonth(row) is not null)
                .OrderByDescending(row => SnapshotMonth(row)!.Value).FirstOrDefault();
        public decimal? Factor(Dictionary<string, object?> row, DateOnly? month = null)
        {
            if (!converted || book is null || Tracker is null) return 1m;
            var at = month ?? (row.GetValueOrDefault("rate_month") as DateOnly?) ?? (row.GetValueOrDefault("metadata_date") as DateOnly?) ?? (row.GetValueOrDefault("business_date") as DateOnly?);
            return at is null ? null : Currency.Factor(book, row.S("source_account"), row.S("currency"), at.Value, Applied, Tracker);
        }
        public List<Dictionary<string, object?>> Merge(IEnumerable<Dictionary<string, object?>> rows)
        {
            var result = new List<Dictionary<string, object?>>();
            var list = rows.ToList();
            if (list.Count == 0) return result;
            var byDate = list[0].ContainsKey("business_date");
            foreach (var group in list.GroupBy(r => GroupKey(r, converted, byDate)))
            {
                var item = group.ToArray();
                var acc = new Dictionary<string, object?>(item[0], StringComparer.Ordinal);
                foreach (var field in Additive)
                {
                    var money = converted && AdMoney.Contains(field);
                    decimal? sum = 0m;
                    foreach (var row in item)
                    {
                        var value = row.N(field); var scale = money ? Factor(row) : 1m;
                        if (value is null || (money && scale is null)) { sum = null; break; }
                        sum += money ? value.Value * scale!.Value : value.Value;
                    }
                    acc[field] = sum;
                }
                acc["data_rows"] = item.Aggregate(0m, (total, row) => total + (row.N("data_rows") ?? 0m));
                if (acc.ContainsKey("daily_budget") && converted)
                {
                    var budget = item[0].N("daily_budget");
                    var scale = Factor(item[0], item[0].GetValueOrDefault("metadata_date") as DateOnly?);
                    acc["daily_budget"] = budget is null || scale is null ? null : budget.Value * scale.Value;
                }
                // The bid belongs to the newest published snapshot, so it is taken from that record rather than from
                // whichever month happened to come first, then converted at that record's month.
                if (acc.ContainsKey("bid") && LatestSnapshot(item) is { } newest) acc["bid"] = newest.N("bid");
                acc["rate_month"] = null;
                if (converted) acc["currency"] = Applied;
                ConvertSnapshot(acc, "bid");
                result.Add(acc);
            }
            return result;
        }
        // Same rule as Merge, for a row shape the campaign endpoints do not own (detail, subset, terms). The
        // caller passes the identity columns; money is scaled per business month, counts pass through, and the
        // descriptive fields that describe a range keep their range (first_seen min, last_seen and observed_at max).
        public List<Dictionary<string, object?>> MergeBy(IEnumerable<Dictionary<string, object?>> rows, params string[] keyFields)
        {
            var result = new List<Dictionary<string, object?>>();
            var list = rows.ToList();
            if (list.Count == 0) return result;
            var keys = keyFields.Length > 0 ? keyFields : new[] { "source_account", "market_id", "campaign_id", "ad_type" };
            foreach (var group in list.GroupBy(row => string.Join('|', keys.Select(field => row.S(field) ?? "")
                .Concat(converted ? Array.Empty<string>() : new[] { row.S("currency") ?? "" }))))
            {
                var item = group.ToArray();
                var acc = new Dictionary<string, object?>(item[0], StringComparer.Ordinal);
                foreach (var field in Additive)
                {
                    var money = converted && AdMoney.Contains(field);
                    decimal? sum = 0m;
                    foreach (var row in item)
                    {
                        var value = row.N(field); var scale = money ? Factor(row) : 1m;
                        if (value is null || (money && scale is null)) { sum = null; break; }
                        sum += money ? value.Value * scale!.Value : value.Value;
                    }
                    acc[field] = sum;
                }
                if (acc.ContainsKey("data_rows")) acc["data_rows"] = item.Aggregate(0m, (total, row) => total + (row.N("data_rows") ?? 0m));
                // A range described by two dates stays a range: the earliest first sight and the latest last sight.
                if (acc.ContainsKey("first_seen")) acc["first_seen"] = item.Select(row => row["first_seen"] as DateOnly?).Min();
                if (acc.ContainsKey("last_seen")) acc["last_seen"] = item.Select(row => row["last_seen"] as DateOnly?).Max();
                if (acc.ContainsKey("observed_at")) acc["observed_at"] = item.Select(row => row.GetValueOrDefault("observed_at") as DateTime?).Max();
                if (acc.ContainsKey("bid") && LatestSnapshot(item) is { } newest) acc["bid"] = newest.N("bid");
                acc["rate_month"] = null;
                if (converted) acc["currency"] = Applied;
                ConvertSnapshot(acc, "bid");
                result.Add(acc);
            }
            return result;
        }
        // Converts the money fields of each row in place, using that row's own business month. The row count never
        // changes, so endpoints whose meaning depends on counting records (term aggregates, window comparisons)
        // keep their counts exactly; sums, ratios, totals and sorts are then computed from converted operands.
        public List<Dictionary<string, object?>> Scale(IEnumerable<Dictionary<string, object?>> rows)
        {
            var list = rows.ToList();
            if (!converted) return list;
            foreach (var row in list)
            {
                foreach (var field in AdMoney)
                {
                    if (!row.ContainsKey(field) || row.N(field) is not { } value) continue;
                    var scale = Factor(row);
                    row[field] = scale is null ? null : value * scale.Value;
                }
                // A bid on a flow row is still a snapshot value, so it uses its own record month.
                ConvertSnapshot(row, "bid");
                row["currency"] = Applied;
            }
            return list;
        }
        // Some endpoints aggregate their money in SQL per identity (keyword rows, search-term rows) and return one
        // row per identity, so scaling the whole row would need the monthly detail that the aggregate hides. Those
        // rows carry a `money_by_month` array of { rate_month, <money fields> } partial sums; this converts each
        // part with the rate of its own month and writes the converted total back onto the same row. Row count,
        // counts and every other field stay exactly as the aggregation produced them.
        public List<Dictionary<string, object?>> ScaleParts(IEnumerable<Dictionary<string, object?>> rows, string partsKey, params string[] fields)
        {
            var list = rows.ToList();
            if (!converted) return list;
            foreach (var row in list)
            {
                // Unreadable or missing parts are not "nothing to convert": the money becomes unknown instead of
                // silently keeping a source-currency value under a converted label.
                var parts = Parts(row, partsKey);
                if (parts.Count == 0)
                {
                    // The aggregate produced money this code cannot read (unexpected shape, unparsable value):
                    // reporting zero would invent a number, so every converted field becomes unknown.
                    foreach (var field in fields) row[field] = null;
                    ConvertSnapshot(row, "bid");
                    row.Remove(partsKey);
                    row["currency"] = Applied;
                    continue;
                }
                foreach (var field in fields)
                {
                    if (row.N(field) is null) continue;
                    decimal? total = 0m;
                    foreach (var piece in parts)
                    {
                        if (piece.N(field) is not { } value) continue;
                        var scale = Factor(row, piece.GetValueOrDefault("rate_month") as DateOnly?);
                        if (scale is null) total = null;
                        else if (total is not null) total += value * scale.Value;
                    }
                    row[field] = total;
                }
                ConvertSnapshot(row, "bid");
                row.Remove(partsKey);
                row["currency"] = Applied;
            }
            return list;
        }
        // The months a parts array mentions, so the rate book can be loaded before converting.
        public static IEnumerable<DateOnly> PartMonths(IEnumerable<Dictionary<string, object?>> rows, string partsKey) =>
            rows.SelectMany(row => Parts(row, partsKey))
                .Select(piece => piece["rate_month"] as DateOnly?).Where(month => month is not null)
                .Select(month => month!.Value);
        // Npgsql hands jsonb over as text, so the array is parsed here; a value this cannot read yields no parts,
        // which makes ScaleParts mark the money unknown rather than leaving it unconverted.
        private static List<Dictionary<string, object?>> Parts(Dictionary<string, object?> row, string partsKey)
        {
            if (!row.TryGetValue(partsKey, out var raw) || raw is null) return [];
            if (raw is IEnumerable<Dictionary<string, object?>> objects) return objects.ToList();
            if (raw is not string json) return [];
            try
            {
                using var document = System.Text.Json.JsonDocument.Parse(json);
                if (document.RootElement.ValueKind != System.Text.Json.JsonValueKind.Array) return [];
                var parts = new List<Dictionary<string, object?>>();
                foreach (var element in document.RootElement.EnumerateArray())
                {
                    if (element.ValueKind != System.Text.Json.JsonValueKind.Object) continue;
                    var piece = new Dictionary<string, object?>(StringComparer.Ordinal);
                    foreach (var property in element.EnumerateObject())
                        piece[property.Name] = property.Value.ValueKind switch
                        {
                            System.Text.Json.JsonValueKind.Null => null,
                            System.Text.Json.JsonValueKind.Number => property.Value.GetDecimal(),
                            // The month arrives as a date; parse it so Factor can look it up.
                            System.Text.Json.JsonValueKind.String when property.Name == "rate_month" =>
                                DateOnly.TryParse(property.Value.GetString(), out var month) ? month : null,
                            _ => (object?)property.Value.ToString()
                        };
                    parts.Add(piece);
                }
                return parts;
            }
            catch (System.Text.Json.JsonException)
            {
                return [];
            }
        }
        private static string GroupKey(Dictionary<string, object?> row, bool byTarget, bool byDate) =>
            string.Join('|', (byDate ? new[] { "business_date" } : Array.Empty<string>())
                .Concat(new[] { "source_account", "market_id", "campaign_id", "ad_type" })
                .Concat(byTarget ? Array.Empty<string>() : new[] { "currency" }).Select(field => row.S(field) ?? ""));
    }
    internal static Dictionary<string, object?> Args(AdsQuery q, DateOnly start, DateOnly end) => new()
    {
        ["start"] = start, ["end"] = end,
        // Legacy campaign_query separates the LATEST METADATA anchor from the summed metric window.
        ["meta_end"] = end, ["metric_start"] = start, ["metric_end"] = end,
        // Exact campaign keys ("marketId:campaignId") used by the previous-period snapshot of one page.
        ["keys"] = Array.Empty<string>(),
        ["type"] = q.AdType, ["state"] = q.CampaignState,
        ["targeting"] = q.TargetingMode, ["shops"] = q.ShopIds, ["sites"] = q.SiteIds,
        ["q"] = q.CampaignText, ["campaigns"] = q.CampaignIds, ["portfolios"] = q.PortfolioIds, ["owners"] = q.OwnerIds,
        ["asin"] = q.AsinText, ["sku"] = q.SkuText
    };
    internal static string AdSum(string column) => $"sum({column}) AS {column}";
    // Legacy campaign_query: the cohort is the LATEST campaign metadata on or before the selected end date (name,
    // portfolio, state, targeting, ASIN/SKU and owner filters applied once on that metadata), LEFT JOINed to metrics
    // aggregated separately over @metric_start..@metric_end. A campaign with metadata but no facts in the window keeps
    // its identity and leaves every figure missing (never zero); budgets come from the metadata row, counted once.
    // Keyword and target layer evidence is ONE request-scoped, set-based aggregation over the campaign identities of
    // this cohort (the old evidence boundary is exactly source_account + market_id + campaign_id, never ad_type or
    // currency) instead of a correlated history scan per result row; the same identity and tie rules pick each latest
    // keyword row, so the counts are the ones the per-campaign scans produced, joined once. The keyword history that
    // feeds that aggregation is MATERIALIZED and restricted only by the request-wide market/campaign arguments, because
    // the planner otherwise rewrites the identity join into one index scan per cohort campaign and re-reads it 323 times.
    // cohort keeps the metadata/metric projection alone so the daily trend of the same cohort never pays for layer
    // evidence it does not read; matched adds that evidence on top of it without filtering or multiplying a row.
    // The report kinds the one shared materialized producer must hold. The full cohort derives its keyword and target
    // evidence from it; the daily trend reads only the metadata anchor and the window facts, so it needs the campaign
    // kind alone and must not pay for the two evidence lanes.
    private static readonly string[] LayerKinds = ["campaign", "keyword", "target"];
    private static readonly string[] MetaLayerKinds = ["campaign"];
    // Extraction seam: the exact statements and the parameter set of one advertising request, so a bounded read-only
    // parity/plan comparison can run the shipped SQL next to the pre-change variant without re-deriving either.
    public static string CohortSqlText => CampaignCte;
    public static string DailySqlText => DailySql;
    public static Dictionary<string, object?> SqlArgs(AdsQuery q, DateOnly start, DateOnly end) => Args(q, start, end);
    internal static string CampaignCte => CampaignCteFor(LayerKinds);
    // The daily trend's variant: identical CTE text, but the single materialized producer behind it reads the campaign
    // report kind only. That statement never references the keyword/target lanes, and an unreferenced CTE is not
    // executed, so this removes work and cannot change a row.
    private static string CampaignMetaCte => CampaignCteFor(MetaLayerKinds);
    private static string CampaignCteFor(IReadOnlyList<string> kinds) => LayerCte(kinds) + CampaignCteBody;
    // The closed, internal kind set is written into the SQL as quoted literals; no client value reaches this text.
    private static string KindList(IReadOnlyList<string> kinds) => "'" + string.Join("','", kinds) + "'";
    private static string LayerCte(IReadOnlyList<string> kinds) => $$"""
      WITH layer AS MATERIALIZED (
        -- ONE read of the published mart for every layer this statement derives from it. The mart resolves the
        -- published pointer through current_batch/reporting_batch, so each separate scan re-reads far more rows
        -- than it keeps and repeats that pointer join: measured on the default list request, campaign scanned
        -- 323k rows for 30.5k kept, keyword 726k for 66k, target 203k for 13.6k, and the pointer joins ran three
        -- times. Reading the three report kinds once and letting each consumer keep its own exact predicates
        -- removes two of those scans and two of those pointer joins. The prefilter below is the UNION of what the
        -- consumers need: the layer kinds and business_date<=@meta_end, restricted further by exactly the request-wide
        -- market/campaign/@keys arguments that every consumer already applies or joins on (meta_rows applies all four,
        -- keyword_history the market/campaign ones, and target_counts is join-filtered by the scope derived from
        -- meta_rows), so it stays a strict superset: no consumer row set, ordering key, filter or count can change.
        -- The ad type, currency, state, targeting, portfolio, name, owner and ASIN/SKU metadata filters deliberately
        -- stay OUT of this evidence history, and there is no lower date bound on it.
        -- facts stays on the mart because it reads the narrow metric window through its own index path and needs the
        -- metric columns this row shape omits.
        SELECT report_kind,source_account,market_id,campaign_id,ad_type,currency,business_date,published_at,row_no,
               campaign_name,portfolio_id,portfolio_name,targeting_type,state,serving_status,daily_budget,
               group_id,keyword_id,keyword_text,match_type,target_id,expression
        FROM mart.reporting_ad_daily
        WHERE report_kind IN ({{KindList(kinds)}}) AND business_date<=@meta_end
          AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))
          AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
          AND (cardinality(@campaigns::text[])=0 OR campaign_id=ANY(@campaigns) OR market_id||':'||campaign_id=ANY(@campaigns))
          AND (cardinality(@keys::text[])=0 OR market_id||':'||campaign_id=ANY(@keys))
      )
      """;
    private static readonly string CampaignCteBody = """
      , facts AS (
        SELECT f.* FROM mart.reporting_ad_daily f
        WHERE f.report_kind='campaign' AND f.business_date BETWEEN @metric_start AND @metric_end
          AND (@type='all' OR f.ad_type=@type)
          AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
          AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
          AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
          AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
      ), metric_rows AS (
        SELECT source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date AS rate_month,count(*) AS data_rows,
      """ + "\n" + string.Join(',', Additive.Select(AdSum)) + "\n" + """
        FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date
      ), meta_rows AS (
        SELECT f.* FROM layer f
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
        -- Legacy asin/sku filters: a distinct campaign key set, never a multiplying join on daily rows.
        SELECT DISTINCT source_account,market_id,campaign_id FROM mart.reporting_ad_daily
        WHERE report_kind='product' AND business_date<=@meta_end
          AND (@asin<>'' OR @sku<>'')
          AND (@asin='' OR asin ILIKE '%'||@asin||'%')
          AND (@sku='' OR msku ILIKE '%'||@sku||'%')
      ), scoped_meta AS MATERIALIZED (
        -- The legacy metadata filters, evaluated once on the latest metadata row of each identity. They only read that
        -- row (and independent evidence tables), and the LEFT JOINs below neither filter nor multiply, so applying them
        -- here before the layer evidence shrinks the evidence scope without changing the cohort.
        SELECT m.* FROM latest_meta m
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
      ), scope AS MATERIALIZED (
        -- The campaign identities the evidence is aggregated for: exactly the legacy evidence boundary.
        SELECT DISTINCT source_account,market_id,campaign_id FROM scoped_meta
      ), keyword_history AS MATERIALIZED (
        -- The keyword history of the coarse request scope, read ONCE as a materialized set of only the columns the
        -- latest-row rule needs. Without this fence the planner rewrites the exact identity join below into one index
        -- scan per cohort campaign (323 loops x ~922 raw rows, 3.7 s, on the measured production plan), re-reading the
        -- same mart history for every campaign. The market/campaign restrictions here are the request-wide arguments
        -- that meta_rows already applies to the metadata anchor, never the per-row scope, so this is one uncorrelated
        -- scan whose rows the exact identity join narrows: the prefilter cannot change a count.
        SELECT k.source_account,k.market_id,k.campaign_id,k.group_id,k.keyword_id,k.keyword_text,k.match_type,
               k.business_date,k.published_at,k.row_no
        FROM layer k
        WHERE k.report_kind='keyword' AND k.business_date<=@meta_end
          AND (cardinality(@shops::text[])=0 OR k.market_id=ANY(@shops))
          AND (cardinality(@sites::text[])=0 OR k.market_id=ANY(@sites))
          AND (cardinality(@campaigns::text[])=0 OR k.campaign_id=ANY(@campaigns) OR k.market_id||':'||k.campaign_id=ANY(@campaigns))
      ), keyword_latest AS (
        -- One latest row per cohort campaign and keyword target (group + keyword id/text); codes 0/1/2 and their names
        -- both count, and an unrecognised match type is never guessed.
        SELECT DISTINCT ON (k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))
               k.source_account,k.market_id,k.campaign_id,
               CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'
                 WHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind
        FROM keyword_history k
        JOIN scope s ON s.source_account=k.source_account AND s.market_id=k.market_id AND s.campaign_id=k.campaign_id
        ORDER BY k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),
                 k.business_date DESC,k.published_at DESC,k.row_no DESC
      ), keyword_counts AS (
        SELECT source_account,market_id,campaign_id,
               count(*) FILTER (WHERE kind='exact') AS n_exact,count(*) FILTER (WHERE kind='phrase') AS n_phrase,
               count(*) FILTER (WHERE kind='broad') AS n_broad,count(*) FILTER (WHERE kind='unknown') AS n_unknown
        FROM keyword_latest GROUP BY source_account,market_id,campaign_id
      ), target_counts AS (
        -- One row per distinct target identity (group + coalesced target id/expression) of a cohort campaign.
        SELECT source_account,market_id,campaign_id,count(*) AS n_target FROM (
          SELECT DISTINCT x.source_account,x.market_id,x.campaign_id,x.group_id,
                 coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid
          FROM layer x
          JOIN scope s ON s.source_account=x.source_account AND s.market_id=x.market_id AND s.campaign_id=x.campaign_id
          WHERE x.report_kind='target' AND x.business_date<=@meta_end) t
        GROUP BY source_account,market_id,campaign_id
      ), cohort AS (
        SELECT m.source_account,m.market_id,m.campaign_id,m.ad_type,m.currency,m.campaign_name,m.portfolio_id,
               m.portfolio_name,m.targeting_type,m.state,m.serving_status,m.daily_budget,
               m.published_at AS observed_at,m.business_date AS metadata_date,x.rate_month,
               x.impressions,x.clicks,x.cost,x.ad_orders,x.ad_sales,coalesce(x.data_rows,0) AS data_rows,
               sh.store_name AS shop_name,sh.market_name AS site_name
        FROM scoped_meta m
        LEFT JOIN metric_rows x ON x.source_account=m.source_account AND x.market_id=m.market_id
          AND x.campaign_id=m.campaign_id AND x.ad_type=m.ad_type AND x.currency IS NOT DISTINCT FROM m.currency
        LEFT JOIN LATERAL (SELECT store_name,market_name FROM mart.shops WHERE market_id=m.market_id LIMIT 1) sh ON true
      ), matched AS (
        SELECT c.source_account,c.market_id,c.campaign_id,c.ad_type,c.currency,c.campaign_name,c.portfolio_id,
               c.portfolio_name,c.targeting_type,c.state,c.serving_status,c.daily_budget,
               c.observed_at,c.metadata_date,c.rate_month,
               c.impressions,c.clicks,c.cost,c.ad_orders,c.ad_sales,c.data_rows,
               c.shop_name,c.site_name,
               coalesce(k.n_exact,0) AS n_exact,coalesce(k.n_phrase,0) AS n_phrase,coalesce(k.n_broad,0) AS n_broad,
               coalesce(k.n_unknown,0) AS n_unknown,coalesce(tg.n_target,0) AS n_target,
               -- Legacy classify_layer: the latest targeting type decides automatic/manual, product-targeting evidence or
               -- several keyword match kinds make a manual campaign mixed, and an unknown match type is never guessed.
               CASE WHEN lower(coalesce(c.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
                    WHEN lower(coalesce(c.targeting_type,'')) NOT IN ('0','manual') THEN 'unclassified'
                    WHEN coalesce(tg.n_target,0)>0 THEN 'mixed'
                    WHEN (CASE WHEN coalesce(k.n_exact,0)>0 THEN 1 ELSE 0 END
                        + CASE WHEN coalesce(k.n_phrase,0)>0 THEN 1 ELSE 0 END
                        + CASE WHEN coalesce(k.n_broad,0)>0 THEN 1 ELSE 0 END)>1 THEN 'mixed'
                    WHEN coalesce(k.n_unknown,0)>0 THEN 'unclassified'
                    WHEN coalesce(k.n_exact,0)>0 THEN 'exact'
                    WHEN coalesce(k.n_phrase,0)>0 THEN 'phrase'
                    WHEN coalesce(k.n_broad,0)>0 THEN 'broad'
                    ELSE 'unclassified' END AS category
        FROM cohort c
        -- One aggregate row per campaign identity: these joins can neither drop nor duplicate a cohort row.
        LEFT JOIN keyword_counts k ON k.source_account=c.source_account AND k.market_id=c.market_id AND k.campaign_id=c.campaign_id
        LEFT JOIN target_counts tg ON tg.source_account=c.source_account AND tg.market_id=c.market_id AND tg.campaign_id=c.campaign_id
      )
      """;
    private static async Task<List<Dictionary<string, object?>>> Load(WorkbenchDbContext db, Dictionary<string, object?> args, CancellationToken ct) =>
        await Rows(db, CampaignCte + " SELECT * FROM matched ORDER BY source_account,market_id,campaign_id,ad_type,currency", args, ct);
    internal static async Task<List<Dictionary<string, object?>>> Cohort(WorkbenchDbContext db, AdsQuery q, DateOnly start, DateOnly end, CancellationToken ct) =>
        await Load(db, Args(q, start, end), ct);
    // Same current cohort (metadata anchor = selected end, all current filters), metrics summed over another window.
    // This is how the legacy previous-period summary keeps exactly the current campaign set.
    internal static async Task<List<Dictionary<string, object?>>> CohortForMetrics(WorkbenchDbContext db, AdsQuery q,
        DateOnly metaEnd, DateOnly metricStart, DateOnly metricEnd, CancellationToken ct)
    {
        var args = Args(q, metricStart, metricEnd);
        args["meta_end"] = metaEnd;
        return await Load(db, args, ct);
    }
    // Previous-period snapshot of one page: metadata as of the previous end date, previous metrics, no name, state,
    // portfolio, targeting, owner or ASIN filter (legacy campaign_query(campaign_keys=..., state='all')).
    internal static async Task<List<Dictionary<string, object?>>> CohortSnapshot(WorkbenchDbContext db, AdsQuery q,
        string[] keys, DateOnly asOf, DateOnly metricStart, DateOnly metricEnd, CancellationToken ct)
    {
        var args = Args(q, metricStart, metricEnd);
        args["meta_end"] = asOf;
        args["type"] = "all";
        args["shops"] = Array.Empty<string>();
        args["sites"] = Array.Empty<string>();
        args["campaigns"] = Array.Empty<string>();
        args["keys"] = keys;
        args["state"] = "all";
        args["targeting"] = "all";
        args["q"] = "";
        args["portfolios"] = Array.Empty<string>();
        args["owners"] = Array.Empty<string>();
        args["asin"] = "";
        args["sku"] = "";
        return await Load(db, args, ct);
    }
    internal static string Key(Dictionary<string, object?> r) => string.Join('|', new[] { "source_account", "market_id", "campaign_id", "ad_type", "currency" }.Select(r.S));
    // Legacy prev_budget: the latest published daily budget on or before the previous end date, once per cohort campaign.
    internal static async Task ApplyBudgetsAsOf(WorkbenchDbContext db, List<Dictionary<string, object?>> rows, DateOnly asOf, CancellationToken ct)
    {
        if (rows.Count == 0) return;
        var markets = rows.Select(r => r.S("market_id")!).Distinct().ToArray();
        var campaigns = rows.Select(r => r.S("campaign_id")!).Distinct().ToArray();
        var budgets = await Rows(db, """
            SELECT DISTINCT ON (source_account,market_id,campaign_id,ad_type,currency)
                   source_account,market_id,campaign_id,ad_type,currency,daily_budget
            FROM mart.reporting_ad_daily
            WHERE report_kind='campaign' AND business_date<=@asof AND market_id=ANY(@markets) AND campaign_id=ANY(@campaigns)
            ORDER BY source_account,market_id,campaign_id,ad_type,currency,business_date DESC,published_at DESC,row_no DESC
            """, new Dictionary<string, object?> { ["asof"] = asOf, ["markets"] = markets, ["campaigns"] = campaigns }, ct);
        var byKey = budgets.ToDictionary(Key, r => r.N("daily_budget"), StringComparer.Ordinal);
        foreach (var row in rows) row["daily_budget"] = byKey.GetValueOrDefault(Key(row));
    }
    internal static Dictionary<string, decimal?> Totals(IEnumerable<Dictionary<string, object?>> rows)
    {
        var values = rows as IList<Dictionary<string, object?>> ?? rows.ToList(); var result = new Dictionary<string, object?>();
        // Legacy total(): the sum of the KNOWN values; unknown only when no value of the set is known. An empty set
        // stays unknown (never a silent zero).
        foreach (var k in Additive.Append("daily_budget")) result[k] = TermAggregates.Sum(values.Select(r => r.N(k)));
        return AdNumbers(result);
    }
    internal static object[] CurrencyTotals(List<Dictionary<string, object?>> rows, List<Dictionary<string, object?>>? previous) =>
        rows.GroupBy(r => r.S("currency")).Select(g => new {
            // Legacy summary.campaign_count: each campaign identity is counted once, whatever the report rows.
            currency = g.Key, campaignCount = g.Count(), metrics = Metrics(Totals(g)),
            comparison = previous is null ? null : Changes(Totals(g), Totals(previous.Where(p => p.S("currency") == g.Key)))
        }).Cast<object>().ToArray();
    internal static async Task<(string State, object Coverage, object? AsOf)> Coverage(WorkbenchDbContext db, AdsQuery q, DateOnly start, DateOnly end, CancellationToken ct)
    {
        var codes = q.AdType switch { "SP" => new[] { "040" }, "SB" => ["035"], "SD" => ["038"], _ => ["040", "035", "038"] };
        var knownMarkets = await Rows(db, "SELECT market_id FROM mart.shops", null, ct);
        var markets = knownMarkets.Select(r => r.S("market_id")!).Where(m => (q.ShopIds.Length == 0 || q.ShopIds.Contains(m)) && (q.SiteIds.Length == 0 || q.SiteIds.Contains(m))).Distinct().ToArray();
        var values = await Rows(db, "SELECT interface_code,market_id,business_date,projected_at FROM mart.reporting_coverage WHERE interface_code=ANY(@codes) AND business_date BETWEEN @start AND @end AND market_id=ANY(@markets)",
            new Dictionary<string, object?> { ["codes"] = codes, ["start"] = start, ["end"] = end, ["markets"] = markets }, ct);
        var complete = values.Where(r => r["projected_at"] is not null).Select(r => (r.S("interface_code"), r.S("market_id"), (DateOnly)r["business_date"]!)).ToHashSet();
        var days = Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(start.AddDays).ToArray();
        var missing = days.Where(d => codes.Any(c => markets.Any(m => !complete.Contains((c, m, d))))).Select(d => d.ToString("yyyy-MM-dd")).ToArray();
        var asof = values.Select(r => r["projected_at"] as DateTime?).Max();
        var state = complete.Count == 0 ? "unavailable" : missing.Length == 0 ? "complete" : "partial";
        return (state, new { expected = new { start = start.ToString("yyyy-MM-dd"), end = end.ToString("yyyy-MM-dd") }, coveredDays = days.Length - missing.Length, expectedDays = days.Length, missingDates = missing, sources = Array.Empty<object>() }, asof);
    }
    // The campaign option list and the collected ad types both come from the full campaign-report history. They used to
    // be two separate full scans (and pointer joins) of mart.reporting_ad_daily; one materialized DISTINCT read now feeds
    // both parts. Each part is the same distinct set as before (GROUP BY treats NULL like DISTINCT does), no history
    // bound is added, and rows of different parts are never mixed (see SplitOptionRows).
    public const string CampaignOptionPart = "campaign";
    public const string AdTypeOptionPart = "adType";
    public static string OptionsCampaignSql() => """
        WITH campaign_values AS MATERIALIZED (
            SELECT DISTINCT market_id,campaign_id,campaign_name,portfolio_id,portfolio_name,ad_type
            FROM mart.reporting_ad_daily WHERE report_kind='campaign'
        )
        SELECT 'campaign' AS part,market_id,campaign_id,campaign_name,portfolio_id,portfolio_name,NULL::text AS ad_type
        FROM campaign_values GROUP BY market_id,campaign_id,campaign_name,portfolio_id,portfolio_name
        UNION ALL
        SELECT 'adType',NULL::text,NULL::text,NULL::text,NULL::text,NULL::text,ad_type
        FROM campaign_values GROUP BY ad_type
        """;
    public static (List<Dictionary<string, object?>> Campaigns, List<Dictionary<string, object?>> AdTypes) SplitOptionRows(
        IEnumerable<Dictionary<string, object?>> rows)
    {
        var campaigns = new List<Dictionary<string, object?>>(); var adTypes = new List<Dictionary<string, object?>>();
        foreach (var row in rows)
        {
            var part = row.S("part");
            if (part == CampaignOptionPart)
                campaigns.Add(new Dictionary<string, object?>
                {
                    ["market_id"] = row["market_id"], ["campaign_id"] = row["campaign_id"], ["campaign_name"] = row["campaign_name"],
                    ["portfolio_id"] = row["portfolio_id"], ["portfolio_name"] = row["portfolio_name"]
                });
            else if (part == AdTypeOptionPart) adTypes.Add(new Dictionary<string, object?> { ["ad_type"] = row["ad_type"] });
            else throw new InvalidOperationException("Advertising option part is not recognized.");
        }
        return (campaigns, adTypes);
    }
    private static async Task<IResult> Options(WorkbenchDbContext db, CancellationToken ct)
    {
        var shops = await Rows(db, "SELECT market_id,market_name,store_name FROM mart.shops", null, ct);
        var (campaigns, collected) = SplitOptionRows(await Rows(db, OptionsCampaignSql(), null, ct));
        var owners = await Rows(db, "SELECT DISTINCT sales_manager FROM mart.listings WHERE sales_manager IS NOT NULL", null, ct);
        // Ad type availability is source data presence, never an assumption that the report is connected.
        var knownTypes = collected.Select(r => r.S("ad_type")!).ToHashSet(StringComparer.Ordinal);
        var adTypes = new[] { "SP", "SB", "SD" }.Select(type => new
        {
            adType = type, available = knownTypes.Contains(type),
            unavailableReason = knownTypes.Contains(type) ? null : $"尚未采集 {type} 类型的广告活动报表"
        }).ToArray();
        return Results.Ok(new { shops = OptionSet(shops.Select(r => (r.S("market_id")!, r.S("store_name") ?? r.S("market_name") ?? r.S("market_id")!)), "mart.shops"),
            sites = OptionSet(shops.Select(r => (r.S("market_id")!, r.S("market_name") ?? r.S("market_id")!)), "mart.shops"),
            portfolios = OptionSet(campaigns.Where(r => r.S("portfolio_id") is not null).Select(r => (r.S("portfolio_id")!, r.S("portfolio_name") ?? r.S("portfolio_id")!)), "mart.reporting_ad_daily"),
            campaigns = OptionSet(campaigns.Select(r => ($"{r.S("market_id")}:{r.S("campaign_id")}", r.S("campaign_name") ?? r.S("campaign_id")!)), "mart.reporting_ad_daily"),
            owners = OptionSet(owners.Select(r => (r.S("sales_manager")!, r.S("sales_manager")!)), "mart.listings"),
            adTypes, businessToday = AdvertisingTermQueries.ShanghaiToday().ToString("yyyy-MM-dd"), asOf = (string?)null,
            conversion = (await Currency.Capability(db, null, ct)).Capability });
    }

    // ---- legacy classify_layer (service.py) ----

    internal sealed record LayerCounts(int Exact, int Phrase, int Broad, int Unknown, int Target);

    // Keyword evidence is one latest row per keyword target (group + keyword id/text); targeting evidence is one row
    // per distinct target identity. Both are read at business_date <= end, matching the legacy evidence window.
    internal static async Task<LayerCounts> LayerEvidence(WorkbenchDbContext db, Dictionary<string, object?> anchor, DateOnly end, CancellationToken ct)
    {
        var args = new Dictionary<string, object?>
        {
            ["market"] = anchor.S("market_id"), ["campaign"] = anchor.S("campaign_id"),
            ["source"] = anchor.S("source_account") ?? "", ["adtype"] = anchor.S("ad_type") ?? "", ["end"] = end
        };
        var keyword = await Rows(db, """
            SELECT count(*) FILTER (WHERE kind='exact') AS n_exact,count(*) FILTER (WHERE kind='phrase') AS n_phrase,
                   count(*) FILTER (WHERE kind='broad') AS n_broad,count(*) FILTER (WHERE kind='unknown') AS n_unknown
            FROM (SELECT DISTINCT ON (k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))
                    CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'
                      WHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind
                  FROM mart.reporting_ad_daily k WHERE k.report_kind='keyword' AND k.market_id=@market
                    AND k.campaign_id=@campaign AND k.business_date<=@end
                    AND (@source='' OR k.source_account=@source) AND (@adtype='' OR k.ad_type=@adtype)
                  ORDER BY k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),k.business_date DESC,k.published_at DESC) t
            """, args, ct);
        var target = await Rows(db, """
            SELECT count(*) AS n_target FROM (SELECT DISTINCT x.group_id,coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid
              FROM mart.reporting_ad_daily x WHERE x.report_kind='target' AND x.market_id=@market AND x.campaign_id=@campaign
                AND x.business_date<=@end AND (@source='' OR x.source_account=@source) AND (@adtype='' OR x.ad_type=@adtype)) t
            """, args, ct);
        var first = keyword.FirstOrDefault();
        return new LayerCounts((int)(first?.N("n_exact") ?? 0m), (int)(first?.N("n_phrase") ?? 0m),
            (int)(first?.N("n_broad") ?? 0m), (int)(first?.N("n_unknown") ?? 0m),
            (int)(target.FirstOrDefault()?.N("n_target") ?? 0m));
    }

    // Automatic wins; a manual campaign is mixed with any product-targeting evidence or several keyword match kinds; a
    // single kind only when no unknown match-type evidence exists; anything else is unclassified.
    internal static string ClassifyLayer(string? targetingType, LayerCounts counts)
    {
        var type = (targetingType ?? "").Trim().ToLowerInvariant();
        if (type is "1" or "auto" or "automatic") return "automatic";
        if (type is not ("0" or "manual")) return "unclassified";
        if (counts.Target > 0) return "mixed";
        var kinds = new List<string>();
        if (counts.Broad > 0) kinds.Add("broad");
        if (counts.Phrase > 0) kinds.Add("phrase");
        if (counts.Exact > 0) kinds.Add("exact");
        if (kinds.Count > 1) return "mixed";
        if (kinds.Count == 1 && counts.Unknown == 0) return kinds[0];
        return "unclassified";
    }
    // Per-campaign budget utilization (paired days only), reusing the budget-usage arithmetic. Days whose cost and
    // budget both exist are paired; a zero budget is its own state and is never an invented infinity.
    internal static async Task<Dictionary<string, (object Current, object? Previous)>> UsageByCampaign(WorkbenchDbContext db,
        AdsQuery q, AdCurrency currency, DateOnly start, DateOnly end, DateOnly? previousStart, DateOnly? previousEnd,
        IEnumerable<Dictionary<string, object?>> cohort, CancellationToken ct)
    {
        var result = new Dictionary<string, (object Current, object? Previous)>(StringComparer.Ordinal);
        var keys = cohort.Select(Key).ToHashSet(StringComparer.Ordinal);
        if (keys.Count == 0) return result;
        var markets = cohort.Select(row => row.S("market_id")!).Distinct().ToArray();
        var campaigns = cohort.Select(row => row.S("campaign_id")!).Distinct().ToArray();
        async Task<Dictionary<string, BudgetUsageFact[]>> Load(DateOnly from, DateOnly to)
        {
            // Utilization reads the campaign's OWN daily rows (budget + cost) for the window, not the filtered cohort
            // rows: a renamed or re-portfolioed campaign keeps its true paired days (legacy daily_records by key).
            var rows = await Rows(db, """
                SELECT f.source_account,f.market_id,f.campaign_id,f.ad_type,f.currency,f.business_date,f.cost,f.daily_budget
                FROM mart.reporting_ad_daily f
                WHERE f.report_kind='campaign' AND f.business_date BETWEEN @from AND @to
                  AND f.market_id=ANY(@markets) AND f.campaign_id=ANY(@campaigns)
                """, new Dictionary<string, object?>
            {
                ["from"] = from, ["to"] = to, ["markets"] = markets, ["campaigns"] = campaigns
            }, ct);
            var byKey = new Dictionary<string, List<Dictionary<string, object?>>>(StringComparer.Ordinal);
            foreach (var row in rows)
            {
                // Cost and budget of one day are both money in that day's source currency, so both are scaled with
                // the rate of the month they belong to; their ratio therefore stays the same number.
                var scale = currency.Factor(row);
                if (scale is null) { if (row.N("cost") is not null) row["cost"] = null; if (row.N("daily_budget") is not null) row["daily_budget"] = null; }
                else
                {
                    if (row.N("cost") is { } cost) row["cost"] = cost * scale.Value;
                    if (row.N("daily_budget") is { } budget) row["daily_budget"] = budget * scale.Value;
                }
                // The cohort keys carry the applied currency, so the day rows are keyed the same way.
                if (currency.Converted) row["currency"] = currency.Applied;
                var key = Key(row);
                if (!keys.Contains(key)) continue;
                if (!byKey.TryGetValue(key, out var list)) { list = []; byKey[key] = list; }
                list.Add(row);
            }
            return byKey.ToDictionary(pair => pair.Key, pair => BudgetUsageQueries.DayFacts(pair.Value).Facts, StringComparer.Ordinal);
        }
        var currentFacts = await Load(start, end);
        var previousFacts = previousStart is not null && previousEnd is not null ? await Load(previousStart.Value, previousEnd.Value) : null;
        foreach (var key in keys)
        {
            result[key] = (UsageJson(BudgetUsageQueries.BuildPeriod(start, end, currentFacts.GetValueOrDefault(key) ?? [])),
                previousFacts is null || previousStart is null || previousEnd is null
                    ? null
                    : UsageJson(BudgetUsageQueries.BuildPeriod(previousStart.Value, previousEnd.Value, previousFacts.GetValueOrDefault(key) ?? [])));
        }
        return result;
    }
    internal static object UsageJson(BudgetUsagePeriod period) => new
    {
        state = period.State, ratio = Decimal(period.Usage), sumCost = Metric(period.SumCost),
        sumBudget = Metric(period.SumBudget), pairedDays = period.PairedDays, expectedDays = period.ExpectedDays
    };
    private static Task<IResult> Campaigns(AdsQuery query, WorkbenchDbContext db, CancellationToken ct) => CampaignResult(null, query, db, ct);
    private static Task<IResult> CategoryCampaigns(string category, AdsQuery query, WorkbenchDbContext db, CancellationToken ct) => CampaignResult(category, query, db, ct);
    private static async Task<IResult> CampaignResult(string? category, AdsQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!Valid(q) || category is not null && !new[] { "automatic", "broad", "phrase", "exact", "mixed", "unclassified" }.Contains(category)) return Results.BadRequest(new { title = "Invalid advertising query" });
        Dates(q.StartDate, q.EndDate, out var start, out var end);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var previousStart = start.AddDays(-(end.DayNumber - start.DayNumber + 1));
        var previousEnd = start.AddDays(-1);
        var scopeRows = await Cohort(db, q, start, end, ct);
        // The category filter restricts the ROWS only: totals, comparison and the contribution shares keep the whole
        // filtered cohort as their denominator (legacy list_campaigns "the summary and the shares keep the
        // full-population denominators").
        // Legacy previous-period summary: the SAME current cohort (same metadata filters), metrics summed over the
        // previous window and budgets taken as of the previous end date. The previous period never re-selects a
        // different campaign set by re-applying name/state/portfolio/ASIN filters to older metadata.
        List<Dictionary<string, object?>>? previousSummary = null;
        if (q.ComparisonEnabled)
        {
            previousSummary = await CohortForMetrics(db, q, end, previousStart, previousEnd, ct);
            await ApplyBudgetsAsOf(db, previousSummary, previousEnd, ct);
        }
        // One rate book for the whole request: the current scope, the previous summary and the page snapshots share
        // it, so every figure in this response is in the same applied currency.
        var currency = await AdCurrency.Create(db, q.DisplayCurrency, scopeRows, previousSummary, ct);
        scopeRows = currency.Merge(scopeRows);
        if (previousSummary is not null) previousSummary = currency.Merge(previousSummary);
        var rows = category is null ? scopeRows : scopeRows.Where(r => r.S("category") == category).ToList();
        var sums = scopeRows.GroupBy(r => r.S("currency") ?? "unknown").ToDictionary(g => g.Key, Totals);
        var wholeScope = Totals(scopeRows);
        var sort = q.Sort?.Field ?? "cost"; var desc = q.Sort?.Direction != "asc";
        if (sort is not ("name" or "state" or "servingStatus") && !new[] { "dailyBudget", "cost", "impressions", "clicks", "adOrders", "adSales", "ctr", "cvr", "acos", "cpc", "cpa", "roiOrRoas", "costShare", "clicksShare", "ordersShare" }.Contains(sort)) return Results.BadRequest();
        Dictionary<string, decimal?> MetricsFor(Dictionary<string, object?> r)
        {
            var m = AdNumbers(r); var total = sums[r.S("currency") ?? "unknown"];
            m["costShare"] = sums.Count == 1 ? Ratio(m["cost"], total["cost"]) : null;
            m["clicksShare"] = Ratio(m["clicks"], wholeScope["clicks"]);
            m["ordersShare"] = Ratio(m["adOrders"], wholeScope["adOrders"]); return m;
        }
        // Legacy SortKey also exposes the campaign state and serving status as sortable text columns; metric sorts keep
        // a missing figure last in both directions (a metadata-only campaign never jumps to the top).
        IEnumerable<Dictionary<string, object?>> ordered = sort switch
        {
            "name" => desc ? rows.OrderByDescending(r => r.S("campaign_name")) : rows.OrderBy(r => r.S("campaign_name")),
            "state" or "servingStatus" => OrderedText(rows, sort, desc),
            _ => NullsLast(rows, r => MetricsFor(r).GetValueOrDefault(sort), desc)
        };
        var pageRows = ordered.Skip((q.Page - 1) * q.PageSize).Take(q.PageSize).ToList();
        // Legacy row comparison: the previous-period snapshot (metadata and metrics as of the previous range, state
        // "all", no name/portfolio/ASIN filter) restricted to exactly this page's campaign keys.
        Dictionary<string, Dictionary<string, object?>>? snapshots = null;
        if (previousSummary is not null && pageRows.Count > 0)
        {
            var pageKeys = pageRows.Select(r => $"{r.S("market_id")}:{r.S("campaign_id")}").Distinct(StringComparer.Ordinal).ToArray();
            var snapshotRows = await CohortSnapshot(db, q, pageKeys, previousEnd, previousStart, previousEnd, ct);
            // A snapshot carries the campaign metadata date, which can be months older than the metric window, so its
            // month must be in the book before the merge scales its budget.
            await currency.Extend(db, snapshotRows, ct);
            snapshots = currency.Merge(snapshotRows).ToDictionary(Key, StringComparer.Ordinal);
        }
        var usage = await UsageByCampaign(db, q, currency, start, end,
            previousSummary is null ? null : previousStart,
            previousSummary is null ? null : previousEnd, scopeRows, ct);
        var data = pageRows.Select(r => new { identity = Identity(r), sourceAccount = r.S("source_account"), metrics = Metrics(MetricsFor(r)),
            comparison = previousSummary is null ? null : Changes(AdNumbers(r),
                snapshots is not null && snapshots.TryGetValue(Key(r), out var snapshot) ? AdNumbers(snapshot) : null),
            usage = usage.TryGetValue(Key(r), out var util) ? new { current = util.Current, previous = util.Previous } : null }).ToArray();
        var coverage = await Coverage(db, q, start, end, ct);
        var response = Envelope(data, rows.Count, q.Page, q.PageSize, q, "mart.reporting_ad_daily", "campaign", coverage.AsOf, coverage.State);
        if (category is not null) { var echo = System.Text.Json.JsonSerializer.SerializeToNode(q, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!.AsObject(); echo["category"] = category; response["queryEcho"] = echo; }
        response["coverage"] = coverage.Coverage; response["totals"] = CurrencyTotals(scopeRows, previousSummary);
        response["conversion"] = Currency.Block(q.DisplayCurrency, currency.Applied, currency.Tracker,
            Currency.Unconverted(q.DisplayCurrency, currency.Tracker, currency.Converted));
        if (currency.Tracker is { Missing.Count: > 0 } campaignTracker)
            response["warnings"] = (response["warnings"] as string[] ?? []).Append(Currency.Unconverted(q.DisplayCurrency, campaignTracker, true)!).ToArray();
        response["comparison"] = Comparison(q, start, end);
        // Legacy summary.previous.campaigns_with_data: current-cohort campaigns that actually hold previous-period facts.
        response["comparisonCohort"] = previousSummary is null ? null : new
        {
            campaignsWithPreviousData = previousSummary.Count(row => (row.N("data_rows") ?? 0m) > 0m)
        };
        await tx.CommitAsync(ct); return Results.Ok(response);
    }
    // Missing values sort last in both directions (legacy "ORDER BY <metric> IS NULL, <metric> <dir>").
    private static IEnumerable<Dictionary<string, object?>> NullsLast(IEnumerable<Dictionary<string, object?>> rows,
        Func<Dictionary<string, object?>, decimal?> value, bool desc)
    {
        var ordered = desc
            ? rows.OrderBy(r => value(r) is null ? 1 : 0).ThenByDescending(value)
            : rows.OrderBy(r => value(r) is null ? 1 : 0).ThenBy(value);
        return ordered.ThenBy(r => Key(r), StringComparer.Ordinal);
    }
    // Text ordering on a nullable source column: unknown last in both directions, then the campaign identity.
    private static IEnumerable<Dictionary<string, object?>> OrderedText(IEnumerable<Dictionary<string, object?>> rows, string field, bool desc)
    {
        var column = field == "state" ? "state" : "serving_status";
        var present = rows.Where(r => !string.IsNullOrEmpty(r.S(column)));
        var absent = rows.Where(r => string.IsNullOrEmpty(r.S(column)));
        var ordered = desc
            ? present.OrderByDescending(r => r.S(column), StringComparer.Ordinal).ThenBy(r => Key(r), StringComparer.Ordinal)
            : present.OrderBy(r => r.S(column), StringComparer.Ordinal).ThenBy(r => Key(r), StringComparer.Ordinal);
        return ordered.Concat(absent.OrderBy(r => Key(r), StringComparer.Ordinal));
    }
    internal static object Comparison(AdsQuery q, DateOnly start, DateOnly end) => new { enabled = q.ComparisonEnabled,
        currentPeriod = new { start = q.StartDate, end = q.EndDate }, previousPeriod = q.ComparisonEnabled ? new { start = start.AddDays(-(end.DayNumber - start.DayNumber + 1)).ToString("yyyy-MM-dd"), end = start.AddDays(-1).ToString("yyyy-MM-dd") } : null,
        unavailableReason = (string?)null };
    private static async Task<IResult> Categories(AdsQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!Valid(q)) return Results.BadRequest(); Dates(q.StartDate, q.EndDate, out var start, out var end);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var rows = await Cohort(db, q, start, end, ct); var coverage = await Coverage(db, q, start, end, ct);
        var currency = await AdCurrency.Create(db, q.DisplayCurrency, rows, null, ct);
        rows = currency.Merge(rows);
        // Each layer keeps its own totals under its own currency gate and its share of the whole filtered population.
        var cohort = rows.GroupBy(r => r.S("currency") ?? "unknown").ToDictionary(g => g.Key, Totals);
        var data = new[] { "automatic", "broad", "phrase", "exact", "mixed", "unclassified" }.Select(c =>
        {
            var group = rows.Where(r => r.S("category") == c).ToList();
            var share = group.GroupBy(r => r.S("currency") ?? "unknown").Select(g =>
            {
                var total = cohort[g.Key]; var layer = Totals(g);
                return new { currency = g.Key, cost = Ratio(layer["cost"], total["cost"]),
                    clicks = Ratio(layer["clicks"], total["clicks"]), adOrders = Ratio(layer["adOrders"], total["adOrders"]) };
            }).ToArray();
            return new { category = c, campaignCount = group.Count, totals = CurrencyTotals(group, null), share };
        }).ToArray();
        var response = Envelope(data, data.Length, 1, data.Length, q, "mart.reporting_ad_daily", "category", coverage.AsOf, coverage.State); response["coverage"] = coverage.Coverage;
        response["conversion"] = Currency.Block(q.DisplayCurrency, currency.Applied, currency.Tracker,
            Currency.Unconverted(q.DisplayCurrency, currency.Tracker, currency.Converted));
        await tx.CommitAsync(ct); return Results.Ok(response);
    }
    internal static Task<List<Dictionary<string,object?>>> Daily(WorkbenchDbContext db,AdsQuery q,DateOnly start,DateOnly end,CancellationToken ct) =>
        Rows(db, DailySql, Args(q, start, end), ct);
    // Daily facts of the SAME cohort over another window (legacy previous-period points of the current campaign set).
    internal static Task<List<Dictionary<string,object?>>> DailyForMetrics(WorkbenchDbContext db,AdsQuery q,DateOnly metaEnd,
        DateOnly metricStart,DateOnly metricEnd,CancellationToken ct)
    {
        var args = Args(q, metricStart, metricEnd);
        args["meta_end"] = metaEnd;
        return Rows(db, DailySql, args, ct);
    }
    // Keep the account until monthly FX is applied. scoped_meta is unique per campaign identity;
    // joining the month-partitioned cohort would multiply each daily fact once per business month.
    // The producer behind this statement is the metadata-only variant: the trend reads facts and scoped_meta only, so the
    // materialized layer behind it is allowed to hold the campaign report kind alone.
    private static string DailySql => CampaignMetaCte + " SELECT f.business_date,f.source_account,f.currency," +
        string.Join(',', Additive.Select(c => $"sum(f.{c}) AS {c}")) +
        " FROM facts f JOIN scoped_meta m ON m.source_account=f.source_account AND m.market_id=f.market_id AND m.campaign_id=f.campaign_id AND m.ad_type=f.ad_type AND m.currency IS NOT DISTINCT FROM f.currency GROUP BY f.business_date,f.source_account,f.currency ORDER BY f.business_date,f.source_account,f.currency";
    private static async Task<IResult> Overview(AdsQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!Valid(q)) return Results.BadRequest(); Dates(q.StartDate, q.EndDate, out var start, out var end);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var rows = await Cohort(db, q, start, end, ct); var coverage = await Coverage(db, q, start, end, ct);
        var daily = await Daily(db, q, start, end, ct);
        var previousStart = start.AddDays(-(end.DayNumber-start.DayNumber+1));
        var previousEnd = start.AddDays(-1);
        // Same current cohort, previous metric window and the budget as of the previous end date (legacy summarize()).
        List<Dictionary<string,object?>>? prior = null;
        List<Dictionary<string,object?>>? previousDaily = null;
        if (q.ComparisonEnabled)
        {
            prior = await CohortForMetrics(db, q, end, previousStart, previousEnd, ct);
            await ApplyBudgetsAsOf(db, prior, previousEnd, ct);
            previousDaily = await DailyForMetrics(db, q, end, previousStart, previousEnd, ct);
        }
        // Totals, the daily trend and both comparison windows share one rate book, so the whole overview is in one
        // applied currency and a converted point on the chart is comparable with the converted total above it.
        var currency = await AdCurrency.Create(db, q.DisplayCurrency, rows, (prior ?? []).Concat(daily).Concat(previousDaily ?? []), ct);
        rows = currency.Merge(rows);
        if (prior is not null) prior = currency.Merge(prior);
        daily = currency.MergeBy(daily, "business_date");
        if (previousDaily is not null) previousDaily = currency.MergeBy(previousDaily, "business_date");
        // Legacy campaign_overview lists EVERY calendar day of the range in order; a day without published facts keeps
        // unknown (missing) metrics, so the client can show a gap and never a fabricated zero.
        object[] FilledPoints(IEnumerable<Dictionary<string,object?>> values, DateOnly from, DateOnly to)
        {
            var byDate = values.GroupBy(r => (DateOnly)r["business_date"]!).ToDictionary(g => g.Key, g => g.First());
            var missingMetrics = Metrics(AdNumbers(new Dictionary<string, object?>()));
            return Enumerable.Range(0, to.DayNumber - from.DayNumber + 1).Select(index => from.AddDays(index))
                .Select(day => (object)new { date = day.ToString("yyyy-MM-dd"),
                    metrics = byDate.TryGetValue(day, out var row) ? Metrics(AdNumbers(row)) : missingMetrics }).ToArray();
        }
        var trend = daily.GroupBy(r => r.S("currency")).Select(g => new { currency=g.Key,
            points=FilledPoints(g, start, end),
            previousPoints=previousDaily is null?null:FilledPoints(previousDaily.Where(r=>r.S("currency")==g.Key), previousStart, previousEnd) }).ToArray();
        var response = Envelope(Array.Empty<object>(), 0, 1, 1, q, "mart.reporting_ad_daily", "day", coverage.AsOf, coverage.State);
        response["item"] = new { totals = CurrencyTotals(rows, prior), trend, coverage = coverage.Coverage };
        response["comparison"] = Comparison(q, start, end);
        response["conversion"] = Currency.Block(q.DisplayCurrency, currency.Applied, currency.Tracker,
            Currency.Unconverted(q.DisplayCurrency, currency.Tracker, currency.Converted));
        await tx.CommitAsync(ct); return Results.Ok(response);
    }
}
