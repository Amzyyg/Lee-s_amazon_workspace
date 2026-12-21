-- R5 current-version rehearsal scenarios for migrations 0042 and 0043 on the disposable loopback PG17
-- fixture. Run as yfn_admin on a scratch copy of reporting_current_rehearsal:
--   psql -v ON_ERROR_STOP=1 -v scratch_db=<scratch> -d <scratch> -f database/checks/reporting_current_scenarios.sql
-- The fixture is expected before the cutover; if the copy already serves the candidate views the 0043
-- rollback restores the original 0036/0008 definitions first, and if 0042 is absent it is applied here.
\set ON_ERROR_STOP on
\timing on
DO $$ BEGIN
    IF current_database() NOT LIKE 'reporting_current_rehearsal%'
       OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
       OR current_setting('server_version_num')::int / 10000 <> 17 THEN
        RAISE EXCEPTION 'Requires a disposable loopback PG17 reporting_current_rehearsal copy';
    END IF;
END $$;
CREATE FUNCTION pg_temp.fail(message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '%', message;
END $$;
\if :{?scratch_db}
SELECT case when current_database() = :'scratch_db' then 1 else 0 end AS identity_ok \gset
\if :identity_ok
\else
SELECT pg_temp.fail('Unexpected database identity ' || current_database());
\endif
\endif

SELECT (pg_get_viewdef('mart.reporting_ad_daily'::regclass) LIKE '%reporting_ad_current_candidate%') AS switched \gset
\if :switched
\ir ../rollbacks/0043_down_reporting_current.sql
\endif

-- The rehearsal copy must carry the latest 0042 (decision D5 adds core.reporting_current_drift_fast). A copy
-- provisioned from an older 0042 is normalized by dropping exactly the 0042 objects and reapplying the file.
SELECT (to_regclass('core.reporting_current_drift_fast') IS NULL
        AND to_regclass('core.reporting_ad_current') IS NOT NULL) AS stale \gset
\if :stale
DO $$ BEGIN
    DROP VIEW IF EXISTS mart.reporting_sales_option_members;
    DROP VIEW IF EXISTS mart.reporting_sales_current_candidate;
    DROP VIEW IF EXISTS mart.reporting_ad_current_candidate;
    DROP VIEW IF EXISTS core.reporting_current_drift_fast;
    DROP VIEW IF EXISTS core.reporting_current_drift;
    DROP VIEW IF EXISTS core.reporting_current_expected;
    DROP FUNCTION IF EXISTS core.reporting_current_refresh(text, text, text);
    DROP TABLE IF EXISTS core.reporting_sales_option_current;
    DROP TABLE IF EXISTS core.reporting_current_scope;
    DROP TABLE IF EXISTS core.reporting_sales_current;
    DROP TABLE IF EXISTS core.reporting_ad_current;
END $$;
\ir ../migrations/0042_reporting_current.sql
\endif
SELECT (to_regclass('core.reporting_ad_current') IS NULL) AS missing \gset
\if :missing
\ir ../migrations/0042_reporting_current.sql
\endif

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM raw.current_batch) OR EXISTS (SELECT 1 FROM core.reporting_batch)
       OR EXISTS (SELECT 1 FROM core.reporting_ad_daily) OR EXISTS (SELECT 1 FROM core.reporting_sales_daily)
       OR EXISTS (SELECT 1 FROM core.reporting_current_scope)
       OR EXISTS (SELECT 1 FROM core.reporting_sales_option_current) THEN
        RAISE EXCEPTION 'The scratch fixture is not empty; start from a fresh template copy';
    END IF;
END $$;

-- Bootstrap the schema usage and raw write privileges the Qinglong roles are provisioned with.
GRANT USAGE ON SCHEMA raw, core, mart TO yfn_collector;
GRANT USAGE ON SCHEMA raw, core, mart TO yfn_reader;
GRANT SELECT, INSERT, UPDATE ON raw.collection_batch, raw.current_batch TO yfn_collector;
GRANT SELECT, INSERT, UPDATE ON core.reporting_batch TO yfn_collector;

-- Independent pre-cutover references: the fixture's own 0036/0008 definitions, captured before any change.
SELECT 'CREATE TEMP VIEW ad_reference AS ' || pg_get_viewdef('mart.reporting_ad_daily'::regclass) \gexec
SELECT 'CREATE TEMP VIEW sales_reference AS ' || pg_get_viewdef('mart.reporting_sales_daily'::regclass) \gexec
CREATE TEMP TABLE saved_definition AS
SELECT 'mart.reporting_ad_daily'::text AS view_name, pg_get_viewdef('mart.reporting_ad_daily'::regclass) AS definition
UNION ALL
SELECT 'mart.reporting_sales_daily', pg_get_viewdef('mart.reporting_sales_daily'::regclass);
CREATE TEMP TABLE saved_owner AS
SELECT c.relname, c.relowner FROM pg_class c
WHERE c.oid IN ('mart.reporting_ad_daily'::regclass, 'mart.reporting_sales_daily'::regclass);
CREATE TEMP TABLE saved_version AS TABLE core.schema_version;

CREATE TEMP VIEW option_reference AS
SELECT DISTINCT 'owner'::text AS part, owner AS value
FROM sales_reference WHERE owner IS NOT NULL
UNION
SELECT DISTINCT 'category'::text, btrim(member) AS value
FROM sales_reference, LATERAL regexp_split_to_table(coalesce(category, ''), U&'[\FF0C,]') member
WHERE NULLIF(btrim(member), '') IS NOT NULL;

CREATE TEMP VIEW ad_effective AS
SELECT p.dataset, p.source_account, p.scope_key, COALESCE(projected.batch_id, fallback.batch_id) AS effective_batch_id
FROM raw.interface_catalog c
JOIN raw.current_batch p ON p.dataset = c.dataset
LEFT JOIN core.reporting_batch projected ON projected.batch_id = p.batch_id AND projected.row_count > 0
LEFT JOIN LATERAL (
    SELECT h.batch_id
    FROM raw.collection_batch h
    JOIN core.reporting_batch positive ON positive.batch_id = h.batch_id AND positive.row_count > 0
    WHERE projected.batch_id IS NULL
      AND h.dataset = p.dataset AND h.source_account = p.source_account AND h.scope_key = p.scope_key
      AND h.status = 'published'
    ORDER BY h.batch_id DESC
    LIMIT 1
) fallback ON true
WHERE c.interface_code IN ('035', '037', '038', '039', '040', '041', '042', '043',
                           '048', '049', '050', '051', '052', '053');
