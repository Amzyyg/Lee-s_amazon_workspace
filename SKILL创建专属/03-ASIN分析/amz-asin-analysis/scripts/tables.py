"""One report model shared by HTML and Markdown."""
from collections import defaultdict
import json
from finance import avg, delta, display as fmt, ratio, shift, total
from engine import STAGES

TITLES=('昨日经营与今天的动作','核心指标','每日明细','库存','销量拆解','利润、退款、保本线','广告四层下钻','投放词对照','同一搜索词各位置','掉单拆到投放词','好词未投放','促销时间线','退货原因与搜索词','拿不到的数据')


def table(columns, rows):
    return dict(columns=columns.split('|'),rows=list(rows))


def fold(title, blocks, gray=False):
    return dict(title=title,blocks=blocks,gray=gray)


def match_name(code):
    if code is None or code=='':
        return None
    value=str(code).upper()
    return {'0':'精准','1':'词组','2':'广泛','EXACT':'精准','PHRASE':'词组','BROAD':'广泛'}.get(value,'代码 '+value)


def state_name(state):
    if not state:
        return None
    value=str(state).upper()
    if value=='CAMPAIGN_PAUSED':
        return '活动暂停'
    if value.endswith(('_PAUSED','_DISABLED','_ARCHIVED','_STOPPED')) or value in ('PAUSED','DISABLED','ARCHIVED','STOPPED'):
        return '停'
    if value.endswith(('_LIVE','_ENABLED','_ACTIVE')) or value in ('ENABLED','ACTIVE','LIVE'):
        return '开'
    return '代码 '+value


def group_name(group):
    return '广告组 …'+str(group)[-6:] if group and group!='None' else '广告组拿不到'


def term_name(node):
    kind=node['kind']
    if kind=='活动':
        return node['campaign_name']
    if kind=='广告组':
        return group_name(node['group'])
    variants=node.get('variants',[])
    if kind=='搜索词' and len(variants)>1:
        canonical=node['term'] if node['term'] in variants else variants[0]
        return f'{canonical}（含 {len(variants)} 种写法）\n'+'、'.join(variants)
    return node['term']


def window(dates,orders,ad_orders=None):
    if not dates:
        return '拿不到'
    return f'{dates[0]} ~ {dates[-1]}，{len(dates)} 天，{fmt(orders)} 单'+(f'，{fmt(ad_orders)} 个广告单' if ad_orders is not None else '')


