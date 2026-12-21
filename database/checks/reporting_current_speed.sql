-- R5 speed probes: old serving views against the mart.reporting_*_current_candidate views.
--
-- Card 9 of tmp/当前版表落地-20261214. Read-only; run after migration 0042 on the loopback fixture,
-- e.g. psql -X -h 127.0.0.1 -p $env:R5_REHEARSAL_PORT -d reporting_current_rehearsal -f database/checks/reporting_current_speed.sql
--
-- Statements are replayed verbatim as the shipped code runs them (release PDB texts in
-- docs/release/ad-effective-batch-20261209). Request parameters are the fixed four-contract values and the
-- page-timing parameters recorded in tmp/前端显示慢诊断-20261213/answer-b.md; they are listed per probe in
-- current_speed_parameter and substituted at run time, so the statements stay byte-identical to the release.
--
-- The candidate variant is the same statement with the serving relation replaced by its R5 counterpart:
--   mart.reporting_ad_daily    -> mart.reporting_ad_current_candidate
--   mart.reporting_sales_daily -> mart.reporting_sales_current_candidate
-- and the sales options statement is measured against the stored option members instead of a fact scan.
--
-- Every probe runs twice for each variant: EXPLAIN (ANALYZE, BUFFERS) for the plan, buffers and node rows,
-- then a plain count for the result row count, with the statement wall time taken around the EXPLAIN.
-- The measurement table at the end reports rows and wall_ms for the first and the repeat run.

\set ON_ERROR_STOP on
\pset pager off
SET statement_timeout = '120s';

