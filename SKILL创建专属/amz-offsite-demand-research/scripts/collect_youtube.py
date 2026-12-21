"""YouTube Data API sampling with per-attempt quota accounting."""

from collections import Counter, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

import http_client as http
from common import append_jsonl, progress
from engine_ingest import _valid

BASE = 'https://www.googleapis.com/youtube/v3/'  # check-ignore[link] YouTube 数据接口地址
COST = {'search': 100, 'videos': 1, 'commentThreads': 1, 'comments': 1}
OPTIONAL = {'comments_disabled', 'resource_missing'}


class _Client:
    def __init__(self, key, budget):
        self.key = key
        self.budget = budget
        self.units = Counter()

    @property
    def used(self):
        return sum(self.units.values())

    def get(self, endpoint, *, reserve=0, **params):
        def charge():
            cost = COST[endpoint]
            if self.used + cost + reserve > self.budget:
                raise http.FetchError('budget_limit')
            self.units[endpoint] += cost

        return http.get_list(BASE + endpoint, params, field='items', key=self.key, before_attempt=charge, retries=2)

    def pages(self, endpoint, **params):
        tokens = set()
        while True:
            page = self.get(endpoint, **params)
            yield page['items']
            token = page.get('nextPageToken')  # check-ignore[secret] 翻页参数，不是密钥
            if not token:
                return
            if not isinstance(token, str) or token in tokens:
                raise http.FetchError('pagination_stalled')
            tokens.add(token)
            params['pageToken'] = token


def _mapping(item):
    return item if isinstance(item, dict) else {}


