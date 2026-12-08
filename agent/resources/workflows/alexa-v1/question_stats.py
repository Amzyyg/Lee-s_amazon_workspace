"""Offline preparation and auditable ASIN-coverage statistics. Python standard library only."""
import argparse
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

ASIN_KEYS = ('ASIN', 'asin')
QUESTION_KEYS = ('问题', 'question', 'q')
RECORD_KEYS = ('records', 'data', 'items', 'results', 'questions')


def clean(value):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', value)).strip()


def normalize_question(value):
    return clean(value).casefold().rstrip(' ?!.。？！').strip()


def load_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def write_json(path, obj):
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open('x', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write('\n')


def pick(row, explicit, aliases):
    if explicit:
        return row.get(explicit)
    keys = [k for k in aliases if k in row]
    if len(keys) > 1 and any(row[k] != row[keys[0]] for k in keys[1:]):
        raise ValueError(f'Conflicting fields {keys}; specify an explicit field key')
    return row[keys[0]] if keys else None


def get_records(data, key=None):
    if key:
        if not isinstance(data, dict) or not isinstance(data.get(key), list):
            raise ValueError(f'Records key {key!r} must point to an array')
        return data[key]
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        found = [k for k in RECORD_KEYS if isinstance(data.get(k), list)]
        if len(found) == 1:
            return data[found[0]]
    raise ValueError('Expected a root array or one unambiguous records array; use --records-key')


def prepare(paths, records_key=None, asin_key=None, question_key=None):
    sources, invalid, valid, questions, dedup = [], [], [], [], []
    by_wording, seen = {}, set()
    scopes = {field: set() for field in ('site', 'category', 'batch_id')}
    raw_count = 0
    for file_no, path in enumerate(paths, 1):
        p = Path(path).resolve()
        data_bytes = p.read_bytes()
        records = get_records(json.loads(data_bytes.decode('utf-8-sig')), records_key)
        sources.append({'file_id': f'F{file_no}', 'path': str(p),
                        'sha256': hashlib.sha256(data_bytes).hexdigest(), 'raw_rows': len(records)})
        for i, record in enumerate(records, 1):
            raw_count += 1
            loc = {'row_id': f'F{file_no}:{i}', 'file_id': f'F{file_no}', 'index': i}
            if not isinstance(record, dict):
                invalid.append({**loc, 'reason': 'record_not_object', 'record': record})
                continue
            asin = pick(record, asin_key, ASIN_KEYS)
            q = pick(record, question_key, QUESTION_KEYS)
            asin = clean(asin).upper() if isinstance(asin, str) else ''
            if not re.fullmatch(r'[A-Z0-9]{10}', asin):
                invalid.append({**loc, 'reason': 'missing_or_invalid_asin', 'record': record})
                continue
            if not isinstance(q, str) or not normalize_question(q):
                invalid.append({**loc, 'reason': 'empty_or_non_string_question', 'record': record})
                continue
            for field in scopes:
                value = record.get(field)
                if value is not None:
                    if not isinstance(value, str) or not value.strip():
                        raise ValueError('Scope metadata must be nonempty text')
                    scopes[field].add(value.strip())
                    if len(scopes[field]) > 1:
                        raise ValueError('Mixed known site/category/batch; prepare each scope separately')
            normalized = normalize_question(q)
            if normalized not in by_wording:
                qid = f'Q{len(questions)+1:04d}'
                entry = {'id': qid, 'original': q, 'normalized': normalized,
                         'asins': [], 'source_rows': [], 'original_variants': []}
                by_wording[normalized] = entry
                questions.append(entry)
            entry = by_wording[normalized]
            if asin not in entry['asins']:
                entry['asins'].append(asin)
            if q not in entry['original_variants']:
                entry['original_variants'].append(q)
            entry['source_rows'].append(loc['row_id'])
            row = {**loc, 'ordinal': raw_count, 'asin': asin, 'question_id': entry['id'],
                   'original': q, 'source_sequence': record.get('序号')}
            valid.append(row)
            key = (asin, normalized)
            if key not in seen:
                seen.add(key)
                dedup.append(row)
    summary = {'raw_rows': raw_count, 'valid_rows': len(valid), 'invalid_rows': len(invalid),
               'deduplicated_rows': len(dedup), 'duplicate_rows': len(valid)-len(dedup),
               'unique_wordings': len(questions), 'asin_count': len({r['asin'] for r in valid})}
    return {'schema_version': 1, 'sources': sources, 'scope': {k: next(iter(v)) if v else None for k,v in scopes.items()}, 'summary': summary,
            'questions': questions, 'valid_rows': valid, 'deduplicated_rows': dedup, 'invalid_rows': invalid}


def require_text(obj, key):
    value = obj.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'Expected nonempty text for {key}')
    return value.strip()


