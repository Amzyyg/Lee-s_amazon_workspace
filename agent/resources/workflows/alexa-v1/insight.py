"""Local Alexa Q&A preparation, exact evidence validation, and MD/HTML rendering."""
import argparse
import csv
import io
import hashlib
import html
import json
import re
import sys
import textwrap
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
from matrices import build_matrices
from comparison import META_FIELDS, SCOPE_FIELDS, record_identity

SECTIONS = ('profile', 'positioning', 'market', 'audiences', 'scenarios', 'comparison', 'gaps', 'business', 'decisions', 'actions', 'keywords', 'opportunities', 'contradictions')
TITLES = {'positioning':'自身定位与优势', 'market':'类目关注点', 'audiences':'人群线索', 'scenarios':'使用场景', 'comparison':'样本与替代品对照', 'decisions':'买家选择分析', 'actions':'自身优化行动', 'opportunities':'类目与新品方向', 'contradictions':'关键矛盾与分析取舍', 'gaps':'自身与竞品差距', 'keywords':'潜在需求关键词（原语言）', 'profile':'QA 派生产品画像', 'business':'商业选择与优先级'}
LIMIT = '本报告仅依据本次 Alexa 问答；其中产品参数、评价比例和使用者描述不当作独立核实事实，也不据此推断算法权重或推荐提升。'
SENSITIVE_KEY = re.compile(r'(password|passwd|secret|cookie|token|authorization|credential|session|api.?key|密钥|凭据|令牌|登录态)', re.I)
PATTERNS = [
    re.compile(r'-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|\Z)'),
    re.compile(r'(?im)(?:authorization|proxy-authorization|cookie|set-cookie)\s*:\s*[^\r\n]+'),
    re.compile(r'(?i)Bearer\s+[A-Za-z0-9._~+/=-]+'),
    re.compile(r'\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b'),
    re.compile(r'\b(?:sk-[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{16})\b'),
    re.compile(r'''(?i)(?:["']?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|credentials?|authorization|password|passwd|secret|session(?:[_-]?(?:id|token))?|cookie|密钥|凭据|令牌|密码|登录态)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;<>]+)'''),
]


class DataError(ValueError):
    pass


def redact(value):
    if not isinstance(value, str):
        return '', 0
    count = 0
    for pattern in PATTERNS:
        value, n = pattern.subn('[敏感内容已移除]', value)
        count += n
    def url_clean(match):
        nonlocal count
        raw = match.group(0)
        try:
            u = urlsplit(raw)
            if u.username or u.password or u.query or u.fragment:
                count += 1
                host = u.hostname or ''
                return urlunsplit((u.scheme, host, u.path, '', ''))
        except ValueError:
            count += 1
            return '[链接已移除]'
        return raw
    value = re.sub(r'https?://[^\s<>"\u201c\u201d]+', url_clean, value)
    return value, count


def excluded_secret_fields(value):
    if isinstance(value, dict):
        return sum(1 if SENSITIVE_KEY.search(str(k)) else excluded_secret_fields(v) for k,v in value.items())
    if isinstance(value, list):
        return sum(excluded_secret_fields(x) for x in value)
    return 0


def load_json(path):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8-sig'))
    except (OSError, ValueError):
        raise DataError('无法安全读取 JSON；请检查指定文件和格式。') from None


def write_new(path, text):
    with Path(path).open('x', encoding='utf-8', newline='\n') as f:
        f.write(text)


def dump(value):
    return json.dumps(value, ensure_ascii=False, indent=2)+'\n'


def pick(row, keys):
    found = [row[k] for k in keys if k in row]
    if found and any(v != found[0] for v in found[1:]):
        raise DataError('同一记录含冲突字段，请明确转换输入结构。')
    return found[0] if found else None


def unwrap(data):
    if isinstance(data, list): return data
    if isinstance(data, dict):
        lists = [data[k] for k in ('records','data','items','results') if isinstance(data.get(k),list)]
        if len(lists)==1: return lists[0]
    raise DataError('输入应为记录数组或唯一的 records/data/items/results 数组。')


