BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE VIEW mart.inventory_purchase_lines AS
WITH head_pages AS (
    SELECT dataset, batch_id, page_no, payload, fetched_at FROM raw.api_120_plan_page
    WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, page_no, payload, fetched_at FROM raw.api_122_procure_page
    WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, page_no, payload, fetched_at FROM raw.api_116_lotno_page
    WHERE http_status = 200 AND response_code = '200'
), head_rows AS (
    -- An unchanged entity can still point into a previously published page.
    SELECT e.source_account, e.dataset, e.batch_id, p.fetched_at,
           false AS history, p.payload #> e.record_path AS head
    FROM raw.entity_head e
    JOIN raw.collection_batch b USING (dataset, source_account, batch_id)
    JOIN head_pages p USING (dataset, batch_id, page_no)
    WHERE b.status = 'published' AND NOT (b.scope ? 'creation_day')
    UNION ALL
    -- Creation runs publish isolated list pages without advancing entity_head.
    SELECT c.source_account, c.dataset, c.batch_id, p.fetched_at, true, r.head
    FROM raw.current_batch c
    JOIN raw.collection_batch b USING (dataset, source_account, batch_id, scope_key)
    JOIN head_pages p USING (dataset, batch_id)
    CROSS JOIN LATERAL jsonb_path_query(p.payload, 'strict $.data.rows[*]', '{}'::jsonb, true) AS r(head)
    WHERE c.status = 'published' AND b.status = 'published'
      AND b.scope ? 'creation_day' AND c.scope_key LIKE 'purchase-create-v1:%'
), latest_heads AS (
    SELECT DISTINCT ON (source_account, dataset, head->>'id')
           source_account, dataset, head->>'id' AS document_id,
           btrim(head->>'code') AS document_code, head
    FROM head_rows
    WHERE json_value(head, '$.id') ~ '^[0-9]+$'
      AND nullif(btrim(json_value(head, '$.code')), '') IS NOT NULL
    ORDER BY source_account, dataset, head->>'id', history, fetched_at DESC, batch_id DESC
), heads AS (
    -- Never pick an arbitrary parent if a code identifies multiple current IDs.
    SELECT *, count(*) OVER (PARTITION BY source_account, dataset, document_code) AS matches
    FROM latest_heads
), detail_pages AS (
    SELECT dataset, batch_id, page_no, fetched_at, request_parameters, payload FROM raw.api_119_plan_detail
    WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, page_no, fetched_at, request_parameters, payload FROM raw.api_121_procure_detail
    WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, page_no, fetched_at, request_parameters, payload FROM raw.api_115_lotno_detail
    WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, page_no, fetched_at, request_parameters, payload FROM raw.api_129_relevancepoinfo_query
    WHERE http_status = 200 AND response_code = '200'
), versions AS (
    SELECT c.source_account, c.dataset, c.batch_id, p.page_no, p.fetched_at,
           (b.scope ? 'creation_day' OR c.scope_key LIKE 'purchase-create-v1:%') AS history,
           p.payload->'data' AS doc,
           nullif(btrim(CASE WHEN c.dataset = 'api_121'
                            THEN json_value(p.request_parameters, '$.poCode')
                            ELSE json_value(p.request_parameters, '$.code') END), '') AS document_code
    FROM raw.current_batch c
    JOIN raw.collection_batch b USING (dataset, source_account, batch_id, scope_key)
    JOIN detail_pages p USING (dataset, batch_id)
    WHERE c.status = 'published' AND b.status = 'published'
), latest AS (
    -- Single-response contracts. Rank whole documents, never individual SKU rows.
    SELECT DISTINCT ON (source_account, dataset, document_code)
           source_account, dataset, document_code, fetched_at, batch_id, doc, history
    FROM versions
    WHERE document_code IS NOT NULL
    ORDER BY source_account, dataset, document_code, history, fetched_at DESC, batch_id DESC, page_no DESC
), links AS (
    -- 129 is evidence of a relationship only, at plan / PO / SKU grain.
    SELECT DISTINCT d.source_account, d.document_code AS plan_code, d.fetched_at, d.history,
           nullif(btrim(json_value(r.item, '$.poCode')), '') AS po_code,
           nullif(btrim(json_value(r.item, '$.sku')), '') AS sku
    FROM latest d
    CROSS JOIN LATERAL jsonb_path_query(d.doc, 'strict $[*]', '{}'::jsonb, true) AS r(item)
    WHERE d.dataset = 'api_129'
), current_order_ids AS (
    -- Check identity across current requests before discarding unlinked orders.
    SELECT DISTINCT d.source_account, d.document_code, claims.document_id
    FROM latest d
    CROSS JOIN LATERAL (
        SELECT d.doc->>'id' AS document_id
        UNION ALL
        SELECT n.item->>'fid'
        FROM jsonb_path_query(d.doc, 'strict $.warehouseProcureItemVos[*].procureItemVos[*]',
                              '{}'::jsonb, true) AS n(item)
        UNION ALL
        SELECT f.item->>'fid'
        FROM jsonb_path_query(d.doc, 'strict $.procureItemVos[*]', '{}'::jsonb, true) AS f(item)
    ) claims
    WHERE d.dataset = 'api_121' AND NOT d.history AND claims.document_id ~ '^[1-9][0-9]*$'
), documents AS (
    SELECT d.source_account, d.document_code, d.fetched_at, d.batch_id, d.doc, h.head, h.document_id,
           CASE d.dataset WHEN 'api_119' THEN 'plan' WHEN 'api_121' THEN 'order'
                          WHEN 'api_115' THEN 'delivery' END AS kind
    FROM latest d
    JOIN heads h ON h.source_account = d.source_account AND h.document_code = d.document_code
                AND h.dataset = CASE d.dataset WHEN 'api_119' THEN 'api_120'
                              WHEN 'api_121' THEN 'api_122' WHEN 'api_115' THEN 'api_116' END
                AND h.matches = 1
    WHERE (d.dataset = 'api_121'
           AND (NOT (d.doc ? 'id') OR d.doc->>'id' = h.document_id)
           AND (NOT (d.doc ? 'code') OR d.doc->>'code' = d.document_code))
       OR (d.doc->>'id' = h.document_id AND d.doc->>'code' = d.document_code)
    UNION ALL
    -- The link admits a document, never a quantity or a filter on its lines.
    -- Every nested line must then pass the whole-document identity check below.
    SELECT d.source_account, d.document_code, d.fetched_at, d.batch_id, d.doc, NULL::jsonb,
           i.document_id, 'order'
    FROM latest d
    JOIN current_order_ids i USING (source_account, document_code)
    WHERE d.dataset = 'api_121' AND NOT d.history
      AND (NOT (d.doc ? 'id') OR d.doc->>'id' = i.document_id)
      AND (NOT (d.doc ? 'code') OR d.doc->'code' = to_jsonb(d.document_code))
      AND EXISTS (
          SELECT 1 FROM links l
          WHERE l.source_account = d.source_account AND l.po_code = d.document_code
            AND NOT l.history AND l.sku IS NOT NULL
      )
      AND NOT EXISTS (
          SELECT 1 FROM head_rows h
          WHERE h.dataset = 'api_122' AND h.source_account = d.source_account
            AND (btrim(h.head->>'code') = d.document_code OR h.head->>'id' = i.document_id)
      )
      AND NOT EXISTS (
          SELECT 1 FROM current_order_ids other
          WHERE other.source_account = d.source_account
            AND ((other.document_id = i.document_id AND other.document_code <> d.document_code)
              OR (other.document_code = d.document_code AND other.document_id <> i.document_id))
      )
), expanded AS (
    SELECT d.source_account, d.document_code, d.document_id, d.kind, d.fetched_at, d.head, i.item,
           nullif(btrim(CASE WHEN d.kind = 'plan' THEN json_value(i.item, '$.sku')
                            ELSE json_value(i.item, '$.product') END), '') AS sku,
           CASE WHEN json_value(i.item, '$.arrivalWarehouseId') ~ '^[1-9][0-9]*$'
                THEN i.item->>'arrivalWarehouseId' END AS warehouse_id,
           CASE WHEN i.stable AND json_value(i.item, '$.id') ~ '^[0-9]+$' THEN i.item->>'id'
                WHEN d.kind = 'order' THEN concat('batch:', d.batch_id, ':', i.ordinal) END AS line_id
    FROM documents d
    CROSS JOIN LATERAL (
        SELECT v.item, v.ordinal, true AS stable
        FROM jsonb_path_query(d.doc, CASE d.kind
            WHEN 'plan' THEN 'strict $.planItemVoList[*]'::jsonpath
            WHEN 'delivery' THEN 'strict $.lotnoItemVOList[*]'::jsonpath END, '{}'::jsonb, true)
            WITH ORDINALITY AS v(item, ordinal)
        WHERE d.kind <> 'order' AND v.item->>'fid' = d.document_id
        UNION ALL
        (
            WITH candidates AS (
                SELECT false AS nested, v.item, v.ordinal
                FROM jsonb_path_query(d.doc, 'strict $.procureItemVos[*]', '{}'::jsonb, true)
                    WITH ORDINALITY AS v(item, ordinal)
                UNION ALL
                -- Keep an invalid warehouse group visible to the whole-order check.
                SELECT true, v.item, v.ordinal
                FROM jsonb_path_query(d.doc, 'strict $.warehouseProcureItemVos[*]', '{}'::jsonb, true) AS w(grp)
                LEFT JOIN LATERAL jsonb_path_query(w.grp, 'strict $.procureItemVos[*]', '{}'::jsonb, true)
                    WITH ORDINALITY AS v(item, ordinal) ON true
            ), compared AS (
                SELECT *, jsonb_build_array(item->'product', item->'arrivalWarehouseId',
                           item->'orderQuantity', item->'actualQuantity', item->'inboundQuantity',
                           item->'unInboundQuantity', item->'balanceQuantity') AS signature
                FROM candidates
            ), choice AS (
                -- Sorted arrays compare multiplicities without assuming a common row order.
                SELECT count(*) FILTER (WHERE nested) > 0
                   AND count(*) FILTER (WHERE nested) = count(DISTINCT item->>'id') FILTER (WHERE nested)
                   AND bool_and((
                       item->>'id' ~ '^[0-9]+$' AND item->>'fid' = d.document_id
                       AND item->'code' = to_jsonb(d.document_code)
                       AND jsonb_typeof(item->'product') = 'string'
                       AND nullif(btrim(item->>'product'), '') = item->>'product'
                       AND ((d.head IS NULL AND item->>'id' ~ '^[1-9][0-9]*$')
                         OR (d.head IS NOT NULL
                       AND item->>'arrivalWarehouseId' ~ '^[1-9][0-9]*$'
                       AND item->>'orderQuantity' ~ '^-?[0-9]+([.][0-9]+)?$'
                       AND item->>'actualQuantity' ~ '^-?[0-9]+([.][0-9]+)?$'
                       AND item->>'inboundQuantity' ~ '^-?[0-9]+([.][0-9]+)?$'
                       AND item->>'unInboundQuantity' ~ '^-?[0-9]+([.][0-9]+)?$'
                       AND item->>'balanceQuantity' ~ '^-?[0-9]+([.][0-9]+)?$'))
                   ) IS TRUE) FILTER (WHERE nested)
                   AND NOT EXISTS (
                       SELECT 1 FROM compared r
                       WHERE NOT r.nested AND (
                           (r.item ? 'fid' AND r.item->>'fid' IS DISTINCT FROM d.document_id)
                           OR (r.item ? 'code' AND r.item->>'code' IS DISTINCT FROM d.document_code)
                           OR (r.item ? 'id' AND NOT EXISTS (
                               SELECT 1 FROM compared n WHERE n.nested
                                 AND n.item->>'id' = r.item->>'id' AND n.signature = r.signature
                           ))
                       )
                   )
                   AND (NOT (d.doc ? 'procureItemVos') OR
                        array_agg(signature ORDER BY signature) FILTER (WHERE nested)
                        = array_agg(signature ORDER BY signature) FILTER (WHERE NOT nested)) AS stable
                FROM compared
            )
            SELECT c.item, c.ordinal, c.nested
            FROM compared c CROSS JOIN choice s
            WHERE d.kind = 'order' AND c.nested = (s.stable IS TRUE)
              AND (d.head IS NOT NULL OR c.nested)
              AND (NOT (c.item ? 'fid') OR c.item->>'fid' = d.document_id)
              AND (NOT (c.item ? 'code') OR c.item->>'code' = d.document_code)
        )
    ) AS i
), lines AS (
    SELECT DISTINCT ON (source_account, kind, document_id, line_id) *
    FROM expanded
    WHERE sku IS NOT NULL AND line_id IS NOT NULL
    ORDER BY source_account, kind, document_id, line_id, item
), fields AS (
    SELECT l.*,
           CASE kind WHEN 'plan' THEN json_value(head, '$.invoicesState')
                     WHEN 'order' THEN json_value(head, '$.invoicesStatus')
                     WHEN 'delivery' THEN json_value(head, '$.lotNoState') END AS status,
           CASE kind WHEN 'plan' THEN json_value(head, '$.invoicesStateName')
                     WHEN 'order' THEN json_value(head, '$.invoicesStatusName')
                     WHEN 'delivery' THEN json_value(head, '$.lotNoStateName') END AS status_name,
           CASE kind WHEN 'plan' THEN json_value(item, '$.quantity')
                     WHEN 'order' THEN json_value(item, '$.planQuantity') END AS planned,
           CASE WHEN kind = 'order' THEN json_value(item, '$.orderQuantity') END AS ordered,
           CASE kind WHEN 'order' THEN json_value(item, '$.actualQuantity')
                     WHEN 'delivery' THEN json_value(item, '$.deliveryQuantity') END AS delivered,
           CASE kind WHEN 'order' THEN json_value(item, '$.inboundQuantity')
                     WHEN 'delivery' THEN json_value(item, '$.warehousingQuantity') END AS received,
           CASE WHEN kind = 'delivery' THEN json_value(item, '$.warehousingDate') END AS receipt_date
    FROM lines l
), quantities AS (
    SELECT f.*,
           CASE WHEN planned ~ '^-?[0-9]+([.][0-9]+)?$' THEN planned END AS plan_qty,
           CASE WHEN ordered ~ '^-?[0-9]+([.][0-9]+)?$' THEN ordered END AS order_qty,
           CASE WHEN delivered ~ '^-?[0-9]+([.][0-9]+)?$' THEN delivered END AS delivered_qty,
           CASE WHEN received ~ '^-?[0-9]+([.][0-9]+)?$' THEN received END AS received_qty
    FROM fields f
), stages AS (
    -- Require a complete chain for either order difference. Preserve raw evidence.
    SELECT q.*,
           kind = 'order' AND order_qty::numeric >= delivered_qty::numeric
               AND delivered_qty::numeric >= received_qty::numeric
               AND received_qty::numeric >= 0 AS valid_chain,
           (order_qty::numeric < 0 OR delivered_qty::numeric < 0 OR received_qty::numeric < 0
               OR order_qty::numeric < delivered_qty::numeric OR delivered_qty::numeric < received_qty::numeric
               OR order_qty::numeric < received_qty::numeric) AS contradictory
    FROM quantities q
)
SELECT source_account, warehouse_id, sku, kind, document_code, line_id, fetched_at AS observed_at,
       jsonb_build_object(
           'documentId', document_id,
           'missingHeader', head IS NULL,
           'status', nullif(btrim(status), ''),
           'statusName', nullif(btrim(status_name), ''),
           'lineStatus', nullif(json_value(item, '$.state'), ''),
           'lineStatusName', nullif(json_value(item, '$.stateName'), ''),
           'supplierCode', nullif(json_value(head, '$.supplierCode'), ''),
           'supplierName', nullif(json_value(head, '$.supplierName'), ''),
           'createdAt', nullif(btrim(json_value(head, '$.createdAt')), ''),
           'planCode', CASE kind WHEN 'plan' THEN document_code
                                 WHEN 'order' THEN nullif(json_value(head, '$.purchasePlanCode'), '')
                                 WHEN 'delivery' THEN nullif(json_value(item, '$.planCode'), '') END,
           'poCode', CASE kind WHEN 'order' THEN document_code
                               WHEN 'delivery' THEN nullif(json_value(item, '$.poCode'), '') END,
           'poItemId', nullif(json_value(item, '$.poItemId'), ''),
           'batchCode', CASE kind WHEN 'delivery' THEN document_code
                                  WHEN 'order' THEN nullif(json_value(head, '$.lotNoCode'), '') END,
           'deliveryCode', nullif(json_value(head, '$.deliveryCode'), ''),
           'planQuantity', plan_qty,
           -- No verified 119 line conversion field. Stock and linked PO totals
           -- cannot establish either side of the plan conversion.
           'convertedQuantity', NULL::text,
           'unconvertedQuantity', NULL::text,
           'orderedQuantity', order_qty,
           'deliveredQuantity', delivered_qty,
           'receivedQuantity', received_qty,
           'undeliveredQuantity', CASE WHEN valid_chain THEN (order_qty::numeric - delivered_qty::numeric)::text END,
           'deliveredNotReceivedQuantity', CASE WHEN valid_chain THEN (delivered_qty::numeric - received_qty::numeric)::text END,
           'unInboundQuantity', CASE WHEN kind = 'order' AND json_value(item, '$.unInboundQuantity') ~ '^-?[0-9]+([.][0-9]+)?$'
                                     THEN item->>'unInboundQuantity' END,
           'balanceQuantity', CASE WHEN kind = 'order' AND json_value(item, '$.balanceQuantity') ~ '^-?[0-9]+([.][0-9]+)?$'
                                   THEN item->>'balanceQuantity' END,
           'expectDeliveryDate', nullif(json_value(item, '$.expectDeliveryDate'), ''),
           'planExpectDeliveryDate', nullif(json_value(item, '$.planExpectDeliveryDate'), ''),
           'delayExpectDeliveryDate', nullif(json_value(item, '$.delayExpectDeliveryDate'), ''),
           'deliveryDate', nullif(json_value(head, '$.deliveryDate'), ''),
           'shipmentDate', nullif(json_value(head, '$.shipmentDate'), ''),
           'receiptDate', nullif(receipt_date, ''),
           'unstableLineId', line_id LIKE 'batch:%',
           'gaps', array_remove(ARRAY[
               CASE WHEN head IS NULL THEN 'missingHeader' END,
               CASE WHEN warehouse_id IS NULL THEN 'missingWarehouse' END,
               CASE WHEN nullif(btrim(status), '') IS NULL THEN 'missingStatus' END,
               CASE WHEN nullif(btrim(json_value(head, '$.createdAt')), '') IS NULL THEN 'missingCreatedAt' END,
               CASE WHEN contradictory THEN 'contradictoryQuantities' END,
               CASE WHEN line_id LIKE 'batch:%' THEN 'unstableLineId' END,
               CASE WHEN kind = 'plan' AND plan_qty IS NULL THEN 'missingPlanQuantity' END,
               CASE WHEN kind = 'plan' THEN 'convertedQuantityUnknown' END,
               CASE WHEN kind = 'plan' THEN 'unconvertedQuantityUnknown' END,
               CASE WHEN kind = 'order' AND order_qty IS NULL THEN 'missingOrderedQuantity' END,
               CASE WHEN kind <> 'plan' AND delivered_qty IS NULL THEN 'missingDeliveredQuantity' END,
               CASE WHEN kind <> 'plan' AND received_qty IS NULL THEN 'missingReceivedQuantity' END,
               CASE WHEN kind = 'delivery' AND nullif(receipt_date, '') IS NULL THEN 'missingReceiptDate' END
           ], NULL)
       ) AS detail
