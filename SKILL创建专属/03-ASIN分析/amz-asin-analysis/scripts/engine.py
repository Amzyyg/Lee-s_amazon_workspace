"""按固定业务日计算事实、判断边界和双格式共用表格。"""
from __future__ import annotations

import argparse
import math
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal as D, ROUND_HALF_UP, localcontext
from pathlib import Path

sys.dont_write_bytecode = True
from data import (FILE_TABLES, METRICS, MONEY, VERSION, TZ, add_identity, identity, iso, json_read,
                  json_text, load_inputs, preflight, recent_actions, write_outputs)
from inventory import evaluate_stock
from advertising import evaluate_ads
from tables import report_tables

ZERO = D(0)
CENT = D('0.01')
STAGES = {'off_season': '平季守盘', 'pre_peak': '旺季预热', 'peak': '旺季冲量', 'clearance': '季末收尾'}
WINDOWS = {'d': (0,), 'prev_day': (1,), 'prev_7d': tuple(range(7,0,-1)),
           'prev_14d': tuple(range(14,0,-1)), 'same_weekday': (7,), 'same_weekday_4w': (28,21,14,7),
           'recent_7d': tuple(range(6,-1,-1)), 'prior_7d': tuple(range(13,6,-1)),
           'ad_14d': tuple(range(13,-1,-1)), 'ad_baseline_14d': tuple(range(14,0,-1)),
           'ad_baseline_30d': tuple(range(30,0,-1))}
RATIOS = {'units_per_order': ('units','orders'), 'net_margin': ('net_profit','sales'), 'acoas': ('ad_spend','sales'),
          'acos': ('ad_spend','ad_sales'), 'sales_per_unit': ('sales','units'), 'realized_price': ('actual_sales','units'),
          'realization_ratio': ('actual_sales','sales'), 'refund_rate': ('refunds','orders'), 'ad_order_share': ('ad_orders','orders'),
          'ctr': ('clicks','impressions'), 'cpc': ('ad_spend','clicks'), 'ad_cvr': ('ad_orders','clicks')}
BRIDGE_LABELS = ('销量变动（按基期实收单价）', '实收均价与折扣变动', '广告花费变动', '退款金额变动', '其他费用与结算残差')


def total(values):
    vals = list(values)
    return sum(vals,ZERO) if vals and all(v is not None for v in vals) else None


def divide(a,b):
    return a / b if a is not None and b is not None and b > 0 else None


def diff(a,b):
    return a-b if a is not None and b is not None else None


def day(d,n):
    return (d-timedelta(days=n)).isoformat()


def group(rows,*fields):
    result=defaultdict(list)
    for r in rows:
        result[tuple(r.get(k) for k in fields)].append(r)
    return result


def no_warnings(warnings):
    return warnings in (None, '', '[]', '{}') or warnings == [] or warnings == {}


def chosen_publications(rows):
    selected={}
    for r in rows:
        if r.get('interface_code') != '072' or str(r.get('dimension','')).strip().lower() != 'asin':
            continue
        key=(r.get('market_id'),r['business_date'],r.get('scope_key'))
        rank=(r.get('published_at') or '', str(r.get('batch_id') or '').zfill(30))
        if key not in selected or rank > selected[key][0]:
            selected[key]=(rank,r)
        elif rank == selected[key][0] and selected[key][1] != r:
            raise ValueError('Conflicting selected coverage rows')
    return group((v[1] for v in selected.values()), 'market_id','business_date')


def market_days(rows, cover, dates, market, explicit_rows, fields):
    daily={}
    rows=group(rows,'market_id','business_date')
    for date in dates:
        now=rows.get((market,date),[])
        publications=cover.get((market,date),[])
        valid=[r for r in publications if r.get('projected_at') and r.get('row_count') is not None and
               r.get('row_count') == r.get('projected_rows') and r['row_count'] >= 0 and no_warnings(r.get('warnings'))]
        if explicit_rows:
            covered=bool(now)
        else:
            batches={r.get('batch_id') for r in valid if r.get('batch_id') is not None}
            matched=[r for r in now if r.get('batch_id') in batches]
            covered=bool(valid) and len(publications)==len(valid) and len(matched)==len(now)
            if covered and any(r.get('batch_id') is None for r in valid):
                covered=False
        missing={k: None for k in fields}
        if covered and now:
            missing={k: total(r.get(k) for r in now) for k in fields}
        elif covered:
            missing.update({k: ZERO for k in ('units','orders') if k in fields})
        daily[date]=dict(covered=covered, confirmed_zero=covered and not now, rows=now, values=missing)
    return daily


