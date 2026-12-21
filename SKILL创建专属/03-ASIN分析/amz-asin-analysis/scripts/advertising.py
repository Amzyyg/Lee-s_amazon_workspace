"""Advertising decisions are evidence at a single position, never console operations."""
from collections import defaultdict
from math import exp, lgamma, log
from statistics import median
import json
import re
import unicodedata

from finance import num, total, ratio, shift, display


def root(text):
    value = unicodedata.normalize('NFKC',str(text or '')).casefold()
    value = re.sub(r'(\d+)\s*[- ]?\s*(?:volts?|v)\b',r'\1v',value)
    tokens = re.findall(r'[^\W_]+',value)
    return ' '.join(sorted({w[:-1] if len(w)>3 and w.endswith('s') and not w.endswith('ss') else w for w in tokens}))


def upper_tail(k, lam):
    if int(k)!=k or min(k,lam)<0:
        raise ValueError('Invalid Poisson observation')
    k = int(k)
    if k==0 or lam==0:
        return 1.0 if k==0 else 0.0
    # Sum away from the mode to avoid cancellation for small tail probabilities.
    start = k if k>lam else k-1
    term = exp(start*log(lam)-lam-lgamma(start+1))
    result = term
    j = start
    while term>1e-16 and (k>lam or j>0):
        if k>lam:
            j += 1
            term *= lam/j
        else:
            term *= j/lam
            j -= 1
        result += term
    return min(1.,result) if k>lam else max(0.,1-result)


def good_probability(cost,orders,target):
    if None in (cost,orders,target) or target<=0 or orders<0 or cost<0 or int(orders)!=orders:
        return 1.
    return upper_tail(orders,cost/target)


def shrunk_cvr(orders,clicks,asin_cvr):
    if orders is None or asin_cvr is None:
        return None
    return asin_cvr if clicks is None else (orders+30*asin_cvr)/(clicks+30)


def sibling_key(node):
    kind=node['kind']
    return tuple(node['parts'][:{'活动':1,'广告组':2,'广告位':2,'投放词':3,'搜索词':4}[kind]])


def abnormal_cpa(node,be):
    if node['verdict'] in ('好','偏贵'):
        return False
    if node['ad_orders']==0:
        return bool(be and be>0 and node['cost'] is not None and node['cost']>=3*be)
    return bool(node['cpa'] is not None and ((be and be>0 and node['cpa']>=3*be) or (node['peer_ratio'] or 0)>=1.8))


def verdict(cost, orders, be, target):
    if be is not None and be<=0:
        return '不打广告也亏'
    if None in (cost,orders,be) or min(cost,orders)<0:
        return '数据不够'
    cpa = ratio(cost,orders)
    if (orders==0 or cpa>be) and cost >= {0:3,1:4.7,2:6.3}.get(orders,0)*be:
        return '超保本'
    if cpa is None or cpa>be or target is None:
        return '数据不够'
    if cpa<=target:
        return '好' if good_probability(cost,orders,target)<=.05 and orders>=3 else '数据不够'
    return '偏贵'


def key(parts):
    return json.dumps(parts,ensure_ascii=False,separators=(',',':'))


def target_id(r):
    return r.get('keyword_id') or r.get('target_id') or r.get('source_id') or r.get('keyword_text') or r.get('expression')


def stats(rows):
    return {f:total(num(r.get(f)) for r in rows) for f in ('cost','ad_orders','clicks','impressions')}


def last(rows, field):
    return next((r[field] for r in reversed(rows) if r.get(field) is not None),None)


