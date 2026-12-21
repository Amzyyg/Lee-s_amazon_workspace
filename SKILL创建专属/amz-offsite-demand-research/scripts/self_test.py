"""Offline regression tests. Run directly from any working directory."""

import csv
import io
import json
import sys
import threading
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

import collect_reddit as reddit
import collect_youtube as youtube
import http_client as http
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

from common import (ASSETS, PROGRESS_PREFIX, UserError, load_thresholds, read_json, read_jsonl, write_json,
                    write_jsonl)
from engine import (EVIDENCE_COLUMNS, build_evidence_rows, compute_facts, diagnose, ingest_offline,
                    prepare, recompute_prep_stats)
from engine_ingest import FILES, read_raw
from engine_gate import reddit_gate
from render_one_pager import NUM_CLOSE, NUM_OPEN, render
from run import main as cli
from engine import verify

FIXTURE = ASSETS / "fixtures"


def _load_run(run, source=FIXTURE):
    run.mkdir()
    copyfile(FIXTURE / "plan.json", run / "plan.json")
    ingest_offline(run, source)
    prepare(run)
    labels = read_jsonl(FIXTURE / "labels.jsonl")
    candidate_ids = {row["id"] for row in read_jsonl(run / "candidates.jsonl")}
    labels = [label for label in labels if label["id"] in candidate_ids]
    write_jsonl(run / "labels.jsonl", labels)
    return labels


def _reject(run, labels, expected):
    write_jsonl(run / "labels.jsonl", labels)
    try:
        diagnose(run)
    except UserError:
        assert any(expected in issue["message"] for issue in read_json(run / "label_errors.json")["errors"])
    else:
        raise AssertionError(f"Invalid labels accepted: {expected}")


def _check_main(run, labels):
    facts = diagnose(run)
    rows = build_evidence_rows(run)
    stats = read_json(run / "prep_stats.json")
    assert stats == recompute_prep_stats(run)
    assert (stats["raw"], stats["deduped"], stats["noise_removed"], stats["author_replies"]) == (11, 10, 1, 1)
    assert stats["candidates"] == len(rows) == len(labels) == 8
    assert len(read_jsonl(run / "author_replies.jsonl")) == 1
    assert not any("😍" in row["original_text"] or "I filmed" in row["original_text"] for row in rows)
    assert len([row for row in rows if "FableLatch" in row["original_text"]]) == 1
    assert all(tuple(row) == EVIDENCE_COLUMNS for row in rows)
    assert all(row["published_date"] and row["collected_date"] and row["supports_facts"] for row in rows)
    counts = facts["counts"]["reddit"]
    assert counts["full"]["L1_explicit"]["threads"] == 2
    assert counts["full"]["L1_context"]["comments"] == 1
    assert counts["supplement"]["L1_explicit"]["threads"] == counts["supplement"]["L2_language"]["comments"] == 1
    assert sum(tier["comments"] for tier in facts["counts"]["youtube"]["full"].values()) == 1
    assert facts["gates"]["local_threads_total"] == 5 and facts["gates"]["mode"] == "full"
    fit = facts["themes"][0]["platforms"]["reddit"]
    assert (fit["full"]["L1_explicit"], fit["full"]["L1_context"], fit["full"]["n"], fit["full"]["N"]) == (1, 2, 2, 3)
    assert fit["supplement"]["local"] == fit["supplement"]["L2_language"] == 1
    assert fit["trend"] == "not_assessed"
    explicit, inferred = facts["brands"]
    assert explicit["explicit"]["reddit"]["full"]["L1_explicit"]["stances"]["negative"] == 1
    assert not inferred["explicit"] and inferred["inferred_video_subject"]["youtube"]["full"]["L1_context"]["threads"] == 1
    assert [scene["listing_ready"] for scene in facts["scenes"]] == [True, False]
    csv_text = io.StringIO(newline="")
    writer = csv.DictWriter(csv_text, fieldnames=EVIDENCE_COLUMNS)
    writer.writeheader()
    writer.writerows(rows)
    csv_text.seek(0)
    plan = read_json(run / "plan.json")
    assert compute_facts(list(csv.DictReader(csv_text)), facts["meta"], plan, load_thresholds()) == read_json(run / "facts.json")


