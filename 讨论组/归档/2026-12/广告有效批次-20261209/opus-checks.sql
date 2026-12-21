-- @@ catalog ad datasets (uniqueness)
SELECT interface_code, dataset FROM raw.interface_catalog WHERE interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') ORDER BY 1
-- @@ dataset multiplicity in catalog
SELECT dataset, count(*) FROM raw.interface_catalog GROUP BY dataset HAVING count(*)>1
-- @@ ad pointers / effective counts
SELECT count(*) AS pointers, count(r.batch_id) FILTER (WHERE r.row_count>0) AS current_projected FROM raw.current_batch p JOIN raw.interface_catalog c ON c.dataset=p.dataset LEFT JOIN core.reporting_batch r ON r.batch_id=p.batch_id WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053')
-- @@ owners
SELECT n.nspname, c.relname, pg_get_userbyid(c.relowner) owner, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (('raw','current_batch'),('core','reporting_batch'),('raw','collection_batch'),('core','reporting_ad_daily'),('mart','reporting_ad_daily'),('raw','interface_catalog'))
-- @@ existing triggers
SELECT tgrelid::regclass, tgname, tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('raw.current_batch'::regclass,'core.reporting_batch'::regclass,'raw.collection_batch'::regclass,'core.reporting_ad_daily'::regclass)
-- @@ grants
SELECT table_schema, table_name, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants WHERE (table_schema,table_name) IN (('raw','current_batch'),('core','reporting_batch'),('raw','collection_batch'),('mart','reporting_ad_daily')) GROUP BY 1,2,3 ORDER BY 1,2,3
-- @@ indexes on pointer tables
SELECT indexrelid::regclass, indrelid::regclass, pg_get_indexdef(indexrelid) FROM pg_index WHERE indrelid IN ('raw.current_batch'::regclass,'core.reporting_batch'::regclass,'core.reporting_ad_daily'::regclass)
-- @@ dependent views on mart.reporting_ad_daily
SELECT DISTINCT dv.relnamespace::regnamespace, dv.relname FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid JOIN pg_class dv ON dv.oid=r.ev_class WHERE d.refobjid='mart.reporting_ad_daily'::regclass AND dv.oid<>'mart.reporting_ad_daily'::regclass
-- @@ ad batches per day by hour (Qinglong publish hours, last 7 days, Asia/Shanghai)
SELECT extract(hour FROM b.finished_at AT TIME ZONE 'Asia/Shanghai')::int h, count(*) FROM raw.collection_batch b JOIN raw.interface_catalog c ON c.dataset=b.dataset WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') AND b.status='published' AND b.finished_at > now()-interval '7 days' GROUP BY 1 ORDER BY 1
-- @@ projection hours (reporting_batch created?) 
SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='core' AND table_name='reporting_batch'
-- @@ status values ever leaving published? sizes
SELECT status, count(*) FROM raw.collection_batch GROUP BY 1
