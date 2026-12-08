import base64, datetime, decimal, hashlib, json, os, pathlib, re, shutil, subprocess, sys, tarfile, time, urllib.error, urllib.parse, urllib.request
P=json.loads(__UPDATE_PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench')
PRIVATE=BASE/'shared/private/api'
UNITS=('yfn-workbench-api.service','yfn-workbench-web.service')
def require(ok,code):
    if not ok: raise RuntimeError(code)
def run(args):
    p=subprocess.run(args,capture_output=True,text=True,timeout=60)
    require(p.returncode==0,'UPDATE_COMMAND_FAILED')
    return p.stdout.strip()
def digest(data):return hashlib.sha256(data).hexdigest()
def current():
    release=(BASE/'current').resolve(strict=True)
    require(release.parent==BASE/'releases','CURRENT_PATH_UNEXPECTED')
    require((release/'private').resolve()==PRIVATE,'PRIVATE_LINK_UNEXPECTED')
    return release
# A single fingerprint for the settings and gateway/unit files this deployment must never rewrite.
def protected():
    files=[PRIVATE/n for n in ('backend.local.json','ai-models.json','translation-sync.json')]
    files += [BASE/'shared/private/web'/n for n in ('api-key.conf','htpasswd')]
    files += [BASE/'nginx.conf']+[pathlib.Path('/etc/systemd/system')/n for n in UNITS]
    h=hashlib.sha256()
    for f in files:h.update(str(f).encode());h.update(f.read_bytes())
    return h.hexdigest()
def containers():
    result=[]
    for name in ('yfn-postgres','yfn-qinglong','yfn-redis'):
        state=json.loads(run(['docker','inspect','--format','{{json .State}}',name]))
        require(state['Running'],'EXISTING_CONTAINER_NOT_RUNNING')
        result.append({'name':name,'startedAt':state['StartedAt']})
    return result
def services():return {name:run(['systemctl','show',name,'--property=ActiveState,MainPID,ExecMainStartTimestamp','--no-pager']) for name in UNITS}
def health():
    try:
        with urllib.request.urlopen('http://127.0.0.1:5080/api/health',timeout=3) as r:v=json.load(r)
        return v.get('status')=='ok' and v.get('mode')=='server-preview'
    except Exception:return False
def healthy_wait():
    for _ in range(20):
        if health():return True
        time.sleep(1)
    return False
def protect_baseline():
    require(protected()==P['baseline']['protectedSha256'],'SERVER_CONFIGURATION_CHANGED')
    require(current().name==P['prepared']['previousRelease'],'CURRENT_RELEASE_CHANGED')
def install():
    p=P['prepared'];protect_baseline()
    archive=BASE/'incoming'/(p['releaseId']+'.tar.gz')
    require(digest(archive.read_bytes())==p['archiveSha256'],'ARCHIVE_HASH_MISMATCH')
    release=BASE/'releases'/p['releaseId']
    require(not release.exists(),'NEW_RELEASE_ALREADY_EXISTS')
    with tarfile.open(archive) as t:
        members=t.getmembers()
        require(all(m.isfile() or m.isdir() for m in members),'UNEXPECTED_ARCHIVE_LINK')
        names={str(pathlib.PurePosixPath(m.name)) for m in members if m.isfile()}
        require(all(n=='release-manifest.json' or re.fullmatch(r'(backend|frontend)/[A-Za-z0-9_./-]+',n) for n in names),'ARTIFACT_PATH_NOT_ALLOWED')
        require(all('..' not in pathlib.PurePosixPath(m.name).parts and not m.name.startswith('/') for m in members),'ARCHIVE_PATH_NOT_ALLOWED')
        manifest=json.load(t.extractfile('./release-manifest.json'))
        require(manifest['releaseId']==p['releaseId'] and len(manifest['files'])==p['artifactCount'],'MANIFEST_MISMATCH')
        require(names=={f['name'] for f in manifest['files']}|{'release-manifest.json'},'ARTIFACT_LIST_MISMATCH')
        config=json.loads((PRIVATE/'backend.local.json').read_text(encoding='utf-8-sig'))
        models=json.loads((PRIVATE/'ai-models.json').read_text(encoding='utf-8-sig'))
        secrets=[config['LocalPreview']['Key'],config['Collection']['Target']['ClientSecret']]
        secrets += [r['secret'] for group in ('translation','jev') for r in models[group]]
        secrets += [m.group(1) for value in config['ConnectionStrings'].values() if (m:=re.search(r'Password=([^;]+)',value,re.I))]
        m=re.search(r'password=([^,]+)',config['Cache']['Redis']['Connection'],re.I)
        if m:secrets.append(m.group(1))
        for member in members:
            if member.isfile():
                data=t.extractfile(member).read()
                require(not any(s.encode() in data for s in secrets if isinstance(s,str) and len(s)>=8),'SECRET_FOUND_IN_PUBLIC_ARTIFACT')
        release.mkdir(mode=0o755)
        t.extractall(release,filter='data')
    require({str(f.relative_to(release)) for f in release.rglob('*') if f.is_file()}==names,'EXTRACTED_FILES_MISMATCH')
    for f in manifest['files']:require((release/f['name']).stat().st_size==f['bytes'],'ARTIFACT_SIZE_MISMATCH')
    require(digest((release/'backend/Yfn.Workbench.Api.dll').read_bytes())==p['apiSha256'],'API_ARTIFACT_MISMATCH')
    require(digest((release/'frontend/index.html').read_bytes())==p['indexSha256'],'WEB_ARTIFACT_MISMATCH')
    (release/'deploy').mkdir()
    shutil.copyfile(current()/'deploy/translation-sync-local.cjs',release/'deploy/translation-sync-local.cjs')
    for f in release.rglob('*'):f.chmod(0o755 if f.is_dir() else 0o644)
    (release/'private').symlink_to(PRIVATE,target_is_directory=True)
    return {'ok':True,'releaseId':p['releaseId'],'artifactCount':len(manifest['files']),'privateFilesUploaded':0,'existingSyncTransportPreserved':True,'secretScanPassed':True,'activeRelease':current().name,'servicesRestarted':False}
def switch(release):
    link=BASE/'current.next'
    require(not link.exists() and not link.is_symlink(),'CURRENT_NEXT_EXISTS')
    link.symlink_to(release,target_is_directory=True);os.replace(link,BASE/'current')
def activate():
    p=P['prepared'];protect_baseline();old=current();release=BASE/'releases'/p['releaseId']
    require((release/'private').resolve()==PRIVATE,'CANDIDATE_PRIVATE_LINK_INVALID')
    switch(release)
    try:
        run(['systemctl','restart',UNITS[0]])
        require(healthy_wait(),'NEW_API_NOT_HEALTHY')
    except Exception:
        switch(old);run(['systemctl','restart',UNITS[0]])
        return {'ok':False,'releaseId':p['releaseId'],'rolledBackTo':old.name,'rollbackHealthy':healthy_wait()}
    return {'ok':True,'releaseId':p['releaseId'],'previousRelease':old.name,'apiHealthy':True,'protectedUnchanged':protected()==P['baseline']['protectedSha256'],'containersUnchanged':containers()==P['baseline']['containers'],'services':services(),'webRestarted':False}
def request(route,body=None,auth=True):
    headers={'Host':'42.194.143.38:18080'}
    if auth:headers['Authorization']='Basic '+base64.b64encode((P['access']['username']+':'+P['access']['password']).encode()).decode()
    if body is not None:headers['Content-Type']='application/json'
    req=urllib.request.Request('http://127.0.0.1:18080'+route,data=None if body is None else json.dumps(body).encode(),headers=headers)
    try:
        with urllib.request.urlopen(req,timeout=90) as r:return r.status,r.read()
    except urllib.error.HTTPError as e:return e.code,e.read()
def verify():
    p=P['prepared'];checks=[];http=[];responses={}
    def check(name,ok):checks.append({'name':name,'ok':bool(ok)})
    def get(name,route,body=None,auth=True,wanted=200):
        status,data=request(route,body,auth);http.append({'name':name,'status':status});check(name,status==wanted);return data
    release=current();check('current-release',release.name==p['releaseId'])
    check('private-and-service-config-unchanged',protected()==P['baseline']['protectedSha256'])
    check('existing-data-services-not-restarted',containers()==P['baseline']['containers'])
    check('gateway-not-restarted',services()[UNITS[1]]==P['baseline']['services'][UNITS[1]])
    get('anonymous-gateway','/',auth=False,wanted=401)
    home=get('current-frontend','/');check('served-current-index',digest(home)==p['indexSha256'])
    check('healthy-api',json.loads(get('health','/api/health')).get('mode')=='server-preview')
    for prefix in ('SalesView-','OverviewView-','DiagnosticsView-'):
        files=list((release/'frontend/assets').glob(prefix+'*.js'));require(len(files)==1,'FEATURE_ASSET_NOT_UNIQUE')
        data=get(prefix,'/assets/'+files[0].name);check(prefix+'current-bytes',data==files[0].read_bytes())
    options=json.loads(get('sales-options','/api/sales/options'))
    sites=options['sites']['options'];require(bool(sites),'NO_SITE_FOR_TARGETED_CHECK')
    site=next((r['id'] for r in sites if r['id']=='49'),sites[0]['id'])
    end=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).date()-datetime.timedelta(days=1)
    start=end-datetime.timedelta(days=29)
    dates={'preset':'custom','startDate':str(start),'endDate':str(end),'displayCurrency':'CNY','siteIds':[site],'shopIds':[],'ownerIds':[],'comparisonEnabled':False}
    adsq={**dates,'adType':'all','campaignState':'all','targetingMode':'all','campaignText':'','campaignIds':[],'portfolioIds':[],'asinText':'','skuText':''}
    ads=json.loads(get('advertising-trend','/api/ads/overview/query',adsq));responses['ads']=ads
    totals=(ads.get('item') or {}).get('totals',[]);series=(ads.get('item') or {}).get('trend',[])
    points=[point for s in series for point in s['points']]
    known=[point for point in points if point['metrics']['cost']['value'] is not None]
    check('advertising-has-known-daily-cost',bool(known))
    comparisons=[]
    for s in series:
        values=[x['metrics']['cost']['value'] for x in s['points']]
        total=next((x['metrics']['cost']['value'] for x in totals if x['currency']==s['currency']),None)
        if total is not None and values and all(x is not None for x in values):
            amount=sum(decimal.Decimal(x) for x in values);equal=amount==decimal.Decimal(total)
            check('daily-cost-matches-total-'+str(s['currency']),equal)
            comparisons.append({'currency':s['currency'],'dailyCost':str(amount),'totalCost':total,'equal':equal})
    salesq={**dates,'source':'salesAnalysis','includeToday':False,'categoryIds':[],'termField':'asin','asinSkuTerms':[],'sort':None,'page':1,'pageSize':1}
    sales=json.loads(get('sales-identity','/api/sales/salesAnalysis/query',salesq));responses['sales']=sales
    rows=sales.get('rows',[])
    check('sales-exact-diagnostic-identity',bool(rows) and all(r['identity'].get('sourceAccount') and r['identity'].get('marketId') and r['identity'].get('asin') for r in rows))
    return {'ok':all(c['ok'] for c in checks),'releaseId':release.name,'checks':checks,'http':http,'sample':{'siteId':site,'startDate':str(start),'endDate':str(end),'adPointCount':len(points),'knownCostDays':len(known),'costComparisons':comparisons,'salesRows':len(rows)},'responses':responses,'modelCalls':0,'collectionDispatches':0,'browserChecked':False}
