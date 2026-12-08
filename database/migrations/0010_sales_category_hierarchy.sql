-- Current 087 dictionary supplies hierarchy; sales membership still comes from each business-day fact.
BEGIN;
SET LOCAL lock_timeout = '10s';
CREATE OR REPLACE VIEW core.product_categories AS
SELECT DISTINCT b.source_account, r->>'value' AS category_code,
       r->>'name' AS category_name, NULLIF(r->>'parentCategory','') AS parent_code,
       r->>'state' AS state
FROM raw.api_087_category_page p
JOIN raw.current_batch b ON b.batch_id=p.batch_id AND b.dataset=p.dataset
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') r
WHERE b.dataset='api_087' AND NULLIF(r->>'value','') IS NOT NULL;

CREATE OR REPLACE VIEW mart.product_categories AS
SELECT source_account,category_code,category_name,parent_code,state,
       category_code||'-'||category_name AS category
FROM core.product_categories;

CREATE OR REPLACE VIEW mart.sales_category_descendants AS
WITH RECURSIVE hierarchy(source_account,ancestor_code,descendant_code) AS (
    SELECT source_account,category_code,category_code FROM core.product_categories
    UNION
    SELECT h.source_account,h.ancestor_code,c.category_code
    FROM hierarchy h JOIN core.product_categories c
      ON c.source_account=h.source_account AND c.parent_code=h.descendant_code
)
SELECT h.source_account,a.category AS selected_category,d.category AS member_category
FROM hierarchy h
JOIN mart.product_categories a ON a.source_account=h.source_account AND a.category_code=h.ancestor_code
JOIN mart.product_categories d ON d.source_account=h.source_account AND d.category_code=h.descendant_code;

COMMENT ON VIEW mart.sales_category_descendants IS
 '087 current published parentCategory closure per account, including self and inactive historical categories. UNION prevents duplicate paths/cycles; sales queries use EXISTS to avoid double counting.';
GRANT SELECT ON mart.product_categories,mart.sales_category_descendants TO yfn_reader;
COMMIT;
