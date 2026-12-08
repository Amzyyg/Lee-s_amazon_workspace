'use strict';
// Bind extracted actual old/new SQL to fixed public sample args. No network or private input.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {create}=require('./closeout-readonly.cjs');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/performance-quality-20261116');
const read=name=>JSON.parse(fs.readFileSync(path.join(process.env.PI_SCRATCH_DIR,name),'utf8'));
const need=(v,c)=>{if(!v)throw Error(c);};
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const quote=s=>"'"+s.replace(/'/g,"''")+"'";
function bind(sql,args){return sql.replace(/@([a-z_]+)/g,(_,k)=>{need(k in args,'UNBOUND_SQL_PARAMETER_'+k.toUpperCase());const v=args[k];return Array.isArray(v)?'ARRAY['+v.map(quote).join(',')+']::text[]':k==='start'||k==='end'||k.endsWith('_end')||k.endsWith('_start')?'DATE '+quote(v):quote(v);});}
function ads(start,end,scoped){return {shops:[],sites:scoped?['49']:[],campaigns:scoped?['106880036415071']:[],keys:[],portfolios:[],owners:[],type:'all',state:'enabled',targeting:'all',q:'',asin:'',sku:'',start,end,meta_end:end,metric_start:start,metric_end:end};}
function parity(name,oldSql,newSql){return `SELECT jsonb_build_object('case',${quote(name)},'oldRows',(SELECT count(*) FROM a),'newRows',(SELECT count(*) FROM b),'oldOnly',(SELECT count(*) FROM (SELECT * FROM a EXCEPT ALL SELECT * FROM b) x),'newOnly',(SELECT count(*) FROM (SELECT * FROM b EXCEPT ALL SELECT * FROM a) x)) FROM (SELECT 1) z` .replace(/^SELECT/,'WITH a AS MATERIALIZED ('+oldSql+'), b AS MATERIALIZED ('+newSql+') SELECT')+';';}
function plan(name,sql){return `SELECT ${quote(JSON.stringify({kind:'planMarker',case:name}))}::jsonb;\nEXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql};`;}
function main(){
 const old=read('sql-old.json'),current=read('sql-new.json');
 need(old.cohort.includes("report_kind IN ('campaign','keyword','target')"),'OLD_LAYER_SHAPE_MISMATCH');
 need(current.daily.includes("report_kind IN ('campaign')"),'NEW_DAILY_SHAPE_MISMATCH');
 const cases=[['scoped-cohort',old.cohort,current.cohort,ads('2026-11-09','2026-11-15',true)],['cross-month-scoped-cohort',old.cohort,current.cohort,ads('2026-10-27','2026-11-02',true)],['default-daily',old.daily,current.daily,ads('2026-11-09','2026-11-15',false)]];
 const head="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='45s'; SET LOCAL lock_timeout='2s'; SET LOCAL ROLE yfn_reader;\n";
 const comparisons=cases.map(([n,a,b,args])=>({name:n,old:bind(a,args),current:bind(b,args)}));
 create('02-parity',head+comparisons.map(c=>parity(c.name,c.old,c.current)).join('\n')+'\nROLLBACK;');
 const diagArgs={source:'salesAnalysis',dimension:'asin',code:'072',account:'jijia-main',market:'49',start:'2026-10-17',end:'2026-11-15'};
 const d1=bind(old.publications,diagArgs),d2=bind(current.publications,diagArgs);
 const s1='SELECT * FROM ('+bind(old.shops,{account:'jijia-main'})+") s WHERE source_account='jijia-main'";
 const s2='SELECT * FROM ('+bind(current.shops,{account:'jijia-main'})+") s WHERE source_account='jijia-main'";
 create('04-diagnostic-parity',head+parity('diagnostic-publications',"SELECT * FROM ("+d1+") x WHERE source_account='jijia-main'",d2)+'\n'+parity('diagnostic-shops',s1,s2)+'\nROLLBACK;');
 // At most one old/new plan pair for each selected shape. No warmup/loop/retry or global cache changes.
 const plans=head+comparisons.filter(c=>c.name!=='cross-month-scoped-cohort').flatMap(c=>[plan(c.name+'-old',c.old),plan(c.name+'-new',c.current)]).join('\n')+'\nROLLBACK;';
 // Use single-line JSON for plans as well as markers; psql's EXPLAIN JSON is pretty printed and needs array-aware parsing.
 create('03-plans',plans);
 fs.writeFileSync(path.join(dir,'sql-sources.json'),JSON.stringify({oldDllSha256:old.sourceSha256,newDllSha256:current.sourceSha256,cases:comparisons.map(c=>({name:c.name,oldSha256:sha(c.old),newSha256:sha(c.current)}))},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({ok:true,cases:comparisons.length,sqlOnly:true,remoteExecuted:false}));
}
try{main();}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'SQL_PREPARATION_FAILED');process.exitCode=1;}
