-- Local source only: apply separately when database changes are explicitly authorized.
-- Independent api_107 plan quantity; it is neither physical stock nor an amount to add to PO quantity.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- Append only: preserve existing columns, keys and scope; missing/empty plQuantity stays NULL.
CREATE OR REPLACE VIEW core.domestic_inventory_purchase_fields AS
SELECT p.batch_id, p.page_no, r.ordinality::int AS ordinal,
       NULLIF(r.value->>'poQuantity', '')::numeric AS po_quantity,
       NULLIF(r.value->>'purchaseQuantity', '')::numeric AS purchase_quantity,
       NULLIF(r.value->>'plQuantity', '')::numeric AS pl_quantity
FROM raw.api_107_inventory_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
JOIN raw.collection_batch cb ON cb.batch_id = p.batch_id AND cb.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107'
  AND cb.scope->>'warehouse_scope' = 'domestic_transit';

-- Append only: preserve all existing mart columns and their order, category matching and row grain.
CREATE OR REPLACE VIEW mart.domestic_inventory_current AS
SELECT c.*, cat.category_name, cat.state AS category_state,
       (cat.category_code IS NOT NULL) AS category_matched,
       p.po_quantity, p.purchase_quantity, p.pl_quantity
FROM core.domestic_inventory_current c
LEFT JOIN mart.product_categories cat
       ON cat.source_account = c.source_account AND cat.category_code = c.category_code
LEFT JOIN core.domestic_inventory_purchase_fields p
       ON p.batch_id = c.batch_id AND p.page_no = c.page_no AND p.ordinal = c.ordinal;

COMMENT ON VIEW core.domestic_inventory_purchase_fields IS
 'Published domestic api_107 poQuantity, purchaseQuantity and plQuantity, separately preserved. Missing/empty source values stay NULL; no PO identity or order-status inference.';
COMMENT ON VIEW mart.domestic_inventory_current IS
 'api_107 current domestic transit rows; category_code joins the published dictionary per source account, unmatched codes stay visible as unmatched.';
GRANT SELECT ON mart.domestic_inventory_current TO yfn_reader;
COMMIT;
