BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE VIEW mart.inventory_shipment_lines AS
-- The current entity may live on an older page than its scope's current batch.
WITH heads AS (
    SELECT DISTINCT ON (h.source_account, h.dataset, h.entity_key)
           h.source_account, h.dataset, h.entity_key, h.batch_id, h.page_no,
           h.record_path, b.finished_at
    FROM raw.entity_head h
    JOIN raw.collection_batch b USING (source_account, dataset, batch_id)
    WHERE h.dataset IN ('api_151', 'api_142') AND b.status = 'published'
    ORDER BY h.source_account, h.dataset, h.entity_key, h.batch_id DESC,
             h.scope_base, h.page_no, h.record_path
), entities AS (
    SELECT h.*, p.payload #> h.record_path AS doc
    FROM heads h JOIN raw.api_151_shipment_page p USING (dataset, batch_id, page_no)
    UNION ALL
    SELECT h.*, p.payload #> h.record_path AS doc
    FROM heads h JOIN raw.api_142_delivery_page p USING (dataset, batch_id, page_no)
), documents AS (
    SELECT source_account, dataset, batch_id, finished_at, doc,
           CASE WHEN dataset = 'api_151' THEN doc->'shipmentId' ELSE doc->'code' END AS identity_key
    FROM entities
    WHERE jsonb_typeof(doc->'id') IN ('number', 'string') AND btrim(doc->>'id') <> ''
      AND CASE WHEN pg_input_is_valid(entity_key, 'jsonb')
               THEN entity_key::jsonb = jsonb_build_array(doc->'marketId', doc->'id') END
    UNION ALL
    -- 143 is a scope publication. Only accept codes requested from its parent.
    SELECT c.source_account, c.dataset, c.batch_id, b.finished_at, d.doc, d.doc->'code'
    FROM raw.current_batch c
    JOIN raw.collection_batch b USING (source_account, dataset, batch_id, scope_key)
    JOIN raw.api_143_delivery_query p USING (dataset, batch_id)
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(p.payload->'data') = 'array' THEN p.payload->'data' END
    ) d(doc)
    WHERE c.dataset = 'api_143' AND c.status = 'published' AND b.status = 'published'
      AND jsonb_typeof(p.request_parameters->'deliveryCodes') = 'array'
      AND (p.request_parameters->'deliveryCodes') ? (d.doc->>'code')
), versions AS (
    SELECT source_account, dataset, identity_key #>> '{}' AS code, finished_at, doc,
           dense_rank() OVER (PARTITION BY source_account, dataset, identity_key
                              ORDER BY batch_id DESC) AS version_rank
    FROM documents
    WHERE jsonb_typeof(identity_key) = 'string' AND btrim(identity_key #>> '{}') <> ''
), latest AS (
    -- Compare only consumed fields within the newest batch. Never revive an older version.
    SELECT DISTINCT source_account, dataset, code, finished_at,
           CASE WHEN dataset = 'api_151' THEN doc->>'warehouseId' END AS warehouse_id,
           CASE WHEN dataset = 'api_151' AND jsonb_typeof(doc->'status') = 'string'
                THEN doc->>'status' END AS status,
           CASE WHEN dataset = 'api_151' THEN doc->'shipmentDetailVos' END AS items,
           CASE WHEN dataset = 'api_151' THEN doc->'dlCodeList' END AS delivery_codes,
           CASE WHEN dataset = 'api_151' THEN doc->>'receivingAt' END AS receiving_at,
           CASE WHEN dataset = 'api_142' THEN doc->'shipmentIdList' END AS shipment_ids,
           CASE WHEN dataset <> 'api_151' THEN doc->>'confirmShipmentDate' END AS shipped,
           CASE WHEN dataset <> 'api_151' THEN doc->>'expectArrivalDate' END AS expected,
           CASE WHEN dataset <> 'api_151' THEN doc->>'actualArrivalDate' END AS arrived
    FROM versions
    WHERE version_rank = 1
), current_docs AS (
    SELECT *, count(*) OVER (PARTITION BY source_account, dataset, code) AS variants
    FROM latest
), shipments AS (
    SELECT s.source_account, s.warehouse_id, s.code AS document_code, s.finished_at AS observed_at,
           s.items, s.status, s.receiving_at,
           CASE WHEN upper(btrim(s.status)) IN ('WORKING', 'READY_TO_SHIP') THEN 'pending'
                WHEN upper(btrim(s.status)) IN ('SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'CHECKED_IN', 'RECEIVING') THEN 'active'
                WHEN upper(btrim(s.status)) = 'CLOSED' THEN 'closed'
                ELSE 'unknown' END AS bucket,
           links.delivery_code, links.ambiguous
    FROM current_docs s
    CROSS JOIN LATERAL (
        SELECT CASE WHEN count(DISTINCT value) = 1 AND bool_and(valid)
                    THEN min(value #>> '{}') END AS delivery_code,
               count(DISTINCT value) > 1 OR bool_or(NOT valid) AS ambiguous
        FROM (
            SELECT value, jsonb_typeof(value) = 'string' AND btrim(value #>> '{}') <> '' AS valid
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.delivery_codes) = 'array'
                                           THEN s.delivery_codes END)
        ) refs
    ) links
    WHERE s.dataset = 'api_151' AND s.variants = 1
      AND s.warehouse_id IN ('21', '22', '37', '38')
      AND (s.status IS NULL OR upper(btrim(s.status)) NOT IN ('CANCELLED', 'DELETED'))
), linked AS (
    SELECT s.*, a.code IS NOT NULL OR b.code IS NOT NULL AS matched,
           s.ambiguous OR a.variants > 1 OR b.variants > 1 OR
           (a.shipment_ids IS NOT NULL AND a.shipment_ids NOT IN ('null'::jsonb, '[]'::jsonb)
            AND NOT (a.shipment_ids @> jsonb_build_array(jsonb_build_object('code', s.document_code)))) AS link_conflict,
           a.shipped AS list_ship, a.expected AS list_eta, a.arrived AS list_arrival,
           b.shipped AS detail_ship, b.expected AS detail_eta, b.arrived AS detail_arrival
    FROM shipments s
    LEFT JOIN (SELECT DISTINCT ON (source_account, code) * FROM current_docs WHERE dataset = 'api_142') a
      ON a.source_account = s.source_account AND a.code = s.delivery_code
    LEFT JOIN (SELECT DISTINCT ON (source_account, code) * FROM current_docs WHERE dataset = 'api_143') b
      ON b.source_account = s.source_account AND b.code = s.delivery_code
), milestones AS (
    -- Reconcile the two delivery sources per milestone. Never infer one event from another.
    SELECT l.*, dates.days->>'ship' AS ship_day, dates.days->>'eta' AS eta_day,
           dates.days->>'arrival' AS arrival_day, dates.days->>'receipt' AS receipt_day,
           dates.date_conflict
    FROM linked l
    CROSS JOIN LATERAL (
        SELECT jsonb_object_agg(event, day_value) FILTER (WHERE NOT conflict) AS days,
               bool_or(conflict) AS date_conflict
        FROM (
            SELECT event, min(left(raw_date, 10)) AS day_value,
                   count(DISTINCT left(raw_date, 10)) > 1 AS conflict
            FROM (VALUES ('ship', l.list_ship), ('ship', l.detail_ship),
                         ('eta', l.list_eta), ('eta', l.detail_eta),
                         ('arrival', l.list_arrival), ('arrival', l.detail_arrival),
                         ('receipt', l.receiving_at)) AS events(event, raw_date)
            WHERE (event = 'receipt' OR l.link_conflict IS NOT TRUE)
              AND raw_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}($|[ T])'
              AND pg_input_is_valid(left(raw_date, 10), 'date')
            GROUP BY event
        ) reconciled
    ) dates
), staged AS (
    SELECT m.*,
           CASE WHEN bucket <> 'active' OR link_conflict OR date_conflict
                  OR arrival_day < ship_day OR receipt_day < ship_day OR receipt_day < arrival_day
                    THEN 'unknown'
                WHEN arrival_day IS NOT NULL OR receipt_day IS NOT NULL THEN 'arrived'
                WHEN ship_day IS NOT NULL AND upper(btrim(status)) IN ('SHIPPED', 'IN_TRANSIT')
                    THEN 'shipped'
                ELSE 'unknown' END AS stage
    FROM milestones m
), lines AS (
    SELECT s.*, line.line_id, line.sku, line.declared, line.received
    FROM staged s
    CROSS JOIN LATERAL (
        -- Repeated identical rows count once. Conflicting copies of one id are not additive.
        SELECT *, count(*) OVER (PARTITION BY line_id) AS copies
        FROM (
            SELECT DISTINCT item->>'id' AS line_id, item->>'sku' AS sku,
                   CASE WHEN item->>'quantityShipped' ~ '^[0-9]+([.][0-9]+)?$'
                         AND pg_input_is_valid(item->>'quantityShipped', 'numeric')
                        THEN (item->>'quantityShipped')::numeric END AS declared,
                   CASE WHEN item->>'quantityReceived' ~ '^[0-9]+([.][0-9]+)?$'
                         AND pg_input_is_valid(item->>'quantityReceived', 'numeric')
                        THEN (item->>'quantityReceived')::numeric END AS received
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.items) = 'array'
                                           THEN s.items END) AS entries(item)
            WHERE jsonb_typeof(item->'id') IN ('number', 'string') AND btrim(item->>'id') <> ''
              AND jsonb_typeof(item->'sku') = 'string' AND btrim(item->>'sku') <> ''
        ) distinct_lines
    ) line
    WHERE line.copies = 1
)
SELECT source_account, warehouse_id, sku, 'shipment'::text AS kind, document_code, line_id, observed_at,
       jsonb_build_object(
           'shipmentId', document_code, 'warehouseId', warehouse_id,
           'id', line_id, 'sku', sku, 'status', status, 'bucket', bucket,
           'quantityShipped', declared::text, 'quantityReceived', received::text,
           'inTransit', CASE WHEN bucket = 'active' AND declared IS NOT NULL AND received IS NOT NULL
                             THEN greatest(declared - received, 0)::text END,
           'overReceived', CASE WHEN bucket = 'active' AND declared IS NOT NULL AND received IS NOT NULL
                                THEN greatest(received - declared, 0)::text END,
           'closedShortage', CASE WHEN bucket = 'closed' AND declared IS NOT NULL AND received IS NOT NULL
                                  THEN greatest(declared - received, 0)::text END,
           'closedOverReceived', CASE WHEN bucket = 'closed' AND declared IS NOT NULL AND received IS NOT NULL
                                       THEN greatest(received - declared, 0)::text END,
           'deliveryCode', delivery_code, 'confirmShipmentDate', ship_day,
           'expectArrivalDate', eta_day, 'actualArrivalDate', arrival_day,
           'receivingAt', receipt_day, 'stage', stage,
           'gaps', array_remove(ARRAY[
               CASE WHEN bucket = 'unknown' THEN 'unknownStatus' END,
               CASE WHEN declared IS NULL THEN 'missingQuantityShipped' END,
               CASE WHEN received IS NULL THEN 'missingQuantityReceived' END,
               CASE WHEN link_conflict THEN 'ambiguousDelivery'
                    WHEN NOT matched THEN 'missingDelivery' END,
               CASE WHEN date_conflict THEN 'conflictingDates' END,
               CASE WHEN ship_day IS NULL THEN 'missingConfirmShipmentDate' END,
               CASE WHEN eta_day IS NULL THEN 'missingExpectArrivalDate' END,
               CASE WHEN arrival_day IS NULL THEN 'missingActualArrivalDate' END,
               CASE WHEN receipt_day IS NULL THEN 'missingReceivingAt' END,
               CASE WHEN bucket = 'active' AND stage = 'unknown' THEN 'unknownStage' END
           ], NULL)
       ) AS detail
FROM lines;

COMMENT ON VIEW mart.inventory_shipment_lines IS
 'Published api_151 shipmentId / detail id by account, raw header warehouseId. Dates from linked 142/143 deliveries. receivingAt marks receipt start only.';

GRANT SELECT ON mart.inventory_shipment_lines TO yfn_reader;
COMMIT;