def ad_tree(ads):
    nodes=ads['nodes']
    def positions(items):
        columns='位置|匹配|出价或加价|最后活跃|数据截至|曝光|点击|花费|单|转化率|CPA|平时单/天|最近单/天|标识|建议'
        return table(columns,([term_name(n),match_name(n['match']),n['bid'] if n['kind']!='广告位' else n['adjust'],n['last_active'],n['through'],n['impressions'],n['clicks'],n['cost'],n['ad_orders'],n['cvr'],n['cpa'],n['base_orders'],n['recent_orders'],'、'.join(n['tags']),n['advice'] if n.get('in_window') else '窗口内无记录'] for n in items))
    def summary(items,label):
        observed=[n for n in items if n.get('in_window')]
        return label+' '+str(len(items))+' 个，花费 '+fmt(total(n['cost'] for n in observed))+'，订单 '+fmt(total(n['ad_orders'] for n in observed))
    def top_spend(items):
        return sorted(items,key=lambda n:-(n['cost'] or 0))[:10]
    blocks=[]
    camps=[n for n in nodes if n['kind']=='活动']
    if ads['all_paused']:
        blocks.append('本品关联的 '+str(len(camps))+' 个活动全部暂停。')
        blocks.append(fold('活动状态来源',[table('活动|系统状态|状态数据截至',([n['campaign_name'],state_name(n['state']),n['through']] for n in camps))]))
        restart=[n for n in nodes if n.get('resume_bid') is not None]
        if restart:
            blocks.append(table('如恢复时的活动|投放位置|原出价|恢复参考出价',([n['campaign_name'],term_name(n),n['bid'],n['resume_bid']] for n in restart)))
    active=[n for n in nodes if n['kind']=='活动' and not n['hidden']]
    blocks.append(table('活动|预算|预算花满天数|最后活跃|数据截至|点击|花费|单|CPA|同级中位数倍数|转化率变化|标识|建议',([n['campaign_name'],n['budget'],n['capped_days'],n['last_active'],n['through'],n['clicks'],n['cost'],n['ad_orders'],n['cpa'],n['peer_ratio'],fmt(100*n['cvr_change'])+'%' if n['cvr_change'] is not None else None,'、'.join(n['tags']),n['advice']] for n in active)))
    stopped=[n for n in nodes if n['hidden'] and n['kind']=='活动']
    for c in sorted({n['campaign'] for n in nodes}):
        members=[n for n in nodes if n['campaign']==c]
        camp=next((n for n in members if n['kind']=='活动'),None)
        if camp and camp['hidden']:
            continue
        content=[]
        if camp:
            content.extend([positions([camp]),'预算 '+fmt(camp['budget'])+'；花满 '+fmt(camp['capped_days'])+' 天'+'；最近调整 '+str(camp['changed'] or '拿不到')])
        children=[n for n in members if not n['hidden']]
        if any(n['shared'] for n in members):
            refs=sorted((n for n in members if n['kind']=='投放词'),key=lambda n:-(n['cost'] or 0))[:10]
            content.append(fold('活动合计前十，仅作参考',[positions(refs)],True))
        else:
            for g in sorted({str(n['group']) for n in children if n['kind'] in ('投放词','搜索词','广告组')}):
                group=[n for n in children if str(n['group'])==g]
                branch=[positions([n for n in group if n['kind']=='广告组']),'广告组状态、默认出价：拿不到']
                target_ids={n['parts'][3] for n in group if n['kind'] in ('投放词','搜索词')}
                for tid in sorted(target_ids):
                    target=next((n for n in group if n['kind']=='投放词' and n['parts'][3]==tid),None)
                    searches=sorted((n for n in group if n['kind']=='搜索词' and n['parts'][3]==tid),key=lambda n:-(n['cost'] or 0))
                    visible=[n for i,n in enumerate(searches) if i<10 or (n['ad_orders'] or 0)>=2]
                    rest=[n for n in searches if n not in visible]
                    inner=[positions([target])] if target else ['投放词明细拿不到']
                    inner.append(positions(visible))
                    if rest:
                        inner.append(fold(summary(rest,'其余搜索词'),[positions(rest)]))
                    branch.append(fold('投放词 '+str(term_name(target) if target else '自动投放'),inner))
                content.append(fold(group_name(g),branch))
            content.append(fold('广告位',[positions([n for n in children if n['kind']=='广告位'])]))
            for kind in ('投放词','搜索词','广告位'):
                hidden=[n for n in members if n['kind']==kind and n['hidden']]
                if hidden:
                    content.append(fold(summary(hidden,'已停'+kind),[positions(top_spend(hidden))]))
        blocks.append(fold('活动 '+(camp['campaign_name'] if camp else c)+(' · 恢复参考' if camp and camp['stopped'] else ''),content))
    if stopped:
        blocks.append(fold(summary(stopped,'已停活动'),[positions(top_spend(stopped))]))
    blocks.append(fold('SB / SD 参考',[table('广告类型|花费|点击|订单',([r['type'],r['cost'],r['clicks'],r['ad_orders']] for r in ads['refs']))],True))
    return blocks


def fee_summary(money, promotions, currency):
    fees = money['fees']
    if not fees:
        return ('一次性费用：没有逐笔数据，按每单成本异常日检测，未发现' if money['median_cost'] is not None
                else '一次性费用：没有逐笔数据，成本异常日也拿不到')
    groups = []
    for day in sorted(fees):
        if not groups or day != shift(groups[-1][-1], 1):
            groups.append([])
        groups[-1].append(day)
    ranges = []
    for days in groups:
        start, end = days[0], days[-1]
        count = len(days)
        if count == 1:
            excess = fees[start]['unit_excess']
            detail = '零销量日未解释成本' if excess is None else f'每件超出 {fmt(excess)}，合计'
            ranges.append(f"{start} {detail} {fmt(fees[start]['amount'])} {currency}")
            continue
        amount = fmt(sum(fees[day]['amount'] for day in days))
        value = f'{start}～{end}，{count} 天，合计 '+(f'€{amount}' if currency=='EUR' else f'{amount} {currency}')
        if count >= 3:
            overlaps = set()
            for promo in promotions:
                first, last = (str(promo.get(key) or '')[:10] for key in ('starts_at', 'ends_at'))
                if first and last and first <= end and last >= start:
                    overlaps.add(f"{promo.get('kind') or '类型未知'} {first}~{last}")
            reason = ('与促销 '+'、'.join(sorted(overlaps))+' 重叠，可能是促销费用' if overlaps
                      else '可能是成本上调，请核对')
            value += f'（连续 {count} 天，{reason}）'
        ranges.append(value)
    return '成本异常日（推断，已从保本和目标窗口剔除）'+'：'+'；'.join(ranges)