FROM stages
UNION ALL
SELECT l.source_account, NULL::text, l.sku, 'order', l.po_code,
       '129:' || jsonb_build_array(l.plan_code, l.sku)::text, l.fetched_at,
       jsonb_build_object(
           'missingHeader', h.missing, 'createdAt', NULL,
           'status', NULL, 'statusName', NULL, 'planCode', l.plan_code, 'poCode', l.po_code,
           'planQuantity', NULL, 'orderedQuantity', NULL, 'deliveredQuantity', NULL, 'receivedQuantity', NULL,
           'undeliveredQuantity', NULL, 'deliveredNotReceivedQuantity', NULL,
           'linkOnly', true, 'gaps', array_remove(ARRAY['unresolved129Link', 'missingWarehouse', 'missingStatus',
               'missingCreatedAt', CASE WHEN h.missing THEN 'missingHeader' END], NULL)
       )
FROM links l
CROSS JOIN LATERAL (
    SELECT NOT EXISTS (
        SELECT 1 FROM head_rows r WHERE r.dataset = 'api_122' AND r.source_account = l.source_account
          AND btrim(r.head->>'code') = l.po_code
    ) AS missing
) h
WHERE l.po_code IS NOT NULL AND l.sku IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM lines o
      WHERE o.source_account = l.source_account AND o.kind = 'order'
        AND o.document_code = l.po_code AND o.sku = l.sku
  );

GRANT SELECT ON mart.inventory_purchase_lines TO yfn_reader;
COMMIT;
