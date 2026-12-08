"""Normalize attributes from already-published listing raw. No ERP or core listing rewrite."""
import json
from pathlib import Path
import psycopg
import simplejson
from contracts import number, text
from raw_plan import PlanError
from tunnel import postgres_tunnel


def attributes(row,currency):
    amount=row.get('trialWarehouseFeeAmount')
    source='trialWarehouseFeeAmount.currencyAmount'
    if isinstance(amount,dict):
        fee=number(amount.get('currencyAmount'));fee_currency=text(amount.get('currencyCode'))
    else:
        fee=number(row.get('fbaFee'));fee_currency=currency;source='fbaFee'
    if fee is not None and fee_currency!=currency:
        fee=None  # A single display-currency fee must not mix currencies.
    units=[text(row.get(key)) for key in ('packageLUnits','packageWUnits','packageHUnits')]
    return [fee,fee_currency,source,number(row.get('packageL')),number(row.get('packageW')),number(row.get('packageH')),
            units[0] if units[0] and len(set(units))==1 else None,number(row.get('packageWeight')),text(row.get('packageWeightUnits'))]


def main():
    runtime=json.loads(Path(__file__).with_name('raw_runtime.json').read_text())
    if runtime.get('execution_enabled') is not True:raise PlanError('NOT_AUTHORIZED')
    config_path=Path(runtime['config_path']);config=json.loads(config_path.read_text(encoding='utf-8-sig'))
    with postgres_tunnel(config_path.parent/'tunnel.json',local_port=16991),psycopg.connect(**{**config['postgres'],'port':16991},autocommit=True) as conn:
        if not conn.execute("SELECT pg_try_advisory_lock(hashtextextended('yfn-listing-attributes',0))").fetchone()[0]:raise PlanError('ALREADY_RUNNING')
        with conn.transaction():
            rows=conn.execute("SELECT l.batch_id,l.market_id,l.listing_id,l.currency,(p.payload#>l.raw_path)::text FROM core.listing l JOIN core.published_batch b ON b.batch_id=l.batch_id AND b.dataset='listings' JOIN raw.response_page p ON p.batch_id=l.batch_id AND p.page_no=l.page_no WHERE b.source_account=%s",(config['source_account'],)).fetchall()
            data=[]
            for batch,market,listing,currency,payload in rows:data.append([batch,market,listing,*attributes(simplejson.loads(payload,use_decimal=True),currency)])
            with conn.cursor() as writer:
                writer.executemany('INSERT INTO core.listing_attributes(batch_id,market_id,listing_id,fee,fee_currency,fee_source,length,width,height,dimension_unit,weight,weight_unit) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(batch_id,market_id,listing_id) DO UPDATE SET fee=excluded.fee,fee_currency=excluded.fee_currency,fee_source=excluded.fee_source,length=excluded.length,width=excluded.width,height=excluded.height,dimension_unit=excluded.dimension_unit,weight=excluded.weight,weight_unit=excluded.weight_unit,projected_at=now()',data)
        print(json.dumps({'status':'listing_attributes_projected','records':len(data),'erp_requests':0}))
        return 0