def prepare(market_paths, own_paths):
    records, sources, invalid = [], [], []
    counters = {'market':0, 'own':0}
    seen = {}
    redacted = 0
    raw_total = 0
    for role,paths,prefix in (('market',market_paths,'M'),('own',own_paths,'S')):
        for fnum,path in enumerate(paths,1):
            data = load_json(path)
            redacted += excluded_secret_fields(data)
            rows = unwrap(data)
            file_id = prefix+'F'+str(fnum)
            sources.append({'file_id':file_id, 'role':role, 'row_count':len(rows),
                            'sha256':hashlib.sha256(Path(path).read_bytes()).hexdigest()})
            raw_total += len(rows)
            for index,row in enumerate(rows,1):
                loc={'file_id':file_id,'row_index':index,'role':role}
                if not isinstance(row,dict):
                    invalid.append({**loc,'reason':'记录不是对象'}); continue
                asin=pick(row,('ASIN','asin'))
                q=pick(row,('问题','question','q'))
                a=pick(row,('答案','answer','a'))
                asin=asin.strip().upper() if isinstance(asin,str) else ''
                if not re.fullmatch('[A-Z0-9]{10}',asin):
                    invalid.append({**loc,'reason':'ASIN 缺失或格式不正确'}); continue
                if not isinstance(q,str) or not q.strip():
                    invalid.append({**loc,'reason':'问题缺失或非文本'}); continue
                if a is None: a=''
                if not isinstance(a,str):
                    invalid.append({**loc,'reason':'答案不是文本'}); continue
                q,n=redact(q); redacted+=n
                a,n=redact(a); redacted+=n
                counters[role]+=1
                rid=prefix+str(counters[role]).zfill(2)
                metadata = {}
                for field in META_FIELDS:
                    value = row.get(field)
                    if value is not None:
                        if not isinstance(value, str) or not value.strip() or value != value.strip():
                            raise DataError('题集元数据必须是无首尾空白的字符串。')
                        if redact(value)[1]: raise DataError('题集元数据包含疑似敏感内容。')
                        metadata[field] = value
                key=record_identity({'role':role,'asin':asin,'question':q,'answer':a,**metadata})
                duplicate=seen.get(key)
                seen.setdefault(key,rid)
                seq=row.get('序号',row.get('sequence'))
                seq=seq if isinstance(seq,int) and not isinstance(seq,bool) else None
                status='empty' if not a.strip() else 'nonempty'
                if re.search(r'(Sorry, something went wrong|回答超时|采集失败)',a,re.I): status='error_like'
                records.append({**loc,'id':rid,'asin':asin,'sequence':seq,'question':q,'answer':a,
                                'status':status,'duplicate_of':duplicate,**metadata})
    summary={'raw_rows':raw_total,'valid_rows':len(records),'invalid_rows':len(invalid),
             'duplicate_rows':sum(bool(r['duplicate_of']) for r in records),
             'empty_answers':sum(r['status']=='empty' for r in records),
             'error_like_answers':sum(r['status']=='error_like' for r in records),
             'redacted_items':redacted}
    for role in ('market','own'):
        selected=[r for r in records if r['role']==role]
        summary[role]={'rows':len(selected),'asin_count':len({r['asin'] for r in selected}),
                       'asins':dict(Counter(r['asin'] for r in selected))}
    for field in SCOPE_FIELDS:
        if len({r[field] for r in records if field in r}) > 1:
            raise DataError('已知站点、类目、批次或上下文混合；请分别分析。')
    return {'schema_version':1,'summary':summary,'sources':sources,'invalid':invalid,'records':records}


def review_text(prepared):
    lines=['# 脱敏问答审阅文本','',dump(prepared['summary'])]
    for r in prepared['records']:
        lines += [f"## {r['id']} | {r['asin']} | {r['role']} | 原数组第 {r['row_index']} 条",'','问题：']
        lines += textwrap.wrap(r['question'],140,break_on_hyphens=False)
        lines += ['','答案：']+textwrap.wrap(r['answer'],140,break_on_hyphens=False)+['']
    return '\n'.join(lines)


def checked_text(value):
    if not isinstance(value,str) or not value.strip(): raise DataError('分析文字缺失。')
    clean,n=redact(value)
    if n: raise DataError('分析包含疑似敏感内容，已拒绝输出。')
    if re.search(r'[\U0001F300-\U0001FAFF\u2600-\u27BF]',value): raise DataError('分析正文不允许表情。')
    return value


def contains_sensitive(value):
    if isinstance(value, dict):
        return any(SENSITIVE_KEY.search(str(k)) or contains_sensitive(v) for k,v in value.items())
    if isinstance(value, list):
        return any(contains_sensitive(v) for v in value)
    return isinstance(value, str) and bool(redact(value)[1])


