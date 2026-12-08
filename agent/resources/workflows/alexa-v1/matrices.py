"""Deterministic, evidence-checked Q&A and issue coverage matrices.

No network, no filesystem access, no dependency on insight.py. Rates are fractions
in [0, 1], or None when the denominator is zero. Semantic labels are supplied by
an AI reviewer; exact evidence and accounting are checked here.
"""
from collections import Counter
import re
from comparison import comparison_panel, record_identity

ROLES = ('market', 'own')
ANSWER_STATES = ('substantive', 'nonanswer', 'uncertain', 'empty', 'error')
SUBJECTS = ('page', 'alternative', 'unclear')
STANCES = ('positive', 'negative', 'conditional', 'unknown', 'conflict', 'neutral')


def _fail(message):
    # Fixed messages only: never echo incoming text, quotes, IDs or credentials.
    raise ValueError(message)


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _list(value, message):
    if not isinstance(value, list):
        _fail(message)
    return value


def _rate(numerator, denominator):
    return round(numerator / denominator, 6) if denominator else None


def _fraction(numerator, denominator):
    return {'numerator': numerator, 'denominator': denominator,
            'rate': _rate(numerator, denominator)}


def _record_map(prepared):
    if not isinstance(prepared, dict):
        _fail('矩阵输入的 prepared 必须是对象。')
    records = _list(prepared.get('records'), '矩阵输入缺少记录数组。')
    rmap, seen = {}, {}
    for record in records:
        if not isinstance(record, dict):
            _fail('矩阵来源记录不是对象。')
        rid = record.get('id')
        if not _text(rid) or rid in rmap:
            _fail('矩阵来源标识缺失或重复。')
        role, asin = record.get('role'), record.get('asin')
        if role not in ROLES or not isinstance(asin, str) or not re.fullmatch(r'[A-Z0-9]{10}', asin):
            _fail('矩阵来源角色或 ASIN 无效。')
        question, answer = record.get('question'), record.get('answer')
        if not _text(question) or not isinstance(answer, str):
            _fail('矩阵来源问题或答案类型无效。')
        expected_status = 'empty' if not answer.strip() else 'nonempty'
        if re.search(r'(Sorry, something went wrong|回答超时|采集失败)', answer, re.I):
            expected_status = 'error_like'
        if record.get('status') != expected_status:
            _fail('矩阵来源答案状态与文本不一致。')
        key = record_identity(record)
        duplicate = record.get('duplicate_of')
        if duplicate != seen.get(key):
            _fail('矩阵来源重复关联不一致。')
        seen.setdefault(key, rid)
        rmap[rid] = record
    return records, rmap


def _catalog(value, required_fields, records_present, kind):
    items = _list(value, '矩阵主题目录必须是数组。')
    if records_present and not items:
        _fail('有来源记录时矩阵主题目录不能为空。')
    mapped = {}
    cleaned = []
    for item in items:
        if not isinstance(item, dict):
            _fail('矩阵目录条目必须是对象。')
        ident = item.get('id')
        if not isinstance(ident, str) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]*', ident) or ident in mapped:
            _fail('矩阵主题标识缺失、格式无效或重复。')
        if any(not _text(item.get(field)) for field in required_fields):
            _fail('矩阵主题说明字段缺失或类型无效。')
        row = {'id': ident, **{field: item[field] for field in required_fields}}
        mapped[ident] = row
        cleaned.append(row)
    return cleaned, mapped