def node(parts, rows, day, money, baseline):
    rows = sorted(rows,key=lambda r:r['business_date'])
    cutoff = shift(day,-3)
    mature = [r for r in rows if shift(cutoff,-29)<=r['business_date']<=cutoff]
    values = stats(mature)
    v = verdict(values['cost'],values['ad_orders'],money['be'],money['target'])
    term = last(rows,'search_term') if parts[0]=='搜索词' else last(rows,'keyword_text') or last(rows,'expression') or ('自动投放' if parts[0]=='投放词' else parts[-1])
    latest = rows[-1]
    state = last(rows,'serving_status') or last(rows,'state')
    active = max((r['business_date'] for r in rows if num(r.get('impressions')) and num(r['impressions'])>0),default=None)
    paused = bool(state and any(word in str(state).upper() for word in ('PAUSED','ARCHIVED','STOPPED','DISABLED')))
    inferred = not paused and active and active<shift(day,-2) and (not state or latest['business_date']<shift(day,-3))
    changes = []
    for field in ('bid','daily_budget','state','serving_status','bid_adjustment'):
        known = [r for r in rows if r.get(field) is not None]
        for a,b in zip(known,known[1:]):
            if a[field]!=b[field]:
                changes.append((b['business_date'],field))
    if parts[0]=='投放词' and last(rows,'target_id') and not changes:
        for a,b in zip(rows,rows[1:]):
            x,y = (ratio(num(r.get('cost')),num(r.get('clicks'))) for r in (a,b))
            if x and y is not None and y<=.8*x:
                changes.append((b['business_date'],'点击单价下降（推断）'))
    changed,field = max(changes,default=(None,None))
    bid_values=[num(r['bid']) for r in rows if r.get('bid') is not None and changed and r['business_date']<changed]
    lowered=bool(bid_values and last(rows,'bid') is not None and num(last(rows,'bid'))<bid_values[-1])
    since = [r for r in rows if changed and r['business_date']>=changed]
    post = stats(since)
    prev = [r for r in rows if changed and shift(changed,-7)<=r['business_date']<changed]
    prior = stats(prev)
    cliff = any((ratio(post[f],len(since)) or 0)<.3*(ratio(prior[f],len(prev)) or 0) for f in ('impressions','clicks') if None not in (post[f],prior[f]))
    settled = stats([r for r in since if r['business_date']<=cutoff])
    burn = money['be'] is not None and money['be']>0 and settled['ad_orders']==0 and settled['cost'] is not None and settled['cost']>3*money['be']
    cvr = ratio(values['ad_orders'],values['clicks'])
    before = stats([r for r in rows if r['business_date'] in baseline and r['business_date']<=cutoff])
    prior_cvr = ratio(before['ad_orders'],before['clicks'])
    tags = [v]
    if prior_cvr and cvr is not None and cvr<=.5*prior_cvr:
        tags.append('转化率大跌')
    capped = {r['business_date'] for r in mature if num(r.get('daily_budget')) and num(r.get('cost')) is not None and num(r['cost'])>=.95*num(r['daily_budget'])}
    if len(capped)>=3:
        tags.append('预算常打满')
    if paused or inferred:
        tags.append('已停' if paused else '已停（推断）')
    return dict(values,in_window=bool(mature),variants=sorted({r['search_term'] for r in mature if r.get('search_term')}),kind=parts[0],parts=list(parts),id=key(parts),term=term,root=root(term),campaign=parts[1],group=parts[2] if len(parts)>2 else None,
                cpa=ratio(values['cost'],values['ad_orders']),cvr=cvr,cvr_change=ratio(cvr-prior_cvr,prior_cvr) if None not in (cvr,prior_cvr) else None,cpc=ratio(values['cost'],values['clicks']),verdict=v,tags=tags,match=last(rows,'match_type'),
                state=state,capped_days=len(capped),bid=num(last(rows,'bid')),budget=num(last(rows,'daily_budget')),adjust=num(last(rows,'bid_adjustment')),changed=changed,field=field,lowered=lowered,post_cost=post['cost'],
                urgent='流量断崖' if cliff else '调整后仍在烧钱' if burn else None,stopped=bool(paused or inferred),last_active=active,through=latest['business_date'],
                base_orders=ratio(before['ad_orders'],sum(dt<=cutoff for dt in baseline)),recent_orders=ratio(stats([r for r in rows if shift(cutoff,-6)<=r['business_date']<=cutoff])['ad_orders'],7),
                advice='保留' if v=='好' else '继续观察',action=None,impact=None,confirm=0,hidden=False,shared=False)