def validate(prepared, analysis):
    if not isinstance(prepared,dict) or not isinstance(prepared.get('records'),list): raise DataError('prepared 格式错误。')
    if not isinstance(analysis,dict): raise DataError('analysis 格式错误。')
    if contains_sensitive(prepared) or contains_sensitive(analysis): raise DataError('输入包含疑似敏感信息，拒绝输出。')
    records=prepared['records']
    if any(not isinstance(r,dict) for r in records): raise DataError('记录结构错误。')
    invalid=prepared.get('invalid'); sources=prepared.get('sources'); summary=prepared.get('summary')
    if not isinstance(invalid,list) or not isinstance(sources,list) or not isinstance(summary,dict): raise DataError('准备数据不完整。')
    source_map={}
    for source in sources:
        if not isinstance(source,dict) or source.get('role') not in ('market','own') or not isinstance(source.get('file_id'),str) or not isinstance(source.get('row_count'),int) or isinstance(source.get('row_count'),bool) or source['row_count']<0: raise DataError('来源文件结构错误。')
        if source['file_id'] in source_map: raise DataError('来源文件标识重复。')
        source_map[source['file_id']]=source
    locations=set()
    for r in records+invalid:
        if not isinstance(r,dict) or r.get('file_id') not in source_map: raise DataError('来源坐标错误。')
        source=source_map[r['file_id']]; index=r.get('row_index')
        if r.get('role')!=source['role'] or not isinstance(index,int) or isinstance(index,bool) or not 1<=index<=source['row_count']: raise DataError('来源坐标或角色不一致。')
        loc=(r['file_id'],index)
        if loc in locations: raise DataError('来源坐标重复。')
        locations.add(loc)
    if len(locations)!=sum(s['row_count'] for s in sources): raise DataError('来源未完整覆盖。')
    seen={}
    for r in records:
        if r.get('role') not in ('market','own') or not isinstance(r.get('id'),str) or not re.fullmatch(r'[MS][0-9]+',r['id']): raise DataError('角色或来源标识错误。')
        if not isinstance(r.get('asin'),str) or not re.fullmatch(r'[A-Z0-9]{10}',r['asin']): raise DataError('来源 ASIN 错误。')
        if not all(isinstance(r.get(k),str) for k in ('question','answer')): raise DataError('来源字段不是文本。')
        for field in META_FIELDS:
            if field in r and (not isinstance(r[field], str) or not r[field].strip() or r[field] != r[field].strip()): raise DataError('题集元数据无效。')
        key=record_identity(r)
        if r.get('duplicate_of')!=seen.get(key): raise DataError('重复关联不一致。')
        seen.setdefault(key,r['id'])
        status='empty' if not r['answer'].strip() else 'nonempty'
        if re.search(r'(Sorry, something went wrong|回答超时|采集失败)',r['answer'],re.I): status='error_like'
        if r.get('status')!=status: raise DataError('答案状态不一致。')
    expected={'raw_rows':len(records)+len(invalid),'valid_rows':len(records),'invalid_rows':len(invalid),
              'duplicate_rows':sum(bool(r['duplicate_of']) for r in records),
              'empty_answers':sum(r['status']=='empty' for r in records),
              'error_like_answers':sum(r['status']=='error_like' for r in records)}
    for key,value in expected.items():
        if summary.get(key)!=value: raise DataError('准备数据统计不一致。')
    if sum(s['row_count'] for s in sources)!=expected['raw_rows']: raise DataError('文件记录数不一致。')
    if not isinstance(summary.get('redacted_items'),int) or summary['redacted_items']<0: raise DataError('脱敏摘要错误。')
    for role in ('market','own'):
        selected=[r for r in records if r['role']==role]
        role_summary={'rows':len(selected),'asin_count':len({r['asin'] for r in selected}), 'asins':dict(Counter(r['asin'] for r in selected))}
        if summary.get(role)!=role_summary: raise DataError('角色统计不一致。')
    rmap={r['id']:r for r in records}
    if len(rmap)!=len(records): raise DataError('来源 ID 重复。')
    for r in records:
        if any(redact(r[k])[1] for k in ('question','answer')): raise DataError('prepared 尚含疑似敏感文本。')
    for field in SCOPE_FIELDS:
        if len({r[field] for r in records if field in r}) > 1: raise DataError('混合范围不能合并分析。')
    checked_text(analysis.get('title'))
    insufficient = analysis.get('data_state') == 'insufficient'
    if analysis.get('data_state', 'ready') not in ('ready', 'insufficient'): raise DataError('数据状态无效。')
    if not isinstance(analysis.get('conclusions'),list) or (not insufficient and not analysis['conclusions']): raise DataError('缺少结论。')
    if insufficient:
        checked_text(analysis.get('insufficient_reason'))
        if analysis['conclusions']: raise DataError('无有效证据时不允许业务结论。')
    evidence=[]; emap={}
    def check_evidence(item):
        refs=item.get('evidence') if isinstance(item,dict) else None
        if not isinstance(refs,list) or not refs: raise DataError('结论或表格行缺少证据。')
        found=[]
        for ref in refs:
            if not isinstance(ref,dict): raise DataError('证据格式错误。')
            sid=ref.get('source_id'); field=ref.get('field','answer'); q=ref.get('quote')
            if sid not in rmap or field not in ('question','answer'): raise DataError('证据来源不存在。')
            if not isinstance(q,str) or len(q.strip())<4 or len(q)>600 or q not in rmap[sid][field]:
                raise DataError('证据短摘不在对应原文中或长度不合适。')
            checked_text(q)
            key=(sid,field,q)
            if key not in emap:
                eid='E'+str(len(evidence)+1).zfill(3); emap[key]=eid
                evidence.append({'id':eid,'source_id':sid,'field':field,'quote':q})
            found.append(emap[key])
        return list(dict.fromkeys(found))
    validated=json.loads(json.dumps(analysis))
    for c in validated['conclusions']:
        checked_text(c.get('text'))
        c['evidence_ids']=check_evidence(c)
    sections=validated.get('sections')
    if not isinstance(sections,list) or [s.get('id') for s in sections]!=list(SECTIONS):
        raise DataError('报告部分缺失、重复或顺序错误。')
    for section in sections:
        columns=section.get('columns'); rows=section.get('rows')
        if not isinstance(columns,list) or not columns or not isinstance(rows,list): raise DataError('表格结构错误。')
        for col in columns: checked_text(col)
        if not rows:
            checked_text(section.get('absence_note'))
        for row in rows:
            if not isinstance(row,dict) or not isinstance(row.get('cells'),list) or len(row['cells'])!=len(columns): raise DataError('表格列数不匹配。')
            for cell in row['cells']: checked_text(cell)
            row['evidence_ids']=check_evidence(row)
            if section['id']=='keywords':
                kw=row.get('keyword')
                if not isinstance(kw,dict) or kw.get('origin') not in ('source','derived') or kw.get('use') not in ('candidate','conditional','exclude'): raise DataError('关键词来源或用途标签错误。')
                term=checked_text(kw.get('term'))
                if row['cells'][0]!=term: raise DataError('关键词显示与结构化字段不一致。')
                if kw['origin']=='source' and not any(term in ref['quote'] for ref in row['evidence']): raise DataError('原文关键词未出现在所引原文中。')
                if kw['origin']=='derived' and not any('非原文' in cell for cell in row['cells']): raise DataError('归纳关键词必须标明非原文。')
    reviews=validated.get('record_reviews')
    if not isinstance(reviews,list): raise DataError('缺少逐条处理清单。')
    reviewed=[]
    for rr in reviews:
        if not isinstance(rr,dict) or rr.get('source_id') not in rmap or rr.get('status') not in ('used','context','unreliable','empty','duplicate'):
            raise DataError('处理清单格式错误。')
        source_record=rmap[rr['source_id']]
        if (rr['status']=='duplicate') != bool(source_record['duplicate_of']): raise DataError('重复处理状态不一致。')
        if not source_record['duplicate_of'] and ((rr['status']=='empty') != (source_record['status']=='empty')): raise DataError('空答案处理状态不一致。')
        # Machine error detection is provisional; reviewed quality is checked below.
        checked_text(rr.get('note_zh')); reviewed.append(rr['source_id'])
    if len(set(reviewed))!=len(reviewed) or set(reviewed)!=set(rmap): raise DataError('未完整处理全部来源或有重复登记。')
    computed=build_matrices(prepared,validated)
    assignments={x['source_id']:x for x in computed['audit']['qa_assignments']}
    usable = computed['audit']['eligible_issue_answers']
    if insufficient != (usable == 0): raise DataError('数据状态与审核后可用回答数量不一致。')
    if insufficient and any(s['rows'] for s in validated['sections']): raise DataError('无有效证据不能填业务分析表。')
    for rr in reviews:
        source = rmap[rr['source_id']]
        if not source['duplicate_of'] and assignments[rr['source_id']]['answer_quality'] in ('error', 'truncated', 'unusable') and rr['status'] != 'unreliable':
            raise DataError('不可用回答需在处理清单中限制使用。')
    for topic in validated['qa_catalog']:
        checked_text(topic['question_zh'])
        checked_text(topic.get('answer_summary_zh'))
        checked_text(topic.get('content_takeaway_zh'))
        has_answer = any(topic['id'] in row['topic_ids'] and row['answer_quality'] == 'usable' for row in assignments.values())
        topic['evidence_ids'] = [] if not has_answer and topic.get('evidence') == [] else check_evidence(topic)
        for ref in topic.get('evidence', []):
            if topic['id'] not in assignments[ref['source_id']]['topic_ids']: raise DataError('QA摘要引用不属于该问题主题。')
    for assignment in computed['audit']['qa_assignments']:
        for topic in assignment['topic_reviews']: checked_text(topic['note_zh'])
        if assignment['quality_note_zh']: checked_text(assignment['quality_note_zh'])
    for issue in validated['issue_catalog']:
        checked_text(issue['name_zh']);checked_text(issue['definition_zh'])
    for review in validated['issue_reviews']:
        for finding in review['findings']:
            for ref in finding['evidence']: checked_text(ref['quote'])
    validated['computed_matrices']=computed
    return validated,evidence