def _qa_assignments(analysis, rmap, qmap):
    assignments = _list(analysis.get('qa_assignments'), '缺少问答对应关系数组。')
    mapped, counts, cleaned = {}, Counter(), []
    for item in assignments:
        if not isinstance(item, dict):
            _fail('问答对应关系必须是对象。')
        sid = item.get('source_id')
        if not isinstance(sid, str) or sid not in rmap or sid in mapped:
            _fail('问答对应关系含未知或重复来源。')
        status = rmap[sid]['status']
        default = {'empty': 'empty', 'error_like': 'error', 'nonempty': 'usable'}[status]
        quality = item.get('answer_quality', default)
        reason = item.get('quality_note_zh', '')
        if quality not in ('usable', 'empty', 'error', 'truncated', 'unusable'):
            _fail('答案质量状态无效。')
        if (quality == 'empty') != (status == 'empty'):
            _fail('空答案状态不能被语义审核改写。')
        if quality != default and not _text(reason):
            _fail('修正机器答案状态必须说明依据。')
        topics = item.get('topic_reviews')
        if topics is None:
            old = item.get('topic_ids')
            if not isinstance(old, list) or len(old) != 1:
                _fail('多主题必须逐主题填写 topic_reviews，不得共用作答状态。')
            topics = [{'topic_id': old[0], 'answer_state': item.get('answer_state'), 'note_zh': item.get('note_zh')}]
        elif any(k in item for k in ('topic_ids', 'answer_state', 'note_zh')):
            _fail('不得同时维护新旧两套主题状态。')
        if not isinstance(topics, list) or not topics:
            _fail('每条问答必须至少归入一个问题主题。')
        checked, ids = [], set()
        for topic in topics:
            if not isinstance(topic, dict):
                _fail('逐主题作答记录必须是对象。')
            tid, state = topic.get('topic_id'), topic.get('answer_state')
            if not isinstance(tid, str) or tid not in qmap or tid in ids:
                _fail('问答主题包含未知或重复标识。')
            if state not in ANSWER_STATES or not _text(topic.get('note_zh')):
                _fail('问答回答状态或中文说明无效。')
            if ((state == 'empty') != (quality == 'empty')) or ((state == 'error') != (quality == 'error')):
                _fail('问答主题状态与审核后的空答案或错误状态不一致。')
            if quality in ('truncated', 'unusable') and state == 'substantive':
                _fail('不完整或不可用答案不能记作已完整对题回答。')
            ids.add(tid)
            checked.append({'topic_id': tid, 'answer_state': state, 'note_zh': topic['note_zh']})
        row = {'source_id': sid, 'topic_ids': [t['topic_id'] for t in checked],
               'topic_reviews': checked, 'answer_quality': quality, 'quality_note_zh': reason}
        mapped[sid] = row; cleaned.append(row); counts.update(ids)
    if set(mapped) != set(rmap):
        _fail('问答对应关系未完整覆盖全部来源。')
    for topic, entry in qmap.items():
        if not counts[topic]:
            _fail('问题目录存在没有任何来源的问题。')
        representative = entry['representative_source_id']
        if representative not in mapped or topic not in mapped[representative]['topic_ids']:
            _fail('问题代表来源不存在或未归入对应问题。')
    return mapped, cleaned


def _issue_reviews(analysis, rmap, imap, assignments):
    reviews = _list(analysis.get('issue_reviews'), '缺少问题点完整审核数组。')
    mapped, cleaned = {}, []
    for item in reviews:
        if not isinstance(item, dict):
            _fail('问题点审核条目必须是对象。')
        sid = item.get('source_id')
        if not isinstance(sid, str) or sid not in rmap or sid in mapped:
            _fail('问题点审核包含未知或重复来源。')
        if item.get('complete') is not True:
            _fail('每条记录必须完成全部问题点的审核。')
        findings = item.get('findings')
        if not isinstance(findings, list):
            _fail('问题点审核发现必须是数组。')
        if assignments[sid]['answer_quality'] != 'usable' and findings:
            _fail('空、报错、截断或不可用答案不能包含计数用问题点发现。')
        used, checked_findings = set(), []
        for finding in findings:
            if not isinstance(finding, dict):
                _fail('问题点发现必须是对象。')
            iid = finding.get('issue_id')
            if not isinstance(iid, str) or iid not in imap or iid in used:
                _fail('同条回答的问题点未知或重复。')
            used.add(iid)
            subject, stance = finding.get('subject'), finding.get('stance')
            if subject not in SUBJECTS or stance not in STANCES:
                _fail('问题点的归属或倾向标签无效。')
            evidence = finding.get('evidence')
            if not isinstance(evidence, list) or not evidence:
                _fail('问题点发现缺少原文证据。')
            checked_refs, quotes = [], set()
            for ref in evidence:
                if not isinstance(ref, dict) or ref.get('source_id') != sid or ref.get('field') != 'answer':
                    _fail('问题点引用必须指向本条答案。')
                quote = ref.get('quote')
                if not isinstance(quote, str) or not 4 <= len(quote.strip()) <= 600 or len(quote) > 600 or quote not in rmap[sid]['answer']:
                    _fail('问题点引用不是对应答案中的有效精确短摘。')
                if quote in quotes:
                    _fail('同一问题点不能重复列相同短摘。')
                quotes.add(quote)
                checked_refs.append({'source_id': sid, 'field': 'answer', 'quote': quote})
            if stance == 'conflict' and len(quotes) < 2:
                _fail('冲突标签至少需要两段不同的本条原文。')
            checked_findings.append({'issue_id': iid, 'subject': subject,
                                     'stance': stance, 'evidence': checked_refs})
        row = {'source_id': sid, 'complete': True, 'findings': checked_findings}
        mapped[sid] = row
        cleaned.append(row)
    if set(mapped) != set(rmap):
        _fail('问题点审核未完整覆盖全部来源。')
    return mapped, cleaned


