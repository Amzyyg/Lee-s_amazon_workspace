-- Read-only counts. The head coverage comparison needs an existing raw-authorized role.
WITH purchase AS MATERIALIZED (
    SELECT source_account, warehouse_id, sku, kind, document_code, line_id, observed_at,
           detail, detail->>'documentId' AS document_id,
           detail @> '{"linkOnly":true}' AS link_only
    FROM mart.inventory_purchase_lines
), keyed AS (
    SELECT p.*, count(*) OVER (
        PARTITION BY source_account, kind, document_code, line_id
    ) AS key_count
    FROM purchase p
), history_pages AS (
    SELECT dataset, batch_id, payload FROM raw.api_120_plan_page WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, payload FROM raw.api_122_procure_page WHERE http_status = 200 AND response_code = '200'
    UNION ALL
    SELECT dataset, batch_id, payload FROM raw.api_116_lotno_page WHERE http_status = 200 AND response_code = '200'
), published_ids AS (
    -- Entity keys are [marketId, id]. Independent scopes may repeat an entity.
    SELECT e.source_account, e.entity_key::jsonb->>1 AS document_id, e.dataset
    FROM raw.entity_head e
    JOIN raw.collection_batch b USING (dataset, source_account, batch_id)
    WHERE e.dataset IN ('api_120', 'api_122', 'api_116') AND b.status = 'published'
      AND NOT (b.scope ? 'creation_day')
    UNION
    SELECT c.source_account, json_value(r.head, '$.id'), c.dataset
    FROM raw.current_batch c
    JOIN raw.collection_batch b USING (dataset, source_account, batch_id, scope_key)
    JOIN history_pages p USING (dataset, batch_id)
    CROSS JOIN LATERAL jsonb_path_query(p.payload, 'strict $.data.rows[*]', '{}'::jsonb, true) AS r(head)
    WHERE c.status = 'published' AND b.status = 'published'
      AND b.scope ? 'creation_day' AND c.scope_key LIKE 'purchase-create-v1:%'
), coverage AS (
    SELECT source_account, document_id,
           CASE dataset WHEN 'api_120' THEN 'plan' WHEN 'api_122' THEN 'order'
                        WHEN 'api_116' THEN 'delivery' END AS kind
    FROM published_ids
), missing AS (
    SELECT h.kind, count(*) AS heads_without_lines
    FROM coverage h
    WHERE NOT EXISTS (
        SELECT 1 FROM purchase p
        WHERE p.source_account = h.source_account AND p.kind = h.kind AND p.document_id = h.document_id
    )
    GROUP BY h.kind
), counts AS (
    SELECT kind, count(*) AS rows_seen,
           count(*) FILTER (WHERE key_count > 1) AS duplicate_keys,
           count(*) FILTER (WHERE nullif(btrim(source_account), '') IS NULL OR nullif(btrim(sku), '') IS NULL
                             OR nullif(btrim(document_code), '') IS NULL OR nullif(btrim(line_id), '') IS NULL
                             OR observed_at IS NULL OR (NOT link_only AND document_id IS NULL)) AS invalid_keys,
           count(*) FILTER (WHERE warehouse_id IS NULL AND NOT link_only) AS missing_warehouse,
           count(*) FILTER (WHERE detail->'gaps' ? 'unstableLineId') AS unstable_line_ids,
           count(*) FILTER (WHERE detail->'gaps' ? 'unresolved129Link') AS unresolved_links,
           count(*) FILTER (WHERE link_only AND EXISTS (
               SELECT 1 FROM purchase o
               WHERE o.source_account = k.source_account AND o.kind = 'order' AND NOT o.link_only
                 AND o.document_code = k.document_code AND o.sku = k.sku
           )) AS overlapping_links,
           count(*) FILTER (WHERE NOT (detail ?& ARRAY['status','gaps'])
                             OR jsonb_typeof(detail->'gaps') <> 'array'
                             OR (warehouse_id IS NULL) <> (detail->'gaps' ? 'missingWarehouse')) AS invalid_gaps,
           count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM jsonb_each(detail) AS q(field, val)
               WHERE field LIKE '%Quantity' AND val <> 'null'::jsonb
                 AND (link_only OR jsonb_typeof(val) <> 'string' OR detail->>field !~ '^-?[0-9]+([.][0-9]+)?$')
           )) AS invalid_quantities
    FROM keyed k
    GROUP BY kind
)
SELECT coalesce(c.kind, m.kind) AS kind, coalesce(c.rows_seen, 0) AS rows_seen,
       c.duplicate_keys, c.invalid_keys, c.missing_warehouse, c.unstable_line_ids, c.unresolved_links,
       c.overlapping_links, c.invalid_gaps, c.invalid_quantities, coalesce(m.heads_without_lines, 0) AS heads_without_lines
FROM counts c FULL JOIN missing m USING (kind)
ORDER BY coalesce(c.kind, m.kind);
