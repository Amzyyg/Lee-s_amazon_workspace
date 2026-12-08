-- Top100 parent/variant sales projection.
--
-- The Top100 table needs to fold the variants of one parent ASIN and to show sales. The provider fields that carry
-- those facts are already stored, verbatim and immutably, in raw.top100_category_product.product (documented in
-- docs/mcp-catalog.md, product_research section): `parent` = parent ASIN, `units` = parent MONTHLY unit sales,
-- `amzUnit` = the CHILD's last-30-day units. `amzSales`/`revenue` are money, not units, and are deliberately unused.
--
-- This migration EXTENDS the existing read projection with exactly three allowlisted scalar values taken from that
-- immutable evidence. It writes no row, backfills nothing and grants nothing:
--   * the projection stays the single mart view mart.top100_product, still SELECT-only for yfn_reader;
--   * raw evidence is NOT exposed: yfn_reader keeps no privilege on raw.*, and the view keeps its CURRENT owner, which
--     must already be able to read the fixed joins it adds (CREATE OR REPLACE VIEW preserves the owner, it does not
--     transfer ownership to the migrating role);
--   * no raw payload, no nested object and no money field crosses into mart;
--   * a row whose evidence does not match exactly (response id + page-local index + ASIN) yields NULL for the three
--     new columns instead of a guessed value, and no core row can be dropped by the left joins;
--   * non-SellerSprite providers (sorftime-legacy, or any future provider whose contract is unverified) also yield
--     NULL, because their `parent`/`units`/`amzUnit` meanings have not been confirmed against a stored response.
--
-- Adding columns at the END of the existing column list is what makes CREATE OR REPLACE VIEW valid here; every
-- existing column keeps its name, order and type, so the current API and any other reader stay binary compatible.
-- core.schema_version is NOT touched: it is a separate projection-generation marker and this migration changes no
-- table, no row and no privilege, only the shape of one read-only view.
--
-- The change is purely additive, so it can be reverted only by a separately reviewed plan: this file never drops,
-- cascades or rewrites the view, and a still-extended view is harmless while an older API keeps reading the 21
-- columns it knows.

BEGIN;

SET LOCAL lock_timeout = '10s';

-- Fail closed unless the shape this projection extends is really installed, and refuse an already-extended view (no
-- blind replay). The current owner of the view must be able to read every table the new joins touch.
DO $$
DECLARE
    existing_columns text;
    view_owner name;
    expected_before constant text := 'snapshot_id,ordinal,position,rank,major_category_rank,minor_category_rank,'
        'minor_category_name,image_url,asin,brand,price,currency,rating,review_count,listed_at,listing_days,'
        'fulfillment,has_a_plus,has_video,source_response_id,raw_product_index';
BEGIN
    IF to_regclass('core.top100_snapshot') IS NULL
       OR to_regclass('core.top100_product') IS NULL
       OR to_regclass('raw.top100_category_product') IS NULL THEN
        RAISE EXCEPTION '0021 requires 0020: core.top100_snapshot, core.top100_product and raw.top100_category_product must exist';
    END IF;

    IF (SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'raw' AND table_name = 'top100_category_product' AND column_name = 'product')
       IS DISTINCT FROM 'jsonb' THEN
        RAISE EXCEPTION '0021 expects raw.top100_category_product.product to be jsonb';
    END IF;

    IF to_regclass('mart.top100_product') IS NULL THEN
        RAISE EXCEPTION '0021 requires the 0020 view mart.top100_product';
    END IF;

    SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO existing_columns
    FROM information_schema.columns WHERE table_schema = 'mart' AND table_name = 'top100_product';

    IF existing_columns IS DISTINCT FROM expected_before THEN
        RAISE EXCEPTION '0021 refuses to replace mart.top100_product: expected the 21-column 0020 shape, found %. '
            'Nothing was changed; an already-extended view is not replayed here.', existing_columns;
    END IF;

    SELECT pg_get_userbyid(relowner) INTO view_owner
    FROM pg_class WHERE oid = 'mart.top100_product'::regclass;

    IF NOT has_table_privilege(view_owner, 'core.top100_product', 'SELECT')
       OR NOT has_table_privilege(view_owner, 'core.top100_snapshot', 'SELECT')
       OR NOT has_table_privilege(view_owner, 'raw.top100_category_product', 'SELECT') THEN
        RAISE EXCEPTION '0021: the existing owner % of mart.top100_product cannot read the joined evidence tables, '
            'so the extended projection could not be read. Nothing was changed.', view_owner;
    END IF;

    RAISE NOTICE '0021: view owner % keeps ownership and the evidence joins', view_owner;
