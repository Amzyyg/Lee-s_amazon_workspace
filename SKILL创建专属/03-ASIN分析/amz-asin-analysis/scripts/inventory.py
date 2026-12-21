"""Inventory decisions use the order velocity of every market in the supply pool."""
from data import latest_snapshot
from finance import num, total, ratio, shift


def evaluate_stock(bundle, stage, remaining=None, peak_in=None):
    t, meta = bundle['tables'], bundle['meta']
    day = meta['as_of']
    shops = t['shops']
    pools = {s.get('warehouse_id') for s in shops if s.get('market_id')==meta['market_id']} - {None}
    warehouse = next(iter(pools)) if len(pools)==1 else None
    selling = {r['market_id'] for r in t['regional_sales']} | {meta['market_id']}
    markets = sorted({s['market_id'] for s in shops if warehouse and s.get('warehouse_id')==warehouse and s['market_id'] in selling})
    stock = [r for r in t['inventory'] if warehouse and r.get('warehouse_id')==warehouse]
    available = total(num(r.get('available')) for r in stock)
    ages = [num(r.get('age_91_180')) for r in stock]+[num(r.get('age_over_180')) for r in stock]
    aged = any(x is not None and x>0 for x in ages) or any((num(r.get('max_age_days')) or 0)>=90 for r in stock)
    regional = {}
    for r in t['regional_sales']:
        if r['market_id'] in markets:
            regional.setdefault((r['market_id'],r['business_date']),[]).append(num(r.get('orders')))
    def pool_velocity(length):
        dates=[shift(day,-i) for i in range(length)]
        values=[total(regional.get((market,d),[])) for market in markets for d in dates]
        known=[x for x in values if x is not None]
        partial=bool(known and len(known)<len(values))
        if partial and length==7 and not sum(known):
            return None,False
        return ratio(sum(known),length) if known else None,partial
    speed, partial = pool_velocity(7)
    speed30, partial30 = pool_velocity(30)
    expected = speed
    basis = '近七日日均订单'
    if stage=='pre_peak':
        prior = {r['market_id']:num(r.get('velocity')) for r in t['prior_year'] if r.get('asin')==meta['asin']}
        last_year = total(prior.get(m) for m in markets)
        expected = 2.5*last_year if last_year is not None else speed*2.5 if speed is not None else None
        basis = '去年同期 × 2.5（推断）' if last_year is not None else '近七日 × 2.5（推断）'
    ledger={}
    for r in t['ledger']:
        if warehouse and r.get('warehouse_id')==warehouse and str(r.get('disposition','')).upper()=='SELLABLE':
            ledger.setdefault(r['report_date'],[]).append(num(r.get('ending_balance')))
    balances={date:total(values) for date,values in ledger.items()}
    cover = ratio(available,speed)
    horizon = ratio(available,expected)
    domestic = total(num(r.get('available_quantity')) for r in t['domestic'])
    lead = 50 if domestic is not None and expected and domestic>=20*expected else 70
    risk = available==0 or horizon is not None and horizon<lead
    excess = (aged or not partial and cover is not None and cover>60 or speed==0 and available is not None and available>0) and not (peak_in is not None and 0<=peak_in<=60)
    clearance_status = None
    if stage=='clearance':
        risk = False
        excess = remaining is not None and cover is not None and cover>remaining
        clearance_status = ('季末清货；季末天数未知，判断不了能否卖完' if remaining is None
                            else '季末清货；可卖天数拿不到' if cover is None
                            else '过季前卖不完' if excess else '按季清货节奏正常')
    healthy = not partial and available is not None and expected is not None and not risk and not excess
    snapshot = latest_snapshot(stock)
    return dict(warehouse=warehouse, markets=markets,available=available,inbound=total(num(r.get('inbound')) for r in stock),domestic=domestic,velocity=speed,velocity30=speed30,cover30=ratio(available,speed30),expected=expected,cover=cover,horizon=horizon,lead=lead,aged=aged,overstock=excess,risk=risk,healthy=healthy,partial=partial,partial30=partial30,balances=balances,scale_ok=not partial and horizon is not None and not risk,basis=basis,remaining=remaining,status=clearance_status or ('断货风险' if risk else '压货' if excess else '健康' if healthy else '拿不到'),date=snapshot[:10] if snapshot else None,
                snapshot_at=snapshot, domestic_snapshot_at=latest_snapshot(t['domestic']))


def regional_trend(bundle, markets, base_dates):
    t, meta=bundle['tables'],bundle['meta']
    today, site=meta['as_of'],meta['market_id']
    dates30={shift(today,-i) for i in range(30)}
    dates7={shift(today,-i) for i in range(7)}
    names={r['market_id']:r.get('country_code') or r['market_id'] for r in t['shops']}
    directions={}
    missing=[]
    for market in markets:
        orders={}
        for r in t['regional_sales']:
            if r['market_id']==market and r.get('orders') is not None:
                d=r['business_date']
                orders[d]=orders.get(d,0)+num(r['orders'])
        if (dates30 | base_dates)-orders.keys():
            missing.append(names.get(market,market))
        averages=[]
        for period in (dates7,base_dates,dates30):
            known=period & orders.keys()
            averages.append(ratio(sum(orders[d] for d in known),len(known)))
        directions[market]=averages
    def falling(values):
        if values is None or None in values:
            return None
        recent,baseline,monthly=values
        return recent<baseline and recent<monthly
    here=falling(directions.get(site))
    peers=[v for m,v in directions.items() if m!=site and None not in v]
    rest=falling([sum(period) for period in zip(*peers)]) if peers else None
    if here and rest is True:
        message='全欧一起掉'
    elif here and rest is False:
        message='只有本站在掉'
    elif here:
        message='本站在掉，其他欧洲站走势未能确认'
    elif here is False:
        message='本站近七日未同时低于参考基准和近三十日'
    else:
        message='本站和其他欧洲站的走势无法比较'
    return message+'（近七日对比参考基准与近三十日'+('，缺日站点：'+'、'.join(missing) if missing else '')+'）'
