"""Bounded live MCP acceptance, no models/messages/business writes. Run via stdin."""
import asyncio
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import sys

ROOT = Path('/opt/data/yfn-readonly-team')
sys.path.insert(0, str(ROOT/'deps'))
sys.path.insert(0, str(ROOT))
import erp_readonly as model
from psycopg import sql
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

BATCHES = {
 'core': ['shops','listings','listings_enriched','exchange_rates','product_categories','sales_category_descendants',
          'reporting_sales_daily','reporting_ad_daily','reporting_ad_details','reporting_coverage'],
 'stock': ['fba_inventory_current','fba_daily_ledger','fba_movement_event','fba_publications',
           'domestic_inventory_current','domestic_inventory_publications','fba_transit','fba_transit_publication'],
 'insight': ['product_reviews','product_return_orders','product_voice_of_customer','product_review_publications',
             'market_traffic_week','market_traffic_publication','keyword_rank_daily','competitor_snapshot_daily',
             'top100_snapshot','top100_product','promotion_calendar_event','promotion_calendar_source'],
}
GROUPS = {
 'reporting_sales_daily':['source_account','market_id','currency'],
 'reporting_ad_daily':['source_account','market_id','currency'],
 'reporting_ad_details':['source_account','market_id','currency'],
 'fba_inventory_current':['source_account','region','warehouse_id','unit'],
 'domestic_inventory_current':['source_account','warehouse_id','unit'],
 'fba_daily_ledger':['source_account','country','warehouse_id','disposition','report_date'],
 'fba_movement_event':['source_account','country','warehouse_id','event_type','disposition'],
 'fba_transit':['source_account','region','mode'],
 'product_return_orders':['source_account','market_id','reason'],
 'market_traffic_week':['project_id','site_code','provider_id','period_from','period_to'],
 'keyword_rank_daily':['project_id','site_code','position_type'],
 'competitor_snapshot_daily':['project_id','site_code','currency','price_basis'],
 'top100_product':['snapshot_id','currency'],
}
METRICS = {
 'reporting_sales_daily':['units','sales','net_profit','ad_spend'],
 'reporting_ad_daily':['impressions','clicks','cost','ad_sales'],
 'reporting_ad_details':['impressions','clicks','cost','ad_sales'],
 'fba_inventory_current':['available','inbound','reserved','on_hand'],
 'domestic_inventory_current':['available_quantity','inbound_quantity','reserved_quantity'],
 'fba_daily_ledger':['starting_balance','ending_balance','receipts'],
 'fba_movement_event':['quantity'], 'product_return_orders':['quantity'],
}
GRAINS = {'reporting_sales_daily':['interface_code','dimension'],
          'reporting_ad_daily':['interface_code','report_kind'],
          'reporting_ad_details':['interface_code','report_kind'], 'top100_product':['snapshot_id']}
SAFE_EXTRA = ['published_at','processed_at','collected_at','updated_at','business_date','country_code','site_code',
              'period_from','period_to','completeness','row_count','projected_rows','warnings','currency','currency_mode',
              'quantity','ncx_rate','ncx_count','order_count','return_day','review_day','star','last_update_day',
              'shipped_date','received_date','transit_days','exclusion_reason','price_basis','price','total_rank',
              'rate','rate_month','batch_id','row_no','ordinal','category_code','selected_category','member_category',
              'kind','mapping_confirmed','observed_at','snapshot_id','expected_count','product_count']


def protected_hashes():
    receipt = json.loads((ROOT/'installation-receipt.json').read_text())
    files = {**receipt['protected_hashes'], **receipt['created_config_hashes']}
    return all(Path(p).is_file() and hashlib.sha256(Path(p).read_bytes()).hexdigest() == h for p,h in files.items())


def baseline(query, params=()):
    with model.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            names = [c.name for c in cur.description]
            return [dict(zip(names, row)) for row in cur.fetchall()]


def encode_rows(rows):
    # Encode individual values; a row list must NOT inherit the nested-array 30-item cap.
    return [{k:model.encode(v,set()) for k,v in row.items()} for row in rows]