def ad_report(bundle, money, stock, stage, base_dates, previous, peak_zero=False, promo_dates=()):
    tables,meta = bundle['tables'],bundle['meta']
    day,asin = meta['as_of'],meta['asin']
    sales_currency = {r.get('currency') for r in tables['sales']}
    rows = [r if len(sales_currency)==1 and r.get('currency') in sales_currency and r.get('currency') else dict(r,cost=None,bid=None,daily_budget=None) for r in tables['ad_daily']]
    products = tables['product_links']
    members = defaultdict(set)
    for r in products:
        if r['business_date'] < shift(day,-32):
            continue
        members[(r['ad_type'],r['campaign_id'])].add(r.get('asin'))
    buckets = defaultdict(list)
    target_names = {root(r.get('keyword_text') or r.get('expression')) for r in tables['target_history']}
    own_campaigns={r['campaign_id'] for r in products if r['ad_type']=='SP' and r.get('asin')==asin}
    store_positions=defaultdict(list)
    for r in tables['target_registry']:
        name=root(r.get('keyword_text'))
        # The exported registry is already scoped by the ASIN's historical campaign keys.
        if not r.get('campaign_id') or r['campaign_id'] in own_campaigns:
            target_names.add(name)
        else:
            store_positions[name].append(r)
    target_roots = {(r['campaign_id'],r.get('group_id'),target_id(r)):key([root(r['keyword_text']),str(r.get('match_type') or '')]) for r in tables['target_history'] if r.get('keyword_text')}
    campaign_labels = {r['campaign_id']:r.get('campaign_name') for r in rows if r.get('campaign_name')}
    for r in rows:
        if r['ad_type']!='SP' or r['report_kind'] not in ('product','campaign','keyword','target','placement','search_term'):
            continue
        c,g,t = r['campaign_id'],r.get('group_id'),target_id(r)
        tid = target_roots.get((c,g,t),t)
        if asin not in members[('SP',c)]:
            continue
        kind = r['report_kind']
        if kind in ('keyword','target'):
            if not t:
                continue
            parts = ('投放词',c,g,tid)
        elif kind=='search_term':
            if not t or not r.get('search_term'):
                continue
            parts = ('搜索词',c,g,tid,root(r['search_term']))
        elif kind=='product':
            if r.get('asin')!=asin:
                continue
            buckets[('广告组',c,g)].append(r)
            if len(members[('SP',c)])==1:
                continue
            parts = ('活动',c)
        elif kind=='campaign':
            if len(members[('SP',c)])>1:
                continue
            parts = ('活动',c)
        else:
            parts = ('广告位',c,r.get('placement'))
        buckets[parts].append(r)
    nodes = [node(k,v,day,money,base_dates) for k,v in buckets.items()]
    campaign_states = defaultdict(list)
    for r in rows:
        if r['report_kind']=='campaign' and r['ad_type']=='SP' and r.get('serving_status'):
            campaign_states[r['campaign_id']].append(r)
    for n in nodes:
        if n['kind']=='活动' and campaign_states[n['campaign']]:
            latest = max(campaign_states[n['campaign']], key=lambda r:r['business_date'])
            n['state'] = latest['serving_status']
            n['stopped'] = any(x in n['state'].upper() for x in ('PAUSED','ARCHIVED','STOPPED','DISABLED'))
            n['through'] = latest['business_date']
    for n in nodes:
        days=[r for r in buckets[tuple(n['parts'])] if r['business_date'] in promo_dates and r['business_date']<=shift(day,-3)]
        n['promo_orders']=ratio(stats(days)['ad_orders'],len(promo_dates))
        n['campaign_name']=campaign_labels.get(n['campaign']) or n['campaign']
    campaigns = {n['campaign']:n for n in nodes if n['kind']=='活动'}
    targets = [n for n in nodes if n['kind']=='投放词']
    searches = [n for n in nodes if n['kind']=='搜索词']
    all_paused = bool(campaigns) and all(n['stopped'] for n in campaigns.values())
    last_dates = [n['last_active'] for n in campaigns.values() if n['last_active']]
    pause = max(last_dates,default=None) if all_paused else None
    pooled = defaultdict(list)
    by_campaign = defaultdict(list)
    for n in nodes:
        by_campaign[n['campaign']].append(n)
        count = len(members[('SP',n['campaign'])])
        n['shared'] = count>1
        if count>1:
            n['tags'].append(f'共用 {count} 品')
            n['advice']='活动合计参考' if n['kind']!='活动' else '本品份额'
        if not n['shared'] and n['kind'] in ('投放词','搜索词'):
            pooled[n['kind'],n['root']].append(n)
        n['hidden']=n['stopped'] and not (pause and n['last_active'] and n['last_active']>=shift(pause,-2))
    target_orders = sorted(((sum(n['ad_orders'] or 0 for n in ns),r) for (k,r),ns in pooled.items() if k=='投放词'),reverse=True)
    head, accumulated = set(),0
    pp = [r for r in products if r.get('asin')==asin and r['ad_type']=='SP' and shift(day,-32)<=r['business_date']<=shift(day,-3)]
    whole = stats(pp)
    asin_cvr = ratio(whole['ad_orders'],whole['clicks'])
    order_total=whole['ad_orders']
    for orders,name in target_orders:
        if not orders or not order_total or accumulated>order_total/2:
            break
        head.add(name)
        accumulated+=orders
    if order_total is not None and accumulated<=order_total/2:
        head.clear()
    for n in targets:
        if not n['shared'] and n['root'] in head:
            n['tags'].append('大词')
            campaign=campaigns.get(n['campaign'])
            if campaign and '大词' not in campaign['tags']:
                campaign['tags'].append('大词')
    group_members=defaultdict(set)
    for r in products:
        if r['ad_type']=='SP':
            group_members[r['campaign_id'],r.get('group_id')].add(r.get('asin'))
    current_bids={'keyword':{},'target':{}}
    for r in sorted(tables['target_history'],key=lambda x:x['business_date']):
        c,g=r['campaign_id'],r.get('group_id')
        if r['ad_type']=='SP' and group_members[c,g]=={asin} and r.get('bid') is not None:
            current_bids[r['report_kind']][c,g,target_id(r)]=num(r['bid'])
    bids=list((current_bids['keyword'] or current_bids['target']).values())
    bid_cap=2*median(bids) if bids else None
    be,goal = money['be'],money['target']
    allowed = stock['scale_ok'] and be is not None and be>0
    growth = stage in ('peak','pre_peak')
    protected = set(w for r in target_names for w in r.split())
    protected.update(w for r in rows if r['report_kind']=='search_term' and (num(r.get('ad_orders')) or 0)>0 for w in root(r.get('search_term')).split())
    protected.update(w for n in searches if n['ad_orders'] and n['ad_orders']>0 for w in n['root'].split())
    hist = previous.get('nodes',{})
    for n in nodes:
        old = hist.get(n['id'],{})
        n['confirm'] = (old.get('confirm',0)+1) if n['verdict']=='超保本' else 0
        n['good_p']=good_probability(n['cost'],n['ad_orders'],goal)
        n['confirmed_good']=n['verdict']=='好'
        if n['confirm'] and n['cpa'] is not None and be and be>0:
            n['tags'][0]=f"超保本 ×{n['cpa']/be:.1f}（第 {n['confirm']} 次）"
        peers = [x['cpa'] for x in nodes if x['kind']==n['kind'] and x['id']!=n['id'] and x['cpa'] is not None
                 and (x['ad_orders'] or 0)>=2 and sibling_key(x)==sibling_key(n)]
        n['peer_ratio']=ratio(n['cpa'],median(peers)) if len(peers)>=3 else None
        if abnormal_cpa(n,be):
            n['tags'].append('异常高')
    actions = []
    def suggest(n,verb,impact=None):
        n['action']=n['advice']=verb
        n['impact']=impact
        label=next((name for prefix,name in (
            ('大词降竞价','出价下调'),('下调坏位置','出价下调'),('出价降至','出价下调'),('降 ','出价下调'),
            ('广告位加价比例','广告位下调'),('调整后仍在烧钱','暂停投放词'),('考虑暂停','暂停投放词'),
            ('考虑停','暂停投放词'),('广告组','添加否定'),('增加活动预算','调高预算'),('加价','出价上调'),
            ('核对最近调整','复核历史调整')) if verb.startswith(prefix)),verb)
        location=' / '.join(str(x) for x in (n['campaign_name'],'广告组 …'+str(n['group'])[-6:] if n['group'] else None,n['term']) if x)
        actions.append(dict(id=n['id'],text=verb,label=label,subject=location,key='花费 '+display(n['cost'])+'，订单 '+display(n['ad_orders']),impact=impact,urgent=bool(n['urgent'] or peak_zero),bid=n['bid'],budget=n['budget'],state=n['state']))
    for c,group in by_campaign.items():
        bad_places=[n for n in group if n['kind']=='广告位' and n['verdict'] in ('超保本','偏贵')]
        placement=bad_places[0] if len(bad_places)==1 and (bad_places[0]['adjust'] or 0)>0 else None
        prior_levers={n['kind'] for n in group if n['changed'] and n['changed']>shift(day,-7) and n['field'] in ('bid','bid_adjustment')}
        for n in group:
            if (all_paused and n['kind']=='投放词' and not n['shared'] and pause and n['last_active']
                    and n['last_active']>=shift(pause,-6) and n['verdict'] in ('超保本','偏贵')
                    and goal and goal>0 and n['bid'] and n['cpc'] and n['clicks'] is not None and asin_cvr is not None):
                cvr=shrunk_cvr(n['ad_orders'],n['clicks'],asin_cvr)
                fraction=max(.7,min(1.,goal*cvr/n['cpc']))
                if fraction<1:
                    n['resume_bid']=round(n['bid']*fraction,2)
                    n['advice']='如恢复，出价 '+display(n['bid'])+' → '+display(n['resume_bid'])+'；保持暂停时不用调整'
            if n['shared'] or n['hidden'] or n['stopped'] or campaigns.get(c,{}).get('stopped') or n['kind']=='广告组':
                continue
            v=n['verdict']
            term_head=n['kind']=='投放词' and n['root'] in head
            sides=pooled.get((n['kind'],n['root']),[])
            pooled_v=verdict(total(x['cost'] for x in sides),total(x['ad_orders'] for x in sides),be,goal)
            if v=='好' and pooled_v=='超保本':
                n['advice']='整体差，但这里好，别动'
                continue
            if n['changed'] and not (n['urgent'] or peak_zero) and (n['changed']>shift(day,-7) or be is None or n['post_cost'] is None or n['post_cost']<3*max(0,be)):
                n['advice']='观察期，等满七天并积累新花费'
                continue
            if n['urgent']=='调整后仍在烧钱' and n['kind'] in ('投放词','搜索词'):
                if term_head:
                    suggest(n,'大词降竞价 30%，当日复查')
                elif n['kind']=='投放词':
                    suggest(n,'调整后仍在烧钱，建议暂停并当日复查')
                else:
                    n['advice']='立即核对父投放词与组内其他位置'
                continue
            if n['kind']=='活动':
                if allowed and '预算常打满' in n['tags'] and stage!='clearance' and any(x['kind']=='投放词' and x['confirmed_good'] for x in group) and not prior_levers and not placement:
                    suggest(n,'增加活动预算，七天后复看')
                continue
            if n['kind']=='搜索词':
                if v=='数据不够' and pooled_v=='超保本':
                    parent=next((x for x in group if x['kind']=='投放词' and x['parts'][1:4]==n['parts'][1:4]),None)
                    if parent: parent['mixed']=True
                if v=='超保本' and n['confirm']>=2 and not placement:
                    same=[x for x in sides if x['campaign']==c and x['group']==n['group'] and x['verdict']=='好']
                    if same:
                        parent=next((x for x in group if x['kind']=='投放词' and x['parts'][1:4]==n['parts'][1:4]),None)
                        if parent and not parent['shared'] and not parent['stopped']:
                            parent['mixed']=True
                        n['advice']='同组有好位置，仅降坏投放词出价'
                    else:
                        product_term=n['term'].strip().casefold().startswith('b0')
                        verb='广告组商品定位否定' if product_term else '广告组精准否定'
                        tokens=[w for w in n['root'].split() if w not in protected and len({x['root'] for x in group if x['kind']=='搜索词' and x['group']==n['group'] and x['ad_orders']==0 and x['confirm']>=2 and w in x['root'].split()})>=2]
                        if tokens and n['ad_orders']==0 and not product_term and n['root'] not in head:
                            verb='广告组词组否定 '+tokens[0]
                        suggest(n,verb,n['cost']/30 if n['cost'] is not None else None)
                continue
            if (placement and placement!=n) or (n['kind']=='广告位' and n!=placement) or (prior_levers and n['kind'] not in prior_levers):
                n['advice']='本周期只调一个杠杆'
                continue
            cvr=shrunk_cvr(n['ad_orders'],n['clicks'],asin_cvr)
            fraction=ratio(goal*cvr if None not in (goal,cvr) else None,n['cpc'])
            if n['urgent']=='流量断崖' and allowed:
                suggest(n,'核对最近调整并考虑恢复上一档')
            elif v in ('超保本','偏贵','不打广告也亏') or (v=='数据不够' and pooled_v=='超保本'):
                cut=.10 if v=='数据不够' else min(.3,max(0.,1-fraction)) if fraction is not None else None
                if v=='不打广告也亏':
                    cut=.3
                if n['kind']=='广告位' and cut:
                    suggest(n,'广告位加价比例降至 '+display(n['adjust']*(1-cut))+'%',n['cost']*cut/30)
                elif v=='超保本' and n['confirm']>=2 and not term_head:
                    suggest(n,'考虑暂停此投放词',n['cost']/30)
                elif term_head and v=='超保本' and n['confirm']>=2 and n['field']=='bid' and n.get('lowered') and not n['urgent']:
                    suggest(n,'考虑停，预计每天少 '+display(n['ad_orders']/30)+' 单',n['cost']/30)
                elif cut:
                    verb='降 '+display(100*cut)+'%' if n['bid'] is None else '出价降至 '+display(n['bid']*(1-cut))
                    suggest(n,verb,n['cost']*cut/30)
            elif allowed and n['confirmed_good'] and (growth or stock['overstock']):
                if fraction is not None and fraction>1:
                    inc=min(.2,fraction-1)
                    suggest(n,'加价 '+display(inc*100)+'%，七天后复看'+('；建议考虑降价或做促销' if stock['overstock'] else ''))
    for n in targets:
        if n.get('mixed') and not n['stopped'] and not n['shared'] and not campaigns.get(n['campaign'],{}).get('stopped') and not n['advice'].startswith(('观察期','本周期')):
            actions[:]=[a for a in actions if a['id']!=n['id']]
            suggest(n,'下调坏位置投放词出价 10%',None if n['cost'] is None else n['cost']/300)
    harvest,watch=[],[]
    for (kind,r),positions in pooled.items():
        if kind!='搜索词' or r in target_names or not goal or goal<=0:
            continue
        observed=[n for n in positions if n['in_window']]
        cost,orders,clicks=(total(n[f] for n in observed) for f in ('cost','ad_orders','clicks'))
        if None in (cost,orders) or orders<2 or cost/orders>goal:
            continue
        p=good_probability(cost,orders,goal)
        sources=sorted({n['campaign_name']+' / 广告组 …'+str(n['group'])[-6:] for n in observed if n['ad_orders'] and n['ad_orders']>0})
        bid_cvr=shrunk_cvr(orders,clicks,asin_cvr)
        bid=goal*bid_cvr if bid_cvr is not None else None
        if bid is not None and bid_cap is not None:
            bid=min(bid,bid_cap)
        registry=store_positions[r]
        external={x['campaign_id'] for x in registry if x.get('campaign_id')}
        aggregate=[x for x in tables['store_targets'] if root(x.get('keyword_text'))==r]
        outside=len(external)
        matches=sorted({str(x['match_type']) for x in registry+aggregate if x.get('match_type') is not None})
        item=dict(term=observed[0]['term'],sources=sources,root=r,orders=orders,cost=cost,p=p,bid=bid,
                  bid_cvr=bid_cvr,bid_note='无现有出价参考' if bid_cap is None and bid is not None else None,match=None,enabled=False,store_count=outside,
                  store_counts=[(x.get('match_type'),x.get('campaigns')) for x in aggregate],store_matches=matches)
        if orders>=3 and p<=.05:
            harvest.append(item)
        else:
            watch.append(item)
    source_terms={(x['root'],n['campaign']) for x in harvest for n in pooled['搜索词',x['root']] if n['ad_orders'] and n['ad_orders']>0}
    for n in searches:
        if (n['root'],n['campaign']) in source_terms and n['action'] and '否定' in n['action']:
            actions[:]=[a for a in actions if a['id']!=n['id']]
            n.update(action=None,advice='保留收词来源活动')
    for item in harvest:
        common=[w for w in item['root'].split() if sum(w in x['root'].split() for x in harvest)>1]
        product=item['term'].strip().casefold().startswith('b0')
        item['match']='商品定投' if product else '词组 '+max(common,key=len) if common else '精准'
        if growth and not product:
            item['match']+='、广泛'
        hold = ('断货风险' if stock.get('risk') else '季末不加' if stage=='clearance' else '活动全停' if all_paused
                else '库存或保本数据不足' if not allowed
                else '压货期间不扩词' if stock['overstock'] and not growth else '出价依据不足' if item['bid'] is None else None)
        item.update(enabled=hold is None,hold=hold)
        if item['enabled']:
            actions.append(dict(id=key(['收词',item['term']]),subject=item['term'],label='收词',text='新增'+item['match']+'，出价 '+display(item['bid'])+'；保留来源活动',key='确认概率尾值 '+display(100*item['p'])+'%',impact=None,urgent=False))
    # A campaign budget increase would multiply a simultaneous bid or placement adjustment.
    subordinate={n['campaign'] for n in nodes if n['action'] and n['kind']!='活动'}
    for c in subordinate:
        camp=campaigns.get(c)
        if camp and camp['action']:
            actions[:]=[a for a in actions if a['id']!=camp['id']]
            camp.update(action=None,advice='本周期优先调整投放位置')
    for a in actions:
        n=next((n for n in nodes if n['id']==a['id']),None)
        if n and n['kind']!='活动' and '预算常打满' in campaigns.get(n['campaign'],{}).get('tags',[]):
            a['text']+='；预算已满，花费可能转到其他词'
    cross_groups=[]
    for (kind,_),positions in pooled.items():
        usable=[n for n in positions if n['in_window']]
        if kind=='搜索词' and len({n['verdict'] for n in usable})>1:
            cross_groups.append(sorted(usable,key=lambda n:-(n['cost'] or 0)))
    cross_groups.sort(key=lambda positions:-sum(n['cost'] or 0 for n in positions))
    cross=[]
    for positions in cross_groups:
        sampling=positions[:30-len(cross)]
        if sampling and not any(n['verdict']!=sampling[0]['verdict'] for n in sampling):
            differing=next(n for n in positions if n['verdict']!=sampling[0]['verdict'])
            if len(sampling)>1:
                sampling[-1]=differing
            else:
                break
        cross.extend(sampling)
        if len(cross)>=30:
            break
    refs=[dict(type=t,**stats([r for r in rows if r['report_kind']=='product' and r['ad_type']==t and r.get('asin')==asin and shift(day,-32)<=r['business_date']<=shift(day,-3)])) for t in ('SB','SD')]
    return dict(nodes=nodes,actions=actions,harvest=harvest,watch=watch,cross=cross,refs=refs,pause=pause,all_paused=all_paused,cutoff=shift(day,-3),store=tables['store_targets'],head_targets=[dict(root=r,orders=v) for v,r in target_orders if r in head],asin_sp_orders=order_total,asin_sp_cvr=asin_cvr)