def _check_errors(run, labels):
    bad = deepcopy(labels)
    bad[0]["locality_quote"] = "This sentence is not in the original text."
    _reject(run, bad, "locality_quote")
    _reject(run, [*labels, dict(labels[0], id="R-99999")], "标签编号不存在")
    _reject(run, labels[1:], "候选缺少标签")
    _reject(run, [dict(labels[0], themes=["other-theme"]), *labels[1:]], "未定义")
    downgraded = [dict(label, locality="L2_language", locality_quote="") for label in labels]
    write_jsonl(run / "labels.jsonl", downgraded)
    assert diagnose(run)["gates"]["mode"] == "quote_list"
    write_jsonl(run / "labels.jsonl", labels)
    report = read_json(run / "collect_report.json")
    report["platforms"]["youtube"].update(partial=True, stop_reason="quota_exceeded")
    write_json(run / "collect_report.json", report)
    partial = diagnose(run)
    assert partial["gates"]["local_threads_total"] == 5 and partial["meta"]["platforms"]["youtube"]["partial"]
    report["platforms"]["youtube"].update(status="quota_exceeded", partial=False)
    write_json(run / "collect_report.json", report)
    try:
        diagnose(run)
    except UserError as exc:
        assert "原档仍有数据" in str(exc)
    else:
        raise AssertionError("Non-ok platform accepted with raw rows")


def _check_missing_source(root):
    source = root / "reddit-only"
    source.mkdir()
    for name in (name for name in FILES if FILES[name] == "reddit"):
        raw = read_jsonl(FIXTURE / name)
        write_jsonl(source / name, [dict(row, author_id="SYNTHETIC-id", author_name="SYNTHETIC-name") for row in raw])
    run = root / "missing-youtube"
    _load_run(run, source)
    facts = diagnose(run)
    assert facts["meta"]["platforms"]["youtube"]["status"] == "unavailable"
    assert facts["gates"]["single_sided"]["youtube"]
    assert "youtube" not in facts["counts"]
    for entry in facts["themes"] + facts["local_terms"]:
        assert "youtube" not in entry["platforms"]
    minimal = read_json(FIXTURE / 'judgment.json')
    write_json(run / 'judgment.json', {key: minimal[key] for key in ('headline', 'leads', 'limitations')})
    page, evidence = render(run)
    html = page.read_text(encoding='utf-8')
    assert '样本不足，未出完整结论' in html and '按主题看原话' in html and 'YouTube：不可用' in html
    assert 'YouTube：0' not in html and '产品开发' not in html and '行动建议' not in html
    payload = json.loads(html.split(NUM_OPEN)[1].split(NUM_CLOSE)[0])
    assert not any(key.startswith('youtube.') for key in payload['numbers'])
    assert 'author_id' not in html and 'author_name' not in evidence.read_text(encoding='utf-8-sig')
    assert verify(run)['status'] == 'PASS'
    for artifact in run.rglob("*.json*"):
        output = artifact.read_text(encoding="utf-8")
        assert '"author_id"' not in output and '"author_name"' not in output and '"author"' not in output


def _check_trend(run):
    template = build_evidence_rows(run)[0]
    plan, facts = (read_json(run / name) for name in ("plan.json", "facts.json"))
    limits = load_thresholds()
    rows = [dict(template, evidence_id=f"R-{index + 1:05d}", thread_id=str(index), window="full",
                 published_date="2026-01-10" if index < 10 else "2026-03-10",
                 collected_date="2026-04-02", themes="fit" if index >= 10 else "durability")
            for index in range(20)]

    def trend(key, evidence):
        rebuilt = compute_facts(evidence, facts["meta"], plan, limits)
        return next(fact for fact in rebuilt["themes"] if fact["key"] == key)["platforms"]["reddit"]["trend"]

    assert trend("fit", rows) == "up"
    assert trend("durability", rows) == "down"
    assert trend("fit", [dict(row, themes="fit") for row in rows]) == "flat"
    assert trend("fit", rows[:-1] + [dict(rows[-1], window="supplement")]) == "not_assessed"
    assert trend("fit", rows[:-1] + [dict(rows[-1], thread_id=rows[-2]["thread_id"])]) == "not_assessed"


class _Captured(io.StringIO):
    """stdout/stderr capture that records flush() so progress flushing can be asserted."""

    def __init__(self):
        super().__init__()
        self.flushes = 0

    def flush(self):
        self.flushes += 1
        super().flush()