def feature_contracts():
    sql="""SELECT json_build_object(
      'agingColumns',(SELECT count(*) FROM information_schema.columns WHERE table_schema='mart' AND table_name='fba_inventory_current' AND column_name IN ('purchase_cost','first_leg_cost','age_0_30','age_31_60','age_61_90','age_91_180','age_over_180')),
      'providerColumn',EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='ops' AND table_name='keyword_monitor_configuration' AND column_name='provider_id'),
      'providerView',to_regclass('mart.keyword_rank_daily_by_provider') IS NOT NULL,
      'scopes',(SELECT coalesce(json_agg(s),'[]'::json) FROM (SELECT project_id,site_code,provider_id FROM ops.keyword_monitor_configuration ORDER BY project_id,site_code LIMIT 20) s),
      'configurationFingerprint',(SELECT md5(coalesce(jsonb_agg(to_jsonb(c) ORDER BY project_id,site_code),'[]'::jsonb)::text) FROM ops.keyword_monitor_configuration c));"""
    value=json.loads(run(['docker','exec','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000','yfn-postgres','psql','-XAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data','-c',sql]))
    require(value['agingColumns']==7 and value['providerColumn'] and value['providerView'],'FEATURE_MIGRATIONS_NOT_INSTALLED')
    return value
def expected_keyword_history(q,asins,start,end):
    def literal(value):return "'"+str(value).replace("'","''")+"'"
    sql=f"""SELECT coalesce(json_agg(s ORDER BY asin,date),'[]'::json) FROM (
      SELECT DISTINCT ON (asin,source_date) asin,to_char(source_date,'YYYY-MM-DD') AS date,
        total_rank AS "totalRank",page,page_rank AS "pageRank",provider_id AS "providerId"
      FROM mart.keyword_rank_daily_by_provider
      WHERE project_id={literal(q['projectId'])} AND site_code={literal(q['siteCode'])}
        AND keyword={literal(q['keyword'])} AND position_type={literal(q['position'])}
        AND asin IN ({','.join(literal(a) for a in asins)})
        AND source_date BETWEEN {literal(start)}::date AND {literal(end)}::date
        AND provider_id IN ('sorftime-legacy','xydc')
        AND (total_rank IS NOT NULL OR page IS NOT NULL OR page_rank IS NOT NULL)
      ORDER BY asin,source_date,CASE WHEN provider_id='sorftime-legacy' THEN 0 ELSE 1 END
    ) s;"""
    return json.loads(run(['docker','exec','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000','yfn-postgres','psql','-XAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data','-c',sql]))
