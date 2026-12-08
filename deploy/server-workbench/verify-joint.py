# Injected into update.py only for the authorized joint-release acceptance profile.
def verify_joint():
    p=P['prepared'];checks=[];http=[];responses=[]
    def check(name,ok):checks.append({'name':name,'ok':bool(ok)})
    def get(name,route,auth=True,wanted=200):
        status,data=request(route,auth=auth);http.append({'name':name,'status':status});check(name,status==wanted);return data
    def api(name,route,q=None):
        if q:route+='?'+urllib.parse.urlencode(q)
        value=json.loads(get(name,route));responses.append({'route':route,'method':'GET','status':http[-1]['status'],'body':value});return value
    release=current();check('current-release',release.name==p['releaseId'])
    check('rotated-private-config-preserved',protected()==P['baseline']['protectedSha256'])
    check('data-containers-not-restarted',containers()==P['baseline']['containers'])
    check('gateway-not-restarted-by-publication',services()[UNITS[1]]==P['baseline']['services'][UNITS[1]])
    get('anonymous-gateway','/',auth=False,wanted=401)
    check('served-current-index',digest(get('current-frontend','/'))==p['indexSha256'])
    check('healthy-api',json.loads(get('health','/api/health')).get('mode')=='server-preview')
    for prefix,route in [('SalesPersonnelView-','/sales-personnel'),('DailyReviewView-','/operations/daily-review'),('PerformanceGoalsView-','/goals/performance')]:
        assets=list((release/'frontend/assets').glob(prefix+'*.js'));require(len(assets)==1,'JOINT_FEATURE_ASSET_NOT_UNIQUE')
        check(prefix+'current-bytes',get(prefix,'/assets/'+assets[0].name)==assets[0].read_bytes())
        check(route+'current-index',digest(get(route,route))==p['indexSha256'])
    settings=api('personnel-settings','/api/sales-personnel/settings')
    months=api('personnel-months','/api/sales-personnel/months')
    rows=api('personnel-rows','/api/sales-personnel/rows',{'month':'2026-09'})
    boundary='YfnJointReleaseReadOnlyPreview';book=base64.b64decode(P['referenceWorkbook'],validate=True)
    body=('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="reference.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n').encode()+book+('\r\n--'+boundary+'--\r\n').encode()
    headers={'Host':'42.194.143.38:18080','Authorization':'Basic '+base64.b64encode((P['access']['username']+':'+P['access']['password']).encode()).decode(),'Content-Type':'multipart/form-data; boundary='+boundary}
    route='/api/sales-personnel/imports/preview';req=urllib.request.Request('http://127.0.0.1:18080'+route,data=body,headers=headers)
    try:
        with urllib.request.urlopen(req,timeout=90) as r:status=r.status;data=r.read()
    except urllib.error.HTTPError as e:status=e.code;data=e.read()
    http.append({'name':'personnel-readonly-preview','status':status});check('personnel-readonly-preview',status==200)
    preview=json.loads(data);responses.append({'route':route,'method':'POST','status':status,'body':preview})
    check('reference-columns-and-total',preview.get('totalRows')==2377 and len(preview.get('columns',[]))==15)
    check('preview-filter-conserves-rows',preview.get('retainedRows',0)+preview.get('filteredRows',0)==2377)
    check('preview-no-validation-errors',preview.get('errors')==[] and preview.get('missingFields')==[])
    check('preview-settings-unchanged',api('personnel-settings-after-preview','/api/sales-personnel/settings')==settings)
    options=api('daily-review-options','/api/daily-review/options')
    shop=next((s for s in options['shops'] if s['sourceAccount']=='jijia-main' and s['marketId']=='49'),None)
    require(shop is not None,'JOINT_REVIEW_SAMPLE_SHOP_MISSING')
    scope={'sourceAccount':shop['sourceAccount'],'marketId':shop['marketId'],'endDate':options['defaultEndDate'],'displayCurrency':'original'}
    screen=api('daily-review-screening','/api/daily-review/screening',scope);require(bool(screen['rows']),'JOINT_REVIEW_SAMPLE_EMPTY')
    asin=next((r['asin'] for r in screen['rows'] if r['asin']=='B0DHN79DMW'),screen['rows'][0]['asin']);scope['asin']=asin
    work=api('daily-review-asin','/api/daily-review/asin',scope)
    ids={n['id'] for n in work['nodes']}
    check('full-sales-profit-advertising-branches',{'S-normal','S-low','P-profit','P-loss','P-even','R-refund','R-both','R-ads','R-pricing','R-even','C4-zero','C4-positive','C5'}.issubset(ids))
    check('nine-price-matrix-branches',sum(n.startswith('P1-') for n in ids)==9)
    check('branch-parents-exist',all(parent in ids for n in work['nodes'] for parent in n['parents']))
    campaigns=api('daily-review-campaigns','/api/daily-review/advertising',{**scope,'level':'campaign'})
    drill=next((r['drill'] for t in campaigns['tables'] for r in t['rows'] if (r.get('drill') or {}).get('level')=='target'),None)
    require(drill is not None,'JOINT_REVIEW_CAMPAIGN_DRILL_MISSING')
    targetQ={**scope,**{k:v for k,v in drill.items() if v is not None}}
    targets=api('daily-review-targets','/api/daily-review/advertising',targetQ)
    targetTable=next(t for t in targets['tables'] if t['id']=='targets')
    check('target-fourteen-day-fields',{'clicks14','orders14','cvr14','coverage14'}.issubset({c['key'] for c in targetTable['columns']}))
    deep=next((r['drill'] for r in targetTable['rows'] if (r.get('drill') or {}).get('level')=='searchTerm'),None)
    require(deep is not None,'JOINT_REVIEW_TARGET_DRILL_MISSING')
    deepQ={**scope,**{k:v for k,v in deep.items() if v is not None}}
    terms=api('daily-review-search-terms','/api/daily-review/advertising',deepQ)
    check('exact-advertising-chain',all(terms['queryEcho'].get(k)==v for k,v in deepQ.items()))
    goalOptions=api('goal-options','/api/performance-goals/options')
    today=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).date()
    dashboard=api('goal-quarter-dashboard','/api/performance-goals/dashboard',{'year':today.year,'quarter':(today.month-1)//3+1})
    check('goal-current-year',dashboard['scope']['year']==today.year)
    check('goal-cny-only',dashboard['currency']['requested']=='CNY')
    return {'ok':all(c['ok'] for c in checks),'releaseId':release.name,'checks':checks,'http':http,'responses':responses,'sample':{'personnel':{'existingRows':rows['totalRows'],'previewTotal':preview['totalRows'],'retainedRows':preview['retainedRows'],'filteredRows':preview['filteredRows']},'dailyReview':{'scope':scope,'screeningRows':len(screen['rows']),'nodes':len(work['nodes']),'campaign':drill,'target':deep,'targetRows':len(targetTable['rows']),'termTables':len(terms['tables'])},'goals':{'people':len(dashboard['people']),'actualScope':dashboard['actualScope'],'currency':dashboard['currency']['requested']}},'businessWrites':0,'collectionDispatches':0,'modelCalls':0,'browserChecked':False}