def _cli(*argv, error=None):
    out, err = _Captured(), _Captured()
    with redirect_stdout(out), redirect_stderr(err):
        code = cli(list(map(str, argv)))
    lines = err.getvalue().splitlines()
    progress_lines = [line for line in lines if line.startswith(PROGRESS_PREFIX)]
    stderr_lines = [line for line in lines if not line.startswith(PROGRESS_PREFIX)]
    assert err.flushes >= len(progress_lines), (err.flushes, progress_lines)
    if error is not None:
        assert (code != 0 and not out.getvalue() and len(stderr_lines) == 1
                and error in stderr_lines[0]), stderr_lines
    else:
        assert code == 0 and not stderr_lines, stderr_lines
    return out.getvalue(), progress_lines, stderr_lines


def _check_cli(root):
    out = root / 'cli-output'
    _cli('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', ASSETS, error='不能位于技能文件夹')
    init_args = ('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', out)
    _cli(*init_args)
    run, = out.glob('GB-mist-clip-*')
    _cli('collect', '--run', run, '--offline-input', FIXTURE, error='尚未确认')
    _cli('confirm', '--run', run, error='当地叫法')
    plan = read_json(run / 'plan.json')
    fixture = read_json(FIXTURE / 'plan.json')
    plan.update(window=fixture['window'], synonyms=fixture['synonyms'],
                themes=[dict(key=t['key'], label_zh=t['name']) for t in fixture['themes']],
                form_buckets=[dict(key='latch', label_zh='卡扣', patterns=fixture['form_bucket_patterns'])])
    write_json(run / 'plan.json', dict(plan, locality_clues={}))
    _cli('confirm', '--run', run, error='当地线索')
    write_json(run / 'plan.json', plan)
    _cli('confirm', '--run', run, '--primary', 'youtube')
    assert read_json(out / '_plans/GB-mist-clip.json')['primary'] == 'youtube'
    _cli(*init_args)
    reused, = set(out.glob('GB-mist-clip-*')) - {run}
    saved = read_json(reused / 'plan.json')
    assert saved['reused'] and not saved['confirmed'] and saved['confirmed_at'] is None
    _cli('collect', '--run', run, '--offline-input', FIXTURE)
    _cli('prepare', '--run', run)
    copyfile(FIXTURE / 'labels.jsonl', run / 'labels.jsonl')
    _cli('diagnose', '--run', run)
    copyfile(FIXTURE / 'judgment.json', run / 'judgment.json')
    _cli('render', '--run', run)
    _cli('verify', '--run', run)


def _check_gate(run):
    raw, plan, limits = read_raw(run), read_json(run / 'plan.json'), load_thresholds()
    before = reddit_gate(plan, raw, limits)
    after = reddit_gate(plan, raw, limits, include_supplement=True)
    assert before == dict(relevant_posts=4, comment_trees=1, triggered=True)
    assert after == dict(relevant_posts=5, comment_trees=2, triggered=True)


def _expect_error(func, run, fragment):
    try:
        func(run)
    except UserError as exc:
        assert fragment in str(exc), exc
    else:
        raise AssertionError(f'Expected failure: {fragment}')


def _check_render(run):
    good = read_json(FIXTURE / 'judgment.json')
    wrong_id, too_many, not_listing = (deepcopy(good) for _ in range(3))
    wrong_id['actions'][0]['basis'] = ['F-T99']
    too_many['actions'] *= 4
    not_listing['ops']['scene_cards'][1]['tier'] = 'listing'
    for value, error in ((wrong_id, '编号'), (too_many, '最多'), (not_listing, 'L1_explicit'),
                         (dict(good, headline='9/41'), '比例'), (dict(good, headline='大约 23 %'), '百分比')):
        write_json(run / 'judgment.json', value)
        _expect_error(render, run, error)
    write_json(run / 'judgment.json', dict(good, headline=good['headline'] + ' <img onerror=alert(1)>'))
    html, evidence = render(run)
    text = html.read_text(encoding='utf-8')
    assert '讨论量不代表亚马逊需求' in text and '产品开发' in text and '运营' in text and '双源' in text
    assert '<img' not in text and '&lt;img' in text
    assert evidence.read_bytes().startswith(b'\xef\xbb\xbf')
    _check_gate(run)


