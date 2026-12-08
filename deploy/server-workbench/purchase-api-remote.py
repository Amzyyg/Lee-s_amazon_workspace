# Appended to reviewed agent-ui + workflow helpers; this batch restarts API only.
def sql(text, readonly=True):
    args=['docker','exec','-i','-e','PGOPTIONS=-c statement_timeout=120000'+(' -c default_transaction_read_only=on' if readonly else ''),'yfn-postgres','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data']
    r=subprocess.run(args,input=text,text=True,capture_output=True,timeout=150)
    need(r.returncode==0,'DATABASE_STEP_FAILED_RECONCILE');return r.stdout.strip()
def dbstate():
    return json.loads(sql("SELECT json_build_object('database',current_database(),'purchaseView',to_regclass('core.domestic_inventory_purchase_fields') IS NOT NULL,'columns',(SELECT json_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='mart' AND table_name='domestic_inventory_current'),'rows',(SELECT count(*) FROM mart.domestic_inventory_current),'reader',has_table_privilege('yfn_reader','mart.domestic_inventory_current','SELECT'));"))
def api_read(route,body=None):
    need(route.startswith(('/api/inventory/domestic/','/api/overview/anomalies')) or route=='/api/health','ROUTE_NOT_ALLOWED')
    key=read_json(PRIVATE/'backend.local.json')['LocalPreview']['Key'];headers={'X-Yfn-Local-Key':key,'X-Yfn-Internal-Service':'agent','Content-Type':'application/json','Connection':'close'}
    req=urllib.request.Request('http://127.0.0.1:5080'+route,headers=headers,data=None if body is None else json.dumps(body).encode(),method='GET' if body is None else 'POST')
    try:
        with urllib.request.urlopen(req,timeout=120) as r:return json.load(r)
    except Exception:raise RuntimeError('API_READ_FAILED_DETAILS_REDACTED')
def preserved(p, expected, changed=False):
    host_guard(p);need(current_release()==expected,'CURRENT_CHANGED');need(private_summary()==p['agentPrivate'],'PRIVATE_CHANGED')
    states={u:service(u) for u in UNITS}
    for u in UNITS:
        need(states[u]['ActiveState']=='active','SERVICE_NOT_ACTIVE')
        if u!=UNITS[0] or not changed:need(states[u]==p['services'][u],'UNEXPECTED_SERVICE_CHANGE')
    need(container_states()==p['containers'],'CONTAINERS_CHANGED');return states