CREATE TEMP VIEW sales_effective AS
SELECT p.dataset, p.source_account, p.scope_key, ledger.batch_id AS effective_batch_id
FROM raw.current_batch p
JOIN raw.interface_catalog c ON c.dataset = p.dataset
LEFT JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
WHERE c.interface_code IN ('070', '072');

CREATE TEMP VIEW ad_view_difference AS
(TABLE ad_reference EXCEPT ALL TABLE mart.reporting_ad_current_candidate)
UNION ALL
(TABLE mart.reporting_ad_current_candidate EXCEPT ALL TABLE ad_reference);
CREATE TEMP VIEW sales_view_difference AS
(TABLE sales_reference EXCEPT ALL TABLE mart.reporting_sales_current_candidate)
UNION ALL
(TABLE mart.reporting_sales_current_candidate EXCEPT ALL TABLE sales_reference);
CREATE TEMP VIEW ad_fact_difference AS
(SELECT to_jsonb(f) - 'dataset' - 'scope_key' AS row FROM core.reporting_ad_current f
 EXCEPT ALL
 SELECT to_jsonb(h) || jsonb_build_object('source_account', e.source_account) AS row
 FROM core.reporting_ad_daily h JOIN ad_effective e ON e.effective_batch_id = h.batch_id)
UNION ALL
(SELECT to_jsonb(h) || jsonb_build_object('source_account', e.source_account) AS row
 FROM core.reporting_ad_daily h JOIN ad_effective e ON e.effective_batch_id = h.batch_id
 EXCEPT ALL
 SELECT to_jsonb(f) - 'dataset' - 'scope_key' AS row FROM core.reporting_ad_current f);
CREATE TEMP VIEW sales_fact_difference AS
(SELECT to_jsonb(f) - 'dataset' - 'scope_key' AS row FROM core.reporting_sales_current f
 EXCEPT ALL
 SELECT to_jsonb(h) || jsonb_build_object('source_account', e.source_account) AS row
 FROM core.reporting_sales_daily h JOIN sales_effective e ON e.effective_batch_id = h.batch_id)
UNION ALL
(SELECT to_jsonb(h) || jsonb_build_object('source_account', e.source_account) AS row
 FROM core.reporting_sales_daily h JOIN sales_effective e ON e.effective_batch_id = h.batch_id
 EXCEPT ALL
 SELECT to_jsonb(f) - 'dataset' - 'scope_key' AS row FROM core.reporting_sales_current f);
CREATE TEMP VIEW option_difference AS
(TABLE option_reference EXCEPT ALL TABLE mart.reporting_sales_option_members)
UNION ALL
(TABLE mart.reporting_sales_option_members EXCEPT ALL TABLE option_reference);