def period(dates,daily,monetary):
    observed=[daily[k]['values'] for k in dates if daily[k]['covered']]
    coverage_count=len(observed)
    known={k:sum(r[k] is not None for r in observed) for k in METRICS}
    sums={k:total(r[k] for r in observed if r[k] is not None) if monetary or k not in MONEY else None for k in METRICS}
    ratios={k:divide(sums[a],sums[b]) if known[a]==known[b]==coverage_count else None for k,(a,b) in RATIOS.items()}
    return dict(start_date=min(dates),end_date=max(dates),dates=dates,requested_days=len(dates),covered_days=coverage_count,
                totals=sums,daily_avg={k:divide(v,known[k]) for k,v in sums.items()},ratios=ratios,field_days=known,
                state='complete' if coverage_count==len(dates) and all(known[k]==len(dates) and sums[k] is not None for k in METRICS) else
                      'partial' if coverage_count else 'unavailable')


def full_field(p,k,basis='totals'):
    return p[basis][k] if p['field_days'][k] == p['requested_days'] else None


def bridge(current, baseline, basis, currency):
    u0,r0,n0,a0,f0=(full_field(baseline,k,basis) for k in ('units','actual_sales','net_profit','ad_spend','refund_amount'))
    u1,r1,n1,a1,f1=(full_field(current,k,basis) for k in ('units','actual_sales','net_profit','ad_spend','refund_amount'))
    revenue,net=diff(r1,r0),diff(n1,n0)
    ad,refund=diff(a0,a1),diff(f0,f1)
    note=None
    volume=price=None
    if u0 is not None and u0>0 and u1 is not None and r0 is not None:
        if u1==0 and r1==0:
            volume,price,note=-r0,ZERO,'当日0件无成交单价变动'
        elif u1>0:
            volume=(u1-u0)*r0/u0
            # Algebraically identical to the difference of the two realized prices times U1.
            price=diff(revenue,volume)
    split=total((volume,price,ad,refund))
    residual=diff(net,split)
    alt=diff(net,total((revenue,ad,refund)))
    quant=lambda x: x.quantize(CENT,rounding=ROUND_HALF_UP) if x is not None else None
    displayed=[quant(x) for x in (volume,price,ad,refund,residual)]
    adj=None
    if residual is not None:
        displayed[4]=quant(net)-sum(displayed[:4],ZERO)
        adj=displayed[4]-quant(residual)
    return dict(currency=currency,current_dates=current['dates'],baseline_dates=baseline['dates'],basis=basis,
                raw=dict(zip(BRIDGE_LABELS,(volume,price,ad,refund,residual))),display=dict(zip(BRIDGE_LABELS,displayed)),
                net_delta=net,display_net_delta=quant(net),realized_sales_delta=revenue,net_residual=alt,
                rounding_adjustment=adj,complete=residual is not None,note=note)


def poisson(mean):
    if mean is None:
        return None
    if mean == 0:
        return (0,0)
    lam=float(mean)
    mode=int(lam)
    # Sum relative weights around the mode; avoids underflow of exp(-lambda).
    weights={mode:1.0}
    val=1.0
    for k in range(mode,0,-1):
        val*=k/lam
        if val<1e-18:
            break
        weights[k-1]=val
    val,k=1.0,mode
    while True:
        k+=1
        val*=lam/k
        if val<1e-18:
            break
        weights[k]=val
    s=sum(weights.values()); cdf=0.0; lower=None
    for k in sorted(weights):
        cdf+=weights[k]/s
        if lower is None and cdf>=0.025:
            lower=k
        if cdf>=0.975:
            return lower,k
    raise ArithmeticError('Could not compute the Poisson interval')


def current_listings(rows):
    result=[]
    for members in group(rows,'listing_id','sku','msku','fulfillment').values():
        ordered=sorted(members,key=lambda r:(r.get('published_at') or '',str(r.get('row_no') or '').zfill(30)),reverse=True)
        if not any(ordered[0].get(k) for k in ('listing_id','sku','msku')):
            raise ValueError('Listing row has no listing/SKU identity')
        result.append(ordered[0])
    return result


def business_lines(facts):
    inv=facts['inventory']; sales=facts['sales_profit']; gates=facts['action_gates']
    stage=STAGES[facts['meta']['stage']]
    labels=[]
    if sales['peak_zero']:
        labels.append('旺季零销量或零订单')
    if inv['consumption_triggered']:
        labels.append('库存偏多·促消耗')
    if gates['stockout_brake_active']:
        labels.append('补货接力有缺口')
    if not gates['core_judgment_allowed']:
        return [f"状态：{stage}｜昨日销售未到"+('｜'+'、'.join(labels) if labels else ''),
                '昨日销售尚未到齐，今日核心判断等数据到齐再做。','今日操作：先核对昨日销售是否已到齐。']
    if sales['peak_zero']:
        return [f"状态：{stage}｜"+'、'.join(labels),'旺季出现零销量或零订单，当日就要查。','今日操作：核对可售状态、挂牌和广告流量。']
    if inv['consumption_triggered']:
        return [f"状态：{stage}｜"+'、'.join(labels),'现货或库龄需要消化。','今日操作：检查现货可售、促销与折扣安排。']
    if gates['stockout_brake_active']:
        return [f"状态：{stage}｜补货接力有缺口",'预计现货先用完，已确认的下一批货更晚到。','今日操作：核对接力日期和在途批次。']
    if (sales['inside_noise'] and inv['dos'] is not None and facts['periods']['d']['state']=='complete' and
            facts['periods']['d']['totals']['net_profit']>=0):
        return [f"状态：{stage}｜销量在常见波动内",'昨日销量在近期日常范围内。','今日正常，不用动']
    return [f"状态：{stage}｜继续观察",'核对昨日订单、实际到手价与广告变化。','今日操作：先核对明细，不做急调。']


