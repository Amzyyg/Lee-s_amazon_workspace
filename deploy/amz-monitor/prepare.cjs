'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'参考/cloud/schema/postgres.sql'),'utf8');
const indexes=fs.readFileSync(path.join(root,'参考/cloud/schema/sqlite-indexes.txt'),'utf8').trim().split(/\r?\n/).map(x=>x.startsWith('CREATE ')?';\n'+x:x).join('\n').replace(/^;/,'')+';';
const expected=JSON.parse(fs.readFileSync(path.join(root,'参考/cloud/verify/expected-counts.json'),'utf8'));
const keys={settings:'key',meta:'key',published:'shop_id',environment_observations:'site',worker_health_details:'worker_id'};
let total=0;
for(const [table,count] of Object.entries(expected)){
 const rows=fs.readFileSync(path.join(root,'参考/cloud/data',table+'.ndjson'),'utf8').split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x));
 if(rows.length!==count)throw Error('COUNT_MISMATCH_'+table);
 total+=rows.length;
 if(keys[table]&&(rows.some(x=>!x[keys[table]])||new Set(rows.map(x=>x[keys[table]])).size!==rows.length))throw Error('KEY_NOT_UNIQUE_'+table);
}
const schema='-- Dedicated amz_monitor database only. Original column names/types preserved.\nBEGIN;\nSET LOCAL ROLE amz_owner;\n'+source.replace(/CREATE TABLE IF NOT EXISTS/g,'CREATE TABLE')+'\n'+Object.entries(keys).map(([t,k])=>`ALTER TABLE "${t}" ADD PRIMARY KEY ("${k}");`).join('\n')+'\n'+indexes+`\nREVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO amz_runner,amz_web,amz_config;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO amz_runner,amz_web,amz_config;
GRANT INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO amz_runner;
REVOKE INSERT,UPDATE ON settings,monitor_targets FROM amz_runner;
GRANT INSERT,UPDATE ON settings,monitor_targets TO amz_config;
COMMIT;\n`;
fs.writeFileSync(path.join(__dirname,'schema.sql'),schema);
const privateDir=path.join(root,'private/amz-monitor');fs.mkdirSync(privateDir,{recursive:true});
const secretsPath=path.join(privateDir,'credentials.json');
if(fs.existsSync(secretsPath))throw Error('CREDENTIALS_ALREADY_EXIST_DO_NOT_ROTATE');
const password=()=>crypto.randomBytes(32).toString('base64url');
fs.writeFileSync(secretsPath,JSON.stringify({createdAt:new Date().toISOString(),database:'amz_monitor',roles:{amz_runner:password(),amz_web:password(),amz_config:password()},tunnel:{username:'amz_tunnel',password:password()}},null,2),{flag:'wx'});
console.log(JSON.stringify({ok:true,sourceTables:Object.keys(expected).length,validatedRows:total,credentials:'private/amz-monitor/credentials.json',secretsPrinted:false}));