def _check_verify(run):
    assert verify(run)['status'] == 'PASS'
    csv_path, = run.glob('*.csv')
    original = csv_path.read_bytes()
    assert b'Mist clip fit test' in original
    csv_path.write_bytes(original.replace(b'Mist clip fit test', b'Tampered clip fit test', 1))
    _expect_error(verify, run, '原文')
    assert read_json(run / 'verify_report.json')['status'] == 'FAIL'
    csv_path.write_bytes(original)
    html, = run.glob('*.html')
    original = html.read_text(encoding='utf-8')
    before, _, tail = original.partition(NUM_OPEN)
    block, _, after = tail.partition(NUM_CLOSE)
    payload = json.loads(block)
    payload['numbers']['reddit.relevant_threads'] += 1
    html.write_text(before + NUM_OPEN + json.dumps(payload) + NUM_CLOSE + after, encoding='utf-8')
    _expect_error(verify, run, '内嵌数字')
    assert read_json(run / 'verify_report.json')['status'] == 'FAIL'
    html.write_text(original, encoding='utf-8')
    assert verify(run)['status'] == 'PASS'
    report = read_json(run / 'collect_report.json')
    partial = deepcopy(report)
    partial['platforms']['youtube'].update(partial=True, stop_reason='quota_exceeded')
    write_json(run / 'collect_report.json', partial)
    _expect_error(verify, run, '平台状态')
    diagnose(run)
    html, _ = render(run)
    assert '部分数据（额度用尽）' in html.read_text(encoding='utf-8')
    assert verify(run)['status'] == 'PASS'
    write_json(run / 'collect_report.json', report)
    diagnose(run)
    render(run)


NOW = 1775001600
FAKE_KEY = 'synthetic-youtube-key-for-offline-tests'
FILE_KEY = 'synthetic-env-file-key-for-offline-tests'
ONLINE_PLAN = dict(synonyms=['mist clip', 'vent latch', 'MC'], subreddits=['r/DIYUK'],
                   youtube_queries=['mist clip', 'vent latch', 'greenhouse latch'], window_days=90)

def _silent_progress(*_args):
    """Drop collector progress: these checks call collectors in-process, not through the CLI."""



class _Clock:
    """Fake monotonic clock; recorded sleeps and request latency advance it."""

    def __init__(self):
        self.now = 0.0
        self.waits = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.waits.append(seconds)
        self.now += seconds


def _fake(route, key=FAKE_KEY, clock=None):
    def transport(request, timeout):
        url = urlsplit(request.full_url)
        assert 0 < timeout <= 30 and key not in request.full_url
        if url.hostname == 'www.googleapis.com':  # check-ignore[link] 测试用接口主机名
            assert request.get_header('X-goog-api-key') == key
        else:
            assert url.hostname == 'arctic-shift.photon-reddit.com'
            assert not request.has_header('X-goog-api-key')
            if clock is not None:
                # Only Reddit requests advance the fake clock, so the Reddit budget stays exact
                # even while YouTube requests run in the other thread.
                clock.now += 1
        params = {name: values[0] for name, values in parse_qs(url.query).items()}
        return json.dumps(route(url.path, params)).encode('utf-8')
    return patch.object(http, '_transport', transport)


def _http_error(code, reason='', retry_after='3'):
    body = dict(error=dict(message=FAKE_KEY, errors=[dict(reason=reason)]))
    return HTTPError('https://example.invalid/?key=' + FAKE_KEY, code, FAKE_KEY,  # check-ignore[link] 测试用假地址
                     {'Retry-After': retry_after}, io.BytesIO(json.dumps(body).encode()))


def _reddit_post(pid, age, title='Mist clip for a greenhouse', body=''):
    return dict(id=pid, title=title, selftext=body, created_utc=NOW - age, author='discard-me')


def _reddit_tree(pid):
    return dict(data=[dict(kind='t1', data=dict(id=pid + '-comment', created_utc=NOW - 1,
                                               body='The mist clip jams in London', author='discard-me'))])


