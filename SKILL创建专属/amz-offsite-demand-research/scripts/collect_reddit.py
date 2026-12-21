"""Bounded Arctic Shift post searches and comment trees."""

from collections import deque
from pathlib import Path
from time import time

import http_client as http
from common import append_jsonl, progress, read_jsonl
from engine_ingest import _valid
from engine_prepare import COMMENTS, POSTS, _keyword_filter, _post_text

BASE = 'https://arctic-shift.photon-reddit.com/api/'  # check-ignore[link] Reddit 公共档案接口地址
PACING_SECONDS = 1.0
PROBE_BUDGET_SECONDS = 120
COLLECT_BUDGET_SECONDS = 600
PHASE_ZH = {'full': '全量', 'supplement': '补充'}


def _get(endpoint, budget, **params):
    return http.get_list(BASE + endpoint, params, field='data', retry_422=True, budget=budget,
                         min_interval=PACING_SECONDS)['data']


def _searches(plan, days, queries, limit):
    end = int(time()) + 1
    start = end - 1 - days * 86400
    subs = dict.fromkeys(sub.strip().lstrip('/').lower().removeprefix('r/').strip() for sub in plan['subreddits'])
    ordered = [dict(subreddit=sub, sort='desc', limit=limit, after=start, before=end, **{field: query})
               for query in dict.fromkeys(q.strip() for q in queries if q.strip())
               for sub in subs if sub for field in ('title', 'selftext')]
    return deque(enumerate(ordered, 1))


def _post(item, sub, window):
    if not isinstance(item, dict):
        return None
    pid, title, stamp = (item.get(k) for k in ('id', 'title', 'created_utc'))
    if isinstance(pid, str):
        pid = pid.removeprefix('t3_')
    if not (_valid(pid, 'nonempty_text') and _valid(title, 'nonempty_text') and _valid(stamp, 'utc_timestamp')):
        return None
    body = item.get('selftext')
    community = item.get('subreddit')
    return dict(id=pid, subreddit=community if _valid(community, 'nonempty_text') else sub,
                created_utc=stamp, title=title, selftext=body if isinstance(body, str) else '',
                score=_integer(item, 'score'), num_comments=_integer(item, 'num_comments'), window=window)


def _integer(item, key):
    value = item.get(key)
    return value if type(value) is int else 0


def probe(plan, thresholds):
    matches = _keyword_filter({'synonyms': plan['synonyms']})
    searches = _searches(plan, plan['window_days'], plan['synonyms'], 20)
    total = len(searches)
    budget = http.Budget(PROBE_BUDGET_SECONDS)
    found = {}
    try:
        for index, query in list(searches)[:min(12, thresholds['reddit_max_pages'])]:
            progress(f'Reddit 试探 查询 {index}/{total} 开始')
            for item in _get('posts/search', budget, **query):
                post = _post(item, query['subreddit'], 'full')
                if post and query['after'] <= post['created_utc'] < query['before'] and matches(_post_text(post)):
                    found.setdefault(post['id'], post['title'])
            progress(f'Reddit 试探 查询 {index}/{total} 累计相关帖子 {len(found)}')
    except http.FetchError:
        return dict(status='unavailable', est_relevant_threads=0, sample_titles=[])
    return dict(status='ok' if searches else 'unavailable', est_relevant_threads=len(found),
                sample_titles=list(found.values())[:5])


def _comments(nodes, post, window):
    stack = list(reversed(nodes))
    while stack:
        item = stack.pop()
        if isinstance(item, list):
            stack.extend(reversed(item))
        elif isinstance(item, dict) and item.get('kind', item.get('type')) != 'more':
            stack.extend(item[k] for k in ('replies', 'children', 'data') if isinstance(item.get(k), (dict, list)))
            cid, stamp, body = (item.get(k) for k in ('id', 'created_utc', 'body'))
            if isinstance(cid, str):
                cid = cid.removeprefix('t1_')
            if _valid(cid, 'nonempty_text') and _valid(stamp, 'utc_timestamp') and isinstance(body, str):
                parent = item.get('parent_id')
                yield dict(id=cid, post_id=post['id'], subreddit=post['subreddit'],
                           parent_id=parent if _valid(parent, 'nullable_id') else None,
                           created_utc=stamp, body=body, score=_integer(item, 'score'), window=window)


def _archived(path):
    return read_jsonl(path) if path.exists() else []


def collect(plan, thresholds, run_dir, window, days, queries, budget=None):
    searches = _searches(plan, days, queries, 100)
    total = len(searches)
    budget = budget or http.Budget(COLLECT_BUDGET_SECONDS)
    phase = PHASE_ZH[window]
    matches = _keyword_filter(plan)
    post_file, comment_file = (Path(run_dir) / 'raw' / name for name in (POSTS, COMMENTS))
    seen_posts = {row['id'] for row in _archived(post_file)}
    old_comments = _archived(comment_file)
    seen_comments = {row['id'] for row in old_comments}
    old_trees = {row['post_id'].removeprefix('t3_') for row in old_comments}
    posts, comments, candidates, pages = {}, {}, {}, {}
    reason = None if searches else 'no_queries'
    end = searches[0][1]['before'] if searches else 0
    try:
        for _ in range(thresholds['reddit_max_pages']):
            if not searches:
                break
            index, query = searches.popleft()
            pages[index] = pages.get(index, 0) + 1
            progress(f'Reddit {phase} 查询 {index}/{total} 开始')
            page = _get('posts/search', budget, **query)
            if not page:
                # Arctic Shift can briefly return an empty page before recovering.
                for delay in (2, 4):
                    http.sleep(delay)
                    page = _get('posts/search', budget, **query)
                    if page:
                        break
            valid = [post for item in page if (post := _post(item, query['subreddit'], window))]
            for post in valid:
                if query['after'] <= post['created_utc'] < end:
                    if post['id'] not in seen_posts:
                        posts.setdefault(post['id'], post)
                    if post['id'] not in old_trees and matches(_post_text(post)):
                        candidates.setdefault(post['id'], post)
            if len(page) >= query['limit']:
                before = min((int(row['created_utc']) - 1 for row in valid), default=query['before'])
                if before >= query['before']:
                    raise http.FetchError('pagination_stalled')
                if before > query['after']:
                    searches.append((index, dict(query, before=before)))
            progress(f'Reddit {phase} 查询 {index}/{total} 第 {pages[index]} 页 累计帖子 {len(posts)} '
                     f'累计评论 {len(comments)}')
        if searches:
            reason = 'page_limit'
        targets = list(candidates.values())[:thresholds['comment_tree_max_posts']]
        for done, post in enumerate(targets, 1):
            try:
                tree = _get('comments/tree', budget, link_id='t3_' + post['id'])
            except http.FetchError as exc:
                reason = exc.reason
                continue
            for row in _comments(tree, post, window):
                if row['id'] not in seen_comments:
                    comments.setdefault(row['id'], row)
            progress(f'Reddit {phase} 评论 {done}/{len(targets)} 累计帖子 {len(posts)} 累计评论 {len(comments)}')
    except http.FetchError as exc:
        reason = exc.reason
    append_jsonl(post_file, posts.values())
    append_jsonl(comment_file, comments.values())
    has_rows = bool(posts or comments)
    return dict(status='unavailable' if reason and not has_rows else 'ok', partial=bool(reason and has_rows),
                stop_reason=reason, posts=len(posts), comments=len(comments))