def snapshot_label(stamp, day):
    if stamp and stamp[:10] > shift(day, 1):
        return f'快照时点 {stamp[:10]}，晚于分析日，仅作参考'


def report(f,j):
    m,base,b,stock,money,ads=(f[k] for k in ('meta','base','benchmark','stock','money','ads'))
    days=f['days']; d=days[-1]; day=d['date']; cur=m['currency'] or '币种拿不到'
    basis='平时（非促销日）' if base['reliable'] else '参考基准（平时不可靠）'
    dates='、'.join(r['date'] for r in base['rows']) or '拿不到'
    fee=fee_summary(money, f['promotions'], cur)
    sections=[dict(title=s,date=day,blocks=[]) for s in TITLES]
    def put(i,*blocks):
        sections[i]['blocks'].extend(blocks)
    season=STAGES[m['stage']]
    rem=f['stock']['remaining']
    end_days='距季末 拿不到' if rem is None else '距季末 '+fmt(rem)+' 天'+('（估计）' if j.get('remaining_estimated') else '')
    scope=' · '.join([m['source_account'],m['market_id'],m['asin'],m['role'],season+' '+fmt(money['share']*100)+'%',stock['status'],cur,end_days])
    sections[0]['scope']=scope
    changes=defaultdict(list)
    for item in f['changes']:
        changes[item['status']].append(item.get('label') or item['subject'])
    change='上次以来：'+('；'.join(f'{status} {len(labels)} 条：'+ '、'.join(name+(f' ×{labels.count(name)}' if labels.count(name)>1 else '') for name in dict.fromkeys(labels)) for status,labels in changes.items()) or '无到期动作')
    refund_delta=f['profit_bridge']['退款']
    if None in (d['net_profit'],d['pre_refund']):
        refund_state='退款是否导致转亏拿不到'
    else:
        refund_state='退款使昨日由盈转亏' if d['net_profit']<0<=d['pre_refund'] else '退款未导致昨日由盈转亏'
    refund_text=refund_state+'，退款对较基准净利变化的影响 '+fmt(refund_delta)+' '+cur
    if f['compact']:
        put(0,'① '+f['verdict']+' · '+j['season_reason'],'今天不用动 · '+change)
    else:
        put(0,'① '+f['verdict']+' · '+j['conclusion']+' · '+j['season_reason'], '② '+('、'.join(f['causes']) or '现有数据未定位到上游变化'), '③ 含退款净利 '+fmt(d['net_profit'])+'，加回退款 '+fmt(d['pre_refund'])+' '+cur+'。'+refund_text, '④ 今天做')
        put(0,table('优先|对象|建议|关键数|预计欧元/天|台账',(['★' if i<5 else '',a['subject'],a['text'],a['key'],a['eur_day'],a['status']] for i,a in enumerate(f['actions']))) if f['actions'] else '暂无到期动作',change)
    if j.get('warning'):
        put(0,j['warning'])
    fields={'orders':'订单','units':'件数','sales':'销售额','price':'成交价','organic':'非广告单','ad_orders':'广告单','impressions':'曝光','clicks':'点击','ad_spend':'广告费','refund_amount':'退款','net_profit':'含退款净利','pre_refund':'加回退款净利'}
    put(1,basis+'日期：'+dates,table('指标|昨天|'+basis+'|近七天日均|近三十天日均|标识',([label,d[k],b[k],avg(days[-7:],k),avg(days[-30:],k),'暂定' if k=='ad_orders' else f['verdict'] if k=='orders' else ''] for k,label in fields.items())))
    put(2,table('日期|订单|广告单|售价|曝光|广告费|退款|净利|事件',([r['date'],r['orders'],r['ad_orders'],r['price'],r['impressions'],r['ad_spend'],r['refund_amount'],r['net_profit'],base['events'].get(r['date'],'')] for r in reversed(days[-30:]))))
    sections[3]['date']=stock['date'] or '拿不到'
    snapshots=f.get('snapshot_times',{})
    for key,label in (('inventory','可售库存'),('domestic','国内库存')):
        note=snapshot_label(snapshots.get(key),day)
        if note:
            put(3,label+' · '+note)
    put(3,table('项目|数值',[['共享仓',stock['warehouse']],['可售',stock['available']],['在途',stock['inbound']],['预计到货日',None],['国内可用',stock['domestic']],['全池日均订单',stock['velocity']],['可卖天数上限（部分站点缺日，按已知订单推断）' if stock['partial'] else '可卖天数',stock['cover']],[stock['basis'],stock['expected']],['预计可卖天数',stock['horizon']],['补货周期','64～70 天；国内现货约 50 天'],['库存判断',stock['status']]]))
    put(3,table('可卖天数计算口径|每天单量|可卖天数',[['全池近七天'+('（部分站点缺日）' if stock['partial'] else ''),stock['velocity'],stock['cover']],['全池近三十天'+('（部分站点缺日）' if stock['partial30'] else ''),stock['velocity30'],stock['cover30']],['按季节预计速度',stock['expected'],stock['horizon']]]))
    loss=delta(d['orders'],b['orders']); ad_loss=delta(d['ad_orders'],b['ad_orders'])
    organic=delta(d['organic'],b['organic'])
    balances=stock['balances']
    zeros=[dt for dt,value in sorted(balances.items()) if value==0]
    balance='当日可售结余 '+fmt(f['stock_balance'])
    if f['stock_balance'] is None and balances:
        last=max(balances)
        balance+=f'（最近 {last} 结余 {fmt(balances[last])}）'
    balance+='；账面零结余日 '+('、'.join(zeros) or ('未见' if balances else '拿不到'))
    decomposition=[['兄弟款','仅作参考',f['sibling']],['断货',balance,None],['促销与价格','实际成交价 '+fmt(d['price'])+'；平时 '+fmt(b['price']),None],['广告','昨天广告归因暂定',ad_loss],['非广告订单' if base['reliable'] else '价格与非广告单合并','新增子款差评 '+fmt(total(numval(r.get('count')) for r in f['reviews'])) if f['reviews'] else '未找到进一步解释',organic],['合计','昨日相比基准',loss]]
    if f['sibling'] is not None and m['role']=='推广款' and 'A 降价后 B 单量也下降' in f['causes']: decomposition[0][1]='本品降价后兄弟款同步少卖'
    put(4,f['eu_trend'],table('按顺序排查|结果|变化单数',decomposition))
    listing_stamp=snapshots.get('listings')
    if listing_stamp:
        listing_note=snapshot_label(listing_stamp,day) or '快照时点 '+listing_stamp[:10]
        title=f['season_signals']['title']
        put(4,'商品快照 · '+listing_note+(' · '+title if title else ''))
    bi,di=b['impressions'],d['impressions']; bc,dc=ratio(b['clicks'],bi),ratio(d['clicks'],di); bv,dv=ratio(b['ad_orders'],b['clicks']),ratio(d['ad_orders'],d['clicks'])
    if None not in (bi,di,bc,dc,bv,dv):
        put(4,table('广告单变化（暂定）|影响单数',[['曝光',(di-bi)*bc*bv],['点击率',di*(dc-bc)*bv],['转化率',di*dc*(dv-bv)]]))
    refund_delta=f['profit_bridge']['退款']
    put(5,table('利润口径|昨日|'+basis,[['含退款',d['net_profit'],b['net_profit']],['加回退款',d['pre_refund'],b['pre_refund']]]),
        ('退款使昨日由盈转亏' if d['net_profit'] is not None and d['net_profit']<0 and d['pre_refund'] is not None and d['pre_refund']>=0 else '退款影响')+'，相对基准 '+fmt(refund_delta)+' '+cur+'；退回件按原订单月份列示。',table('利润变化来源|金额',f['profit_bridge'].items()),
        table('原订单月|退回日期|原因|件数',([r.get('purchase_month') or str(r.get('purchase_date') or '拿不到')[:7],r.get('return_day'),r.get('reason'),r.get('quantity')] for r in f['returns'])),
        fee,'保本窗口 '+window(money['dates'],money['parent']['orders'] if money.get('parent') else money['orders'])+'。',
        ('父体每单广告前利润（加回退款） '+fmt(money['parent']['before'])+' − 父体九十日每单退款 '+fmt(money['parent']['avg_refund'])+('（推断）' if money['parent']['refund_days']<90 else '') if m['role']=='推广款' else '每单广告前利润 '+fmt(money['before'])+' − 九十日每单退款 '+fmt(money['avg_refund'])+('（推断）' if money['refund_days']<90 else ''))+' = '+fmt(money['be'])+' '+cur+'（'+money['status']+'）',
        '目标 CPA = '+fmt(money['sales'])+' × '+fmt(money['share']*100)+'% ÷ '+fmt(money['ad_orders'])+' 个 SP 广告单，保本封顶 '+fmt(money['target'])+' '+cur+'。目标窗口 '+window(money['ad_dates'],money['ad_total_orders'],money['ad_orders'])+('。'+money['ad_note'] if money['ad_note'] else ''))
    put(5,table('时间段|订单|退款笔数|退款金额',([label,total(r['orders'] for r in rows),total(r['refunds'] for r in rows),total(r['refund_amount'] for r in rows)] for label,rows in [('昨天',[d]),('近七天',days[-7:]),('近三十天',days[-30:]),(basis,base['rows'])])))
    profit_change=delta(d['net_profit'],b['net_profit'])
    if profit_change is not None and profit_change<0 and refund_delta is not None:
        put(5,'退款对净利降幅的贡献 '+fmt(100*refund_delta/profit_change)+'%。')
    refund_rate=ratio(total(r['refunds'] for r in days[:-1]),total(r['orders'] for r in days[:-1]))
    recent_orders=total(r['orders'] for r in days[-7:])
    put(5,'按九十日退款笔数与订单之比推断，最近七天下单批次预计共发生 '+fmt(refund_rate*recent_orders if None not in (refund_rate,recent_orders) else None)+' 笔退款；已退金额无法归属原单，剩余金额拿不到。')
    if d['pre_refund'] is not None and d['pre_refund']<0:
        put(5,'加回退款仍亏，继续看下方 SP 活动和投放位置。')
    for i in range(6,11): sections[i]['date']=ads['cutoff']
    put(6,'判断只到 '+ads['cutoff']+'；状态与预算截至 '+day,*ad_tree(ads))
    targets=sorted((n for n in ads['nodes'] if n['kind']=='投放词' and not n['shared']),key=lambda n:(n['root'],n['campaign']))
    put(7,table('词根|活动 / 广告组|匹配|出价|状态|点击|花费|单|CPA|标识|判断',([term_name(n),n['campaign_name']+' / '+group_name(n['group']),match_name(n['match']),n['bid'],state_name(n['state']),n['clicks'],n['cost'],n['ad_orders'],n['cpa'],'、'.join(n['tags']),n['advice'] if n.get('in_window') else '窗口内无记录'] for n in targets)),fold('店内其他活动',[table('词|匹配|活动数',([r.get('keyword_text'),match_name(r.get('match_type')),r.get('campaigns')] for r in ads['store']))],True))
    target_at={tuple(n['parts'][1:4]):n for n in targets}
    def position_name(search):
        target=target_at.get(tuple(search['parts'][1:4]))
        if target:
            match=match_name(target['match'])
            name=term_name(target)
        else:
            raw=search['parts'][3]
            parts=json.loads(raw) if isinstance(raw,str) and raw.startswith('[') else None
            name=parts[0] if parts else '自动投放'
            match=match_name(parts[1]) if parts else None
        return search['campaign_name']+' / '+group_name(search['group'])+' / '+name+(f'（{match}）' if match else '')
    put(8,table('搜索词|活动 / 广告组 / 投放词|点击|花费|单|CPA|这里的判断',([term_name(n),position_name(n),n['clicks'],n['cost'],n['ad_orders'],n['cpa'],n['verdict']+' · '+n['advice']] for n in ads['cross'])))
    order_rows=[]
    for n in targets:
        counts=[n['base_orders'],n.get('promo_orders'),n['recent_orders']]
        if any(counts):
            order_rows.append([n['campaign_name']+' / '+group_name(n['group']),term_name(n),match_name(n['match']),*counts,delta(counts[-1],counts[0])])
    order_rows.sort(key=lambda row:(row[-1] is None,row[-1] or 0))
    put(9,table('活动|投放词|匹配|平时单/天|最近促销单/天|最近七天单/天|变化',order_rows))
    def harvest_table(items,watch=False):
        rows=[]
        for item in items:
            notes=[]
            if not watch and item.get('bid_note'):
                notes.append(item['bid_note'])
            if item['store_count']:
                notes.append('店内其他活动已投 '+str(item['store_count'])+' 个（'+'、'.join(filter(None,map(match_name,item['store_matches'])))+'）')
            elif item['store_counts']:
                notes.append('店内其他活动已投（'+'、'.join(f'{match_name(code)} {count} 个' for code,count in item['store_counts'])+'）')
            suggestion='只观察' if watch else item['match']+('；暂缓：'+(item.get('hold') or '没有到期动作') if not item['enabled'] else '')
            rows.append([item['term'],'、'.join(item['sources']),item['orders'],item['cost'],ratio(item['cost'],item['orders']),fmt(100*item['p'])+'%',suggestion,item['bid'] if not watch else None,fmt(100*item['bid_cvr'])+'%' if item['bid_cvr'] is not None and not watch else None,'、'.join(notes)])
        return table('搜索词|在哪里出的单|单|花费|CPA|泊松尾概率|建议|出价|所用转化率|店内投放',rows)
    put(10,harvest_table(ads['harvest']),fold('好词候选（还不够确认）',[harvest_table(ads['watch'],True)]))
    promo_rows=[]
    for p in f['promotions']:
        a,z=str(p.get('starts_at') or '')[:10],str(p.get('ends_at') or '')[:10]
        if not a or not z: continue
        row=[p.get('kind'),a+' ～ '+z,p.get('source_status')]
        for start,end in ((shift(a,-7),shift(a,-1)),(a,z),(shift(z,1),shift(z,7))):
            vals=[r for r in days if start<=r['date']<=end]
            row.append(fmt(avg(vals,'orders'))+' 单 / '+fmt(avg(vals,'price')))
        observed=[r for r in days if a<=r['date']<=z and r['price'] is not None]
        row.append('期间实价达到折扣线' if any(r['price']<=.9*f['regular'] for r in observed if f['regular']) else '期间实价可见，未见明显折价' if observed and f['regular'] else '拿不到')
        promo_rows.append(row)
    put(11,table('类型|日期|系统状态|之前七天 单 / 价|期间 单 / 价|之后七天 单 / 价|实际情况',promo_rows))
    reasons=defaultdict(list)
    for r in f['returns']: reasons[r.get('reason')].append(numval(r.get('quantity')))
    put(12,table('退货原因|件数',([reason,total(qty)] for reason,qty in reasons.items())),table('零单兼容词|位置|花费|单|核查项',([n['term'],n['campaign_name']+' / '+group_name(n['group']),n['cost'],n['ad_orders'],'核对页面适配说明'] for n in ads['nodes'] if n['kind']=='搜索词' and n['term'] in f['brands'] and n['ad_orders']==0 and not n['shared'])))
    missing=['在途到货日期：拿不到','广告组状态和默认出价、商品投放状态、竞价策略：拿不到','活动或投放词出价历史无变化时，最近调整时间拿不到','一次性费用逐笔归属：拿不到',fee]
    names={'sales':'销售','ad_daily':'广告日报','ad_details':'广告详情','inventory':'可售库存','domestic':'国内库存','ledger':'库存流水','returns':'退货','reviews':'差评','rates':'汇率','prior_year':'去年同期','parent_sales':'父体销售','promotions':'促销','listings':'商品快照','store_targets':'店内投放','coverage':'数据覆盖','shops':'店铺','regional_sales':'共享池销量'}
    missing.extend(label+'：拿不到' for k,label in names.items() if f['statuses'].get(k,{}).get('state')=='unavailable')
    missing.extend(names.get(k,k)+' 本次 0 行' for k,state in f['statuses'].items() if state['state']=='empty')
    coverage_note=f['statuses'].get('coverage',{}).get('note')
    if coverage_note:
        missing.append(coverage_note)
    if not base['reliable']:
        clean='、'.join(base['clean_dates']) or '无'
        ref=base['rows']
        reference=ref[0]['date']+' ~ '+ref[-1]['date']+('（含促销）' if any(r['promo'] for r in ref) else '') if ref else '拿不到'
        missing.append(f"平时只凑到 {len(base['clean_dates'])} 天（{clean}），不足 7 天，改用参考基准 {reference}")
    if money['refund_days']<90: missing.append('九十日退款或订单记录不全，按有两项记录的 '+fmt(money['refund_days'])+' 天推断每单退款。')
    if stock['cover'] is None: missing.append('共享仓日均单量或可售数量拿不到，可卖天数拿不到')
    if m['currency']!='EUR': missing.append('换算欧元采用当月本站汇率 ÷ 欧元汇率（汇率方向推断）' if f['fx'] else '当月欧元换算汇率拿不到')
    if f['statuses']['target_registry']['state']=='unavailable': missing.append('好词未投放按已提供投放历史推断，更早的投放历史拿不到')
    if money['status']!='可用': missing.append(money['status'])
    put(13,*missing)
    return sections


def numval(x):
    return float(x) if x is not None else None