def validate_prepared(prepared):
    if not isinstance(prepared, dict):
        raise ValueError('Prepared data must be an object')
    if prepared.get('schema_version') != 1:
        raise ValueError('Unsupported prepared schema')
    for key in ('valid_rows', 'deduplicated_rows', 'questions', 'invalid_rows', 'sources'):
        if not isinstance(prepared.get(key), list) or any(not isinstance(x, dict) for x in prepared[key]):
            raise ValueError(f'Prepared {key} must be an array of objects')
    if not isinstance(prepared.get('summary'), dict):
        raise ValueError('Prepared summary must be an object')
    valid, dedup, qs = prepared['valid_rows'], prepared['deduplicated_rows'], prepared['questions']
    qmap = {q['id']: q for q in qs}
    if len(qmap) != len(qs):
        raise ValueError('Duplicate question IDs in prepared data')
    if len({r['row_id'] for r in valid}) != len(valid):
        raise ValueError('Duplicate source row IDs')
    seen, expected = set(), []
    for row in valid:
        qid = row['question_id']
        if qid not in qmap or not re.fullmatch(r'[A-Z0-9]{10}', row['asin']):
            raise ValueError('Invalid row/question relationship')
        if normalize_question(row['original']) != qmap[qid]['normalized']:
            raise ValueError('Question text does not match question index')
        key = (row['asin'], qid)
        if key not in seen:
            expected.append(row)
            seen.add(key)
    if expected != dedup:
        raise ValueError('Deduplicated rows do not match valid rows')
    for qid, q in qmap.items():
        rows = [r for r in valid if r['question_id'] == qid]
        if not rows or q['source_rows'] != [r['row_id'] for r in rows] or set(q['asins']) != {r['asin'] for r in rows}:
            raise ValueError('Question source index is inconsistent')
    s = prepared['summary']
    expected_summary = {'raw_rows': len(valid)+len(prepared['invalid_rows']), 'valid_rows': len(valid),
                        'invalid_rows': len(prepared['invalid_rows']), 'deduplicated_rows': len(dedup),
                        'duplicate_rows': len(valid)-len(dedup), 'unique_wordings': len(qs),
                        'asin_count': len({r['asin'] for r in valid})}
    if s != expected_summary or s['raw_rows'] != sum(x['raw_rows'] for x in prepared['sources']):
        raise ValueError('Prepared counts are inconsistent')
    return qmap


