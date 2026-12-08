'use strict';
// Sales-personnel activation only. Remote effects: migration 0033; no application publication or service operation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, pgIdentifier } = require('../performance-goals/remote.cjs');
const directory = path.join(root, 'tmp/sales-personnel-activation');
const migrationPath = path.join(root, 'database/migrations/0033_sales_personnel.sql');
const objects = ['ops.sales_personnel_settings', 'raw.sales_personnel_import', 'core.sales_personnel_row',
  'mart.sales_personnel_row', 'ops.sales_personnel_audit', 'core.sales_personnel_month_group',
  'ops.sales_personnel_audit_audit_id_seq'];
const values = objects.map(x => `('${x}')`).join(',');
const presenceSql = `BEGIN READ ONLY;
SET LOCAL statement_timeout='20s';
SELECT json_build_object('database',current_database(),'role',current_user,
 'schemaVersion',(SELECT max(version) FROM core.schema_version),'startedAt',pg_postmaster_start_time(),
 'objects',(SELECT json_object_agg(name,to_regclass(name) IS NOT NULL) FROM (VALUES ${values}) x(name)),
 'roles',(SELECT json_agg(rolname ORDER BY rolname) FROM pg_roles WHERE rolname IN ('yfn_ops_app','yfn_reader','yfn_collector')),
 'defaultPrivileges',(SELECT coalesce(json_agg(json_build_object('schema',n.nspname,'type',d.defaclobjtype,'acl',d.defaclacl::text)),'[]'::json)
  FROM pg_default_acl d JOIN pg_roles r ON r.oid=d.defaclrole LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
  WHERE r.rolname=current_user AND (n.nspname IN ('ops','raw','core','mart') OR d.defaclnamespace=0)))::text;
ROLLBACK;`;
function save(name, value) {
  fs.mkdirSync(directory, {recursive:true});
  fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2));
}
function read(name) { return JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')); }
function assert(value, code) { if (!value) throw new Error(code); }
function parsed(helper, sql) {
  return helper.sql(sql).split(/\r?\n/).filter(x => x.startsWith('{')).map(x => JSON.parse(x));
}
function presence(helper) {
  const rows = parsed(helper, presenceSql);
  assert(rows.length === 1, 'PRESENCE_RESPONSE_INVALID');
  const p = rows[0];
  assert(p.database === 'yfn_data' && p.role === 'yfn_admin', 'DATABASE_IDENTITY_CHANGED');
  assert(p.roles.includes('yfn_ops_app') && p.roles.includes('yfn_reader'), 'REQUIRED_ROLE_MISSING');
  return p;
}
function signature() { return crypto.createHash('sha256').update(fs.readFileSync(migrationPath)).digest('hex'); }
function run(step) {
  const helper = guarded();
  if (step === 'preflight') {
    assert(!fs.existsSync(path.join(directory, '01-preflight.json')), 'PREFLIGHT_ALREADY_RECORDED');
    const p = presence(helper);
    const present = Object.values(p.objects).filter(Boolean).length;
    assert(present === 0 || present === objects.length, 'PARTIAL_MIGRATION_PRESENT');
    const receipt = {ok:true,at:new Date().toISOString(),state:present === 0 ? 'absent' : 'present',migrationSha256:signature(),...p};
    save('01-preflight.json',receipt);
    console.log(JSON.stringify(receipt));
    return;
  }
  const before = read('01-preflight.json');
  assert(before.ok, 'PREFLIGHT_NOT_PASSED');
  if (step === 'migrate') {
    assert(before.state === 'absent', 'MIGRATION_ALREADY_PRESENT');
    assert(Date.now()-Date.parse(before.at) < 60*60*1000, 'PREFLIGHT_STALE');
    assert(signature() === before.migrationSha256, 'MIGRATION_FILE_CHANGED');
    const fresh = presence(helper);
    assert(Object.values(fresh.objects).every(x => x === false), 'MIGRATION_OBJECT_APPEARED');
    fs.writeFileSync(path.join(directory,'02-migrate-started.json'),JSON.stringify({at:new Date().toISOString()}),{flag:'wx'});
    try {
      const output=helper.sql(fs.readFileSync(migrationPath,'utf8')+"\nSELECT 'MIGRATION_0033_COMMITTED';\n");
      assert(output.includes('MIGRATION_0033_COMMITTED'), 'COMMIT_MARKER_MISSING');
      const receipt={ok:true,at:new Date().toISOString(),marker:'MIGRATION_0033_COMMITTED',migrationSha256:before.migrationSha256};
      save('02-migrated.json',receipt);
      console.log(JSON.stringify(receipt));
    } catch(error) {
      let after=null;
      try { after=presence(helper).objects; } catch(_) { /* Outcome stays unknown. Never retry DDL. */ }
      const receipt={ok:false,at:new Date().toISOString(),code:safeCode(error,'MIGRATION_OUTCOME_UNCONFIRMED'),detail:pgIdentifier(error),objectsAfter:after};
      save('02-migrate-failed.json',receipt);
      console.log(JSON.stringify(receipt));
      process.exitCode=1;
    }
    return;
  }
  assert(step === 'verify','UNKNOWN_STEP');
  const after=presence(helper);
  assert(Object.values(after.objects).every(Boolean),'MIGRATION_INCOMPLETE');
  assert(after.schemaVersion === before.schemaVersion && after.startedAt === before.startedAt,'DATABASE_BASELINE_CHANGED');
  const tables=objects.slice(0,5);
  const pairs=tables.map(x=>`('${x}')`).join(',');
  const results=parsed(helper,`BEGIN READ ONLY;
SET LOCAL statement_timeout='20s';
SELECT json_build_object(
 'columns',(SELECT json_object_agg(name,cols) FROM (
  SELECT n.nspname||'.'||c.relname name,json_agg(a.attname ORDER BY a.attnum) cols
  FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.oid IN (SELECT to_regclass(name) FROM (VALUES ${pairs}) x(name)) AND a.attnum>0 AND NOT a.attisdropped
  GROUP BY n.nspname,c.relname) x),
 'grants',(SELECT json_object_agg(name,json_build_object(
  'appSelect',has_table_privilege('yfn_ops_app',name,'SELECT'),'appInsert',has_table_privilege('yfn_ops_app',name,'INSERT'),
  'appUpdate',has_table_privilege('yfn_ops_app',name,'UPDATE'),'appDelete',has_table_privilege('yfn_ops_app',name,'DELETE'),
  'readerSelect',has_table_privilege('yfn_reader',name,'SELECT'),'readerWrite',has_table_privilege('yfn_reader',name,'INSERT,UPDATE,DELETE'),
  'collectorAccess',has_table_privilege('yfn_collector',name,'SELECT,INSERT,UPDATE,DELETE'))) FROM (VALUES ${pairs}) x(name)),
 'auditSequenceUsage',has_sequence_privilege('yfn_ops_app','ops.sales_personnel_audit_audit_id_seq','USAGE'),
 'counts',json_build_object('settings',(SELECT count(*) FROM ops.sales_personnel_settings),'imports',(SELECT count(*) FROM raw.sales_personnel_import),
  'rows',(SELECT count(*) FROM core.sales_personnel_row),'audit',(SELECT count(*) FROM ops.sales_personnel_audit)))::text;
SET LOCAL ROLE yfn_ops_app;
SELECT json_build_object('appSettings',(SELECT row_to_json(x) FROM (SELECT revision::text,target_group,known_operators,selected_operators,pending_operators FROM ops.sales_personnel_settings) x),
 'appViewRows',(SELECT count(*) FROM mart.sales_personnel_row),'appRawRows',(SELECT count(*) FROM raw.sales_personnel_import))::text;
RESET ROLE;
SET LOCAL ROLE yfn_reader;
SELECT json_build_object('readerRows',(SELECT count(*) FROM mart.sales_personnel_row))::text;
ROLLBACK;`);
  assert(results.length === 3,'VERIFY_RESPONSE_INVALID');
  const [shape,app,reader]=results;
  const columnCounts=[6,9,16,16,7];
  tables.forEach((name,i)=>assert(shape.columns[name]?.length === columnCounts[i],'COLUMN_SHAPE_MISMATCH'));
  const expected=[[true,false,true,false,false],[true,true,false,false,false],[true,true,true,true,false],
    [true,false,false,false,true],[false,true,false,false,false]];
  tables.forEach((name,i)=>{
    const g=shape.grants[name];
    const actual=[g.appSelect,g.appInsert,g.appUpdate,g.appDelete,g.readerSelect];
    assert(JSON.stringify(actual) === JSON.stringify(expected[i]) && !g.readerWrite && !g.collectorAccess,'GRANT_MISMATCH');
  });
  assert(shape.auditSequenceUsage,'SEQUENCE_PERMISSION_MISSING');
  assert(shape.counts.settings === 1 && shape.counts.imports === 0 && shape.counts.rows === 0 && shape.counts.audit === 0,'UNEXPECTED_MODULE_ROWS');
  assert(app.appSettings.revision === '1' && app.appSettings.target_group === '\u65ed\u7403\u4e09\u7ec4' &&
    app.appSettings.known_operators.length === 0 && app.appSettings.selected_operators.length === 0 &&
    app.appSettings.pending_operators.length === 0 && app.appViewRows === 0 && app.appRawRows === 0 && reader.readerRows === 0,'DEFAULT_SETTINGS_OR_ROLE_READ_MISMATCH');
  const receipt={ok:true,at:new Date().toISOString(),schemaVersion:after.schemaVersion,databaseRestarted:false,shape,app,reader,writeProbes:0};
  save('03-verified.json',receipt);
  console.log(JSON.stringify(receipt));
}
try { run(process.argv[2]); }
catch(error) {
  const receipt={ok:false,at:new Date().toISOString(),code:safeCode(error,'DATABASE_STEP_FAILED'),detail:pgIdentifier(error)};
  save('failure-'+(process.argv[2] || 'unknown')+'.json',receipt);
  console.error(JSON.stringify(receipt));
  process.exitCode=1;
}