def _check_reddit_collectors(root, clock):
    plan, limits = dict(ONLINE_PLAN, synonyms=['mist clip']), load_thresholds()
    queries, calls = plan['synonyms'], []
    posts = [_reddit_post(f'p{i}', 10 + i) for i in range(100)]
    after = NOW - 90 * 86400

    def bounds(args):
        assert int(args['after']) == after and int(args['before']) > after

    def pages(path, args):
        if path.endswith('/tree'):  # check-ignore[path] 接口路径片段，不是本机路径
            return _reddit_tree(args['link_id'])
        assert args['subreddit'] == 'diyuk' and args['limit'] == '100'
        bounds(args)
        calls.append(args)
        if len(calls) == 1:
            raise _http_error(429)
        if 'selftext' in args:
            return dict(data=[posts[0]])
        if args['before'] == str(NOW + 1):
            return dict(data=posts)
        assert args['before'] == str(NOW - 110)
        return dict(data=[posts[-1], _reddit_post('older', 150)])

    sample = root / 'reddit-pages'
    with _fake(pages, clock=clock):
        result = reddit.collect(plan, dict(limits, comment_tree_max_posts=1), sample, 'full', 90, queries)
    assert result == dict(status='ok', partial=False, stop_reason=None, posts=101, comments=1)
    assert clock.waits == [10] and len(calls) == 4
    raw = read_raw(sample)
    assert len({row['id'] for row in raw['reddit_posts.jsonl']}) == 101
    assert all('author' not in row for rows in raw.values() for row in rows)

    for after_data in (False, True):
        def fail(path, args):
            if path.endswith('/posts/search'):  # check-ignore[path] 接口路径片段，不是本机路径
                bounds(args)
            if after_data and 'title' in args:
                return dict(data=posts[:1])
            raise _http_error(422 if after_data else 503)

        sample = root / f'reddit-fail-{after_data}'
        clock.waits.clear()
        with _fake(fail, clock=clock):
            result = reddit.collect(plan, limits, sample, 'full', 90, queries)
        assert result == dict(status='ok' if after_data else 'unavailable', partial=after_data,
                              stop_reason='upstream_unavailable', posts=int(after_data), comments=0)
        assert clock.waits == [10, 20, 40]

    def throttled(path, args):
        raise _http_error(429)

    clock.waits.clear()
    with _fake(throttled, clock=clock):
        result = reddit.collect(plan, limits, root / 'reddit-throttle', 'full', 90, queries, http.Budget(25))
    assert result == dict(status='unavailable', partial=False, stop_reason='deadline_exceeded',
                          posts=0, comments=0)
    assert clock.waits == [10]

    def long_wait(path, args):
        raise _http_error(429, retry_after='3600')

    clock.waits.clear()
    with _fake(long_wait, clock=clock):
        result = reddit.collect(plan, limits, root / 'reddit-long-wait', 'full', 90, queries, http.Budget(600))
    assert result == dict(status='unavailable', partial=False, stop_reason='deadline_exceeded',
                          posts=0, comments=0)
    assert clock.waits == []

    def half_fail(path, args):
        if 'selftext' in args:
            raise _http_error(422)
        bounds(args)
        return dict(data=posts[:2])

    partial_dir = root / 'reddit-partial'
    clock.waits.clear()
    with _fake(half_fail, clock=clock):
        result = reddit.collect(plan, dict(limits, comment_tree_max_posts=1), partial_dir, 'full', 90, queries,
                                http.Budget(11))
    assert result == dict(status='ok', partial=True, stop_reason='deadline_exceeded', posts=2, comments=0)
    assert len(read_raw(partial_dir)['reddit_posts.jsonl']) == 2

    def never(path, args):
        raise AssertionError('No request may start after the shared deadline expires')

    with _fake(never):
        result = reddit.collect(plan, limits, root / 'reddit-spent', 'supplement', 365, queries, http.Budget(0))
    assert result == dict(status='unavailable', partial=False, stop_reason='deadline_exceeded',
                          posts=0, comments=0)

    def probe_rows(path, args):
        assert args['limit'] == '20'
        bounds(args)
        return dict(data=[_reddit_post('body', 1, 'Garden repair', 'Mist Clip'),
                          _reddit_post('nonmatch', 1, 'Unrelated'), _reddit_post('old', 366 * 86400)])

    clock.waits.clear()
    with _fake(probe_rows, clock=clock):
        assert reddit.probe(plan, limits) == dict(status='ok', est_relevant_threads=1, sample_titles=['Garden repair'])
    assert clock.waits == []

def _yt_comment(cid, owner, parent=None):
    return dict(id=cid, snippet=dict(authorChannelId={'value': owner}, authorDisplayName='discard-me',
                                     parentId=parent, textOriginal='The vent latch sticks in London',
                                     likeCount=3, publishedAt='2026-03-30T10:00:00Z'))


def _youtube_route(path, args, *, fail=None):
    endpoint = path.rsplit('/', 1)[-1]
    if fail == endpoint:
        raise _http_error(403, 'dailyLimitExceeded' if fail == 'search' else 'quotaExceeded')
    if endpoint == 'search':
        assert args['regionCode'] == 'GB' and args['relevanceLanguage'] == 'en'
        assert args['publishedAfter'].endswith('Z')
        return dict(items=[dict(id=dict(videoId='video1'))])
    if endpoint == 'videos':
        assert args['id'] == 'video1'
        return dict(items=[dict(id='video1', statistics=dict(commentCount='12'),
                                snippet=dict(title='Mist clip fixes', channelTitle='Workshop', channelId='owner'))])
    if endpoint == 'commentThreads':
        assert args['videoId'] == 'video1'
        assert 'pageToken' not in args
        return dict(items=[dict(snippet=dict(topLevelComment=_yt_comment('top', 'viewer'), totalReplyCount=2),
                                replies=dict(comments=[_yt_comment('inline', 'owner', 'top')]))])
    assert endpoint == 'comments' and args['parentId'] == 'top'
    if 'pageToken' not in args:
        return dict(items=[_yt_comment('inline', 'owner', 'top')], nextPageToken='replies2')
    assert args['pageToken'] == 'replies2'
    return dict(items=[_yt_comment('reply', 'viewer', 'top')])