CREATE FUNCTION pg_temp.require_zero(label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ad_view bigint; ad_fact bigint; sales_view bigint; sales_fact bigint; options bigint; drift bigint; fast bigint;
BEGIN
    SELECT (SELECT count(*) FROM pg_temp.ad_view_difference), (SELECT count(*) FROM pg_temp.ad_fact_difference),
           (SELECT count(*) FROM pg_temp.sales_view_difference), (SELECT count(*) FROM pg_temp.sales_fact_difference),
           (SELECT count(*) FROM pg_temp.option_difference), (SELECT count(*) FROM core.reporting_current_drift),
           (SELECT count(*) FROM core.reporting_current_drift_fast)
      INTO ad_view, ad_fact, sales_view, sales_fact, options, drift, fast;
    IF ad_view + ad_fact + sales_view + sales_fact + options + drift <> 0 THEN
        RAISE EXCEPTION '%: not settled ad-view=% ad-fact=% sales-view=% sales-fact=% options=% drift=%',
            label, ad_view, ad_fact, sales_view, sales_fact, options, drift;
    END IF;
    IF fast <> 0 THEN
        RAISE EXCEPTION '%: the fast drift reports % keys while the full drift is empty', label, fast;
    END IF;
    RAISE NOTICE '%: settled with zero row, contribution and drift differences', label;
END $$;

CREATE FUNCTION pg_temp.expect_fast(label text, account text, scope text, present boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE seen boolean;
BEGIN
    SELECT EXISTS (SELECT FROM core.reporting_current_drift_fast
                   WHERE source_account = account AND scope_key = scope) INTO seen;
    IF seen IS DISTINCT FROM present THEN
        RAISE EXCEPTION '%: fast drift for %/% is %, expected %', label, account, scope, seen, present;
    END IF;
    RAISE NOTICE '%: fast drift for %/% present=%', label, account, scope, seen;
END $$;

CREATE FUNCTION pg_temp.settle(label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE scope record;
BEGIN
    FOR scope IN
        SELECT p.dataset, p.source_account, p.scope_key
        FROM raw.current_batch p JOIN raw.interface_catalog c USING (dataset)
        WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053','070','072')
        UNION
        SELECT s.dataset, s.source_account, s.scope_key FROM core.reporting_current_scope s
    LOOP
        PERFORM core.reporting_current_refresh(scope.dataset, scope.source_account, scope.scope_key);
    END LOOP;
    RAISE NOTICE '%: refreshes applied', label;
END $$;

CREATE FUNCTION pg_temp.expect_scope(label text, account text, scope text, batch bigint, held_time text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE held record;
BEGIN
    SELECT observed_batch_id, effective_batch_id, published_at INTO held
    FROM core.reporting_current_scope WHERE source_account = account AND scope_key = scope;
    IF NOT FOUND THEN
        RAISE EXCEPTION '%: missing scope row %/%', label, account, scope;
    END IF;
    IF held.effective_batch_id IS DISTINCT FROM batch
       OR held.published_at IS DISTINCT FROM (CASE WHEN held_time IS NULL THEN NULL ELSE held_time::timestamptz END) THEN
        RAISE EXCEPTION '%: scope %/% holds batch=% held_time=%, expected batch=% held_time=%',
            label, account, scope, held.effective_batch_id, held.published_at, batch, held_time;
    END IF;
    RAISE NOTICE '%: %/% holds batch=% held_time=%', label, account, scope, batch, held_time;
END $$;

CREATE FUNCTION pg_temp.expect_candidate(label text, account text, scope text, batch bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE seen bigint;
BEGIN
    IF batch IS NULL THEN
        SELECT count(*) INTO seen FROM mart.reporting_ad_current_candidate
        WHERE source_account = account AND scope_key = scope;
        IF seen <> 0 THEN RAISE EXCEPTION '%: ads candidate still shows % rows for %/%', label, seen, account, scope; END IF;
        RETURN;
    END IF;
    SELECT count(DISTINCT batch_id) INTO seen FROM mart.reporting_ad_current_candidate
    WHERE source_account = account AND scope_key = scope AND batch_id <> batch;
    IF seen <> 0 THEN RAISE EXCEPTION '%: ads candidate shows batch other than % for %/%', label, batch, account, scope; END IF;
    IF NOT EXISTS (SELECT FROM mart.reporting_ad_current_candidate
                   WHERE source_account = account AND scope_key = scope AND batch_id = batch) THEN
        RAISE EXCEPTION '%: ads candidate lacks batch % for %/%', label, batch, account, scope;
    END IF;
    RAISE NOTICE '%: ads candidate serves %/% batch %', label, account, scope, batch;
END $$;

-- Fixtures: two accounts, several advertising and sales scopes with published, pending, projected-empty,
-- delayed and historical batches. finished_at NULL on 9001/9007 exercises the null fallback time.
INSERT INTO raw.collection_batch (batch_id, dataset, source_account, scope_key, endpoint, scope, status, finished_at, page_count, row_count)
OVERRIDING SYSTEM VALUE VALUES
 (9001,'sp_campaign','acct-a','campaign','/fixture','{}','published',NULL,1,1),
 (9002,'sp_campaign','acct-a','campaign','/fixture','{}','published','2026-12-02 09:00+00',1,1),
 (9004,'sp_campaign','acct-a','campaign','/fixture','{}','published','2026-12-04 10:00+00',1,2),
 (9005,'sp_campaign','acct-a','pending','/fixture','{}','published','2026-12-05 10:00+00',1,1),
 (9006,'sp_campaign','acct-a','product','/fixture','{}','published','2026-12-06 10:00+00',1,0),
 (9007,'sp_campaign','acct-a','product','/fixture','{}','published',NULL,1,1),
 (9008,'sp_campaign','acct-b','product','/fixture','{}','published',NULL,1,1),
 (9101,'product_performance','acct-s','sales','/fixture','{}','published','2026-12-01 09:00+00',1,4),
 (9102,'api_072','acct-s','multi','/fixture','{}','published','2026-12-01 09:30+00',1,2),
 (9103,'product_performance','acct-s','hidden','/fixture','{}','published','2026-12-01 09:40+00',1,1),
 (9104,'product_performance','acct-s','emptysales','/fixture','{}','published','2026-12-01 09:50+00',1,0),
 (9105,'product_performance','acct-s','sales','/fixture','{}','published','2026-12-01 09:55+00',1,1),
 (9201,'api_087','acct-d','dict','/fixture','{}','published','2026-12-01 08:00+00',1,2);

INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES
 (9001,1,1,'{}','040','SP','campaign','2026-12-01','49','campaign-a','fixture',1),
 (9002,1,1,'{}','040','SP','campaign','2026-12-02','49','campaign-a','fixture',2),
 (9004,1,1,'{}','040','SP','campaign','2026-12-04','49','campaign-a','fixture',4),
 (9004,2,2,'{}','040','SP','campaign','2026-12-04','49','campaign-a','fixture',5),
 (9007,1,1,'{}','040','SP','campaign','2026-12-07','49','campaign-b','fixture',7),
 (9008,1,1,'{}','040','SP','campaign','2026-12-08','49','campaign-b','fixture',8);
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES
 (9001,'040',1), (9004,'040',2), (9006,'040',0), (9007,'040',1), (9008,'040',1),
 (9101,'070',4), (9102,'072',2), (9104,'070',0), (9201,'087',2);

INSERT INTO core.reporting_sales_daily (batch_id, page_no, row_no, raw_path, interface_code, source_key, dimension,
    business_date, market_id, asin, owner, currency, orders, category)
VALUES
 (9101,1,1,'{}','070','salesAnalysis','asin','2026-12-01','49','asin-a','alice','USD',1,'A,B'),
 (9101,1,2,'{}','070','salesAnalysis','asin','2026-12-01','49','asin-a','','USD',2,'C，D'),
 (9101,1,3,'{}','070','salesAnalysis','asin','2026-12-01','49','asin-a',NULL,'USD',3,' A ,  '),
 (9101,1,4,'{}','070','salesAnalysis','asin','2026-12-01','49','asin-a','bob','USD',4,','),
 (9102,1,1,'{}','072','productAnalyzeMultiIndex','asin','2026-12-01','49','asin-b','bob','USD',1,'B'),
 (9102,1,2,'{}','072','productAnalyzeMultiIndex','asin','2026-12-01','49','asin-b','bob','USD',1,'A');

INSERT INTO raw.api_087_category_page (batch_id, page_no, request_parameters, payload, http_status)
VALUES (9201,1,'{}','{"data":{"rows":[{"value":"A","name":"Category A","state":"Active"},{"value":"P","name":"Parent","state":"Active","parentCategory":""}]}}',200);

INSERT INTO raw.current_batch (dataset, source_account, scope_key, batch_id, published_at) VALUES
 ('sp_campaign','acct-a','campaign',9002,'2026-12-02 10:00+00'),
 ('sp_campaign','acct-a','pending',9005,'2026-12-05 10:00+00'),
 ('sp_campaign','acct-a','product',9006,'2026-12-06 10:00+00'),
 ('sp_campaign','acct-b','product',9008,'2026-12-07 10:00+00'),
 ('product_performance','acct-s','sales',9101,'2026-12-01 10:00+00'),
 ('api_072','acct-s','multi',9102,'2026-12-01 10:00+00'),
 ('product_performance','acct-s','hidden',9103,'2026-12-01 10:00+00'),
 ('product_performance','acct-s','emptysales',9104,'2026-12-01 10:00+00'),
 ('api_087','acct-d','dict',9201,'2026-12-01 10:00+00');

SELECT pg_temp.settle('initial projection pass');
SELECT pg_temp.require_zero('initial settle');
SELECT pg_temp.expect_scope('higher historical fallback', 'acct-a', 'campaign', 9004, '2026-12-04 10:00+00');
SELECT pg_temp.expect_scope('delayed projection pending', 'acct-a', 'pending', NULL, NULL);
SELECT pg_temp.expect_scope('empty projection falls back', 'acct-a', 'product', 9007, '2026-12-06 10:00+00');
SELECT pg_temp.expect_candidate('higher historical fallback', 'acct-a', 'campaign', 9004);
SELECT pg_temp.expect_candidate('pending pointer', 'acct-a', 'pending', NULL);
SELECT pg_temp.expect_scope('null finished_at fallback time', 'acct-b', 'product', 9008, '2026-12-07 10:00+00');
SELECT pg_temp.expect_scope('live sales pointer', 'acct-s', 'sales', 9101, '2026-12-01 10:00+00');
SELECT pg_temp.expect_scope('projected empty sales', 'acct-s', 'emptysales', 9104, '2026-12-01 10:00+00');
SELECT pg_temp.expect_scope('unprojected sales pointer is hidden', 'acct-s', 'hidden', NULL, NULL);

DO $$ BEGIN
    IF NOT has_function_privilege('yfn_collector','core.reporting_current_refresh(text,text,text)','EXECUTE')
       OR has_function_privilege('yfn_reader','core.reporting_current_refresh(text,text,text)','EXECUTE')
       OR NOT has_table_privilege('yfn_reader','mart.reporting_ad_current_candidate','SELECT')
       OR NOT has_table_privilege('yfn_reader','mart.reporting_sales_current_candidate','SELECT')
       OR NOT has_table_privilege('yfn_reader','mart.reporting_sales_option_members','SELECT')
       OR has_table_privilege('yfn_collector','core.reporting_ad_current','INSERT')
       OR has_table_privilege('yfn_reader','core.reporting_ad_current','SELECT') THEN
        RAISE EXCEPTION 'Unexpected function or candidate view grants';
    END IF;
    IF has_function_privilege('yfn_collector','core.reporting_current_refresh(text,text,text)','EXECUTE') IS NOT TRUE THEN
        RAISE EXCEPTION 'Collector cannot execute the refresh';
    END IF;
END $$;

-- Original filter options: owners verbatim except null, categories split on both comma forms and trimmed.
DO $$ BEGIN
    IF EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'owner'
               AND value NOT IN ('alice', '', 'bob')) THEN
        RAISE EXCEPTION 'Unexpected owner contributions';
    END IF;
    IF NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'owner' AND value = '') THEN
        RAISE EXCEPTION 'Blank owner must stay verbatim';
    END IF;
    IF EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE value IS NULL) THEN
        RAISE EXCEPTION 'Null option member leaked into the dictionary';
    END IF;
    IF (SELECT array_agg(DISTINCT value ORDER BY value) FROM mart.reporting_sales_option_members
        WHERE part = 'category') IS DISTINCT FROM ARRAY['A','B','C','D'] THEN
        RAISE EXCEPTION 'Category members are not the trimmed union of both comma forms: %',
            (SELECT array_agg(DISTINCT value ORDER BY value) FROM mart.reporting_sales_option_members WHERE part = 'category');
    END IF;
END $$;

-- Delayed projection: the pointer batch's projection arrives after the pointer; the candidate keeps the
-- fallback rows until the next pass, the reference moves at once.
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9002, '040', 1);
SELECT pg_temp.expect_fast('delayed projection gains rows', 'acct-a', 'campaign', true);
SELECT pg_temp.expect_candidate('delayed projection before repair', 'acct-a', 'campaign', 9004);
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM ad_effective WHERE source_account = 'acct-a' AND scope_key = 'campaign'
                   AND effective_batch_id = 9002) THEN
        RAISE EXCEPTION 'Reference did not move to the delayed projection';
    END IF;
    IF NOT EXISTS (SELECT FROM core.reporting_current_drift WHERE source_account = 'acct-a' AND scope_key = 'campaign') THEN
        RAISE EXCEPTION 'Pre-repair drift did not record the delayed projection';
    END IF;