CREATE TEMP TABLE current_speed_probe (
    seq integer NOT NULL,
    probe text PRIMARY KEY,
    swap_from text NOT NULL,
    swap_to text NOT NULL,
    body text NOT NULL
);
CREATE TEMP TABLE current_speed_probe_candidate (
    probe text PRIMARY KEY,
    body text NOT NULL
);
CREATE TEMP TABLE current_speed_parameter (
    probe text NOT NULL,
    name text NOT NULL,
    literal text NOT NULL,
    PRIMARY KEY (probe, name)
);
CREATE TEMP TABLE current_speed_measurement (
    seq integer NOT NULL,
    probe text NOT NULL,
    variant text NOT NULL,
    run_no integer NOT NULL,
    result_rows bigint NOT NULL,
    wall_ms numeric NOT NULL,
    plan text NOT NULL
);
INSERT INTO current_speed_probe (seq, probe, swap_from, swap_to, body) VALUES
-- contract 1 campaigns: POST /api/ads/campaigns/query; site 49, 2026-11-09..2026-12-08, all states/targeting, CNY, cost desc, page 1 of 50
(1, 'ads_campaigns', 'mart.reporting_ad_daily', 'mart.reporting_ad_current_candidate', $probe$
WITH layer AS MATERIALIZED (
  -- ONE read of the published mart for every layer this statement derives from it. The mart resolves the
  -- published pointer through current_batch/reporting_batch, so each separate scan re-reads far more rows
  -- than it keeps and repeats that pointer join: measured on the default list request, campaign scanned
  -- 323k rows for 30.5k kept, keyword 726k for 66k, target 203k for 13.6k, and the pointer joins ran three
  -- times. Reading the three report kinds once and letting each consumer keep its own exact predicates
  -- removes two of those scans and two of those pointer joins. The prefilter below is the UNION of what the
  -- consumers need: the layer kinds and business_date<=@meta_end, restricted further by exactly the request-wide
  -- market/campaign/@keys arguments that every consumer already applies or joins on (meta_rows applies all four,
  -- keyword_history the market/campaign ones, and target_counts is join-filtered by the scope derived from
  -- meta_rows), so it stays a strict superset: no consumer row set, ordering key, filter or count can change.
  -- The ad type, currency, state, targeting, portfolio, name, owner and ASIN/SKU metadata filters deliberately
  -- stay OUT of this evidence history, and there is no lower date bound on it.
  -- facts stays on the mart because it reads the narrow metric window through its own index path and needs the
  -- metric columns this row shape omits.
  SELECT report_kind,source_account,market_id,campaign_id,ad_type,currency,business_date,published_at,row_no,
         campaign_name,portfolio_id,portfolio_name,targeting_type,state,serving_status,daily_budget,
         group_id,keyword_id,keyword_text,match_type,target_id,expression
  FROM mart.reporting_ad_daily
  WHERE report_kind IN ('campaign','keyword','target') AND business_date<=@meta_end
    AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR campaign_id=ANY(@campaigns) OR market_id||':'||campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR market_id||':'||campaign_id=ANY(@keys))
), facts AS (
  SELECT f.* FROM mart.reporting_ad_daily f
  WHERE f.report_kind='campaign' AND f.business_date BETWEEN @metric_start AND @metric_end
    AND (@type='all' OR f.ad_type=@type)
    AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
), metric_rows AS (
  SELECT source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date AS rate_month,count(*) AS data_rows,
sum(impressions) AS impressions,sum(clicks) AS clicks,sum(cost) AS cost,sum(ad_orders) AS ad_orders,sum(ad_sales) AS ad_sales
  FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date
), meta_rows AS (
  SELECT f.* FROM layer f
  WHERE f.report_kind='campaign' AND f.business_date<=@meta_end
    AND (@type='all' OR f.ad_type=@type)
    AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
), latest_meta AS (
  SELECT DISTINCT ON (source_account,market_id,campaign_id,ad_type,currency) * FROM meta_rows
  ORDER BY source_account,market_id,campaign_id,ad_type,currency,business_date DESC,published_at DESC,row_no DESC
), product_matches AS (
  -- Legacy asin/sku filters: a distinct campaign key set, never a multiplying join on daily rows.
  SELECT DISTINCT source_account,market_id,campaign_id FROM mart.reporting_ad_daily
  WHERE report_kind='product' AND business_date<=@meta_end
    AND (@asin<>'' OR @sku<>'')
    AND (@asin='' OR asin ILIKE '%'||@asin||'%')
    AND (@sku='' OR msku ILIKE '%'||@sku||'%')
), scoped_meta AS MATERIALIZED (
  -- The legacy metadata filters, evaluated once on the latest metadata row of each identity. They only read that
  -- row (and independent evidence tables), and the LEFT JOINs below neither filter nor multiply, so applying them
  -- here before the layer evidence shrinks the evidence scope without changing the cohort.
  SELECT m.* FROM latest_meta m
  WHERE (@state='all' OR CASE lower(m.state) WHEN '0' THEN 'enabled' WHEN '1' THEN 'paused' WHEN '2' THEN 'archived' ELSE lower(m.state) END=@state)
    AND (@targeting='all' OR CASE WHEN lower(coalesce(m.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
         WHEN lower(coalesce(m.targeting_type,'')) IN ('0','manual') THEN 'manual' ELSE 'unknown' END=@targeting)
    AND (@q='' OR concat_ws(' ',m.campaign_name,m.campaign_id) ILIKE '%'||@q||'%')
    AND (cardinality(@portfolios::text[])=0 OR m.portfolio_id=ANY(@portfolios))
    AND (cardinality(@owners::text[])=0 OR EXISTS (
        SELECT 1 FROM mart.reporting_ad_daily product JOIN mart.listings l
        ON l.market_id=product.market_id AND l.source_account=product.source_account AND l.asin=product.asin
        WHERE product.report_kind='product' AND product.source_account=m.source_account AND product.market_id=m.market_id
        AND product.campaign_id=m.campaign_id AND l.sales_manager=ANY(@owners)))
    AND (@asin='' AND @sku='' OR EXISTS (SELECT 1 FROM product_matches pm WHERE pm.source_account=m.source_account
         AND pm.market_id=m.market_id AND pm.campaign_id=m.campaign_id))
), scope AS MATERIALIZED (
  -- The campaign identities the evidence is aggregated for: exactly the legacy evidence boundary.
  SELECT DISTINCT source_account,market_id,campaign_id FROM scoped_meta
), keyword_history AS MATERIALIZED (
  -- The keyword history of the coarse request scope, read ONCE as a materialized set of only the columns the
  -- latest-row rule needs. Without this fence the planner rewrites the exact identity join below into one index
  -- scan per cohort campaign (323 loops x ~922 raw rows, 3.7 s, on the measured production plan), re-reading the
  -- same mart history for every campaign. The market/campaign restrictions here are the request-wide arguments
  -- that meta_rows already applies to the metadata anchor, never the per-row scope, so this is one uncorrelated
  -- scan whose rows the exact identity join narrows: the prefilter cannot change a count.
  SELECT k.source_account,k.market_id,k.campaign_id,k.group_id,k.keyword_id,k.keyword_text,k.match_type,
         k.business_date,k.published_at,k.row_no
  FROM layer k
  WHERE k.report_kind='keyword' AND k.business_date<=@meta_end
    AND (cardinality(@shops::text[])=0 OR k.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR k.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR k.campaign_id=ANY(@campaigns) OR k.market_id||':'||k.campaign_id=ANY(@campaigns))
), keyword_latest AS (
  -- One latest row per cohort campaign and keyword target (group + keyword id/text); codes 0/1/2 and their names
  -- both count, and an unrecognised match type is never guessed.
  SELECT DISTINCT ON (k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))
         k.source_account,k.market_id,k.campaign_id,
         CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'
           WHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind
  FROM keyword_history k
  JOIN scope s ON s.source_account=k.source_account AND s.market_id=k.market_id AND s.campaign_id=k.campaign_id
  ORDER BY k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),
           k.business_date DESC,k.published_at DESC,k.row_no DESC
), keyword_counts AS (
  SELECT source_account,market_id,campaign_id,
         count(*) FILTER (WHERE kind='exact') AS n_exact,count(*) FILTER (WHERE kind='phrase') AS n_phrase,
         count(*) FILTER (WHERE kind='broad') AS n_broad,count(*) FILTER (WHERE kind='unknown') AS n_unknown
  FROM keyword_latest GROUP BY source_account,market_id,campaign_id
), target_counts AS (
  -- One row per distinct target identity (group + coalesced target id/expression) of a cohort campaign.
  SELECT source_account,market_id,campaign_id,count(*) AS n_target FROM (
    SELECT DISTINCT x.source_account,x.market_id,x.campaign_id,x.group_id,
           coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid
    FROM layer x
    JOIN scope s ON s.source_account=x.source_account AND s.market_id=x.market_id AND s.campaign_id=x.campaign_id
    WHERE x.report_kind='target' AND x.business_date<=@meta_end) t
  GROUP BY source_account,market_id,campaign_id
), cohort AS (
  SELECT m.source_account,m.market_id,m.campaign_id,m.ad_type,m.currency,m.campaign_name,m.portfolio_id,
         m.portfolio_name,m.targeting_type,m.state,m.serving_status,m.daily_budget,
         m.published_at AS observed_at,m.business_date AS metadata_date,x.rate_month,
         x.impressions,x.clicks,x.cost,x.ad_orders,x.ad_sales,coalesce(x.data_rows,0) AS data_rows,
         sh.store_name AS shop_name,sh.market_name AS site_name
  FROM scoped_meta m
  LEFT JOIN metric_rows x ON x.source_account=m.source_account AND x.market_id=m.market_id
    AND x.campaign_id=m.campaign_id AND x.ad_type=m.ad_type AND x.currency IS NOT DISTINCT FROM m.currency
  LEFT JOIN LATERAL (SELECT store_name,market_name FROM mart.shops WHERE market_id=m.market_id LIMIT 1) sh ON true
), matched AS (
  SELECT c.source_account,c.market_id,c.campaign_id,c.ad_type,c.currency,c.campaign_name,c.portfolio_id,
         c.portfolio_name,c.targeting_type,c.state,c.serving_status,c.daily_budget,
         c.observed_at,c.metadata_date,c.rate_month,
         c.impressions,c.clicks,c.cost,c.ad_orders,c.ad_sales,c.data_rows,
         c.shop_name,c.site_name,
         coalesce(k.n_exact,0) AS n_exact,coalesce(k.n_phrase,0) AS n_phrase,coalesce(k.n_broad,0) AS n_broad,
         coalesce(k.n_unknown,0) AS n_unknown,coalesce(tg.n_target,0) AS n_target,
         -- Legacy classify_layer: the latest targeting type decides automatic/manual, product-targeting evidence or
         -- several keyword match kinds make a manual campaign mixed, and an unknown match type is never guessed.
         CASE WHEN lower(coalesce(c.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
              WHEN lower(coalesce(c.targeting_type,'')) NOT IN ('0','manual') THEN 'unclassified'
              WHEN coalesce(tg.n_target,0)>0 THEN 'mixed'
              WHEN (CASE WHEN coalesce(k.n_exact,0)>0 THEN 1 ELSE 0 END
                  + CASE WHEN coalesce(k.n_phrase,0)>0 THEN 1 ELSE 0 END
                  + CASE WHEN coalesce(k.n_broad,0)>0 THEN 1 ELSE 0 END)>1 THEN 'mixed'
              WHEN coalesce(k.n_unknown,0)>0 THEN 'unclassified'
              WHEN coalesce(k.n_exact,0)>0 THEN 'exact'
              WHEN coalesce(k.n_phrase,0)>0 THEN 'phrase'
              WHEN coalesce(k.n_broad,0)>0 THEN 'broad'
              ELSE 'unclassified' END AS category
  FROM cohort c
  -- One aggregate row per campaign identity: these joins can neither drop nor duplicate a cohort row.
  LEFT JOIN keyword_counts k ON k.source_account=c.source_account AND k.market_id=c.market_id AND k.campaign_id=c.campaign_id
  LEFT JOIN target_counts tg ON tg.source_account=c.source_account AND tg.market_id=c.market_id AND tg.campaign_id=c.campaign_id
) SELECT * FROM matched ORDER BY source_account,market_id,campaign_id,ad_type,currency
$probe$),
-- contract 2 overview: POST /api/ads/overview/query; same site, range and filters
(2, 'ads_overview', 'mart.reporting_ad_daily', 'mart.reporting_ad_current_candidate', $probe$
WITH layer AS MATERIALIZED (
  -- ONE read of the published mart for every layer this statement derives from it. The mart resolves the
  -- published pointer through current_batch/reporting_batch, so each separate scan re-reads far more rows
  -- than it keeps and repeats that pointer join: measured on the default list request, campaign scanned
  -- 323k rows for 30.5k kept, keyword 726k for 66k, target 203k for 13.6k, and the pointer joins ran three
  -- times. Reading the three report kinds once and letting each consumer keep its own exact predicates
  -- removes two of those scans and two of those pointer joins. The prefilter below is the UNION of what the
  -- consumers need: the layer kinds and business_date<=@meta_end, restricted further by exactly the request-wide
  -- market/campaign/@keys arguments that every consumer already applies or joins on (meta_rows applies all four,
  -- keyword_history the market/campaign ones, and target_counts is join-filtered by the scope derived from
  -- meta_rows), so it stays a strict superset: no consumer row set, ordering key, filter or count can change.
  -- The ad type, currency, state, targeting, portfolio, name, owner and ASIN/SKU metadata filters deliberately
  -- stay OUT of this evidence history, and there is no lower date bound on it.
  -- facts stays on the mart because it reads the narrow metric window through its own index path and needs the
  -- metric columns this row shape omits.
  SELECT report_kind,source_account,market_id,campaign_id,ad_type,currency,business_date,published_at,row_no,
         campaign_name,portfolio_id,portfolio_name,targeting_type,state,serving_status,daily_budget,
         group_id,keyword_id,keyword_text,match_type,target_id,expression
  FROM mart.reporting_ad_daily
  WHERE report_kind IN ('campaign') AND business_date<=@meta_end
    AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR campaign_id=ANY(@campaigns) OR market_id||':'||campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR market_id||':'||campaign_id=ANY(@keys))
), facts AS (
  SELECT f.* FROM mart.reporting_ad_daily f
  WHERE f.report_kind='campaign' AND f.business_date BETWEEN @metric_start AND @metric_end
    AND (@type='all' OR f.ad_type=@type)
    AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
), metric_rows AS (
  SELECT source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date AS rate_month,count(*) AS data_rows,
sum(impressions) AS impressions,sum(clicks) AS clicks,sum(cost) AS cost,sum(ad_orders) AS ad_orders,sum(ad_sales) AS ad_sales
  FROM facts GROUP BY source_account,market_id,campaign_id,ad_type,currency,(date_trunc('month',facts.business_date))::date
), meta_rows AS (
  SELECT f.* FROM layer f
  WHERE f.report_kind='campaign' AND f.business_date<=@meta_end
    AND (@type='all' OR f.ad_type=@type)
    AND (cardinality(@shops::text[])=0 OR f.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR f.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns) OR f.market_id||':'||f.campaign_id=ANY(@campaigns))
    AND (cardinality(@keys::text[])=0 OR f.market_id||':'||f.campaign_id=ANY(@keys))
), latest_meta AS (
  SELECT DISTINCT ON (source_account,market_id,campaign_id,ad_type,currency) * FROM meta_rows
  ORDER BY source_account,market_id,campaign_id,ad_type,currency,business_date DESC,published_at DESC,row_no DESC
), product_matches AS (
  -- Legacy asin/sku filters: a distinct campaign key set, never a multiplying join on daily rows.
  SELECT DISTINCT source_account,market_id,campaign_id FROM mart.reporting_ad_daily
  WHERE report_kind='product' AND business_date<=@meta_end
    AND (@asin<>'' OR @sku<>'')
    AND (@asin='' OR asin ILIKE '%'||@asin||'%')
    AND (@sku='' OR msku ILIKE '%'||@sku||'%')
), scoped_meta AS MATERIALIZED (
  -- The legacy metadata filters, evaluated once on the latest metadata row of each identity. They only read that
  -- row (and independent evidence tables), and the LEFT JOINs below neither filter nor multiply, so applying them
  -- here before the layer evidence shrinks the evidence scope without changing the cohort.
  SELECT m.* FROM latest_meta m
  WHERE (@state='all' OR CASE lower(m.state) WHEN '0' THEN 'enabled' WHEN '1' THEN 'paused' WHEN '2' THEN 'archived' ELSE lower(m.state) END=@state)
    AND (@targeting='all' OR CASE WHEN lower(coalesce(m.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
         WHEN lower(coalesce(m.targeting_type,'')) IN ('0','manual') THEN 'manual' ELSE 'unknown' END=@targeting)
    AND (@q='' OR concat_ws(' ',m.campaign_name,m.campaign_id) ILIKE '%'||@q||'%')
    AND (cardinality(@portfolios::text[])=0 OR m.portfolio_id=ANY(@portfolios))
    AND (cardinality(@owners::text[])=0 OR EXISTS (
        SELECT 1 FROM mart.reporting_ad_daily product JOIN mart.listings l
        ON l.market_id=product.market_id AND l.source_account=product.source_account AND l.asin=product.asin
        WHERE product.report_kind='product' AND product.source_account=m.source_account AND product.market_id=m.market_id
        AND product.campaign_id=m.campaign_id AND l.sales_manager=ANY(@owners)))
    AND (@asin='' AND @sku='' OR EXISTS (SELECT 1 FROM product_matches pm WHERE pm.source_account=m.source_account
         AND pm.market_id=m.market_id AND pm.campaign_id=m.campaign_id))
), scope AS MATERIALIZED (
  -- The campaign identities the evidence is aggregated for: exactly the legacy evidence boundary.
  SELECT DISTINCT source_account,market_id,campaign_id FROM scoped_meta
), keyword_history AS MATERIALIZED (
  -- The keyword history of the coarse request scope, read ONCE as a materialized set of only the columns the
  -- latest-row rule needs. Without this fence the planner rewrites the exact identity join below into one index
  -- scan per cohort campaign (323 loops x ~922 raw rows, 3.7 s, on the measured production plan), re-reading the
  -- same mart history for every campaign. The market/campaign restrictions here are the request-wide arguments
  -- that meta_rows already applies to the metadata anchor, never the per-row scope, so this is one uncorrelated
  -- scan whose rows the exact identity join narrows: the prefilter cannot change a count.
  SELECT k.source_account,k.market_id,k.campaign_id,k.group_id,k.keyword_id,k.keyword_text,k.match_type,
         k.business_date,k.published_at,k.row_no
  FROM layer k
  WHERE k.report_kind='keyword' AND k.business_date<=@meta_end
    AND (cardinality(@shops::text[])=0 OR k.market_id=ANY(@shops))
    AND (cardinality(@sites::text[])=0 OR k.market_id=ANY(@sites))
    AND (cardinality(@campaigns::text[])=0 OR k.campaign_id=ANY(@campaigns) OR k.market_id||':'||k.campaign_id=ANY(@campaigns))
), keyword_latest AS (
  -- One latest row per cohort campaign and keyword target (group + keyword id/text); codes 0/1/2 and their names
  -- both count, and an unrecognised match type is never guessed.
  SELECT DISTINCT ON (k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text))
         k.source_account,k.market_id,k.campaign_id,
         CASE lower(coalesce(k.match_type,'')) WHEN '0' THEN 'exact' WHEN '1' THEN 'phrase' WHEN '2' THEN 'broad'
           WHEN 'exact' THEN 'exact' WHEN 'phrase' THEN 'phrase' WHEN 'broad' THEN 'broad' ELSE 'unknown' END AS kind
  FROM keyword_history k
  JOIN scope s ON s.source_account=k.source_account AND s.market_id=k.market_id AND s.campaign_id=k.campaign_id
  ORDER BY k.source_account,k.market_id,k.campaign_id,k.group_id,coalesce(nullif(k.keyword_id,''),k.keyword_text),
           k.business_date DESC,k.published_at DESC,k.row_no DESC
), keyword_counts AS (
  SELECT source_account,market_id,campaign_id,
         count(*) FILTER (WHERE kind='exact') AS n_exact,count(*) FILTER (WHERE kind='phrase') AS n_phrase,
         count(*) FILTER (WHERE kind='broad') AS n_broad,count(*) FILTER (WHERE kind='unknown') AS n_unknown
  FROM keyword_latest GROUP BY source_account,market_id,campaign_id
), target_counts AS (
  -- One row per distinct target identity (group + coalesced target id/expression) of a cohort campaign.
  SELECT source_account,market_id,campaign_id,count(*) AS n_target FROM (
    SELECT DISTINCT x.source_account,x.market_id,x.campaign_id,x.group_id,
           coalesce(nullif(x.target_id,''),nullif(x.expression,'')) AS tid
    FROM layer x
    JOIN scope s ON s.source_account=x.source_account AND s.market_id=x.market_id AND s.campaign_id=x.campaign_id
    WHERE x.report_kind='target' AND x.business_date<=@meta_end) t
  GROUP BY source_account,market_id,campaign_id
), cohort AS (
  SELECT m.source_account,m.market_id,m.campaign_id,m.ad_type,m.currency,m.campaign_name,m.portfolio_id,
         m.portfolio_name,m.targeting_type,m.state,m.serving_status,m.daily_budget,
         m.published_at AS observed_at,m.business_date AS metadata_date,x.rate_month,
         x.impressions,x.clicks,x.cost,x.ad_orders,x.ad_sales,coalesce(x.data_rows,0) AS data_rows,
         sh.store_name AS shop_name,sh.market_name AS site_name
  FROM scoped_meta m
  LEFT JOIN metric_rows x ON x.source_account=m.source_account AND x.market_id=m.market_id
    AND x.campaign_id=m.campaign_id AND x.ad_type=m.ad_type AND x.currency IS NOT DISTINCT FROM m.currency
  LEFT JOIN LATERAL (SELECT store_name,market_name FROM mart.shops WHERE market_id=m.market_id LIMIT 1) sh ON true
), matched AS (
  SELECT c.source_account,c.market_id,c.campaign_id,c.ad_type,c.currency,c.campaign_name,c.portfolio_id,
         c.portfolio_name,c.targeting_type,c.state,c.serving_status,c.daily_budget,
         c.observed_at,c.metadata_date,c.rate_month,
         c.impressions,c.clicks,c.cost,c.ad_orders,c.ad_sales,c.data_rows,
         c.shop_name,c.site_name,
         coalesce(k.n_exact,0) AS n_exact,coalesce(k.n_phrase,0) AS n_phrase,coalesce(k.n_broad,0) AS n_broad,
         coalesce(k.n_unknown,0) AS n_unknown,coalesce(tg.n_target,0) AS n_target,
         -- Legacy classify_layer: the latest targeting type decides automatic/manual, product-targeting evidence or
         -- several keyword match kinds make a manual campaign mixed, and an unknown match type is never guessed.
         CASE WHEN lower(coalesce(c.targeting_type,'')) IN ('1','auto','automatic') THEN 'automatic'
              WHEN lower(coalesce(c.targeting_type,'')) NOT IN ('0','manual') THEN 'unclassified'
              WHEN coalesce(tg.n_target,0)>0 THEN 'mixed'
              WHEN (CASE WHEN coalesce(k.n_exact,0)>0 THEN 1 ELSE 0 END
                  + CASE WHEN coalesce(k.n_phrase,0)>0 THEN 1 ELSE 0 END
                  + CASE WHEN coalesce(k.n_broad,0)>0 THEN 1 ELSE 0 END)>1 THEN 'mixed'
              WHEN coalesce(k.n_unknown,0)>0 THEN 'unclassified'
              WHEN coalesce(k.n_exact,0)>0 THEN 'exact'
              WHEN coalesce(k.n_phrase,0)>0 THEN 'phrase'
              WHEN coalesce(k.n_broad,0)>0 THEN 'broad'
              ELSE 'unclassified' END AS category
  FROM cohort c
  -- One aggregate row per campaign identity: these joins can neither drop nor duplicate a cohort row.
  LEFT JOIN keyword_counts k ON k.source_account=c.source_account AND k.market_id=c.market_id AND k.campaign_id=c.campaign_id
  LEFT JOIN target_counts tg ON tg.source_account=c.source_account AND tg.market_id=c.market_id AND tg.campaign_id=c.campaign_id
) SELECT f.business_date,f.source_account,f.currency,sum(f.impressions) AS impressions,sum(f.clicks) AS clicks,sum(f.cost) AS cost,sum(f.ad_orders) AS ad_orders,sum(f.ad_sales) AS ad_sales FROM facts f JOIN scoped_meta m ON m.source_account=f.source_account AND m.market_id=f.market_id AND m.campaign_id=f.campaign_id AND m.ad_type=f.ad_type AND m.currency IS NOT DISTINCT FROM f.currency GROUP BY f.business_date,f.source_account,f.currency ORDER BY f.business_date,f.source_account,f.currency
$probe$),
-- contract 3 anomalies: GET /api/overview/anomalies; 14-day window all regions, ending 2026-12-08
(3, 'ads_anomalies', 'mart.reporting_ad_daily', 'mart.reporting_ad_current_candidate', $probe$
SELECT f.source_account, f.market_id, f.ad_type, f.campaign_id, f.currency, f.business_date,
       (array_agg(f.campaign_name ORDER BY f.published_at DESC NULLS LAST, f.row_no DESC))[1] AS campaign_name,
       count(*) AS fact_rows,
       CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
       CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
       CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
       CASE WHEN count(f.cost)=count(*) THEN sum(abs(f.cost)) END AS ad_spend
FROM mart.reporting_ad_daily f
WHERE f.report_kind='campaign' AND f.business_date BETWEEN @start AND @end
GROUP BY f.source_account, f.market_id, f.ad_type, f.campaign_id, f.currency, f.business_date
$probe$),
-- contract 4 asin evidence: ProductEvidenceSql for jijia-main/49/B0FJRML9W6, 2026-11-09..2026-12-08
(4, 'ads_asin_evidence', 'mart.reporting_ad_daily', 'mart.reporting_ad_current_candidate', $probe$
SELECT f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin)) AS asin
FROM mart.reporting_ad_daily f
WHERE f.report_kind='product' AND f.source_account=@account AND f.market_id=@market
  AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
  AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
