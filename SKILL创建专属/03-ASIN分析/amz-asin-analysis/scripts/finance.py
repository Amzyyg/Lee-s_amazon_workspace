"""Deterministic daily comparisons and site-currency CPA calculations."""
from datetime import date, timedelta
from statistics import median


def num(value):
    return None if value is None or value == '' else float(value)


def total(values):
    values = list(values)
    return sum(values) if values and None not in values else None


def ratio(a, b):
    return a / b if a is not None and b is not None and b > 0 else None


def delta(a, b):
    return a - b if a is not None and b is not None else None


def avg(rows, field):
    return ratio(total(r.get(field) for r in rows), len(rows))


def shift(day, offset):
    return (date.fromisoformat(day) + timedelta(days=offset)).isoformat()


def display(x, digits=2):
    return '拿不到' if x is None else f'{float(x):.{digits}f}'.rstrip('0').rstrip('.') if digits else str(round(float(x)))


def near(price, anchor, tolerance=.05):
    return price is not None and anchor is not None and anchor > 0 and abs(price - anchor) <= anchor * tolerance + 1e-10


def prepare(days, promotions, regular=None):
    last = None
    for r in days:
        price = ratio(r.get('sales'), r.get('units'))
        if price is not None:
            last = price
        r['price'] = last
        r['active_promo'] = any(str(p.get('starts_at'))[:10] <= r['date'] <= str(p.get('ends_at'))[:10] and str(p.get('source_status','')).upper() in {'ENDED','EXPIRED','ACTIVE','RUNNING','COMPLETED'} for p in promotions)
    prices = [r['price'] for r in days if r['price'] is not None and not r['active_promo']]
    # Recent non-event prices track a new regular tier after a seasonal markdown.
    recent = sorted(prices[-7:])
    regular = regular or (recent[int(.75*(len(recent)-1))] if recent else None)
    for r in days:
        r['promo'] = r['active_promo'] or (r['price'] is not None and regular is not None and r['price'] <= .9*regular)
        r['organic'] = delta(r.get('orders'), r.get('ad_orders'))
        r['pre_refund'] = total([r.get('net_profit'), abs(r['refund_amount']) if r.get('refund_amount') is not None else None])
    return regular


def baseline(days):
    current = days[-1]
    change = None
    events = {}
    for prev, row in zip(days, days[1:]):
        labels = []
        if row.get('price') and prev.get('price') and not near(row['price'],prev['price']):
            labels.append('价格换档')
        a, b = prev.get('sp_impressions'), row.get('sp_impressions')
        spent_before=(prev.get('sp_spend') or 0)>0
        if spent_before and row.get('sp_spend')==b==0:
            labels.append('广告全停')
        elif prev.get('sp_spend')==0 and (row.get('sp_spend') or 0)>0:
            labels.append('广告启动')
        else:
            stopped=set(prev.get('spending_campaigns',())) & set(row.get('stopped_campaigns',()))
            if stopped:
                labels.append(f'停 {len(stopped)} 个活动')
        if labels:
            change = row['date']
        if row['promo'] != prev['promo']:
            labels.append('促销开始' if row['promo'] else '促销结束')
        if a and b is not None and 0 < b <= a / 2:
            labels.append('广告骤减')
        if row.get('refund_amount') and prev.get('refund_amount') is not None and abs(row['refund_amount']) > 2*abs(prev['refund_amount']):
            labels.append('退款增加')
        events[row['date']] = '、'.join(labels)
    eligible = [r for r in days[:-1] if r.get('orders') is not None and (not change or r['date'] < change)]
    clean = [r for r in eligible if r['price'] is not None and not r['promo'] and (not change or near(r['price'],current['price']))][-7:]
    reliable = len(clean) == 7
    reference = eligible[-7:]
    if change and not reliable:
        # If a just-ended campaign distorts the lead-up to the break, use the
        # pre-event portion of the current 30-day reporting period instead.
        last_event = next((r for r in reversed(eligible) if r['active_promo']), None)
        if last_event and last_event['date'] >= shift(change,-7):
            end = eligible.index(last_event)
            start = end
            while start and eligible[start-1]['active_promo'] and eligible[start-1]['date']==shift(eligible[start]['date'],-1):
                start -= 1
            before = [r for r in eligible[:start] if r['date'] >= shift(current['date'],-29)]
            if before:
                reference = before
    return {'reliable':reliable,'change':change,'rows':clean if reliable else reference, 'clean_dates':[r['date'] for r in clean], 'events':events}


