-- Local source only: execute separately when server database changes are authorized.
-- Append only: add the five api_107 FBA stage balances from the same raw rows.
BEGIN;
SET LOCAL lock_timeout = '10s';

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
       NULLIF(r.value->>'defectiveQuantity', '')::numeric AS unsellable,
       CASE WHEN pg_input_is_valid(NULLIF(r.value->>'erpInboundShipped', ''), 'numeric')
            THEN NULLIF(r.value->>'erpInboundShipped', '')::numeric END AS erp_inbound_shipped,
       CASE WHEN pg_input_is_valid(NULLIF(r.value->>'erpInboundReceiving', ''), 'numeric')
            THEN NULLIF(r.value->>'erpInboundReceiving', '')::numeric END AS erp_inbound_receiving,
       CASE WHEN pg_input_is_valid(NULLIF(r.value->>'reservedFCProcessing', ''), 'numeric')
            THEN NULLIF(r.value->>'reservedFCProcessing', '')::numeric END AS fc_processing,
       CASE WHEN pg_input_is_valid(NULLIF(r.value->>'reservedCustomerOrders', ''), 'numeric')
            THEN NULLIF(r.value->>'reservedCustomerOrders', '')::numeric END AS customer_orders,
       CASE WHEN pg_input_is_valid(NULLIF(r.value->>'goodAvailableQuantity', ''), 'numeric')
            THEN NULLIF(r.value->>'goodAvailableQuantity', '')::numeric END AS good_available
FROM raw.api_107_inventory_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
JOIN raw.collection_batch cb ON cb.batch_id = p.batch_id AND cb.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107'
  AND r.value->>'warehouseType' = 'FBA'
  AND COALESCE(cb.scope->>'warehouse_scope', 'fba') <> 'domestic_transit';

CREATE OR REPLACE VIEW mart.fba_inventory_current AS
SELECT c.batch_id,
       c.page_no,
       c.ordinal,
       c.source_account,
       c.published_at,
       c.sku,
       c.msku,
       c.asin,
       c.fnsku,
       c.product_id,
       c.product_name,
       c.image_url,
       c.brand_name,
       c.category_code,
       c.source_category_name,
       c.warehouse_id,
       c.warehouse_name,
       c.region,
       c.warehouse_type,
       c.unit,
       c.product_state,
       c.owner_id,
       c.owner_name,
       c.source_created_at,
       c.source_updated_at,
       c.available,
       c.inbound,
       c.reserved,
       c.fc_transfer,
       c.erp_awaiting_out,
       c.erp_awaiting_shipment,
       c.on_hand,
       c.unsellable,
       cat.category_name, cat.state AS category_state,
       (cat.category_code IS NOT NULL) AS category_matched,
       a.purchase_cost, a.first_leg_cost,
       a.age_0_30, a.age_31_60, a.age_61_90, a.age_91_180, a.age_over_180,
       c.erp_inbound_shipped, c.erp_inbound_receiving, c.fc_processing, c.customer_orders, c.good_available
FROM core.fba_inventory_current c
LEFT JOIN mart.product_categories cat
       ON cat.source_account = c.source_account AND cat.category_code = c.category_code
LEFT JOIN core.fba_inventory_age_fields a
       ON a.batch_id = c.batch_id AND a.page_no = c.page_no AND a.ordinal = c.ordinal;

GRANT SELECT ON mart.fba_inventory_current TO yfn_reader;
COMMIT;
