-- Settled parity and drift evidence for the R5 current-version tables (0042) and their candidate views.
-- Read-only: one REPEATABLE READ snapshot, no lock, no repair, no object creation. The independent
-- 0036/0008 rules are restated here as reference queries, so the check is valid before the switch and
-- after it.
--   psql -v ON_ERROR_STOP=1 -v settle=0 -d <fixture> -f database/checks/reporting_current_parity.sql
-- settle=0 records the differing scopes and exits 0 (the permitted pre-repair gaps).
-- settle=1 requires zero row, contribution and drift differences plus exact column order and types.
\set ON_ERROR_STOP on
\timing on
\if :{?settle}
\else
    \set settle 0
\endif

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

DO $$ BEGIN
    IF inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
       OR current_setting('server_version_num')::int / 10000 <> 17 THEN
        RAISE EXCEPTION 'Parity requires the disposable loopback PG17 rehearsal database';
    END IF;
    IF to_regclass('core.reporting_ad_current') IS NULL
       OR to_regclass('core.reporting_current_drift_fast') IS NULL THEN
        RAISE EXCEPTION 'Parity requires the latest migration 0042 in %', current_database();
    END IF;
END $$;

WITH ad_chosen AS MATERIALIZED (
    -- The 0036 rule: the pointer's positive projection, else the highest published nonempty projection.
    SELECT p.dataset, p.source_account, p.scope_key,
           coalesce(cur.batch_id, fb.batch_id) AS batch_id,
           coalesce(fb.finished_at, p.published_at) AS published_at
    FROM raw.interface_catalog c
    JOIN raw.current_batch p ON p.dataset = c.dataset
    LEFT JOIN core.reporting_batch cur ON cur.batch_id = p.batch_id AND cur.row_count > 0
    LEFT JOIN LATERAL (
        SELECT h.batch_id, h.finished_at
        FROM raw.collection_batch h
        JOIN core.reporting_batch positive ON positive.batch_id = h.batch_id AND positive.row_count > 0
        WHERE cur.batch_id IS NULL
          AND h.dataset = p.dataset AND h.source_account = p.source_account AND h.scope_key = p.scope_key
          AND h.status = 'published'
        ORDER BY h.batch_id DESC
        LIMIT 1
    ) fb ON true
    WHERE c.interface_code IN ('035', '037', '038', '039', '040', '041', '042', '043',
                               '048', '049', '050', '051', '052', '053')
), ad_reference AS MATERIALIZED (
    SELECT ch.source_account, ch.scope_key, ch.published_at, f.*
    FROM ad_chosen ch JOIN core.reporting_ad_daily f ON f.batch_id = ch.batch_id
), sales_chosen AS MATERIALIZED (
    -- The 0008 rule: the pointer batch with a reporting batch row, whatever its row count.
    SELECT p.dataset, p.source_account, p.scope_key, p.published_at, ledger.batch_id AS batch_id
    FROM raw.current_batch p
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
    WHERE c.interface_code IN ('070', '072')
), sales_reference AS MATERIALIZED (
    SELECT ch.source_account, ch.scope_key, ch.published_at, f.*
    FROM sales_chosen ch JOIN core.reporting_sales_daily f ON f.batch_id = ch.batch_id
), option_reference AS MATERIALIZED (
    SELECT DISTINCT 'owner'::text AS part, owner AS value
    FROM sales_reference WHERE owner IS NOT NULL
    UNION
    SELECT DISTINCT 'category'::text, btrim(member) AS value
    FROM sales_reference, LATERAL regexp_split_to_table(coalesce(category, ''), U&'[\FF0C,]') member
    WHERE NULLIF(btrim(member), '') IS NOT NULL
), ad_view_difference AS MATERIALIZED (
    (SELECT * FROM ad_reference EXCEPT ALL SELECT * FROM mart.reporting_ad_current_candidate)
    UNION ALL
    (SELECT * FROM mart.reporting_ad_current_candidate EXCEPT ALL SELECT * FROM ad_reference)
), ad_fact_difference AS MATERIALIZED (
    (SELECT f.source_account, f.scope_key, to_jsonb(f) - 'dataset' - 'scope_key' AS row
       FROM core.reporting_ad_current f
     EXCEPT ALL
     SELECT ch.source_account, ch.scope_key, to_jsonb(h) || jsonb_build_object('source_account', ch.source_account)
       FROM ad_chosen ch JOIN core.reporting_ad_daily h ON h.batch_id = ch.batch_id)
    UNION ALL
    (SELECT ch.source_account, ch.scope_key, to_jsonb(h) || jsonb_build_object('source_account', ch.source_account)
       FROM ad_chosen ch JOIN core.reporting_ad_daily h ON h.batch_id = ch.batch_id
     EXCEPT ALL
     SELECT f.source_account, f.scope_key, to_jsonb(f) - 'dataset' - 'scope_key'
       FROM core.reporting_ad_current f)
), sales_view_difference AS MATERIALIZED (
    (SELECT * FROM sales_reference EXCEPT ALL SELECT * FROM mart.reporting_sales_current_candidate)
    UNION ALL
    (SELECT * FROM mart.reporting_sales_current_candidate EXCEPT ALL SELECT * FROM sales_reference)
), sales_fact_difference AS MATERIALIZED (
    (SELECT f.source_account, f.scope_key, to_jsonb(f) - 'dataset' - 'scope_key' AS row
       FROM core.reporting_sales_current f
     EXCEPT ALL
     SELECT ch.source_account, ch.scope_key, to_jsonb(h) || jsonb_build_object('source_account', ch.source_account)
       FROM sales_chosen ch JOIN core.reporting_sales_daily h ON h.batch_id = ch.batch_id)
    UNION ALL
    (SELECT ch.source_account, ch.scope_key, to_jsonb(h) || jsonb_build_object('source_account', ch.source_account)
       FROM sales_chosen ch JOIN core.reporting_sales_daily h ON h.batch_id = ch.batch_id
     EXCEPT ALL
     SELECT f.source_account, f.scope_key, to_jsonb(f) - 'dataset' - 'scope_key'
       FROM core.reporting_sales_current f)
), option_difference AS MATERIALIZED (
    (SELECT * FROM option_reference EXCEPT ALL SELECT * FROM mart.reporting_sales_option_members)
    UNION ALL
    (SELECT * FROM mart.reporting_sales_option_members EXCEPT ALL SELECT * FROM option_reference)
), differing AS MATERIALIZED (
    SELECT 'ad-view'::text AS label, s.dataset, d.source_account, d.scope_key
      FROM ad_view_difference d LEFT JOIN core.reporting_current_scope s USING (source_account, scope_key)
    UNION ALL
    SELECT 'ad-fact', s.dataset, d.source_account, d.scope_key
      FROM ad_fact_difference d LEFT JOIN core.reporting_current_scope s USING (source_account, scope_key)
    UNION ALL
    SELECT 'sales-view', s.dataset, d.source_account, d.scope_key
      FROM sales_view_difference d LEFT JOIN core.reporting_current_scope s USING (source_account, scope_key)
    UNION ALL
    SELECT 'sales-fact', s.dataset, d.source_account, d.scope_key
      FROM sales_fact_difference d LEFT JOIN core.reporting_current_scope s USING (source_account, scope_key)
    UNION ALL
    SELECT 'option', NULL, NULL, NULL FROM option_difference
    UNION ALL
    SELECT 'drift', dataset, source_account, scope_key FROM core.reporting_current_drift
    UNION ALL
    SELECT 'drift-fast', dataset, source_account, scope_key FROM core.reporting_current_drift_fast
), shapes AS MATERIALIZED (
    SELECT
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
            AND attnum > 0 AND NOT attisdropped) AS sales_public
)
SELECT summary.keys AS parity_keys, summary.scopes AS parity_scopes,
       fast.fast AS parity_fast, shape.shapes AS parity_shapes,
       case when summary.keys = 0 and fast.fast = 0 and shape.shapes then 1 else 0 end AS parity_settled
FROM (SELECT count(*) AS keys,
             coalesce(string_agg(DISTINCT format('%s/%s/%s', coalesce(dataset, '-'),
                 coalesce(source_account, '-'), coalesce(scope_key, '-')), '; '), 'none') AS scopes
      FROM differing) summary,
     (SELECT count(*) AS fast FROM core.reporting_current_drift_fast) fast,
     (SELECT ad_candidate AND ad_public AND sales_candidate AND sales_public AS shapes FROM shapes) shape
\gset

\echo 'parity:' :parity_keys 'differing keys, scopes:' :parity_scopes
\echo 'parity: column order and types exact:' :parity_shapes ' fast drift empty:' :parity_fast
\if :settle
\if :parity_settled
\echo 'parity: settled'
\else
SELECT format('DO $do$ BEGIN RAISE EXCEPTION %L; END $do$', 'parity not settled: keys=' || :'parity_keys'
       || ' scopes=' || :'parity_scopes' || ' fast=' || :'parity_fast'
       || ' column order and types exact=' || :'parity_shapes') \gexec
\endif
\else
\echo 'parity: record-only snapshot; recheck with settle=1 after the next projector pass'
\endif

ROLLBACK;