def md_text(value):
    s=html.escape(str(value),quote=False).replace('\n',' ')
    return re.sub(r'([\\`*_[\]{}|])',r'\\\1',s)


def render(prepared, analysis):
    a,evidence=validate(prepared,analysis)
    rmap={r['id']:r for r in prepared['records']}
    md=['# '+md_text(a['title']),'','## 结论','',LIMIT,'']
    body=['<h1>'+html.escape(a['title'])+'</h1>','<section id="conclusions"><h2>结论</h2><p class="scope">'+html.escape(LIMIT)+'</p>']
    def refs_md(ids): return ' '.join('['+eid+'](#'+eid.lower()+')' for eid in ids)
    def refs_html(ids): return ' '.join('<a class="ev" href="#'+eid.lower()+'">'+eid+'</a>' for eid in ids)
    if a.get('data_state') == 'insufficient':
        md += ['**数据不足，未形成业务结论。**', md_text(a['insufficient_reason']), '']
        body.append('<p>数据不足，未形成业务结论。</p><p>'+html.escape(a['insufficient_reason'])+'</p>')
    for i,c in enumerate(a['conclusions'],1):
        md += [f"{i}. {md_text(c['text'])} {refs_md(c['evidence_ids'])}",'']
        body.append('<div class="conclusion"><span>'+str(i)+'</span><p>'+html.escape(c['text'])+' '+refs_html(c['evidence_ids'])+'</p></div>')
    body.append('</section>')
    def table(headers,rows):
        md.append('| '+' | '.join(md_text(h) for h in headers)+' |')
        md.append('| '+' | '.join('---' for _ in headers)+' |')
        tbody=[]
        for cells,ids in rows:
            md.append('| '+' | '.join(md_text(c) for c in cells)+((' | '+refs_md(ids)) if ids is not None else '')+' |')
            tbody.append('<tr>'+''.join('<td>'+html.escape(str(c))+'</td>' for c in cells)+(('<td>'+refs_html(ids)+'</td>') if ids is not None else '')+'</tr>')
        md.append('')
        body.append('<div class="table-wrap"><table><thead><tr>'+''.join('<th scope="col">'+html.escape(h)+'</th>' for h in headers)+'</tr></thead><tbody>'+''.join(tbody)+'</tbody></table></div>')
    nav=[('conclusions','结论')]
    for s in a['sections']:
        title=TITLES[s['id']]; nav.append((s['id'],title))
        md += ['## '+title,'']
        body.append('<section id="'+s['id']+'"><h2>'+title+'</h2>')
        note={'gaps':'差距指本次回答呈现的购买理由、用途匹配或信息表达差别；不将缺参数直接判为真实性能更差。', 'keywords':'这些是问答透露的需求与用途词，不是后台秘密词、真实搜索量或收录数据。原文与归纳建议分开，条件/顾虑词和排除词不应直接当作自身卖点。'}.get(s['id'])
        if note:
            md += [note,'']; body.append('<p class="scope">'+html.escape(note)+'</p>')
        if s['rows']:
            table(s['columns']+['依据'],[(row['cells'],row['evidence_ids']) for row in s['rows']])
        else:
            md += [md_text(s['absence_note']),'']; body.append('<p>'+html.escape(s['absence_note'])+'</p>')
        body.append('</section>')
    coverage=a['computed_matrices']
    catalog={q['id']:q for q in a['qa_catalog']}
    def begin(key,title,note):
        nav.append((key,title));md.extend(['## '+title,'',note,''])
        body.append('<section id="'+key+'"><h2>'+title+'</h2><p class="scope">'+html.escape(note)+'</p>')
    def fraction(n,d):
        return f'{n}/{d}（{n/d*100:.1f}%）' if d else '不适用（分母0）'
    begin('category-qa','类目整体 QA 清单','覆盖本次输入的全部已问问题，不代表全市场穷尽题库。摘要来自现有回答；原语言代表题在表后保留。')
    table(['QA','中文归并问题','现有回答摘要','自身内容承接','依据'],[([q['id'],q['question_zh'],catalog[q['id']]['answer_summary_zh'],catalog[q['id']]['content_takeaway_zh']],catalog[q['id']]['evidence_ids']) for q in coverage['qa_rows']])
    for q in coverage['qa_rows']:
        md.extend(['### 原题 '+q['id'],'',q['representative_source_id']+'：'+md_text(q['representative_question_original']),''])
        body.append('<details><summary>'+html.escape(q['id']+' 原语言代表题 · '+q['representative_source_id'])+'</summary><blockquote>'+html.escape(q['representative_question_original'])+'</blockquote></details>')
    body.append('</section>')
    panel = coverage['comparison']
    begin('common-comparison','共同基础题对照',panel['meaning'])
    if not panel['available']:
        for reason in panel['reasons']:
            md.extend([md_text(reason), '']); body.append('<p>'+html.escape(reason)+'</p>')
    else:
        matched=[]
        for issue in panel['issue_rows']:
            matched.append(([issue['name_zh']]+[fraction(issue['cells'][c['key']]['page_mentioned_answers'],issue['cells'][c['key']]['eligible_answers']) for c in panel['columns']], None))
        table(['问题点']+[c['key'] for c in panel['columns']], matched)
    body.append('</section>')
    columns=coverage['columns']
    labels=[('市场 ' if c['role']=='market' else '自身 ')+c['asin'] for c in columns]
    begin('qa-coverage','提问与对题作答覆盖矩阵','单元格为有对题内容的回答数/该主题被问次数。对题不等于事实正确；未问不代表产品弱。市场和自身分开统计ASIN分母。')
    qa_table=[]
    for q in coverage['qa_rows']:
        cells=[q['id']+' '+q['question_zh']]
        for col in columns:
            c=q['cells'][col['key']]
            cells.append('未问' if c['not_asked'] else f"已答 {c['substantive_records']}/{c['asked_records']}")
        for role in ('market','own'):
            s=q['roles'][role]
            cells.append('问到 '+fraction(s['asked_asins'],s['all_asins'])+'；已问中有答 '+fraction(s['answered_asins'],s['asked_asins']))
        qa_table.append((cells,None))
    table(['QA主题']+labels+['市场提问/作答覆盖','自身提问/作答覆盖'],qa_table)
    body.append('</section>')
    begin('issue-coverage','全部问答探索：问题点提及与覆盖矩阵','只统计明确描述本页对象的提及。分母为审核后可用的去重回答；排除空、报错、截断和不可用答案。题目构成可能不同，不作竞争强弱评分；严格对照见共同基础题部分。未提及不等于没有能力，比例不是需求强度。')
    stance_names={'positive':'正向','negative':'负向','conditional':'有条件','unknown':'信息不明','conflict':'冲突','neutral':'中性'}
    issue_table=[]
    for issue in coverage['issue_rows']:
        cells=[issue['name_zh']]
        for col in columns:
            c=issue['cells'][col['key']]
            st='、'.join(stance_names[k]+str(v) for k,v in c['page_stances'].items() if v)
            cells.append(fraction(c['page_mentioned_answers'],c['eligible_answers'])+('；'+st if st else '；未明确提及本页对象'))
        for role in ('market','own'):
            s=issue['roles'][role]
            cells.append('ASIN '+fraction(s['page_asin_coverage'],s['all_asins'])+'；回答 '+fraction(s['page_mentions'],s['eligible_answers']))
        issue_table.append((cells,None))
    table(['问题点']+labels+['市场本页覆盖','自身本页覆盖'],issue_table)
    body.append('</section>')
    begin('attribution-audit','对象归属与未提及审计','下列为未计入“本页对象提及”的回答数：仅替代品、归属不明、完全未提及。完整逐条标签和原文短摘保存在 coverage.json。每主题可多条回答，每答案同一主题最多一票。')
    table(['问题点','市场：仅替代/不明/未提及','自身：仅替代/不明/未提及'],[([i['name_zh']]+[' / '.join(str(i['roles'][role][key]) for key in ('alternative_only_answers','unclear_answers','not_mentioned_answers')) for role in ('market','own')],None) for i in coverage['issue_rows']])
    body.append('</section>')
    nav.append(('data','数据概况'))
    md += ['## 数据概况','']
    body.append('<section id="data"><h2>数据概况</h2>')
    summary=prepared['summary']
    table(['项目','结果'],[([name,str(value)],None) for name,value in [
        ('市场问答 / ASIN',str(summary['market']['rows'])+' / '+str(summary['market']['asin_count'])),
        ('自身问答 / ASIN',str(summary['own']['rows'])+' / '+str(summary['own']['asin_count'])),
        ('有效记录 / 原始记录',str(summary['valid_rows'])+' / '+str(summary['raw_rows'])),
        ('完全重复记录',summary['duplicate_rows']),('空答案',summary['empty_answers']),
        ('采集报错文本命中（非事实判断）',summary['error_like_answers']),('排除的异常记录',summary['invalid_rows']),
        ('脱敏处理数量',summary['redacted_items'])]])
    md += ['非空答案不等于已验证事实；统计仅指当前输入。','']
    body.append('<p>非空答案不等于已验证事实；统计仅指当前输入。</p></section>')
    nav.append(('records','逐条处理清单'))
    md += ['## 逐条处理清单','']
    body.append('<section id="records"><h2>逐条处理清单</h2><details><summary>展开全部 '+str(len(rmap))+' 条记录</summary>')
    statuses={'used':'纳入分析','context':'用于背景','unreliable':'保留但限制使用','empty':'无有效答案','duplicate':'重复记录'}
    table(['记录','ASIN','处理','说明'],[([rr['source_id'],rmap[rr['source_id']]['asin'],statuses[rr['status']],rr['note_zh']],None) for rr in a['record_reviews']])
    body.append('</details></section>')
    nav.append(('evidence','证据附录'))
    md += ['## 证据附录','','以下短摘来自本次问答；引用回答不等于独立核实其中的产品或评价说法。','']
    body.append('<section id="evidence"><h2>证据附录</h2><p>以下短摘来自本次问答；引用回答不等于独立核实其中的产品或评价说法。</p>')
    for e in evidence:
        r=rmap[e['source_id']]
        meta=f"{e['source_id']} · {r['asin']} · {r['file_id']} 原数组第 {r['row_index']} 条 · "+('问题原文' if e['field']=='question' else '回答原文')
        md += ['### '+e['id'],'',md_text(meta),'','> '+md_text(e['quote']),'']
        body.append('<details id="'+e['id'].lower()+'" class="evidence"><summary>'+e['id']+' · '+html.escape(meta)+'</summary><blockquote>'+html.escape(e['quote'])+'</blockquote></details>')
    body.append('</section>')
    css=Path(__file__).with_name('report.css').read_text(encoding='utf-8')
    nav_html=''.join('<a href="#'+key+'">'+title+'</a>' for key,title in nav)
    page='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>'+html.escape(a['title'])+'</title><style>'+css+'</style></head><body><header><div>Alexa 洞察</div><strong>自身优化与类目研究</strong><p>仅依据上传问答 · 有来源的人群、场景与行动</p></header><div class="layout"><nav aria-label="目录">'+nav_html+'</nav><main>'+''.join(body)+'</main></div><footer>分析基于现有记录，证据编号可点击追溯。</footer></body></html>'
    return '\n'.join(md),page,{'records':prepared['records'],'evidence':evidence,'sources':prepared['sources']},a


