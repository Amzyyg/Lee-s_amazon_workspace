using System.Globalization;
using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

public static partial class AmazonMonitorQueries
{
    public static int? KeywordRank(AmzKeywordResult row, string scope) => scope == "organic"
        ? row.OrganicPosition is > 0 ? row.OrganicPosition : null
        : row.PageNumber > 0 && row.Position > 0 ? row.Position : null;
    public sealed record AmzRankSlot(int Hour, int Rank, int? PageNumber, string Asin, string Placement);
    public static AmzRankSlot? RankSlot(int hour, AmzKeywordResult row, string scope) => KeywordRank(row, scope) is int rank
        ? new(hour, rank, scope == "organic" ? null : row.PageNumber, row.Asin, row.Placement) : null;
    public static AmzMatrixRow[] Matrix(IEnumerable<(int Hour, AmzKeywordResult Row)> observations, HashSet<string> focused, string scope)
    {
        AmzKeywordCell Cell(IGrouping<int,(int Hour, AmzKeywordResult Row)> group)
        {
            var rows = group.Select(x => x.Row);
            var best = rows.Select(r => RankSlot(group.Key,r,scope)).OfType<AmzRankSlot>()
                .OrderBy(r => r.PageNumber).ThenBy(r => r.Rank).FirstOrDefault();
            return new(group.Key, best?.Rank, rows.Select(r => r.Placement).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray(), best?.PageNumber);
        }
        return observations.GroupBy(x => x.Row.Asin, StringComparer.Ordinal).OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new AmzMatrixRow(g.Key, g.First().Row.Title, g.First().Row.ImageUrl, focused.Contains(g.Key),
                g.GroupBy(x => x.Hour).OrderBy(h => h.Key).Select(Cell).ToArray())).ToArray();
    }
    private static async Task<object> Keywords(AmazonMonitorData db, HttpRequest request, CancellationToken ct)
    {
        var targetId = Required(request, "targetId"); var target = await db.Target(targetId, ct);
        if (target.Text("target_type") != "keyword") Invalid("该目标不属于关键词监控。");
        var date = Required(request, "date");
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) Invalid("日期必须是有效的YYYY-MM-DD。");
        var scope = request.Query["scope"].ToString(); if (scope == "") scope = "organic";
        if (scope is not ("organic" or "sponsored" or "all")) Invalid("无效关键词范围。");
        var topN = Integer(request, "topN", 20, 1, 100); var page = Integer(request, "page", 1, 1, 1000000); var pageSize = Integer(request, "pageSize", 20, 1, 100);
        int? selectedHour = request.Query["hour"].Count > 0 ? Integer(request, "hour", 0, 0, 23) : null;
        var dayRuns = await db.Rows("""
            SELECT DISTINCT ON (r.slot) r.*,FALSE AS published
            FROM public.runs r WHERE r.shop_id=@target AND r.target_type='keyword' AND r.run_date=@date
              AND r.slot ~ '^(0[0-9]|1[0-9]|2[0-3])$'
            ORDER BY r.slot,r.created_at DESC,r.id DESC
            """, ct, ("target", targetId), ("date", date));
        var runIds = dayRuns.Select(r => r.Text("id")!).ToArray();
        var scopeSql = scope == "all" ? "TRUE" : "s.placement=@scope";
        // Overall/sponsored position is page-relative. Organic position is accumulated by the source across pages.
        var rankOrder = scope == "organic" ? "CASE WHEN s.organic_position>0 THEN s.organic_position END NULLS LAST,s.page_number,s.position"
            : "CASE WHEN s.page_number>0 AND s.position>0 THEN s.page_number END NULLS LAST,s.position,s.page_number";
        var stats = await db.Rows("""
            SELECT r.id,
              (SELECT count(*) FROM public.search_results s WHERE s.run_id=r.id AND SCOPE_FILTER) AS result_count,
              (r.state='completed' AND r.error='' AND EXISTS(SELECT 1 FROM public.search_pages p WHERE p.run_id=r.id)
                AND NOT EXISTS(SELECT 1 FROM public.search_pages p WHERE p.run_id=r.id AND p.complete<>1)) AS complete
            FROM public.runs r WHERE r.id=ANY(@ids)
            """.Replace("SCOPE_FILTER", scopeSql), ct, ("ids", runIds), ("scope", scope));
        var statsById = stats.ToDictionary(r => r.Text("id")!, StringComparer.Ordinal);
        var hours = dayRuns.Select(r => new { hour = int.Parse(r.Text("slot")!, CultureInfo.InvariantCulture), run = r.ToRun(), resultCount = statsById[r.Text("id")!].Number("result_count"), complete = statsById[r.Text("id")!].Flag("complete") }).OrderBy(r => r.hour).ToArray();
        selectedHour ??= hours.Length > 0 ? hours[^1].hour : null;
        var selected = hours.FirstOrDefault(h => h.hour == selectedHour);
        // Two bounded projections from the same ordered observations: first Top N placements (can repeat an ASIN),
        // and first Top N distinct ASINs. Do not build the former by transposing the latter.
        var matrixRows = await db.Rows($$"""
            WITH ordered AS (
              SELECT s.*,row_number() OVER(PARTITION BY s.run_id ORDER BY {{rankOrder}}) AS slot_order,
                row_number() OVER(PARTITION BY s.run_id,s.asin ORDER BY {{rankOrder}}) AS asin_occurrence
              FROM public.search_results s WHERE s.run_id=ANY(@ids) AND {{scopeSql}}
            ), ranked AS (
              SELECT o.*,count(*) FILTER (WHERE asin_occurrence=1) OVER(PARTITION BY run_id ORDER BY slot_order ROWS UNBOUNDED PRECEDING) AS asin_order
              FROM ordered o
            ) SELECT *,slot_order<=@top AS in_slots,(asin_occurrence=1 AND asin_order<=@top) AS in_matrix
              FROM ranked WHERE slot_order<=@top OR (asin_occurrence=1 AND asin_order<=@top) ORDER BY run_id,slot_order
            """, ct, ("ids", runIds), ("scope", scope), ("top", topN));
        var hourByRun = hours.ToDictionary(h => h.run.Id, h => h.hour, StringComparer.Ordinal);
        var focused = new HashSet<string>(StringComparer.Ordinal);
        var settings = db.ParseData(target.Text("settings_json"), targetId);
        if (settings.ValueKind == JsonValueKind.Object && settings.TryGetProperty("targetAsins", out var asins) && asins.ValueKind == JsonValueKind.Array)
            foreach (var asin in asins.EnumerateArray()) if (asin.ValueKind == JsonValueKind.String && asin.GetString() is { } text) focused.Add(text);
        var observations = matrixRows.Select(r => (Hour: hourByRun[r.Text("run_id")!], Row: db.KeywordResult(r), InMatrix: r.Flag("in_matrix"), InSlots: r.Flag("in_slots"))).ToArray();
        var matrix = Matrix(observations.Where(x => x.InMatrix).Select(x => (x.Hour,x.Row)), focused, scope);
        var rankSlots = observations.Where(x => x.InSlots).Select(x => RankSlot(x.Hour,x.Row,scope)).OfType<AmzRankSlot>().ToArray();
        List<JsonElement> resultRows = [];
        if (selected is not null)
            resultRows = await db.Rows("SELECT s.* FROM public.search_results s WHERE s.run_id=@run AND " + scopeSql + " ORDER BY " + rankOrder + " LIMIT @limit OFFSET @offset", ct,
                ("run", selected.run.Id), ("scope", scope), ("limit", pageSize), ("offset", (page - 1) * pageSize));
        var results = resultRows.Select(db.KeywordResult).ToArray();
        return new { targetId, date, scope, topN, hours, matrix, rankSlots, selectedHour, selectedRun = selected?.run, results, page, pageSize, total = selected?.resultCount ?? 0, truncated = false, warnings = db.Warnings };
    }
}