def detect_fees(history, absolute_floor=15):
    if absolute_floor < 0:
        raise ValueError('Fee threshold must be nonnegative')
    costs, flagged = {}, {}
    for row in history:
        vals = [row.get(k) for k in ('sales','refund_amount','ad_spend','net_profit','units')]
        if None in vals:
            continue
        sales, refund, ads, profit, units = vals
        unexplained = sales-abs(refund)-abs(ads)-profit
        if units > 0:
            costs[row['date']] = (unexplained/units, units)
        elif units == 0 and unexplained > absolute_floor:
            flagged[row['date']] = {'unit_excess':None,'amount':unexplained}
    if not costs:
        return flagged, None
    mid = median(x for x, _ in costs.values())
    mad = max(median(abs(x-mid) for x, _ in costs.values()), abs(mid)*.05)
    flagged.update({d:{'unit_excess':x-mid,'amount':(x-mid)*units} for d,(x,units) in costs.items()
                    if x-mid > max(3*mad, absolute_floor)})
    return dict(sorted(flagged.items())), mid


def ruler(days, stage, role, overstock, parent, sp_orders, threshold=15, *, sp_spend):
    history = days[:-1][-90:]
    price = days[-1]['price']
    fees, mid = detect_fees(history, threshold)
    valid = [r for r in history if r['date'] not in fees and all(r.get(k) is not None
             for k in ('orders','sales','pre_refund','ad_spend'))]
    candidates = [r for r in valid if not r['promo'] and near(r['price'],price)]
    window = []
    count = 0
    for r in reversed(candidates):
        window.insert(0,r)
        count += r['orders']
        if count >= 30:
            break
    refund_days = [r for r in history if r.get('refund_amount') is not None and r.get('orders') is not None]
    refunds = total(abs(r['refund_amount']) for r in refund_days)
    avg_refund = ratio(refunds,total(r['orders'] for r in refund_days))
    before = ratio(total(total([r.get('pre_refund'), abs(r['ad_spend']) if r.get('ad_spend') is not None else None]) for r in window),count)
    be = delta(before,avg_refund)
    dates = {r['date'] for r in window}
    parent_money = None
    if role == '推广款':
        by_date = {}
        for r in parent:
            by_date.setdefault(r['business_date'],[]).append(r)
        def parent_day(day):
            rows=by_date.get(day['date'],[])
            if not rows:
                return (0,0,0) if day.get('confirmed_zero') else (None,None,None)
            orders=total(num(r.get('orders')) for r in rows)
            refunds=[num(r.get('refund_amount')) for r in rows]
            ads=[num(r.get('ad_spend')) for r in rows]
            refund=total(abs(n) if n is not None else None for n in refunds)
            ad_spend=total(abs(n) if n is not None else None for n in ads)
            margin=total([total(num(r.get('net_profit')) for r in rows),ad_spend,refund])
            return orders,refund,margin
        baseline_rows=[parent_day(r) for r in history if r['orders'] is not None or r['date'] in by_date] if parent else []
        refund_rows=[(o,r) for o,r,_ in baseline_rows if o is not None and r is not None]
        parent_refund=ratio(total(r for _,r in refund_rows),total(o for o,_ in refund_rows))
        window_rows=[parent_day(r) for r in window] if parent else []
        parent_orders=total(o for o,_,_ in window_rows)
        parent_before=ratio(total(p for _,_,p in window_rows),parent_orders)
        be=delta(parent_before,parent_refund)
        parent_money=dict(orders=parent_orders,before=parent_before,avg_refund=parent_refund,refund_days=len(refund_rows))
    share = min(.20, {'off_season':.10,'pre_peak':.15,'peak':.20,'clearance':.10}[stage] + .05*(role=='推广款') + .05*overstock)
    active = [r for r in valid if sp_orders.get(r['date']) is not None and (sp_spend.get(r['date']) or 0)>0]
    def denominator(rows):
        return total(sp_orders.get(r['date']) for r in rows)
    def sample(rows):
        selected = []
        orders = ad_orders = 0
        for r in reversed(rows):
            selected.append(r)
            orders+=r['orders']
            ad_orders+=sp_orders[r['date']]
            if orders>=30 and ad_orders>=10:
                return selected[::-1]
        return []
    priced = [r for r in active if near(r['price'],price)]
    ad_window = sample([r for r in priced if not r['promo']])
    ad_note = None
    if not ad_window:
        ad_window = sample(priced)
        if ad_window:
            ad_note = '目标窗口含促销日'
    if not ad_window:
        ad_window = sample(active[-30:])
        if ad_window:
            ad_note = '目标窗口价位不同，仅参考'
    sales = total(r['sales'] for r in ad_window)
    target = ratio(sales*share if sales is not None else None,denominator(ad_window))
    return dict(be=be,target=min(target,be) if None not in (be,target) else None,share=share,orders=count,dates=sorted(dates),ad_dates=[r['date'] for r in ad_window],ad_note=ad_note,parent=parent_money,ad_total_orders=total(r['orders'] for r in ad_window),avg_refund=avg_refund,refund_days=len(refund_days),refund_orders=total(r['orders'] for r in refund_days),before=before,sales=sales,ad_orders=denominator(ad_window),fees=fees,median_cost=mid,fee_floor=threshold,status='保本线不可靠' if count<30 else '拿不到' if be is None else '不打广告也亏' if be<=0 else '可用')
