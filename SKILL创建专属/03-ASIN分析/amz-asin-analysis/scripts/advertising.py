"""Advertising grains are compared separately; no detail is rolled into ASIN spend."""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal as D, ROUND_CEILING
from collections import defaultdict
import json

from data import ad_links, iso

FIELDS=('impressions','clicks','cost','ad_orders','ad_sales','daily_budget')
IDS=('ad_type','campaign_id','group_id','source_report_kind','source_id','target_id','keyword_id','match_type','keyword_text','expression','search_term')


def ad_stats(rows, dates, currency):
    from engine import total,divide
    selected=[r for r in rows if r['business_date'] in dates]
    present={r['business_date'] for r in selected}
    result={k:total(r.get(k) for r in selected) for k in FIELDS}
    money={r.get('currency') for r in selected if any(r.get(k) is not None for k in ('cost','daily_budget','ad_sales'))}
    if len(money)!=1 or None in money or currency is not None and money!={currency}:
        result.update(cost=None,ad_sales=None,daily_budget=None)
    result.update(currency=next(iter(money)) if len(money)==1 else None, days=len(present), complete=present==set(dates),
                  ctr=divide(result['clicks'],result['impressions']),cpc=divide(result['cost'],result['clicks']),
                  cvr=divide(result['ad_orders'],result['clicks']),acos=divide(result['cost'],result['ad_sales']),
                  utilization=divide(result['cost'],result['daily_budget']))
    return result


def baseline_data(daily,periods,rows,asin):
    from engine import full_field
    scoped=[r for x in daily.values() for r in x['rows']]
    use_sales=not scoped or all(any(k in r for r in scoped) for k in ('clicks','ad_orders'))
    products=[r for r in rows if r['report_kind']=='product' and r.get('asin')==asin]
    selected=None
    for n in (14,30):
        period=periods[f'ad_baseline_{n}d']; dates=period['dates']
        if use_sales:
            clicks,orders=[full_field(period,k) for k in ('clicks','ad_orders')]
        else:
            a=ad_stats(products,dates,None)
            clicks,orders=(a['clicks'],a['ad_orders']) if a['complete'] else (None,None)
        qualified=clicks is not None and orders is not None and 1<=orders<clicks and (clicks>=30 or (orders>=3 and clicks>=15))
        p=orders/clicks if qualified else None
        line=max(10,int((D('0.05').ln()/(1-p).ln()).to_integral_value(rounding=ROUND_CEILING))) if qualified else None
        selected=dict(source='072' if use_sales else 'product',window=n,dates=dates,clicks=clicks,orders=orders,cvr=p,review_clicks=line,qualified=qualified)
        if qualified:
            break
    return selected


def matches_action(action, obj):
    return all(action.get(k) is None or action[k]==obj.get(k) for k in ('campaign_id','group_id','target_id','keyword_id','search_term'))


def heuristic(rows, end, object_type, currency):
    from engine import day
    for offset in (0,1):
        now=day(end,offset); tested=ad_stats(rows,[now],currency)
        before=ad_stats(rows,[day(end,i) for i in range(offset+1,offset+8)],currency)
        if not before['complete'] or not tested['complete']:
            continue
        state={str(r.get(k) or '').lower() for r in rows if r['business_date']==now for k in ('state','serving_status')}
        clicks=tested['clicks']; history=before['clicks']; spend=before['cost']
        cpc=(clicks is not None and clicks>=2 and history is not None and history>=10 and tested['cpc'] is not None
             and before['cpc'] is not None and before['cpc']>0 and tested['cpc']<=before['cpc']*D('.8'))
        paused='paused' in state or (tested['daily_budget'] is not None and spend is not None and tested['daily_budget']<spend/7)
        low_spend=(spend is not None and spend>0 and tested['cost'] is not None and tested['cost']<=spend/7*D('.8') and
                   (paused or object_type=='campaign' or history is not None and history>=21))
        if cpc or low_spend:
            return dict(action_date=now,review_after=(iso(now)+timedelta(days=3)).isoformat(),kind='suspected_cpc' if cpc else 'suspected_spend')
    return None


