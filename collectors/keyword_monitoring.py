"""Daily fixed ASIN x keyword monitoring. Qinglong owns all provider calls and raw/core writes."""
import json
import re
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib import error as urlerror, parse as urlparse, request as urlrequest

from market_traffic import decode_mcp_response, extract_payload, PlanError, mark_credential_invalid

CHINA = timezone(timedelta(hours=8))
TOOLS = {'xydc': 'get_asin_keyword_rank_trends', 'sorftime-legacy': 'product_ranking_trend_by_keyword'}
POSITIONS = ('or', 'sp', 'sb', 'sbv', 'oor', 'sor')


class ProviderFailure(Exception):
    pass


def window(day):
    return day - timedelta(days=4), day


def source_window(provider, day):
    if provider not in TOOLS:
        raise RuntimeError('INVALID_PROVIDER')
    return window(day) if provider == 'xydc' else (None, None)


def arguments(provider, site, asin, keyword, day):
    start, end = window(day)
    if provider == 'xydc':
        return {'country': site, 'asin': asin, 'keyword': keyword,
                'start_date': start.isoformat(), 'end_date': end.isoformat()}
    return {'amz_site': 'GB' if site == 'UK' else site, 'asin': asin, 'keyword': keyword, 'page': 1}


def positive(value):
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ProviderFailure('INVALID_RANK')
    return value if value > 0 else None


def parse_xydc(data, site, asin, keyword, day):
    if not isinstance(data, dict) or not isinstance(data.get('status'), int):
        raise ProviderFailure('INVALID_XYDC_RESPONSE')
    content = data.get('data')
    if data['status'] >= 400 or not isinstance(content, dict) or content.get('error') is True:
        raise ProviderFailure('XYDC_BUSINESS_ERROR')
    if (content.get('country'), content.get('asin'), content.get('searchTerm')) != (site, asin, keyword):
        raise ProviderFailure('SCOPE_MISMATCH')
    trends = content.get('trends')
    if not isinstance(trends, list):
        raise ProviderFailure('INVALID_TRENDS')
    start, end = window(day)
    points = []
    seen = set()
    for item in trends:
        if not isinstance(item, dict) or not isinstance(item.get('displayPositions'), list):
            raise ProviderFailure('INVALID_TREND')
        try:
            source_date = date.fromisoformat(item['date'])
        except (KeyError, TypeError, ValueError):
            raise ProviderFailure('INVALID_SOURCE_DATE') from None
        if not start <= source_date <= end:
            continue
        for rank in item['displayPositions']:
            if not isinstance(rank, dict) or rank.get('displayPosition') not in POSITIONS:
                raise ProviderFailure('INVALID_POSITION')
            kind = rank['displayPosition']
            if (source_date, kind) in seen:
                raise ProviderFailure('DUPLICATE_POSITION')
            seen.add((source_date, kind))
            points.append({'date': source_date, 'kind': kind, 'total': positive(rank.get('totalRank')),
                           'page': positive(rank.get('page')), 'index': positive(rank.get('pageRank')), 'time': None})
    return points


SORFTIME_POSITIONS = {
    'organic': 'or', '自然位': 'or', '自然曝光': 'or', 'sp': 'sp', 'sp广告': 'sp',
    'sponsored products': 'sp', 'sb': 'sb', '品牌广告': 'sb', 'sponsored brands': 'sb',
    'sbv': 'sbv', '视频广告': 'sbv', 'sponsored brands video': 'sbv', 'video ad': 'sbv',
    'sp ad': 'sp', 'brand ad': 'sb', 'organic position': 'or',
}