GROUP BY f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin))
$probe$),
-- contract 4 asin campaign grain: CampaignGrainSql with the campaign ids the evidence read returns
(5, 'ads_asin_campaign', 'mart.reporting_ad_daily', 'mart.reporting_ad_current_candidate', $probe$
SELECT f.business_date, f.currency, f.ad_type, f.campaign_id,
       (array_agg(f.campaign_name ORDER BY f.published_at DESC NULLS LAST))[1] AS campaign_name,
       CASE WHEN count(f.impressions)=count(*) THEN sum(f.impressions) END AS impressions,
       CASE WHEN count(f.clicks)=count(*) THEN sum(f.clicks) END AS clicks,
       CASE WHEN count(f.ad_orders)=count(*) THEN sum(f.ad_orders) END AS ad_orders,
       CASE WHEN count(f.cost)=count(*) THEN sum(abs(f.cost)) END AS cost,
       CASE WHEN count(f.ad_sales)=count(*) THEN sum(f.ad_sales) END AS ad_sales,
       max(f.published_at) AS published_at
FROM mart.reporting_ad_daily f
WHERE f.report_kind='campaign' AND f.source_account=@account AND f.market_id=@market
  AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
  AND (cardinality(@campaigns::text[])=0 OR f.campaign_id=ANY(@campaigns))
GROUP BY f.business_date, f.currency, f.ad_type, f.campaign_id
$probe$),
-- sales page table: SalesQueries.MonthlySql(); salesAnalysis/asin, sites 49, scan 2026-10-14, 2026-11-13..2026-12-12
(6, 'sales_monthly', 'mart.reporting_sales_daily', 'mart.reporting_sales_current_candidate', $probe$
WITH selected_members AS MATERIALIZED (
    SELECT DISTINCT c.source_account,c.member_category FROM mart.sales_category_descendants c
    WHERE c.selected_category=ANY(@categories)
)
SELECT CASE WHEN f.business_date>=@start THEN 'current' ELSE 'previous' END AS period,
source_account,market_id,asin,sku,msku,owner,currency,(date_trunc('month',business_date))::date AS rate_month,
CASE WHEN count(orders)=count(*) THEN sum(orders) END AS orders,CASE WHEN count(units)=count(*) THEN sum(units) END AS units,CASE WHEN count(sales)=count(*) THEN sum(sales) END AS sales,CASE WHEN count(actual_sales)=count(*) THEN sum(actual_sales) END AS actual_sales,CASE WHEN count(net_profit)=count(*) THEN sum(net_profit) END AS net_profit,CASE WHEN count(ad_orders)=count(*) THEN sum(ad_orders) END AS ad_orders,CASE WHEN count(ad_sales)=count(*) THEN sum(ad_sales) END AS ad_sales,CASE WHEN count(impressions)=count(*) THEN sum(impressions) END AS impressions,CASE WHEN count(clicks)=count(*) THEN sum(clicks) END AS clicks,CASE WHEN count(ad_spend)=count(*) THEN sum(ad_spend) END AS ad_spend,CASE WHEN count(refunds)=count(*) THEN sum(refunds) END AS refunds,CASE WHEN count(refund_amount)=count(*) THEN sum(refund_amount) END AS refund_amount,CASE WHEN count(returns)=count(*) THEN sum(returns) END AS returns FROM mart.reporting_sales_daily f 
WHERE source_key=@source AND dimension=@dimension AND business_date BETWEEN @scan_start AND @end
  AND (cardinality(@sites::text[])=0 OR market_id=ANY(@sites))
  AND (cardinality(@shops::text[])=0 OR market_id=ANY(@shops))
  AND (cardinality(@owners::text[])=0 OR owner=ANY(@owners))
  AND (cardinality(@terms::text[])=0 OR EXISTS(SELECT 1 FROM unnest(@terms::text[]) term
       WHERE (@termField='sku' AND concat_ws(' ',sku,msku) ILIKE '%'||term||'%')
          OR (@termField<>'sku' AND concat_ws(' ',asin,parent_asin) ILIKE '%'||term||'%')))
  AND (cardinality(@categories::text[])=0 OR f.category=ANY(@categories) OR EXISTS (
      SELECT 1 FROM regexp_split_to_table(f.category,'[，,]') member
      WHERE btrim(member)=ANY(@categories)
         OR (f.source_account,btrim(member)) IN (SELECT s.source_account,s.member_category FROM selected_members s)))
GROUP BY 1,source_account,market_id,asin,sku,msku,owner,currency,(date_trunc('month',business_date))::date
ORDER BY 1,market_id,asin,sku,msku,owner,currency,rate_month
$probe$),
-- overview month: PerformanceCurrentListingRead.FactsSql; month 2026-12, 2026-12-01..2026-12-12, all category/shop
(7, 'overview_facts', 'mart.reporting_sales_daily', 'mart.reporting_sales_current_candidate', $probe$
WITH current_listings AS (
  SELECT DISTINCT ON (l.source_account, l.market_id, l.listing_id)
    l.source_account,l.market_id,l.listing_id,l.sku,l.asin,l.title,l.sales_state,l.published_at,l.batch_id,l.row_no,
    (SELECT btrim(t.name)
     FROM regexp_split_to_table(coalesce(l.sales_manager, ''), '[,，、;；/]+') WITH ORDINALITY AS t(name, ord)
     WHERE nullif(btrim(t.name), '') IS NOT NULL ORDER BY t.ord LIMIT 1) AS owner_name
  FROM mart.listings l
  ORDER BY l.source_account,l.market_id,l.listing_id,l.published_at DESC NULLS LAST,l.batch_id DESC,l.row_no ASC
), sku_owners AS (
  SELECT DISTINCT ON (source_account,market_id,sku) * FROM current_listings
  WHERE nullif(btrim(sku),'') IS NOT NULL AND owner_name IS NOT NULL AND owner_name <> @unassigned
  ORDER BY source_account,market_id,sku,(sales_state='0') DESC NULLS LAST,published_at DESC NULLS LAST,listing_id COLLATE "C" ASC,batch_id DESC,row_no ASC
), asin_owners AS (
  SELECT DISTINCT ON (source_account,market_id,asin) * FROM current_listings
  WHERE nullif(btrim(asin),'') IS NOT NULL
  ORDER BY source_account,market_id,asin,(owner_name IS NOT NULL AND owner_name <> @unassigned) DESC,
    (sales_state='0') DESC NULLS LAST,published_at DESC NULLS LAST,listing_id COLLATE "C" ASC,batch_id DESC,row_no ASC
)
SELECT f.source_account,f.market_id,f.sku,f.asin,f.business_date,f.currency,f.sales,f.net_profit,f.units,f.ad_spend,
  strpos(coalesce(f.category, ''), '水管类') > 0 AS is_hose,
  coalesce(s.listing_id,a.listing_id) AS winner,
  CASE WHEN s.listing_id IS NOT NULL THEN 'sku' WHEN a.listing_id IS NOT NULL THEN 'asin' ELSE 'unmatched' END AS match_kind
FROM mart.reporting_sales_daily f
LEFT JOIN sku_owners s ON s.source_account=f.source_account AND s.market_id=f.market_id AND s.sku=f.sku
  AND f.market_id IS NOT NULL AND nullif(btrim(f.sku),'') IS NOT NULL
LEFT JOIN asin_owners a ON a.source_account=f.source_account AND a.market_id=f.market_id AND a.asin=f.asin
  AND f.market_id IS NOT NULL AND nullif(btrim(f.asin),'') IS NOT NULL
WHERE f.interface_code='072' AND f.dimension='asin' AND f.business_date BETWEEN @from AND @to
  AND EXISTS (SELECT 1 FROM mart.reporting_coverage c
    WHERE c.source_account=f.source_account AND c.scope_key=f.scope_key AND c.batch_id=f.batch_id
      AND c.business_date=f.business_date AND c.interface_code=f.interface_code AND c.dimension='asin'
      AND c.currency_mode='YUAN' AND c.published_at IS NOT NULL)
$probe$),
-- sales options: SalesQueries.OptionsFactSql() as measured in the page timings
(8, 'sales_options', 'mart.reporting_sales_daily', 'mart.reporting_sales_option_members', $probe$
WITH fact_values AS MATERIALIZED (
    SELECT DISTINCT owner,category FROM mart.reporting_sales_daily
), dictionary AS MATERIALIZED (
    SELECT source_account,category_code,parent_code,state,category FROM mart.product_categories
), fact_members AS (
    SELECT DISTINCT btrim(member) AS category
    FROM (SELECT DISTINCT category FROM fact_values WHERE category IS NOT NULL) f
    CROSS JOIN LATERAL regexp_split_to_table(f.category,'[，,]') member
    WHERE NULLIF(btrim(member),'') IS NOT NULL
), categories AS (
    SELECT c.category,p.category AS parent_category
    FROM dictionary c
    LEFT JOIN dictionary p
      ON p.source_account=c.source_account AND p.category_code=c.parent_code
    WHERE c.state='Active'
    UNION
    SELECT m.category,NULL::text FROM fact_members m
    WHERE NOT EXISTS (SELECT 1 FROM dictionary c
        WHERE c.state='Active' AND c.category=m.category)
)
SELECT 'owner' AS part,owner,NULL::text AS category,NULL::text AS parent_category
FROM fact_values WHERE owner IS NOT NULL GROUP BY owner
UNION ALL
SELECT 'category',NULL::text,category,parent_category FROM categories
ORDER BY 1,2,3,4
$probe$);