def _check_youtube_collectors(root):
    limits, market = load_thresholds(), read_json(ASSETS / 'markets' / 'GB.json')
    plan = dict(ONLINE_PLAN, youtube_queries=['mist clip'])
    with _fake(_youtube_route):
        assert youtube.probe(ONLINE_PLAN, market, limits, FAKE_KEY) == dict(
            status='ok', est_videos=1, est_comments=12, units_used=201)
        complete = root / 'youtube-complete'
        assert youtube.collect(plan, market, limits, FAKE_KEY, complete) == dict(
            status='ok', partial=False, stop_reason=None, units_used=104, comments=3)
        raw = read_raw(complete)['youtube_comments.jsonl']
        assert [(row['comment_id'], row['is_video_author'], row['parent_id']) for row in raw] == [
            ('top', False, None), ('inline', True, 'top'), ('reply', False, 'top')]
        fields = read_json(ASSETS / 'offline-input-schema.json')['files']['youtube_comments.jsonl']['fields']
        assert all(row.keys() == fields.keys() for row in raw)
        capped = youtube.collect(plan, market, dict(limits, youtube_max_comments_per_video=2), FAKE_KEY, root / 'yt-cap')
        assert capped['comments'] == 2 and capped['units_used'] == 102 and not capped['partial']
        budgeted = youtube.collect(plan, market, dict(limits, youtube_collect_budget_units=102), FAKE_KEY, root / 'yt-budget')
        assert budgeted == dict(status='ok', partial=True, stop_reason='budget_limit', units_used=102, comments=2)

    for endpoint, status, units, comments in [('search', 'quota_exceeded', 100, 0), ('comments', 'ok', 103, 2)]:
        with _fake(lambda path, args: _youtube_route(path, args, fail=endpoint)):
            sample = root / f'youtube-quota-{endpoint}'
            assert youtube.collect(plan, market, limits, FAKE_KEY, sample) == dict(
                status=status, partial=bool(comments), stop_reason='quota_exceeded', units_used=units, comments=comments)
            if endpoint == 'search':
                assert youtube.probe(plan, market, limits, FAKE_KEY)['status'] == 'quota_exceeded'
                try:
                    http.get_list(youtube.BASE + 'search', {}, field='items', key=FAKE_KEY)
                except http.FetchError as exc:
                    assert exc.reason == 'quota_exceeded' and FAKE_KEY not in str(exc) and exc.__suppress_context__
                else:
                    raise AssertionError('Expected sanitized quota error')

    def retry_search(path, args):
        if path.endswith('/search') and not waits:  # check-ignore[path] 接口路径片段，不是本机路径
            raise _http_error(429)
        return _youtube_route(path, args)

    waits = []
    with _fake(retry_search), patch.object(http, 'sleep', waits.append):
        assert youtube.probe(plan, market, limits, FAKE_KEY)['units_used'] == 201 and waits == [10]