END $$;

-- The 21 existing columns keep their exact names, order and types; the three derived columns are appended.
--
-- A unit count is published only when it is an exact non-negative INTEGRAL JSON number. `jsonb_typeof = 'number'`
-- already proves a finite parsed JSON numeric, so no text pattern and no float is involved: the value is compared
-- with its own truncation in exact `numeric` arithmetic and rendered back as text, which keeps a count larger than
-- int64 exact instead of narrowing it. A missing key, a JSON null, a string, a boolean, a negative value or a
-- fractional value therefore yields NULL instead of an exception or an invented 0.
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
       -- Parent MONTHLY unit sales (`units`), not a daily figure and not revenue.
       CASE WHEN jsonb_typeof(r.product -> 'units') = 'number'
            THEN CASE WHEN (r.product ->> 'units')::numeric >= 0
                       AND (r.product ->> 'units')::numeric = trunc((r.product ->> 'units')::numeric)
                      THEN trunc((r.product ->> 'units')::numeric)::text
                 END
       END AS parent_monthly_sales,
       -- CHILD last-30-day units (`amzUnit`). Never replaced by the parent figure and never derived from revenue.
       CASE WHEN jsonb_typeof(r.product -> 'amzUnit') = 'number'
            THEN CASE WHEN (r.product ->> 'amzUnit')::numeric >= 0
                       AND (r.product ->> 'amzUnit')::numeric = trunc((r.product ->> 'amzUnit')::numeric)
                      THEN trunc((r.product ->> 'amzUnit')::numeric)::text
                 END
       END AS child_sales_30d
FROM core.top100_product p
-- Left joins only: a product row is published even when its evidence cannot be attached, it just yields NULL for the
-- three new columns. The snapshot row carries the immutable provider identity, so the raw evidence is joined ONLY for
-- the provider whose field meanings were verified against a stored response; every other provider keeps them NULL.
LEFT JOIN core.top100_snapshot s ON s.snapshot_id = p.snapshot_id
LEFT JOIN raw.top100_category_product r
       ON r.response_id = p.source_response_id
      AND r.ordinal = p.raw_product_index
      AND r.asin = p.asin
      AND s.provider_id = 'sellersprite'
      AND s.interface_id = 'sellersprite:product_research';

COMMENT ON VIEW mart.top100_product IS
 'Published Top100 ranking rows; asinUrl is derived by the API from the site code, never stored. parent_asin, parent_monthly_sales and child_sales_30d are projected from the immutable per-row SellerSprite evidence (the stored raw product JSON) and stay NULL for any other provider or when that evidence does not match exactly.';
COMMENT ON COLUMN mart.top100_product.parent_asin IS
 'Parent ASIN as returned by SellerSprite product_research (`parent`), published only when it is 10 uppercase alphanumerics; NULL otherwise. Not a grouping key by itself: several ranks may hold different parents.';
COMMENT ON COLUMN mart.top100_product.parent_monthly_sales IS
 'Parent MONTHLY unit sales (`units`) as an exact non-negative integral decimal string (any size); NULL when missing, non-numeric, negative or fractional. Never a daily rate, never revenue.';
COMMENT ON COLUMN mart.top100_product.child_sales_30d IS
 'Child ASIN last-30-day unit sales (`amzUnit`) as an exact non-negative integral decimal string (any size); NULL when absent, invalid, negative or fractional. Never the parent figure, never revenue.';

-- Post-conditions of this transaction. Any failure here rolls the whole migration back, so a wrong privilege state or
-- a leaked raw read can never be left installed.
DO $$
DECLARE
    after_columns text;
    after_names text;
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
        RAISE EXCEPTION '0021 post-condition failed: unexpected column list %', after_columns;
    END IF;
    IF after_names IS DISTINCT FROM 'parent_asin,parent_monthly_sales,child_sales_30d' THEN
        RAISE EXCEPTION '0021 post-condition failed: unexpected appended columns %', after_names;
    END IF;

    IF NOT has_table_privilege('yfn_reader', 'mart.top100_product', 'SELECT') THEN
        RAISE EXCEPTION '0021 post-condition failed: yfn_reader lost SELECT on mart.top100_product';
    END IF;
    -- Mandatory: the projection may never be the way raw evidence becomes readable for the reader role.
    IF has_table_privilege('yfn_reader', 'raw.top100_category_product', 'SELECT') THEN
        RAISE EXCEPTION '0021 post-condition failed: yfn_reader holds SELECT on raw.top100_category_product';
    END IF;
END $$;

COMMIT;