def aggregate(prepared, decisions):
    qmap = validate_prepared(prepared)
    if not isinstance(decisions, dict) or not isinstance(decisions.get('clusters'), list) or not isinstance(decisions.get('exclusions'), list):
        raise ValueError('decisions must contain clusters and exclusions arrays')
    assigned, cluster_ids, clusters = set(), set(), []
    all_asins = {r['asin'] for r in prepared['valid_rows']}
    n = len(all_asins)

    def assign(qid):
        if not isinstance(qid, str) or qid not in qmap:
            raise ValueError(f'Unknown question ID: {qid!r}')
        if qid in assigned:
            raise ValueError(f'Duplicate assignment: {qid}')
        assigned.add(qid)

    for c in decisions['clusters']:
        if not isinstance(c, dict):
            raise ValueError('Cluster must be an object')
        cid = require_text(c, 'id')
        if cid in cluster_ids:
            raise ValueError(f'Duplicate cluster ID: {cid}')
        cluster_ids.add(cid)
        title = require_text(c, 'title_zh')
        question = require_text(c, 'question_zh')
        rationale = require_text(c, 'rationale')
        members = c.get('question_ids')
        if not isinstance(members, list) or not members:
            raise ValueError(f'Cluster {cid} has no member IDs')
        for qid in members:
            assign(qid)
        selected = set(members)
        representative = require_text(c, 'representative_question_id')
        if representative not in selected:
            raise ValueError(f'Representative {representative} is not a member of cluster {cid}')
        original = qmap[representative]['original']
        exact_sources = [r for r in prepared['valid_rows']
                         if r['question_id'] == representative and r['original'] == original]
        if not exact_sources:
            raise ValueError(f'Representative {representative} has no verbatim source text')
        rows = [r for r in prepared['valid_rows'] if r['question_id'] in selected]
        unique_rows = [r for r in prepared['deduplicated_rows'] if r['question_id'] in selected]
        asins = sorted({r['asin'] for r in rows})
        clusters.append({'id': cid, 'title_zh': title, 'question_zh': question, 'rationale': rationale,
                         'question_ids': members, 'asin_count': len(asins), 'asins': asins,
                         'question_original': original, 'original_question_id': representative,
                         'original_source_rows': [r['row_id'] for r in exact_sources],
                         'coverage_percent': round(len(asins)/n*100, 1) if n else 0,
                         'raw_rows': len(rows), 'deduplicated_rows': len(unique_rows),
                         'first_ordinal': min(r['ordinal'] for r in rows),
                         'evidence': [{'question_id': qid, 'original': qmap[qid]['original'],
                                       'asins': qmap[qid]['asins'], 'source_rows': qmap[qid]['source_rows']}
                                      for qid in members]})
    for e in decisions['exclusions']:
        if not isinstance(e, dict):
            raise ValueError('Exclusion must be an object')
        assign(require_text(e, 'question_id'))
        require_text(e, 'reason')
    missing = set(qmap)-assigned
    if missing:
        raise ValueError(f'Unassigned question IDs: {sorted(missing)}')
    clusters.sort(key=lambda c: (-c['asin_count'], c['first_ordinal'], c['id']))
    for i, c in enumerate(clusters):
        c['rank'] = i+1 if i == 0 or c['asin_count'] != clusters[i-1]['asin_count'] else clusters[i-1]['rank']
    top = clusters[:5]
    ties = [c for c in clusters[5:] if c['asin_count'] == top[-1]['asin_count']] if len(top) == 5 else []
    included_asins = {a for c in clusters for a in c['asins']}
    excluded_ids = {e['question_id'] for e in decisions['exclusions']}
    excluded_rows = [r for r in prepared['deduplicated_rows'] if r['question_id'] in excluded_ids]
    if sum(c['deduplicated_rows'] for c in clusters)+len(excluded_rows) != prepared['summary']['deduplicated_rows']:
        raise ValueError('Classification partition counts do not reconcile')
    return {'schema_version': 1, 'scope_note': decisions.get('scope_note', ''), 'scope': prepared.get('scope', {}), 'sources': prepared['sources'],
            'summary': {**prepared['summary'], 'intent_count': len(clusters),
                        'excluded_wordings': len(excluded_ids), 'excluded_deduplicated_rows': len(excluded_rows),
                        'asins_with_only_excluded_questions': sorted(all_asins-included_asins)},
            'ranking_rule': 'distinct ASIN count DESC; ties have equal rank; display by first source occurrence',
            'denominator_rule': 'all distinct valid ASINs in this prepared analysis group',
            'top5': top, 'cutoff_ties_not_shown': ties, 'all_clusters': clusters,
            'top5_original_questions': [c['question_original'] for c in top],
            'top5_zh_questions': [c['question_zh'] for c in top],
            'exclusions': decisions['exclusions'], 'invalid_rows': prepared['invalid_rows'],
            'checks': {'counts_reconciled': True, 'all_questions_accounted_for': True,
                       'unique_primary_assignment': True, 'semantic_correctness': 'requires AI/human review'},
            'limitation': 'Sampled page-question coverage, not consumer query volume, real usage, or Alexa algorithm weights.'}


def save_result(path, result):
    target = Path(path)
    exports = {}
    if 'top5_original_questions' in result:
        exports = {target.with_name('top5-original.txt'): result['top5_original_questions'],
                   target.with_name('top5-zh.txt'): result['top5_zh_questions']}
    outputs = [target, *exports]
    if len(set(outputs)) != len(outputs) or any(p.exists() for p in outputs):
        raise ValueError('Output paths conflict or already exist')
    write_json(target, result)
    for output, questions in exports.items():
        with output.open('x', encoding='utf-8', newline='\n') as f:
            f.write('\n'.join(questions) + ('\n' if questions else ''))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('prepare')
    p.add_argument('--input', action='append', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--records-key')
    p.add_argument('--asin-key')
    p.add_argument('--question-key')
    a = sub.add_parser('aggregate')
    a.add_argument('--prepared', required=True)
    a.add_argument('--decisions', required=True)
    a.add_argument('--out', required=True)
    args = parser.parse_args()
    if args.command == 'prepare':
        result = prepare(args.input, args.records_key, args.asin_key, args.question_key)
        validate_prepared(result)
    else:
        result = aggregate(load_json(args.prepared), load_json(args.decisions))
    save_result(args.out, result)
    print(json.dumps({'output': str(Path(args.out).resolve()), 'summary': result['summary']}, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError) as error:
        print(f'ERROR: {error}', file=sys.stderr)
        sys.exit(2)