async def call(session, name, args):
    response = await asyncio.wait_for(session.call_tool(name, args), timeout=25)
    if response.isError:raise RuntimeError('MCP_PROTOCOL_ERROR')
    if response.structuredContent is not None:return response.structuredContent
    return json.loads(next(c.text for c in response.content if getattr(c,'type',None)=='text'))


async def discover(session):
    cat = await call(session,'catalog',{})
    assert len(cat['datasets']) == 30
    for d in cat['datasets']:
        r = await call(session,'schema',{'dataset':d['id']})
        fields = r.get('columns',{})
        print(json.dumps({'dataset':d['id'],'columns':fields,'date_field':d['date_field'],
            'date_field_valid':not d['date_field'] or d['date_field'] in fields,
            'freshness_field_valid':not d['freshness_field'] or d['freshness_field'] in fields,
            'hidden_fields_absent':not bool(set(fields)&model.DENIED_FIELDS),'error':r.get('error')},ensure_ascii=False),flush=True)
        assert fields and not (set(fields)&model.DENIED_FIELDS)


def envelope(r):
    assert 'error' not in r, r.get('error')
    assert r['data_complete'] is False and r['business_operations_executed'] is False
    assert r['returned'] == len(r['rows']) and isinstance(r['has_more'],bool)
    assert r['completeness_note'] and isinstance(r['warnings'],list)