END $$;
SET ROLE yfn_collector;
DO $$ BEGIN PERFORM core.reporting_current_refresh('sp_campaign', 'acct-a', 'campaign'); END $$;
RESET ROLE;
SELECT pg_temp.expect_scope('delayed projection repaired', 'acct-a', 'campaign', 9002, '2026-12-02 10:00+00');
SELECT pg_temp.expect_candidate('delayed projection repaired', 'acct-a', 'campaign', 9002);
SELECT pg_temp.require_zero('delayed projection settled');

-- Reversal to an already projected smaller batch: ads may retain the prior rows and timestamp until the pass.
UPDATE raw.current_batch SET batch_id = 9001, published_at = '2026-12-01 10:00+00'
 WHERE dataset = 'sp_campaign' AND source_account = 'acct-a' AND scope_key = 'campaign';
SELECT pg_temp.expect_fast('pointer moved to an already projected batch', 'acct-a', 'campaign', true);
SELECT pg_temp.expect_candidate('reversal before repair', 'acct-a', 'campaign', 9002);
DO $$ BEGIN
    IF (SELECT published_at FROM mart.reporting_ad_current_candidate
        WHERE source_account = 'acct-a' AND scope_key = 'campaign' LIMIT 1) <> '2026-12-02 10:00+00'::timestamptz THEN
        RAISE EXCEPTION 'Candidate timestamp did not retain the prior effective time';
    END IF;
    IF NOT EXISTS (SELECT FROM core.reporting_current_drift WHERE source_account = 'acct-a' AND scope_key = 'campaign') THEN
        RAISE EXCEPTION 'Pre-repair drift did not record the reversal';
    END IF;
