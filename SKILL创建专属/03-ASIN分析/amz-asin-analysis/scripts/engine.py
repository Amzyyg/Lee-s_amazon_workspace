"""Compute report facts from a scoped mart bundle or offline exports."""
from collections import defaultdict
from datetime import date
from pathlib import Path
import argparse
import hashlib

from data import (FILE_TABLES, METRICS, MONEY, VERSION, add_identity, identity, json_read, json_text, latest_snapshot, load_inputs, preflight, write_outputs)
from finance import avg, baseline, delta, display, num, prepare, ratio, ruler, shift, total
from advertising import ad_report, key
from inventory import evaluate_stock, regional_trend

ZERO = 0
STAGES = {'off_season':'平季守盘','pre_peak':'旺季预热','peak':'旺季冲量','clearance':'季末收尾'}


def group(rows,*fields):
    result=defaultdict(list)
    for r in rows:
        result[tuple(r.get(k) for k in fields)].append(r)
    return result


def chosen_publications(rows):
    selected={}
    for r in rows:
        if r.get('market_id') is not None or r.get('interface_code') != '072' or str(r.get('dimension','')).strip().lower() != 'asin':
            continue
        day=r['business_date']
        rank=(r.get('published_at') or '', str(r.get('batch_id') or '').zfill(30))
        if day not in selected or rank > selected[day][0]:
            selected[day]=(rank,r)
        elif rank == selected[day][0] and selected[day][1] != r:
            raise ValueError('Conflicting selected coverage rows')
    return {day:row for day,(_,row) in selected.items()}


def market_days(rows, cover, dates, market, fields, market_sales_days):
    daily={}
    rows=group(rows,'market_id','business_date')
    market_dates={r['business_date'] for r in market_sales_days if r['market_id']==market}
    first=min(cover,default=None)
    for date in dates:
        now=rows.get((market,date),[])
        inferred=(first is None or date<first) and bool(now)
        publication=cover.get(date,{})
        loaded=publication.get('projected_rows')
        if loaded is None:
            loaded=publication.get('row_count')
        covered=inferred or ((loaded or 0)>0 and (bool(now) or date in market_dates))
        missing={k: None for k in fields}
        if covered and now:
            missing={k: total(r.get(k) for r in now) for k in fields}
        elif covered:
            missing=dict.fromkeys(fields,ZERO)
        daily[date]=dict(covered=covered, inferred=inferred, confirmed_zero=covered and not now, rows=now, values=missing)
    return daily




def scope_id(meta):
    return hashlib.sha256(key([meta[k] for k in ('source_account','market_id','asin')]).encode()).hexdigest()[:24]


def history_at(path, day):
    entries = json_read(path) if path.is_file() else {}
    prior = max((d for d in entries if d<day), default=None)
    return dict(entries.get(prior,{}),date=prior)


def ledger(actions,nodes,prior,day):
    old = prior.get('actions',{})
    states = {n['id']:{k:n[k] for k in ('confirm','bid','budget','state','adjust')} for n in nodes}
    active = {}
    changes = []
    for a in actions:
        ident = a['id']
        first = old.get(ident,{}).get('first',day)
        age = (date.fromisoformat(day)-date.fromisoformat(first)).days
        a.update(first=first,status=f'连续 {age} 天未做' if age else '新')
        active[ident] = a
    for ident,a in old.items():
        old_state = prior.get('nodes',{}).get(ident,{})
        now = states.get(ident,{})
        changed = any(now.get(k) is not None and old_state.get(k) is not None and str(now[k])!=str(old_state[k]) for k in ('bid','budget','state','adjust'))
        if changed or ident not in active:
            changes.append(dict(subject=a['subject'],label=a.get('label',a.get('text')),status='已执行（数据推断）' if changed else '过期'))
            if ident in active and changed:
                active[ident].update(first=day,status='新')
    changes.extend(dict(subject=a['subject'],label=a.get('label',a.get('text')),status=a['status']) for a in active.values())
    return dict(actions=active,nodes=states),changes