def verify_inventory_keywords():
    p=P['prepared'];checks=[];http=[];responses=[]
    def check(name,ok):checks.append({'name':name,'ok':bool(ok)})
    def get(name,route,wanted=200,auth=True,keep=False):
        status,data=request(route,auth=auth);http.append({'name':name,'status':status});check(name,status==wanted)
        if keep:responses.append({'route':route,'status':status,'body':json.loads(data)})
        return data
    release=current();check('current-release',release.name==p['releaseId'])
    check('private-and-service-config-unchanged',protected()==P['baseline']['protectedSha256'])
    check('existing-data-services-not-restarted',containers()==P['baseline']['containers'])
    check('gateway-not-restarted',services()[UNITS[1]]==P['baseline']['services'][UNITS[1]])
    check('feature-database-contracts-and-config-preserved',feature_contracts()==P['baseline']['featureContracts'])
    check('running-api-binary',digest((release/'backend/Yfn.Workbench.Api.dll').read_bytes())==p['apiSha256'])
    get('anonymous-gateway','/',wanted=401,auth=False)
    check('served-current-index',digest(get('current-frontend','/'))==p['indexSha256'])
    check('healthy-api',json.loads(get('health','/api/health')).get('mode')=='server-preview')
    for prefix in ('InventoryAgingView-','FbaInventoryView-','OperationsView-'):
        files=list((release/'frontend/assets').glob(prefix+'*.js'));require(len(files)==1,'FEATURE_ASSET_NOT_UNIQUE')
        data=get(prefix,'/assets/'+files[0].name);check(prefix+'current-bytes',data==files[0].read_bytes())
    check('aging-deep-link-current',digest(get('aging-deep-link','/inventory/aging'))==p['indexSha256'])
    options=json.loads(get('fba-options','/api/inventory/fba/options'))
    check('fba-five-aging-fields',all('"'+key+'"' in json.dumps(options) for key in ('age0To30','age31To60','age61To90','age91To180','ageOver180')))
    aging=json.loads(get('inventory-aging','/api/inventory/aging?shop=all&region=all',keep=True))
    check('aging-cny-five-buckets',aging.get('currency')=='CNY' and aging.get('unit')=='yuan' and len(aging.get('buckets',[]))==5)
    previous=P['localVerified']['aging'];same_snapshot=aging.get('asOf')==previous['asOf']
    if same_snapshot:
        check('aging-same-snapshot-same-values',aging['rowCount']==previous['rowCount'] and aging['summary']['inventoryValue']['value']==previous['inventoryValue'] and aging['quality']['ageBalanceMismatchRows']==previous['ageBalanceMismatchRows'])
    check('aging-source-quality-not-hidden',aging['quality']['ageBalanceMismatchRows']==0 or (aging['completeness']=='partial' and 'ageBalanceMismatch' in aging['warnings']))
    sample=None;scopes=[];rank_samples=[]
    for original in P['baseline']['featureContracts']['scopes']:
        project=original['project_id'];site=original['site_code']
        state=json.loads(get('keyword-config-'+site,'/api/operations/keyword-monitoring/config/'+project+'/'+site,keep=True));config=state['config']
        check('keyword-provider-'+site,config['providerId']==original['provider_id'])
        scopes.append({'projectId':project,'siteCode':site,'providerId':config['providerId'],'asins':len(config['asins']),'keywords':len(config['keywords'])})
        if config['keywords'] and (sample is None or site=='DE'):sample=(project,site,config)
    require(sample is not None,'NO_KEYWORD_SCOPE_FOR_ACCEPTANCE')
    project,site,config=sample
    keyword=P['localHistory']['keyword'] if P.get('profile')=='keyword-history' else config['keywords'][0]
    require(keyword in config['keywords'],'ACCEPTANCE_KEYWORD_NOT_CONFIGURED')
    for position in ('or','sbv'):
        q={'projectId':project,'siteCode':site,'keyword':keyword,'position':position,'providerId':config['providerId']}
        value=json.loads(get('keyword-ranks-'+position,'/api/operations/keyword-monitoring/ranks?'+urllib.parse.urlencode(q),keep=True))
        check('keyword-ranks-combined-history-'+position,value['providerId']==config['providerId'] and value['position']==position and all(r['providerId'] in ('sorftime-legacy','xydc') for r in value['rows']) and len({(r['asin'],r['date']) for r in value['rows']})==len(value['rows']))
        if P.get('profile')=='keyword-history':
            expected=expected_keyword_history(q,config['asins'],value['range']['from'],value['range']['to'])
            actual=[{k:r[k] for k in ('asin','date','totalRank','page','pageRank','providerId')} for r in value['rows']]
            check('keyword-history-sql-equal-'+position,actual==expected)
            check('keyword-history-visible-'+position,bool(expected) and len(actual)>0)
            check('keyword-history-other-provider-retained-'+position,any(r['providerId']!=config['providerId'] for r in actual))
            check('keyword-history-real-dates-'+position,value['dates']==sorted({r['date'] for r in expected}))
        rank_samples.append({'position':position,'keyword':keyword,'providerId':value['providerId'],'rows':len(value['rows']),'dates':len(value['dates']),'sourceDates':value['dates'],'rowProviders':sorted({r['providerId'] for r in value['rows']})})
    q['position']='or';q['providerId']='xydc' if config['providerId']=='sorftime-legacy' else 'sorftime-legacy'
    stale=json.loads(get('stale-provider-rejected','/api/operations/keyword-monitoring/ranks?'+urllib.parse.urlencode(q),wanted=409,keep=True))
    check('stale-provider-code',stale.get('code')=='configurationChanged')
    return {'ok':all(c['ok'] for c in checks),'releaseId':release.name,'checks':checks,'http':http,'sample':{'aging':{'asOf':aging['asOf'],'rowCount':aging['rowCount'],'inventoryValue':aging['summary']['inventoryValue']['value'],'mismatchRows':aging['quality']['ageBalanceMismatchRows'],'sameSnapshotAsLocal':same_snapshot},'scopes':scopes,'ranks':rank_samples},'responses':responses,'modelCalls':0,'collectionDispatches':0,'configurationWrites':0,'browserChecked':False}