END $$;
SELECT pg_temp.settle('reversal pass');
SELECT pg_temp.expect_scope('reversal repaired', 'acct-a', 'campaign', 9001, '2026-12-01 10:00+00');
SELECT pg_temp.expect_candidate('reversal repaired', 'acct-a', 'campaign', 9001);
SELECT pg_temp.require_zero('reversal settled');

-- Same-batch timestamp change: the held time moves to the new pointer time and the facts stay the same batch.
UPDATE raw.current_batch SET published_at = '2026-12-09 10:00+00'
 WHERE dataset = 'sp_campaign' AND source_account = 'acct-a' AND scope_key = 'campaign';
SELECT pg_temp.expect_fast('published_at changed on the same batch', 'acct-a', 'campaign', true);
DO $$ BEGIN
    IF (SELECT published_at FROM core.reporting_current_scope
        WHERE source_account = 'acct-a' AND scope_key = 'campaign') <> '2026-12-01 10:00+00'::timestamptz THEN
        RAISE EXCEPTION 'Held time moved before the pass';
    END IF;
END $$;
SELECT pg_temp.settle('timestamp change pass');
SELECT pg_temp.expect_scope('same-batch timestamp change', 'acct-a', 'campaign', 9001, '2026-12-09 10:00+00');
DO $$ BEGIN
    IF (SELECT count(DISTINCT batch_id) FROM core.reporting_ad_current
        WHERE source_account = 'acct-a' AND scope_key = 'campaign') <> 1
       OR NOT EXISTS (SELECT FROM core.reporting_ad_current
                      WHERE source_account = 'acct-a' AND scope_key = 'campaign' AND batch_id = 9001) THEN
        RAISE EXCEPTION 'Timestamp-only change moved the stored facts off the held batch';
    END IF;
END $$;
SELECT pg_temp.require_zero('timestamp change settled');

-- Projected-empty batch that later receives rows: the fallback serves first, then the projection wins.
UPDATE core.reporting_batch SET row_count = 1 WHERE batch_id = 9006;
INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES (9006,1,1,'{}','040','SP','campaign','2026-12-06','49','campaign-a','fixture',6);
SELECT pg_temp.expect_candidate('projected-empty arrival before repair', 'acct-a', 'product', 9007);
SELECT pg_temp.settle('projected-empty arrival pass');
SELECT pg_temp.expect_scope('projected-empty arrival', 'acct-a', 'product', 9006, '2026-12-06 10:00+00');
SELECT pg_temp.require_zero('projected-empty arrival settled');

-- Pending pointer receives its projection.
INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES (9005,1,1,'{}','040','SP','campaign','2026-12-05','49','campaign-a','fixture',5);
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9005, '040', 1);
SELECT pg_temp.expect_scope('pending before projection arrives', 'acct-a', 'pending', NULL, NULL);
SELECT pg_temp.settle('pending projection pass');
SELECT pg_temp.expect_scope('pending projection arrived', 'acct-a', 'pending', 9005, '2026-12-05 10:00+00');
SELECT pg_temp.expect_candidate('pending projection arrived', 'acct-a', 'pending', 9005);
SELECT pg_temp.require_zero('pending projection settled');

-- Deleted pointer: the scope row and its facts disappear together.
DELETE FROM raw.current_batch WHERE dataset = 'sp_campaign' AND source_account = 'acct-b' AND scope_key = 'product';
SELECT pg_temp.expect_fast('pointer deleted', 'acct-b', 'product', true);
DO $$ BEGIN
    IF EXISTS (SELECT FROM mart.reporting_ad_current_candidate WHERE source_account = 'acct-b' AND scope_key = 'product') THEN
        RAISE EXCEPTION 'Candidate kept rows after the pointer deletion';
    END IF;
    IF NOT EXISTS (SELECT FROM core.reporting_current_scope WHERE source_account = 'acct-b' AND scope_key = 'product') THEN
        RAISE EXCEPTION 'Held scope row disappeared without a refresh';
    END IF;
END $$;
SELECT pg_temp.settle('deleted pointer pass');
DO $$ BEGIN
    IF EXISTS (SELECT FROM core.reporting_current_scope WHERE source_account = 'acct-b' AND scope_key = 'product')
       OR EXISTS (SELECT FROM core.reporting_ad_current WHERE source_account = 'acct-b' AND scope_key = 'product')
       OR EXISTS (SELECT FROM mart.reporting_ad_current_candidate WHERE source_account = 'acct-b' AND scope_key = 'product') THEN
        RAISE EXCEPTION 'Deleted pointer left scope, facts or candidate rows behind';
    END IF;
END $$;
SELECT pg_temp.require_zero('deleted pointer settled');

CREATE FUNCTION pg_temp.same_shape(expected text, actual text) RETURNS boolean LANGUAGE sql AS $$
    SELECT NOT EXISTS (
               SELECT attname, atttypid, atttypmod, attnum FROM pg_attribute
                WHERE attrelid = expected::regclass AND attnum > 0 AND NOT attisdropped
               EXCEPT ALL
               SELECT attname, atttypid, atttypmod, attnum FROM pg_attribute
                WHERE attrelid = actual::regclass AND attnum > 0 AND NOT attisdropped)
       AND NOT EXISTS (
               SELECT attname, atttypid, atttypmod, attnum FROM pg_attribute
                WHERE attrelid = actual::regclass AND attnum > 0 AND NOT attisdropped
               EXCEPT ALL
               SELECT attname, atttypid, atttypmod, attnum FROM pg_attribute
                WHERE attrelid = expected::regclass AND attnum > 0 AND NOT attisdropped);
$$;

DO $$ BEGIN
    IF NOT pg_temp.same_shape('ad_reference', 'mart.reporting_ad_current_candidate')
       OR NOT pg_temp.same_shape('sales_reference', 'mart.reporting_sales_current_candidate') THEN
        RAISE EXCEPTION 'Candidate views do not reproduce the original column order and types';
    END IF;
