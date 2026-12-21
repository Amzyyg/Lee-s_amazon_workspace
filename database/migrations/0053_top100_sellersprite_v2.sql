-- Top100 sales projection for the V2 SellerSprite interface.
--
-- 0021 projected the view from the immutable raw evidence of the retired V1 interface
-- `sellersprite:product_research`. V2 stores Top100 rows through `sellersprite:asin_list` under the SAME provider
-- `sellersprite`, so the V1-only interface join would silently turn all three projected columns NULL for every new
-- snapshot. This migration replaces ONLY the read view mart.top100_product in place, in a forward migration:
--   * the 24 output columns keep their exact names, order and types;
--   * the view owner and its SELECT-only privilege for yfn_reader are preserved (CREATE OR REPLACE VIEW keeps the
--     owner and grants nothing; no table, row or privilege is changed and raw evidence stays unexposed);
--   * the exact left joins on response id, page-local ordinal and ASIN stay unchanged, and now admit both
--     `sellersprite:product_research` (historical evidence) and `sellersprite:asin_list` (V2) under provider
--     `sellersprite`;
--   * `parent` is still published as parent_asin only when it is shaped like an ASIN, and `amzUnit` is still
--     published as an exact non-negative integral decimal string (zero included) as child_sales_30d;
--   * parent_monthly_sales keeps the historical `units` value ONLY under `sellersprite:product_research`. V2
--     `monthlySales`/`monthlySalesScope` describe a `representative_variant` monthly estimate with no verified
--     whole-family total, so they stay in raw evidence only and V2 parent_monthly_sales is NULL, never zero;
--   * revenue fields (`amzSales`, `revenue`, `monthlyRevenue`) are never used as a unit or sales substitute.
-- No migration execution happens in this file beyond the view replacement; nothing is backfilled or dropped.
BEGIN;

SET LOCAL lock_timeout = '10s';

-- Fail closed unless the 0021-extended 24-column view is installed, and refuse a replay of this migration. The
-- current owner of the view must be able to read every table the joins touch.
DO $$
DECLARE
    existing_columns text;
    existing_definition text;
    view_owner name;
    expected_before constant text := 'snapshot_id,ordinal,position,rank,major_category_rank,minor_category_rank,'
        'minor_category_name,image_url,asin,brand,price,currency,rating,review_count,listed_at,listing_days,'
        'fulfillment,has_a_plus,has_video,source_response_id,raw_product_index,parent_asin,parent_monthly_sales,'
        'child_sales_30d';
BEGIN
    IF to_regclass('core.top100_snapshot') IS NULL
       OR to_regclass('core.top100_product') IS NULL
       OR to_regclass('raw.top100_category_product') IS NULL THEN
        RAISE EXCEPTION '0053 requires 0020: core.top100_snapshot, core.top100_product and raw.top100_category_product must exist';
    END IF;

    IF (SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'raw' AND table_name = 'top100_category_product' AND column_name = 'product')
       IS DISTINCT FROM 'jsonb' THEN
        RAISE EXCEPTION '0053 expects raw.top100_category_product.product to be jsonb';
    END IF;

    IF to_regclass('mart.top100_product') IS NULL THEN
        RAISE EXCEPTION '0053 requires the 0021 view mart.top100_product';
    END IF;

    SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO existing_columns
    FROM information_schema.columns WHERE table_schema = 'mart' AND table_name = 'top100_product';

    IF existing_columns IS DISTINCT FROM expected_before THEN
        RAISE EXCEPTION '0053 refuses to replace mart.top100_product: expected the 24-column 0021 shape, found %. '
            'Nothing was changed; a view of a different shape is not replaced here.', existing_columns;
    END IF;

    existing_definition := pg_get_viewdef('mart.top100_product'::regclass);
    IF existing_definition LIKE '%sellersprite:asin_list%'
       OR existing_definition NOT LIKE '%sellersprite:product_research%' THEN
        RAISE EXCEPTION '0053 refuses to replay: mart.top100_product is not the 0021 product_research view';
    END IF;

    SELECT pg_get_userbyid(relowner) INTO view_owner
    FROM pg_class WHERE oid = 'mart.top100_product'::regclass;

    IF NOT has_table_privilege(view_owner, 'core.top100_product', 'SELECT')
       OR NOT has_table_privilege(view_owner, 'core.top100_snapshot', 'SELECT')
       OR NOT has_table_privilege(view_owner, 'raw.top100_category_product', 'SELECT') THEN
        RAISE EXCEPTION '0053: the existing owner % of mart.top100_product cannot read the joined evidence tables, '
            'so the extended projection could not be read. Nothing was changed.', view_owner;
    END IF;

    RAISE NOTICE '0053: view owner % keeps ownership and the evidence joins', view_owner;
END $$;

