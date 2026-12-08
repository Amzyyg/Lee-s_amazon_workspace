-- Domestic (self-owned, in-country) current stock read model for api_107.
--
-- Scope: api_107 only, current stock only. There is no domestic ledger and no movement model: a daily
-- balance or an event stream would need its own source and its own contract.
--
-- The collector reads api_107 in two declared warehouse scopes: the FBA scope it always read and a
-- domestic scope for the four approved self-owned in-country warehouses. Both publish into the same
-- dataset, so one dataset holds one current pointer per scope. The scope a row belongs to is publication
-- metadata (collection_batch.scope->>'warehouse_scope'), never a property of the returned row, so no row
-- can appear in both stock positions and a warehouse id the source repeats cannot move a row between
-- them. api_107's FBA request body is unchanged, so the FBA pointer is replaced in place rather than
-- duplicated; the published data after the approved collection shows two pointers and two scope keys.
--
-- Column meanings are the source's own, taken from the delivered api_107 field names. Nothing is
-- renamed into FBA-specific vocabulary and no domestic quantity is given an invented meaning:
--   availableQuantity, inboundQuantity, reservedQuantity, reservedFCTransfer, erpInboundWorking,
--   erpInboundWaitShipped, inventoryQuantity, defectiveQuantity
-- A source empty string stays NULL, a source zero stays 0, and no two balances are added together
-- anywhere. Observed domestic values only describe today's data; they are not a reason to drop, merge or
-- re-label any column.
--
-- Raw pages are read only through these core views, which are owned by admin. yfn_reader gets SELECT on
-- the mart views only.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- Restated with one added condition, identical columns otherwise: a declared domestic transit pointer
-- cannot reach the FBA read model even if a future domestic row carried warehouseType 'FBA'. Today the
-- domestic rows carry 'SELF', so this changes no current row; it removes the dependence on a source type
-- label for isolation.
CREATE OR REPLACE VIEW core.fba_inventory_current AS
SELECT p.batch_id,
       p.page_no,
       (r.ordinality)::int AS ordinal,
       b.source_account,
       b.published_at,
       NULLIF(r.value->>'sku', '') AS sku,
       NULLIF(r.value->>'msku', '') AS msku,
       NULLIF(r.value->>'asin', '') AS asin,
       NULLIF(r.value->>'fnsku', '') AS fnsku,
       NULLIF(r.value->>'productId', '') AS product_id,
       NULLIF(r.value->>'skuName', '') AS product_name,
       NULLIF(r.value->>'skuImageUrl', '') AS image_url,
       NULLIF(r.value->>'brandName', '') AS brand_name,
       NULLIF(r.value->>'category', '') AS category_code,
       NULLIF(r.value->>'categoryName', '') AS source_category_name,
       NULLIF(r.value->>'warehouseId', '') AS warehouse_id,
       NULLIF(r.value->>'warehouseName', '') AS warehouse_name,
       NULLIF(r.value->>'warehouseCountry', '') AS region,
       NULLIF(r.value->>'warehouseType', '') AS warehouse_type,
       NULLIF(r.value->>'unit', '') AS unit,
       NULLIF(r.value->>'productStateName', '') AS product_state,
       NULLIF(r.value->>'productManagerAccountId', '') AS owner_id,
       NULLIF(r.value->>'productManagerAccountName', '') AS owner_name,
       NULLIF(r.value->>'addTime', '') AS source_created_at,
       NULLIF(r.value->>'updateTime', '') AS source_updated_at,
       NULLIF(r.value->>'availableQuantity', '')::numeric AS available,
       NULLIF(r.value->>'inboundQuantity', '')::numeric AS inbound,
       NULLIF(r.value->>'reservedQuantity', '')::numeric AS reserved,
       NULLIF(r.value->>'reservedFCTransfer', '')::numeric AS fc_transfer,
       NULLIF(r.value->>'erpInboundWorking', '')::numeric AS erp_awaiting_out,
       NULLIF(r.value->>'erpInboundWaitShipped', '')::numeric AS erp_awaiting_shipment,
       NULLIF(r.value->>'inventoryQuantity', '')::numeric AS on_hand,
       NULLIF(r.value->>'defectiveQuantity', '')::numeric AS unsellable
FROM raw.api_107_inventory_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
JOIN raw.collection_batch cb ON cb.batch_id = p.batch_id AND cb.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107'
  AND r.value->>'warehouseType' = 'FBA'
  AND COALESCE(cb.scope->>'warehouse_scope', 'fba') <> 'domestic_transit';