END $$;

-- Shared owner and category stay distinct per contribution; removing one scope keeps the other's member.
DO $$ BEGIN
    IF (SELECT count(*) FROM mart.reporting_sales_option_members WHERE part = 'owner' AND value = 'bob') <> 1
       OR (SELECT count(*) FROM mart.reporting_sales_option_members WHERE part = 'category' AND value = 'B') <> 1 THEN
        RAISE EXCEPTION 'Shared contributions are not deduplicated at view level';
    END IF;
END $$;
DELETE FROM raw.current_batch WHERE dataset = 'api_072' AND source_account = 'acct-s' AND scope_key = 'multi';
SELECT pg_temp.expect_fast('shared contributor pointer deleted', 'acct-s', 'multi', true);
SELECT pg_temp.settle('remove shared contributor pass');
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'owner' AND value = 'bob')
       OR NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'category' AND value = 'B') THEN
        RAISE EXCEPTION 'Removing one contributor dropped a member still held by another scope';
    END IF;
END $$;
SELECT pg_temp.require_zero('shared contributor removal settled');
INSERT INTO raw.current_batch (dataset, source_account, scope_key, batch_id, published_at)
VALUES ('api_072', 'acct-s', 'multi', 9102, '2026-12-01 10:00+00');
SELECT pg_temp.settle('restore shared contributor pass');
SELECT pg_temp.require_zero('shared contributor restored');

-- Both comma forms split into members, and the blank and null owners behave verbatim.
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'category' AND value = 'C')
       OR NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'category' AND value = 'D') THEN
        RAISE EXCEPTION 'The full-width comma row did not produce both members';
    END IF;
END $$;

-- Permitted pre-repair sales and options gap: the pointer moves to an already projected batch, so the
-- reference serves it at once while the candidate hides the scope and keeps the old option members.
INSERT INTO raw.collection_batch (batch_id, dataset, source_account, scope_key, endpoint, scope, status, finished_at, page_count, row_count)
OVERRIDING SYSTEM VALUE VALUES (9106,'product_performance','acct-s','sales','/fixture','{}','published','2026-12-02 09:00+00',1,1);
INSERT INTO core.reporting_sales_daily (batch_id, page_no, row_no, raw_path, interface_code, source_key, dimension,
    business_date, market_id, asin, owner, currency, orders, category)
VALUES (9106,1,1,'{}','070','salesAnalysis','asin','2026-12-02','49','asin-a','carol','USD',1,'E');
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9106,'070',1);
UPDATE raw.current_batch SET batch_id = 9106, published_at = '2026-12-02 10:00+00'
 WHERE dataset = 'product_performance' AND source_account = 'acct-s' AND scope_key = 'sales';
SELECT pg_temp.expect_fast('sales pointer re-pointed to a projected batch', 'acct-s', 'sales', true);
DO $$ BEGIN
    IF EXISTS (SELECT FROM mart.reporting_sales_current_candidate
               WHERE source_account = 'acct-s' AND scope_key = 'sales') THEN
        RAISE EXCEPTION 'Candidate did not hide the re-pointed sales scope before the pass';
    END IF;
    IF NOT EXISTS (SELECT FROM sales_reference
                   WHERE source_account = 'acct-s' AND scope_key = 'sales' AND batch_id = 9106) THEN
        RAISE EXCEPTION 'Reference did not serve the already projected re-pointed batch';
    END IF;
    IF NOT EXISTS (SELECT FROM core.reporting_sales_option_current
                   WHERE source_account = 'acct-s' AND scope_key = 'sales' AND part = 'owner' AND value = 'alice') THEN
        RAISE EXCEPTION 'Stale option contributions were replaced before the pass';
    END IF;
    IF (SELECT array_agg(DISTINCT value ORDER BY value) FROM mart.reporting_sales_option_members
        WHERE part = 'owner') IS DISTINCT FROM ARRAY['bob'] THEN
        RAISE EXCEPTION 'Visible owners before the pass are not the remaining contributor';
    END IF;
    IF NOT EXISTS (SELECT FROM core.reporting_current_drift WHERE source_account = 'acct-s' AND scope_key = 'sales') THEN
        RAISE EXCEPTION 'Pre-repair drift did not record the re-pointed sales scope';
    END IF;
END $$;
SELECT pg_temp.expect_scope('sales re-point before repair', 'acct-s', 'sales', 9101, '2026-12-01 10:00+00');
SELECT pg_temp.settle('sales re-point pass');
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM mart.reporting_sales_current_candidate
                   WHERE source_account = 'acct-s' AND scope_key = 'sales' AND batch_id = 9106) THEN
        RAISE EXCEPTION 'Repair did not serve the re-pointed sales batch';
    END IF;
    IF EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE value IN ('alice', '')) THEN
        RAISE EXCEPTION 'Stale option members survived the repair';
    END IF;
    IF NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'owner' AND value = 'carol')
       OR NOT EXISTS (SELECT FROM mart.reporting_sales_option_members WHERE part = 'owner' AND value = 'bob') THEN
        RAISE EXCEPTION 'Repaired owner members are not the current contributions';
    END IF;
    IF (SELECT array_agg(DISTINCT value ORDER BY value) FROM mart.reporting_sales_option_members
        WHERE part = 'category') IS DISTINCT FROM ARRAY['A','B','E'] THEN
        RAISE EXCEPTION 'Repaired category members are not the current contributions';
    END IF;
END $$;
SELECT pg_temp.require_zero('sales re-point settled');

-- Independent 087 dictionary updates neither refresh the scope nor change the stored facts.
SELECT core.reporting_current_refresh('api_087', 'acct-d', 'dict');
DO $$ BEGIN
    IF EXISTS (SELECT FROM core.reporting_current_scope WHERE source_account = 'acct-d' AND scope_key = 'dict') THEN
        RAISE EXCEPTION 'A non-maintained interface acquired a scope row';
    END IF;
    IF NOT EXISTS (SELECT FROM mart.product_categories WHERE source_account = 'acct-d' AND category_code = 'A') THEN
        RAISE EXCEPTION 'The 087 dictionary is not readable';
    END IF;
