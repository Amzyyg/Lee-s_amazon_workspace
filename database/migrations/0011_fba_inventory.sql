-- FBA inventory read models: current stock (api_107), daily ledger (api_177) and movement events
-- (api_180). Raw pages are only read through the core views owned by admin; yfn_reader gets SELECT on
-- the mart views only. Every numeric column keeps the source's missing value as NULL, never as zero.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- One row per current-stock source record, with the raw page location preserved so a stable row key
-- (batch_id, page_no, ordinal) can be built. warehouse_type='FBA' is an explicit source field: a row
-- whose type is absent is not treated as FBA.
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
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107'
  AND r.value->>'warehouseType' = 'FBA';

-- One row per daily balance record. Starting and ending balances are single-day values: nothing in
-- this delivery sums them across dates.
CREATE OR REPLACE VIEW core.fba_daily_ledger AS
SELECT p.batch_id,
       p.page_no,
       (r.ordinality)::int AS ordinal,
       b.source_account,
       b.published_at,
       NULLIF(r.value->>'sku', '') AS sku,
       NULLIF(r.value->>'asin', '') AS asin,
       NULLIF(r.value->>'msku', '') AS msku,
       NULLIF(r.value->>'fnsku', '') AS fnsku,
       NULLIF(r.value->>'skuName', '') AS product_name,
       NULLIF(r.value->>'sourceMsku', '') AS source_msku,
       NULLIF(r.value->>'country', '') AS country,
       NULLIF(r.value->>'warehouseId', '') AS warehouse_id,
       NULLIF(r.value->>'warehouseName', '') AS warehouse_name,
       NULLIF(r.value->>'disposition', '') AS disposition,
       NULLIF(r.value->>'reportDate', '')::date AS report_date,
       NULLIF(r.value->>'createTime', '') AS source_created_at,
       NULLIF(r.value->>'updateTime', '') AS source_updated_at,
       NULLIF(r.value->>'startingWarehouseBalance', '')::numeric AS starting_balance,
       NULLIF(r.value->>'endingWarehouseBalance', '')::numeric AS ending_balance,
       NULLIF(r.value->>'receipts', '')::numeric AS receipts,
       NULLIF(r.value->>'customerShipments', '')::numeric AS customer_shipments,
       NULLIF(r.value->>'customerReturns', '')::numeric AS customer_returns,
       NULLIF(r.value->>'vendorReturns', '')::numeric AS vendor_returns,
       NULLIF(r.value->>'warehouseTransferInAndOut', '')::numeric AS warehouse_transfers,
       NULLIF(r.value->>'found', '')::numeric AS found,
       NULLIF(r.value->>'lost', '')::numeric AS lost,
       NULLIF(r.value->>'damaged', '')::numeric AS damaged,
       NULLIF(r.value->>'disposed', '')::numeric AS disposed,
       NULLIF(r.value->>'otherEvents', '')::numeric AS other_events,
       NULLIF(r.value->>'unknownEvents', '')::numeric AS unknown_events,
       NULLIF(r.value->>'inTransitBetweenWarehouses', '')::numeric AS in_transit_between_warehouses
FROM raw.api_177_storageledger_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_177';

-- One row per source event. Events are never deduplicated or merged; a row keeps its raw page
-- location so the same event can only be addressed within the publication that produced it.
CREATE OR REPLACE VIEW core.fba_movement_event AS
SELECT p.batch_id,
       p.page_no,
       (r.ordinality)::int AS ordinal,
       b.source_account,
       b.published_at,
       NULLIF(r.value->>'sku', '') AS sku,
       NULLIF(r.value->>'asin', '') AS asin,
       NULLIF(r.value->>'msku', '') AS msku,
       NULLIF(r.value->>'fnsku', '') AS fnsku,
       NULLIF(r.value->>'skuName', '') AS product_name,
       NULLIF(r.value->>'sourceMsku', '') AS source_msku,
       NULLIF(r.value->>'country', '') AS country,
       NULLIF(r.value->>'warehouseId', '') AS warehouse_id,
       NULLIF(r.value->>'warehouseName', '') AS warehouse_name,
       NULLIF(r.value->>'disposition', '') AS disposition,
       NULLIF(r.value->>'reportDate', '')::date AS report_date,
       NULLIF(r.value->>'eventType', '') AS event_type,
       NULLIF(r.value->>'reason', '') AS reason,
       NULLIF(r.value->>'referenceId', '') AS reference_id,
       NULLIF(r.value->>'fulfillmentCenter', '') AS fulfillment_center,
       NULLIF(r.value->>'createTime', '') AS source_created_at,
       NULLIF(r.value->>'updateTime', '') AS source_updated_at,
       NULLIF(r.value->>'quantity', '')::numeric AS quantity,
       NULLIF(r.value->>'reconciledQuantity', '')::numeric AS reconciled_quantity,
       NULLIF(r.value->>'unreconciledQuantity', '')::numeric AS unreconciled_quantity
FROM raw.api_180_storageledgerdetail_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_180';

-- Published scope metadata: one row per current publication pointer. The requested warehouse scope is
-- read from the collection batch request so that coverage comes from publication metadata and not from
-- matching rows (a covered day with zero rows is still covered).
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
WHERE cb.status = 'published';

-- Current rows with the published category dictionary joined on the same source account. A code without
-- a dictionary entry keeps its source code and source name and is reported as unmatched; nothing is
-- invented and no prefix or fuzzy match is used.
CREATE OR REPLACE VIEW mart.fba_inventory_current AS
SELECT c.*,
       cat.category_name,
       cat.state AS category_state,
       (cat.category_code IS NOT NULL) AS category_matched
FROM core.fba_inventory_current c
LEFT JOIN mart.product_categories cat
       ON cat.source_account = c.source_account AND cat.category_code = c.category_code;

CREATE OR REPLACE VIEW mart.fba_daily_ledger AS
SELECT * FROM core.fba_daily_ledger;

CREATE OR REPLACE VIEW mart.fba_movement_event AS
SELECT * FROM core.fba_movement_event;

COMMENT ON VIEW mart.fba_publications IS
 'Current published pointers joined to collection_batch; business_date and requested warehouseIds come from publication metadata, so covered-empty days are distinguishable from missing days.';
COMMENT ON VIEW mart.fba_inventory_current IS
 'api_107 current FBA rows; category_code joins the published dictionary per source account, unmatched codes stay visible as unmatched.';
COMMENT ON VIEW mart.fba_daily_ledger IS
 'api_177 daily balance rows per current published day scope; balances are daily values and are never summed.';
COMMENT ON VIEW mart.fba_movement_event IS
 'api_180 event rows per current published day scope; events are preserved one per source row.';

GRANT SELECT ON mart.fba_publications, mart.fba_inventory_current, mart.fba_daily_ledger, mart.fba_movement_event
    TO yfn_reader;
COMMIT;
