"""Local question-set validation and matched-panel accounting; no network."""
import json
import re

META_FIELDS = ('question_set_id', 'question_set_version', 'question_id', 'question_kind',
               'site', 'category', 'batch_id', 'context_mode')
SCOPE_FIELDS = ('site', 'category', 'batch_id', 'context_mode')


def record_identity(record):
    return tuple(record.get(k) for k in ('role', 'asin', 'question', 'answer') + META_FIELDS)


def _text(value):
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def validate_question_set(plan, selection=None):
    if not isinstance(plan, dict) or plan.get('schema_version') != 1 or plan.get('status') != 'frozen':
        raise ValueError('题集必须是明确确认的 frozen 版本。')
    for field in ('question_set_id', 'question_set_version') + SCOPE_FIELDS:
        if not _text(plan.get(field)):
            raise ValueError('题集身份、范围或上下文缺失。')
    cohort = plan.get('expected_asins')
    if not isinstance(cohort, dict) or set(cohort) != {'market', 'own'}:
        raise ValueError('题集需指定市场与自身样本。')
    for role in ('market', 'own'):
        values = cohort[role]
        if not isinstance(values, list) or not values or any(not isinstance(a, str) or not re.fullmatch('[A-Z0-9]{10}', a) for a in values) or len(set(values)) != len(values):
            raise ValueError('题集样本 ASIN 无效或重复。')
    if set(cohort['market']) & set(cohort['own']):
        raise ValueError('严格对照不能把自身同时列为竞品。')
    questions = plan.get('questions')
    if not isinstance(questions, list) or not questions:
        raise ValueError('题集缺少问题。')
    mapped = {}
    for q in questions:
        if not isinstance(q, dict) or not _text(q.get('question_id')) or q['question_id'] in mapped:
            raise ValueError('题目 ID 缺失或重复。')
        if q.get('question_kind') not in ('common', 'supplementary') or not _text(q.get('collection_question')) or not _text(q.get('conditions')):
            raise ValueError('题目类型、采集题或适用条件缺失。')
        if q.get('origin') not in ('top5', 'core', 'additional'):
            raise ValueError('题目来源类型无效。')
        if q['origin'] == 'top5':
            if not _text(q.get('source_question')) or not _text(q.get('source_cluster_id')):
                raise ValueError('Top5题必须保留原文及来源类ID。')
            if q['source_question'] != q['collection_question'] and not _text(q.get('rewrite_note')):
                raise ValueError('改写采集题必须说明，不能冒充原文。')
        elif q.get('source_question') is not None:
            raise ValueError('新拟核心题或追加题不得伪装为采集原文。')
        mapped[q['question_id']] = q
    if not any(q['question_kind'] == 'common' for q in questions):
        raise ValueError('题集至少需一条共同基础题。')
    if selection is not None:
        if not isinstance(selection, dict) or not isinstance(selection.get('top5'), list):
            raise ValueError('选题结果无效。')
        selected = {c['id']: c['question_original'] for c in selection['top5']}
        actual = [q for q in questions if q['origin'] == 'top5']
        if set(q['source_cluster_id'] for q in actual) != set(selected) or len(actual) != len(selected):
            raise ValueError('题集没有逐项保留本次Top5来源；合并时仍须保留映射。')
        if any(q['source_question'] != selected[q['source_cluster_id']] for q in actual):
            raise ValueError('原题与本次选题结果不一致。')
    return mapped


def comparison_panel(records, plan, assignments, reviews, issues, cell_fn, role_fn):
    result = {'available': False, 'reasons': [], 'columns': [], 'issue_rows': [], 'source_ids': [],
              'meaning': '相同题集下的回答呈现对照，不是商品性能、因果或消费者需求评分。'}
    if plan is None:
        result['reasons'] = ['未提供冻结题集；仅作全部问答探索，不声明严格可比。']
        return result
    if isinstance(plan, dict) and plan.get('status') == 'draft':
        result['reasons'] = ['题集尚未确认冻结；只做全部问答探索。']
        return result
    try:
        questions = validate_question_set(plan)
    except ValueError:
        result['reasons'] = ['采集文字已冻结，但题集身份、范围或市场/自身样本未满足严格对照约定；保留冻结原件，仅作全部问答探索。']
        return result
    if plan['context_mode'] != 'fresh-question':
        result['reasons'] = ['本地严格对照只支持逐题独立上下文；连续对话需单独核对前序，不自动认证。']
        return result
    common = {qid: q for qid, q in questions.items() if q['question_kind'] == 'common'}
    expected = {(role, asin, qid) for role in ('market', 'own') for asin in plan['expected_asins'][role] for qid in common}
    groups = {key: [] for key in expected}
    rejected = []
    for r in records:
        if r.get('question_kind') == 'supplementary':
            continue
        key = (r['role'], r['asin'], r.get('question_id'))
        identity = all(r.get(f) == plan[f] for f in ('question_set_id', 'question_set_version') + SCOPE_FIELDS)
        if key not in groups or not identity or r.get('question_kind') != 'common' or r['question'] != common[key[2]]['collection_question']:
            rejected.append(r['id']); continue
        groups[key].append(r)
    missing = sum(not rows for rows in groups.values())
    ambiguous = sum(len(rows) > 1 for rows in groups.values())
    unusable = sum(assignments[r['id']]['answer_quality'] != 'usable' for rows in groups.values() for r in rows)
    if rejected: result['reasons'].append('存在未标记或与题集身份/原题不匹配的记录，未静默忽略。')
    if missing: result['reasons'].append('共同题存在缺采集单元：' + str(missing))
    if ambiguous: result['reasons'].append('同单元存在不同回答或重试结果，需明确选定批次：' + str(ambiguous))
    if unusable: result['reasons'].append('共同题存在空、报错、截断或不可用回答：' + str(unusable))
    result['excluded_or_unmatched_source_ids'] = rejected
    if result['reasons']:
        return result
    selected = [groups[key][0] for key in sorted(groups)]
    columns = [{'key': role + ':' + asin, 'role': role, 'asin': asin}
               for role in ('market', 'own') for asin in plan['expected_asins'][role]]
    for issue in issues:
        cells = {c['key']: cell_fn([r for r in selected if r['role'] == c['role'] and r['asin'] == c['asin']], reviews, issue['id'], assignments) for c in columns}
        result['issue_rows'].append({**issue, 'cells': cells,
            'roles': {role: role_fn([c for c in columns if c['role'] == role], cells) for role in ('market', 'own')}})
    result.update(available=True, columns=columns, source_ids=[r['id'] for r in selected], common_question_count=len(common))
    return result


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    from insight import contains_sensitive
    parser = argparse.ArgumentParser(description='Validate a frozen question set against exact Top5 source text; no collection.')
    parser.add_argument('--question-set', required=True)
    parser.add_argument('--selection', required=True)
    args = parser.parse_args()
    try:
        plan = json.loads(Path(args.question_set).read_text(encoding='utf-8-sig'))
        selection = json.loads(Path(args.selection).read_text(encoding='utf-8-sig'))
        if contains_sensitive(plan): raise ValueError('题集含疑似敏感内容。')
        validate_question_set(plan, selection)
        print(json.dumps({'valid': True, 'collection_started': False, 'semantic_approval': 'not-certified'}))
    except (OSError, ValueError, KeyError, TypeError):
        raise SystemExit('题集校验失败；检查格式、来源、范围和改写说明。未回显原文。')
