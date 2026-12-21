from contextlib import closing
# Read completed Qinglong executions and committed ad data for the same real interval.
def observations(since,until,require_activity):
    start,end=float(since),float(until)
    stats=json.loads(db(f"""WITH ad AS (SELECT * FROM raw.interface_catalog WHERE interface_code IN {CODES}),
      pubs AS (SELECT b.* FROM raw.collection_batch b JOIN ad c USING(dataset) WHERE b.finished_at>to_timestamp({start}) AND b.finished_at<=to_timestamp({end})),
      proj AS (SELECT r.* FROM core.reporting_batch r JOIN ad c USING(interface_code) WHERE projected_at>to_timestamp({start}) AND projected_at<=to_timestamp({end}))
      SELECT json_build_object('from_epoch',{start},'through_epoch',{end},'published',count(*) FILTER(WHERE status='published'),
      'publish_last',max(finished_at) FILTER(WHERE status='published'),'failed',count(*) FILTER(WHERE status='failed'),
      'publish_p95_seconds',percentile_cont(.95) WITHIN GROUP(ORDER BY extract(epoch FROM finished_at-started_at)) FILTER(WHERE status='published'),
      'projected',(SELECT count(*) FROM proj),'fact_rows',(SELECT coalesce(sum(row_count),0) FROM proj),'project_last',(SELECT max(projected_at) FROM proj)) FROM pubs;"""))
    with closing(sqlite3.connect(f'file:{LOG}/db/database.sqlite?mode=ro',uri=True)) as ql:
        ql.execute('pragma query_only=ON')
        # Sequelize dates have a UTC offset or UTC storage. Numeric timestamps may be seconds or ms.
        stamp="CASE WHEN typeof(i.finished_at) IN ('integer','real') THEN i.finished_at / CASE WHEN i.finished_at>100000000000 THEN 1000.0 ELSE 1 END ELSE (julianday(i.finished_at)-2440587.5)*86400 END"
        runs=ql.execute(f"""SELECT c.id, CASE WHEN c.command LIKE '%yfn_project%' THEN 'project' ELSE 'publish' END,
           i.exit_code,count(*),min({stamp}),max({stamp}),avg({stamp} - CASE WHEN typeof(i.started_at) IN ('integer','real') THEN i.started_at / CASE WHEN i.started_at>100000000000 THEN 1000.0 ELSE 1 END ELSE (julianday(i.started_at)-2440587.5)*86400 END) FROM RunningInstances i JOIN Crontabs c ON c.id=i.cron_id
           WHERE (c.command LIKE '%yfn_project%' OR c.command LIKE '%yfn_raw%' OR c.command LIKE '%raw_range%' OR c.command LIKE '%raw_plan%')
           AND {stamp}>? AND {stamp}<=? GROUP BY 1,2,3 ORDER BY 1,2,3""",(start,end)).fetchall()
    stats['job_exit_counts']=runs
    logs={'project':0,'raw':0,'raw_completed':0,'errors':0,'projection_complete':0,'project_failed':0}
    for path in (LOG/'log').glob('*/*'):
        parent=path.parent.name.lower(); kind='project' if 'project' in parent else 'raw' if any(k in parent for k in ('yfn_raw','raw_range','raw_plan')) else None
        if not kind or not path.is_file() or not start<path.stat().st_mtime<=end: continue
        logs[kind]+=1
        last = ''
        with path.open(encoding='utf-8',errors='replace') as stream:
            for line in stream:
                if kind=='raw' and line.strip(): last=line.strip()
                if re.search(r'"failed"\s*:\s*[1-9]|"status"\s*:\s*"(?:failed|error|blocked)"',line,re.I): logs['errors']+=1
                if 'traceback (most recent call last)' in line.lower() or ('reporting_ad_effective' in line and re.search('error|exception|failed|context',line,re.I)): logs['errors']+=1
                if re.search(r'"status"\s*:\s*"projection_complete"',line):
                    logs['projection_complete']+=1
                    if not re.search(r'"failed"\s*:\s*0\s*[,}]',line): logs['project_failed']+=1
        if kind=='raw' and raw_footer(last): logs['raw_completed']+=1
    stats['logs']=logs; result['observed']=stats
    if require_activity:
        need(stats['published']>0 and stats['projected']>0 and stats['fact_rows']>0 and stats['failed']==0,'missing production publication/projection or failed batch')
        need({r[1] for r in runs if str(r[2])=='0'}=={'project','publish'} and all(str(r[2])=='0' for r in runs),'missing clean publisher/projector exit evidence')
        need(logs['project'] and logs['raw_completed'] and logs['projection_complete'] and not (logs['errors'] or logs['project_failed']),'missing logs or writer errors')

