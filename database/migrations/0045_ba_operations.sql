-- Business analysis operations packs: one current JSONB document per source account, dataset, site,
-- window and grain, rebuilt from the published 072 ASIN facts by the owner-rights refresh below.
--
-- The read API fetches one document per (dataset, site, window), so an operations request stays a single
-- indexed read instead of re-aggregating facts. The payload is a JSON array of exactly the draft rows the
-- client computes on: asin_site_12m, sku_site_periods, sku_unit_costs, country_month_sales,
-- site_category_month, fx_monthly and transit_stats.
--
-- Country packs hold one country and the ALL pack keeps every country row, because the client aggregates
-- ALL itself and applies a site filter locally. Costs, FX and transit are shared: site ALL, window shared.
--
-- core.schema_version is deliberately NOT changed here: fixed_window.py and raw_collect.py refuse to run
-- unless the maximum version is 3, and this migration only adds module tables, one view and one function.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE core.ba_pack (
    source_account text NOT NULL,
    dataset        text NOT NULL,
    site           text NOT NULL,
    window_key     text NOT NULL,
    grain          text NOT NULL,
    data_as_of     date,
    refreshed_at   timestamptz NOT NULL DEFAULT now(),
    payload        jsonb NOT NULL,
    PRIMARY KEY (source_account, dataset, site, window_key, grain)
);

COMMENT ON TABLE core.ba_pack IS
 'One current JSONB document per source account, dataset, site, window and grain; replaced as a set by core.ba_refresh_operations.';
COMMENT ON COLUMN core.ba_pack.data_as_of IS
 'Latest published 072 ASIN business day the document was built from.';
COMMENT ON COLUMN core.ba_pack.payload IS
 'JSON array of the documented rows of one dataset; costs, FX and transit are site ALL with window shared.';

-- The only read surface of this module, with explicit columns: a column added to the core table is never
-- exposed by accident.
CREATE VIEW mart.ba_pack AS
SELECT source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload
FROM core.ba_pack;

COMMENT ON VIEW mart.ba_pack IS
 'Published business analysis documents: reader-only, one JSON array per dataset, site and window.';

-- Owner rights: the collector may not read mart.exchange_rates or the shop dictionaries directly, so this
-- function runs as the owner with a fixed search path and only its EXECUTE is granted to the collector.
CREATE FUNCTION core.ba_refresh_operations(p_account text)
RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_as_of date;
    v_months date[];
    v_window integer;
    v_cur_start date;
    v_prev_start date;
    v_prev_end date;
    v_last3_start date;
    v_prev3_start date;
    v_prev3_end date;
