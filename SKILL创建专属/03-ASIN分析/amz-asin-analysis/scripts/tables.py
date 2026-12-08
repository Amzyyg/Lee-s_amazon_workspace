"""One stable business table inventory shared by both output formats."""
from __future__ import annotations

from decimal import Decimal as D, ROUND_HALF_UP
from data import AGE, DOMESTIC, FBA, METRICS

MODULES=('多周期指标','销量与利润','库存与补货接力','广告四层明细')
METRIC_LABELS=('销量','订单','销售额','实收销售额','净利润','展示','点击','广告花费','广告订单','广告销售额','退款单数','退款金额','退货件数')
RATIO_LABELS=('每单件数','净利率','ACOAS','ACOS','标前销售均价','实收均价','实收比例','退款率','广告单占比','CTR','CPC','广告 CVR')
STATES={'complete':'齐全','partial':'有缺项','unavailable':'未到'}
BOOL={True:'是',False:'否'}
STOCK_LABELS=('可售','在途','预留','调拨','待出库','待发货','在库','不可售','0–30天','31–60天','61–90天','91–180天','180天以上')
DOMESTIC_LABELS=('可用','在途','预留','调拨预留','入库处理中','待发','库存','次品','PO数量','采购数量')


def val(value, kind=None):
    if value is None:
        return None
    if kind=='pct':
        return f'{(value*100).quantize(D(".01"),rounding=ROUND_HALF_UP):f}%'
    if isinstance(value,bool):
        return BOOL[value]
    if isinstance(value,D):
        return format(value.quantize(D('.01'),rounding=ROUND_HALF_UP),'f') if kind=='money' else format(value.quantize(D('.0001'),rounding=ROUND_HALF_UP).normalize(),'f')
    return value


def pairs(spec):
    return [tuple(entry.split(':',1)) for entry in spec.split('|')]


