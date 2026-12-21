-- Run with psql as yfn_admin on the empty local PG17 rehearsal database after 0036.
\set ON_ERROR_STOP on
\timing on
DO $$ BEGIN
    IF current_database() <> 'ad_batch_rehearsal' OR inet_server_addr() <> inet '127.0.0.1'
        OR current_setting('server_version_num')::int / 10000 <> 17 THEN
        RAISE EXCEPTION 'Requires a disposable loopback PG17 ad_batch_rehearsal database';
    END IF;
END $$;

-- Keep an independent 0036 reference after the public view is replaced.
SELECT 'CREATE TEMP VIEW ad_reference AS ' || pg_get_viewdef('mart.reporting_ad_daily'::regclass) \gexec
CREATE TEMP TABLE saved_version AS SELECT * FROM core.schema_version;
CREATE FUNCTION pg_temp.check_result(label text, actual_view regclass) RETURNS text LANGUAGE plpgsql AS $$
DECLARE old_only bigint; actual_only bigint;
BEGIN
    EXECUTE format('SELECT (SELECT count(*) FROM (TABLE pg_temp.ad_reference EXCEPT ALL TABLE %1$s) missing),
        (SELECT count(*) FROM (TABLE %1$s EXCEPT ALL TABLE pg_temp.ad_reference) extra)', actual_view)
        INTO old_only, actual_only;
    RAISE NOTICE '% %: old_only=%, actual_only=%', label, actual_view, old_only, actual_only;
    IF old_only <> 0 OR actual_only <> 0 THEN RAISE EXCEPTION '%: full rows differ for %', label, actual_view; END IF;
    IF EXISTS ((TABLE saved_version EXCEPT ALL TABLE core.schema_version)
        UNION ALL (TABLE core.schema_version EXCEPT ALL TABLE saved_version)) THEN
        RAISE EXCEPTION '%: schema version changed', label;
    END IF;
    PERFORM 1 FROM mart.reporting_ad_details LIMIT 1;
    RETURN label;
END $$;
CREATE FUNCTION pg_temp.check_map(label text, expected_batch bigint) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.check_result(label, 'mart.reporting_ad_daily_v2');
    PERFORM pg_temp.check_result(label, 'mart.reporting_ad_daily');
    RAISE NOTICE '%: drift=%', label, (SELECT drift_count FROM mart.reporting_ad_effective_drift);
    IF (SELECT drift_count FROM mart.reporting_ad_effective_drift) <> 0 THEN
        RAISE EXCEPTION '%: drift', label;
    END IF;
    IF (SELECT batch_id FROM core.reporting_ad_effective_batch WHERE dataset='sp_campaign'
        AND source_account='rehearsal' AND scope_key='scope') IS DISTINCT FROM expected_batch THEN
        RAISE EXCEPTION '%: unexpected batch', label;
    END IF;
    RETURN label;
END $$;

INSERT INTO raw.collection_batch (batch_id,dataset,source_account,scope_key,endpoint,scope,status,finished_at)
OVERRIDING SYSTEM VALUE SELECT id,'sp_campaign','rehearsal','scope','/fixture','{}','published',
    CASE WHEN id <> 701 THEN '2026-12-01'::timestamptz + id * interval '1 minute' END
FROM generate_series(701,704) AS s(id);
INSERT INTO core.reporting_ad_daily (batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
    business_date,market_id,campaign_id,currency_source,clicks)
SELECT id,1,1,'{}','040','SP','campaign',date '2026-12-01','49','fixture','fixture',id
FROM generate_series(701,704) AS s(id);
INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES (701,'040',1);
INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('sp_campaign','rehearsal','scope',701);
\ir ../migrations/0037_reporting_ad_effective_batch_table.sql
SELECT pg_temp.check_map('initial rebuild',701);
DO $$ BEGIN
    IF has_table_privilege('yfn_collector','core.reporting_ad_effective_batch','SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege('yfn_collector','core.reporting_ad_effective_rebuild()','EXECUTE')
       OR NOT has_table_privilege('yfn_reader','mart.reporting_ad_daily_v2','SELECT') THEN
        RAISE EXCEPTION 'Unexpected map, view or function grants';
    END IF;
END $$;
-- Bootstrap schema usage normally provisioned alongside the Qinglong role.
GRANT USAGE ON SCHEMA raw,core TO yfn_collector;
SET ROLE yfn_collector;
UPDATE raw.current_batch SET batch_id=702,published_at='2026-12-02' WHERE batch_id=701;
RESET ROLE;
SELECT pg_temp.check_map('new publish, fallback with null finished_at',701);
SET ROLE yfn_collector;
INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES (702,'040',1);
RESET ROLE;
SELECT pg_temp.check_map('projection arrives',702);
UPDATE raw.current_batch SET batch_id=703 WHERE batch_id=702;
INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES (703,'040',0);
SELECT pg_temp.check_map('empty projection',702);
DELETE FROM raw.current_batch WHERE batch_id=703;
SELECT pg_temp.check_map('delete pointer',NULL);
INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('sp_campaign','rehearsal','scope',703);
SELECT pg_temp.check_map('restore pointer',702);
UPDATE raw.collection_batch SET status='failed' WHERE batch_id=702;
SELECT pg_temp.check_map('retire historical published batch',701);
BEGIN;
-- 703 still points at a zero-row projection. Only the historical source status changes.
UPDATE raw.collection_batch SET status='published' WHERE batch_id=702;
SELECT (SELECT count(*) FROM (TABLE pg_temp.ad_reference EXCEPT ALL TABLE mart.reporting_ad_daily_v2) s) AS old_only,
       (SELECT count(*) FROM (TABLE mart.reporting_ad_daily_v2 EXCEPT ALL TABLE pg_temp.ad_reference) s) AS v2_only,
       drift_count FROM mart.reporting_ad_effective_drift;
SELECT pg_temp.check_map('republish projected historical batch while current is empty',702);

-- Both the losing and gaining scope have a current pointer with no usable projection.
INSERT INTO raw.collection_batch (batch_id,dataset,source_account,scope_key,endpoint,scope,status)
OVERRIDING SYSTEM VALUE VALUES (705,'sp_campaign','second-account','other','/fixture','{}','published');
INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('sp_campaign','second-account','other',705);
UPDATE raw.collection_batch SET source_account='second-account',scope_key='other' WHERE batch_id=702;
SELECT pg_temp.check_map('move published fallback between scopes',701);
DO $$ BEGIN
    IF (SELECT batch_id FROM core.reporting_ad_effective_batch WHERE dataset='sp_campaign'
        AND source_account='second-account' AND scope_key='other') IS DISTINCT FROM 702::bigint THEN
        RAISE EXCEPTION 'Destination scope did not acquire the moved fallback';
    END IF;
END $$;
UPDATE core.reporting_batch SET batch_id=704 WHERE batch_id=702;
SELECT pg_temp.check_map('projection key moves from destination scope back to original scope',704);
ROLLBACK;
DELETE FROM core.reporting_batch WHERE batch_id=701;
SELECT pg_temp.check_map('no eligible projection',NULL);
INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES (701,'040',1);
SELECT pg_temp.check_map('historical projection restored',701);
INSERT INTO raw.collection_batch (batch_id,dataset,source_account,scope_key,endpoint,scope,status)
OVERRIDING SYSTEM VALUE VALUES (710,'shops','rehearsal','base','/fixture','{}','published');
INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('shops','rehearsal','base',710);
INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES (710,'009',1);
SELECT pg_temp.check_map('non-ad publication and projection ignored',701);
BEGIN;
TRUNCATE raw.current_batch;
SELECT pg_temp.check_map('truncate pointers',NULL);
ROLLBACK;
BEGIN;
TRUNCATE core.reporting_batch;
SELECT pg_temp.check_map('truncate projections',NULL);
ROLLBACK;
BEGIN;
TRUNCATE raw.collection_batch CASCADE;
SELECT pg_temp.check_map('truncate sources',NULL);
ROLLBACK;

-- Separate libpq sessions; observe an actual lock wait before committing the projector.
CREATE EXTENSION dblink;
SELECT format('host=127.0.0.1 port=%s dbname=%s user=%s connect_timeout=5',
    inet_server_port(), current_database(), current_user) AS local_conn \gset
SELECT dblink_connect('projector', :'local_conn');
SELECT dblink_connect('publisher', :'local_conn' || ' application_name=ad_rehearsal_publisher');
SELECT dblink_exec('publisher','SET statement_timeout = ''15s''');
SELECT dblink_exec('projector','BEGIN');
SELECT dblink_exec('projector','UPDATE core.reporting_batch SET row_count=1 WHERE batch_id=703');
SELECT dblink_send_query('publisher','UPDATE raw.current_batch SET batch_id=704 WHERE batch_id=703 RETURNING batch_id');
DO $$ DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
BEGIN
    WHILE NOT EXISTS (SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
        WHERE a.application_name='ad_rehearsal_publisher' AND l.locktype='advisory' AND NOT l.granted) LOOP
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'No concurrent advisory lock wait observed'; END IF;
        PERFORM pg_sleep(0.01);
    END LOOP;
END $$;
SELECT pg_temp.check_map('read during uncommitted projection and publication',701);
SELECT dblink_exec('projector','COMMIT');
SELECT * FROM dblink_get_result('publisher') AS published(batch_id bigint);
SELECT dblink_disconnect('projector'), dblink_disconnect('publisher');
SELECT pg_temp.check_map('publisher saw committed projection, no deadlock',703);

-- Project and publish the same pointer with the collector role and Qinglong's transaction order.
GRANT SELECT,INSERT,UPDATE ON raw.collection_batch TO yfn_collector;
INSERT INTO raw.collection_batch(batch_id,dataset,source_account,scope_key,endpoint,scope,status)
OVERRIDING SYSTEM VALUE VALUES (711,'sp_campaign','rehearsal','writer','/fixture','{}','published');
INSERT INTO raw.api_040_adsspcampaigns_query(batch_id,page_no,request_parameters,payload,http_status)
VALUES (711,1,'{}','{"clicks":17}',200);
INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('sp_campaign','rehearsal','writer',711);
SELECT dblink_connect('projector', :'local_conn' || ' application_name=ad_order_projector');
SELECT dblink_connect('publisher', :'local_conn' || ' application_name=ad_order_publisher');
SELECT dblink_exec('projector','SET ROLE yfn_collector'), dblink_exec('publisher','SET ROLE yfn_collector');
SELECT dblink_exec('projector','SET statement_timeout = ''15s'''), dblink_exec('publisher','SET statement_timeout = ''15s''');
SELECT dblink_exec('projector','BEGIN');
SELECT * FROM dblink('projector','SELECT scope_key FROM raw.current_batch WHERE batch_id=711 FOR SHARE') AS p(scope_key text);
SELECT * FROM dblink('projector','SELECT EXISTS(SELECT FROM core.reporting_batch WHERE batch_id=711)') AS m(already_projected boolean);
SELECT dblink_send_query('publisher',$sql$
DO $pub$ BEGIN
    INSERT INTO raw.collection_batch(batch_id,dataset,source_account,scope_key,endpoint,scope)
    OVERRIDING SYSTEM VALUE VALUES (712,'sp_campaign','rehearsal','writer','/fixture','{}');
    INSERT INTO raw.api_040_adsspcampaigns_query(batch_id,page_no,request_parameters,payload,http_status)
    VALUES (712,1,'{}','{}',200);
    PERFORM batch_id FROM raw.current_batch WHERE (dataset,source_account,scope_key)=('sp_campaign','rehearsal','writer') FOR UPDATE;
    UPDATE raw.collection_batch SET status='published',finished_at=now(),page_count=1,row_count=0 WHERE batch_id=712;
    INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES ('sp_campaign','rehearsal','writer',712)
    ON CONFLICT (dataset,source_account,scope_key) DO UPDATE SET batch_id=excluded.batch_id,published_at=now();
    DELETE FROM raw.api_040_adsspcampaigns_query WHERE batch_id=711;
END $pub$;$sql$);
DO $$ DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds'; BEGIN
    WHILE NOT EXISTS (SELECT FROM pg_stat_activity p JOIN pg_stat_activity b ON b.pid=ANY(pg_blocking_pids(p.pid))
        WHERE p.application_name='ad_order_publisher' AND b.application_name='ad_order_projector') LOOP
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'Missing publisher/projector pointer wait'; END IF;
        PERFORM pg_sleep(0.01);
    END LOOP;
    RAISE NOTICE 'collector publication FOR UPDATE blocked on projector FOR SHARE';
END $$;
SELECT dblink_exec('projector',$sql$
    INSERT INTO core.reporting_ad_daily(batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
        business_date,market_id,campaign_id,currency_source,clicks)
    SELECT batch_id,page_no,1,'{}','040','SP','campaign',date '2026-12-01','49','writer','fixture',(payload->>'clicks')::int
    FROM raw.api_040_adsspcampaigns_query WHERE batch_id=711$sql$);
SELECT dblink_exec('projector', 'INSERT INTO core.reporting_batch(batch_id,interface_code,row_count,warnings) VALUES(711,''040'',1,''{}'')');
SELECT pg_temp.check_map('collector writers before projector commit',703);
SELECT dblink_exec('projector','COMMIT');
SELECT * FROM dblink_get_result('publisher') AS published(command_status text);
SELECT dblink_disconnect('projector'), dblink_disconnect('publisher');
DO $$ BEGIN
    IF (SELECT batch_id FROM raw.current_batch WHERE scope_key='writer') IS DISTINCT FROM 712::bigint
       OR NOT EXISTS (SELECT FROM mart.reporting_ad_daily_v2 WHERE scope_key='writer' AND batch_id=711 AND clicks=17)
       OR EXISTS (SELECT FROM raw.api_040_adsspcampaigns_query WHERE batch_id=711) THEN
        RAISE EXCEPTION 'Unexpected collector publication, fallback fact, or retained page';
    END IF;
END $$;
SELECT pg_temp.check_map('collector writers committed: pointer 712, projected fallback 711',703);

\ir ../migrations/0038_reporting_ad_fact_market_index.sql
SELECT pg_temp.check_map('concurrent index',703);
\ir ../migrations/0039_reporting_ad_daily_switch.sql
SELECT pg_temp.check_map('switch',703);
\ir ../rollbacks/0039_down_setwise.sql
SELECT pg_temp.check_map('setwise rollback',703);
\ir ../migrations/0039_reporting_ad_daily_switch.sql
SELECT pg_temp.check_map('switch after setwise rollback',703);
\ir ../rollbacks/0039_down_0036.sql
SELECT pg_temp.check_map('0036 rollback',703);
\ir ../rollbacks/0037_down.sql
SELECT pg_temp.check_result('remove derived table and triggers','mart.reporting_ad_daily');
\ir ../migrations/0037_reporting_ad_effective_batch_table.sql
SELECT pg_temp.check_map('rebuild after rollback',703);
\ir ../migrations/0038_reporting_ad_fact_market_index.sql
SELECT pg_temp.check_map('reapply index',703);
\ir ../migrations/0039_reporting_ad_daily_switch.sql
SELECT pg_temp.check_map('reapply switch',703);