END $$;
INSERT INTO raw.collection_batch (batch_id, dataset, source_account, scope_key, endpoint, scope, status, finished_at, page_count, row_count)
OVERRIDING SYSTEM VALUE VALUES (9202,'api_087','acct-d','dict','/fixture','{}','published','2026-12-02 08:00+00',1,1);
INSERT INTO raw.api_087_category_page (batch_id, page_no, request_parameters, payload, http_status)
VALUES (9202,1,'{}','{"data":{"rows":[{"value":"Z","name":"Category Z","state":"Active"}]}}',200);
UPDATE raw.current_batch SET batch_id = 9202, published_at = '2026-12-02 10:00+00'
 WHERE dataset = 'api_087' AND source_account = 'acct-d' AND scope_key = 'dict';
SELECT core.reporting_current_refresh('api_087', 'acct-d', 'dict');
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM mart.product_categories WHERE source_account = 'acct-d' AND category_code = 'Z') THEN
        RAISE EXCEPTION 'The independent 087 update did not reach the dictionary view';
    END IF;
    IF EXISTS (SELECT FROM core.reporting_current_scope WHERE source_account = 'acct-d') THEN
        RAISE EXCEPTION 'The 087 update created a current-version scope row';
    END IF;
END $$;
SELECT pg_temp.require_zero('independent 087 update settled');

-- A new pointer without a held scope row is caught by the fast drift and cleared by the pass.
INSERT INTO raw.collection_batch (batch_id, dataset, source_account, scope_key, endpoint, scope, status, finished_at, page_count, row_count)
OVERRIDING SYSTEM VALUE VALUES (9107,'product_performance','acct-n','fresh','/fixture','{}','published','2026-12-03 09:00+00',1,1);
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9107,'070',1);
INSERT INTO raw.current_batch (dataset, source_account, scope_key, batch_id, published_at)
VALUES ('product_performance','acct-n','fresh',9107,'2026-12-03 10:00+00');
SELECT pg_temp.expect_fast('new pointer', 'acct-n', 'fresh', true);
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM core.reporting_current_drift WHERE source_account = 'acct-n' AND scope_key = 'fresh') THEN
        RAISE EXCEPTION 'The full drift did not record the new pointer';
    END IF;
END $$;
SELECT pg_temp.settle('new pointer pass');
SELECT pg_temp.expect_fast('new pointer settled', 'acct-n', 'fresh', false);
SELECT pg_temp.require_zero('new pointer settled');

-- Interrupted chunk: the whole scope replacement rolls back, the retry settles it.
INSERT INTO raw.collection_batch (batch_id, dataset, source_account, scope_key, endpoint, scope, status, finished_at, page_count, row_count)
OVERRIDING SYSTEM VALUE VALUES
 (9010,'sp_campaign','acct-i','chunk','/fixture','{}','published','2026-12-10 09:00+00',1,1),
 (9011,'sp_campaign','acct-i','chunk','/fixture','{}','published','2026-12-11 09:00+00',1,1);
INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES (9010,1,1,'{}','040','SP','campaign','2026-12-10','49','campaign-i','fixture',10);
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9010,'040',1);
INSERT INTO raw.current_batch (dataset, source_account, scope_key, batch_id, published_at)
VALUES ('sp_campaign','acct-i','chunk',9010,'2026-12-10 10:00+00');
SELECT pg_temp.settle('chunk seed pass');
SELECT pg_temp.expect_scope('chunk seed', 'acct-i', 'chunk', 9010, '2026-12-10 10:00+00');
BEGIN;
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9011,'040',1);
INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES (9011,1,1,'{}','040','SP','campaign','2026-12-11','49','campaign-i','fixture',11);
UPDATE raw.current_batch SET batch_id = 9011, published_at = '2026-12-11 10:00+00'
 WHERE dataset = 'sp_campaign' AND source_account = 'acct-i' AND scope_key = 'chunk';
SELECT core.reporting_current_refresh('sp_campaign', 'acct-i', 'chunk');
ROLLBACK;
DO $$ BEGIN
    IF EXISTS (SELECT FROM core.reporting_batch WHERE batch_id = 9011)
       OR (SELECT batch_id FROM raw.current_batch WHERE source_account = 'acct-i' AND scope_key = 'chunk') IS DISTINCT FROM 9010::bigint
       OR (SELECT effective_batch_id FROM core.reporting_current_scope
           WHERE source_account = 'acct-i' AND scope_key = 'chunk') IS DISTINCT FROM 9010::bigint THEN
        RAISE EXCEPTION 'Interrupted refresh committed part of its replacement';
    END IF;
END $$;
SELECT pg_temp.require_zero('interrupted chunk rolled back');
INSERT INTO core.reporting_batch (batch_id, interface_code, row_count) VALUES (9011,'040',1);
INSERT INTO core.reporting_ad_daily (batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind,
    business_date, market_id, campaign_id, currency_source, clicks)
VALUES (9011,1,1,'{}','040','SP','campaign','2026-12-11','49','campaign-i','fixture',11);
UPDATE raw.current_batch SET batch_id = 9011, published_at = '2026-12-11 10:00+00'
 WHERE dataset = 'sp_campaign' AND source_account = 'acct-i' AND scope_key = 'chunk';
SELECT pg_temp.settle('chunk retry pass');
SELECT pg_temp.expect_scope('chunk retry', 'acct-i', 'chunk', 9011, '2026-12-11 10:00+00');
SELECT pg_temp.require_zero('chunk retry settled');