def parse_sorftime(data, day):
    # Official excerpt exposes a record or record list, not a daily aggregate. Do not relabel old records as today.
    if isinstance(data, dict) and 'doc' in data and 'data' in data:
        data = data['data']
    if isinstance(data, dict) and 'time' in data:
        data = [data]
    if not isinstance(data, list):
        raise ProviderFailure('INVALID_SORFTIME_RESPONSE')
    points = {}
    for row in data:
        if not isinstance(row, dict):
            raise ProviderFailure('INVALID_SORFTIME_RECORD')
        try:
            moment = datetime.strptime(row['time'], '%Y-%m-%d %H:%M')
        except (KeyError, TypeError, ValueError):
            raise ProviderFailure('INVALID_SOURCE_TIME') from None
        kind = SORFTIME_POSITIONS.get(str(row.get('position_name', '')).strip().lower())
        if kind is None and str(row.get('position_type', '')).lower() in ('organic', '自然曝光'):
            kind = 'or'
        if kind is None:
            raise ProviderFailure('UNKNOWN_SORFTIME_POSITION')
        page = re.fullmatch(r'(?:Page\s*|第\s*)?(\d+)(?:\s*页)?', str(row.get('page', '')).strip(), re.I)
        index = re.fullmatch(r'Pos\s*(\d+)\s*/\s*\d+', str(row.get('position', '')).strip(), re.I)
        if page is None or index is None:
            raise ProviderFailure('INVALID_SORFTIME_POSITION')
        if moment.date() > day:
            continue
        point = {'date': moment.date(), 'kind': kind, 'total': None,
                 'page': positive(int(page[1])), 'index': positive(int(index[1])), 'time': row['time']}
        key = (point['date'], kind)
        if key not in points or point['time'] > points[key]['time']:
            points[key] = point
    return list(points.values())


def parse_business(provider, payload, site, asin, keyword, day):
    try:
        result = payload.get('result') if isinstance(payload, dict) else None
        if not isinstance(result, dict) or 'error' in payload or result.get('isError'):
            raise ProviderFailure('MCP_TOOL_ERROR')
        content = result.get('content')
        # Observed Sorftime empty-result response; arbitrary text and MCP errors are still failures.
        if (provider == 'sorftime-legacy' and not result.get('structuredContent')
                and isinstance(content, list) and len(content) == 1 and isinstance(content[0], dict)
                and content[0].get('type') == 'text' and content[0].get('text', '').strip() == 'No relevant data.'):
            return [], []
        data = extract_payload(payload)
        points = parse_xydc(data, site, asin, keyword, day) if provider == 'xydc' else parse_sorftime(data, day)
        return data, points
    except (PlanError, TypeError, ValueError, AttributeError) as exc:
        raise ProviderFailure('INVALID_PROVIDER_RESPONSE') from exc


def parse_pairs(value):
    """enabled_pairs arrives as a JSON array (psycopg decodes jsonb) or as its text form."""
    if value is None:
        return []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            raise RuntimeError('INVALID_ENABLED_PAIRS') from None
    if not isinstance(value, list):
        raise RuntimeError('INVALID_ENABLED_PAIRS')
    pairs = []
    for item in value:
        if not isinstance(item, dict) or not isinstance(item.get('asin'), str) or not isinstance(item.get('keyword'), str):
            raise RuntimeError('INVALID_ENABLED_PAIRS')
        pairs.append((item['asin'], item['keyword']))
    return pairs


def selected_pairs(asins, keywords, enabled_pairs):
    """The enabled pairs that still exist in both saved lists, in list order.

    A combination missing from enabled_pairs is off, so a newly added ASIN or keyword is never collected
    implicitly. Matching uses the API normalization: ASIN uppercase, keyword trimmed and case-insensitive.
    """
    canonical_asin = {asin: asin for asin in asins}
    canonical_keyword = {}
    for keyword in keywords:
        canonical_keyword.setdefault(keyword.casefold(), keyword)
    chosen = set()
    for asin, keyword in parse_pairs(enabled_pairs):
        wanted_asin = canonical_asin.get(asin.strip().upper())
        wanted_keyword = canonical_keyword.get(keyword.strip().casefold())
        if wanted_asin is not None and wanted_keyword is not None:
            chosen.add((wanted_asin, wanted_keyword))
    return [(asin, keyword) for asin in asins for keyword in keywords if (asin, keyword) in chosen]