def _search(client, plan, market, cap, *, reserve, paginate=False):
    after = datetime.now(timezone.utc) - timedelta(days=plan['window_days'])
    queries = dict.fromkeys(query.strip() for query in plan['youtube_queries'] if query.strip())
    order = {query: number for number, query in enumerate(queries, 1)}
    page_size = min(50, max(1, cap // max(1, len(queries)))) if paginate else 10
    params = dict(part='snippet', type='video', order='relevance', maxResults=page_size,
                  fields='nextPageToken,items(id/videoId)', publishedAfter=after.isoformat(timespec='seconds').replace('+00:00', 'Z'),
                  regionCode=market['regionCode'], relevanceLanguage=market['relevanceLanguage'])
    videos = {}
    reason = None if queries else 'no_queries'
    pending = deque((query, None) for query in queries if cap)
    tokens = set()
    pages = {}

    def _report(query, page_number):
        progress(f'YouTube 搜索 第 {order[query]}/{len(queries)} 个检索词第 {page_number} 页：'
                 f'已收 {len(videos)} 个视频，已用 {client.used} 单位')
    while pending:
        query, token = pending.popleft()  # check-ignore[secret] 翻页参数，不是密钥
        page_number = pages.get(query, 0) + 1
        pages[query] = page_number
        if not token:
            progress(f'YouTube 搜索 第 {order[query]}/{len(queries)} 个检索词开始，已用 {client.used} 单位')
        cursor = {'pageToken': token} if token else {}
        try:
            page = client.get('search', q=query, reserve=reserve, **params, **cursor)
        except http.FetchError as exc:
            if exc.reason != 'budget_limit' or not videos:
                raise
            reason = exc.reason
            break
        for item in page['items']:
            vid = _mapping(_mapping(item).get('id')).get('videoId')
            if _valid(vid, 'nonempty_text'):
                videos[vid] = None
                if len(videos) == cap:
                    _report(query, page_number)
                    return list(videos), reason
        _report(query, page_number)
        token = page.get('nextPageToken')  # check-ignore[secret] 翻页参数，不是密钥
        if paginate and token:
            if not isinstance(token, str) or (query, token) in tokens:
                reason = 'pagination_stalled'
            else:
                tokens.add((query, token))
                pending.append((query, token))
    return list(videos), reason


def _metadata(client, ids, part):
    total = (len(ids) + 49) // 50
    for number, start in enumerate(range(0, len(ids), 50), 1):
        batch = ids[start:start + 50]
        found = 0
        for item in client.get('videos', part=part, id=','.join(batch))['items']:
            if _mapping(item).get('id') in batch:
                found += 1
                yield item
        progress(f'YouTube 视频详情 第 {number}/{total} 批：本批取到 {found} 个视频，已用 {client.used} 单位')

def _count(value):
    if type(value) is int or isinstance(value, str) and value.isascii() and value.isdigit() and len(value) <= 20:
        return max(0, int(value))
    return 0


def _failure(reason):
    return 'quota_exceeded' if reason == 'quota_exceeded' else 'unavailable'


def probe(plan, market, thresholds, api_key):
    client = _Client(api_key, thresholds['youtube_probe_budget_units'])
    try:
        ids, reason = _search(client, plan, market, 50, reserve=1)
        counts = {row['id']: _count(_mapping(row.get('statistics')).get('commentCount'))
                  for row in _metadata(client, ids, 'statistics')}
        progress(f'YouTube 试探：已取 {len(ids)} 个视频，预估评论 {sum(counts.values())} 条，已用 {client.used} 单位')
        return dict(status='ok' if ids or not reason else _failure(reason), est_videos=len(ids),
                    est_comments=sum(counts.values()), units_used=client.used)
    except http.FetchError as exc:
        return dict(status=_failure(exc.reason), est_videos=0, est_comments=0, units_used=client.used)


def _comment(item, video, parent):
    item = _mapping(item)
    cid = item.get('id')
    sn, meta = _mapping(item.get('snippet')), video['snippet']
    stamp = sn.get('publishedAt')
    if not (_valid(cid, 'nonempty_text') and _valid(stamp, 'iso_timestamp')):
        return None
    if sn.get('parentId') and sn['parentId'] != parent:
        return None
    author = _mapping(sn.get('authorChannelId')).get('value')
    text = sn.get('textOriginal')
    if not isinstance(text, str):
        text = sn.get('textDisplay', '')
    return dict(comment_id=cid, video_id=video['id'], video_title=meta['title'], channel_title=meta['channelTitle'],
                parent_id=parent, text=text if isinstance(text, str) else '', like_count=_count(sn.get('likeCount')),
                published_at=stamp, is_video_author=bool(author and author == meta.get('channelId')))



def _video_comments(client, video, limit, number, total, collected_before):
    seen = set()
    batches = 0

    def report(label):
        nonlocal batches
        batches += 1
        progress(f'YouTube 评论 {label} 第 {batches} 批：第 {number}/{total} 个视频，本视频 {len(seen)} 条，'
                 f'累计 {collected_before + len(seen)} 条，已用 {client.used} 单位')

    def emit(items, parent=None):
        for item in items:
            if len(seen) == limit:
                return
            row = _comment(item, video, parent)
            if row and row['comment_id'] not in seen:
                seen.add(row['comment_id'])
                yield row

    if not limit:
        return
    for page in client.pages('commentThreads', part='snippet,replies', videoId=video['id'],
                             order='relevance', maxResults=min(100, limit), textFormat='plainText'):
        for thread in page:
            thread = _mapping(thread)
            snippet = _mapping(thread.get('snippet'))
            top = next(emit([snippet.get('topLevelComment')]), None)
            if not top:
                continue
            yield top
            parent = top['comment_id']
            replies = _mapping(thread.get('replies')).get('comments')
            before = len(seen)
            if isinstance(replies, list):
                yield from emit(replies, parent)
            report('主评论')
            if len(seen) < limit and _count(snippet.get('totalReplyCount')) > len(seen) - before:
                try:
                    for batch in client.pages('comments', part='snippet', parentId=parent,
                                              maxResults=min(100, limit - len(seen)), textFormat='plainText'):
                        yield from emit(batch, parent)
                        report('回复')
                        if len(seen) == limit:
                            return
                except http.FetchError as exc:
                    if exc.reason not in OPTIONAL:
                        raise
            if len(seen) == limit:
                return


def collect(plan, market, thresholds, api_key, run_dir):
    client = _Client(api_key, thresholds['youtube_collect_budget_units'])
    path = Path(run_dir) / 'raw' / 'youtube_comments.jsonl'
    rows = {}
    reason = None
    try:
        cap = thresholds['youtube_max_videos']
        ids, reason = _search(client, plan, market, cap, reserve=2, paginate=True)
        total = len(ids)
        for number, video in enumerate(_metadata(client, ids, 'snippet'), 1):
            snippet = _mapping(video.get('snippet'))
            if not all(_valid(snippet.get(k), 'nonempty_text') for k in ('title', 'channelTitle')):
                continue
            progress(f'YouTube 评论采集 第 {number}/{total} 个视频开始，已用 {client.used} 单位')
            try:
                for row in _video_comments(client, video, thresholds['youtube_max_comments_per_video'],
                                           number, total, len(rows)):
                    rows.setdefault(row['comment_id'], row)
            except http.FetchError as exc:
                if exc.reason not in OPTIONAL:
                    raise
    except http.FetchError as exc:
        reason = exc.reason
    # The offline schema has no window field; the engine assigns YouTube to full.
    append_jsonl(path, rows.values(), api_key=api_key)
    return dict(status=_failure(reason) if reason and not rows else 'ok', partial=bool(reason and rows),
                stop_reason=reason, units_used=client.used, comments=len(rows))
