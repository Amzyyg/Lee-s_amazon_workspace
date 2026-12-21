"""Synthetic inputs for offline acceptance. All identifiers and amounts are illustrative."""
from data import TABLES,VERSION,metadata,status
from finance import shift

DAY='2031-04-15'
SCOPE=dict(source_account='fixture-account',market_id='TEST-A',asin='DEMOCHILD',as_of=DAY)


def ad(kind='keyword',offset=3,campaign='C',group='G',target='K',term='sample tool',**values):
    row=dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],business_date=shift(DAY,-offset),report_kind=kind,ad_type='SP',campaign_id=campaign,group_id=group,currency='EUR',impressions=100,clicks=10,cost=10,ad_orders=2,state='ENABLED')
    if kind=='product': row['asin']=SCOPE['asin']
    if kind in ('keyword','search_keyword'): row['keyword_id']=target
    if kind=='keyword': row.update(keyword_text=term,match_type='EXACT',bid=1)
    if kind=='search_keyword': row['search_term']=term
    row.update(values)
    return row


def bundle():
    tables={k:[] for k in TABLES}
    account,market,asin=SCOPE['source_account'],SCOPE['market_id'],SCOPE['asin']
    tables['shops']=[dict(source_account=account,market_id=m,country_code=m,warehouse_id='38') for m in (market,'TEST-B')]
    for i in range(91):
        day=shift(DAY,-i)
        row=dict(source_account=account,market_id=market,asin=asin,parent_asin='DEMOPARENT',business_date=day,interface_code='072',source_key='salesAnalysis',dimension='asin',currency='EUR',units=8,orders=8,sales=396,actual_sales=388,net_profit=80,impressions=400,clicks=40,ad_spend=-40,ad_sales=198,ad_orders=4,refund_amount=-8,refunds=1,returns=0)
        tables['sales'].append(row)
        tables['regional_sales'].extend([dict(row),dict(row,market_id='TEST-B',orders=2)])
        tables['ad_daily'].append(ad('product',i,cost=40,ad_orders=4,clicks=40,impressions=400))
        tables['ad_daily'].append(ad('campaign',i,cost=40,ad_orders=4,clicks=40,impressions=400,daily_budget=100))
    tables['inventory']=[dict(source_account=account,warehouse_id='38',asin=asin,published_at=DAY,available=550,inbound=12,age_91_180=0,age_over_180=0)]
    tables['domestic']=[dict(source_account=account,warehouse_id='D',asin=asin,published_at=DAY,available_quantity=500)]
    return dict(schema_version=VERSION,meta=metadata(SCOPE,'files'),tables=tables,table_status={k:status('not_provided') if k=='coverage' else status() for k in TABLES})
