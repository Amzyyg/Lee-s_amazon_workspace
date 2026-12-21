using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

internal static class InventoryReconciliationQueries
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record PageRequest(string Kind, string GroupBy, PageKey[] Keys);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record PageKey(string SourceAccount, [property: JsonRequired] string? WarehouseId, string Sku);

    private static string? PageKeys(PageRequest request)
    {
        static bool Exact(string? value) => value is { Length: > 0 and <= 200 } &&
            value == value.Trim() && !value.Any(char.IsControl);

        if (request.Kind is not ("domestic" or "fba") || request.GroupBy is not ("warehouse" or "sku") ||
            (request.Kind == "fba" && request.GroupBy == "sku") || request.Keys is not { Length: >= 1 and <= 100 })
            return null;
        foreach (var key in request.Keys)
        {
            if (key is null || !Exact(key.SourceAccount) || !Exact(key.Sku) ||
                (request.GroupBy == "sku" ? key.WarehouseId is not null : !Exact(key.WarehouseId)) ||
                (request.Kind == "fba" && key.WarehouseId is not ("21" or "22" or "37" or "38")))
                return null;
        }
        return JsonSerializer.Serialize(request.Keys.Distinct().Select(key => new
        {
            source_account = key.SourceAccount, warehouse_id = key.WarehouseId, sku = key.Sku
        }));
    }

    internal static async Task<IResult> Page(PageRequest request, WorkbenchDbContext db, CancellationToken ct)
    {
        var keys = PageKeys(request);
        if (keys is null)
            return Results.BadRequest(new { title = "Invalid inventory page keys." });
        var args = new Dictionary<string, object?>
        {
            ["keys"] = keys, ["gapsOnly"] = false, ["take"] = 100, ["skip"] = 0L
        };
        var sql = ScopedComparisonSql(request.Kind == "fba", request.GroupBy == "sku", true);
        return await Compare(db, sql, args, request.Kind, request.GroupBy, 1, 100, ct);
    }

    internal static async Task<IResult> Get(HttpRequest request, WorkbenchDbContext db, CancellationToken ct)
    {
        var query = request.Query;
        foreach (var key in new[] { "kind", "groupBy", "sourceAccount", "warehouseId", "sku", "gapsOnly", "page", "pageSize" })
        {
            if (query.TryGetValue(key, out var values) &&
                (values.Count != 1 || string.IsNullOrWhiteSpace(values[0]) ||
                 values[0]!.Length > 200 || values[0]!.Any(char.IsControl)))
                return Results.BadRequest(new { title = $"Invalid {key}." });
        }

        var kind = query["kind"].FirstOrDefault();
        if (kind is not ("domestic" or "fba"))
            return Results.BadRequest(new { title = "One inventory kind is required." });
        var fba = kind == "fba";
        var warehouse = query["warehouseId"].FirstOrDefault();
        var groupBy = query["groupBy"].FirstOrDefault() ?? "warehouse";
        if (groupBy is not ("warehouse" or "sku") || (groupBy == "sku" && (fba || warehouse is not null)))
            return Results.BadRequest(new { title = "Invalid inventory grouping." });
        if (fba && warehouse is not (null or "21" or "22" or "37" or "38"))
            return Results.BadRequest(new { title = "Invalid shipment warehouse." });
        var gapsOnly = false;
        if (query.TryGetValue("gapsOnly", out var gaps) && !bool.TryParse(gaps[0], out gapsOnly))
            return Results.BadRequest(new { title = "Invalid gapsOnly." });
        var page = 1;
        var pageSize = 25;
        if (query.TryGetValue("page", out var pages) &&
            (!int.TryParse(pages[0], NumberStyles.None, CultureInfo.InvariantCulture, out page) || page < 1))
            return Results.BadRequest(new { title = "Invalid page." });
        if (query.TryGetValue("pageSize", out var sizes) &&
            (!int.TryParse(sizes[0], NumberStyles.None, CultureInfo.InvariantCulture, out pageSize)
                || pageSize is < 1 or > 100))
            return Results.BadRequest(new { title = "Invalid page size." });

        var args = new Dictionary<string, object?>
        {
            ["account"] = query["sourceAccount"].FirstOrDefault(), ["warehouse"] = warehouse,
            ["sku"] = query["sku"].FirstOrDefault(), ["gapsOnly"] = gapsOnly,
            ["take"] = pageSize, ["skip"] = (page - 1L) * pageSize
        };
        return await Compare(db, ComparisonSql(fba, groupBy == "sku"), args, kind, groupBy, page, pageSize, ct);
    }

    private static async Task<IResult> Compare(WorkbenchDbContext db, string sql, Dictionary<string, object?> args,
        string kind, string groupBy, int page, int pageSize, CancellationToken ct)
    {
        try
        {
            var result = (await Rows(db, sql, args, ct))[0];
            return Results.Ok(new
            {
                kind, groupBy, coverage = "observedOnly", total = result["total"], page, pageSize,
                summary = JsonSerializer.Deserialize<JsonElement>(result.S("summary")!),
                rows = JsonSerializer.Deserialize<JsonElement>(result.S("rows")!)
            });
        }
        catch (NpgsqlException)
        {
            return Results.Problem(title: "Inventory reconciliation is unavailable.", statusCode: 503);
        }
    }

    // The order view owns line identity and both stage calculations. Explicit
    // cancellations remain visible in counts only.
    private const string PurchaseLines = """
        SELECT source_account, warehouse_id, sku, observed_at, detail->'gaps' AS gaps,
               (detail->>'missingHeader')::boolean AS missing_header,
               (detail->>'orderedQuantity')::numeric AS ordered,
               (detail->>'deliveredQuantity')::numeric AS delivered,
               (detail->>'receivedQuantity')::numeric AS received,
               (detail->>'undeliveredQuantity')::numeric AS undelivered,
               (detail->>'deliveredNotReceivedQuantity')::numeric AS awaiting_receipt,
               concat_ws('|', detail->>'status', detail->>'statusName',
                          detail->>'lineStatus', detail->>'lineStatusName')
                   ~* '(^|[|])[ ]*(已?取消|已?作废|CANCEL(LED|ED)?|VOID(ED)?)[ ]*([|]|$)' AS cancelled,
               coalesce(detail->>'statusName', detail->>'status', '') AS order_state,
               coalesce(detail->>'lineStatusName', detail->>'lineStatus', '') AS line_state
        FROM scoped
        """;

    private const string PurchaseTotals = """
        sum(undelivered) FILTER (WHERE NOT cancelled AND undelivered >= 0) AS observed,
        bool_or(NOT cancelled AND (undelivered IS NULL OR undelivered < 0)) AS partial_observation,
        sum(ordered) FILTER (WHERE NOT cancelled) AS "orderedQuantity",
        sum(delivered) FILTER (WHERE NOT cancelled) AS "deliveredQuantity",
        sum(received) FILTER (WHERE NOT cancelled) AS "receivedQuantity",
        sum(undelivered) FILTER (WHERE NOT cancelled) AS "undeliveredQuantity",
        sum(awaiting_receipt) FILTER (WHERE NOT cancelled) AS "deliveredNotReceivedQuantity",
        count(*) FILTER (WHERE missing_header) AS missing_headers,
        count(*) FILTER (WHERE cancelled) AS cancelled_rows,
        count(*) FILTER (WHERE unknown_status) AS unknown_rows,
        count(*) FILTER (WHERE missing_header OR unknown_status OR gaps <> '[]'::jsonb
                         OR undelivered IS NULL OR awaiting_receipt IS NULL) AS incomplete
        """;

    // Numeric status codes alone have no verified open-order meaning.
    private const string PurchaseStates = """
        SELECT *, NOT cancelled AND (
            order_state !~* '^(OPEN|PENDING|APPROVED|COMPLETED|CLOSED|待审核|已审核|待交货|部分交货|已交货|已完成|已关闭)$'
            OR line_state !~* '^(OPEN|PENDING|APPROVED|COMPLETED|CLOSED|待审核|已审核|待交货|部分交货|已交货|已完成|已关闭)$'
        ) AS unknown_status
        FROM lines
        """;

    private const string ShipmentLines = """
        SELECT source_account, warehouse_id, sku, observed_at, detail->'gaps' AS gaps,
               detail->>'bucket' AS bucket, detail->>'stage' AS stage,
               (detail->>'quantityShipped')::numeric AS shipped,
               (detail->>'inTransit')::numeric AS transit,
               (detail->>'overReceived')::numeric AS over_received,
               (detail->>'closedShortage')::numeric AS shortage,
               (detail->>'closedOverReceived')::numeric AS closed_over
        FROM scoped
        """;

    private const string ShipmentTotals = """
        sum(transit) FILTER (WHERE bucket = 'active') AS observed,
        bool_or(bucket = 'active' AND transit IS NULL) AS partial_observation,
        sum(shipped) FILTER (WHERE bucket = 'pending') AS "pendingShipment",
        sum(transit) FILTER (WHERE bucket = 'active' AND stage = 'shipped') AS "shippedNotArrived",
        sum(transit) FILTER (WHERE bucket = 'active' AND stage = 'arrived') AS "arrivedNotReceived",
        sum(transit) FILTER (WHERE bucket = 'active' AND stage = 'unknown') AS "unknownStage",
        sum(over_received) FILTER (WHERE bucket = 'active') AS "overReceived",
        sum(shortage) FILTER (WHERE bucket = 'closed') AS "closedShortage",
        sum(closed_over) FILTER (WHERE bucket = 'closed') AS "closedOverReceived",
        0 AS missing_headers, 0 AS cancelled_rows,
        count(*) FILTER (WHERE bucket = 'unknown') AS unknown_rows,
        count(*) FILTER (WHERE gaps <> '[]'::jsonb OR bucket = 'unknown'
                         OR (bucket = 'active' AND (transit IS NULL OR stage = 'unknown'))
                         OR (bucket = 'pending' AND shipped IS NULL)
                         OR (bucket = 'closed' AND (shortage IS NULL OR closed_over IS NULL))) AS incomplete
        """;

    private static string ComparisonSql(bool fba, bool bySku) => ScopedComparisonSql(fba, bySku, false);

    private static string ScopedComparisonSql(bool fba, bool bySku, bool batch)
    {
        var keys = bySku ? "source_account, sku" : "source_account, warehouse_id, sku";
        var warehouseId = bySku ? "NULL::text AS warehouse_id" : "warehouse_id";
        var keyedEvidence = bySku ? "evidence" : "(SELECT * FROM evidence WHERE warehouse_id IS NOT NULL)";
        var inventory = fba ? "mart.fba_inventory_current" : "mart.domestic_inventory_current";
        var erp = fba ? "inbound" : "po_quantity";
        var warehouses = fba ? "AND warehouse_id IN ('21','22','37','38')" : "";
        var view = fba ? "mart.inventory_shipment_lines" : "mart.inventory_purchase_lines";
        var kind = fba ? "shipment" : "order";
        var lines = fba ? ShipmentLines : PurchaseLines;
        var states = fba ? "SELECT * FROM lines" : PurchaseStates;
        var evidenceTotals = fba ? ShipmentTotals : PurchaseTotals;
        string[] fields = fba
            ? ["pendingShipment", "shippedNotArrived", "arrivedNotReceived", "unknownStage",
               "overReceived", "closedShortage", "closedOverReceived"]
            : ["orderedQuantity", "deliveredQuantity", "receivedQuantity", "undeliveredQuantity",
               "deliveredNotReceivedQuantity"];
        var stages = string.Join(", ", fields.Select(k =>
            $"CASE WHEN s.stock_present IS NULL OR s.unit IS NOT NULL THEN e.\"{k}\" END AS \"{k}\""));
        var discrepancies = fba ? """OR "overReceived" > 0 OR "closedShortage" > 0 OR "closedOverReceived" > 0""" : "";
        const string filters = """
            (@account::text IS NULL OR source_account = @account)
            AND (@sku::text IS NULL OR sku = @sku)
            """;
        var scope = batch ? """
            requested AS MATERIALIZED (
                SELECT source_account, warehouse_id, sku
                FROM jsonb_to_recordset(@keys::jsonb) AS k(source_account text, warehouse_id text, sku text)
            ),
            """ : "";
        var exact = $"({keys}) IN (SELECT {keys} FROM requested)";
        var stockFilter = batch ? exact : $"{filters} AND (@warehouse::text IS NULL OR warehouse_id = @warehouse)";
        var evidenceFilter = batch ? exact : $"""
            {filters}
                  AND (warehouse_id IS NULL OR ((@warehouse::text IS NULL OR warehouse_id = @warehouse)
                       {warehouses}))
            """;

        var comparison = $"""
            WITH {scope}stock AS MATERIALIZED (
                SELECT {keys}, true AS stock_present, max(published_at) AS stock_at,
                       min(u) AS first_unit, max(u) AS last_unit, count(u) < count(*) AS missing_unit,
                       CASE WHEN count(u) = count(*) AND min(u) = max(u) THEN min(u) END AS unit,
                       CASE WHEN count(balance) = count(*) AND
                                 (count(*) = 1 OR (count(u) = count(*) AND min(u) = max(u)))
                            THEN sum(balance) END AS erp
                FROM (
                    SELECT source_account, warehouse_id, sku, published_at,
                           nullif(btrim(unit), '') COLLATE "C" AS u, {erp} AS balance
                    FROM {inventory}
                    WHERE {stockFilter}
                      {warehouses}
                ) current_stock
                GROUP BY {keys}
            ), scoped AS (
                SELECT source_account, warehouse_id, sku, observed_at, detail
                FROM {view}
                WHERE kind = '{kind}' AND {evidenceFilter}
            ), lines AS (
                {lines}
            ), classified AS (
                {states}
            ), evidence AS MATERIALIZED (
                SELECT {keys}, max(observed_at) AS evidence_at,
                       count(*) FILTER (WHERE warehouse_id IS NULL) AS unmapped_rows,
                       count(*) AS evidence_rows, jsonb_agg(DISTINCT gaps) AS flags,
                       {evidenceTotals}
                FROM classified
                GROUP BY {keys}
            ), matched AS (
                SELECT source_account, {warehouseId}, sku, s.stock_present IS NULL AS stock_missing,
                       s.stock_at, s.first_unit, s.last_unit, s.missing_unit, s.unit, s.erp,
                       e.evidence_at, e.flags, e.partial_observation,
                       coalesce(e.evidence_rows, 0) AS evidence_rows,
                       coalesce(e.missing_headers, 0) AS missing_headers,
                       coalesce(e.incomplete, 0) AS incomplete,
                       coalesce(e.unknown_rows, 0) AS unknown_rows,
                       coalesce(e.cancelled_rows, 0) AS cancelled_rows,
                       CASE WHEN s.stock_present IS NULL OR s.unit IS NOT NULL THEN e.observed END AS observed,
                       {stages}
                FROM stock s FULL JOIN {keyedEvidence} e USING ({keys})
            ), compared AS MATERIALIZED (
                SELECT *, CASE WHEN first_unit <> last_unit THEN 'mixed'
                               WHEN missing_unit THEN 'missing' ELSE 'single' END AS unit_state,
                       CASE WHEN NOT partial_observation THEN erp - observed END AS difference,
                       CASE WHEN erp IS NOT NULL THEN
                           CASE WHEN observed IS NULL THEN greatest(erp, 0)
                                ELSE greatest(erp - observed, 0) END END AS positive_gap,
                       CASE WHEN erp IS NOT NULL AND observed IS NOT NULL
                            THEN greatest(observed - erp, 0) END AS excess
                FROM matched
            )
            """;

        const string units = "count(unit) = count(*) AND min(unit) = max(unit)";
        var stageSums = string.Join(", ", fields.Select(k =>
            $"CASE WHEN {units} THEN sum(\"{k}\")::text END AS \"{k}\""));
        var stageValues = string.Join(", ", fields.Select(k => $"\"{k}\"::text AS \"{k}\""));
        var measures = $"""
            count(*) AS "stockKeys", count(*) FILTER (WHERE evidence_rows = 0) AS "unmatchedKeys",
            coalesce(sum(evidence_rows), 0) AS "evidenceRows",
            coalesce(sum(incomplete), 0) AS "incompleteRows",
            CASE WHEN {units} AND count(erp) = count(*) THEN sum(erp)::text END AS "erpQuantity",
            CASE WHEN {units} THEN sum(observed)::text END AS "observedQuantity",
            CASE WHEN {units} AND count(difference) = count(*) THEN sum(difference)::text END AS difference,
            CASE WHEN {units} THEN sum(positive_gap)::text END AS "positiveGap",
            CASE WHEN {units} THEN sum(excess)::text END AS excess,
            {stageSums}
            """;
        return comparison + $"""
            , by_unit AS (
                SELECT unit, unit_state AS "unitState", {measures}
                FROM compared WHERE NOT stock_missing
                GROUP BY unit, unit_state
            ), summary AS (
                SELECT {measures},
                       (SELECT coalesce(jsonb_agg(b ORDER BY b.unit, b."unitState"), '[]'::jsonb)
                        FROM by_unit b) AS "byUnit",
                       CASE WHEN count(*) = 0 THEN NULL
                            WHEN min(first_unit) <> max(last_unit) THEN 'mixed'
                            WHEN bool_or(missing_unit) THEN 'missing' ELSE 'single' END AS "unitState",
                       CASE WHEN {units} THEN min(unit) END AS unit,
                       max(stock_at) AS "stockAt", max(evidence_at) AS "evidenceAt",
                       coalesce(sum(missing_headers), 0) AS "missingHeaderRows",
                       coalesce(sum(unknown_rows), 0) AS "unknownStatusRows",
                       coalesce(sum(cancelled_rows), 0) AS "cancelledRows",
                       (SELECT count(*) FROM compared WHERE stock_missing) AS "documentOnlyKeys",
                       (SELECT coalesce(sum(evidence_rows), 0) FROM compared WHERE stock_missing) AS "documentOnlyRows",
                       (SELECT coalesce(sum(unmapped_rows), 0) FROM evidence) AS "unmappedRows",
                       ARRAY(SELECT DISTINCT flag FROM compared c,
                             LATERAL jsonb_path_query(c.flags, '$[*][*]') f(flag)
                             WHERE NOT c.stock_missing ORDER BY flag) AS gaps
                FROM compared WHERE NOT stock_missing
            ), candidates AS (
                SELECT * FROM compared
                WHERE NOT @gapsOnly OR stock_missing OR incomplete > 0 {discrepancies}
                   OR (difference IS DISTINCT FROM 0 AND (evidence_rows > 0 OR erp IS DISTINCT FROM 0 OR unit IS NULL))
            ), page_rows AS (
                SELECT source_account AS "sourceAccount", warehouse_id AS "warehouseId", sku, unit,
                       stock_missing AS "stockMissing",
                       stock_at AS "stockAt", evidence_at AS "evidenceAt",
                       evidence_rows AS "evidenceRows", missing_headers AS "missingHeaderRows",
                       incomplete AS "incompleteRows", unknown_rows AS "unknownStatusRows",
                       cancelled_rows AS "cancelledRows",
                       ARRAY(SELECT DISTINCT flag FROM jsonb_path_query(c.flags, '$[*][*]') f(flag)
                             ORDER BY flag) AS gaps,
                       erp::text AS "erpQuantity", observed::text AS "observedQuantity",
                       difference::text AS difference, positive_gap::text AS "positiveGap", excess::text AS excess,
                       {stageValues}
                FROM candidates c
                ORDER BY source_account, warehouse_id, sku
                LIMIT @take OFFSET @skip
            )
            SELECT (SELECT count(*) FROM candidates) AS total, to_jsonb(s)::text AS summary,
                   (SELECT coalesce(jsonb_agg(p ORDER BY p."sourceAccount", p."warehouseId", p.sku),
                                    '[]'::jsonb)::text FROM page_rows p) AS rows
            FROM summary s
            """;
    }
}
