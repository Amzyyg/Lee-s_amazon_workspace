'use strict';
// One reviewed read-only step per invocation; no config/private output and no mutation or collector dispatch.
const fs=require('node:fs'),path=require('node:path');
const h=require('../../server-workbench/run.cjs');
const root=h.root,dir=path.join(root,'tmp/performance-quality-20261116');
const txt=name=>path.join(root,'docs/release/server-workbench/performance-quality-20261116-'+name+'.txt');
function need(value,code){if(!value)throw Error(code);}
function create(name,sql){
  fs.mkdirSync(dir,{recursive:true});
  const head='# Bounded read-only performance/data-quality check. Execute ONLY this step.\n# node .\\deploy\\local\\ui-performance\\closeout-readonly.cjs '+name+'\n# Machine/current identity guard, local statement/lock timeout, read-only repeatable-read transaction, ROLLBACK.\n# No DDL/index/schema/maintenance/config/collector/business writes, no provider calls.\n';
  const python=`import datetime,hashlib,json,pathlib,re,subprocess,time
BASE=pathlib.Path('/opt/yfn-workbench')
EXPECTED='54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b'
def need(v,code):
    if not v: raise RuntimeError(code)
stage='identity'
try:
    need(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==EXPECTED,'MACHINE_ID_MISMATCH')
    need((BASE/'current').resolve().name=='agent-ui-20261116T020333Z','CURRENT_CHANGED_RECONCILE')
    sql=json.loads(${JSON.stringify(JSON.stringify(sql))})
    before=time.monotonic()
    stage='sql'
    result=subprocess.run(['docker','exec','-i','yfn-postgres','psql','-X','-A','-t','-q','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data'],input=sql,capture_output=True,text=True,timeout=150)
    if result.returncode != 0:
        code='STATEMENT_TIMEOUT' if 'statement timeout' in result.stderr else 'READONLY_SQL_FAILED_DETAILS_REDACTED'
        print(json.dumps({'ok':False,'phase':${JSON.stringify(name)},'readOnly':True,'code':code,'retry':False}))
    else:
        stage='parse'
        decoder=json.JSONDecoder(); rest=result.stdout.strip(); rows=[]
        while rest:
            value,end=decoder.raw_decode(rest); rows.append(value); rest=rest[end:].strip()
        print(json.dumps({'ok':True,'phase':${JSON.stringify(name)},'readOnly':True,'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'wallMs':round((time.monotonic()-before)*1000,2),'rows':rows,'businessWrites':0,'providerCalls':0,'collectorOperations':0}))
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'READONLY_CHECK_FAILED_DETAILS_REDACTED'
    print(json.dumps({'ok':False,'phase':${JSON.stringify(name)},'readOnly':True,'code':code,'stage':stage,'errorType':type(e).__name__,'retry':False}))
`;
  fs.writeFileSync(txt(name),head+python,{flag:'wx'});
  console.log(JSON.stringify({ok:true,prepared:path.relative(root,txt(name)),remoteExecuted:false}));
}
const inspect=`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='2s'; SET LOCAL ROLE yfn_reader;
SELECT json_build_object('kind','adSample','items',coalesce(json_agg(t),'[]'::json)) FROM (
 SELECT source_account,market_id,campaign_id,min(business_date)::text AS start_date,max(business_date)::text AS end_date,count(*) AS fact_rows
 FROM mart.reporting_ad_daily WHERE report_kind='campaign' AND market_id='49'
 AND business_date BETWEEN DATE '2026-11-09' AND DATE '2026-11-15'
 GROUP BY source_account,market_id,campaign_id ORDER BY count(*) DESC,campaign_id LIMIT 1
) t;
SET LOCAL ROLE yfn_ops_app;
SELECT json_build_object('kind','recentRuns','items',coalesce(json_agg(t),'[]'::json)) FROM (
 SELECT module_key,state,error_code,count(*) AS runs,min(requested_at) AS first_requested,max(requested_at) AS last_requested
 FROM ops.refresh_request WHERE requested_at>=TIMESTAMPTZ '2026-11-09 00:00:00+08'
 GROUP BY module_key,state,error_code ORDER BY module_key,state,error_code LIMIT 40
) t;
SET LOCAL ROLE yfn_reader;
SELECT json_build_object('kind','naturalRankChecks','items',coalesce(json_agg(t),'[]'::json)) FROM (
 SELECT reason,missing,count(*) AS checked_cells,min(source_date)::text AS first_date,max(source_date)::text AS last_date
 FROM mart.keyword_natural_status WHERE source_date BETWEEN DATE '2026-11-09' AND DATE '2026-11-15'
 GROUP BY reason,missing ORDER BY reason,missing
) t;
ROLLBACK;`;
function main(){const name=process.argv[2];
 if(name==='prepare-inspect-a'){create('01a-inspect',inspect.replace(/json_build_object/g,'jsonb_build_object').replace(/json_agg/g,'jsonb_agg').replace(/::json\)/g,'::jsonb)'));return;}
 if(name==='prepare-inspect'){create('01-inspect',inspect);return;}
 need(/^(01-inspect|01a-inspect|02-parity|03-plans|04-diagnostic-parity|06-source-evidence)$/.test(name),'STEP_NOT_PREPARED');
 const receipt=path.join(dir,name+'.json');need(!fs.existsSync(receipt),'RECEIPT_EXISTS_DO_NOT_REPLAY');
 const result=JSON.parse(h.python(fs.readFileSync(txt(name),'utf8'),180000));need(result.phase===name&&result.readOnly===true,'UNEXPECTED_RECEIPT_RECONCILE');
 fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 const summary=name==='03-plans'&&result.ok?{...result,rows:result.rows.map(row=>Array.isArray(row)?{executionMs:row[0]['Execution Time'],planningMs:row[0]['Planning Time'],rootRows:row[0].Plan['Actual Rows'],sharedHits:row[0].Plan['Shared Hit Blocks'],sharedReads:row[0].Plan['Shared Read Blocks'],tempRead:row[0].Plan['Temp Read Blocks'],tempWritten:row[0].Plan['Temp Written Blocks']}:row)}:result;
 console.log(JSON.stringify(summary,null,2));if(!result.ok)process.exitCode=1;
}
module.exports={create};
if(require.main===module){try{main();}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'READONLY_RESULT_UNKNOWN_RECONCILE');process.exitCode=1;}}
