-- Memory-light parity for the R5 current-version tables (0042): the same evidence as
-- database/checks/reporting_current_parity.sql, bounded by scope instead of one big snapshot.
--
-- The full file compares every row in both directions with EXCEPT ALL over the whole history
-- (~440k ad and ~880k sales rows), which on production exceeded the 768 MB yfn-postgres container.
-- This file never sorts or materialises rows: it touches one chunk of scopes per statement, inside a
-- transaction with a 4 MB work_mem, no parallel gather and a 60 s statement timeout, and
-- returns only a per-scope row count and an order-independent fingerprint from each side.
--
-- Modes (`-v mode_shape=1`, `-v mode_option=1`, otherwise chunk):
--   shape   column order and types of both candidates against the 0036/0008 public shapes.
--   option  mart.reporting_sales_option_members against the 0008 rule restated here as a reference.
--   chunk   per scope of the chunk: row count and fingerprint of mart.reporting_ad_daily and
--           mart.reporting_sales_daily against mart.reporting_ad_current_candidate and
--           mart.reporting_sales_current_candidate. The chunk key list arrives in the :scope_keys
--           variable; database/checks/reporting_current_parity_light.py sets it and runs the file.
--
-- Manual run of one chunk (keys as a VALUES list, quotes escaped for the psql variable):
--   psql -v scope_keys="('acct-a','campaign')" -d <db> -f database/checks/reporting_current_parity_light.sql
--
-- Chunks are read-only unless ad_view_sql supplies a SELECT for a temporary ads view.
\set ON_ERROR_STOP on

\if :{?mode_shape}
SELECT (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                = ARRAY['source_account:text','scope_key:text','published_at:timestamp with time zone',
                        'batch_id:bigint','page_no:integer','row_no:integer','raw_path:text[]',
                        'interface_code:text','ad_type:text','report_kind:text','business_date:date',
                        'market_id:text','campaign_id:text','campaign_name:text','group_id:text',
                        'group_name:text','source_id:text','portfolio_id:text','portfolio_name:text',
                        'currency:text','currency_source:text','state:text','serving_status:text',
                        'targeting_type:text','target_id:text','keyword_id:text','keyword_text:text',
                        'match_type:text','expression:text','search_term:text','placement:text',
                        'asin:text','msku:text','title:text','image_url:text','daily_budget:numeric',
                        'bid:numeric','impressions:numeric','clicks:numeric','cost:numeric',
                        'ad_orders:numeric','ad_sales:numeric']::text[]
           FROM pg_attribute WHERE attrelid = 'mart.reporting_ad_current_candidate'::regclass
            AND attnum > 0 AND NOT attisdropped) AS ad_candidate,
       (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                = ARRAY['source_account:text','scope_key:text','published_at:timestamp with time zone',
                        'batch_id:bigint','page_no:integer','row_no:integer','raw_path:text[]',
                        'interface_code:text','ad_type:text','report_kind:text','business_date:date',
                        'market_id:text','campaign_id:text','campaign_name:text','group_id:text',
                        'group_name:text','source_id:text','portfolio_id:text','portfolio_name:text',
                        'currency:text','currency_source:text','state:text','serving_status:text',
                        'targeting_type:text','target_id:text','keyword_id:text','keyword_text:text',
                        'match_type:text','expression:text','search_term:text','placement:text',
                        'asin:text','msku:text','title:text','image_url:text','daily_budget:numeric',
                        'bid:numeric','impressions:numeric','clicks:numeric','cost:numeric',
                        'ad_orders:numeric','ad_sales:numeric']::text[]
           FROM pg_attribute WHERE attrelid = 'mart.reporting_ad_daily'::regclass
            AND attnum > 0 AND NOT attisdropped) AS ad_public,
       (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                = ARRAY['source_account:text','scope_key:text','published_at:timestamp with time zone',
                        'batch_id:bigint','page_no:integer','row_no:integer','raw_path:text[]',
                        'interface_code:text','source_key:text','dimension:text','business_date:date',
                        'market_id:text','asin:text','parent_asin:text','sku:text','msku:text','owner:text',
                        'currency:text','orders:numeric','units:numeric','sales:numeric',
                        'actual_sales:numeric','net_profit:numeric','ad_orders:numeric','ad_sales:numeric',
                        'impressions:numeric','clicks:numeric','ad_spend:numeric','refunds:numeric',
                        'refund_amount:numeric','returns:numeric','category:text']::text[]
           FROM pg_attribute WHERE attrelid = 'mart.reporting_sales_current_candidate'::regclass
            AND attnum > 0 AND NOT attisdropped) AS sales_candidate,
       (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                = ARRAY['source_account:text','scope_key:text','published_at:timestamp with time zone',
                        'batch_id:bigint','page_no:integer','row_no:integer','raw_path:text[]',
                        'interface_code:text','source_key:text','dimension:text','business_date:date',
                        'market_id:text','asin:text','parent_asin:text','sku:text','msku:text','owner:text',
                        'currency:text','orders:numeric','units:numeric','sales:numeric',
                        'actual_sales:numeric','net_profit:numeric','ad_orders:numeric','ad_sales:numeric',
                        'impressions:numeric','clicks:numeric','ad_spend:numeric','refunds:numeric',
                        'refund_amount:numeric','returns:numeric','category:text']::text[]
           FROM pg_attribute WHERE attrelid = 'mart.reporting_sales_daily'::regclass
            AND attnum > 0 AND NOT attisdropped) AS sales_public;