def report_tables(facts,statuses):
    ps=facts['periods']; s=facts['sales_profit']; inv=facts['inventory']; a=facts['advertising']; g=facts['action_gates']; out=[]
    def add(module,key,title,cols,rows,empty='该范围内没有记录。',source=None):
        if source and statuses[source]['state']=='unavailable':
            empty = '此项未提供。' if statuses[source]['reason']=='not_provided' else '此项数据不可读取。'
        cells=[]
        for i,row in enumerate(rows):
            cells.append(dict(row,key=row.get('key',f'{key}:{i+1}')))
        out.append(dict(module=MODULES[module],key=key,title=title,columns=[dict(key=k,label=l,unit='') for k,l in cols],rows=cells,empty=empty))
    windows=pairs('d:当日|prev_day:前一天|prev_7d:前7日均|prev_14d:前14日均|same_weekday:上周同星期|same_weekday_4w:近四周同星期均|recent_7d:近7日合计|prior_7d:前7日合计')
    add(0,'periods','日期与覆盖', [('name','口径'),('dates','日期'),('days','已到 / 应到天数'),('state','状态')],
        [dict(name=label,dates='、'.join(ps[k]['dates']),days=f"{ps[k]['covered_days']} / {ps[k]['requested_days']}",state=STATES[ps[k]['state']]) for k,label in windows])
    currencies=s['currency'] or '币种未明确'
    metrics=[dict(name=label,**{k:val(ps[k]['daily_avg' if '均' in lbl else 'totals'][field], 'money' if field in ('sales','actual_sales','net_profit','ad_spend','ad_sales','refund_amount') else None) for k,lbl in windows}) for field,label in zip(METRICS,METRIC_LABELS)]
    for i,(field,label) in enumerate(zip(ps['d']['ratios'],RATIO_LABELS)):
        metrics.append(dict(name=label,**{k:val(ps[k]['ratios'][field],'pct' if i not in (0,4,5,10) else 'money' if i!=0 else None) for k,_ in windows}))
    add(0,'metrics',f'销量、金额与比率（{currencies}）',[('name','指标')]+windows,metrics)
    derived=[]
    for k,label in windows:
        v=ps[k]['daily_avg' if '均' in label else 'totals']; n=None if v['orders'] is None or v['ad_orders'] is None else v['orders']-v['ad_orders']
        derived.append(dict(name=label,orders=val(v['orders']),units=val(v['units']),upo=val(ps[k]['ratios']['units_per_order']),ads=val(v['ad_orders']),other=val(n),note='订单与广告归因时间或范围不一致' if n is not None and n<0 else None))
    add(1,'orders','订单结构',pairs('name:口径|orders:订单|units:件数|upo:每单件数|ads:广告单|other:非广告单差额|note:说明'),derived)
    for (key,b),label in zip(s['bridges'].items(),('当日对比前7日均','近7日合计对比前7日合计')):
        lines=[dict(name=k,amount=val(v,'money'),note=b['note'] if i==1 else None) for i,(k,v) in enumerate(b['display'].items())]
        if not b['complete']:
            lines += [dict(name='可观察实收销售额变动',amount=val(b['realized_sales_delta'],'money')),dict(name='未拆量价的结算残差',amount=val(b['net_residual'],'money'))]
        lines.append(dict(name='净利润变动',amount=val(b['display_net_delta'],'money')))
        add(1,key,f"{label}：{b['current_dates'][0]} 至 {b['current_dates'][-1]} 对 {b['baseline_dates'][0]} 至 {b['baseline_dates'][-1]}（{currencies}）",
            pairs('name:变动因素|amount:金额|note:说明'),lines)
    add(1,'listings','各挂牌的实际标价与销售状态',pairs('listing_id:挂牌|sku:SKU|msku:MSKU|fulfillment:履约|sale_price:标价|currency:币种|sales_state:状态|published_at:快照|title:商品'),
        [dict(r,sale_price=val(r.get('sale_price'),'money')) for r in s['listing_rows']],source='listings')
    add(1,'promotions','观察到的促销',pairs('activity_name:活动|kind:类型|msku:MSKU|starts_at:开始|ends_at:结束|observed_at:观察时间|source_status:状态|discount:折扣|discount_type:折扣类型|discount_currency:币种|attributed:可归本品'),
        [dict(r,attributed=val(r.get('mapping_confirmed') is True or str(r.get('mapping_confirmed')).lower()=='true')) for r in s['promotion_rows']],source='promotions')
    pool=inv['pool']; relay=inv['relay']; prov=inv['relay_provenance']; trig=inv['consumption_triggers']
    fields=[('仓储区',pool['region']),('共享站点','、'.join(pool['markets']) or None),('库存快照',inv['snapshot_at']),('现货可售',val(inv['available'])),
            ('活跃销售天数',inv['active_days']),('活跃日销量',val(inv['active_velocity'])),('日历日均销量',val(inv['calendar_velocity'])),('现货可售天数',val(inv['dos'])),
            ('超过60天或已确认现货停滞',val(trig['over_60'])),('库龄 ≥ 90 天（91 天起的源分桶）',val(trig['aged'])),('季末剩余天数',inv['days_to_season_end']),
            ('季末前预计消耗件数',val(inv['season_expected_units'])),('季末库存剩余偏多',val(trig['season_end'])),('现货连续或异常零销',val(trig['idle'])),
            ('全链路（生产15–20天＋打包2天＋运输45天＋上架2–3天）','64–70 天'),('国内现货直发','49–50 天'),
            ('本次最低接力天数',relay['horizon']),('已确认连续天数',val(relay['continuous_days'])),('达到接力要求',val(prov['horizon_reached'])),
            ('已确认接力缺口天数',val(relay['first_gap_days'])),('到货日期未知',val(relay['arrival_unknown'])),('季末暂停补货与控速提醒',val(inv['restock_suppressed'])),
            ('库存允许扩大预算',val(g['budget_expansion_allowed']))]
    add(2,'stock','现货、库龄与到货接力',[('item','项目'),('value','结果')],[dict(item=k,value=v) for k,v in fields])
    add(2,'fba','FBA 仓库明细',pairs('warehouse_id:仓库|sku:SKU|msku:MSKU|published_at:快照')+list(zip(FBA,STOCK_LABELS)),
        [{k:val(v) for k,v in r.items()} for r in inv['warehouse_rows']],source='inventory')
    add(2,'domestic','国内仓数量（未分配给该区的不计入接力）',pairs('warehouse_id:仓库|warehouse_country:仓库国家|sku:SKU|msku:MSKU|published_at:快照')+list(zip(DOMESTIC,DOMESTIC_LABELS)),
        [{k:val(v) for k,v in r.items()} for r in inv['domestic_rows']],source='domestic')
    add(2,'regional','共享市场销量与 SELLABLE 日末量',pairs('date:日期|sellable:日末可售|active:在售|units:区域销量')+[(f'm_{i}',m) for i,m in enumerate(pool['markets'])],
        [dict(date=r['date'],sellable=val(r['sellable']),active=val(r['active']),units=val(r['units']),**{f'm_{i}':val(r['market_units'][m]) for i,m in enumerate(pool['markets'])}) for r in inv['daily']])
    add(2,'unresolved','未能归属区域的库存流水',pairs('report_date:日期|warehouse_id:仓库代码|country:国家|ending_balance:期末件数'),[{k:val(v) for k,v in r.items()} for r in inv['unresolved_ledger']],source='ledger')
    affected={pid for pair in prov['unverified_pairs'] for side in pair['plan_ids'] for pid in side}
    add(2,'relay','逐批到货计划',pairs('plan_id:计划|lot_id:实物批次|source_bucket:库存状态|warehouse_id:仓库|region:目的区|quantity:拨用件数|available_date:可售日期|eligible:可用于测算|picked:选入接力|overlap:重叠状态'),
        [dict(r,quantity=val(r['quantity']),eligible=val(r['eligible']),picked=val(r['plan_id'] in prov['selected_plan_ids']),
              overlap='跨库存状态重叠未核实' if r['plan_id'] in affected else None) for r in relay['plans']],empty='未给出可售日期，不能从历史运输时间推定到货。')
    add(2,'transit','运输历史样本（不是到货日期）',pairs('mode:模式|n:笔数|start:最早收货|end:最近收货|low:最短天数|median:中位天数|high:最长天数'),
        [{k:val(v) for k,v in r.items()} for r in relay['transit_summary']],source='transit')
    add(2,'transit_shipments','运输样本逐笔',pairs('mode:模式|shipment_id:货件|country:国家|shipped_date:发货|received_date:收货|transit_days:天数'),
        [{k:val(v) for k,v in r.items()} for r in relay['transit_rows']],source='transit')
    b=a['baseline']; band=a['operational_acoas_band']
    add(3,'ad_baseline','本品广告基线与费用边界',pairs('name:项目|value:结果'),[dict(name=k,value=v) for k,v in (
        ('常用 ACOAS 区间','–'.join(val(x,'pct') for x in band)),('14 天保本 ACOAS',val(a['breakeven_acoas'],'pct')),('适用 ACOAS 上限',val(a['effective_acoas_ceiling'],'pct')),
        ('本品广告转化基线来源',b['source']),('窗口',b['dates'][0]+' 至 '+b['dates'][-1]),('点击',val(b['clicks'])),('广告单',val(b['orders'])),('本品广告 CVR',val(b['cvr'],'pct')),('零单人工复核点击线',b['review_clicks']))])
    ad_columns=pairs('impressions:展示|clicks:点击|cost:消费|ad_orders:订单|ad_sales:销售额|daily_budget:预算|ctr:CTR|cpc:CPC|cvr:CVR|acos:ACOS|utilization:使用率|currency:币种|days:有数据天数')
    def ad_values(row):
        return {k:val(row.get(k),'pct' if k in ('ctr','cvr','acos','utilization') else 'money' if k in ('cost','ad_sales','daily_budget','cpc') else None) for k,_ in ad_columns}
    id_cols=pairs('ad_type:类型|campaign_id:活动|group_id:组|target_id:投放|keyword_id:关键词|match_type:匹配|keyword_text:关键词文本|search_term:买家搜索词|expression:表达式|source_report_kind:粒度|context:口径')
    ad_flags=pairs('sample:样本达到门槛|zero:零单|high:较基准 ACOS 高|good:转化不低于本品|review:最早复看日')
    def metric_rows(rows,windows):
        for r in rows:
            for k,label in windows:
                yield dict(**{f:r.get(f) for f,_ in id_cols},label=r['label'],name=label,
                           **ad_values(r[k]),driver={'impressions':'展示','ctr':'CTR','cpc':'CPC','cvr':'CVR'}.get(r['driver']),
                           driver_change=val(r['drivers'].get(r['driver']),'pct'),
                           sample=val(r['sample_qualified']),zero=val(r['zero_orders']),high=val(r['high_acos']),good=val(r['good_target']),
                           review=(r['cooldown'] or {}).get('review_after'),spend_share=val(r.get('spend_share'),'pct'),
                           peer=val(r.get('good_peer')),term=r.get('term'),key=r['key'] if len(windows)==1 else r['key']+':'+k)
    add(3,'campaigns','全部关联活动与变化因子',id_cols+pairs('label:活动名称|name:窗口|driver:当日主要变化|driver_change:变化幅度')+ad_columns+ad_flags,
        list(metric_rows(a['campaigns'],[('d',facts['meta']['as_of']),('prev_day',ps['prev_day']['end_date']),('prev_7d',ps['prev_7d']['start_date']+' 至 '+ps['prev_7d']['end_date'])])),source='ad_daily')
    w14=[('ad_14d',ps['ad_14d']['start_date']+' 至 '+ps['ad_14d']['end_date'])]
    for key,label in (('targets','全部投放（14 天消费排序）'),('search_terms','全部买家搜索词（14 天消费排序）'),('cross_campaign','跨活动同词对照'),('budget_candidates','预算受限候选')):
        cols=id_cols+[('name','日期')]+ad_columns+ad_flags
        if key=='cross_campaign': cols+=pairs('term:归一词|spend_share:同粒度消费占比|peer:有较好同行对象')
        add(3,key,label,cols,list(metric_rows(a[key],w14)),source='ad_daily')
    place_names={'top_of_search':'搜索结果顶部','product_pages':'商品页面','rest_of_search':'其余位置',
                 'placement top':'搜索结果顶部','placement product page':'商品页面','placement rest of search':'其余位置'}
    add(3,'placements','广告位与原始出价调整',pairs('business_date:日期|ad_type:类型|campaign_id:活动|placement_label:位置|placement:源位置|bid_adjustment:原值|bid_adjustment_name:原单位说明')+ad_columns,
        [dict(ad_values(r),business_date=r['business_date'],ad_type=r['ad_type'],campaign_id=r['campaign_id'],placement=r.get('placement'),
              placement_label=place_names.get(str(r.get('placement')).lower(),'其他源位置'),bid_adjustment=r.get('bid_adjustment'),bid_adjustment_name=r.get('bid_adjustment_name')) for r in a['placements']],source='ad_daily')
    return out
