'use strict';
// FBA aging activation only. Each remote mode requires its own prior local TXT and inspected receipt.
const fs = require('node:fs'), path = require('node:path');
const { root, ssh } = require('../../server-workbench/run.cjs');
const dir = path.join(root, 'tmp/inventory-aging-activation');
const migrationPath = path.join(root, 'database/migrations/0030_fba_inventory_aging.sql');
const added = ['purchase_cost','first_leg_cost','age_0_30','age_31_60','age_61_90','age_91_180','age_over_180'];
const sqlList = added.map(x => `'${x}'`).join(',');
function requireOk(ok, code) { if (!ok) throw Error(code); }
function save(name, value) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2)); }
function load(name) { return JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8')); }
function sql(text) { return ssh("set -eu\nsudo -n docker exec -i yfn-postgres psql -X -A -t -v ON_ERROR_STOP=1 -U yfn_admin -d yfn_data <<'YFN_AGING_SQL'\n" + text + '\nYFN_AGING_SQL\n'); }
function jsonRows(text) { return text.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line)); }
const presenceSql = `BEGIN READ ONLY;
SET LOCAL statement_timeout='30s';
SELECT json_build_object('database',current_database(),'role',current_user,
 'version',current_setting('server_version'),'postmasterStartedAt',pg_postmaster_start_time(),
 'ageView',to_regclass('core.fba_inventory_age_fields')::text,
 'addedColumns',(SELECT count(*) FROM information_schema.columns WHERE table_schema='mart' AND table_name='fba_inventory_current' AND column_name IN (${sqlList})),
 'columns',(SELECT json_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='mart' AND table_name='fba_inventory_current'),
 'originalViewDefinition',pg_get_viewdef('mart.fba_inventory_current'::regclass,true),
 'fbaRows',(SELECT count(*) FROM mart.fba_inventory_current),
 'readerSelect',has_table_privilege('yfn_reader','mart.fba_inventory_current','SELECT'));
ROLLBACK;`;
function sum(expression) { return `CASE WHEN count(*) FILTER(WHERE (${expression}) IS NULL)>0 THEN NULL ELSE coalesce(sum(${expression}),0) END::text`; }
function aggregate(shop, region) {
 const seller = shop === 'AZ01' ? "'A1JWOUE79MEWHZ'" : "'A1JWOUE79MEWHZ','AH9EW5IVXV3GY'";
 const selling='available+reserved', transit='inbound+erp_awaiting_out+erp_awaiting_shipment', total=`${selling}+${transit}+unsellable`, cost='purchase_cost+first_leg_cost', over90='age_91_180+age_over_180';
 const money = q => `CASE WHEN (${q})=0 THEN 0 ELSE (${q})*(${cost}) END`;
 const sku = q => `CASE WHEN count(*) FILTER(WHERE (${q}) IS NULL OR ((${q})>0 AND sku IS NULL))>0 THEN NULL ELSE count(DISTINCT (source_account,sku)) FILTER(WHERE (${q})>0) END`;
 return `WITH f AS (SELECT f.* FROM mart.fba_inventory_current f WHERE f.source_account='jijia-main' AND f.warehouse_type='FBA'
 AND ('${region}'='all' OR f.region='${region}') AND EXISTS(SELECT 1 FROM mart.shops s WHERE s.source_account=f.source_account AND s.warehouse_id=f.warehouse_id AND s.seller_id IN (${seller})))
 SELECT json_build_object('scope','${shop}/${region}','rowCount',count(*),'uniqueSourceRows',count(DISTINCT(batch_id,page_no,ordinal)),
 'inventoryValue',${sum(money(total))},'sellingValue',${sum(money(selling))},'transitValue',${sum(money(transit))},
 'sellingQuantity',${sum(selling)},'over90Quantity',${sum(over90)},'over180Quantity',${sum('age_over_180')},
 'over90SkuCount',${sku(over90)},'over180SkuCount',${sku('age_over_180')},
 'buckets',json_build_array(${added.slice(2).map(c => sum(c)).join(',')}),
 'ageBalanceMismatchRows',count(*) FILTER(WHERE age_0_30+age_31_60+age_61_90+age_91_180+age_over_180<>available+reserved)) FROM f;`;
}
function main() {
 const mode=process.argv[2], at=new Date().toISOString();
 if(mode==='preflight') {
  requireOk(!fs.existsSync(path.join(dir,'01-db-preflight.json')),'PREFLIGHT_ALREADY_RECORDED');
  const result=jsonRows(sql(presenceSql))[0];
  requireOk(result.database==='yfn_data' && result.role==='yfn_admin' && result.readerSelect,'TARGET_OR_ACCESS_MISMATCH');
  requireOk(result.ageView===null && result.addedColumns===0,'MIGRATION_NOT_ABSENT_INSPECT_BEFORE_APPLY');
  const migration=fs.readFileSync(migrationPath,'utf8');
  save('01-db-preflight',{at,ok:true,...result,migration});
  console.log(JSON.stringify({ok:true,database:result.database,role:result.role,migration:'absent',fbaRows:result.fbaRows,originalColumns:result.columns.length}));
 } else if(mode==='state') {
  const result=jsonRows(sql(presenceSql))[0];
  save('03-db-state',{at,...result});
  console.log(JSON.stringify({database:result.database,role:result.role,ageView:result.ageView,addedColumns:result.addedColumns,fbaRows:result.fbaRows}));
 } else if(mode==='apply' || mode==='apply-corrected') {
  const before=load('01-db-preflight'), migration=fs.readFileSync(migrationPath,'utf8');
  requireOk(before.ok && migration===before.migration,'MIGRATION_CHANGED_OR_PREFLIGHT_INVALID');
  const attempt=mode==='apply'?'02-db-apply-started':'04-db-apply-corrected-started';
  requireOk(!fs.existsSync(path.join(dir,attempt+'.json')),'APPLY_ALREADY_ATTEMPTED_READ_STATE_FIRST');
  if(mode==='apply-corrected') {
   const state=load('03-db-state');
   requireOk(state.database==='yfn_data' && state.role==='yfn_admin' && state.ageView===null && state.addedColumns===0,'CORRECTED_APPLY_REQUIRES_CONFIRMED_ABSENCE');
  }
  const guard=`SET LOCAL statement_timeout='45s';
DO $$ BEGIN
 IF current_database()<>'yfn_data' OR current_user<>'yfn_admin' THEN RAISE EXCEPTION 'TARGET_CHANGED'; END IF;
 IF to_regclass('core.fba_inventory_age_fields') IS NOT NULL THEN RAISE EXCEPTION 'AGING_ALREADY_PRESENT'; END IF;
END $$;`;
  save(attempt,{at,writeAttempted:true});
  const output=sql(migration.replace('BEGIN;', () => 'BEGIN;\n'+guard)+"\nSELECT 'MIGRATION_0030_COMMITTED';\n");
  requireOk(output.includes('MIGRATION_0030_COMMITTED'),'COMMIT_UNKNOWN_READ_STATE_FIRST');
  save('02-db-applied',{at,ok:true,commitConfirmed:true,migration:'0030',businessRowsWritten:0});
  console.log('MIGRATION_0030_COMMITTED');
 } else if(mode==='verify') {
  const before=load('01-db-preflight');
  const query=`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='45s';
SELECT json_build_object('kind','shape','database',current_database(),'postmasterStartedAt',pg_postmaster_start_time(),
 'columns',(SELECT json_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='mart' AND table_name='fba_inventory_current'),
 'oldFieldMismatchRows',(SELECT count(*) FROM mart.fba_inventory_current f JOIN core.fba_inventory_current c USING(batch_id,page_no,ordinal)
 LEFT JOIN mart.product_categories cat ON cat.source_account=c.source_account AND cat.category_code=c.category_code
 WHERE (to_jsonb(f)-ARRAY[${sqlList}]) IS DISTINCT FROM (to_jsonb(c)||jsonb_build_object('category_name',cat.category_name,'category_state',cat.state,'category_matched',cat.category_code IS NOT NULL))));
SET LOCAL ROLE yfn_reader;
${aggregate('all','all')}
${aggregate('AZ01','UK')}
ROLLBACK;`;
  const results=jsonRows(sql(query)), shape=results[0];
  requireOk(shape.database==='yfn_data' && shape.postmasterStartedAt===before.postmasterStartedAt,'DATABASE_IDENTITY_CHANGED');
  requireOk(JSON.stringify(shape.columns)===JSON.stringify([...before.columns,...added]),'COLUMN_APPEND_MISMATCH');
  requireOk(shape.oldFieldMismatchRows===0 && results.slice(1).every(r=>r.rowCount===r.uniqueSourceRows),'FACT_MULTIPLICATION_OR_OLD_FIELD_CHANGE');
  save('03-db-verified',{at,ok:true,results});
  console.log(JSON.stringify({ok:true,columns:shape.columns.length,oldFieldMismatchRows:shape.oldFieldMismatchRows,scopes:results.slice(1),databaseNotRestarted:true}));
 } else throw Error('UNKNOWN_DB_STEP');
}
try { main(); } catch(error) { console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'AGING_DB_STEP_FAILED_DETAILS_REDACTED'); process.exitCode=1; }