def verify_fba_review():
    p=P['prepared'];checks=[];http=[];responses=[]
    def check(name,ok):checks.append({'name':name,'ok':bool(ok)})
    def get(name,route,wanted=200,auth=True,keep=False):
        status,data=request(route,auth=auth);http.append({'name':name,'status':status});check(name,status==wanted)
        if keep:responses.append({'route':route,'status':status,'body':json.loads(data)})
        return data
    def api(name,route,q=None,wanted=200):
        return json.loads(get(name,route+('?' + urllib.parse.urlencode(q) if q else ''),wanted=wanted,keep=True))
    release=current();check('current-release',release.name==p['releaseId'])
    check('private-and-service-config-unchanged',protected()==P['baseline']['protectedSha256'])
    check('existing-data-services-not-restarted',containers()==P['baseline']['containers'])
    check('gateway-not-restarted',services()[UNITS[1]]==P['baseline']['services'][UNITS[1]])
    check('running-api-binary',digest((release/'backend/Yfn.Workbench.Api.dll').read_bytes())==p['apiSha256'])
    get('anonymous-gateway','/',wanted=401,auth=False)
    check('served-current-index',digest(get('current-frontend','/'))==p['indexSha256'])
    check('healthy-api',json.loads(get('health','/api/health')).get('mode')=='server-preview')
    for prefix in ('FbaInventoryView-','DailyReviewView-','PerformanceGoalsView-'):
        files=list((release/'frontend/assets').glob(prefix+'*.js'));require(len(files)==1,'FEATURE_ASSET_NOT_UNIQUE')
        check(prefix+'current-bytes',get(prefix,'/assets/'+files[0].name)==files[0].read_bytes())
    for route in ('/inventory/fba/distribution','/goals/performance','/operations/daily-review'):
        check(route+'-current-index',digest(get(route,route))==p['indexSha256'])
    api('goals-options','/api/performance-goals/options')
    get('original-fba-options','/api/inventory/fba/options')
    options=api('distribution-options','/api/inventory/fba/distribution/options')
    pool=next((s for s in options['scopes'] if (s['warehouseName'] or '').startswith('AZ01EU:')),None)
    require(pool is not None,'FBA_SAMPLE_POOL_UNAVAILABLE')
    q={'sourceAccount':pool['sourceAccount'],'warehouseId':pool['warehouseId'],'text':'','page':1,'pageSize':25}
    stock=api('distribution-list','/api/inventory/fba/distribution/query',q)
    product=next((r for r in stock['rows'] if r['sellable'] is not None and decimal.Decimal(r['sellable'])>0 and len(r['countries'])>1),None)
    require(product is not None,'FBA_SAMPLE_PRODUCT_UNAVAILABLE')
    check('latest-confirmed-day',stock['scope']['reportDate']==pool['reportDate'])
    check('country-stock-sum',sum(decimal.Decimal(c['sellable']) for c in product['countries'] if c['sellable'] is not None)==decimal.Decimal(product['sellable']))
    check('country-shares-sum',abs(sum(decimal.Decimal(str(c['sellableShare'])) for c in product['countries'] if c['sellableShare'] is not None)-1)<decimal.Decimal('0.000000000001'))
    dq={'sourceAccount':q['sourceAccount'],'warehouseId':q['warehouseId'],'key':product['key'],'snapshotVersion':stock['scope']['snapshotVersion']}
    detail=api('distribution-detail','/api/inventory/fba/distribution/detail',dq)
    check('detail-exact-identity',detail['identity']==product['identity'] and detail['scope']['snapshotVersion']==dq['snapshotVersion'])
    balances=[r for r in detail['ledger'] if r['disposition']=='SELLABLE']
    check('detail-confirmed-stock',all(r['endingBalance'] is not None for r in balances) and sum(decimal.Decimal(r['endingBalance']) for r in balances)==decimal.Decimal(product['sellable']))
    check('later-events-separate',all(r['period']==('snapshotDay' if r['reportDate']==pool['reportDate'] else 'afterSnapshot') for r in detail['movements']))
    net_ok=True
    if not detail['movementsTruncated'] and pool['reportDate'] not in detail['movementCoverage']['missingDates']:
        for r in detail['reconciliation']:
            events=[m for m in detail['movements'] if m['period']=='snapshotDay' and m['country']==r['country'] and m['disposition']==r['disposition']]
            if all(m['quantity'] is not None for m in events):net_ok=net_ok and r['movementNetChange'] is not None and decimal.Decimal(r['movementNetChange'])==sum(decimal.Decimal(m['quantity']) for m in events)
            if r['ledgerNetChange'] is not None and r['movementNetChange'] is not None:net_ok=net_ok and decimal.Decimal(r['difference'])==decimal.Decimal(r['ledgerNetChange'])-decimal.Decimal(r['movementNetChange'])
        check('same-day-reconciliation-arithmetic',net_ok)
    stale=api('stale-snapshot','/api/inventory/fba/distribution/detail',{**dq,'snapshotVersion':'read-only-stale-check'},wanted=409)
    check('stale-snapshot-code',stale.get('code')=='staleSnapshot')
    wrong=api('wrong-key-scope','/api/inventory/fba/distribution/detail',{**dq,'warehouseId':'not-the-key-warehouse'},wanted=400)
    check('wrong-key-scope-code',wrong.get('code')=='invalidIdentity')
    dr_options=api('daily-review-options','/api/daily-review/options')
    shop=next((s for s in dr_options['shops'] if s['siteCode']=='DE'),None)
    require(shop is not None,'DAILY_REVIEW_SAMPLE_SHOP_UNAVAILABLE')
    drq={'sourceAccount':shop['sourceAccount'],'marketId':shop['marketId'],'endDate':dr_options['defaultEndDate'],'displayCurrency':'original'}
    screen=api('daily-review-screening','/api/daily-review/screening',drq)
    require(bool(screen['rows']),'DAILY_REVIEW_SAMPLE_EMPTY')
    asin=screen['rows'][0]['asin'];drq['asin']=asin
    workspace=api('daily-review-asin','/api/daily-review/asin',drq)
    check('daily-review-exact-asin',workspace['queryEcho']['asin']==asin and workspace['queryEcho']['marketId']==drq['marketId'])
    check('daily-review-three-paths',bool(workspace['nodes']) and bool(workspace['tables']))
    advertising=api('daily-review-advertising','/api/daily-review/advertising',{**drq,'level':'campaign','adType':'SP','page':1,'pageSize':100})
    check('daily-review-advertising-identity',advertising['queryEcho']['asin']==asin and advertising['queryEcho']['level']=='campaign')
    return {'ok':all(c['ok'] for c in checks),'releaseId':release.name,'checks':checks,'http':http,
        'sample':{'fba':{'scope':stock['scope'],'products':stock['totalRows'],'totals':stock['totals'],'identity':product['identity'],'sellable':product['sellable'],'countries':product['countries'],'ledgerRows':len(detail['ledger']),'movementRows':detail['totalMovementRows'],'afterSnapshot':sum(r['period']=='afterSnapshot' for r in detail['movements']),'reconciliationStates':[r['state'] for r in detail['reconciliation']]},
        'dailyReview':{'query':drq,'screeningRows':len(screen['rows']),'nodes':len(workspace['nodes']),'tables':len(workspace['tables']),'advertisingTables':len(advertising['tables'])}},
        'responses':responses,'modelCalls':0,'collectionDispatches':0,'configurationWrites':0,'browserChecked':False}

