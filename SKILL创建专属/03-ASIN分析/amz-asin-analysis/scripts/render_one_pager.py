"""Validate the model's bounded choices and render matching Markdown and HTML."""
from __future__ import annotations

import argparse
from html import escape
import re
import sys
import unicodedata
from pathlib import Path

sys.dont_write_bytecode=True
from data import ROOT, VERSION, iso, json_read, preflight, write_outputs
from tables import MODULES

MISSING='N/A (缺失)'
NOTE='当日销售数据尚未到齐。'
FORBIDDEN=re.compile('支撑证据|证据编号|evidence_id|事实[/／]假设分类|完成度回执|无\s*Sessions|审计回执',re.I)
EXPANSION=re.compile(r'(扩量|扩预算|放量|加投|增投|提额|扩[大张].{0,16}(投放|花费|预算|资金|广告)|(?:上调|提高|增加|加大|追加|提升|翻倍|调高|加)(?:.{0,14})(?:预算|花费|日限额|日上限|投放|广告投入)|(?:预算|花费|日限额|日上限|广告投入).{0,14}(?:上调|提高|增加|加大|追加|提升|翻倍|调高)|(?:increase|raise|expand|boost|double|scale|grow).{0,28}(?:budget|spend)|(?:budget|spend).{0,28}(?:increase|raise|expand|boost|double|scale|grow))', re.I)

ACTIONS={'observe':('继续观察','保留下一次可比日报再复看。'),'inspect':('核对','先核对相关记录。'),
         'reduce_bid':('考虑降低出价','只复核该投放，不扩大到同词其他活动。'),
         'reduce_budget':('考虑收紧预算','复核活动消费和转化后再决定。'),
         'pause_target':('评估暂停该投放','先复核多日点击及新近归因。'),
         'negative_target':('评估否定该投放','先复核多日点击及新近归因。'),
         'expand_budget':('考虑提高该对象预算','先在适用费用上限内评估。'),
         'price_review':('核对挂牌与实收均价','比对挂牌状态、标价和实收。'),
         'promotion_review':('核对促销与折扣安排','先确认适用于该商品的活动。'),
         'restock_review':('核对补货接力','比对当前可售与下一批可售日期。')}
REASONS={'observe':{'observe'},'inspect':{'inspect','peak_zero','data_gap','stock_pressure'},'reduce_bid':{'multiday_zero'},
         'reduce_budget':{'above_ceiling'},'pause_target':{'multiday_zero'},'negative_target':{'multiday_zero'},
         'expand_budget':{'budget_candidate'},'price_review':{'listing_review'},'promotion_review':{'promotion_review'},'restock_review':{'relay_gap'}}
REVIEWS={'日报投影完成','下次可比日报','复核近三日归因','确认新一批可售日期','核对挂牌与促销'}
EXPLANATIONS={
    'metrics': {'核对订单和每单件数是否同向变化。','先比较实收比例再判断价格影响。'},
    'orders': {'订单与广告归因的范围可能不同。'},
    'listings': {'各挂牌状态和标价分开核对。'},
    'promotions': {'先确认记录中的活动能归属本品。'},
    'stock': {'先核实现货可售和库龄构成。'},
    'relay': {'先确认这一批的可售日期。','未核实的跨状态库存不能同时计入。'},
    'campaigns': {'分别检查展示、点击成本和转化。'},
    'targets': {'先复核多日点击及新近归因。'},
    'search_terms': {'按消费顺序核对这个买家搜索词。'},
    'cross_campaign': {'保留不同活动的表现差异。'},
    'budget_candidates': {'这只是候选，先核对消费和转化。'},
    'placements': {'按源单位核对这个位置的出价调整。'},
}


def require(ok,message):
    if not ok:
        raise ValueError(message)


def strings(value):
    if isinstance(value,str):
        yield value
    elif isinstance(value,list):
        for item in value:
            yield from strings(item)
    elif isinstance(value,dict):
        for item in value.values():
            yield from strings(item)