-- Repeat repair writes nothing: scope and fact tuples keep their physical identity.
CREATE TEMP TABLE repeat_facts AS
SELECT ctid AS row_id FROM core.reporting_ad_current WHERE source_account = 'acct-i' AND scope_key = 'chunk';
CREATE TEMP TABLE repeat_scope AS
SELECT ctid AS row_id FROM core.reporting_current_scope WHERE source_account = 'acct-i' AND scope_key = 'chunk';
SELECT core.reporting_current_refresh('sp_campaign', 'acct-i', 'chunk');
SELECT core.reporting_current_refresh('sp_campaign', 'acct-i', 'chunk');
DO $$ BEGIN
    IF EXISTS ((TABLE repeat_facts
                EXCEPT ALL
                SELECT ctid FROM core.reporting_ad_current WHERE source_account = 'acct-i' AND scope_key = 'chunk')
               UNION ALL
               (SELECT ctid FROM core.reporting_ad_current WHERE source_account = 'acct-i' AND scope_key = 'chunk'
                EXCEPT ALL TABLE repeat_facts)) THEN
        RAISE EXCEPTION 'Repeat repair rewrote matching facts';
    END IF;
    IF EXISTS ((TABLE repeat_scope
                EXCEPT ALL
                SELECT ctid FROM core.reporting_current_scope WHERE source_account = 'acct-i' AND scope_key = 'chunk')
               UNION ALL
               (SELECT ctid FROM core.reporting_current_scope WHERE source_account = 'acct-i' AND scope_key = 'chunk'
                EXCEPT ALL TABLE repeat_scope)) THEN
        RAISE EXCEPTION 'Repeat repair rewrote the matching scope row';
    END IF;
END $$;
SELECT pg_temp.require_zero('repeat repair settled');

-- Cutover: both public views switch together and keep names, order, types, owners, grants and dependants.
SELECT pg_temp.require_zero('pre-switch settled');
DO $$ BEGIN
    IF NOT pg_temp.same_shape('ad_reference', 'mart.reporting_ad_daily')
       OR NOT pg_temp.same_shape('sales_reference', 'mart.reporting_sales_daily') THEN
        RAISE EXCEPTION 'Public views do not reproduce the original shapes before the switch';
    END IF;
END $$;
\ir ../migrations/0043_reporting_current_switch.sql
DO $$ BEGIN
    IF pg_get_viewdef('mart.reporting_ad_daily'::regclass) NOT LIKE '%reporting_ad_current_candidate%'
       OR pg_get_viewdef('mart.reporting_sales_daily'::regclass) NOT LIKE '%reporting_sales_current_candidate%' THEN
        RAISE EXCEPTION 'Switch did not replace both public view definitions';
    END IF;
    IF NOT pg_temp.same_shape('ad_reference', 'mart.reporting_ad_daily')
       OR NOT pg_temp.same_shape('sales_reference', 'mart.reporting_sales_daily') THEN
        RAISE EXCEPTION 'Switch changed column order or types';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class c JOIN saved_owner o USING (relname)
               WHERE c.oid IN ('mart.reporting_ad_daily'::regclass, 'mart.reporting_sales_daily'::regclass)
                 AND c.relowner <> o.relowner) THEN
        RAISE EXCEPTION 'Switch changed a public view owner';
    END IF;
    IF NOT has_table_privilege('yfn_reader', 'mart.reporting_ad_daily', 'SELECT')
       OR NOT has_table_privilege('yfn_reader', 'mart.reporting_sales_daily', 'SELECT')
       OR NOT has_table_privilege('yfn_collector', 'mart.reporting_ad_daily', 'SELECT')
       OR NOT has_table_privilege('yfn_collector', 'mart.reporting_sales_daily', 'SELECT') THEN
        RAISE EXCEPTION 'Switch dropped a reader or collector grant';
    END IF;
    PERFORM count(*) FROM mart.reporting_ad_details;
    IF EXISTS ((TABLE saved_version EXCEPT ALL TABLE core.schema_version)
               UNION ALL (TABLE core.schema_version EXCEPT ALL TABLE saved_version)) THEN
        RAISE EXCEPTION 'Switch changed the schema version row';
    END IF;
END $$;
SET ROLE yfn_reader;
SELECT count(*) AS dependent_ad_rows FROM mart.reporting_ad_details;
SELECT count(*) AS switched_ad_rows FROM mart.reporting_ad_daily;
SELECT count(*) AS switched_sales_rows FROM mart.reporting_sales_daily;
RESET ROLE;
SELECT pg_temp.require_zero('switch settled');

-- Rolling back restores the original definitions, grants and dependent reads.
\ir ../rollbacks/0043_down_reporting_current.sql
DO $$ BEGIN
    IF pg_get_viewdef('mart.reporting_ad_daily'::regclass) LIKE '%reporting_ad_current_candidate%'
       OR pg_get_viewdef('mart.reporting_sales_daily'::regclass) LIKE '%reporting_sales_current_candidate%' THEN
        RAISE EXCEPTION 'Rollback left a public view on the candidate';
    END IF;
    IF regexp_replace(pg_get_viewdef('mart.reporting_ad_daily'::regclass), '\s+', ' ', 'g')
       <> (SELECT regexp_replace(definition, '\s+', ' ', 'g') FROM saved_definition
            WHERE view_name = 'mart.reporting_ad_daily')
       OR regexp_replace(pg_get_viewdef('mart.reporting_sales_daily'::regclass), '\s+', ' ', 'g')
       <> (SELECT regexp_replace(definition, '\s+', ' ', 'g') FROM saved_definition
            WHERE view_name = 'mart.reporting_sales_daily') THEN
        RAISE EXCEPTION 'Rollback did not restore the original view definitions';
    END IF;
    IF NOT pg_temp.same_shape('ad_reference', 'mart.reporting_ad_daily')
       OR NOT pg_temp.same_shape('sales_reference', 'mart.reporting_sales_daily') THEN
        RAISE EXCEPTION 'Rollback changed column order or types';
    END IF;
    IF NOT has_table_privilege('yfn_reader', 'mart.reporting_ad_daily', 'SELECT')
       OR NOT has_table_privilege('yfn_collector', 'mart.reporting_sales_daily', 'SELECT') THEN
        RAISE EXCEPTION 'Rollback dropped a reader or collector grant';
    END IF;
    PERFORM count(*) FROM mart.reporting_ad_details;
END $$;
SELECT pg_temp.require_zero('rollback settled');

-- The rehearsal ends on the serving definition.
\ir ../migrations/0043_reporting_current_switch.sql
SELECT pg_temp.require_zero('switch re-applied');