INSERT INTO current_speed_probe_candidate (probe, body) VALUES
('sales_options', $probe$
WITH dictionary AS MATERIALIZED (
    SELECT source_account,category_code,parent_code,state,category FROM mart.product_categories
), members AS MATERIALIZED (
    SELECT part,value FROM mart.reporting_sales_option_members
), categories AS (
    SELECT c.category,p.category AS parent_category
    FROM dictionary c
    LEFT JOIN dictionary p
      ON p.source_account=c.source_account AND p.category_code=c.parent_code
    WHERE c.state='Active'
    UNION
    SELECT m.value,NULL::text FROM members m
    WHERE m.part='category'
      AND NOT EXISTS (SELECT 1 FROM dictionary c
        WHERE c.state='Active' AND c.category=m.value)
)
SELECT 'owner' AS part,value AS owner,NULL::text AS category,NULL::text AS parent_category
FROM members WHERE part='owner' AND value IS NOT NULL GROUP BY value
UNION ALL
SELECT 'category',NULL::text,category,parent_category FROM categories
ORDER BY 1,2,3,4
$probe$);

INSERT INTO current_speed_parameter (probe, name, literal) VALUES
    ('ads_campaigns', 'metric_start', $literal$DATE '2026-11-09'$literal$),
    ('ads_campaigns', 'metric_end', $literal$DATE '2026-12-08'$literal$),
    ('ads_campaigns', 'meta_end', $literal$DATE '2026-12-08'$literal$),
    ('ads_campaigns', 'sites', $literal$'{49}'$literal$),
    ('ads_campaigns', 'campaigns', $literal$'{}'$literal$),
    ('ads_campaigns', 'keys', $literal$'{}'$literal$),
    ('ads_campaigns', 'shops', $literal$'{}'$literal$),
    ('ads_campaigns', 'owners', $literal$'{}'$literal$),
    ('ads_campaigns', 'portfolios', $literal$'{}'$literal$),
    ('ads_campaigns', 'type', $literal$'all'$literal$),
    ('ads_campaigns', 'state', $literal$'all'$literal$),
    ('ads_campaigns', 'targeting', $literal$'all'$literal$),
    ('ads_campaigns', 'q', $literal$''$literal$),
    ('ads_campaigns', 'asin', $literal$''$literal$),
    ('ads_campaigns', 'sku', $literal$''$literal$),
    ('ads_overview', 'metric_start', $literal$DATE '2026-11-09'$literal$),
    ('ads_overview', 'metric_end', $literal$DATE '2026-12-08'$literal$),
    ('ads_overview', 'meta_end', $literal$DATE '2026-12-08'$literal$),
    ('ads_overview', 'sites', $literal$'{49}'$literal$),
    ('ads_overview', 'campaigns', $literal$'{}'$literal$),
    ('ads_overview', 'keys', $literal$'{}'$literal$),
    ('ads_overview', 'shops', $literal$'{}'$literal$),
    ('ads_overview', 'owners', $literal$'{}'$literal$),
    ('ads_overview', 'portfolios', $literal$'{}'$literal$),
    ('ads_overview', 'type', $literal$'all'$literal$),
    ('ads_overview', 'state', $literal$'all'$literal$),
    ('ads_overview', 'targeting', $literal$'all'$literal$),
    ('ads_overview', 'q', $literal$''$literal$),
    ('ads_overview', 'asin', $literal$''$literal$),
    ('ads_overview', 'sku', $literal$''$literal$),
    ('ads_anomalies', 'start', $literal$DATE '2026-11-25'$literal$),
    ('ads_anomalies', 'end', $literal$DATE '2026-12-08'$literal$),
    ('ads_asin_evidence', 'account', $literal$'jijia-main'$literal$),
    ('ads_asin_evidence', 'market', $literal$'49'$literal$),
    ('ads_asin_evidence', 'adtype', $literal$'all'$literal$),
    ('ads_asin_evidence', 'start', $literal$DATE '2026-11-09'$literal$),
    ('ads_asin_evidence', 'end', $literal$DATE '2026-12-08'$literal$),
    ('ads_asin_campaign', 'account', $literal$'jijia-main'$literal$),
    ('ads_asin_campaign', 'market', $literal$'49'$literal$),
    ('ads_asin_campaign', 'adtype', $literal$'all'$literal$),
    -- The 13 campaign IDs of B0FJRML9W6 (site 49, 2026-11-09..12-08) read on production 2026-12-14, bound as one
    -- array like BusinessDiagnosticsQueries.cs does (the backend binds the ids the evidence query returned).
    ('ads_asin_campaign', 'campaigns', $literal$ARRAY['170229114309637','175278713754659','207475710198424','208552730156788','224853961645981','266291794842589','270724261711993','317181932773259','43682054713221','52846248938972','85308445900600','87061243930619','93726488145478']::text[]$literal$),
    ('ads_asin_campaign', 'start', $literal$DATE '2026-11-09'$literal$),
    ('ads_asin_campaign', 'end', $literal$DATE '2026-12-08'$literal$),
    ('sales_monthly', 'source', $literal$'salesAnalysis'$literal$),
    ('sales_monthly', 'dimension', $literal$'asin'$literal$),
    ('sales_monthly', 'scan_start', $literal$DATE '2026-10-14'$literal$),
    ('sales_monthly', 'start', $literal$DATE '2026-11-13'$literal$),
    ('sales_monthly', 'end', $literal$DATE '2026-12-12'$literal$),
    ('sales_monthly', 'sites', $literal$'{49}'$literal$),
    ('sales_monthly', 'shops', $literal$'{}'$literal$),
    ('sales_monthly', 'owners', $literal$'{}'$literal$),
    ('sales_monthly', 'terms', $literal$'{}'$literal$),
    ('sales_monthly', 'termField', $literal$'asin'$literal$),
    ('sales_monthly', 'categories', $literal$'{}'$literal$),
    ('overview_facts', 'from', $literal$DATE '2026-12-01'$literal$),
    ('overview_facts', 'to', $literal$DATE '2026-12-12'$literal$),
    ('overview_facts', 'unassigned', $literal$'__unassigned__'$literal$);

