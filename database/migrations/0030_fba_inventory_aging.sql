-- Local source only: execute separately when server database changes are authorized.
-- User-confirmed valuation convention: purchaseCost + arrivedCost, both CNY per unit.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE VIEW core.fba_inventory_age_fields AS
SELECT p.batch_id, p.page_no, r.ordinality::int AS ordinal,
       NULLIF(r.value->>'purchaseCost', '')::numeric AS purchase_cost,
       NULLIF(r.value->>'arrivedCost', '')::numeric AS first_leg_cost,
       NULLIF(r.value->>'inventoryAge0to1Month', '')::numeric AS age_0_30,
       NULLIF(r.value->>'inventoryAge1to2Month', '')::numeric AS age_31_60,
       NULLIF(r.value->>'inventoryAge2to3Month', '')::numeric AS age_61_90,
       NULLIF(r.value->>'inventoryAge3to6Month', '')::numeric AS age_91_180,
       NULLIF(r.value->>'inventoryAge6to9Month', '')::numeric
         + NULLIF(r.value->>'inventoryAge9to12Month', '')::numeric
         + NULLIF(r.value->>'inventoryAge12MonthUp', '')::numeric AS age_over_180
FROM raw.api_107_inventory_page p
JOIN raw.current_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE p.dataset = 'api_107' AND r.value->>'warehouseType' = 'FBA';

-- Append only: the original current view's column names, order and quantity meanings stay intact.
CREATE OR REPLACE VIEW mart.fba_inventory_current AS
SELECT c.*, cat.category_name, cat.state AS category_state,
       (cat.category_code IS NOT NULL) AS category_matched,
       a.purchase_cost, a.first_leg_cost,
       a.age_0_30, a.age_31_60, a.age_61_90, a.age_91_180, a.age_over_180
FROM core.fba_inventory_current c
LEFT JOIN mart.product_categories cat
       ON cat.source_account = c.source_account AND cat.category_code = c.category_code
LEFT JOIN core.fba_inventory_age_fields a
       ON a.batch_id = c.batch_id AND a.page_no = c.page_no AND a.ordinal = c.ordinal;

COMMENT ON VIEW core.fba_inventory_age_fields IS
 'Published api_107 FBA rows only. Five non-overlapping age quantity buckets; no estimated split of 91-180 days. Missing operands remain NULL. CNY purchase + first-leg cost is the user-confirmed business convention.';
GRANT SELECT ON mart.fba_inventory_current TO yfn_reader;
COMMIT;
