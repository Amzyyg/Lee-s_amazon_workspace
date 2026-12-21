"""Coordinator transport prepends P. Database checks run on the pinned host; signed-in business HTTP is measured separately."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import time
import urllib.request
from zoneinfo import ZoneInfo

TZ = ZoneInfo('Asia/Shanghai')
OLD = '19cb0ab32ad9a9d718050e39125a131d96f9914d41b7780d61d54743ab008949'
NEW = 'c173dd06c6404ac5756ac32c8350d6dbd83a8876a280aeadae1d6f0851aba81f'
SETWISE = '9d8db6e98b51d63295d1ceb3646af8938026d4d5835c75e49c7a6424bb211c2f'
INDEX = 'CREATE INDEX reporting_ad_fact_market_index ON core.reporting_ad_daily USING btree (market_id, report_kind, business_date, batch_id)'
TRIGGERS = {t+'.reporting_ad_effective_'+e+':O' for t in ('raw.collection_batch','raw.current_batch','core.reporting_batch') for e in ('change','truncate')} | {'raw.collection_batch.reporting_ad_effective_delete:O'}
CODES = "('035','037','038','039','040','041','042','043','048','049','050','051','052','053')"
ROOT = Path('/opt/yfn-workbench/current')
LOG = Path('/opt/yfn-qinglong/data')

def need(ok, message):
    if not ok:
        raise ValueError(message)

# The deployed Qinglong raw footer uses literal dots after the check mark.
RAW_FOOTER = re.compile(r'## Completed ✅\.\.\.[ \t]+[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}[ \t]+took [0-9]+ seconds')

def raw_footer(line):
    return line.lower() in ('执行结束', 'execution finished') or RAW_FOOTER.fullmatch(line) is not None

def writer_log_evidence(stream):
    last = ''; projections = errors = 0
    for line in stream:
        if line.strip(): last = line.strip()
        if 'traceback (most recent call last)' in line.lower() or re.search(r'"failed"\s*:\s*[1-9]|"status"\s*:\s*"(?:failed|error|blocked)"', line, re.I):
            errors += 1
        if re.search(r'"status"\s*:\s*"projection_complete"', line):
            projections += 1
            if not re.search(r'"failed"\s*:\s*0\s*[,}]', line): errors += 1
    return {'end_markers': int(raw_footer(last)), 'projection_complete': projections, 'errors': errors}

class StatementTimeout(RuntimeError):
    """PostgreSQL cancelled a statement at the configured statement_timeout."""

def db(sql, write=False, seconds=180):
    opts = f'-c search_path=pg_catalog -c timezone=Asia/Shanghai -c statement_timeout={seconds*1000}'
    if write and P['stage']=='S5': opts+=' -c application_name=ad-effective-switch'
    if not write:
        opts += ' -c default_transaction_read_only=on'
    command = ['docker','exec','-i','-e','PGOPTIONS='+opts,'yfn-postgres','psql','-XAtq','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data']
    r = subprocess.run(command,input=sql,text=True,capture_output=True,timeout=seconds*3+30)
    if r.returncode:
        # Record the database error only. Never copy SQL arguments, request bodies or host credentials.
        error = next((s[:240] for s in r.stderr.splitlines() if 'ERROR:' in s),'PSQL_FAILED')
        if re.search(r'ERROR:\s+canceling statement due to statement timeout\s*$', error):
            raise StatementTimeout(error)
        raise RuntimeError(error)
    return r.stdout.strip()

def catalog():
    c = json.loads(db(P['sql']['catalog']))
    need(c['db']=='yfn_data' and c['ro']=='on' and int(c['pg'])//10000==17 and c['schema']==3,'wrong database/version/schema')
    need(c['scope_index'] and c['details'],'0036 prerequisites missing')
    return c

def state(c, view, installed, indexed):
    need(c['public_sha']==view,'unexpected public view fingerprint')
    need((c['objects'],c['functions'],c['security']) == ((4,5,5) if installed else (0,0,0)), 'unexpected 0037 objects/privileges')
    need(set(c['trigger_list'])==(TRIGGERS if installed else set()),'source trigger overlap or disabled trigger')
    if indexed is not None:
        need((c['index']=={'def':INDEX,'ready':True,'valid':True,'live':True} if indexed else not c['index_name_taken']), 'unexpected 0038 index state')

def quiet(c):
    local = dt.datetime.fromtimestamp(float(c['epoch']),TZ).time()
    need(dt.time(20,30)<=local<dt.time(23,30),'outside Shanghai 20:30–23:30')
    need(not c['project_lock'] and not c['writer_locks'],'writer relation/advisory lock active')
    top = subprocess.check_output(['docker','top','yfn-qinglong','-eo','pid,args'],text=True)
    need(not re.search(r'(?:yfn_project|reporting_project|base_project|yfn_raw|raw_range|raw_collect|raw_plan)\.py',top),'active Qinglong writer')

def disk():
    # Inspect the actual PostgreSQL data filesystem, including non-default fact tablespaces.
    loc=db("SELECT coalesce(nullif(pg_tablespace_location(coalesce(nullif(c.reltablespace,0),d.dattablespace)),''),current_setting('data_directory')) FROM pg_class c JOIN pg_database d ON d.datname=current_database() WHERE c.oid='core.reporting_ad_daily'::regclass;")
    free=int(subprocess.check_output(['docker','exec','yfn-postgres','df','-Pk',loc],text=True).splitlines()[-1].split()[-3])*1024

    need(free>=3*1024**3,'less than 3 GiB on fact volume'); return free

def parity():
    raw=db(P['sql']['parity'],seconds=300).strip(); checks=[]
    while raw:
        value,n=json.JSONDecoder().raw_decode(raw); checks.append(value); raw=raw[n:].lstrip()
    result['equality']=checks
    need(len(checks)==4 and all(x['original']>0 and x['original']==x['candidate'] and x['old_only']==x['new_only']==0 for x in checks[:2]),'pointer/one-day full rows differ or no evidence')
    need(len(checks[2])==30 and all(x['old_rows']==x['new_rows'] and x['old_only']==x['new_only']==0 for x in checks[2]) and checks[3]['drift']==0,'30-day exact full-row/drift mismatch')

def timings(candidate, enforce):
    metrics={}; result['sql_ms']=metrics
    queries=dict(P['queries'])
    queries['anomalies_30d_site']=queries['anomalies'].replace("WHERE f.report_kind='campaign'", "WHERE f.market_id=@market AND f.report_kind='campaign'")
    need(queries['anomalies_30d_site']!=queries['anomalies'],'anomaly predicate missing')
    queries['asin_associated_campaigns']=queries['asin']
    view='mart.reporting_ad_daily_v2' if candidate else 'mart.reporting_ad_daily'
    # The shipped ProductEvidenceSql returns multiple ASINs; ReadCampaignRoots selects the requested one in C#.
    prod=P['product_query'].replace('mart.reporting_ad_daily',view).replace('@account',"'jijia-main'").replace('@market',"'49'").replace('@start',"date '2026-11-09'").replace('@end',"date '2026-12-08'").replace('@adtype',"'all'")
    baseline = P['stage']=='S0' and not candidate and not enforce
    baseline_seconds = 60
    censored = {'censored':True, 'timeout_ms':baseline_seconds*1000,
                'lower_bound_ms':baseline_seconds*1000, 'reason':'statement_timeout'}
    try:
        keys=json.loads(db("SELECT coalesce(json_agg(DISTINCT campaign_id),'[]') FROM ("+prod+") p WHERE asin='B0FJRML9W6' AND campaign_id IS NOT NULL AND btrim(campaign_id)<>''",seconds=baseline_seconds if baseline else 180))
        need(all(re.fullmatch(r'[0-9A-Za-z_-]+',key) for key in keys),'unexpected campaign identity format')
        result['asin_campaign_ids']=sorted(keys)
        if enforce: need(keys,'no associated campaign for exact ASIN/account/site/window')
    except StatementTimeout:
        if not baseline: raise
        keys=None
        result['asin_lookup']=censored
    for name,query in queries.items():
        start="date '2026-11-09'"; end="date '2026-12-08'"
        if name=='anomalies':
            end="(current_date-1)"; start="(current_date-14)"
        args=dict.fromkeys(('campaigns','keys','owners','portfolios','shops'),'ARRAY[]::text[]')
        args.update(dict.fromkeys(('state','type','targeting','adtype'),"'all'")); args.update(dict.fromkeys(('q','asin','sku'),"''"))
        args.update(start=start,end=end,meta_end=end,metric_start=start,metric_end=end,sites="ARRAY['49']::text[]",account="'jijia-main'",market="'49'")
        if name=='asin_associated_campaigns':
            if not keys:
                metrics[name]={'blocked':'ASIN lookup timed out; not measured' if keys is None else 'no matching ASIN product evidence'}; continue
            args['campaigns']='ARRAY['+','.join("'"+key+"'" for key in keys)+']::text[]'
        query=re.sub(r'--[^\n]*','',query)
        query=re.sub(r'@(\w+)',lambda m:args[m[1]],query)
        if candidate: query=query.replace('mart.reporting_ad_daily','mart.reporting_ad_daily_v2')
        try:
            plan=json.loads(db('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+query,seconds=baseline_seconds if baseline else 120))[0]
            metrics[name]={'ms':plan['Execution Time'],'rows':plan['Plan']['Actual Rows'],'buffers_hit':plan['Plan']['Shared Hit Blocks'],'buffers_read':plan['Plan']['Shared Read Blocks']}
        except StatementTimeout:
            if not baseline: raise
            metrics[name]=censored
    if enforce: need(all(m['ms']<=2000 and m['rows']>0 for m in metrics.values()),'S4 SQL gate failed')

def health():
    with urllib.request.urlopen('http://127.0.0.1:5080/api/health',timeout=5) as response:
        need(response.status==200 and json.load(response).get('status')=='ok','API health failed')