BEGIN
    PERFORM set_config('lock_timeout', '10s', true);
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('ba_operations', p_account)::text, 45));

    SELECT max(s.business_date) INTO v_as_of
      FROM mart.reporting_sales_daily s
     WHERE s.source_account = p_account AND s.interface_code = '072' AND s.dimension = 'asin'
       AND s.business_date < (now() AT TIME ZONE 'UTC')::date;  -- the current day is still being published

    DELETE FROM core.ba_pack WHERE source_account = p_account;
    IF v_as_of IS NULL THEN
        RETURN NULL;
    END IF;

    -- The three most recent closed calendar months become the draft's dynamic p_YYYY_MM keys.
    v_months := ARRAY(SELECT (date_trunc('month', v_as_of) - make_interval(months => m))::date
                        FROM generate_series(3, 1, -1) AS m);
    v_last3_start := (v_as_of - interval '3 months' + interval '1 day')::date;
    v_prev3_start := (v_as_of - interval '6 months' + interval '1 day')::date;
    v_prev3_end := (v_as_of - interval '3 months')::date;

    -- asin_site_12m: ASIN by country over the last twelve months, with the three closed months' profit.
    WITH d AS (
        SELECT s.asin, sh.country_code AS site, date_trunc('month', s.business_date)::date AS m,
               s.sales * fx.rate AS sales, s.units, s.net_profit * fx.rate AS profit,
               -coalesce(s.ad_spend, 0) * fx.rate AS ad,
               -coalesce(s.refund_amount, 0) * fx.rate AS refund,
               coalesce(s.ad_sales, 0) * fx.rate AS ad_sales
          FROM mart.reporting_sales_daily s
          JOIN mart.exchange_rates fx
            ON fx.source_account = s.source_account
           AND fx.currency = s.currency
           AND fx.rate_month = date_trunc('month', s.business_date)::date
          JOIN (SELECT DISTINCT source_account, market_id, country_code FROM mart.shops) sh
            ON sh.source_account = s.source_account AND sh.market_id = s.market_id
         WHERE s.source_account = p_account AND s.interface_code = '072' AND s.dimension = 'asin'
           AND s.business_date BETWEEN (v_as_of - interval '12 months' + interval '1 day')::date AND v_as_of
    ), t AS (
        SELECT asin, max(left(title, 60)) AS title, max(sales_manager) AS manager
          FROM mart.listings WHERE source_account = p_account GROUP BY asin
    ), b AS (
        SELECT d.asin, d.site, max(t.title) AS title, max(t.manager) AS manager,
               round(sum(d.sales)) AS sales, sum(d.units) AS units, round(sum(d.profit)) AS profit,
               round(sum(d.ad)) AS ad, round(sum(d.refund)) AS refund, round(sum(d.ad_sales)) AS ad_sales
          FROM d LEFT JOIN t ON t.asin = d.asin
         GROUP BY d.asin, d.site
        HAVING sum(d.sales) <> 0 OR sum(d.ad) <> 0
    ), pm AS MATERIALIZED (
        SELECT d.asin, d.site, d.m, round(sum(d.profit)) AS profit
          FROM d WHERE d.m = ANY (v_months) GROUP BY d.asin, d.site, d.m
    ), mo AS (
        SELECT b.asin, b.site,
               jsonb_object_agg('p_' || to_char(m.m, 'YYYY_MM'), pm.profit ORDER BY m.m) AS monthly,
               count(pm.profit) AS months_present
          FROM b CROSS JOIN unnest(v_months) AS m(m)
          LEFT JOIN pm ON pm.asin = b.asin AND pm.site = b.site AND pm.m = m.m
         GROUP BY b.asin, b.site
    ), rowdoc AS (
        SELECT b.asin, b.site,
               jsonb_build_object(
                   'asin', b.asin, 'site', b.site, 'title', b.title, 'manager', b.manager,
                   'sales', b.sales, 'units', b.units, 'profit', b.profit, 'ad', b.ad,
                   'refund', b.refund, 'ad_sales', b.ad_sales,
                   'months_present_last3', mo.months_present) || mo.monthly AS doc
          FROM b JOIN mo ON mo.asin = b.asin AND mo.site = b.site
    ), packed AS (
        SELECT r.site AS site, jsonb_agg(r.doc ORDER BY r.asin) AS payload
          FROM rowdoc r GROUP BY r.site
        UNION ALL
        SELECT 'ALL', coalesce(jsonb_agg(r.doc ORDER BY r.asin), '[]'::jsonb) FROM rowdoc r
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'asin_site_12m', packed.site, '12m', 'base', v_as_of, now(), packed.payload
      FROM packed;

    -- sku_site_periods: internal SKU (or the ASIN when the SKU is blank) by country, one pack per selected
    -- window; cur/prev are the same window one calendar year apart and last3/prev3 are adjacent quarters.
    FOREACH v_window IN ARRAY ARRAY[3, 6, 12] LOOP
        v_cur_start := (v_as_of - make_interval(months => v_window) + interval '1 day')::date;
        v_prev_start := (v_cur_start - interval '1 year')::date;
        v_prev_end := (v_as_of - interval '1 year')::date;

        WITH d AS (
            SELECT coalesce(nullif(s.sku, ''), s.asin) AS k, sh.country_code AS site, s.asin,
                   s.currency, s.business_date AS dt, s.sales AS sales_local, s.sales * fx.rate AS sales,
                   s.units, s.orders, coalesce(s.ad_orders, 0) AS ad_orders,
                   coalesce(s.impressions, 0) AS impr, coalesce(s.clicks, 0) AS clicks,
                   s.net_profit * fx.rate AS profit,
                   -coalesce(s.ad_spend, 0) * fx.rate AS ad,
                   -coalesce(s.refund_amount, 0) * fx.rate AS refund,
                   coalesce(s.ad_sales, 0) * fx.rate AS ad_sales
              FROM mart.reporting_sales_daily s
              JOIN mart.exchange_rates fx
                ON fx.source_account = s.source_account
               AND fx.currency = s.currency
               AND fx.rate_month = date_trunc('month', s.business_date)::date
              JOIN (SELECT DISTINCT source_account, market_id, country_code FROM mart.shops) sh
                ON sh.source_account = s.source_account AND sh.market_id = s.market_id
             WHERE s.source_account = p_account AND s.interface_code = '072' AND s.dimension = 'asin'
               AND s.business_date BETWEEN date '2025-01-01' AND v_as_of
        ), b AS (
            SELECT d.k, d.site, max(d.currency) AS currency,
                   string_agg(DISTINCT d.asin, ',' ORDER BY d.asin) AS asins,
                   min(d.dt) FILTER (WHERE d.units > 0) AS first_sale,
                   round(sum(d.sales) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of)) AS cur_sales,
                   round(sum(d.sales) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end)) AS prev_sales,
                   round(sum(d.sales_local) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of), 2) AS cur_sales_local,
                   round(sum(d.sales_local) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end), 2) AS prev_sales_local,
                   sum(d.units) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of) AS cur_units,
                   sum(d.units) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end) AS prev_units,
                   sum(d.orders) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of) AS cur_orders,
                   sum(d.orders) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end) AS prev_orders,
                   sum(d.ad_orders) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of) AS cur_ad_orders,
                   sum(d.ad_orders) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end) AS prev_ad_orders,
                   sum(d.impr) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of) AS cur_impr,
                   sum(d.impr) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end) AS prev_impr,
                   sum(d.clicks) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of) AS cur_clicks,
                   sum(d.clicks) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end) AS prev_clicks,
                   round(sum(d.profit) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of)) AS cur_profit,
                   round(sum(d.profit) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end)) AS prev_profit,
                   round(sum(d.ad) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of)) AS cur_ad,
                   round(sum(d.ad) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end)) AS prev_ad,
                   round(sum(d.refund) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of)) AS cur_refund,
                   round(sum(d.refund) FILTER (WHERE d.dt BETWEEN v_prev_start AND v_prev_end)) AS prev_refund,
                   round(sum(d.ad_sales) FILTER (WHERE d.dt BETWEEN v_cur_start AND v_as_of)) AS cur_ad_sales,
                   round(sum(d.sales) FILTER (WHERE d.dt BETWEEN v_last3_start AND v_as_of)) AS last3_sales,
                   round(sum(d.sales) FILTER (WHERE d.dt BETWEEN v_prev3_start AND v_prev3_end)) AS prev3_sales,
                   round(sum(d.profit) FILTER (WHERE d.dt BETWEEN v_last3_start AND v_as_of)) AS last3_profit
              FROM d
             GROUP BY d.k, d.site
            HAVING coalesce(sum(d.sales) FILTER (WHERE d.dt >= v_prev_start), 0) <> 0
        ), rowdoc AS (
            SELECT b.k, b.site, jsonb_build_object('sku', b.k) || (to_jsonb(b) - 'k') AS doc
              FROM b
        ), packed AS (
            SELECT r.site AS site, jsonb_agg(r.doc ORDER BY r.k) AS payload
              FROM rowdoc r GROUP BY r.site
            UNION ALL
            SELECT 'ALL', coalesce(jsonb_agg(r.doc ORDER BY r.k), '[]'::jsonb) FROM rowdoc r
        )
        INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
        SELECT p_account, 'sku_site_periods', packed.site, v_window::text || 'm', 'base', v_as_of, now(), packed.payload
          FROM packed;
    END LOOP;

    -- country_month_sales: up to 24 closed calendar months by country, used by profit and by the season heatmap.
    WITH d AS (
        SELECT sh.country_code AS site, to_char(date_trunc('month', s.business_date), 'YYYY-MM') AS month,
               round(sum(s.sales * fx.rate)) AS sales, sum(s.units) AS units,
               round(sum(s.net_profit * fx.rate)) AS profit
          FROM mart.reporting_sales_daily s
          JOIN mart.exchange_rates fx
            ON fx.source_account = s.source_account
           AND fx.currency = s.currency
           AND fx.rate_month = date_trunc('month', s.business_date)::date
          JOIN (SELECT DISTINCT source_account, market_id, country_code FROM mart.shops) sh
            ON sh.source_account = s.source_account AND sh.market_id = s.market_id
         WHERE s.source_account = p_account AND s.interface_code = '072' AND s.dimension = 'asin'
           AND s.business_date BETWEEN (date_trunc('month', v_as_of) - interval '24 months')::date
                                   AND (date_trunc('month', v_as_of) - interval '1 day')::date
         GROUP BY sh.country_code, date_trunc('month', s.business_date)
    ), rowdoc AS (
        SELECT d.site, d.month, to_jsonb(d) AS doc FROM d
    ), packed AS (
        SELECT r.site AS site, jsonb_agg(r.doc ORDER BY r.month) AS payload
          FROM rowdoc r GROUP BY r.site
        UNION ALL
        SELECT 'ALL', coalesce(jsonb_agg(r.doc ORDER BY r.site, r.month), '[]'::jsonb) FROM rowdoc r
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'country_month_sales', packed.site, '24m', 'base', v_as_of, now(), packed.payload
      FROM packed;

    -- site_category_month: the same closed months by country and observed category, for the season view.
    WITH d AS (
        SELECT sh.country_code AS site, coalesce(nullif(s.category, ''), U&'(\672A\5206\7C7B)') AS category,
               to_char(date_trunc('month', s.business_date), 'YYYY-MM') AS month,
               round(sum(s.sales * fx.rate)) AS sales, sum(s.units) AS units
          FROM mart.reporting_sales_daily s
          JOIN mart.exchange_rates fx
            ON fx.source_account = s.source_account
           AND fx.currency = s.currency
           AND fx.rate_month = date_trunc('month', s.business_date)::date
          JOIN (SELECT DISTINCT source_account, market_id, country_code FROM mart.shops) sh
            ON sh.source_account = s.source_account AND sh.market_id = s.market_id
         WHERE s.source_account = p_account AND s.interface_code = '072' AND s.dimension = 'asin'
           AND s.business_date BETWEEN (date_trunc('month', v_as_of) - interval '24 months')::date
                                   AND (date_trunc('month', v_as_of) - interval '1 day')::date
         GROUP BY sh.country_code, coalesce(nullif(s.category, ''), U&'(\672A\5206\7C7B)'), date_trunc('month', s.business_date)
        HAVING sum(s.sales) <> 0
    ), rowdoc AS (
        SELECT d.site, d.category, d.month, to_jsonb(d) AS doc FROM d
    ), packed AS (
        SELECT r.site AS site, jsonb_agg(r.doc ORDER BY r.category, r.month) AS payload
          FROM rowdoc r GROUP BY r.site
        UNION ALL
        SELECT 'ALL', coalesce(jsonb_agg(r.doc ORDER BY r.site, r.category, r.month), '[]'::jsonb) FROM rowdoc r
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'site_category_month', packed.site, '24m', 'base', v_as_of, now(), packed.payload
      FROM packed;

    -- sku_unit_costs: current stock purchase and first-leg cost plus the FBA fee converted at the fee month.
    WITH inv AS (
        SELECT sku, round(avg(nullif(purchase_cost, 0)), 2) AS purchase_cost,
               round(avg(nullif(first_leg_cost, 0)), 2) AS first_leg_cost
          FROM mart.fba_inventory_current
         WHERE source_account = p_account
         GROUP BY sku
    ), fee AS (
        SELECT l.sku, round(avg(l.fee * fx.rate), 2) AS fba_fee_cny
          FROM mart.listings_enriched l
          JOIN mart.exchange_rates fx
            ON fx.source_account = l.source_account
           AND fx.currency = l.fee_currency
           AND fx.rate_month = date_trunc('month', v_as_of)::date
         WHERE l.source_account = p_account
         GROUP BY l.sku
    ), t AS (
        SELECT sku, max(left(title, 60)) AS title
          FROM mart.listings WHERE source_account = p_account GROUP BY sku
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'sku_unit_costs', 'ALL', 'shared', 'base', v_as_of, now(),
           coalesce(jsonb_agg(jsonb_build_object(
               'sku', coalesce(inv.sku, fee.sku), 'title', t.title,
               'purchase_cost', inv.purchase_cost, 'first_leg_cost', inv.first_leg_cost,
               'fba_fee_cny', fee.fba_fee_cny) ORDER BY coalesce(inv.sku, fee.sku)), '[]'::jsonb)
      FROM inv FULL JOIN fee ON fee.sku = inv.sku
      LEFT JOIN t ON t.sku = coalesce(inv.sku, fee.sku);

    -- fx_monthly: the account's monthly currency-to-CNY rates over the closed months plus the current month.
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'fx_monthly', 'ALL', 'shared', 'base', v_as_of, now(),
           coalesce(jsonb_agg(jsonb_build_object(
               'currency', fx.currency, 'month', to_char(fx.rate_month, 'YYYY-MM'), 'rate', fx.rate)
               ORDER BY fx.currency, fx.rate_month), '[]'::jsonb)
      FROM mart.exchange_rates fx
     WHERE fx.source_account = p_account
       AND fx.currency IN ('EUR', 'GBP', 'PLN', 'SEK')
       AND fx.rate_month BETWEEN (date_trunc('month', v_as_of) - interval '24 months')::date
                             AND date_trunc('month', v_as_of)::date;

    -- transit_stats: observed p50 and p90 shipment days per mode; excluded observations never count.
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'transit_stats', 'ALL', 'shared', 'base', v_as_of, now(),
           coalesce(jsonb_agg(jsonb_build_object(
               'mode', mode, 'shipments', shipments, 'p50', p50, 'p90', p90)
               ORDER BY shipments DESC, mode), '[]'::jsonb)
      FROM (
          SELECT mode, count(*) AS shipments,
                 percentile_cont(0.5) WITHIN GROUP (ORDER BY transit_days) AS p50,
                 percentile_cont(0.9) WITHIN GROUP (ORDER BY transit_days) AS p90
            FROM mart.fba_transit
           WHERE source_account = p_account AND exclusion_reason IS NULL AND mode IS NOT NULL
           GROUP BY mode
      ) t;

    RETURN v_as_of;
END;
$$;

REVOKE ALL ON FUNCTION core.ba_refresh_operations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.ba_refresh_operations(text) TO yfn_collector;

REVOKE ALL ON core.ba_pack, mart.ba_pack FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.ba_pack TO yfn_collector;
GRANT SELECT ON mart.ba_pack TO yfn_reader;

-- yfn_data_viewer is optional on this installation: granted only where the role already exists, and no role
-- is created here. hermes_reader is deliberately not granted anything by this migration.
DO $grants$
DECLARE
    grantee name;
BEGIN
    FOR grantee IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = 'yfn_data_viewer' LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA mart TO %I', grantee);
        EXECUTE format('GRANT SELECT ON mart.ba_pack TO %I', grantee);
    END LOOP;
END
$grants$;

COMMIT;
