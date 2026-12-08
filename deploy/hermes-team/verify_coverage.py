"""Final targeted live checks, composed with verify_business.py via stdin."""
async def coverage(session):
    receipt=json.loads((ROOT/'installation-receipt.json').read_text())
    assert all(hashlib.sha256((Path('/opt/data/profiles')/r/'skills/yfn-readonly-queries/SKILL.md').read_bytes()).hexdigest()=='c8d57034e8ebd4f9a7b7c60302ad59d91c463bef7e56b096efe04ac68376d2b8' for r in receipt['profiles'])
    columns=['dataset','business_date','published_at','row_count']
    r=await call(session,'query',{'dataset':'fba_publications','columns':columns,'filters':{'dataset':'api_107'},'limit':100});envelope(r)
    ref=encode_rows(baseline('SELECT dataset,business_date,published_at,row_count FROM mart.fba_publications AS t WHERE dataset=%s ORDER BY to_jsonb(t)::text LIMIT 101',('api_107',)))
    assert r['rows']==ref[:100] and r['has_more']==(len(ref)>100)
    assert r['rows'] and any(x['business_date'] is None for x in r['rows'])
    print(json.dumps({'fba_snapshot_coverage':'PASS','rows':r['rows'],'has_more':r['has_more'],'data_complete':False}),flush=True)
    ag=await call(session,'aggregate',{'dataset':'fba_publications','group_by':['dataset'],'sum_fields':[],'filters':{'dataset':'api_107'}});envelope(ag)
    assert ag['rows']==[{'dataset':'api_107','row_count':len(ref)}] and len(ref)<=100
    bad=await call(session,'query',{'dataset':'fba_publications','columns':['dataset'],'filters':{'dataset':'api_177'}})
    assert bad.get('error')=='invalid_iso_date'
    bad=await call(session,'aggregate',{'dataset':'fba_daily_ledger','group_by':['country'],'sum_fields':['ending_balance'],'filters':{},'date_from':'2026-10-23','date_to':'2026-10-29'})
    assert bad.get('error')=='ledger_balance_requires_single_day_or_date_group'
    day='2026-10-30'
    r=await call(session,'query',{'dataset':'reporting_coverage','columns':['interface_code','dimension','market_id','business_date','row_count','projected_rows','warnings'],
        'filters':{'interface_code':'072'},'date_from':day,'date_to':day,'limit':100});envelope(r)
    # Return scope shape, not private shop identifiers or query values.
    counts={}
    for row in r['rows']:
        key=(row['dimension'],row['market_id'] is None)
        v=counts.setdefault(key,{'dimension':row['dimension'],'market_id_is_null':row['market_id'] is None,'ranges':0,'published_empty_ranges':0,'projection_unknown_ranges':0})
        v['ranges']+=1;v['published_empty_ranges']+=row['row_count']==0;v['projection_unknown_ranges']+=row['projected_rows'] is None
    assert r['returned']>0
    print(json.dumps({'sales_coverage_day':day,'scope_shapes':list(counts.values()),'has_more':r['has_more'],'coverage_join_not_inferred':True}),flush=True)
    print(json.dumps(await negatives(session)),flush=True)
    print(json.dumps({'status':'PASS_FINAL_TARGETED_CHECKS','query_skills_verified':len(receipt['profiles']),'whole_history_complete':False}),flush=True)