def validate(facts,judgment):
    keys={'schema_version','scope','status','core_conclusion','actions','factor_comments'}
    require(isinstance(judgment,dict) and keys<=set(judgment)<=keys|{'data_note'},'Invalid judgment schema')
    require(facts.get('schema_version')==judgment['schema_version']==VERSION,'Incompatible schema version')
    scope={k:facts['meta'][k] for k in ('source_account','market_id','asin','as_of')}
    require(judgment['scope']==scope,'Judgment scope does not match facts')
    gates=facts['action_gates']; inv=facts['inventory']; sales=facts['sales_profit']; ad=facts['advertising']
    require(not any(FORBIDDEN.search(x) for x in strings(judgment)),'Forbidden report wording')
    # Model-readable IDs must remain available, but all model prose is bounded to
    # business phrases; no unrecognized prose (including paraphrased actions) is rendered.
    prose=[judgment['core_conclusion'],judgment.get('data_note','')]
    actions=judgment['actions']; comments=judgment['factor_comments']; lines=list(facts['business_lines'])
    require(isinstance(actions,list) and isinstance(comments,dict),'Expected actions array and factor_comments object')
    prose.extend(x.get('comment','') for x in actions if isinstance(x,dict))
    prose.extend(x.get('comment','') if isinstance(x,dict) else x for x in comments.values())
    require(all(isinstance(x,str) for x in prose),'Invalid judgment prose')
    if not gates['budget_expansion_allowed']:
        require(not any(re.search(EXPANSION,unicodedata.normalize('NFKC',x)) for x in prose),'Budget expansion is not allowed')
    require(judgment['status']==lines[0] and judgment['core_conclusion']==lines[1], 'Use the engine status and core conclusion verbatim')
    covered=gates['core_judgment_allowed']
    if 'data_note' in judgment:
        require(not covered and judgment['data_note']==NOTE,'Data note requires a genuine D coverage gap')
        lines.append(NOTE)
    allowed={('asin', scope['asin']): {'display':scope['asin']}}
    for key in ('campaigns','targets','search_terms'):
        for r in ad[key]:
            allowed[r['kind'],r['key']]=dict(r,display=r.get('keyword_text') or r.get('search_term') or r.get('target_id') or r.get('keyword_id') or r['campaign_id'])
    suggestions=[]
    for action in actions:
        require(isinstance(action,dict) and set(action)=={'kind','target','reason_code','comment','review_after'},'Invalid action shape')
        kind=action['kind']; target=action['target']; reason=action['reason_code']
        require(isinstance(kind,str) and kind in ACTIONS and isinstance(reason,str) and reason in REASONS[kind],'Unknown action or reason')
        require(isinstance(target,dict) and set(target)=={'type','key'} and all(isinstance(v,str) for v in target.values()),'Invalid typed target')
        ident=target['type'],target['key']; obj=allowed.get(ident)
        require(obj is not None, 'Unknown action target')
        require(action['comment']==ACTIONS[kind][1], 'Unsupported action explanation or numeric claim')
        review=action['review_after']; require(isinstance(review,str),'Invalid review condition')
        if review not in REVIEWS:
            require(iso(review)>=iso(scope['as_of']), 'Review date precedes the business date')
        if not covered:
            require(kind in ('observe','inspect') and reason in ('observe','data_gap'), 'Core judgment is not allowed while sales are missing')
        if reason=='data_gap': require(not covered,'No D coverage gap')
        if reason=='peak_zero': require(sales['peak_zero'],'No peak zero alert')
        if reason=='stock_pressure': require(inv['consumption_triggered'],'No verified inventory pressure')
        if kind=='restock_review': require(gates['restock_prompts_allowed'] and gates['stockout_brake_active'],'No allowed replenishment review')
        if kind=='price_review': require(bool(sales['listing_rows']),'No listing to review')
        if kind=='promotion_review': require(bool(sales['promotion_rows']) or inv['consumption_triggered'],'No promotion or consumption condition to review')
        if kind in ('reduce_bid','reduce_budget','pause_target','negative_target','expand_budget'):
            require(ident[0]!='asin' and not obj.get('cooldown'),'Advertising change cannot target this object or is in cooldown')
        if kind in ('reduce_bid','pause_target','negative_target'):
            require(ident[0]=='target' and obj.get('manual_cut_eligible'),'Target lacks a supported multi-day review trigger')
        if kind=='expand_budget':
            require(gates['budget_expansion_allowed'] and obj.get('expand_eligible'),'Budget expansion is not allowed for this object')
        if kind=='reduce_budget':
            ceiling=ad['effective_acoas_ceiling']; actual=facts['periods']['prev_7d']['ratios']['acoas']
            require(ident[0]=='campaign' and ceiling is not None and actual is not None and actual>ceiling and
                    facts['periods']['prev_7d']['covered_days']==7 and obj['prev_7d']['complete'] and obj['sample_qualified'], 'No supported sustained budget review trigger')
        suggestions.append((ACTIONS[kind][0],obj['display'],action['comment'],review))
    report=facts['report_tables']
    require(isinstance(report,list) and {t['module'] for t in report}==set(MODULES),'Missing report module')
    inventory={(t['key']+':'+r['key']):(t,r) for t in report for r in t['rows']}
    annotations={}
    for key, entry in comments.items():
        require(key in inventory,'Factor comment references an unknown row')
        table,row=inventory[key]
        if isinstance(entry,dict):
            require(set(entry)=={'comment','claims'} and isinstance(entry['claims'],dict),'Invalid factor claim schema')
            require(all(k in {c['key'] for c in table['columns']} and type(v)==type(row.get(k)) and row.get(k)==v for k,v in entry['claims'].items()),'Factor claim does not match the displayed value')
            explanation=entry['comment']
        else:
            explanation=entry
        require(explanation in EXPLANATIONS.get(table['key'],set()),'Unsupported factor explanation')
        annotations[key]=explanation
    if suggestions and lines[2]=='今日正常，不用动' and any(a['kind'] not in ('observe','inspect') for a in actions):
        lines[2]='今日操作：'+suggestions[0][0]+' '+suggestions[0][1]+'。'
    elif suggestions and lines[2]=='今日操作：先核对明细，不做急调。':
        lines[2]='今日操作：'+suggestions[0][0]+' '+suggestions[0][1]+'。'
    return scope,lines,suggestions,report,annotations