def _check_online_cli(root, clock):
    full = _reddit_post('current', 10)
    old = _reddit_post('supplemented', 200 * 86400)

    def route(path, args):
        if path.endswith('/posts/search'):  # check-ignore[path] 接口路径片段，不是本机路径
            assert int(args['before']) > int(args['after'])
            return dict(data=[post for post in (full, old) if post['created_utc'] >= int(args['after'])])
        if path.endswith('/comments/tree'):  # check-ignore[path] 接口路径片段，不是本机路径
            assert f'{PROGRESS_PREFIX}Reddit 全量 查询 1/6 开始' in sys.stderr.getvalue()
            return _reddit_tree(args['link_id'])
        return _youtube_route(path, args)

    def call(*argv, error=None):
        streams = _cli(*argv, error=error)
        out_text, progress_lines, stderr_lines = streams
        for text in [out_text, *progress_lines, *stderr_lines]:
            assert 'discard-me' not in text, text
            assert FAKE_KEY not in text and FILE_KEY not in text, text
        if argv[0] in ('probe', 'collect') and error is None:
            assert out_text.count('用时') == 1 and out_text.strip().endswith('秒'), out_text
        return streams

    def prepare_plan(run):
        plan = read_json(run / 'plan.json')
        plan.update(ONLINE_PLAN, form_buckets=[dict(key='latch', label_zh='卡扣', patterns=['latch'])],
                    themes=[dict(key='fit', label_zh='适配')])
        write_json(run / 'plan.json', plan)

    out = root / 'online'
    out.mkdir()
    (out / '.env').write_text(f'YOUTUBE_API_KEY={FILE_KEY}\n', encoding='utf-8')
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': FAKE_KEY}):
        assert '环境变量' in call('doctor', '--out-root', out)[0]
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', out)
        run, = out.glob('GB-mist-clip-*')
        prepare_plan(run)
        with _fake(route, clock=clock):
            call('probe', '--run', run)
            probe = read_json(run / 'probe.json')
            assert probe['reddit']['est_relevant_threads'] == 1 and probe['youtube']['units_used'] == 201
            call('confirm', '--run', run)
            _, collect_progress, _ = call('collect', '--run', run)
    report = read_json(run / 'collect_report.json')
    assert report['gate'] == dict(before=dict(relevant_posts=1, comment_trees=1, triggered=True),
                                  after=dict(relevant_posts=2, comment_trees=2, triggered=True))
    assert all(state['status'] == 'ok' and not state['partial'] for state in report['platforms'].values())
    raw = read_raw(run)
    for name in ('reddit_posts.jsonl', 'reddit_comments.jsonl'):
        assert [row['window'] for row in raw[name]] == ['full', 'supplement']
    assert len(raw['youtube_comments.jsonl']) == 3
    assert any('Reddit 全量 查询 1/6 开始' in line for line in collect_progress)
    assert any('Reddit 全量 查询 1/6 第 1 页' in line for line in collect_progress)
    assert any('YouTube' in line and '单位' in line for line in collect_progress)
    call('prepare', '--run', run)

    alt = root / 'online-file'
    alt.mkdir()
    (alt / '.env').write_text(f'YOUTUBE_API_KEY={FILE_KEY}\n', encoding='utf-8')
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': ''}):
        assert '输出目录的 .env' in call('doctor', '--out-root', alt)[0]
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', alt)
        alt_run, = alt.glob('GB-mist-clip-*')
        prepare_plan(alt_run)
        with _fake(route, key=FILE_KEY, clock=clock):
            call('probe', '--run', alt_run)
            assert read_json(alt_run / 'probe.json')['youtube']['est_comments'] == 12
            call('confirm', '--run', alt_run)
            call('collect', '--run', alt_run)
        assert read_json(alt_run / 'collect_report.json')['platforms']['youtube']['status'] == 'ok'

    bare = root / 'online-no-key'
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': ''}):
        assert '未设置' in call('doctor', '--out-root', bare)[0]
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', bare)
        bare_run, = bare.glob('GB-mist-clip-*')
        prepare_plan(bare_run)
        with _fake(route, clock=clock):
            call('probe', '--run', bare_run)
            assert read_json(bare_run / 'probe.json')['youtube']['status'] == 'no_key'
            call('confirm', '--run', bare_run)
            call('collect', '--run', bare_run)
        assert read_json(bare_run / 'collect_report.json')['platforms']['youtube']['status'] == 'no_key'

    new = _reddit_post('second', 20)
    waited, supplement_requests = [], []

    def expire_route(path, args):
        if path.endswith('/posts/search'):  # check-ignore[path] 接口路径片段，不是本机路径
            if int(args['after']) == NOW - 365 * 86400:
                supplement_requests.append(args)
                raise _http_error(429, retry_after='60')
            if not waited:
                waited.append(args)
                raise _http_error(429, retry_after='560')
            return dict(data=[full, new])
        if path.endswith('/comments/tree'):  # check-ignore[path] 接口路径片段，不是本机路径
            return _reddit_tree(args['link_id'])
        return _youtube_route(path, args)

    expire = root / 'online-expire'
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': FAKE_KEY}):
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', expire)
        expire_run, = expire.glob('GB-mist-clip-*')
        prepare_plan(expire_run)
        call('confirm', '--run', expire_run)
        with _fake(expire_route, clock=clock):
            expire_out, expire_progress, _ = call('collect', '--run', expire_run)
    expire_report = read_json(expire_run / 'collect_report.json')
    assert expire_report['platforms']['reddit'] == dict(status='ok', partial=True,
                                                        stop_reason='deadline_exceeded')
    assert expire_report['platforms']['youtube'] == dict(status='ok', partial=False, stop_reason=None)
    assert '部分数据：Reddit 接口限流，10 分钟内没抓完，已保留抓到的部分' in expire_out
    assert any('等待 560 秒' in line and '第 1 次重试' in line for line in expire_progress)
    assert len(supplement_requests) == 1 and 60 not in clock.waits

    def dead_route(path, args):
        if path.endswith('/posts/search'):  # check-ignore[path] 接口路径片段，不是本机路径
            raise _http_error(429, retry_after='3600')
        if path.endswith('/comments/tree'):  # check-ignore[path] 接口路径片段，不是本机路径
            return _reddit_tree(args['link_id'])
        return _youtube_route(path, args, fail='search')

    dead = root / 'online-dead'
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': FAKE_KEY}):
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', dead)
        dead_run, = dead.glob('GB-mist-clip-*')
        prepare_plan(dead_run)
        call('confirm', '--run', dead_run)
        with _fake(dead_route, clock=clock):
            call('collect', '--run', dead_run, error='reddit：不可用（Reddit 接口限流，10 分钟内没抓完）')

    reddit_arrived, youtube_arrived = threading.Event(), threading.Event()

    def lockstep_route(path, args):
        reddit = path.endswith('/posts/search') or path.endswith('/comments/tree')  # check-ignore[path] 接口路径片段，不是本机路径
        mine, theirs = (reddit_arrived, youtube_arrived) if reddit else (youtube_arrived, reddit_arrived)
        mine.set()
        if not theirs.wait(5):
            raise AssertionError('另一个平台 5 秒内没有发出请求，两个平台没有同时跑')
        return route(path, args)

    pair = root / 'online-pair'
    with patch.dict('os.environ', {'YOUTUBE_API_KEY': FAKE_KEY}):
        call('init', '--country', 'GB', '--product', 'Mist Clip', '--out-root', pair)
        pair_run, = pair.glob('GB-mist-clip-*')
        prepare_plan(pair_run)
        with _fake(lockstep_route, clock=clock):
            call('probe', '--run', pair_run)
            probe = read_json(pair_run / 'probe.json')
            assert probe['reddit']['est_relevant_threads'] == 1 and probe['youtube']['est_comments'] == 12
            call('confirm', '--run', pair_run)
            reddit_arrived.clear()
            youtube_arrived.clear()
            call('collect', '--run', pair_run)
        pair_report = read_json(pair_run / 'collect_report.json')
        assert all(state['status'] == 'ok' and not state['partial']
                   for state in pair_report['platforms'].values())
        assert read_raw(pair_run)['youtube_comments.jsonl'] == read_raw(run)['youtube_comments.jsonl']


