using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static partial class SalesOrderTimeQueries
{
    private static Dictionary<string, object?> PeriodArgs(string[] codes, Period period) => new()
    {
        ["countries"] = codes, ["start"] = period.Start, ["end"] = period.End, ["excluded"] = period.ExcludedDates
    };

    private static async Task<List<Dictionary<string, object?>>> PeriodRows(WorkbenchDbContext db, Endpoint endpoint,
        SalesOrderTimeQuery q, string? value, string[] codes, Period period, CancellationToken ct)
    {
        if (period.CalendarDays == 0) return [];
        var args = PeriodArgs(codes, period);
        var cellFilter = "";
        if (endpoint == Endpoint.Cell)
        {
            args["weekday"] = q.Weekday;
            args["hour"] = q.Hour;
            cellFilter = "WHERE weekday = @weekday AND hour = @hour";
            if (q.SiteCode is not null)
            {
                args["site"] = q.SiteCode.Trim().ToUpperInvariant();
                cellFilter += " AND code = @site";
            }
        }
        var sql = HeadCtes + ", heads AS MATERIALIZED (SELECT * FROM eligible " + cellFilter + ")";
        if (endpoint == Endpoint.CategoryCounts || q.Target == "category")
        {
            sql += CategoryOrderLines + CategoryFacts;
            if (endpoint == Endpoint.CategoryCounts) return await Rows(db, sql + CategoryCountsSql, args, ct);

            string lineJoin;
            if (value == Uncategorized)
            {
                sql += ClassifiedKeys;
                lineJoin = "LEFT JOIN keys k " + KeyMatch + " WHERE k.asin IS NULL";
            }
            else
            {
                args["value"] = value;
                sql += CategoryKeys;
                lineJoin = "JOIN keys k " + KeyMatch;
            }
            sql += $$"""
                , lines AS (
                    SELECT i.code, i.weekday, i.hour, i.source_account, i.scope_base, i.entity_key,
                           nullif(i.asin, '') AS asin, i.units
                    FROM order_lines i {{lineJoin}}
                ), matched_orders AS (
                    SELECT code, weekday, hour, source_account, scope_base, entity_key, coalesce(sum(units), 0) AS units
                    FROM lines GROUP BY 1, 2, 3, 4, 5, 6
                )
                """;
            return await Rows(db, sql + (endpoint == Endpoint.Cell ? CellSql : BoardSql), args, ct);
        }

        var predicate = "";
        if (q.Target == "asin")
        {
            args["value"] = value;
            predicate = "AND upper(btrim(i.asin)) = @value";
        }
        var headJoin = q.Target == "all" ? "LEFT JOIN" : "JOIN";
        sql += $$"""
            , lines AS MATERIALIZED (
                SELECT i.source_account, i.scope_base, i.entity_key, upper(nullif(btrim(i.asin), '')) AS asin,
                       i.quantity_ordered AS units
                FROM heads h JOIN mart.sale_order_items i USING (source_account, scope_base, entity_key)
                WHERE i.market_id = h.market_id AND i.purchase_day BETWEEN @start AND @end {{predicate}}
            ), matched_orders AS MATERIALIZED (
                SELECT h.code, h.weekday, h.hour, h.source_account, h.scope_base, h.entity_key, coalesce(sum(l.units), 0) AS units
                FROM heads h {{headJoin}} lines l USING (source_account, scope_base, entity_key)
                GROUP BY 1, 2, 3, 4, 5, 6
            )
            """;
        return await Rows(db, sql + (endpoint == Endpoint.Cell ? CellSql : BoardSql), args, ct);
    }

    private const string HeadCtes = """
        WITH shops AS MATERIALIZED (
            SELECT source_account, market_id, min(country_code) AS code FROM mart.shops
            WHERE nullif(market_id, '') IS NOT NULL AND country_code = ANY(@countries)
            GROUP BY source_account, market_id
        ), eligible AS (
            SELECT s.code, o.source_account, o.market_id, o.scope_base, o.entity_key,
                   extract(isodow FROM o.purchase_day)::int - 1 AS weekday,
                   CASE WHEN o.purchase_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} ([01][0-9]|2[0-3]):[0-9]{2}:[0-9]{2}'
                        THEN substring(o.purchase_date FROM 12 FOR 2)::int END AS hour
            FROM mart.sale_orders o JOIN shops s USING (source_account, market_id)
            WHERE o.purchase_day BETWEEN @start AND @end AND o.purchase_day <> ALL(@excluded)
              AND o.order_status IS DISTINCT FROM 4 AND o.bogus_flag IS DISTINCT FROM true
        )
        """;

    private const string CategoryOrderLines = """
        , order_lines AS MATERIALIZED (
            SELECT h.code, h.weekday, h.hour, i.source_account, i.scope_base, i.entity_key, i.market_id,
                   i.purchase_day, upper(btrim(i.asin)) AS asin, i.quantity_ordered AS units
            FROM heads h JOIN mart.sale_order_items i USING (source_account, market_id, scope_base, entity_key)
            WHERE i.purchase_day BETWEEN @start AND @end
        )
        """;

    // Keep the published label string until the query needs individual members.
    private const string CategoryFacts = """
        , facts AS MATERIALIZED (
            SELECT DISTINCT f.source_account, f.market_id, f.business_date, upper(btrim(f.asin)) AS asin, f.category
            FROM mart.reporting_sales_daily f JOIN shops s USING (source_account, market_id)
            WHERE f.source_key = 'salesAnalysis' AND f.dimension = 'asin' AND f.asin IS NOT NULL
              AND f.category IS NOT NULL AND f.business_date BETWEEN @start AND @end AND f.business_date <> ALL(@excluded)
        ), members AS MATERIALIZED (
            SELECT DISTINCT t.category, btrim(member) AS label FROM (SELECT DISTINCT category FROM facts) t
            CROSS JOIN LATERAL unnest(string_to_array(replace(t.category, '，', ','), ',')) member
            WHERE nullif(btrim(member), '') IS NOT NULL
        )
        """;
    private const string KeyMatch = "ON k.source_account = i.source_account AND k.market_id = i.market_id "
        + "AND k.business_date = i.purchase_day AND k.asin = i.asin";
    private const string ClassifiedKeys = """
        , keys AS MATERIALIZED (
            SELECT DISTINCT source_account, market_id, business_date, asin FROM facts
            WHERE category IN (SELECT category FROM members)
        )
        """;
    private const string CategoryKeys = """
        , accepted AS MATERIALIZED (
            SELECT DISTINCT source_account, member_category AS label FROM mart.sales_category_descendants
            WHERE selected_category = @value
            UNION SELECT DISTINCT source_account, @value::text FROM shops
        ), accepted_strings AS MATERIALIZED (
            SELECT DISTINCT a.source_account, m.category FROM accepted a JOIN members m USING (label)
        ), keys AS MATERIALIZED (
            SELECT DISTINCT f.source_account, f.market_id, f.business_date, f.asin FROM facts f
            JOIN accepted_strings a USING (source_account, category)
        )
        """;
    private const string BoardSql = """

        SELECT code, weekday, hour, count(*) AS orders, sum(units) AS units
        FROM matched_orders GROUP BY code, weekday, hour
        """;

    // De-duplicate the order/category pair after expanding every matching line to its ancestors.
    private const string CategoryCountsSql = """
        , order_strings AS MATERIALIZED (
            SELECT DISTINCT i.source_account, i.scope_base, i.entity_key, k.category
            FROM order_lines i LEFT JOIN (
                SELECT * FROM facts WHERE category IN (SELECT category FROM members)
            ) k
        """ + " " + KeyMatch + """
        ), order_labels AS MATERIALIZED (
            SELECT DISTINCT o.source_account, o.scope_base, o.entity_key, m.label
            FROM order_strings o LEFT JOIN members m USING (category)
        ), ancestors AS MATERIALIZED (
            SELECT DISTINCT source_account, member_category AS label, selected_category AS id
            FROM mart.sales_category_descendants
        ), order_categories AS (
            SELECT source_account, scope_base, entity_key, coalesce(label, '__uncategorized__') AS id FROM order_labels
            UNION
            SELECT o.source_account, o.scope_base, o.entity_key, a.id FROM order_labels o
            JOIN ancestors a USING (source_account, label)
        ), totals AS (
            SELECT id, count(*) AS orders FROM order_categories GROUP BY id
        ), known_ids AS (
            SELECT coalesce(label, '__uncategorized__') AS id FROM order_labels
            UNION
            SELECT p.category FROM mart.product_categories p
            WHERE p.state = 'Active' AND EXISTS (SELECT 1 FROM shops s WHERE s.source_account = p.source_account)
        )
        SELECT id, orders FROM totals
        WHERE CASE WHEN id IN (SELECT id FROM known_ids) THEN true
                   ELSE id IN (SELECT id FROM (
        """ + CategoryOptionsSql + """

                   ) options) END
        """;

    private const string CellSql = """
        , order_asins AS MATERIALIZED (
            SELECT source_account, scope_base, entity_key, asin, sum(units) AS units
            FROM lines WHERE asin IS NOT NULL GROUP BY 1, 2, 3, 4
        ), asin_counts AS MATERIALIZED (
            SELECT asin, count(*) AS orders, coalesce(sum(units), 0) AS units FROM order_asins GROUP BY asin
        ), top_asins AS MATERIALIZED (
            SELECT * FROM asin_counts ORDER BY orders DESC, asin COLLATE "C" LIMIT 10
        ), top_markets AS MATERIALIZED (
            SELECT DISTINCT a.asin, h.source_account, h.market_id
            FROM top_asins t JOIN order_asins a USING (asin) JOIN heads h USING (source_account, scope_base, entity_key)
        ), titles AS (
            SELECT DISTINCT ON (m.asin) m.asin, btrim(l.title) AS title
            FROM top_markets m JOIN mart.listings l ON l.source_account = m.source_account AND l.market_id = m.market_id
                AND upper(btrim(l.asin)) = m.asin
            WHERE nullif(btrim(l.title), '') IS NOT NULL
            ORDER BY m.asin, l.published_at DESC NULLS LAST, btrim(l.title) COLLATE "C"
        )
        SELECT 'asin' AS kind, t.asin AS id, l.title, t.orders, t.units FROM top_asins t LEFT JOIN titles l USING (asin)
        UNION ALL
        SELECT 'other', NULL, NULL, coalesce(sum(a.orders), 0), coalesce(sum(a.units), 0)
        FROM asin_counts a LEFT JOIN top_asins t USING (asin) WHERE t.asin IS NULL
        UNION ALL
        SELECT 'site', code, NULL, count(*), sum(units) FROM matched_orders GROUP BY code
        """;

    private static object CellResult(List<Dictionary<string, object?>> rows, Dictionary<string, object?>[] selected)
    {
        var asins = rows.Where(r => r.S("kind") == "asin").Select(r =>
        {
            var count = RowCount(r);
            return new { asin = r.S("id"), title = r.S("title"), count.Orders, count.Units };
        }).OrderByDescending(a => a.Orders).ThenBy(a => a.asin, StringComparer.Ordinal).ToArray();
        var counts = rows.Where(r => r.S("kind") == "site").ToDictionary(r => r.S("id")!, RowCount);
        var sites = selected.Select(r =>
        {
            var code = r.S("code")!;
            var count = counts.GetValueOrDefault(code);
            return new { code, label = r.S("label"), count.Orders, count.Units };
        }).OrderByDescending(s => s.Orders).ThenBy(s => s.code, StringComparer.Ordinal).ToArray();
        var total = counts.Values.Aggregate(default(Count), (sum, count) => sum + count);
        var other = rows.FirstOrDefault(r => r.S("kind") == "other");
        return new { total, asins, otherAsins = other is null ? default(Count) : RowCount(other), sites };
    }
}