def sheet_cell(value):
    text=str(value).replace('\r',' ').replace('\n',' ')
    return "'"+text if re.match(r'^\s*[=+@-]',text) else text


def tsv_text(headers,rows):
    stream=io.StringIO(newline='')
    writer=csv.writer(stream,delimiter='\t',lineterminator='\n')
    writer.writerow([sheet_cell(x) for x in headers])
    for row in rows: writer.writerow([sheet_cell(x) for x in row])
    return '\ufeff'+stream.getvalue()


def export_matrix_tables(prepared,analysis):
    m=analysis['computed_matrices'];qmap={q['id']:q for q in analysis['qa_catalog']}
    cols=m['columns'];labels=[c['role']+':'+c['asin'] for c in cols]
    qa=[];questions=[]
    for q in m['qa_rows']:
        qa.append([q['id'],q['question_zh']]+['未问' if q['cells'][c['key']]['not_asked'] else str(q['cells'][c['key']]['substantive_records'])+'/'+str(q['cells'][c['key']]['asked_records']) for c in cols]+[str(q['roles'][role]['asked_asins'])+'/'+str(q['roles'][role]['all_asins']) for role in ('market','own')])
        questions.append([q['id'],q['question_zh'],q['representative_question_original'],q['representative_source_id'],qmap[q['id']]['answer_summary_zh'],qmap[q['id']]['content_takeaway_zh']])
    issues=[]
    for issue in m['issue_rows']:
        issues.append([issue['id'],issue['name_zh']]+[str(issue['cells'][c['key']]['page_mentioned_answers'])+'/'+str(issue['cells'][c['key']]['eligible_answers']) for c in cols]+[str(issue['roles'][role]['page_asin_coverage'])+'/'+str(issue['roles'][role]['all_asins']) for role in ('market','own')])
    audit=[]
    for rr in m['audit']['issue_reviews']:
        for f in rr['findings']:
            audit.append([rr['source_id'],f['issue_id'],f['subject'],f['stance'],' || '.join(x['quote'] for x in f['evidence'])])
    return {'类目QA清单.tsv':tsv_text(['QA','中文问题','原语言代表题','代表来源','现有回答摘要','内容承接'],questions),
            '提问作答矩阵.tsv':tsv_text(['QA','问题']+labels+['市场问到ASIN/全部','自身问到ASIN/全部'],qa),
            '问题点提及矩阵.tsv':tsv_text(['主题ID','问题点']+labels+['市场本页ASIN/全部','自身本页ASIN/全部'],issues),
            '提及归属审计.tsv':tsv_text(['来源','主题','对象归属','倾向','精确原文'],audit)}