def evaluate_ads(bundle,meta,end,daily,periods,inventory,currency,actions):
    from engine import divide,full_field
    rows=bundle['tables']['ad_daily']; dates=periods['ad_14d']['dates']; today=meta['as_of']; baseline=baseline_data(daily,periods,rows,meta['asin'])
    f14={k:full_field(periods['prev_14d'],k) for k in ('sales','net_profit','ad_spend')}
    breakeven=divide(f14['net_profit']+f14['ad_spend'],f14['sales']) if all(v is not None for v in f14.values()) else None
    ceiling=breakeven if breakeven is None or meta['stage']=='pre_peak' or inventory['consumption_triggered'] else min(D('.20'),breakeven)
    d0=periods['d']; eligible_money=(ceiling is not None and d0['ratios']['acoas'] is not None and d0['ratios']['acoas']<=ceiling and
                                    d0['totals']['net_profit'] is not None and d0['totals']['net_profit']>0)
    links=ad_links(rows,meta['asin']); campaign_ids=sorted({(ad,cam) for ad,cam,_ in links})
    by_campaign=defaultdict(list); by_target=defaultdict(list); placements=[]
    for r in rows:
        if r['report_kind']=='campaign':
            by_campaign[r['ad_type'],r['campaign_id']].append(r)
        if r['report_kind'] in ('keyword','target','search_term'):
            by_target[tuple(r.get(k) for k in IDS)].append(r)
        if r['report_kind']=='placement':
            placements.append(dict(r, **ad_stats([r],[r['business_date']],currency)))
    cooldowns={}; candidates=[]; campaigns=[]; targets=[]; terms=[]
    active_explicit=[dict(r,kind='executed') for r in actions if r['executed'] and today<r['review_after']]

    def summarize(identity, members, kind):
        key=json.dumps([kind,*identity.values()],ensure_ascii=False,separators=(',',':'))
        obj=dict(identity,key=key,kind=kind,label=next((r.get('campaign_name') for r in members if r.get('campaign_name')),None),
                 context='本品' if members and all(r.get('asin')==meta['asin'] for r in members) else '活动共享口径',
                 start_date=dates[0],end_date=dates[-1])
        obj['d']=ad_stats(members,[today],currency)
        obj['prev_day']=ad_stats(members,periods['prev_day']['dates'],currency)
        obj['prev_7d']=ad_stats(members,periods['prev_7d']['dates'],currency)
        obj['ad_14d']=ad_stats(members,dates,currency)
        now,prior,a14=(obj[k] for k in ('d','prev_7d','ad_14d'))
        explicit=[r for r in active_explicit if matches_action(r,obj)]
        inferred=heuristic(members,end,kind,currency) if kind!='search_term' else None
        obj['cooldown']=max(explicit+([inferred] if inferred else []),key=lambda r:(r['review_after'],r['action_date'],r['kind']),default=None)
        if obj['cooldown']:
            cooldowns[key]=obj['cooldown']
        pc=baseline['cvr']
        qualified=pc is not None and a14['clicks'] is not None and a14['clicks']>=baseline['review_clicks']
        obj['sample_qualified']=qualified
        obj['zero_orders']=a14['ad_orders']==0 if a14['ad_orders'] is not None else None
        obj['zero_order_review']=bool(obj['zero_orders'] and qualified and a14['days']>=2 and not obj['cooldown'])
        prior_acos=prior['acos'] if prior['complete'] else None
        obj['high_acos']=a14['acos']>prior_acos if a14['acos'] is not None and prior_acos is not None else None
        obj['good_target']=bool(qualified and a14['cvr'] is not None and a14['cvr']>=pc)
        diffs={k:(now[k]/(prior[k]/7 if k=='impressions' else prior[k])-1) for k in ('impressions','ctr','cpc','cvr')
               if prior['complete'] and now[k] is not None and prior[k] is not None and prior[k]>0}
        obj['drivers']=diffs
        obj['driver']=max(diffs,key=lambda k:abs(diffs[k])) if diffs else None
        obj['budget_candidate']=bool(now['utilization'] is not None and now['utilization']>D('.80') and
                                     prior['complete'] and prior['utilization'] is not None and prior['utilization']>D('.70') and
                                     obj['good_target'] and now['cvr'] is not None and now['cvr']>=pc)
        obj['expand_eligible']=bool(obj['budget_candidate'] and eligible_money and not obj['cooldown'])
        return obj

    for ad,cam in campaign_ids:
        campaigns.append(summarize(dict(ad_type=ad,campaign_id=cam),by_campaign[ad,cam],'campaign'))
    for ids,members in by_target.items():
        info=dict(zip(IDS,ids)); kind='search_term' if members[0]['report_kind']=='search_term' else 'target'
        obj=summarize(info,members,kind)
        (terms if kind=='search_term' else targets).append(obj)
    def rank(obj):
        spend=obj['ad_14d']['cost']
        return (spend is None, -(spend or 0),obj['key'])
    terms.sort(key=rank); targets.sort(key=rank)
    peer_terms=defaultdict(list)
    for r in terms+targets:
        term=r.get('search_term') or r.get('keyword_text')
        if term:
            peer_terms[' '.join(term.casefold().split())].append(r)
    peers=[]
    for term,members in sorted(peer_terms.items()):
        if len({(r['ad_type'],r['campaign_id']) for r in members})<2:
            continue
        for row in sorted(members,key=rank):
            band=[r for r in members if (r['kind'],r['source_report_kind'])==(row['kind'],row['source_report_kind'])]
            spend=[r['ad_14d']['cost'] for r in band]
            peer=dict(row,term=term,spend_share=divide(row['ad_14d']['cost'],sum(spend,D(0))) if all(v is not None for v in spend) else None,
                      good_peer=any(o is not row and o['good_target'] for o in members))
            row['good_peer']=peer['good_peer']; peers.append(peer)
    candidate_rows=[r for r in campaigns+targets if r['budget_candidate']]
    for row in targets:
        row['manual_cut_eligible']=row['zero_order_review'] and not row.get('good_peer') and (row['prev_7d']['ad_orders']==0 and row['prev_7d']['complete'])
    return dict(operational_acoas_band=[D('.10'),D('.20')],breakeven_acoas=breakeven,effective_acoas_ceiling=ceiling,
                baseline=baseline,campaigns=campaigns,targets=targets,search_terms=terms,cross_campaign=peers,
                budget_candidates=candidate_rows,placements=placements,cooldowns=cooldowns,active_explicit=active_explicit)