def _qa_cell(records, assignments, topic):
    selected = [r for r in records if topic in assignments[r['id']]['topic_ids']]
    counts = Counter(next(t['answer_state'] for t in assignments[r['id']]['topic_reviews'] if t['topic_id'] == topic) for r in selected)
    return {'asked_records': len(selected), 'substantive_records': counts['substantive'],
            'eligible_nonempty_records': sum(assignments[r['id']]['answer_quality'] == 'usable' for r in selected),
            'answer_states': {state: counts[state] for state in ANSWER_STATES},
            'answered_record_rate': _rate(counts['substantive'], len(selected)),
            'record_coverage': _fraction(counts['substantive'], len(selected)),
            'not_asked': not bool(selected), 'source_ids': [r['id'] for r in selected]}


def _qa_role(role_columns, cells):
    keys = [column['key'] for column in role_columns]
    asked = sum(cells[key]['asked_records'] > 0 for key in keys)
    answered = sum(cells[key]['substantive_records'] > 0 for key in keys)
    asked_records = sum(cells[key]['asked_records'] for key in keys)
    substantive = sum(cells[key]['substantive_records'] for key in keys)
    return {'all_asins': len(keys), 'asked_asins': asked, 'answered_asins': answered,
            'asked_asin_rate': _rate(asked, len(keys)),
            'answered_asin_rate': _rate(answered, asked),
            'asked_asin_coverage': _fraction(asked, len(keys)),
            'answered_asin_coverage': _fraction(answered, asked),
            'asked_records': asked_records, 'substantive_records': substantive,
            'answered_record_rate': _rate(substantive, asked_records),
            'record_coverage': _fraction(substantive, asked_records),
            'answer_states': {state: sum(cells[key]['answer_states'][state] for key in keys)
                              for state in ANSWER_STATES}}


def _issue_cell(records, reviews, issue, assignments):
    eligible = [r for r in records if assignments[r['id']]['answer_quality'] == 'usable']
    selected = []
    for record in eligible:
        for finding in reviews[record['id']]['findings']:
            if finding['issue_id'] == issue:
                selected.append((record['id'], finding))
    subject_ids = {subject: [sid for sid, finding in selected if finding['subject'] == subject]
                   for subject in SUBJECTS}
    stances = Counter(finding['stance'] for sid, finding in selected if finding['subject'] == 'page')
    page_count = len(subject_ids['page'])
    return {'eligible_answers': len(eligible), 'page_mentioned_answers': page_count,
            'page_answer_rate': _rate(page_count, len(eligible)),
            'page_answer_coverage': _fraction(page_count, len(eligible)),
            'page_stances': {stance: stances[stance] for stance in STANCES},
            'alternative_only_answers': len(subject_ids['alternative']),
            'unclear_answers': len(subject_ids['unclear']),
            'not_mentioned_answers': len(eligible) - len(selected),
            'page_not_mentioned_answers': len(eligible) - page_count,
            'source_ids': subject_ids['page'],
            'alternative_source_ids': subject_ids['alternative'],
            'unclear_source_ids': subject_ids['unclear'],
            'all_mention_source_ids': [sid for sid, finding in selected]}


def _issue_role(role_columns, cells):
    keys = [column['key'] for column in role_columns]
    asins = sum(cells[key]['page_mentioned_answers'] > 0 for key in keys)
    eligible = sum(cells[key]['eligible_answers'] for key in keys)
    mentions = sum(cells[key]['page_mentioned_answers'] for key in keys)
    return {'all_asins': len(keys), 'eligible_asins': sum(cells[key]['eligible_answers'] > 0 for key in keys),
            'page_asin_coverage': asins, 'page_asin_rate': _rate(asins, len(keys)),
            'asin_coverage': _fraction(asins, len(keys)),
            'page_mentions': mentions, 'eligible_answers': eligible,
            'page_answer_rate': _rate(mentions, eligible),
            'answer_coverage': _fraction(mentions, eligible),
            'page_stances': {stance: sum(cells[key]['page_stances'][stance] for key in keys)
                             for stance in STANCES},
            'alternative_only_answers': sum(cells[key]['alternative_only_answers'] for key in keys),
            'unclear_answers': sum(cells[key]['unclear_answers'] for key in keys),
            'not_mentioned_answers': sum(cells[key]['not_mentioned_answers'] for key in keys),
            'source_ids': [sid for key in keys for sid in cells[key]['source_ids']]}


