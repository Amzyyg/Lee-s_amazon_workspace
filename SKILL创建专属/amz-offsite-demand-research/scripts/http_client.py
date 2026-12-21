"""Bounded JSON GETs. Tests replace the transport and clock, not the collectors."""

import json
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from common import progress

TIMEOUT = 30
DEADLINE = 'deadline_exceeded'
_last_start = None


class FetchError(Exception):
    def __init__(self, reason):
        self.reason = reason
        super().__init__('采集已停止，请检查来源状态或采集额度')


class Budget:
    """Caller-owned monotonic deadline shared by every request of one collection."""

    def __init__(self, seconds):
        self.deadline = monotonic() + seconds

    def remaining(self):
        return self.deadline - monotonic()

class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


_opener = build_opener(_NoRedirect())


def _transport(request, timeout):
    with _opener.open(request, timeout=timeout) as response:
        return response.read(16 * 1024 * 1024 + 1)


def _retry_after(headers):
    value = headers.get('Retry-After', '') if headers else ''
    try:
        seconds = int(value) if value.isascii() and value.isdigit() else (
            parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()
        return max(0, seconds)
    except (ValueError, TypeError, OverflowError):
        return 0


def _reasons(obj):
    error = obj.get('error') if isinstance(obj, dict) else None
    if not isinstance(error, dict):
        return set()
    reasons = {str(error.get('status', ''))}
    for key in ('errors', 'details'):
        if isinstance(error.get(key), list):
            reasons.update(str(row.get('reason', '')) for row in error[key] if isinstance(row, dict))
    return reasons


def get_list(url, params, *, field, key=None, before_attempt=None, retries=3, retry_422=False,
             budget=None, min_interval=0):
    global _last_start
    headers = {'Accept': 'application/json', 'User-Agent': 'amz-offsite-demand-research/1.0'}
    if key:
        headers['X-Goog-Api-Key'] = key
    request = Request(url + '?' + urlencode(params), headers=headers)
    for attempt in range(retries + 1):
        if budget is not None and budget.remaining() <= 0:
            raise FetchError(DEADLINE)
        if min_interval and _last_start is not None:
            pause = _last_start + min_interval - monotonic()
            if pause > 0:
                if budget is not None and pause > budget.remaining():
                    raise FetchError(DEADLINE)
                sleep(pause)
        if min_interval:
            _last_start = monotonic()
        if before_attempt:
            before_attempt()
        timeout = TIMEOUT if budget is None else min(TIMEOUT, budget.remaining())
        if timeout <= 0:
            raise FetchError(DEADLINE)
        delay = min(10 * 2 ** attempt, 60)
        try:
            body = _transport(request, timeout)
            if len(body) > 16 * 1024 * 1024:
                raise FetchError('response_size_limit')
            obj = json.loads(body)
            if isinstance(obj, dict) and 'error' not in obj and isinstance(obj.get(field), list):
                return obj
            reason = 'invalid_response'
        except HTTPError as exc:
            with exc:
                code = exc.code
                delay = max(delay, _retry_after(exc.headers))
                try:
                    reasons = _reasons(json.loads(exc.read(65536)))
                except (ValueError, OSError, HTTPException):
                    reasons = set()
            if reasons & {'quotaExceeded', 'dailyLimitExceeded', 'dailyLimitExceededUnreg',
                          'QUOTA_EXCEEDED', 'DAILY_LIMIT_EXCEEDED', 'RESOURCE_EXHAUSTED'}:
                raise FetchError('quota_exceeded') from None
            if 'commentsDisabled' in reasons:
                raise FetchError('comments_disabled') from None
            if code == 404:
                raise FetchError('resource_missing') from None
            if code == 429 or reasons & {'rateLimitExceeded', 'userRateLimitExceeded'}:
                reason = 'rate_limited'
            elif 500 <= code < 600 or code == 422 and retry_422:
                reason = 'upstream_unavailable'
            else:
                raise FetchError('request_rejected') from None
        except (URLError, OSError, HTTPException):
            reason = 'network_unavailable'
        except ValueError:
            reason = 'invalid_response'
        if attempt >= retries:
            raise FetchError(reason) from None
        remaining = None if budget is None else budget.remaining()
        if remaining is not None and delay > remaining:
            raise FetchError(DEADLINE) from None
        progress(f'接口重试等待 {delay:g} 秒，第 {attempt + 1} 次重试')
        sleep(delay)