-- One row per current-stock record of the declared domestic scope. Quantity columns keep the source
-- field names, because those are the only documented meanings; a SELF warehouse is not described with
-- FBA vocabulary. Nothing here implies the columns are interchangeable or additive.
CREATE OR REPLACE VIEW core.domestic_inventory_current AS
SELECT p.batch_id,
       p.page_no,
       (r.ordinality)::int AS ordinal,
       b.source_account,
       b.published_at,
       NULLIF(r.value->>'sku', '') AS sku,
       NULLIF(r.value->>'msku', '') AS msku,
       NULLIF(r.value->>'asin', '') AS asin,
       NULLIF(r.value->>'fnsku', '') AS fnsku,
       NULLIF(r.value->>'productId', '') AS product_id,
       NULLIF(r.value->>'skuName', '') AS product_name,
       NULLIF(r.value->>'skuImageUrl', '') AS image_url,
       NULLIF(r.value->>'brandName', '') AS brand_name,
       NULLIF(r.value->>'category', '') AS category_code,
       NULLIF(r.value->>'categoryName', '') AS source_category_name,
       NULLIF(r.value->>'warehouseId', '') AS warehouse_id,
       NULLIF(r.value->>'warehouseName', '') AS warehouse_name,
       NULLIF(r.value->>'warehouseCountry', '') AS warehouse_country,
       NULLIF(r.value->>'warehouseType', '') AS warehouse_type,
       NULLIF(r.value->>'unit', '') AS unit,
       NULLIF(r.value->>'productStateName', '') AS product_state,
       NULLIF(r.value->>'productManagerAccountId', '') AS owner_id,
       NULLIF(r.value->>'productManagerAccountName', '') AS owner_name,
       NULLIF(r.value->>'addTime', '') AS source_created_at,
       NULLIF(r.value->>'updateTime', '') AS source_updated_at,
       NULLIF(r.value->>'availableQuantity', '')::numeric AS available_quantity,
       NULLIF(r.value->>'inboundQuantity', '')::numeric AS inbound_quantity,
       NULLIF(r.value->>'reservedQuantity', '')::numeric AS reserved_quantity,
       NULLIF(r.value->>'reservedFCTransfer', '')::numeric AS reserved_fc_transfer,
       NULLIF(r.value->>'erpInboundWorking', '')::numeric AS erp_inbound_working,
       NULLIF(r.value->>'erpInboundWaitShipped', '')::numeric AS erp_inbound_wait_shipped,
       NULLIF(r.value->>'inventoryQuantity', '')::numeric AS inventory_quantity,
       NULLIF(r.value->>'defectiveQuantity', '')::numeric AS defective_quantity
FROM raw.api_107_inventory_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
JOIN raw.collection_batch cb ON cb.batch_id = p.batch_id AND cb.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107'
  AND cb.scope->>'warehouse_scope' = 'domestic_transit';

-- FBA publication pointers: unchanged columns, declared domestic pointers excluded, so the FBA read
-- model and its coverage metadata keep describing the FBA scope only.
CREATE OR REPLACE VIEW mart.fba_publications AS
SELECT cur.dataset,
       cur.source_account,
       cur.batch_id,
       cur.published_at,
       cb.business_date,
       cb.row_count,
       cb.page_count,
       w.warehouse_ids
FROM raw.current_batch cur
JOIN raw.collection_batch cb ON cb.batch_id = cur.batch_id
CROSS JOIN LATERAL (
    SELECT CASE
               WHEN jsonb_typeof(COALESCE(cb.scope #> '{request,model,warehouseIds}',
                                          cb.scope #> '{request,warehouseIds}')) = 'array'
                   THEN ARRAY(SELECT jsonb_array_elements_text(COALESCE(cb.scope #> '{request,model,warehouseIds}',
                                                                      cb.scope #> '{request,warehouseIds}')))
               ELSE ARRAY[]::text[]
           END AS warehouse_ids
) w
WHERE cb.status = 'published'
  AND COALESCE(cb.scope->>'warehouse_scope', 'fba') <> 'domestic_transit';

-- Domestic publication pointer with the warehouse ids the published batch actually requested, so a
-- covered warehouse is offered even when its current stock is empty.
CREATE OR REPLACE VIEW mart.domestic_inventory_publications AS
SELECT cur.dataset,
       cur.source_account,
       cur.scope_key,
       cur.batch_id,
       cur.published_at,
       cb.row_count,
       cb.page_count,
       w.warehouse_ids
FROM raw.current_batch cur
JOIN raw.collection_batch cb ON cb.batch_id = cur.batch_id AND cb.dataset = cur.dataset
CROSS JOIN LATERAL (
    SELECT CASE
               WHEN jsonb_typeof(cb.scope #> '{request,warehouseIds}') = 'array'
                   THEN ARRAY(SELECT jsonb_array_elements_text(cb.scope #> '{request,warehouseIds}'))
               ELSE ARRAY[]::text[]
           END AS warehouse_ids
) w
WHERE cur.dataset = 'api_107'
  AND cb.status = 'published'
  AND cb.scope->>'warehouse_scope' = 'domestic_transit';

CREATE OR REPLACE VIEW mart.domestic_inventory_current AS
SELECT c.*,
       cat.category_name,
       cat.state AS category_state,
       (cat.category_code IS NOT NULL) AS category_matched
FROM core.domestic_inventory_current c
LEFT JOIN mart.product_categories cat
       ON cat.source_account = c.source_account AND cat.category_code = c.category_code;

COMMENT ON VIEW core.fba_inventory_current IS
 'api_107 current FBA rows; a declared domestic transit scope is excluded by publication metadata, so a source row and a source type label cannot move a row between stock positions.';
COMMENT ON VIEW core.domestic_inventory_current IS
 'api_107 current rows of the declared domestic transit scope; snapshot only, quantity columns keep the source field names, no ledger and no event model.';
COMMENT ON VIEW mart.fba_publications IS
 'Current published pointers joined to collection_batch; business_date and requested warehouseIds come from publication metadata, so covered-empty days are distinguishable from missing days. Declared domestic transit pointers are excluded.';
COMMENT ON VIEW mart.domestic_inventory_publications IS
 'Current published api_107 pointer of the declared domestic transit warehouse scope, with the requested warehouse ids.';
COMMENT ON VIEW mart.domestic_inventory_current IS
 'api_107 current domestic transit rows; category_code joins the published dictionary per source account, unmatched codes stay visible as unmatched.';

GRANT SELECT ON mart.fba_publications, mart.fba_inventory_current
    TO yfn_reader;
GRANT SELECT ON mart.domestic_inventory_publications, mart.domestic_inventory_current
    TO yfn_reader;
COMMIT;