def drift():
    stats=json.loads(db("SELECT json_build_object('drift',drift_count,'expected',(SELECT count(*) FROM core.reporting_ad_expected_batch),'actual',(SELECT count(*) FROM core.reporting_ad_effective_batch)) FROM mart.reporting_ad_effective_drift;"))
    result['mapping']=stats
    need(stats['drift']==0 and stats['expected']==stats['actual'] and stats['actual']>0,'empty or drifting map')

def readers():
    for role in ('yfn_reader','yfn_collector','yfn_data_viewer','hermes_reader'):
        db(f'SET ROLE {role}; SELECT 1 FROM mart.reporting_ad_daily LIMIT 1;')
    db('SET ROLE yfn_reader; SELECT 1 FROM mart.reporting_ad_details LIMIT 1;')
    result['checked_roles']=['yfn_reader','yfn_collector','yfn_data_viewer','hermes_reader']

def recent_logs():
    if P['stage']=='S0':
        sample=P['window_report']; entries=sample['completed']; result['recent_logs']=entries
        need(not sample['problems'] and len(entries)==5 and all(
            row['exit_code']==0 and row['log'].get('healthy') for row in entries),
            'S0 requires five healthy completed executions from the initial Qinglong snapshot')
        return
    paths=sorted((p for p in (LOG/'log').glob('*/*') if p.is_file() and ('project' in p.parent.name.lower() or 'yfn_raw' in p.parent.name.lower())),key=lambda p:p.stat().st_mtime,reverse=True)[:5]
    need(len(paths)==5,'five recent logs required')
    entries=[]; result['recent_logs']=entries
    for p in paths:
        project='project' in p.parent.name.lower()
        with p.open(encoding='utf-8',errors='strict') as stream:
            evidence=writer_log_evidence(stream)
        complete=evidence['projection_complete']>0 if project else evidence['end_markers']==1
        entries.append({'file':p.name,'mtime':p.stat().st_mtime,'complete':complete,**evidence})
        need(complete and not evidence['errors'],'recent writer log incomplete/failed')

