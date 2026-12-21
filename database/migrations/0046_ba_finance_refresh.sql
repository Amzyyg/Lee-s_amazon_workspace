-- Business analysis finance packs: the 063 profit datasets of one account, rebuilt from the published settlement
-- lines and the account's monthly FX rates by the owner-rights refresh below.
--
-- The profit tab reads three datasets. fin063_waterfall carries, for one profit grain, the ordered excluding_pln
-- and all_currencies waterfall arrays; fin063_asin_month carries the ASIN rankings in local currency with PLN
-- excluded; finance_months carries the ordered YYYY-MM labels the client renders. Only the six grains the profit
-- tab offers are published: market is dropped because its 063 profit totals disagree with every other grain by an
-- order of magnitude. Nothing is added across query types, because each grain is a pack of its own.
--
-- A month is used only when it closed before the 072 as-of date and every calendar day of it from 2026-08-24 on is
-- published in core.ba_finance_publication, so a month appears only when the settlement slices of all its days are
-- there. Amounts are converted at the account's month rate before aggregation, both arrays are aggregated
-- independently from those unrounded converted amounts, and only the published JSON is rounded.
--
-- The waterfall bridges ex-VAT sales to profit over purchase, freight, commission, fba_fee, storage, ads, refunds,
-- tax_net and other, and promo is always 0 because it is not part of the bridge: the promotion fields are already
-- inside ex-VAT sales, so the pack reports them apart as the informational promo_in_sales percentage read from the
-- promo column. Which 063 source field feeds which line is the projector's mapping and is never re-derived here.
--
-- core.schema_version is deliberately NOT changed here: fixed_window.py and raw_collect.py refuse to run unless the
-- maximum version is 3, and this migration only adds one function.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE FUNCTION core.ba_refresh_finance(p_account text, p_as_of date)
RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_months date[];
    v_sites  text[] := ARRAY['BE', 'DE', 'ES', 'FR', 'IE', 'IT', 'NL', 'PL', 'SE', 'UK'];
    v_grains text[] := ARRAY['asin', 'category', 'father_asin', 'spu', 'sku', 'msku'];