def empty_output(path):
    p=Path(path)
    if p.exists() and (not p.is_dir() or any(p.iterdir())): raise DataError('输出目录必须不存在或为空，避免覆盖已有文件。')
    p.mkdir(parents=True,exist_ok=True)
    return p


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    p=sub.add_parser('prepare'); p.add_argument('--market',action='append',default=[]); p.add_argument('--own',action='append',default=[]); p.add_argument('--out',required=True)
    p=sub.add_parser('render'); p.add_argument('--prepared',required=True); p.add_argument('--analysis',required=True); p.add_argument('--out',required=True)
    args=parser.parse_args()
    if args.command=='prepare':
        if not args.market and not args.own: raise DataError('至少提供一个问答文件。')
        result=prepare(args.market,args.own)
        out=empty_output(args.out)
        write_new(out/'prepared.json',dump(result)); write_new(out/'review.md',review_text(result))
        print(dump(result['summary']))
    else:
        p=load_json(args.prepared); a=load_json(args.analysis)
        md,page,evidence,validated=render(p,a)
        out=empty_output(args.out)
        outputs={'report.md':md,'report.html':page,'evidence.json':dump(evidence),'analysis.json':dump(validated),'coverage.json':dump(validated['computed_matrices'])}
        outputs.update(export_matrix_tables(p,validated))
        for name,content in outputs.items(): write_new(out/name,content)
        print(dump({'records_reviewed':len(p['records']),'evidence_quotes':len(evidence['evidence']),'sections':len(validated['sections']),'qa_topics':len(validated['qa_catalog']),'issue_topics':len(validated['issue_catalog']),'outputs':list(outputs),'exact_quote_check':True,'semantic_review':'AI responsibility'}))


if __name__=='__main__':
    try: main()
    except (DataError, OSError, KeyError, TypeError, ValueError):
        print('ERROR: 输入、证据、输出目录或安全校验失败；请检查格式及来源映射。原始内容未回显。',file=sys.stderr)
        sys.exit(2)
