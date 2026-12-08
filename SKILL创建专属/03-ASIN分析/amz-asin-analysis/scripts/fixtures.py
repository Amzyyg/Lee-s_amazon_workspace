"""Deterministic offline fixtures for the public entry points."""
from __future__ import annotations

from datetime import date,timedelta
from decimal import Decimal as D
from data import TABLES,VERSION,metadata,normalize,status,METRICS

END=date(2026,12,5)
SCOPE=dict(source_account='sample-account',market_id='DE',asin='SAMPLEASIN',as_of=END.isoformat())

def day(n): return (END-timedelta(days=n)).isoformat()

def sale(n=0, market='DE', **changes):
    row=dict.fromkeys(METRICS,0)
    row.update(source_account=SCOPE['source_account'],market_id=market,asin=SCOPE['asin'],business_date=day(n),
               interface_code='072',source_key='salesAnalysis',dimension='asin',currency='EUR',
               units=5,orders=4,sales=100,actual_sales=90,net_profit=12,ad_spend=18,ad_sales=45,clicks=15,ad_orders=3,
               refunds=1,refund_amount='1.005',impressions=300,batch_id=f'{market}-{n}',page_no=1,row_no=1)
    row.update(changes)
    return row

def coverage(n=0,market='DE',**changes):
    row=dict(source_account=SCOPE['source_account'],market_id=market,interface_code='072',dimension='asin',business_date=day(n),
             batch_id=f'{market}-{n}',projected_at=day(n),published_at=day(n),row_count=1,projected_rows=1,warnings=[])
    row.update(changes)
    return row

def ad(n=0,kind='campaign',campaign='A',group='G',**changes):
    row=dict(source_account=SCOPE['source_account'],market_id='DE',business_date=day(n),asin=None,currency='EUR',
             report_kind=kind,ad_type='SP',campaign_id=campaign,group_id=group,impressions=400,clicks=20,ad_orders=5,
             cost=85,daily_budget=100,ad_sales=250)
    row.update(changes)
    return row

def setup(available=120, ad_rows=(), include_coverage=False, **override):
    a=SCOPE['source_account']; asin=SCOPE['asin']
    stock=dict(source_account=a,asin=asin,warehouse_id='EU1',region='EU',published_at=day(0),available=available,
               inbound=600,fc_transfer=400,age_91_180=0,age_over_180=0)
    tables=dict(sales=[sale(n,m) for n in range(36) for m in ('DE','FR')],
                shops=[dict(source_account=a,market_id=m,country_code=m,warehouse_id='EU1') for m in ('DE','FR')],
                ledger=[dict(source_account=a,asin=asin,warehouse_id='EU1',country='DE',report_date=day(n),disposition='SELLABLE',ending_balance=25) for n in range(1,8)],
                inventory=[stock], ad_daily=list(ad_rows),
                domestic=[dict(source_account=a,asin=asin,warehouse_id='CN1',warehouse_country='CN',available_quantity=400,po_quantity=600,purchase_quantity=400)])
    if include_coverage:
        tables['coverage']=[coverage(n,m) for n in range(36) for m in ('DE','FR')]
    tables.update(override)
    return tables

def bundle(tables=None,plan=None,file=True):
    tables=setup() if tables is None else tables
    if not file:
        tables=dict(tables)
        sales=tables['sales']; tables['sales']=[r for r in sales if r.get('market_id')=='DE']
        tables['regional_sales']=[{k:v for k,v in r.items() if k not in METRICS or k=='units'} for r in sales]
    result=dict(schema_version=VERSION,meta=metadata(SCOPE,'files' if file else 'synthetic',None if file else '2026-12-05T05:30:00+08:00'),
                tables={k:tables.get(k,[]) for k in TABLES},table_status={k:status(None if k in tables else 'not_provided') for k in TABLES})
    if plan is not None: result['relay_plan']=plan
    return result

def plan(id,bucket='fba_inbound',n=8,qty=300,**changes):
    r=dict(plan_id=id,source_account=SCOPE['source_account'],asin=SCOPE['asin'],region='EU',quantity=qty,available_date=day(-n),source_bucket=bucket,confirmed=True)
    if bucket.startswith('domestic_'): r['warehouse_id']='CN1'
    r.update(changes)
    return r

def facts(tables=None,plan=None,stage='off_season',remaining=None,actions=()):
    from engine import analyze
    return analyze(normalize(bundle(tables,plan),SCOPE,True),stage,remaining,actions)

def sample_tables():
    return setup(ad_rows=[ad(n,k,asin=SCOPE['asin'] if k=='product' else None,
                             **({'target_id':'T01','expression':'portable organizer'} if k=='target' else {'placement':'top_of_search','bid_adjustment':'10','bid_adjustment_name':'源单位'} if k=='placement' else {}))
                          for n in range(15) for k in ('product','campaign','target','placement')],
                 listings=[dict(source_account=SCOPE['source_account'],asin=SCOPE['asin'],market_id='DE',listing_id=f'L{i}',sku=f'SKU-{i}',msku=f'MSKU-{i}',fulfillment=how,
                                sale_price=price,currency='EUR',published_at=day(0),sales_state='在售',title='旅行收纳示例') for i,how,price in [(1,'FBA','19.99'),(2,'FBM','20.99')]])