async def verify_dataset(session,name):
    schema = (await call(session,'schema',{'dataset':name})).get('columns',{})
    assert schema and not (set(schema)&model.DENIED_FIELDS)
    date_field = model.DATASETS[name][1]
    freshness = model.DATASETS[name][2]
    assert not date_field or date_field in schema
    assert not freshness or freshness in schema
    table = sql.Identifier('mart',name)
    # Fixed trusted verification SQL only; no arbitrary SQL tool is added to MCP.
    bounds = baseline(sql.SQL('SELECT min({d}) AS first, max({d}) AS latest FROM {t}').format(d=sql.Identifier(date_field),t=table))[0] if date_field else {}
    latest = bounds.get('latest')
    begin = (latest-dt.timedelta(days=6)).isoformat() if latest else ''
    end = latest.isoformat() if latest else ''
    if date_field and not latest:
        exists = baseline(sql.SQL('SELECT EXISTS(SELECT 1 FROM {} LIMIT 1) AS found').format(table))[0]['found']
        today=dt.datetime.now(dt.timezone.utc).date().isoformat();begin=end=today
    else:exists=None
    groups = GROUPS.get(name) or [x for x in ['source_account','market_id','site_code','dataset','kind','currency','category_code','selected_category','snapshot_id'] if x in schema][:3]
    assert groups
    metrics = METRICS.get(name,[])
    fields=[]
    for field in groups+GRAINS.get(name,[])+([date_field] if date_field else [])+metrics+SAFE_EXTRA:
        if field in schema and field not in fields:fields.append(field)
    fields=fields[:20]
    base_parts=[];base_params=[]
    if date_field:
        base_parts.append(sql.SQL('{} BETWEEN %s AND %s').format(sql.Identifier(date_field)));base_params += [begin,end]
    where=sql.SQL(' AND ').join(base_parts) if base_parts else sql.SQL('TRUE')
    order=sql.SQL('{} DESC NULLS LAST, ').format(sql.Identifier(date_field or freshness)) if date_field or freshness else sql.SQL('')
    seed=baseline(sql.SQL('SELECT {fields} FROM {table} AS t WHERE {where} ORDER BY {order}to_jsonb(t)::text LIMIT 1').format(
        fields=sql.SQL(',').join(map(sql.Identifier,fields)),table=table,where=where,order=order),base_params)
    filters={}
    if seed:
        for field in GRAINS.get(name,[])+['source_account','market_id']:
            if field in schema and seed[0].get(field) is not None and str(seed[0][field]):filters[field]=str(seed[0][field])
    if any(k not in filters for k in GRAINS.get(name,[])):
        return {'dataset':name,'status':'NO_SAMPLE_FOR_REQUIRED_GRAIN','source_has_records_with_null_date':exists,
                'first_date':str(bounds.get('first')),'latest_date':str(latest),'data_complete':False}
    parts=list(base_parts);params=list(base_params)
    for k,v in filters.items():parts.append(sql.SQL('{}::text = %s').format(sql.Identifier(k)));params.append(v)
    where=sql.SQL(' AND ').join(parts) if parts else sql.SQL('TRUE')
    args={'dataset':name,'columns':fields,'filters':filters,'date_from':begin,'date_to':end,
          'order_by':date_field or freshness or '', 'descending':True,'limit':5}
    q=await call(session,'query',args);envelope(q)
    expected=encode_rows(baseline(sql.SQL('SELECT {fields} FROM {table} AS t WHERE {where} ORDER BY {order}to_jsonb(t)::text LIMIT 6').format(
        fields=sql.SQL(',').join(map(sql.Identifier,fields)),table=table,where=where,order=order),params))
    assert q['rows']==expected[:5], 'QUERY_BASELINE_MISMATCH'
    assert q['has_more']==(len(expected)>5)
    if q['has_more']:
        page=await call(session,'query',dict(args,limit=1,offset=5));envelope(page)
        assert page['rows']==expected[5:6], 'PAGINATION_MISMATCH'
    ag=await call(session,'aggregate',{'dataset':name,'group_by':groups,'sum_fields':metrics,'filters':filters,'date_from':begin,'date_to':end,'limit':100});envelope(ag)
    selected=[sql.Identifier(g) for g in groups]+[sql.SQL('count(*) AS row_count')]
    for metric in metrics:
        selected += [sql.SQL('sum({})::text AS {}').format(sql.Identifier(metric),sql.Identifier('sum_'+metric)),
                     sql.SQL('count({}) AS {}').format(sql.Identifier(metric),sql.Identifier('present_'+metric))]
    ref=encode_rows(baseline(sql.SQL('SELECT {fields} FROM {table} WHERE {where} GROUP BY {groups} ORDER BY {groups} LIMIT 101').format(
        fields=sql.SQL(',').join(selected),table=table,where=where,groups=sql.SQL(',').join(map(sql.Identifier,groups))),params))
    assert ag['rows']==ref[:100] and ag['has_more']==(len(ref)>100),'AGGREGATE_BASELINE_MISMATCH'
    missing={metric:sum(r['row_count']-r['present_'+metric] for r in ag['rows']) for metric in metrics}
    for row in ag['rows']:
        for metric in metrics:
            if row['present_'+metric]==0:assert row['sum_'+metric] is None
            elif row['sum_'+metric] is not None:assert isinstance(row['sum_'+metric],str)
    result={'dataset':name,'status':'PASS','query_rows':q['returned'],'query_has_more':q['has_more'],'aggregate_groups':ag['returned'],
            'aggregate_has_more':ag['has_more'],'first_date':str(bounds.get('first')) if date_field else None,'latest_date':str(latest) if date_field else None,
            'date_from':begin,'date_to':end,'grain':{k:v for k,v in filters.items() if k in ['interface_code','dimension','report_kind']},
            'groups':groups,'metrics':metrics,'missing_metric_values_in_returned_groups':missing,'data_complete':False,
            'source_has_records_with_null_date':exists,'query_and_aggregate_match_independent_sql':True}
    if name=='shops':
        countries=await call(session,'aggregate',{'dataset':'shops','group_by':['country_code'],'sum_fields':[],'filters':{},'limit':100});envelope(countries)
        result['priority_sites_present']=sorted({r['country_code'] for r in countries['rows']} & {'UK','GB','FR','IT','ES','DE'})
    if name in ['reporting_coverage','fba_publications','product_review_publications','domestic_inventory_publications']:
        result['coverage_sample']=[{k:v for k,v in row.items() if k in ['dataset','business_date','row_count','projected_rows','published_at','processed_at','warnings','currency_mode']} for row in q['rows']]
    if name in ['reporting_sales_daily','reporting_ad_daily','reporting_ad_details']:
        result['currencies_in_returned_groups']=sorted({str(r['currency']) for r in ag['rows']})
    return result