BEGIN
    PERFORM set_config('lock_timeout', '10s', true);
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('ba_finance', p_account)::text, 45));

    -- A month counts only when it closed before the as-of date and every calendar day of it since the projection
    -- start is published; the three most recent such months, ascending, become the finance window.
    v_months := ARRAY(
        SELECT recent.month_start
          FROM (
              SELECT month_start
                FROM (SELECT (date_trunc('month', p_as_of) - make_interval(months => n))::date AS month_start,
                             ((date_trunc('month', p_as_of) - make_interval(months => n)) + interval '1 month')::date - 1 AS month_end
                        FROM generate_series(0, 11) AS n) AS g
               CROSS JOIN LATERAL (SELECT greatest(g.month_start, date '2026-08-24') AS first_day) AS f
               WHERE g.month_end <= p_as_of
                 AND (SELECT count(DISTINCT p.settlement_day)
                        FROM core.ba_finance_publication p
                       WHERE p.source_account = p_account
                         AND p.settlement_day BETWEEN f.first_day AND g.month_end)
                     = g.month_end - f.first_day + 1
               ORDER BY month_start DESC
               LIMIT 3
          ) AS recent
         ORDER BY recent.month_start
    );

    DELETE FROM core.ba_pack
     WHERE source_account = p_account
       AND dataset IN ('fin063_waterfall', 'fin063_asin_month', 'finance_months');

    -- fin063_waterfall: one pack per European site and grain. finance_line_fields is the single list of the amount
    -- columns behind the waterfall lines: promo is a fixed zero and promo_in_sales carries the informational
    -- promotion share. Both arrays come from the same converted rows, so a PLN-only site keeps an empty
    -- excluding_pln array while all_currencies keeps its months.
    WITH base AS (
        SELECT f.query_type AS grain, sh.country_code AS site,
               date_trunc('month', f.settlement_day)::date AS m,
               f.currency, fx.rate,
               f.sales * fx.rate AS sales, f.profit * fx.rate AS profit,
               f.purchase * fx.rate AS purchase, f.freight * fx.rate AS freight,
               f.commission * fx.rate AS commission, f.fba_fee * fx.rate AS fba_fee,
               f.storage * fx.rate AS storage, f.ads * fx.rate AS ads,
               f.promo * fx.rate AS promo, f.refunds * fx.rate AS refunds,
               f.tax_net * fx.rate AS tax_net, f.other * fx.rate AS other
          FROM mart.ba_finance_daily f
          JOIN (SELECT DISTINCT source_account, market_id, country_code
                  FROM mart.shops
                 WHERE country_code = ANY (v_sites)) sh
            ON sh.source_account = f.source_account AND sh.market_id = f.market_id
          LEFT JOIN mart.exchange_rates fx
            ON fx.source_account = f.source_account
           AND fx.currency = f.currency
           AND fx.rate_month = date_trunc('month', f.settlement_day)::date
         WHERE f.source_account = p_account
           AND f.query_type = ANY (v_grains)
           AND date_trunc('month', f.settlement_day)::date = ANY (v_months)
    ), scope AS (
        SELECT v.label, b.grain, b.site, b.m, b.sales, b.profit,
               b.purchase, b.freight, b.commission, b.fba_fee, b.storage,
               b.ads, b.promo, b.refunds, b.tax_net, b.other
          FROM base b
          CROSS JOIN (VALUES ('excluding_pln'), ('all_currencies')) AS v(label)
         WHERE b.rate IS NOT NULL
           AND (v.label = 'all_currencies' OR b.currency <> 'PLN')
    ), totals AS (
        SELECT label, coalesce(site, 'ALL') AS site, grain, m,
               sum(sales) AS sales, sum(profit) AS profit
          FROM scope
         GROUP BY label, grain, m, GROUPING SETS ((site), ())
        HAVING sum(sales) <> 0
    ), finance_line_fields AS (
        SELECT label, coalesce(site, 'ALL') AS site, grain, m, line, coalesce(sum(amount), 0) AS amount
          FROM scope
          CROSS JOIN LATERAL (VALUES
              ('purchase', purchase), ('freight', freight), ('commission', commission),
              ('fba_fee', fba_fee), ('storage', storage), ('ads', ads), ('promo', 0::numeric),
              ('refunds', refunds), ('tax_net', tax_net), ('other', other),
              ('promo_in_sales', promo)) AS l(line, amount)
         GROUP BY label, grain, m, line, GROUPING SETS ((site), ())
    ), docs AS (
        SELECT t.label, t.site, t.grain, t.m,
               jsonb_build_object('month', to_char(t.m, 'YYYY-MM'),
                                  'sales_ex_vat_wan', round(t.sales / 10000, 1))
               || jsonb_object_agg(l.line, round(100 * l.amount / t.sales, 1) ORDER BY l.line)
               || jsonb_build_object('profit_wan', round(t.profit / 10000, 1),
                                     'margin', round(100 * t.profit / t.sales, 1)) AS doc
          FROM totals t
          JOIN finance_line_fields l
            ON l.label = t.label AND l.site = t.site AND l.grain = t.grain AND l.m = t.m
         GROUP BY t.label, t.site, t.grain, t.m, t.sales, t.profit
    ), arrays AS (
        SELECT label, site, grain, jsonb_agg(doc ORDER BY m) AS payload
          FROM docs
         GROUP BY label, site, grain
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'fin063_waterfall', a.site, '3m', a.grain, p_as_of, now(),
           jsonb_build_object('excluding_pln', coalesce(e.payload, '[]'::jsonb), 'all_currencies', a.payload)
      FROM arrays a
      LEFT JOIN arrays e ON e.label = 'excluding_pln' AND e.site = a.site AND e.grain = a.grain
     WHERE a.label = 'all_currencies';

    -- fin063_asin_month: the ASIN-grain settlement lines in their local currency with PLN excluded, one row per
    -- month, ASIN and currency, and only the narrower detail components for cost, refund and storage.
    WITH lines AS (
        SELECT sh.country_code AS site, date_trunc('month', f.settlement_day)::date AS m,
               f.dimension_key AS asin, f.currency AS cur,
               f.sales, f.profit, f.ads, f.detail_cogs, f.detail_refunds, f.detail_storage
          FROM mart.ba_finance_daily f
          JOIN (SELECT DISTINCT source_account, market_id, country_code
                  FROM mart.shops
                 WHERE country_code = ANY (v_sites)) sh
            ON sh.source_account = f.source_account AND sh.market_id = f.market_id
         WHERE f.source_account = p_account
           AND f.query_type = 'asin'
           AND f.currency <> 'PLN'
           AND date_trunc('month', f.settlement_day)::date = ANY (v_months)
    ), agg AS (
        SELECT coalesce(site, 'ALL') AS site, m, asin, cur,
               round(sum(sales), 2) AS sales, round(sum(profit), 2) AS profit,
               round(coalesce(sum(ads), 0), 2) AS ads,
               round(coalesce(sum(detail_cogs), 0), 2) AS cogs,
               round(coalesce(sum(detail_refunds), 0), 2) AS refunds,
               round(coalesce(sum(detail_storage), 0), 2) AS storage
          FROM lines
         GROUP BY m, asin, cur, GROUPING SETS ((site), ())
        HAVING sum(sales) <> 0 OR sum(profit) <> 0
    ), docs AS (
        SELECT site, m, asin, jsonb_build_object(
                   'm', to_char(m, 'YYYY-MM'), 'asin', asin, 'cur', cur,
                   'sales', sales, 'profit', profit, 'ads', ads,
                   'cogs', cogs, 'refunds', refunds, 'storage', storage) AS doc
          FROM agg
    ), arrays AS (
        SELECT site, jsonb_agg(doc ORDER BY m, asin) AS payload
          FROM docs
         GROUP BY site
    )
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'fin063_asin_month', arrays.site, '3m', 'asin', p_as_of, now(), arrays.payload
      FROM arrays;

    -- finance_months: the ordered YYYY-MM labels of the months the finance packs cover, one array for every site.
    INSERT INTO core.ba_pack (source_account, dataset, site, window_key, grain, data_as_of, refreshed_at, payload)
    SELECT p_account, 'finance_months', 'ALL', '3m', 'base', p_as_of, now(),
           to_jsonb(ARRAY(SELECT to_char(d, 'YYYY-MM') FROM unnest(v_months) AS d));

    RETURN p_as_of;
END;
$$;

REVOKE ALL ON FUNCTION core.ba_refresh_finance(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.ba_refresh_finance(text, date) TO yfn_collector;

COMMIT;