def _check_online(root):
    clock = _Clock()
    with patch('socket.socket', side_effect=AssertionError('Network is forbidden in self-tests')), \
            patch.object(reddit, 'time', return_value=NOW), patch.object(http, 'sleep', clock.sleep), \
            patch.object(http, 'monotonic', clock):
        with patch.object(reddit, 'progress', _silent_progress), \
                patch.object(youtube, 'progress', _silent_progress), \
                patch.object(http, 'progress', _silent_progress):
            _check_reddit_collectors(root, clock)
            _check_youtube_collectors(root)
        _check_online_cli(root, clock)
    for sentinel in (FAKE_KEY, FILE_KEY):
        assert all(sentinel.encode() not in path.read_bytes()
                   for path in root.rglob('*') if path.is_file() and path.name != '.env')


RENDER_CHECKS = [_check_render]
VERIFY_CHECKS = [_check_verify]


def main():
    with TemporaryDirectory() as temp:
        root = Path(temp)
        _check_cli(root)
        _check_online(root)
        run = root / "good"
        labels = _load_run(run)
        _check_main(run, labels)
        _check_trend(run)
        for check in (*RENDER_CHECKS, *VERIFY_CHECKS):
            check(run)
        _check_errors(run, labels)
        _check_missing_source(root)
        assert prepare(run, 3)["dropped"] == 5
        assert recompute_prep_stats(run) == read_json(run / "prep_stats.json")
        assert len({(row["platform"], row["thread_id"]) for row in read_jsonl(run / "candidates.jsonl")}) == 3
    print("ALL SELF-TESTS PASSED")


if __name__ == "__main__":
    main()