def runphase(phase,p):
    if phase=='preflight':
        r=preflight(p);r['databaseState']=dbstate();need(r['databaseState']['database']=='yfn_data' and r['databaseState']['reader'],'DATABASE_IDENTITY_INVALID');return r
    prev=pathlib.Path(p['previous']);inc=BASE/'incoming'/p['releaseId'];dest=BASE/'releases'/p['releaseId']
    if phase=='migrate':
        preserved(p,prev);before=dbstate();need(before==p['databaseState'],'DATABASE_SCHEMA_CHANGED')
        if before['purchaseView']:
            need(before['columns'][-2:]==['po_quantity','purchase_quantity'],'PARTIAL_MIGRATION');return {'alreadyApplied':True,'databaseState':before}
        need('po_quantity' not in before['columns'],'PARTIAL_MIGRATION')
        source=p['migration'];need(sha(source.encode())==p['migrationSha256'],'MIGRATION_HASH_CHANGED')
        snapshot="SET LOCAL statement_timeout='120s'; CREATE TEMP TABLE before_domestic ON COMMIT DROP AS SELECT to_jsonb(d) AS row FROM mart.domestic_inventory_current d;"
        guard="""DO $guard$ BEGIN IF EXISTS ((SELECT row FROM before_domestic EXCEPT ALL SELECT to_jsonb(d)-'po_quantity'-'purchase_quantity' FROM mart.domestic_inventory_current d) UNION ALL (SELECT to_jsonb(d)-'po_quantity'-'purchase_quantity' FROM mart.domestic_inventory_current d EXCEPT ALL SELECT row FROM before_domestic)) THEN RAISE EXCEPTION 'OLD_FIELDS_OR_GRAIN_CHANGED'; END IF; IF EXISTS(SELECT 1 FROM core.domestic_inventory_purchase_fields GROUP BY batch_id,page_no,ordinal HAVING count(*)>1) THEN RAISE EXCEPTION 'PURCHASE_GRAIN_DUPLICATE'; END IF; END $guard$;"""
        need(source.count('BEGIN;')==1 and source.count('COMMIT;')==1,'MIGRATION_SHAPE_CHANGED')
        sql(source.replace('BEGIN;','BEGIN;\n'+snapshot).replace('COMMIT;',guard+'\nCOMMIT;'),False)
        after=dbstate();need(after['purchaseView'] and after['columns']==before['columns']+['po_quantity','purchase_quantity'],'MIGRATION_NOT_COMPLETE')
        return {'applied':True,'originalRowsAndValuesPreservedInTransaction':True,'databaseState':after,'noBusinessDML':True}
    if phase=='upload':
        preserved(p,prev);need(not inc.exists(),'INCOMING_EXISTS_NO_REPLAY');data=sys.stdin.buffer.read(p['archiveBytes']+1);files=archive_files(p,data);inc.mkdir(mode=0o700);(inc/'release.tar.gz').write_bytes(data);return {'archiveSHA256':sha(data),'members':len(files),'privateUpload':0}
    if phase=='install':
        preserved(p,prev);need(not dest.exists(),'CANDIDATE_EXISTS');files=archive_files(p,(inc/'release.tar.gz').read_bytes());dest.mkdir()
        for item in prev.iterdir():
            if item.name in ('private','release-manifest.json'):continue
            if item.is_dir():shutil.copytree(item,dest/item.name,symlinks=True)
            else:shutil.copy2(item,dest/item.name)
        for n,data in files.items():
            target=dest/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data);target.chmod(0o644)
        (dest/'private').symlink_to(PRIVATE,target_is_directory=True)
        expected={**p['preservedPublic'],**p['manifest']['files'],'release-manifest.json':{'bytes':p['manifestBytes'],'sha256':p['manifestSha256']}}
        need(public_manifest(dest)==expected,'CANDIDATE_FILES_DIFFER');preserved(p,prev)
        return {'candidate':str(dest),'frontendAndAgentPreserved':True,'filesChecked':len(expected),'servicesRestarted':[]}
    if phase=='activate':
        preserved(p,prev);need(dbstate()['purchaseView'],'MIGRATION_REQUIRED');idle_guard(p);time.sleep(2);idle_guard(p)
        expected={**p['preservedPublic'],**p['manifest']['files'],'release-manifest.json':{'bytes':p['manifestBytes'],'sha256':p['manifestSha256']}};need(public_manifest(dest)==expected,'CANDIDATE_CHANGED')
        save(inc/'activation-started.json',{'previous':str(prev),'candidate':str(dest)})
        try:
            switch(dest,p);command(['systemctl','restart',UNITS[0]],timeout=60)
            ready=False
            for _ in range(30):
                try:
                    if api_read('/api/health').get('status')=='ok':ready=True;break
                except RuntimeError:pass
                time.sleep(1)
            need(ready,'API_HEALTH_FAILED');states=preserved(p,dest,True);need(states[UNITS[0]]['MainPID']!=p['services'][UNITS[0]]['MainPID'],'API_NOT_RESTARTED');need(pathlib.Path('/proc/'+states[UNITS[0]]['MainPID']+'/cwd').resolve()==dest/'backend','WRONG_API_DIRECTORY')
            return {'activated':True,'services':states,'onlyApiRestarted':True,'privatePreserved':True,'migrationRetained':True}
        except Exception:
            switch(prev,p);command(['systemctl','restart',UNITS[0]],timeout=60);raise RuntimeError('ACTIVATION_FAILED_CODE_ROLLED_BACK_MIGRATION_RETAINED')
    if phase=='verify':
        states=preserved(p,dest,True);options=api_read('/api/inventory/domestic/options');need('poQuantity' in options['columns'] and 'purchaseQuantity' in options['columns'],'NEW_COLUMNS_NOT_PUBLISHED')
        sample=json.loads(sql("SELECT row_to_json(s) FROM (SELECT source_account,sku,sum(po_quantity)::text po,sum(purchase_quantity)::text purchase,count(*) rows FROM mart.domestic_inventory_current WHERE po_quantity IS NOT NULL OR purchase_quantity IS NOT NULL GROUP BY source_account,sku ORDER BY (sku='sku4F0055O_4-JP') DESC,source_account,sku LIMIT 1)s;"));need(sample,'NO_PURCHASE_SAMPLE')
        q={'sourceAccount':sample['source_account'],'exactIdentity':{'sourceAccount':sample['source_account'],'sku':sample['sku'],'warehouseId':None,'asin':None,'msku':None,'fnsku':None},'warehouseIds':[],'categoryIds':[],'ownerIds':[],'text':'','stockPresence':'all','sort':None,'page':1,'pageSize':50}
        rows=api_read('/api/inventory/domestic/query',q);skus=api_read('/api/inventory/domestic/skus',q)
        import decimal
        need(rows['total']==sample['rows'] and rows['total']<=50,'SAMPLE_ROW_COUNT_CHANGED')
        for field,key in [('poQuantity','po'),('purchaseQuantity','purchase')]:
            vals=[decimal.Decimal(x['quantities'][field]) for x in rows['rows'] if x['quantities'][field] is not None];actual=sum(vals) if vals else None;wanted=decimal.Decimal(sample[key]) if sample[key] is not None else None;need(actual==wanted,'API_PURCHASE_TOTAL_MISMATCH')
        summaries={};responses={'options':options,'domestic':rows,'skus':skus}
        for section in ['turnover','profit','advertising']:
            route='/api/overview/anomalies?section='+section+'&region=all&rule=all&page=1&pageSize=25';v=api_read(route);counts=v.get('ruleMatchCounts');need(isinstance(counts,dict) and counts.get('all')==v['total'] and all(isinstance(n,int) and n>=0 for n in counts.values()),'RULE_COUNTS_MISSING');need(all(c in counts for x in v['rows'] for c in x['ruleCodes']),'ROW_RULE_UNKNOWN');responses[section]=v;summaries[section]={'total':v['total'],'pageRows':len(v['rows']),'counts':counts,'completeness':v['completeness']}
        preserved(p,dest,True);return {'verified':True,'databaseState':dbstate(),'purchaseSample':sample,'domesticRows':len(rows['rows']),'ruleCounts':summaries,'services':states,'responses':responses,'modelCalls':0,'collectorCalls':0}
    raise RuntimeError('UNKNOWN_PHASE')
def purchase_main(phase,p):
    try:r={'ok':True,'phase':phase,'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),**runphase(phase,p)}
    except Exception as e:r={'ok':False,'phase':phase,'code':str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'STEP_FAILED_DETAILS_REDACTED','reconcileBeforeRetry':True}
    print(json.dumps(r,ensure_ascii=False))
