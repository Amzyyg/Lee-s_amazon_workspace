"""物理库存池及保守的接力覆盖规则。"""
from __future__ import annotations

from collections import defaultdict
from decimal import Decimal as D
from statistics import median

from data import AGE, upper
from relay import evaluate_relay


def evaluate_stock(bundle, meta, end, remaining, currency, coverage, explicit, target_days, noise):
    from engine import day, divide, market_days, total
    tables = bundle['tables']
    target = meta['market_id']
    shop_rows = tables['shops']
    warehouse_regions = defaultdict(set)
    for r in bundle.get('warehouse_regions', []) + tables['inventory']:
        if r.get('warehouse_id') and upper(r.get('region')):
            warehouse_regions[r['warehouse_id']].add(upper(r['region']))
    market_regions = defaultdict(set)
    for s in shop_rows:
        market_regions[s['market_id']].update(warehouse_regions[s.get('warehouse_id')])
    resolved = {k:next(iter(v)) for k,v in market_regions.items() if len(v)==1}
    region = resolved.get(target)
    siblings=sorted(k for k,v in resolved.items() if v==region) if region else []
    country_regions=defaultdict(set)
    for r in shop_rows:
        if upper(r.get('country_code')):
            country_regions[upper(r['country_code'])].update(market_regions[r['market_id']] if r['market_id'] in resolved else {None})
    inv=[r for r in tables['inventory'] if region and upper(r.get('region'))==region]
    domestic=tables['domestic']
    as_of=meta['as_of']
    publication={r.get('batch_id'):r for r in tables['fba_publications']}
    def snapshot_day(r):
        published=publication.get(r.get('batch_id'),{})
        return published.get('business_date') or str(r.get('published_at') or '')[:10]
    # A historical review cannot use a later current-only inventory snapshot.
    current=bool(inv) and all(snapshot_day(r) in (as_of,day(end,-1)) for r in inv)
    available=total(r.get('available') for r in inv) if current else None
    days=[day(end,n) for n in range(7,0,-1)]
    demand={k:market_days(tables['regional_sales'],coverage,days,k,explicit,('units',)) for k in siblings}
    sellable=[r for r in tables['ledger'] if upper(r.get('disposition'))=='SELLABLE']
    countries={upper(r.get('country')) for r in sellable}
    valid_countries=all(len(country_regions[c])==1 and None not in country_regions[c] for c in countries)
    balances=defaultdict(list); unknown=defaultdict(list)
    for r in sellable:
        wid=r.get('warehouse_id'); known=warehouse_regions.get(wid,set())
        if not known and valid_countries:
            known=country_regions[upper(r.get('country'))]
        if len(known)!=1 or None in known:
            unknown[r['report_date']].append(r)
        elif region in known:
            balances[r['report_date']].append(r.get('ending_balance'))
    daily=[]
    for dt in days:
        cells={market:per_day[dt]['values']['units'] for market,per_day in demand.items()}
        balance=total(balances[dt]) if dt not in unknown else None
        daily.append(dict(date=dt,market_units=cells,units=total(cells.values()),sellable=balance,
                          active=None if balance is None else balance>0))
    active=[r for r in daily if r['active'] is True]
    known=all(r['active'] is not None and r['units'] is not None for r in daily)
    velocity=divide(total(r['units'] for r in active),len(active)) if known else None
    calendar_velocity=divide(total(r['units'] for r in daily),len(daily))
    dos=divide(available,velocity)
    age={key:total(r.get(key) for r in inv) if current else None for key in AGE}
    excess=available is not None and available>0 and (dos is not None and dos>60 or velocity==0 and bool(active))
    aged=current and any(r.get(k) is not None and r[k]>0 for r in inv for k in AGE[-2:])
    season_expected=velocity*remaining if velocity is not None and remaining is not None else None
    season_excess=available is not None and season_expected is not None and available>season_expected
    consecutive=0
    for dt in sorted(target_days,reverse=True):
        r=target_days[dt]
        if not r['covered'] or r['values']['units']!=0:
            break
        consecutive+=1
    idle=available is not None and available>0 and (excess or aged or season_excess) and (consecutive>=2 or (consecutive==1 and noise and noise[0]>0))
    triggers=dict(over_60=bool(excess),aged=bool(aged),season_end=bool(season_excess),idle=bool(idle))

    relay,provenance=evaluate_relay(bundle.get('relay_plan',[]), tables['inventory'], domestic, region, end, available, velocity)
    continuous=provenance['horizon_reached']
    brake=relay['first_gap_days'] is not None
    suppressed=meta['stage']=='clearance'
    brake=brake and not suppressed
    supply_ok=(current and region is not None and available is not None and available>0 and velocity is not None and
               not brake and (suppressed or continuous))
    transit=[r for r in tables['transit'] if region and upper(r.get('region'))==region and r.get('transit_days') is not None and r['transit_days']>=0]
    stats=[]
    for mode in sorted({str(r.get('mode')) for r in transit}):
        band=[r for r in transit if r.get('mode')==mode]; durations=[r['transit_days'] for r in band]
        stats.append(dict(mode=mode,n=len(band),start=min(r['received_date'] for r in band),end=max(r['received_date'] for r in band),
                          median=median(durations),low=min(durations),high=max(durations)))
    return dict(pool=dict(source_account=meta['source_account'],region=region,asin=meta['asin'],markets=siblings),
                warehouse_rows=inv,domestic_rows=domestic,snapshot_at=max((r.get('published_at') or '' for r in inv),default=None),
                snapshot_usable=current,available=available,age_buckets=age,dos=dos,active_days=len(active),active_velocity=velocity,
                calendar_velocity=calendar_velocity,daily=daily,unresolved_ledger=[r for rows in unknown.values() for r in rows],
                consumption_triggered=any(triggers.values()),consumption_triggers=triggers,consecutive_zero=consecutive,
                days_to_season_end=remaining,season_expected_units=season_expected,
                relay=dict(relay,transit_rows=transit,transit_summary=stats),relay_provenance=provenance,
                stockout_brake=brake,restock_suppressed=suppressed,expansion_supply_ok=bool(supply_ok))