def analyze(bundle,stage='off_season',remaining=None,actions=(),role='普通款',peak_in=None,threshold=15,previous=None):
    t,meta=bundle['tables'],bundle['meta']
    day,market=meta['as_of'],meta['market_id']
    dates=[shift(day,-i) for i in range(90,-1,-1)]
    cover=chosen_publications(t['coverage'])
    data=market_days(t['sales'],cover,dates,market,METRICS,t['market_sales_days'])
    statuses=dict(bundle['table_status'])
    if cover and dates[0]<min(cover):
        statuses['coverage']=dict(statuses['coverage'],note=f'覆盖表只有约 {len(cover)} 天历史，更早按销售表推断')
    elif not cover and any(row['inferred'] for row in data.values()):
        statuses['coverage']=dict(statuses['coverage'],note='覆盖表没有本账户记录，按销售表推断哪天有数')
    elif cover:
        confirmed=sum(row['covered'] for row in data.values())
        statuses['coverage']=dict(statuses['coverage'],note=f'覆盖表有 {len(cover)} 天账户日记录，本站确认覆盖 {confirmed} 天')
    days=[dict(date=d,confirmed_zero=row['confirmed_zero'],**{k:num(v) for k,v in row['values'].items()}) for d,row in data.items()]
    currencies={r.get('currency') for r in t['sales']}
    currency=next(iter(currencies)) if len(currencies)==1 else None
    if not currency:
        for r in days:
            if not r['confirmed_zero']:
                r.update(dict.fromkeys(MONEY))
    sp=defaultdict(list)
    for r in t['product_links']:
        if r['ad_type']=='SP' and r.get('asin')==meta['asin']:
            sp[r['business_date']].append(r)
    for r in days:
        product=sp[r['date']]
        r['sp_spend']=total(num(x.get('cost')) for x in product)
        r['sp_impressions']=total(num(x.get('impressions')) for x in product)
        if not product and r['ad_spend']==r['impressions']==0:
            r['sp_spend']=r['sp_impressions']=0
        r['stopped_campaigns']={x['campaign_id'] for x in product if (x.get('cost'),x.get('impressions'))==(0,0)
                                and any(k in str(x.get('serving_status')).upper() for k in ('PAUSED','ARCHIVED','DISABLED'))}
        r['spending_campaigns']={x['campaign_id'] for x in product if (num(x.get('cost')) or 0)>0}
        r['stopped_campaigns']=sorted(r['stopped_campaigns'])
        r['spending_campaigns']=sorted(r['spending_campaigns'])
    regular=prepare(days,t['promotions'])
    base=baseline(days)
    br=base['rows']
    b={k:avg(br,k) for k in (*METRICS,'price','organic','pre_refund')}
    d=days[-1]
    stock=evaluate_stock(bundle,stage,remaining,peak_in)
    counts={dt:total(num(r.get('ad_orders')) for r in rows) for dt,rows in sp.items()}
    spend={r['date']:r['sp_spend'] for r in days}
    money=ruler(days,stage,role,stock['overstock'],t['parent_sales'],counts,threshold,sp_spend=spend)
    peak_zero=stage=='peak' and d['orders']==0
    promo_dates=[]
    for r in reversed(days[:-3]):
        if r['promo']: promo_dates.append(r['date'])
        elif promo_dates: break
    ads=ad_report(bundle,money,stock,stage,{r['date'] for r in br},previous or {},peak_zero,promo_dates)
    history=days[:-1][-90:]
    floor=[r['orders'] for r in history if r['orders'] is not None]
    moved=[]
    for k,label in [('impressions','曝光'),('clicks','点击'),('price','售价')]:
        cur,ref=d[k],b[k]
        if ref is not None and cur is not None and abs(cur-ref)>max(.05*ref if k=='price' else .35*ref, .01):
            moved.append(label+('下降' if cur<ref else '上升'))
    if br and d['promo']!=br[-1]['promo']:
        moved.append('促销变化')
    if ads['all_paused'] and d['sp_spend']==d['sp_impressions']==0 and b['ad_orders'] and b['ad_orders']>0:
        moved.append('广告全停')
    low=d['orders'] is not None and b['orders'] is not None and d['orders']<b['orders']
    streak=b['orders'] is not None and all(r['orders'] is not None and r['orders']<b['orders'] for r in days[-3:])
    verdict='拿不到' if d['orders'] is None or b['orders'] is None else '真出问题' if low and moved else '值得关注' if low and ((len(floor)>=9 and d['orders']<min(floor)) or streak) else '正常波动'
    acts=list(ads['actions'])
    def add(ident,verb,evidence,urgent=False):
        labels={'stock':'补货核对','clear':'促消耗','peak-spend':'旺季花费核对','peak':'可售与流量核对',
                'promo':'促销核对','compat':'页面兼容','quality':'质量核对'}
        acts.append(dict(id=ident,subject=meta['asin'],label=labels[ident],text=verb,key=evidence,impact=None,urgent=urgent))
    if stock['risk']:
        add('stock','核对补货与在途到货日，暂停加码','预计可卖 '+display(stock['horizon'])+' 天',True)
    elif stock['overstock']:
        add('clear','核对清库存安排，建议考虑降价或做促销','可售 '+display(stock['available'])+' 件')
    if stage=='peak' and b['ad_spend'] and d['ad_spend'] is not None and abs(d['ad_spend'])>2*abs(b['ad_spend']):
        add('peak-spend','立即核对旺季广告花费','昨日花费 '+display(abs(d['ad_spend'])),True)
    if peak_zero:
        add('peak','立即核对可售状态和流量','总订单 0',True)
    if verdict=='真出问题' and any('促销' in x for x in moved):
        add('promo','核对促销起止和实际成交价','当日售价 '+display(d['price']))
    reasons=t['returns']
    bad_reviews=[r for r in t['reviews'] if str(r.get('review_day'))[:10]==day]
    incompatible=any('NOT_COMPATIBLE' in str(r.get('reason','')).upper() for r in reasons)
    brand_terms=[n for n in ads['nodes'] if n['kind']=='搜索词' and not n['shared'] and n['ad_orders']==0 and any(w in n['root'].split() for w in ('makita','bosch','dewalt','milwaukee','ryobi'))]
    if incompatible and brand_terms:
        add('compat','核对商品页兼容型号和品牌描述','不兼容退货；零单搜索词 '+brand_terms[0]['term'])
    if bad_reviews:
        add('quality','核查子 ASIN 新差评与质量反馈','新增 '+display(total(num(r.get('count')) for r in bad_reviews))+' 条')
    if verdict=='值得关注':
        acts=[a for a in acts if a['urgent'] or (stage=='clearance' and a['id']=='clear')]
    if d['orders'] is None:
        acts=[a for a in acts if stage=='clearance' and a['id']=='clear']
    visible={a['id'] for a in acts}
    for n in ads['nodes']:
        if n['action'] and n['id'] not in visible:
            n.update(action=None,advice='只提示，继续观察')
    for x in ads['harvest']:
        if x['enabled'] and key(['收词',x['term']]) not in visible:
            x.update(enabled=False,hold='当日销售数据不足' if d['orders'] is None else '销量仍在观察')
    ads['actions']=[a for a in ads['actions'] if a['id'] in visible]
    rates={r['currency']:num(r.get('rate')) for r in sorted(t['rates'],key=lambda x:str(x.get('rate_month'))) if str(r.get('rate_month'))[:7]==day[:7]}
    fx=1 if currency=='EUR' else ratio(rates.get(currency),rates.get('EUR'))
    for a in acts:
        a['eur_day']=a['impact']*fx if None not in (a['impact'],fx) else None
    acts.sort(key=lambda a:(not a['urgent'],a['eur_day'] is None,-(a['eur_day'] or 0),a['id']))
    entry,changes=ledger(acts,ads['nodes'],previous or {},day)
    volume=delta(d['units'],b['units'])
    base_price=ratio(b['sales'],b['units'])
    volume=volume*base_price if None not in (volume,base_price) else None
    price=delta(delta(d['sales'],b['sales']),volume)
    ad=delta(d['ad_spend'],b['ad_spend'])
    refund=delta(d['refund_amount'],b['refund_amount'])
    residual=delta(delta(d['net_profit'],b['net_profit']),total([volume,price,ad,refund]))
    siblings=[r for r in t['parent_sales'] if r.get('asin')!=meta['asin']]
    def peer_orders(dates):
        return ratio(total(total(num(r.get('orders')) for r in siblings if r['business_date']==dt) for dt in dates),len(dates))
    sib_delta=delta(peer_orders([day]),peer_orders([r['date'] for r in br]))
    if role=='推广款' and d['price'] is not None and b['price'] is not None and d['price']<b['price'] and sib_delta is not None and sib_delta<0:
        moved.append('A 降价后 B 单量也下降')
    return dict(schema_version=VERSION,meta=dict(meta,stage=stage,role=role,currency=currency),days=days,regular=regular,base=base,benchmark=b,stock=stock,money=money,ads=ads,
                verdict=verdict,causes=moved,actions=acts,changes=changes,entry=entry,compact=verdict=='正常波动' and not acts and stock['healthy'],
                snapshot_times=dict(shops=latest_snapshot(t['shops']), listings=latest_snapshot(t['listings']),
                                    inventory=stock['snapshot_at'], domestic=stock['domestic_snapshot_at']),
                season_signals=dict(month=day[5:7],daily_orders={str(n):avg(days[-n:],'orders') for n in (7,30,60,90)},prior_year=next((r.get('velocity') for r in t['prior_year'] if r.get('market_id')==market and r.get('asin')==meta['asin']),None),title=next((r.get('title') for r in t['listings'] if r.get('title')),None)),
                returns=reasons,reviews=bad_reviews,brands=[n['term'] for n in brand_terms],promotions=t['promotions'],sibling=sib_delta,
                stock_balance=stock['balances'].get(day), eu_trend=regional_trend(bundle,stock['markets'],{r['date'] for r in br}),
                profit_bridge=dict(zip(('销量','价格','广告','退款','其他费用'),(volume,price,ad,refund,residual))),statuses=statuses,fx=fx)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    add_identity(parser)
    for name in (*FILE_TABLES,'bundle','relay_plan','recent_actions','out_dir','config','work_dir','judgment'):
        parser.add_argument('--'+name.replace('_','-'),required=name=='out_dir')
    parser.add_argument('--stage',choices=STAGES)
    parser.add_argument('--role',choices=('普通款','推广款'),default='普通款')
    parser.add_argument('--days-to-season-end',type=int)
    parser.add_argument('--days-to-peak',type=int)
    parser.add_argument('--overwrite',action='store_true')
    args=parser.parse_args()
    try:
        scope=identity(args)
        bundle=load_inputs(args,scope)
        work=Path(args.work_dir or args.out_dir)
        ledger_path=work/('ledger-'+scope_id(scope)+'.json')
        prior=history_at(ledger_path,scope['as_of'])
        config=json_read(args.config) if args.config else {}
        threshold=num(config.get('fee_unit_excess',15))
        if any(x is not None and x<0 for x in (threshold,args.days_to_peak,args.days_to_season_end)):
            raise ValueError('Timing and threshold must be nonnegative')
        remaining=args.days_to_season_end
        estimated=False
        if remaining is None and args.judgment:
            judgment=json_read(args.judgment)
            if judgment.get('scope')!=scope or args.stage and judgment.get('stage')!=args.stage:
                raise ValueError('Season estimate must use the same scope and stage')
            remaining=judgment.get('days_to_season_end')
            if remaining is not None and (type(remaining) is not int or remaining<0):
                raise ValueError('Season estimate must be a nonnegative integer')
            estimated=remaining is not None
        scenarios={s:analyze(bundle,s,remaining,role=args.role,peak_in=args.days_to_peak,threshold=threshold,previous=prior) for s in ([args.stage] if args.stage else STAGES)}
        facts=dict(schema_version=VERSION,scope=scope,requested_stage=args.stage,remaining=remaining,remaining_estimated=estimated,prior_date=prior['date'],scenarios=scenarios)
        inputs=[getattr(args,k) for k in (*FILE_TABLES,'bundle','relay_plan','recent_actions','config','judgment')]
        out,=preflight([Path(args.out_dir)/'facts.json'],args.overwrite,inputs)
        snapshot=work/'snapshots'/scope_id(scope)/(scope['as_of']+'.json')
        if not snapshot.exists():
            preflight([snapshot],False,inputs)
            raw=json_read(args.bundle) if args.bundle else dict(bundle,tables=dict(bundle['tables']))
            if not args.bundle:
                rows=[dict(r,report_kind=r.get('source_report_kind',r['report_kind'])) for r in raw['tables']['ad_daily'] if r['report_kind']!='product']
                raw['tables']['ad_daily']=rows+bundle['tables']['product_links']
                raw['tables'].pop('product_links',None)
                raw['tables'].pop('target_history',None)
            write_outputs([(snapshot,json_text(raw))],False)
        write_outputs([(out,json_text(facts))],args.overwrite)
    except (ValueError, KeyError, OSError, ArithmeticError) as error:
        parser.exit(2,f'Analysis failed: {error}\n')


if __name__=='__main__':
    main()
