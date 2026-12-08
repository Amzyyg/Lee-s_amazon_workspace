import json,hashlib,pathlib,subprocess,sys
P=json.loads(__PAYLOAD__)
PLAN={
'A':{'id':'7106f03a-ad3b-4384-8d40-8e56554371e5','type':'shop','target':'uk-A1JWOUE79MEWHZ','site':'Amazon.co.uk','slot':'0001','tables':{
'runs':(1,'5b8d274fb6a9a2469e23e1eca90da790a0c1764fb1078608d6746fa17ef0a12c'),
'pages':(2,'137c7f8ec60fe3def749375cdf0012a0e08535808f3360257f3d8985885bc2a1'),
'products':(19,'3e0305cc47a91277b2979f2855d65aa471eff2bcb40cc1e21829270a70d05ffc'),
'details':(19,'ec44eff736f9f9d316dd56469102aca12a2f61b34f2ec4798eab855e88458feb'),
'variants':(14,'7054060c7f1a893bd65be23a6019dd043b195df5b038b93e1df2a740c590d88c'),
'commands':(21,'af6ca181d83066644447fe3676f9e5a1e3960f143ee2908c0be9f2778e17e444')}},
'B':{'id':'19aff807-7258-467e-a92a-5b7d3f53f400','type':'keyword','target':'kw-laubblaeser','site':'Amazon.de','slot':'17','tables':{
'runs':(1,'3c4c6b7d8cc39abd72329ed117781827580edfc466f378c30c4ca2b1dd9aaa65'),
'search_pages':(3,'3aa8911e159b0e6736803d2b97716f49f1f2667b9998dfe51490790b80ce0644'),
'search_results':(66,'06986a031d7cfe926a3ab577c9f6aa8286a36f219842fe88b86a215ef8902085'),
'keyword_observations':(1,'81f6c462fb95c91044b5e4f1d7a2f6163d7cc9b160c0e785ab30a030e3bc6382'),
'commands':(3,'ecbea411a25d5c46a16c6d6c60d924d0f07c74f225264f7aa97bccfc298e2967')}}}
TABLES=['baselines','commands','daily_stats','details','environment_observations','keyword_observations','meta','monitor_targets','observed','pages','products','published','run_pacing_changes','runs','search_pages','search_results','settings','variants','worker_health_details','workers']
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,input=None):
    r=subprocess.run(args,input=input,capture_output=True,text=True,timeout=60)
    require(r.returncode==0,'READONLY_COMMAND_FAILED_REDACTED');return r.stdout.strip()
