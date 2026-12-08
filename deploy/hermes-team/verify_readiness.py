"""Additional live acceptance; executed after verify_business definitions via stdin."""
async def readiness(session):
    roles=json.loads((ROOT/'installation-receipt.json').read_text())['profiles']
    assert all(hashlib.sha256((Path('/opt/data/profiles')/r/'skills/yfn-readonly-queries/SKILL.md').read_bytes()).hexdigest()=='c8d57034e8ebd4f9a7b7c60302ad59d91c463bef7e56b096efe04ac68376d2b8' for r in roles)
    ledger=await verify_dataset(session,'fba_daily_ledger');assert ledger['status']=='PASS';print(json.dumps(ledger),flush=True)
    rejected=await call(session,'aggregate',{'dataset':'fba_daily_ledger','group_by':['country'],'sum_fields':['ending_balance'],'filters':{},'date_from':'2026-10-23','date_to':'2026-10-29'})
    assert rejected.get('error')=='ledger_balance_requires_single_day_or_date_group'
    print(json.dumps({'ledger_cross_day_rejected':True,'seven_query_skills_match':True}),flush=True)
    shops=await call(session,'query',{'dataset':'shops','columns':['source_account','market_id','country_code'],'filters':{'country_code':['UK','FR','IT','ES','DE']},'limit':100});envelope(shops);assert not shops['has_more']
    for country in ['UK','FR','IT','ES','DE']:
        matches=[r for r in shops['rows'] if r['country_code']==country];assert matches,country
        shop=matches[0]
        for name,grain,metrics in [('reporting_sales_daily',{'interface_code':'072','dimension':'asin'},['units','sales','net_profit','ad_spend']),('reporting_ad_daily',{'interface_code':'040','report_kind':'campaign'},['impressions','clicks','cost','ad_sales'])]:
            filters=dict(grain,source_account=shop['source_account'],market_id=shop['market_id'])
            parts=[sql.SQL('{}::text = %s').format(sql.Identifier(k)) for k in filters];params=list(filters.values())
            where=sql.SQL(' AND ').join(parts)
            latest=baseline(sql.SQL('SELECT max(business_date) AS day FROM {} WHERE {}').format(sql.Identifier('mart',name),where),params)[0]['day']
            if latest is None:
                print(json.dumps({'site':country,'dataset':name,'status':'NO_ROWS_FOR_SAMPLE_SHOP','shops_in_site':len(matches),'data_complete':False}),flush=True);continue
            day=min(latest,dt.datetime.now(dt.timezone.utc).date()-dt.timedelta(days=1)).isoformat()
            args={'dataset':name,'group_by':['currency'],'sum_fields':metrics,'filters':filters,'date_from':day,'date_to':day,'limit':100}
            result=await call(session,'aggregate',args);envelope(result);assert not result['has_more']
            fields=[sql.Identifier('currency'),sql.SQL('count(*) AS row_count')]
            for m in metrics:fields.extend([sql.SQL('sum({})::text AS {}').format(sql.Identifier(m),sql.Identifier('sum_'+m)),sql.SQL('count({}) AS {}').format(sql.Identifier(m),sql.Identifier('present_'+m))])
            expected=encode_rows(baseline(sql.SQL('SELECT {} FROM {} WHERE {} AND business_date=%s GROUP BY currency ORDER BY currency').format(sql.SQL(',').join(fields),sql.Identifier('mart',name),where),params+[day]))
            assert result['rows']==expected,'SITE_AGGREGATE_MISMATCH'
            cover_filters={k:v for k,v in filters.items() if k!='report_kind'}
            cover=await call(session,'query',{'dataset':'reporting_coverage','columns':['business_date','row_count','projected_rows','published_at','warnings'],'filters':cover_filters,'date_from':day,'date_to':day,'limit':100});envelope(cover)
            print(json.dumps({'site':country,'dataset':name,'status':'PASS','shops_in_site':len(matches),'sampled_shops':1,'day':day,'latest_source_day':str(latest),
                'currencies':[r['currency'] for r in result['rows']],'matched_rows':sum(r['row_count'] for r in result['rows']),
                'missing_metrics':{m:sum(r['row_count']-r['present_'+m] for r in result['rows']) for m in metrics},
                'coverage_rows':cover['returned'],'published_empty_ranges':sum(r['row_count']==0 for r in cover['rows']),
                'projection_unknown_ranges':sum(r['projected_rows'] is None for r in cover['rows']),
                'coverage_has_more':cover['has_more'],'data_complete':False,'independent_sql_match':True}),flush=True)
    rows=baseline("SELECT business_date FROM mart.reporting_sales_daily WHERE interface_code='072' AND dimension='date' AND net_profit IS NULL ORDER BY business_date DESC LIMIT 1")
    if rows:
        day=rows[0]['business_date'].isoformat()
        result=await call(session,'aggregate',{'dataset':'reporting_sales_daily','group_by':['currency'],'sum_fields':['net_profit'],'filters':{'interface_code':'072','dimension':'date'},'date_from':day,'date_to':day,'limit':100});envelope(result)
        null_groups=[r for r in result['rows'] if r['present_net_profit']==0]
        assert all(r['sum_net_profit'] is None for r in null_groups)
        print(json.dumps({'real_null_aggregate_groups':len(null_groups),'null_totals_preserved':True,'day':day}),flush=True)
    else:print(json.dumps({'real_null_aggregate_groups':0,'null_sample_not_available':True}),flush=True)
    publications=baseline("SELECT dataset,count(*) AS ranges,count(*) FILTER(WHERE business_date IS NULL) AS null_date_ranges,min(business_date) AS first_day,max(business_date) AS latest_day,max(published_at) AS published_at FROM mart.fba_publications WHERE dataset IN ('api_107','api_177','api_180') GROUP BY dataset ORDER BY dataset")
    for row in publications:print(json.dumps({'fba_publication':{k:str(v) if isinstance(v,(dt.date,dt.datetime)) else v for k,v in row.items()}},ensure_ascii=False),flush=True)
    print(json.dumps({'status':'PASS_READINESS_SAMPLES','whole_history_complete':False}),flush=True)