def business_text(value):
    if value is None: return MISSING
    return FORBIDDEN.sub('〔已隐藏非业务标签〕', str(value)).replace('\r',' ').replace('\n',' ')


def md(value):
    return ''.join(f'&#{ord(c)};' if c in '\\|<>&`*_{}[]()!#~$' else c for c in business_text(value))


def html(value):
    return escape(business_text(value),quote=True)


def render(facts,judgment):
    scope,top,suggestions,report,annotations=validate(facts,judgment)
    title=f"{scope['asin']} · {scope['market_id']} · {scope['as_of']}"
    markdown=[f'# {md(title)}','',*(md(t)+'  ' for t in top),'']
    action_html=''.join(f'<li>{html(label)}：{html(target)}。{html(detail)} 复看：{html(review)}</li>' for label,target,detail,review in suggestions)
    if suggestions:
        markdown.extend(f'- {md(label)}：{md(target)}。{md(detail)} 复看：{md(review)}' for label,target,detail,review in suggestions)
    sections=[]
    for index,module in enumerate(MODULES):
        markdown.extend(['',f'## {md(module)}',''])
        sections.append(f'<section class="module" aria-labelledby="module-{index}"><h2 id="module-{index}">{html(module)}</h2>')
        for t in (t for t in report if t['module']==module):
            heading=business_text(t['title']); markdown.extend([f'### {md(heading)}','']); sections.append(f'<h3>{html(heading)}</h3>')
            if not t['rows']:
                markdown.extend([md(t['empty']),'']); sections.append(f'<p class="empty">{html(t["empty"])}</p>'); continue
            columns=[(c['key'],c['label']+(f'（{c["unit"]}）' if c['unit'] else '')) for c in t['columns']]
            commented=any(t['key']+':'+r['key'] in annotations for r in t['rows'])
            if commented: columns.append(('_comment','核对项'))
            print_row=lambda values:'| '+' | '.join(values)+' |'
            markdown.extend([print_row([md(label) for _,label in columns]),print_row(['---']*len(columns))])
            sections.append(f'<div class="scroll" tabindex="0" role="region" aria-label="{html(heading)}"><table><thead><tr>')
            sections.extend(f'<th scope="col">{html(label)}</th>' for _,label in columns)
            sections.append('</tr></thead><tbody>')
            for i,r in enumerate(t['rows'],1):
                values=[annotations.get(t['key']+':'+r['key']) if k=='_comment' else r.get(k) for k,_ in columns]
                markdown.append(print_row([md(v) for v in values]))
                sections.append(f'<tr data-row="{i}">'+''.join(f'<td>{html(v)}</td>' for v in values)+'</tr>')
            sections.append('</tbody></table></div>'); markdown.append('')
        sections.append('</section>')
    names={'TITLE':html(title),'TOP':'\n'.join(f'<p class="summary-line">{html(t)}</p>' for t in top),
           'ACTIONS':f'<ul class="actions">{action_html}</ul>' if action_html else '', 'MODULES':'\n'.join(sections)}
    template=(ROOT/'assets'/'deliverable-one-pager.html').read_text(encoding='utf-8')
    page=re.sub(r'\{\{([A-Z]+)\}\}', lambda m:names[m.group(1)],template)
    return page,'\n'.join(markdown).rstrip()+'\n'


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('facts','judgment','out-html','out-md'): p.add_argument('--'+name,required=True)
    p.add_argument('--overwrite',action='store_true')
    args=p.parse_args()
    try:
        targets=preflight((args.out_html,args.out_md),args.overwrite,(args.facts,args.judgment))
        rendered=render(json_read(args.facts),json_read(args.judgment))
        write_outputs(zip(targets,rendered),args.overwrite)
    except (ValueError,TypeError,KeyError,OSError) as exc:
        p.exit(2,f'Render failed: {exc}\n')


if __name__=='__main__':
    main()