def build_matrices(prepared, analysis):
    """Validate complete semantic review mappings and return deterministic matrices.

    Exact duplicate records remain in the review audit but do not contribute any
    matrix numerator or denominator. An empty/error answer counts as asked in Q&A
    coverage, but never as an eligible issue-mention answer. All ASIN denominators
    are computed from valid prepared records, separately for market and own.
    """
    if not isinstance(analysis, dict):
        _fail('矩阵分析输入必须是对象。')
    records, rmap = _record_map(prepared)
    qa_catalog, qmap = _catalog(analysis.get('qa_catalog'),
                               ('question_zh', 'representative_source_id'), bool(records), 'qa')
    assignments, audit_assignments = _qa_assignments(analysis, rmap, qmap)
    issue_catalog, imap = _catalog(analysis.get('issue_catalog'),
                                  ('name_zh', 'definition_zh'), any(a['answer_quality'] == 'usable' for a in assignments.values()), 'issue')
    reviews, audit_reviews = _issue_reviews(analysis, rmap, imap, assignments)
    columns = [{'key': role + ':' + asin, 'role': role, 'asin': asin}
               for role in ROLES for asin in sorted({r['asin'] for r in records if r['role'] == role})]
    canonical = [r for r in records if r.get('duplicate_of') is None]
    # A completely duplicated row must carry the same semantic decisions as its
    # canonical row; otherwise silently ignoring it would hide review conflicts.
    for record in records:
        original = record.get('duplicate_of')
        if original is None:
            continue
        current, prior = assignments[record['id']], assignments[original]
        signature_qa = lambda row: (row['answer_quality'], sorted((t['topic_id'], t['answer_state']) for t in row['topic_reviews']))
        if signature_qa(current) != signature_qa(prior):
            _fail('完全重复的问答被赋予不同问题主题或回答状态。')
        signature = lambda sid: sorted((f['issue_id'], f['subject'], f['stance']) for f in reviews[sid]['findings'])
        if signature(record['id']) != signature(original):
            _fail('完全重复的答案被赋予不同问题点审核结论。')
    by_column = {col['key']: [r for r in canonical if r['role'] == col['role'] and r['asin'] == col['asin']]
                 for col in columns}
    qa_rows = []
    for entry in qa_catalog:
        cells = {col['key']: _qa_cell(by_column[col['key']], assignments, entry['id']) for col in columns}
        qa_rows.append({**entry, 'representative_question_original': rmap[entry['representative_source_id']]['question'],
                        'cells': cells,
                        'roles': {role: _qa_role([c for c in columns if c['role'] == role], cells) for role in ROLES}})
    issue_rows = []
    for entry in issue_catalog:
        cells = {col['key']: _issue_cell(by_column[col['key']], reviews, entry['id'], assignments) for col in columns}
        issue_rows.append({**entry, 'cells': cells,
                           'roles': {role: _issue_role([c for c in columns if c['role'] == role], cells) for role in ROLES}})
    comparison = comparison_panel(canonical, analysis.get('question_set'), assignments, reviews, issue_catalog, _issue_cell, _issue_role)
    return {'schema_version': 2, 'columns': columns, 'qa_rows': qa_rows, 'issue_rows': issue_rows, 'comparison': comparison,
            'audit': {'records_reviewed': len(records), 'canonical_records': len(canonical),
                      'duplicate_records_excluded': [r['id'] for r in records if r.get('duplicate_of') is not None],
                      'eligible_issue_answers': sum(assignments[r['id']]['answer_quality'] == 'usable' for r in canonical),
                      'qa_multi_topic_records': [row['source_id'] for row in audit_assignments if len(row['topic_ids']) > 1],
                      'qa_assignments': audit_assignments, 'issue_reviews': audit_reviews,
                      'rate_unit': 'fraction_0_to_1; null_when_denominator_zero',
                      'qa_denominators': 'asked_ASINs/all_ASINs; substantive_ASINs/asked_ASINs; substantive_records/asked_records',
                      'issue_denominators': 'page_mentioned_ASINs/all_ASINs; page_mentioned_answers/reviewed_usable_deduplicated_answers',
                      'semantic_limit': '统计已审核文本，不代表真实需求频率、产品能力或独立买家数量；未提及不等于没有能力。'}}
