-- Read-only. Expect zero violations in every column. Coverage counts can be zero.
BEGIN READ ONLY;

WITH evidence AS (
    SELECT source_account, warehouse_id, sku, kind, document_code, line_id, observed_at,
           detail, detail->>'bucket' AS bucket, detail->>'stage' AS stage,
           upper(btrim(detail->>'status')) AS status, detail->'gaps' AS gaps,
           (detail->>'quantityShipped')::numeric AS declared,
           (detail->>'quantityReceived')::numeric AS received,
           (detail->>'inTransit')::numeric AS transit,
           (detail->>'overReceived')::numeric AS excess,
           (detail->>'closedShortage')::numeric AS closed_short,
           (detail->>'closedOverReceived')::numeric AS closed_excess,
           count(*) OVER (PARTITION BY source_account, document_code, line_id) AS copies
    FROM mart.inventory_shipment_lines
), classified AS (
    SELECT *, declared IS NOT NULL AND received IS NOT NULL AS known,
           CASE WHEN status IN ('WORKING', 'READY_TO_SHIP') THEN 'pending'
                WHEN status IN ('SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'CHECKED_IN', 'RECEIVING') THEN 'active'
                WHEN status = 'CLOSED' THEN 'closed'
                ELSE 'unknown' END AS expected_bucket
    FROM evidence
)
SELECT count(*) AS rows_checked,
       count(*) FILTER (WHERE NOT known) AS missing_quantity_cases,
       count(*) FILTER (WHERE bucket = 'active' AND received > declared) AS over_receipt_cases,
       count(*) FILTER (WHERE bucket = 'closed' AND received <> declared) AS closed_discrepancy_cases,
       count(*) FILTER (WHERE copies > 1) AS duplicate_lines,
       count(*) FILTER (WHERE kind IS DISTINCT FROM 'shipment' OR observed_at IS NULL
           OR nullif(btrim(source_account), '') IS NULL OR nullif(btrim(document_code), '') IS NULL
           OR nullif(btrim(line_id), '') IS NULL OR nullif(btrim(sku), '') IS NULL
           OR warehouse_id IS NULL OR warehouse_id NOT IN ('21', '22', '37', '38')
           OR document_code IS DISTINCT FROM detail->>'shipmentId'
           OR warehouse_id IS DISTINCT FROM detail->>'warehouseId'
           OR sku IS DISTINCT FROM detail->>'sku' OR line_id IS DISTINCT FROM detail->>'id') AS invalid_identity,
       count(*) FILTER (WHERE status IN ('CANCELLED', 'DELETED')
           OR bucket IS DISTINCT FROM expected_bucket) AS invalid_status,
       count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM unnest(ARRAY['quantityShipped', 'quantityReceived', 'inTransit',
                                     'overReceived', 'closedShortage', 'closedOverReceived']) AS fields(key)
           WHERE detail->key IS NULL OR jsonb_typeof(detail->key) NOT IN ('string', 'null')
              OR detail->>key !~ '^[0-9]+([.][0-9]+)?$'
       )) AS invalid_decimal_fields,
       count(*) FILTER (WHERE bucket = 'active' AND known AND
           (transit IS DISTINCT FROM greatest(declared - received, 0)
            OR excess IS DISTINCT FROM greatest(received - declared, 0))) AS invalid_active_balance,
       count(*) FILTER (WHERE (bucket <> 'active' OR NOT known)
           AND (transit IS NOT NULL OR excess IS NOT NULL)) AS invalid_active_inclusion,
       count(*) FILTER (WHERE bucket = 'closed' AND known AND
           (closed_short IS DISTINCT FROM greatest(declared - received, 0)
            OR closed_excess IS DISTINCT FROM greatest(received - declared, 0))) AS invalid_closed_balance,
       count(*) FILTER (WHERE (bucket <> 'closed' OR NOT known)
           AND (closed_short IS NOT NULL OR closed_excess IS NOT NULL)) AS invalid_closed_inclusion,
       count(*) FILTER (WHERE jsonb_typeof(gaps) IS DISTINCT FROM 'array'
           OR (gaps ? 'missingQuantityShipped') IS DISTINCT FROM (declared IS NULL)
           OR (gaps ? 'missingQuantityReceived') IS DISTINCT FROM (received IS NULL)
           OR (gaps ? 'unknownStatus') IS DISTINCT FROM (bucket = 'unknown')
           OR (gaps ? 'unknownStage') IS DISTINCT FROM (bucket = 'active' AND stage = 'unknown')) AS invalid_gaps,
       count(*) FILTER (WHERE stage IS NULL OR stage NOT IN ('shipped', 'arrived', 'unknown')
           OR (stage <> 'unknown' AND (bucket <> 'active' OR gaps ?| ARRAY['ambiguousDelivery', 'conflictingDates']))
           OR (stage = 'shipped' AND (detail->>'confirmShipmentDate' IS NULL
               OR detail->>'actualArrivalDate' IS NOT NULL OR detail->>'receivingAt' IS NOT NULL))
           OR (stage = 'arrived' AND detail->>'actualArrivalDate' IS NULL
               AND detail->>'receivingAt' IS NULL)) AS invalid_stage
FROM classified;

ROLLBACK;