def execute():
    s=P['stage']; c=catalog(); result['before']=c
    prev=P['previous']; now=float(c['epoch']); old_db=prev.get('before',c)
    need(c['db_oid']==old_db['db_oid'] and c['cluster']==old_db['cluster'],'cluster/database changed')
    if s in ('S0','S1','S3','S3-repair','S5'): recent_logs(); result['window_check']=P['window_report']
    if not s.startswith('RB'):
        need(hashlib.sha256((ROOT/'backend/Yfn.Workbench.Api.dll').read_bytes()).hexdigest()==P['api_sha'],'running release DLL differs from measured SQL source')
        pid=subprocess.check_output(['systemctl','show','-p','MainPID','--value','yfn-workbench-api'],text=True).strip()
        need(Path('/proc',pid,'cwd').resolve()==(ROOT/'backend').resolve(),'running API differs from current release')
    if s=='S0':
        state(c,OLD,False,False); need(all(c['roles'].values()),'public reader privileges missing'); result['free_bytes']=disk()
        result['window_check']=P['window_report']; result['writer_busy_at_preflight']=bool(c['project_lock'] or c['writer_locks'])
        observations(now-86400,now,False); timings(False,False); result['http_baseline']=P.get('http') or {'blocked':'normal-session baseline not supplied'}
    elif s=='S1':
        state(c,OLD,False,False); result['free_bytes']=disk(); quiet(c); db(P['sql']['install'],True); state(catalog(),OLD,True,False); drift()
    elif s in ('S2-sample','S2'):
        state(c,OLD,True,False); drift(); age=now-prev['anchor']; need(age>=0,'clock reversed'); result['age_hours']=age/3600
        observations(prev['anchor'],now,s=='S2');
        if s=='S2': need(age>=86400,'24 real hours required')
    elif s=='S3':
        state(c,OLD,True,c['index_name_taken']); drift(); result['free_bytes_before']=disk(); quiet(c); db(P['sql']['build'],True,seconds=1800); state(catalog(),OLD,True,True); drift()
        result['index_bytes']=int(db("SELECT pg_relation_size('core.reporting_ad_fact_market_index')")); result['free_bytes_after']=disk()
    elif s=='S3-repair':
        state(c,OLD,True,None); ix=c['index']; need(ix and ix['def']==INDEX and not ix['valid'],'only exact invalid index is repairable'); quiet(c); disk()
        db('REINDEX INDEX CONCURRENTLY core.reporting_ad_fact_market_index;',True,seconds=1800); state(catalog(),OLD,True,True)
    elif s=='S4':
        state(c,OLD,True,True); parity(); timings(True,True)
        result['nonempty_sample_days']=sum(d['old_rows']>0 for d in result['equality'][2]); need(result['nonempty_sample_days']>1,'30-day sample contains at most one populated day')
        h=P['http']; result['http']=h
        if 'build' in P:
            proof=h['proof']['database']; result['candidate_build']=P['build']
            need(proof['db']==c['db'] and str(proof['db_oid'])==str(c['db_oid']) and proof['server_start']==c['server_start'],'candidate tunnel target mismatch')
            need(proof['role']=='yfn_reader' and proof['ro']=='on' and proof['rows']==sum(d['new_rows'] for d in result['equality'][2]),'candidate reader/data mismatch')
            need(prev['finished']<=proof['epoch']<=h['start']+2 and prev['finished']<=h['start']<=h['finish']<=now+60,'local candidate evidence time/order')
        else:
            proof=P['shadow']; h=P['http']; result['shadow']=proof; result['http']=h
            need(proof['view']==NEW and proof['drift']==0 and proof['schema']==3 and proof['pg']==c['pg'] and proof['api_sha']==P['api_sha'] and proof['snapshot'],'shadow clone/build mismatch')
            need((proof['cluster'],proof['db_oid'])!=(c['cluster'],c['db_oid']),'shadow identity matches live; require independent clone')
            need(proof['rows']==sum(d['new_rows'] for d in result['equality'][2]) and proof['mappings']==result['equality'][0]['candidate'],'shadow data scale differs; refresh clone')
            need(prev['finished']<=proof['epoch']<=h['start']<=h['finish']<=now+60,'shadow evidence time/order')
        need(h['results']['asin']['campaignIds']==result['asin_campaign_ids'],'HTTP roots differ from exact ASIN evidence')
    elif s=='S5':
        state(c,OLD,True,True); drift(); quiet(c); result['switch_attempted']=True
        db(P['sql']['switch'],True); result['committed']=True; state(catalog(),NEW,True,True); readers(); drift(); health()
        result['http_pending']=True; result['asin_campaign_ids']=prev['asin_campaign_ids']
    elif s=='S5-verify':
        state(c,NEW,True,True); drift(); health(); h=P['http']; result['http']=h
        need(prev['finished']<=h['start']<=h['finish']<=now+60 and h['results']['asin']['campaignIds']==prev['asin_campaign_ids'],'live evidence time or ASIN mismatch')
    elif s=='RB-inspect':
        result['view_state']={OLD:'0036',NEW:'0039',SETWISE:'setwise'}.get(c['public_sha'],'unknown')
        result['switch_sessions']=int(db("SELECT count(*) FROM pg_stat_activity WHERE application_name='ad-effective-switch' AND pid<>pg_backend_pid()"))
    elif s=='S6-sample':
        state(c,NEW,True,True); drift(); age=now-prev['anchor']; day=P['day']; need((day-1)*86400+3600<=age<day*86400,'outside intermediate observation window'); result['age_hours']=age/3600
    elif s=='S6':
        state(c,NEW,True,True); drift(); day=P['day']; start=prev['anchor']; age=now-start
        need(day*86400<=age<(day+1)*86400,'wrong elapsed daily observation window'); observations(prev.get('observed',{}).get('through_epoch',start),now,True)
        result['day']=day; result['elapsed_hours']=age/3600
    elif s in ('RB-setwise','RB-0036'):
        need(c['objects']==4 and c['public_sha'] in (OLD,NEW,SETWISE),'unknown rollback origin')
        db(P['sql']['setwise' if s=='RB-setwise' else 'original'],True); expected=SETWISE if s=='RB-setwise' else OLD
        need(catalog()['public_sha']==expected,'rollback fingerprint'); readers()
    elif s=='RB-remove':
        need(c['public_sha'] in (SETWISE,OLD) and c['objects']==4,'restore independent public view first')
        db(P['sql']['remove'],True); state(catalog(),c['public_sha'],False,None); readers()
    elif s=='RB-index':
        need(c['public_sha'] in (SETWISE,OLD) and c['objects']==0 and c['index'] and c['index']['def']==INDEX,'wrong rollback/index target'); db('DROP INDEX CONCURRENTLY core.reporting_ad_fact_market_index;',True,seconds=900); need(not catalog()['index_name_taken'],'index still present')
    else: raise ValueError('unknown stage')
    result['after']=catalog(); result['finished']=float(result['after']['epoch'])
    result['anchor']=result['finished'] if s in ('S1','S5') else prev.get('anchor',result['finished'])

result={'stage':P['stage'],'ok':False}
try:
    # A disconnected SSH client can leave its remote child alive. Serialize switch/rollback even across local runs.
    if P['stage']=='S5' or P['stage'].startswith('RB-'):
        import fcntl
        need(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,48}',P['run']),'invalid rollout ID')
        with open('/run/lock/yfn-ad-effective-switch.lock','a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            fence=Path('/run/lock')/('yfn-ad-effective-closed-'+P['run'])
            if P['stage']=='S5': need(not fence.exists(),'rollout closed by rollback')
            elif P['stage']!='RB-inspect': fence.touch()
            execute()
    else: execute()
    result['ok']=True
except Exception as error:
    result['error']=str(error)[:300] if isinstance(error,(ValueError,RuntimeError)) else type(error).__name__
print(json.dumps(result,ensure_ascii=True))