def digest(rows,cols):
    text='\n'.join(sorted(json.dumps({c:r[c] for c in cols},ensure_ascii=False,sort_keys=True,default=str) for r in rows))
    return hashlib.sha256(text.encode('utf-8')).hexdigest()
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['fingerprint'],'HOST_IDENTITY_CHANGED')
    before=json.loads(run(['docker','inspect','yfn-postgres']))[0]['State']['StartedAt']
    queries=[];names=[]
    def add(name,query):names.append(name);queries.append(query)
    add('session',"SELECT json_build_object('database',current_database(),'role',current_user,'readOnly',current_setting('transaction_read_only'),'isolation',current_setting('transaction_isolation'),'ssl',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),'snapshotAt',transaction_timestamp());")
    add('columns',"SELECT json_object_agg(table_name,cols) FROM (SELECT table_name,json_agg(column_name ORDER BY ordinal_position) cols FROM information_schema.columns WHERE table_schema='public' GROUP BY table_name) x;")
    for t in TABLES:add('count:'+t,'SELECT count(*) FROM "'+t+'";')
    for label,p in PLAN.items():
        for t in p['tables']:
            key='id' if t=='runs' else 'run_id'
            add(label+':'+t,'SELECT coalesce(json_agg(row_to_json(x)),\'[]\'::json) FROM (SELECT * FROM "'+t+'" WHERE "'+key+'"=\''+p['id']+'\') x;')
    for t in ['settings','monitor_targets']:add(t,'SELECT json_agg(row_to_json(x)) FROM '+t+' x;')
    if P.get('publication'):
        for t in ['baselines','observed','published']:add('publication:'+t,'SELECT coalesce(json_agg(row_to_json(x)),\'[]\'::json) FROM '+t+' x;')
    query='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout=\'20s\';\n'+'\n'.join(queries)+'\nROLLBACK;'
    credentials=json.loads(pathlib.Path('/opt/yfn-workbench/shared/private/amz-monitor/credentials.json').read_text())
    output=run(['docker','exec','-i','yfn-postgres','sh','-c','IFS= read -r PGPASSWORD; export PGPASSWORD; export PGSSLMODE=require; exec psql -XqAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U amz_web -d amz_monitor'],credentials['roles']['amz_web']+'\n'+query)
    lines=output.splitlines();require(len(lines)==len(names),'SNAPSHOT_RESPONSE_SHAPE_INVALID')
    data={n:json.loads(v) for n,v in zip(names,lines)}
    require(data['session']['readOnly']=='on' and data['session']['role']=='amz_web','READONLY_SESSION_INVALID')
    checks={};reports={};expected={t:0 for t in TABLES};expected.update(settings=2,monitor_targets=7)
    if P.get('publication'):expected.update(baselines=1,observed=22,published=1)
    for label,p in PLAN.items():
        report={}
        for t,(count,wanted) in p['tables'].items():
            rows=data[label+':'+t];actual=digest(rows,data['columns'][t]);match=len(rows)==count and actual==wanted
            report[t]={'count':len(rows),'expectedCount':count,'sha256':actual,'expectedSha256':wanted,'match':match};checks[label+':'+t]=match;expected[t]+=count
        row=data[label+':runs'][0]
        identity={k:row.get(k) for k in ['id','target_type','target_key','shop_id','site','run_date','slot','state','listing_complete']}
        checks[label+':identity']=row['id']==p['id'] and row['target_type']==p['type'] and row['shop_id']==p['target'] and row['site']==p['site'] and row['run_date']=='2026-11-16' and row['slot']==p['slot'] and row['state']=='completed' and not row['error']
        reports[label]={'identity':identity,'tables':report}
    counts={t:data['count:'+t] for t in TABLES};checks['wholeDatabaseExactCounts']=counts==expected
    settings={r['key']:r for r in data['settings']}
    checks['approvedSettingsExact']=set(settings)==set(P['approved']['settings']) and all(json.loads(settings[k]['value'])==v for k,v in P['approved']['settings'].items())
    checks['approvedTargetsExact']=sorted(data['monitor_targets'],key=lambda r:r['id'])==sorted(P['approved']['monitor_targets'],key=lambda r:r['id'])
    settings={r['key']:r for r in data['settings']};automation=json.loads(settings['automation']['value']);checks['automationDisabled']=automation['enabled'] is False
    checks['settingsRevisions']=all(r['revision']==1 for r in settings.values())
    a=data['A:details'];checks['detailsComplete']=sum(r['status']=='done' for r in a)==18 and sum(r['status']=='skipped' for r in a)==1 and {r['asin'] for r in a}=={r['asin'] for r in data['A:products']}
    checks['listingComplete']=data['A:runs'][0]['listing_complete']==1 and sorted(r['page_number'] for r in data['A:pages'])==[1,2]
    checks['keywordPagesComplete']=all(r['complete']==1 for r in data['B:search_pages']) and sorted(r['page_number'] for r in data['B:search_pages'])==[1,2,3]
    publication={}
    if P.get('publication'):
        hashes={'baselines':'58ca694dccc2aaf013316be6f0221674a2f9d79c108a7cc43f9a1d7feeda4e81','observed':'e7172222ab1c7147c266e8417ace5379e1005c7dabd19588ff26e4ec9e8ac1d0','published':'8c1b7e74f51e522c6c352bf088ac73ad165586666beab8fa53fa5361e250bdbe'}
        for t,wanted in hashes.items():
            rows=data['publication:'+t];actual=digest(rows,data['columns'][t]);checks['publication:'+t]=actual==wanted
            publication[t]={'count':len(rows),'sha256':actual,'expectedSha256':wanted,'match':actual==wanted}
        checks['baselineExact']=data['publication:baselines']==[{'site':'Amazon.co.uk','seller':'A1JWOUE79MEWHZ','baseline_date':'2026-11-13'}]
        checks['pointerExact']=data['publication:published']==[{'shop_id':PLAN['A']['target'],'run_id':PLAN['A']['id'],'run_date':'2026-11-16'}]
        observed=data['publication:observed'];dates={}
        for r in observed:dates[r['first_date']]=dates.get(r['first_date'],0)+1
        checks['firstDateDistribution']=dates=={'2026-11-13':19,'2026-11-14':2,'2026-11-15':1}
        checks['observedScope']=all(r['site']=='Amazon.co.uk' and r['seller']=='A1JWOUE79MEWHZ' for r in observed)
        currentAsins={r['asin'] for r in data['A:products']};seenAsins={r['asin'] for r in observed}
        checks['observedCurrentAndHistorical']=currentAsins.issubset(seenAsins) and seenAsins-currentAsins=={'B08SHD9VJF','B0BVVGCZQ9','B0HDS2WQL6'}
        publication['firstDateDistribution']=dates;publication['pointer']=data['publication:published']
    after=json.loads(run(['docker','inspect','yfn-postgres']))[0]['State']['StartedAt'];checks['databaseContainerNotRestarted']=before==after
    print(json.dumps({'ok':all(checks.values()),'session':data['session'],'checks':checks,'runs':reports,'publication':publication,'tableCounts':counts,'totalRows':sum(counts.values()),'evidenceRows':sum(sum(v['count'] for v in r['tables'].values()) for r in reports.values()),'automationEnabled':automation['enabled'],'targetEnabled':sum(r['enabled']==1 for r in data['monitor_targets']),'published':counts['published'],'baselines':counts['baselines'],'observed':counts['observed'],'databaseWrites':0,'servicesRestarted':False},ensure_ascii=True))
try:main()
except Exception as e:
    print(str(e) if isinstance(e,RuntimeError) else 'EVIDENCE_READONLY_FAILED_REDACTED',file=sys.stderr);sys.exit(1)