\elif :{?mode_option}
-- The 0008 option rule restated: owners verbatim, categories split on both comma forms, deduplicated
-- across every live sales scope. Small: it reads only the live pointer batches.
WITH sales_chosen AS (
    SELECT p.source_account, p.scope_key, ledger.batch_id
    FROM raw.current_batch p
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
    WHERE c.interface_code IN ('070', '072')
), sales_reference AS (
    SELECT ch.source_account, ch.scope_key, f.*
    FROM sales_chosen ch JOIN core.reporting_sales_daily f ON f.batch_id = ch.batch_id
), option_reference AS (
    SELECT DISTINCT 'owner'::text AS part, owner AS value
    FROM sales_reference WHERE owner IS NOT NULL
    UNION
    SELECT DISTINCT 'category'::text, btrim(member) AS value
    FROM sales_reference, LATERAL regexp_split_to_table(coalesce(category, ''), U&'[\FF0C,]') member
    WHERE NULLIF(btrim(member), '') IS NOT NULL
), option_difference AS (
    (SELECT * FROM option_reference EXCEPT ALL SELECT * FROM mart.reporting_sales_option_members)
    UNION ALL
    (SELECT * FROM mart.reporting_sales_option_members EXCEPT ALL SELECT * FROM option_reference)
)
SELECT count(*) FROM option_difference;
\else
\if :{?scope_keys}
\else
\echo 'error: chunk mode needs the :scope_keys variable; run reporting_current_parity_light.py'
\quit
\endif
\if :{?ad_view_sql}
BEGIN READ WRITE;
\set ad_reference mart.reporting_ad_current_candidate
\set ad_candidate pg_temp.reporting_ad_current_try
\set include_sales false
\else
BEGIN READ ONLY;
\set ad_reference mart.reporting_ad_daily
\set ad_candidate mart.reporting_ad_current_candidate
\set include_sales true
\endif
SET LOCAL work_mem = '4MB';
SET LOCAL max_parallel_workers_per_gather = 0;
SET LOCAL statement_timeout = '60s';
\if :{?ad_view_sql}
CREATE TEMP VIEW pg_temp.reporting_ad_current_try AS :ad_view_sql;
\endif
WITH chunk (source_account, scope_key) AS (
    SELECT * FROM (VALUES :scope_keys) v(source_account, scope_key)
), ad_old AS (
    SELECT v.source_account, v.scope_key, count(*) AS n, sum(hashtextextended(v::text, 0)) AS f
    FROM :ad_reference v JOIN chunk c USING (source_account, scope_key)
    GROUP BY v.source_account, v.scope_key
), ad_new AS (
    SELECT v.source_account, v.scope_key, count(*) AS n, sum(hashtextextended(v::text, 0)) AS f
    FROM :ad_candidate v JOIN chunk c USING (source_account, scope_key)
    GROUP BY v.source_account, v.scope_key
)
\if :include_sales
, sales_old AS (
    SELECT v.source_account, v.scope_key, count(*) AS n, sum(hashtextextended(v::text, 0)) AS f
    FROM mart.reporting_sales_daily v JOIN chunk c USING (source_account, scope_key)
    GROUP BY v.source_account, v.scope_key
), sales_new AS (
    SELECT v.source_account, v.scope_key, count(*) AS n, sum(hashtextextended(v::text, 0)) AS f
    FROM mart.reporting_sales_current_candidate v JOIN chunk c USING (source_account, scope_key)
    GROUP BY v.source_account, v.scope_key
)
\endif
SELECT c.source_account, c.scope_key,
       coalesce(ad_old.n, 0), coalesce(ad_old.f, 0),
       coalesce(ad_new.n, 0), coalesce(ad_new.f, 0)
\if :include_sales
       , coalesce(sales_old.n, 0), coalesce(sales_old.f, 0),
       coalesce(sales_new.n, 0), coalesce(sales_new.f, 0)
\endif
FROM chunk c
LEFT JOIN ad_old USING (source_account, scope_key)
LEFT JOIN ad_new USING (source_account, scope_key)
\if :include_sales
LEFT JOIN sales_old USING (source_account, scope_key)
LEFT JOIN sales_new USING (source_account, scope_key)
\endif
ORDER BY c.source_account, c.scope_key;
ROLLBACK;
\endif