def main():
    expected=P.get('machineFingerprint') or P['prepared']['machineFingerprint']
    require(digest(pathlib.Path('/etc/machine-id').read_bytes())==expected,'HOST_IDENTITY_CHANGED')
    require(json.loads((BASE/'deployment-owner.json').read_text())['machineFingerprint']==expected,'DEPLOYMENT_OWNER_CHANGED')
    if P['mode']=='preflight':
        release=current();require(health(),'CURRENT_API_NOT_HEALTHY')
        for name in UNITS:require(run(['systemctl','is-active',name])=='active','CURRENT_SERVICE_NOT_ACTIVE')
        result={'ok':True,'machineFingerprint':expected,'releaseId':release.name,'protectedSha256':protected(),'containers':containers(),'services':services(),'apiHealthy':True}
        if P.get('profile') in ('inventory-keyword','keyword-history'):result['featureContracts']=feature_contracts()
    elif P['mode']=='install':result=install()
    elif P['mode']=='activate':result=activate()
    elif P['mode']=='verify':result=verify_joint() if P.get('profile')=='joint-release' else verify_fba_review() if P.get('profile')=='fba-review' else verify_inventory_keywords() if P.get('profile') in ('inventory-keyword','keyword-history') else verify()
    else:raise RuntimeError('UNKNOWN_UPDATE_MODE')
    print(json.dumps(result))
try:main()
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'REMOTE_UPDATE_FAILED_DETAILS_REDACTED_CHECK_STATE'
    print(code,file=sys.stderr);sys.exit(1)