class Client:
    def __init__(self, provider, secret):
        self.provider, self.secret = provider, secret
        self.session = None
        self.protocol = None
        self.ready = provider != 'xydc'
        self.last_text = None

    def post(self, body):
        self.last_text = None
        endpoint = 'https://mcp.xydc.com/mcp' if self.provider == 'xydc' else 'https://mcp.sorftime.com?key=' + urlparse.quote(self.secret, safe='')
        headers = {'Content-Type': 'application/json',
                   # Both supported providers were observed requiring BOTH media types: a missing text/event-stream is
                   # answered with HTTP 406 (Sorftime) even when the body would have been JSON. The same real decoder
                   # below accepts either reply shape, so one Accept header is sent for both providers.
                   'Accept': 'application/json, text/event-stream',
                   'User-Agent': 'yfn-keyword-monitoring/1.0'}
        if self.provider == 'xydc':
            headers['Authorization'] = 'Bearer ' + self.secret
        if self.session:
            headers['Mcp-Session-Id'] = self.session
        if self.protocol:
            headers['MCP-Protocol-Version'] = self.protocol
        req = urlrequest.Request(endpoint, data=json.dumps(body).encode(), headers=headers, method='POST')
        failure = None
        try:
            with urlrequest.urlopen(req, timeout=45) as resp:
                status, text = resp.status, resp.read().decode('utf-8', 'replace')
                self.session = resp.headers.get('Mcp-Session-Id') or self.session
        except urlerror.HTTPError as exc:
            status, text = exc.code, exc.read().decode('utf-8', 'replace')
            exc.close()
            failure = 'CREDENTIAL_REJECTED' if status in (401, 403) else 'HTTP_ERROR'
        except (urlerror.URLError, TimeoutError, OSError):
            return None, None, 'NETWORK_ERROR'
        for value in (self.secret, urlparse.quote(self.secret, safe=''),
                      json.dumps(self.secret, ensure_ascii=True)[1:-1], json.dumps(self.secret, ensure_ascii=False)[1:-1]):
            text = text.replace(value, '[REDACTED]')
        self.last_text = text
        if 'id' not in body and 200 <= status < 300:
            return status, None, failure
        payload, decode_error = decode_mcp_response(text, body.get('id'))
        return status, payload, failure or decode_error

    def call(self, args):
        if not self.ready:
            status, payload, failure = self.post({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
                'protocolVersion': '2024-11-05', 'capabilities': {}, 'clientInfo': {'name': 'yfn-keyword-monitoring', 'version': '1.0'}}})
            if failure or not isinstance(payload, dict) or not isinstance(payload.get('result'), dict):
                return status, payload, failure or 'MCP_INITIALIZE_FAILED', False
            self.protocol = payload['result'].get('protocolVersion')
            status, payload, failure = self.post({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
            if failure:
                return status, payload, failure, False
            self.ready = True
        status, payload, failure = self.post({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call',
                                            'params': {'name': TOOLS[self.provider], 'arguments': args}})
        return status, payload, failure, True


def record_raw(conn, request, number, provider, asin, keyword, args, start, end, status, began, payload, failure, response_text=None):
    conn.execute('INSERT INTO raw.keyword_rank_response(request_id,attempt_no,project_id,site_code,asin,keyword,provider_id,interface_id,request_arguments,window_from,window_to,http_status,started_at,received_at,payload,error_code,response_text) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s,%s,%s,now(),%s::jsonb,%s,%s)',
                 (request, number, start['project'], start['site'], asin, keyword, provider, provider + ':' + TOOLS[provider],
                  json.dumps(args), start['date'], end, status, began, json.dumps(payload) if payload is not None else None, failure, response_text))
    response_id = conn.execute("SELECT currval(pg_get_serial_sequence('raw.keyword_rank_response','response_id'))").fetchone()[0]
    conn.commit()  # Raw survives parse/standardization failures.
    return response_id


def record_usage(conn, request, scope, number, provider, day, key_id, sent, data, failure, empty):
    quantity, state = (0, 'notCharged') if not sent else (None, 'unknown')
    if sent and provider == 'xydc' and isinstance(data, dict):
        cost = data.get('cost_credits')
        if isinstance(cost, int) and not isinstance(cost, bool) and cost >= 0:
            quantity, state = cost, 'confirmed'
    if sent and not failure and quantity is None:
        quantity, state = 1, 'estimated'
    outcome = 'notSent' if not sent else 'failed' if failure else 'empty' if empty else 'succeeded'
    conn.execute('INSERT INTO ops.usage_ledger(request_id,project_id,site_code,provider_id,interface_id,attempt_no,business_date,sent_at,outcome,error_code,unit,quantity,charge_state,credential_key_id,notes) VALUES (%s,%s,%s,%s,%s,%s,%s,now(),%s,%s,%s,%s,%s,%s,%s)',
                 (request, scope['project'], scope['site'], provider, provider + ':' + TOOLS[provider], number, day,
                  outcome, failure, 'credits' if provider == 'xydc' else 'callConsumption', quantity, state, key_id,
                  ['keywordMonitoring', 'rollingFiveDays' if provider == 'xydc' else 'latest20Observations']))
    conn.commit()


def collect_provider(conn, clients, request, scope, asin, keyword, day, number, provider, guard=None):
    start, end = source_window(provider, day)
    if guard is not None and not guard():
        return number, None, True
    number += 1
    row = conn.execute("SELECT credential_id, secret FROM ops.service_credential WHERE provider_id=%s AND state='active' AND removed_at IS NULL ORDER BY priority,created_at LIMIT 1", (provider,)).fetchone()
    args = arguments(provider, scope['site'], asin, keyword, day)
    status, payload, failure, sent = None, None, 'CREDENTIALS_MISSING', False
    key_id, secret = row if row else (None, None)
    began = datetime.now(CHINA)
    if row:
        client = clients.setdefault((provider, secret), Client(provider, secret))
        status, payload, failure, sent = client.call(args)
    response_id = record_raw(conn, request, number, provider, asin, keyword, args,
                             {**scope, 'date': start}, end, status, began, payload, failure, client.last_text if row else None)
    data, points = None, []
    if payload is not None:
        try:
            data = extract_payload(payload)
        except PlanError:
            pass
    if not failure:
        try:
            data, points = parse_business(provider, payload, scope['site'], asin, keyword, day)
        except ProviderFailure as exc:
            failure = str(exc)
    record_usage(conn, request, scope, number, provider, day, key_id, sent, data, failure, not points)
    if failure:
        if failure == 'CREDENTIAL_REJECTED' and key_id:
            mark_credential_invalid(conn, key_id, 'CREDENTIAL_REJECTED', secret)
            conn.commit()
        return number, failure, False  # One attempt only; the caller decides whether a natural-gap supplement is allowed.
    for point in points:
        conn.execute('INSERT INTO core.keyword_rank_observation(source_response_id,project_id,site_code,asin,keyword,source_date,position_type,provider_id,total_rank,page,page_rank,observed_time,collected_at) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,now())',
                     (response_id, scope['project'], scope['site'], asin, keyword, point['date'], point['kind'], provider,
                      point['total'], point['page'], point['index'], point['time']))
    conn.commit()
    return number, None, False


NATURAL_GAP_POLICY = 'naturalGapXiyouV1'


def missing_natural_dates(conn, scope, asin, keyword, day):
    start, end = window(day)
    rows = conn.execute("SELECT DISTINCT source_date FROM core.keyword_rank_observation "
                        "WHERE project_id=%s AND site_code=%s AND asin=%s AND keyword=%s "
                        "AND position_type='or' AND provider_id IN ('sorftime-legacy','xydc') "
                        "AND source_date BETWEEN %s AND %s "
                        "AND (total_rank IS NOT NULL OR page IS NOT NULL OR page_rank IS NOT NULL)",
                        (scope['project'], scope['site'], asin, keyword, start, end)).fetchall()
    covered = {row[0] for row in rows}
    return [start + timedelta(days=i) for i in range(5) if start + timedelta(days=i) not in covered]


def record_natural_check(conn, request, asin, keyword, day, missing, supplemented, primary_error, supplement_error):
    start, end = window(day)
    conn.execute('INSERT INTO ops.keyword_natural_check '
                 '(request_id,asin,keyword,window_from,window_to,missing_dates,supplement_attempted,primary_error,supplement_error) '
                 'VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)',
                 (request, asin, keyword, start, end, missing, supplemented, primary_error, supplement_error))
    conn.commit()


def collect_pair(conn, clients, request, scope, asin, keyword, day, number, guard=None):
    primary = scope['provider']
    number, primary_error, skipped = collect_provider(conn, clients, request, scope, asin, keyword, day, number, primary, guard)
    # Old accepted requests have no policy marker: never add an unaccepted paid provider call.
    if skipped or not scope.get('natural_check'):
        return number, primary_error, skipped
    if guard is not None and not guard():
        return number, primary_error, True
    missing = missing_natural_dates(conn, scope, asin, keyword, day)
    supplemented, supplement_error = False, None
    if primary == 'sorftime-legacy' and missing:
        number, supplement_error, skipped = collect_provider(
            conn, clients, request, scope, asin, keyword, day, number, 'xydc', guard)
        if skipped:
            return number, primary_error, True
        supplemented = True
        if guard is not None and not guard():
            return number, supplement_error, True
        missing = missing_natural_dates(conn, scope, asin, keyword, day)
    record_natural_check(conn, request, asin, keyword, day, missing, supplemented, primary_error, supplement_error)
    # An empty successful response is noData, not a fabricated transport failure. Details stay in the ledger/check.
    return number, supplement_error if supplemented else primary_error, False


SCOPE_STATE_SQL = ("SELECT c.enabled,c.asins,c.keywords,c.enabled_pairs,c.provider_id FROM ops.keyword_monitor_configuration c "
                   "JOIN ops.project p USING(project_id) JOIN ops.project_site s USING(project_id,site_code) "
                   "WHERE c.project_id=%s AND c.site_code=%s AND p.removed_at IS NULL AND s.removed_at IS NULL")


def pair_state_ok(state, asin, keyword, provider):
    """The selected source and pair must still match this run immediately before its paid request."""
    return bool(state) and bool(state[0]) and state[4] == provider and (asin, keyword) in selected_pairs(state[1], state[2], state[3])


def dispatch_pairs(conn, clients, request, scope, pairs, day, current_state):
    """Run one scope's selected pairs; returns (attempts, completed, skipped, error_code, stopped).

    A pair that was disabled or removed is skipped, is never counted as a provider failure, and does not stop the
    other independently selected pairs. If the global switch or the scope disappears, every remaining pair is
    skipped without an HTTP call.
    """
    number, completed, skipped, error_code, stopped = 0, 0, 0, None, False
    for asin, keyword in pairs:
        state = current_state()
        if not state or not state[0] or state[4] != scope['provider']:
            skipped += len(pairs) - completed - skipped
            stopped = True
            break
        pair_skipped = True
        if (asin, keyword) in selected_pairs(state[1], state[2], state[3]):
            # Each paid attempt rechecks the originally accepted source/pair, including any Xiyou supplement.
            number, pair_error, pair_skipped = collect_pair(
                conn, clients, request, scope, asin, keyword, day, number,
                guard=lambda: pair_state_ok(current_state(), asin, keyword, scope['provider']))
            if not pair_skipped:
                completed += 1
                error_code = error_code or pair_error
        if pair_skipped:
            skipped += 1
            stopped = True
        conn.execute('UPDATE ops.refresh_request SET progress=%s WHERE request_id=%s', ((completed + skipped) / len(pairs), request))
        conn.commit()
    return number, completed, skipped, error_code, stopped


LOCK_KEY = (16976, 22)
# One entry at a time owns this module: manual and daily passes share the single lock and the single tunnel port. A
# manual pass waits briefly so an already accepted request is not lost to a daily pass that is just finishing.
MANUAL_LOCK_WAIT_SECONDS = 180
MANUAL_LOCK_POLL_SECONDS = 3

MANUAL_PENDING_SQL = ("SELECT r.request_id,r.project_id,r.site_code,r.provider_id,r.notes FROM ops.refresh_request r "
                      "WHERE r.module_key='keywordMonitoring' AND r.channel='manual' AND r.state='pending' "
                      "ORDER BY r.requested_at,r.request_id")

SCHEDULE_SCOPES_SQL = ("SELECT c.project_id,c.site_code,c.asins,c.keywords,c.enabled_pairs,c.provider_id FROM ops.keyword_monitor_configuration c "
                       "JOIN ops.project p USING(project_id) JOIN ops.project_site s USING(project_id,site_code) "
                       "WHERE c.enabled AND p.removed_at IS NULL AND s.removed_at IS NULL "
                       "AND cardinality(c.asins)>0 AND cardinality(c.keywords)>0 ORDER BY c.project_id,c.site_code")


def acquire_lock(conn, manual):
    """The module's single execution lock; only the holder may claim requests or dispatch provider calls.

    The daily entry keeps its old behaviour (report idle and stop). A manual entry waits for a bounded time instead of
    dropping an accepted request because a daily pass happened to be running.
    """
    if conn.execute('SELECT pg_try_advisory_lock(16976, 22)').fetchone()[0]:
        conn.commit()
        return True
    if not manual:
        return False
    deadline = time.monotonic() + MANUAL_LOCK_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(MANUAL_LOCK_POLL_SECONDS)
        if conn.execute('SELECT pg_try_advisory_lock(16976, 22)').fetchone()[0]:
            conn.commit()
            return True
        conn.commit()
    return False


def claim_request(conn, request, start, end):
    """Atomically take ONE pending request: only the pass that wins the transition may spend provider calls.

    Two entries can see the same request as pending at the same time; the row state is the arbiter, so no request is
    ever processed twice. RETURNING is not used because the collector role has no SELECT on the returned columns; the
    rowcount decides. A claimed request also records the source window this pass will ask for, exactly like a daily
    request does, so the run history never shows a window nobody requested.
    """
    cursor = conn.execute("UPDATE ops.refresh_request SET state='processing',started_at=coalesce(started_at,now()) "
                          "WHERE request_id=%s AND state='pending'", (request,))
    if getattr(cursor, 'rowcount', 0) != 1:
        conn.commit()
        return False
    conn.execute("UPDATE ops.refresh_request SET resolved_window_from=coalesce(resolved_window_from,%s), "
                 "resolved_window_to=coalesce(resolved_window_to,%s) WHERE request_id=%s", (start, end, request))
    conn.commit()
    return True


def interrupted_requests(conn):
    """Close requests a previous pass left in 'processing'.

    Reaching this point means THIS pass holds the module's single execution lock, so no other keyword-monitoring
    collector is executing and such a row can only be a crashed pass. Their paid calls are never replayed. Pending
    rows are deliberately untouched: an accepted manual request must keep its chance to be claimed.
    """
    rows = conn.execute("SELECT request_id FROM ops.refresh_request WHERE module_key='keywordMonitoring' "
                        "AND state='processing' ORDER BY requested_at,request_id").fetchall()
    for (request,) in rows:
        conn.execute("UPDATE ops.refresh_request SET state='failed',finished_at=now(),error_code='INTERRUPTED_RUN',"
                     "error_message='A previous pass stopped before this request finished; no automatic paid replay.',"
                     "notes=notes || %s WHERE request_id=%s AND state='processing'",
                     (['interruptedRun', 'noAutomaticReplay'], request))
    conn.commit()
    return [row[0] for row in rows]


def open_request(conn, project, site):
    """The open request of one scope, of either channel; the unique open-run index is the real guard."""
    return conn.execute("SELECT request_id,channel FROM ops.refresh_request WHERE project_id=%s AND site_code=%s "
                        "AND module_key='keywordMonitoring' AND state IN ('pending','processing') "
                        "ORDER BY requested_at LIMIT 1", (project, site)).fetchone()


def create_scheduled_request(conn, day, start, end, project, site, provider):
    """The daily request of ONE configured scope, created already claimed by this pass.

    Both unique indexes are honoured by ON CONFLICT DO NOTHING, so a second 09:00 pass or an open manual request can
    never create a duplicate. A refusal is reported with the request that caused it instead of disappearing silently.
    """
    request = 'km_' + uuid.uuid4().hex
    cursor = conn.execute("INSERT INTO ops.refresh_request(request_id,project_id,site_code,module_key,channel,provider_id,interface_id,state,requested_at,started_at,requested_weeks,resolved_window_from,resolved_window_to,business_date,notes) VALUES (%s,%s,%s,'keywordMonitoring','schedule',%s,%s,'processing',now(),now(),1,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                          (request, project, site, provider, provider + ':' + TOOLS[provider], start, end, day, [NATURAL_GAP_POLICY]))
    conn.commit()
    if getattr(cursor, 'rowcount', 0) == 1:
        return request, None
    return None, open_request(conn, project, site)


def finish_request(conn, request, state, error_code, error_message, notes):
    conn.execute('UPDATE ops.refresh_request SET state=%s,finished_at=now(),error_code=%s,error_message=%s,notes=%s WHERE request_id=%s',
                 (state, error_code, error_message, notes, request))
    conn.commit()


def process_scope(conn, clients, request, project, site, pairs, day, channel, provider, natural_check=False):
    """Collect one scope's selected pairs and close its request with what actually happened."""
    scope = {'project': project, 'site': site, 'provider': provider}
    if natural_check:
        scope['natural_check'] = True
    number, completed, skipped, error_code, stopped = 0, 0, 0, None, False
    try:
        number, completed, skipped, error_code, stopped = dispatch_pairs(
            conn, clients, request, scope, pairs, day,
            lambda: conn.execute(SCOPE_STATE_SQL, (project, site)).fetchone())
    except Exception as exc:
        conn.rollback()
        error_code = 'COLLECTION_FAILED_' + type(exc).__name__
    state = 'stopped' if stopped else 'failed' if error_code else 'completed'
    notes = ['rollingFiveDays' if provider == 'xydc' else 'latest20Observations', NATURAL_GAP_POLICY if natural_check else 'selectedSourceOnly']
    if skipped:
        notes.append('skippedPairs:' + str(skipped))
    finish_request(conn, request, state, 'CONFIGURATION_CHANGED' if stopped else error_code,
                   'Collection incomplete' if error_code else None, notes)
    return {'requestId': request, 'status': state, 'channel': channel, 'completedPairs': completed,
            'skippedPairs': skipped, 'expectedPairs': len(pairs),
            'progress': (completed + skipped) / len(pairs) if pairs else None,
            'error': error_code, 'notes': notes}


def completion_record(receipt, project, site):
    """The single final record of ONE request, written to this instance's own log.

    The API closes a request only with this record read from the exact bound instance. It names the request, the scope,
    the channel and the business time zone, so a record of another request, scope or deployment can never be mistaken
    for it. No free-form provider text, SQL value or credential is ever placed here.
    """
    return {'event': 'keywordMonitoring.complete', 'schemaVersion': 1, 'capabilityKey': 'keywordMonitoring',
            'channel': receipt['channel'], 'requestId': receipt['requestId'], 'projectId': project,
            'siteCode': site, 'state': receipt['status'], 'progress': receipt['progress'],
            'expectedPairs': receipt['expectedPairs'], 'completedPairs': receipt['completedPairs'],
            'skippedPairs': receipt['skippedPairs'],
            'errorCode': receipt['error'] or ('CONFIGURATION_CHANGED' if receipt['status'] == 'stopped' else None),
            'timezone': 'Asia/Shanghai', 'notes': receipt['notes']}


def run(manual=False):
    """One pass. `manual=False` is the 09:00 daily entry; `manual=True` consumes only pending manual requests.

    The two entries share this code, the single execution lock and the single tunnel port, but never each other's
    queue: the daily entry creates the daily work of every active configuration, the manual entry collects only the
    scopes an operator explicitly submitted and creates no scheduled work at all.
    """
    if not isinstance(manual, bool):
        raise RuntimeError('INVALID_ENTRY_FLAG')
    import psycopg
    from tunnel import postgres_tunnel
    runtime = json.loads(Path(__file__).with_name('keyword_monitoring_runtime.json').read_text(encoding='utf-8-sig'))
    if runtime.get('execution_enabled') is not True or runtime.get('scope_confirmed') is not True:
        raise RuntimeError('EXECUTION_NOT_AUTHORIZED')
    if runtime.get('timezone') != 'Asia/Shanghai':
        raise RuntimeError('INVALID_TIMEZONE')
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    day = datetime.now(CHINA).date()
    channel = 'manual' if manual else 'schedule'
    clients = {}
    failures = 0
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=16976), psycopg.connect(
            **{**config['postgres'], 'host': '127.0.0.1', 'port': 16976}) as conn:
        if not acquire_lock(conn, manual):
            print(json.dumps({'status': 'idle', 'reason': 'ALREADY_RUNNING', 'channel': channel}))
            return 1 if manual else 0
        if not conn.execute("SELECT to_regclass('ops.keyword_natural_check') IS NOT NULL").fetchone()[0]:
            raise RuntimeError('NATURAL_CHECK_MIGRATION_REQUIRED')
        interrupted = interrupted_requests(conn)
        if interrupted:
            print(json.dumps({'status': 'interrupted', 'channel': channel, 'requests': interrupted}))
        jobs = []
        if manual:
            for request, project, site, provider, notes in conn.execute(MANUAL_PENDING_SQL).fetchall():
                jobs.append({'request': request, 'project': project, 'site': site, 'provider': provider, 'claim': True,
                             'natural_check': NATURAL_GAP_POLICY in (notes or [])})
        else:
            for project, site, asins, keywords, enabled_pairs, provider in conn.execute(SCHEDULE_SCOPES_SQL).fetchall():
                if not selected_pairs(asins, keywords, enabled_pairs):
                    continue  # No selected combination: no run row and no provider call.
                start, end = source_window(provider, day)
                request, open_row = create_scheduled_request(conn, day, start, end, project, site, provider)
                if request is None:
                    print(json.dumps({'status': 'skipped', 'reason': 'OPEN_REQUEST', 'channel': channel,
                                      'projectId': project, 'siteCode': site,
                                      'openRequestId': open_row[0] if open_row else None,
                                      'openChannel': open_row[1] if open_row else None}))
                    continue
                jobs.append({'request': request, 'project': project, 'site': site, 'provider': provider, 'claim': False, 'natural_check': True})
        for job in jobs:
            request, project, site, provider = job['request'], job['project'], job['site'], job['provider']
            start, end = source_window(provider, day)
            if job['claim'] and not claim_request(conn, request, start, end):
                print(json.dumps({'status': 'skipped', 'reason': 'ALREADY_CLAIMED', 'channel': channel,
                                  'requestId': request}))
                continue
            state = conn.execute(SCOPE_STATE_SQL, (project, site)).fetchone()
            pairs = selected_pairs(state[1], state[2], state[3]) if state and state[0] else []
            if not state or not state[0] or not pairs or state[4] != provider:
                # The scope was removed, paused or emptied after the request was accepted. Nothing is dispatched and the
                # request is closed explicitly, so it can never stay open and block the next daily run.
                reason = 'SCOPE_REMOVED' if not state else 'NO_SELECTED_PAIRS' if state[0] and state[4] == provider else 'CONFIGURATION_CHANGED'
                finish_request(conn, request, 'failed' if not state else 'stopped', reason,
                               'No provider call was made: the scope or its selection is no longer collectable.',
                               ['notSent'])
                print(json.dumps({'status': 'failed' if not state else 'stopped', 'channel': channel,
                                  'requestId': request, 'projectId': project, 'siteCode': site, 'error': reason}))
                failures += int(not state)
                continue
            receipt = process_scope(conn, clients, request, project, site, pairs, day, channel, provider, job['natural_check'])
            print(json.dumps(receipt))
            print(json.dumps(completion_record(receipt, project, site)))
            failures += int(receipt['status'] == 'failed')
    return 1 if failures else 0