-- Same 24 output columns in the same order. The projection expressions are unchanged except that parent_monthly_sales
-- is gated to the historical product_research identity; the left joins now admit the V2 asin_list interface too.
CREATE OR REPLACE VIEW mart.top100_product AS
SELECT p.snapshot_id, p.ordinal, p.position, p.rank, p.major_category_rank, p.minor_category_rank,
       p.minor_category_name, p.image_url, p.asin, p.brand, p.price, p.currency, p.rating, p.review_count,
       p.listed_at, p.listing_days, p.fulfillment, p.has_a_plus, p.has_video, p.source_response_id,
       p.raw_product_index,
       -- Parent ASIN: only a string shaped like an ASIN (10 uppercase alphanumerics) is published.
       CASE WHEN jsonb_typeof(r.product -> 'parent') = 'string'
                 AND (r.product ->> 'parent') ~ '^[A-Z0-9]{10}$'
            THEN r.product ->> 'parent'
       END AS parent_asin,
       -- Parent MONTHLY unit sales: historical product_research `units` only. V2 asin_list has no verified
       -- whole-family total (monthlySales is a representative_variant estimate), so it stays NULL, never zero.
       CASE WHEN s.interface_id = 'sellersprite:product_research'
            THEN CASE WHEN jsonb_typeof(r.product -> 'units') = 'number'
                      THEN CASE WHEN (r.product ->> 'units')::numeric >= 0
                                 AND (r.product ->> 'units')::numeric = trunc((r.product ->> 'units')::numeric)
                                THEN trunc((r.product ->> 'units')::numeric)::text
                           END
                 END
       END AS parent_monthly_sales,
       -- CHILD last-30-day units (`amzUnit`) on both interfaces; zero is a real value. Never derived from revenue.
       CASE WHEN jsonb_typeof(r.product -> 'amzUnit') = 'number'
            THEN CASE WHEN (r.product ->> 'amzUnit')::numeric >= 0
                       AND (r.product ->> 'amzUnit')::numeric = trunc((r.product ->> 'amzUnit')::numeric)
                      THEN trunc((r.product ->> 'amzUnit')::numeric)::text
                 END
       END AS child_sales_30d
FROM core.top100_product p
-- Left joins only: a product row is published even when its evidence cannot be attached, it just yields NULL for the
-- three new columns. The snapshot row carries the immutable provider identity, so the raw evidence is joined ONLY for
-- the provider whose field meanings were verified; both the retired V1 interface and the V2 interface are admitted.
LEFT JOIN core.top100_snapshot s ON s.snapshot_id = p.snapshot_id
LEFT JOIN raw.top100_category_product r
       ON r.response_id = p.source_response_id
      AND r.ordinal = p.raw_product_index
      AND r.asin = p.asin
      AND s.provider_id = 'sellersprite'
      AND s.interface_id IN ('sellersprite:product_research', 'sellersprite:asin_list');

COMMENT ON VIEW mart.top100_product IS
 'Published Top100 ranking rows; asinUrl is derived by the API from the site code, never stored. parent_asin, parent_monthly_sales and child_sales_30d are projected from the immutable per-row SellerSprite evidence (the stored raw product JSON) and stay NULL for any other provider or when that evidence does not match exactly. Both sellersprite:product_research (historical) and sellersprite:asin_list (V2) evidence is admitted.';
COMMENT ON COLUMN mart.top100_product.parent_asin IS
 'Parent ASIN as returned by SellerSprite (`parent` on both product_research and asin_list), published only when it is 10 uppercase alphanumerics; NULL otherwise. Not a grouping key by itself: several ranks may hold different parents.';
COMMENT ON COLUMN mart.top100_product.parent_monthly_sales IS
 'Historical parent MONTHLY unit sales (`units`) from sellersprite:product_research only, as an exact non-negative integral decimal string (any size); NULL for sellersprite:asin_list (V2 monthlySales is a representative_variant estimate, no verified whole-family total), when missing, non-numeric, negative or fractional. Never a daily rate, never revenue.';
COMMENT ON COLUMN mart.top100_product.child_sales_30d IS
 'Child ASIN last-30-day unit sales (`amzUnit` on both product_research and asin_list) as an exact non-negative integral decimal string (any size); NULL when absent, invalid, negative or fractional. Never the parent figure, never revenue.';

-- Post-conditions of this transaction. Any failure here rolls the whole migration back, so a wrong privilege state or
-- a leaked raw read can never be left installed.
DO $$
DECLARE
    after_columns text;
    after_names text;
    after_definition text;
BEGIN
    SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO after_columns
    FROM information_schema.columns WHERE table_schema = 'mart' AND table_name = 'top100_product';
    SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO after_names
    FROM information_schema.columns WHERE table_schema = 'mart' AND table_name = 'top100_product'
      AND ordinal_position > 21;

    IF after_columns IS DISTINCT FROM (
        'snapshot_id,ordinal,position,rank,major_category_rank,minor_category_rank,minor_category_name,image_url,'
        'asin,brand,price,currency,rating,review_count,listed_at,listing_days,fulfillment,has_a_plus,has_video,'
        'source_response_id,raw_product_index,parent_asin,parent_monthly_sales,child_sales_30d') THEN
        RAISE EXCEPTION '0053 post-condition failed: unexpected column list %', after_columns;
    END IF;
    IF after_names IS DISTINCT FROM 'parent_asin,parent_monthly_sales,child_sales_30d' THEN
        RAISE EXCEPTION '0053 post-condition failed: unexpected appended columns %', after_names;
    END IF;

    after_definition := pg_get_viewdef('mart.top100_product'::regclass);
    IF after_definition NOT LIKE '%sellersprite:asin_list%'
       OR after_definition NOT LIKE '%sellersprite:product_research%' THEN
        RAISE EXCEPTION '0053 post-condition failed: the view does not admit both SellerSprite interfaces';
    END IF;

    IF NOT has_table_privilege('yfn_reader', 'mart.top100_product', 'SELECT') THEN
        RAISE EXCEPTION '0053 post-condition failed: yfn_reader lost SELECT on mart.top100_product';
    END IF;
    -- Mandatory: the projection may never be the way raw evidence becomes readable for the reader role.
    IF has_table_privilege('yfn_reader', 'raw.top100_category_product', 'SELECT') THEN
        RAISE EXCEPTION '0053 post-condition failed: yfn_reader holds SELECT on raw.top100_category_product';
    END IF;
END $$;

COMMIT;
