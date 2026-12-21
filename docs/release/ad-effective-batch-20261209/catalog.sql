WITH wanted(name) AS (VALUES ('core.reporting_ad_effective_batch'),('core.reporting_ad_expected_batch'),('mart.reporting_ad_daily_v2'),('mart.reporting_ad_effective_drift')),
fns(name) AS (VALUES ('core.reporting_ad_effective_refresh(text,text,text)'),('core.reporting_ad_effective_scope_event()'),('core.reporting_ad_effective_projection_event()'),('core.reporting_ad_effective_rebuild()'),('core.reporting_ad_effective_truncate_event()')),
triggers AS (SELECT tgrelid::regclass::text AS rel,tgname,tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('raw.current_batch'::regclass,'core.reporting_batch'::regclass,'raw.collection_batch'::regclass)),
job AS (SELECT hashtextextended('yfn-reporting-project',0) AS key)
SELECT json_build_object(
 'db',current_database(),'ro',current_setting('transaction_read_only'),'pg',current_setting('server_version_num'),'schema',(SELECT max(version) FROM core.schema_version),
 'db_oid',(SELECT oid FROM pg_database WHERE datname=current_database()),'cluster',(SELECT system_identifier::text FROM pg_control_system()),
 'server_start',extract(epoch FROM pg_postmaster_start_time()),'shanghai',now() AT TIME ZONE 'Asia/Shanghai','epoch',extract(epoch FROM clock_timestamp()),
 'public_sha',encode(sha256(convert_to(pg_get_viewdef('mart.reporting_ad_daily'::regclass,false),'UTF8')),'hex'),
 'scope_index',to_regclass('raw.collection_batch_published_scope') IS NOT NULL,'details',to_regclass('mart.reporting_ad_details') IS NOT NULL,
 'objects',(SELECT count(*) FROM wanted WHERE to_regclass(name) IS NOT NULL),
 'functions',(SELECT count(*) FROM fns WHERE to_regprocedure(name) IS NOT NULL),
 'security',(SELECT count(*) FROM fns JOIN pg_proc p ON p.oid=to_regprocedure(name) WHERE p.prosecdef AND pg_get_userbyid(p.proowner)='yfn_admin' AND 'search_path=pg_catalog, pg_temp'=ANY(p.proconfig) AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),
 'trigger_list',coalesce((SELECT json_agg(rel||'.'||tgname||':'||tgenabled::text ORDER BY rel,tgname) FROM triggers),'[]'::json),
 'index',(SELECT json_build_object('def',pg_get_indexdef(i.indexrelid),'ready',indisready,'valid',indisvalid,'live',indislive) FROM pg_index i WHERE i.indexrelid=to_regclass('core.reporting_ad_fact_market_index')),
 'index_name_taken',to_regclass('core.reporting_ad_fact_market_index') IS NOT NULL,
 'project_lock',EXISTS(SELECT FROM pg_locks,job WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND objsubid=1 AND classid::bigint=((key >> 32) & 4294967295) AND objid::bigint=(key & 4294967295)),
 'writer_locks',(SELECT count(*) FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND relation IN ('raw.collection_batch'::regclass,'raw.current_batch'::regclass,'core.reporting_batch'::regclass) AND mode NOT IN ('AccessShareLock','RowShareLock') AND pid<>pg_backend_pid()),
 'roles',(SELECT json_object_agg(name,has_table_privilege(name,'mart.reporting_ad_daily','SELECT')) FROM unnest(ARRAY['yfn_reader','yfn_collector','yfn_data_viewer','hermes_reader']) name));