SET default_transaction_read_only = on;

DO $speed$
DECLARE
    item record;
    parameter record;
    variant text;
    run_no integer;
    statement text;
    plan_line text;
    plan_text text;
    row_count bigint;
    started timestamptz;
    wall numeric;
BEGIN
    FOR item IN
        SELECT p.*, c.body AS candidate_body
        FROM current_speed_probe p
        LEFT JOIN current_speed_probe_candidate c USING (probe)
        ORDER BY p.seq
    LOOP
        FOREACH variant IN ARRAY ARRAY['old', 'candidate'] LOOP
            statement := CASE WHEN variant = 'candidate' AND item.candidate_body IS NOT NULL
                              THEN item.candidate_body ELSE item.body END;
            FOR parameter IN
                SELECT name, literal FROM current_speed_parameter WHERE probe = item.probe ORDER BY length(name) DESC
            LOOP
                statement := replace(statement, '@' || parameter.name, parameter.literal);
            END LOOP;
            IF variant = 'candidate' THEN
                statement := replace(statement, item.swap_from, item.swap_to);
            END IF;
            FOR run_no IN 1..2 LOOP
                plan_text := '';
                started := clock_timestamp();
                FOR plan_line IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS) ' || statement LOOP
                    plan_text := plan_text || plan_line || E'\n';
                END LOOP;
                wall := round(extract(epoch FROM clock_timestamp() - started) * 1000, 1);
                EXECUTE 'SELECT count(*) FROM (' || statement || ') probe_rows' INTO row_count;
                INSERT INTO current_speed_measurement (seq, probe, variant, run_no, result_rows, wall_ms, plan)
                VALUES (item.seq, item.probe, variant, run_no, row_count, wall, plan_text);
            END LOOP;
        END LOOP;
    END LOOP;
END
$speed$;


\echo '=== current_speed_measurement: result rows and wall_ms per variant and run ==='
SELECT seq, probe, variant, run_no, result_rows, wall_ms FROM current_speed_measurement ORDER BY seq, variant, run_no;
\pset format unaligned
\pset tuples_only on
\echo '=== plans: EXPLAIN ANALYZE BUFFERS, old then candidate, first then repeat ==='
SELECT '### ' || seq || ' ' || probe || ' ' || variant || ' run ' || run_no || E'\n' || plan
FROM current_speed_measurement ORDER BY seq, variant, run_no;