def analyze(bundle, stage='off_season', remaining=None, actions=()):
    if remaining is not None and remaining<0:
        raise ValueError('days-to-season-end must be nonnegative')
    tables=bundle['tables']; statuses=bundle['table_status']; meta=dict(bundle['meta'],stage=stage); end=iso(meta['as_of'])
    dates=[day(end,n) for n in range(35,-1,-1)]
    coverage=chosen_publications(tables['coverage'])
    explicit=meta['adapter']=='files' and statuses['coverage']=={'state':'unavailable','reason':'not_provided'}
    daily=market_days(tables['sales'],coverage,dates,meta['market_id'],explicit,METRICS)
    money_rows=[r for datum in daily.values() if datum['covered'] for r in datum['rows'] if any(r.get(k) is not None for k in MONEY)]
    currencies={r.get('currency') for r in money_rows}; currency=next(iter(currencies)) if len(currencies)==1 and None not in currencies else None
    periods={k:period([day(end,n) for n in offsets],daily,currency is not None) for k,offsets in WINDOWS.items()}
    today=daily[meta['as_of']]; vals=today['values']; allowed=today['covered']
    mean=full_field(periods['prev_7d'],'units','daily_avg'); noise=poisson(mean)
    peak=stage=='peak' and allowed and (vals['units']==0 or vals['orders']==0)
    inventory=evaluate_stock(bundle,meta,end,remaining,currency,coverage,explicit,daily,noise)
    advertising=evaluate_ads(bundle,meta,end,daily,periods,inventory,currency,actions)
    gates=dict(core_judgment_allowed=allowed,restock_prompts_allowed=stage!='clearance',
               stockout_brake_active=inventory['stockout_brake'],budget_expansion_allowed=allowed and inventory['expansion_supply_ok'],
               cooldown=advertising['cooldowns'])
    finance=dict(currency=currency,currency_status='single' if currency else 'mixed_or_unknown',peak_zero=peak,
                 baseline_lambda=mean,poisson_95=noise,inside_noise=stage=='off_season' and noise is not None and vals['units'] is not None and noise[0]<=vals['units']<=noise[1],
                 non_ad_orders=diff(vals['orders'],vals['ad_orders']),listing_rows=current_listings(tables['listings']), promotion_rows=tables['promotions'],
                 bridges={'day_vs_prev_7d':bridge(periods['d'],periods['prev_7d'],'daily_avg',currency),
                          'recent_vs_prior_7d':bridge(periods['recent_7d'],periods['prior_7d'],'totals',currency)})
    cv=dict(requested_dates=dates,projected_dates=[] if explicit else [d for d,x in daily.items() if x['covered']],
            missing_dates=[d for d,x in daily.items() if not x['covered']],row_bearing_dates=[d for d,x in daily.items() if x['rows']],
            confirmed_zero_dates=[d for d,x in daily.items() if x['confirmed_zero']],core_judgment_allowed=allowed,
            field_missing={k:[d for d,x in daily.items() if x['values'][k] is None] for k in METRICS})
    facts=dict(schema_version=VERSION,meta=meta,coverage=cv,periods=periods,sales_profit=finance,
               inventory=inventory,advertising=advertising,action_gates=gates)
    facts['business_lines']=business_lines(facts)
    facts['report_tables']=report_tables(facts,statuses)
    return facts


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    add_identity(parser)
    for name in FILE_TABLES:
        parser.add_argument('--'+name.replace('_','-'))
    for name in ('bundle','relay-plan','recent-actions'):
        parser.add_argument('--'+name)
    parser.add_argument('--out-dir',required=True)
    parser.add_argument('--overwrite',action='store_true')
    parser.add_argument('--stage',choices=tuple(STAGES),default='off_season')
    parser.add_argument('--days-to-season-end',type=int)
    args=parser.parse_args()
    try:
        scope=identity(args)
        paths=[getattr(args,k) for k in (*FILE_TABLES,'bundle','relay_plan','recent_actions')]
        out,=preflight((Path(args.out_dir)/'facts.json',),args.overwrite,paths)
        bundle=load_inputs(args,scope)
        actions=recent_actions(json_read(args.recent_actions),iso(scope['as_of'])) if args.recent_actions else []
        with localcontext() as context:
            context.prec=60
            fact=analyze(bundle,args.stage,args.days_to_season_end,actions)
        write_outputs([(out,json_text(fact))],args.overwrite)
    except (ValueError, KeyError, OSError, ArithmeticError) as error:
        parser.exit(2, f'Analysis failed: {error}\n')


if __name__=='__main__':
    main()
