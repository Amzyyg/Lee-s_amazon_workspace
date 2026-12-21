"""Verify delivered evidence and HTML against the recorded offline inputs."""

import csv
import json
import re

from common import UserError, guard_output_path, load_thresholds, read_json, read_jsonl, reject_key, write_json
from engine_ingest import read_collect_report, read_raw
from engine_prepare import _prepare
from engine_rows import EVIDENCE_COLUMNS, _attach_facts, evidence_rows
from render_one_pager import NUM_CLOSE, NUM_OPEN, Page, output_paths, valid_url, validate_judgment


def _check_privacy(run):
    def inspect(value):
        if isinstance(value, dict):
            for field, item in value.items():
                name = re.sub(r'[^a-z0-9]', '', field.lower())
                if (name.startswith('author') and name != 'authorreplies') or name in {
                    'username', 'userid', 'displayname', 'channelid', 'uploader', 'uploaderid', 'isvideoauthorid',
                }:
                    raise UserError('输出中含有作者字段，请清理后重新生成')
                inspect(item)
        elif isinstance(value, list):
            for item in value:
                inspect(item)
        elif isinstance(value, str):
            reject_key(value)

    for path in run.rglob('*'):
        if path.is_symlink():
            raise UserError('运行文件夹中含有符号链接，请移除后重新核对')
        if not path.is_file() or path.suffix.lower() not in ('.json', '.jsonl', '.csv', '.html', '.txt', '.log', '.md'):
            continue
        text = path.read_text(encoding='utf-8-sig')
        reject_key(text)
        if path.suffix == '.json':
            inspect(json.loads(text))
        elif path.suffix == '.jsonl':
            for line in text.split('\n'):
                if line.strip():
                    inspect(json.loads(line))


def _csv_rows(path):
    with path.open('rb') as binary:
        if binary.read(3) != b'\xef\xbb\xbf':
            raise UserError('证据表缺少 UTF-8 BOM，请重新运行 render')
    with path.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream, strict=True)
        if reader.fieldnames != list(EVIDENCE_COLUMNS):
            raise UserError('证据表列不符合数据约定，请重新运行 render')
        rows = list(reader)
    if any(None in row or None in row.values() for row in rows):
        raise UserError('证据表行格式不合法，请重新运行 render')
    return rows


def _verify(run):
    from engine import compute_facts, recompute_prep_stats

    _check_privacy(run)
    plan, saved, judgment = (read_json(run / name) for name in ('plan.json', 'facts.json', 'judgment.json'))
    html_path, csv_path = output_paths(run, plan)
    rows = _csv_rows(csv_path)
    if any(not valid_url(row) for row in rows):
        raise UserError('证据表含有格式不正确的来源链接，请检查原档')
    evidence = {row['evidence_id']: row for row in rows}
    if len(rows) != len(evidence):
        raise UserError('证据表编号重复，请重新运行 render')
    raw = read_raw(run)
    report = read_collect_report(run, raw)
    limits = load_thresholds()
    prep = recompute_prep_stats(run)
    candidates, _, _ = _prepare(raw, plan, prep.get('max_candidates', limits['max_candidates']))
    original = {row['id']: row['text'] for row in candidates}
    if any(eid not in original or original[eid] != row['original_text'] for eid, row in evidence.items()):
        raise UserError('证据编号或证据表原文与抓取原档不一致，请重新运行 prepare、diagnose 和 render')
    meta = dict(saved['meta'], country=plan['country'], product=plan['product'],
                primary=plan.get('primary', plan.get('primary_platform')), window=plan.get('window'),
                platforms=report['platforms'], gate=report.get('gate'), prep_stats=prep)
    rebuilt = compute_facts(rows, meta, plan, limits)
    labels = {row['id']: row for row in read_jsonl(run / 'labels.jsonl')}
    projections = _attach_facts(evidence_rows(candidates, labels, report), rebuilt)
    if rows != projections:
        raise UserError('证据表与原档、标签或事实依据不一致，请重新运行 diagnose 和 render')
    validate_judgment(judgment, rebuilt, evidence)
    html = html_path.read_text(encoding='utf-8')
    before, marker, tail = html.partition(NUM_OPEN)
    block, close, after = tail.partition(NUM_CLOSE)
    if not marker or not close or NUM_OPEN in after or NUM_CLOSE in after or NUM_CLOSE in before:
        raise UserError('页面数字区块缺失或重复，请重新运行 render')
    embedded = json.loads(block)
    if not isinstance(embedded, dict) or embedded.get('platforms') != report['platforms']:
        raise UserError('页面平台状态与采集报告不一致，请重新运行 diagnose 和 render')
    page = Page(plan, rebuilt, rows, judgment)
    expected = page.html()
    if embedded != page.values:
        raise UserError('页面内嵌数字与证据表或原档重算结果不一致，请重新运行 diagnose 和 render')
    if html != expected:
        raise UserError('页面显示内容与重算结果不一致，请重新运行 render')


def verify(run_dir):
    run = guard_output_path(run_dir)
    try:
        _verify(run)
    except (UserError, OSError, ValueError, TypeError, KeyError, AttributeError, csv.Error) as exc:
        reason = str(exc) if isinstance(exc, UserError) else '核对所需文件缺失或格式不合法，请检查运行文件夹'
        report = {'status': 'FAIL', 'reasons': [reason]}
        write_json(run / 'verify_report.json', report)
        raise UserError(f'核对未通过：{reason}；详情见 verify_report.json') from exc
    report = {'status': 'PASS', 'reasons': []}
    write_json(run / 'verify_report.json', report)
    return report