async def negatives(session):
    cases=[('unknown_dataset','query',{'dataset':'ops.service_credential','columns':['password'],'filters':{}},'dataset_not_allowed'),
        ('hidden_field','query',{'dataset':'product_return_orders','columns':['order_id'],'filters':{}},'field_not_allowed'),
        ('missing_sales_grain','query',{'dataset':'reporting_sales_daily','columns':['sales'],'filters':{}},'single_interface_code_required'),
        ('mixed_sales_grain','query',{'dataset':'reporting_sales_daily','columns':['sales'],'filters':{'interface_code':['070','072'],'dimension':'asin'}},'single_interface_code_required'),
        ('currency_required','aggregate',{'dataset':'reporting_sales_daily','group_by':['market_id'],'sum_fields':['net_profit'],'filters':{'interface_code':'072','dimension':'asin'}},'group_by_currency_required'),
        ('nonadditive_rate','aggregate',{'dataset':'product_voice_of_customer','group_by':['market_id'],'sum_fields':['ncx_rate'],'filters':{}},'metric_not_additive'),
        ('window_bound','query',{'dataset':'exchange_rates','columns':['currency'],'filters':{},'date_from':'2025-01-01','date_to':'2026-01-01'},'date_window_max_93_days'),
        ('page_bound','query',{'dataset':'shops','columns':['country_code'],'filters':{},'limit':101},'pagination_out_of_bounds')]
    for label,tool,args,expected in cases:
        r=await call(session,tool,args);assert r.get('error')==expected,label
    empty=await call(session,'query',{'dataset':'shops','columns':['country_code'],'filters':{'country_code':'__HERMES_ACCEPTANCE_NO_SUCH_COUNTRY__'},'limit':1});envelope(empty)
    assert empty['rows']==[] and empty['has_more'] is False and empty['data_complete'] is False
    return {'negative_input_checks':len(cases),'empty_not_zero_or_complete':True}


async def main():
    mode=os.environ.get('HERMES_ACCEPTANCE_BATCH','schema')
    assert mode in ('schema','readiness','coverage') or mode in BATCHES
    assert protected_hashes(),'PROTECTED_FILES_CHANGED_BEFORE'
    assert hashlib.sha256((ROOT/'erp_readonly.py').read_bytes()).hexdigest()=='e1e2a3b73ba544aa44e4dd6f55b98a60e877dca7fdcc9d785a2a2e844789c951','SOURCE_HASH_CHANGED'
    params=StdioServerParameters(command='/opt/hermes/.venv/bin/python3',args=['-B',str(ROOT/'erp_readonly.py')],
        env={'HERMES_HOME':'/opt/data/profiles/amazon-director','PYTHONDONTWRITEBYTECODE':'1'})
    results=[]
    with open(os.devnull,'w') as errors:
        async with stdio_client(params,errlog=errors) as (read,write):
            async with ClientSession(read,write) as session:
                await session.initialize()
                tools=await session.list_tools()
                assert {t.name for t in tools.tools}=={'catalog','schema','query','aggregate','business_reference'}
                if mode=='schema':await discover(session)
                elif mode=='readiness':await readiness(session)
                elif mode=='coverage':await coverage(session)
                else:
                    for name in BATCHES[mode]:
                        print(json.dumps({'starting_dataset':name}),flush=True)
                        try:result=await verify_dataset(session,name)
                        except Exception as error:
                            result={'dataset':name,'status':'FAIL','type':type(error).__name__,
                                'check':str(error) if isinstance(error,AssertionError) else None,
                                'sqlstate':getattr(error,'sqlstate',None),'details_withheld':True}
                        results.append(result);print(json.dumps(result,ensure_ascii=False),flush=True)
                    if mode=='core':print(json.dumps(await negatives(session)),flush=True)
    assert protected_hashes(),'PROTECTED_FILES_CHANGED_AFTER'
    passed=all(r['status']=='PASS' for r in results)
    print(json.dumps({'status':'PASS' if passed else 'PARTIAL','batch':mode,'datasets_checked':len(results),
        'protected_files_unchanged':True,'model_calls':0,'business_writes':0,'schedules_created':0,'messages_sent':0}))
    if not passed:raise SystemExit(2)


if __name__=='__main__':
    try:asyncio.run(main())
    except Exception as error:
        print(json.dumps({'status':'FAIL','type':type(error).__name__,'details_withheld':True}));raise SystemExit(1)
