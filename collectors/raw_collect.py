"""Qinglong raw capture. Imported only after the entry-point execution gate passes."""
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta
from functools import partial
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener
from zoneinfo import ZoneInfo

import psycopg
from psycopg import sql
import simplejson

from collect import NoRedirect, dumps, jsonb, redact
from raw_plan import (PlanError, base_requests, dependency_requests, get, load_contracts,
                      page_request, pagination_step, records, scope_key, validate_request,
                      warehouse_scope_name, windows)
from tunnel import postgres_tunnel
from contextlib import ExitStack
from raw_coordination import endpoint_key, file_lock, tunnel_port


RETENTION_PASS_SECONDS = 120


class RawApi:
    def __init__(self, config, state):
        self.config, self.state = config, state
        self.opener = build_opener(NoRedirect())
        url = urlsplit(config['base_url'])
        if url.scheme != 'https' or not url.hostname or url.username or url.password or url.query or url.fragment:
            raise PlanError('UNSAFE_API_URL')
        self.token_path = state / 'raw-token.json'

    def request(self, endpoint, body, method='POST', encoding='json', token=None, timeout=60):
        url = self.config['base_url'].rstrip('/') + endpoint
        encoded = dumps(body).encode('utf-8')
        if encoding == 'query' or (method == 'GET' and encoding != 'json-body'):
            def query_value(value):
                return dumps(value) if isinstance(value, dict) else str(value).lower() if isinstance(value, bool) else value
            values = {k: [query_value(item) for item in v] if isinstance(v, list) else query_value(v) for k, v in body.items()}
            url += '?' + urlencode(values, doseq=True)
            encoded = b''
        headers = {'Content-Type': 'application/json', 'User-Agent': 'YFN-Raw-Collector/2.0'}
        if token:
            headers.update(accessToken=token, sign=hashlib.md5(encoded + self.config['app_key'].encode()).hexdigest())
        req = Request(url, data=encoded if method != 'GET' or encoding == 'json-body' else None, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=timeout) as response:
                status, data = response.status, response.read()
        except HTTPError as exc:
            status, data = exc.code, exc.read()
        try:
            payload = simplejson.loads(data, use_decimal=True)
        except (ValueError, UnicodeError):
            raise PlanError('NON_JSON_RESPONSE') from None
        if not isinstance(payload, dict):
            raise PlanError('RESPONSE_NOT_OBJECT')
        return status, payload

    def token(self, refresh=False):
        # Only cache refresh is serialized; unrelated business requests remain concurrent.
        with file_lock(self.state / 'raw-token.lock', wait=True):
            return self._token_locked(refresh)

    def _token_locked(self, refresh=False):
        if not refresh and self.token_path.exists():
            value = json.loads(self.token_path.read_text())
            if value.get('expires', 0) > time.time():
                return value['token']
        status, payload = self.request('/api_token', {'appId': self.config['app_id'], 'appKey': self.config['app_key']})
        data = payload.get('data')
        if status != 200 or payload.get('code') != 200 or not isinstance(data, dict) or not data.get('accessToken'):
            raise PlanError('AUTH_FAILED')
        lifetime = int(data.get('expiresOut', 0))
        if lifetime <= 60:
            raise PlanError('TOKEN_LIFETIME_INVALID')
        temporary = self.token_path.with_suffix('.tmp')
        temporary.write_text(json.dumps({'token': data['accessToken'], 'expires': time.time() + lifetime - 60}), encoding='utf-8')
        os.chmod(temporary, 0o600)
        temporary.replace(self.token_path)
        return data['accessToken']

    def page(self, spec, body):
        interval = spec['interval_seconds']
        if interval is None or interval <= 0:
            raise PlanError('RATE_LIMIT_UNCONFIRMED')
        marker = self.state / ('raw-' + spec['id'] + '.last-request')
        last = float(marker.read_text()) if marker.exists() else 0
        time.sleep(max(0, last + interval - time.time()))
        token = self.token()
        try:
            return self.request(spec['endpoint'], body, spec['method'], spec['encoding'], token, timeout=spec.get('timeout_seconds', 60))
        finally:
            marker.write_text(str(time.time()))


def publish(conn, spec, batch, account, scope_base, scope, pages, row_count, *, retention=None):
    table = sql.Identifier('raw', spec['table'])
    retain_daily = spec['dataset'] in ('api_107', 'api_057')
    with conn.transaction():
        previous = conn.execute('SELECT batch_id FROM raw.current_batch WHERE dataset=%s AND source_account=%s AND scope_key=%s FOR UPDATE',
                                (spec['dataset'], account, scope)).fetchone()
        if spec['update_mode'] == 'entity':
            seen = set()
            with conn.cursor(name='entity_pages') as cursor:
                cursor.execute(sql.SQL('SELECT page_no,payload::text FROM {} WHERE batch_id=%s ORDER BY page_no').format(table), (batch,))
                for page_no, payload_text in cursor:
                    for row, record_path in records(spec, simplejson.loads(payload_text, use_decimal=True)):
                        key_parts = [get(row, field) for field in spec['entity_key']]
                        if any(v is None or v == '' for v in key_parts):
                            raise PlanError('SOURCE_ENTITY_KEY_MISSING')
                        # Source market is included when supplied; source id is never inferred from position or totals.
                        key = dumps([row.get('marketId'), *key_parts])
                        if key in seen:
                            raise PlanError('SOURCE_ENTITY_KEY_DUPLICATE')
                        seen.add(key)
                        conn.execute('INSERT INTO raw.entity_head(dataset,source_account,scope_base,entity_key,batch_id,page_no,record_path) '
                                     'VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (dataset,source_account,scope_base,entity_key) '
                                     'DO UPDATE SET batch_id=excluded.batch_id,page_no=excluded.page_no,record_path=excluded.record_path,updated_at=now() '
                                     "WHERE COALESCE((SELECT business_date FROM raw.collection_batch WHERE batch_id=raw.entity_head.batch_id), DATE '0001-01-01') "
                                     "<= COALESCE((SELECT business_date FROM raw.collection_batch WHERE batch_id=excluded.batch_id), DATE '0001-01-01')",
                                     (spec['dataset'], account, scope_base, key, batch, page_no, record_path))
        conn.execute("UPDATE raw.collection_batch SET status='published',finished_at=now(),page_count=%s,row_count=%s WHERE batch_id=%s",
                     (pages, row_count, batch))
        conn.execute('INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES (%s,%s,%s,%s) '
                     'ON CONFLICT (dataset,source_account,scope_key) DO UPDATE SET batch_id=excluded.batch_id,published_at=now()',
                     (spec['dataset'], account, scope, batch))
        # Old entity pages may still contain unchanged live entities. Never delete those pages blindly.
        if previous and spec['update_mode'] != 'entity' and not retain_daily:
            conn.execute(sql.SQL('DELETE FROM {} WHERE batch_id=%s').format(table), (previous[0],))
    if retain_daily and retention is not None:
        retention(batch, previous[0] if previous else None)


def run_retention(postgres, dataset, account, batch=None, previous=None):
    try:
        # A separate process lets the pass deadline stop blocked client I/O as well as SQL.
        subprocess.run(
            [sys.executable, '-m', 'daily_snapshot_retention'],
            cwd=Path(__file__).resolve().parent,
            input=json.dumps((postgres, dataset, account, batch, previous)).encode('utf-8'),
            stderr=subprocess.DEVNULL, check=True, timeout=RETENTION_PASS_SECONDS,
        )
    except Exception:
        print(json.dumps({'code': 'DAILY_SNAPSHOT_RETENTION_FAILED', 'dataset': dataset, 'batch_id': batch}))


def capture_pages(conn, api, spec, base, batch):
    """Read one scope's pages into an already-created batch and return (pages, records).

    Every page is stored as it arrives, but the scope stays unpublished until the last page agrees
    with the source total. A raise here leaves the batch incomplete, so it is never published.
    """
    page, cursor, received, expected = 1, 0, 0, None
    while True:
        request = page_request(spec, base, page, cursor)
        status, payload = api.page(spec, request)
        clean, paths = redact(payload)
        # Persist even a failed JSON response before reporting a failed batch; never publish it.
        conn.execute(sql.SQL('INSERT INTO {}(batch_id,page_no,request_parameters,payload,http_status,response_code,redacted_paths,next_cursor) '
                             'VALUES (%s,%s,%s,%s,%s,%s,%s,%s)').format(sql.Identifier('raw', spec['table'])),
                     (batch, page, jsonb(request), jsonb(clean), status, str(clean.get('code')), paths,
                      str(clean['extObj']) if clean.get('extObj') is not None else None))
        if status != 200 or clean.get('code') != 200:
            raise PlanError('UPSTREAM_ERROR')
        current = records(spec, clean)
        done, received, expected, cursor = pagination_step(spec, clean, current, received, expected, page, cursor)
        conn.execute(sql.SQL('UPDATE {} SET source_row_count=%s WHERE batch_id=%s AND page_no=%s').format(sql.Identifier('raw', spec['table'])),
                     (len(current), batch, page))
        if done:
            return page, received
        page += 1


def capture(conn, api, spec, base, day, market, account, runtime, *, publish_scope=publish):
    request = page_request(spec, base, 1, 0)
    validate_request(spec, request)
    scope_base, scope = scope_key(spec, base, day)
    phase = runtime.get('phase_id')
    accepted_phases = [phase] if phase else []
    if spec['policy'] in ('S', 'M', 'L'):
        accepted_phases += runtime.get('reuse_phases', [])
    if phase and conn.execute(
            'SELECT 1 FROM raw.current_batch p JOIN raw.collection_batch b ON b.batch_id=p.batch_id '
            "WHERE p.dataset=%s AND p.source_account=%s AND p.scope_key=%s AND b.scope->>'phase_id'=ANY(%s)",
            (spec['dataset'], account, scope, accepted_phases)).fetchone():
        print(json.dumps({'interface': spec['id'], 'status': 'already_published', 'date': str(day)}))
        return
    # A contract declares how often a scope may be restarted after TOTAL_CHANGED, the only error that
    # means the source total moved while this scope was paginated: the same bounded scope is then read
    # again from page 1 in a new batch. A partial scope is never published or continued, the shared
    # pagination guard is untouched, and contracts without the field fail as before.
    restarts = spec.get('total_change_restarts', 0)
    attempt = 0
    while True:
        details = {'phase_id': phase, 'scope_base': scope_base, 'request': base, 'policy': spec['policy'],
                   'date_is_filter': spec['policy'] == 'E'}
        # A declared warehouse scope is recorded on the batch, so a read model can separate the disjoint
        # scopes of one dataset from publication metadata instead of inferring scope from returned rows.
        scope_name = warehouse_scope_name(spec, base, runtime)
        if scope_name:
            details['warehouse_scope'] = scope_name
        batch = conn.execute('INSERT INTO raw.collection_batch(dataset,source_account,scope_key,endpoint,market_id,business_date,currency_mode,scope) '
                             'VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING batch_id',
                             (spec['dataset'], account, scope, spec['endpoint'], market, day, base.get('currency') or base.get('showCurrencyType'),
                              jsonb(details))).fetchone()[0]
        try:
            page, received = capture_pages(conn, api, spec, base, batch)
            publish_scope(conn, spec, batch, account, scope_base, scope, page, received)
            print(json.dumps({'interface': spec['id'], 'batch': batch, 'status': 'published', 'pages': page, 'records': received}))
            return batch
        except Exception as exc:
            code = str(exc) if isinstance(exc, PlanError) else type(exc).__name__
            conn.execute("UPDATE raw.collection_batch SET status='failed',finished_at=now(),error_code=%s WHERE batch_id=%s AND status='running'", (code, batch))
            if code != 'TOTAL_CHANGED' or attempt >= restarts:
                raise
            attempt += 1
            print(json.dumps({'interface': spec['id'], 'batch': batch, 'status': 'restart_after_total_changed',
                              'attempt': attempt, 'restarts': restarts}))


# Parent rows are read in bounded keyset batches: one stored page can serve many entities, so
# selecting p.payload::text once per entity re-sent and re-decoded the same page, while a plain
# execute buffered the whole parent population. Entity mode extracts only the addressed document.
PARENT_ENTITY_BATCH = 256
PARENT_PAGE_BATCH = 8


def _parent_entity_documents(conn, table, dataset, account):
    """Yield parent entities addressed by raw.entity_head, PARENT_ENTITY_BATCH rows per fetch.

    Ordering by the primary-key tail (scope_base, entity_key) keeps the scan index-ordered.
    jsonb #> takes the same object keys and decimal array indexes raw_plan.get walks, so root,
    absent and JSON null paths yield what they yielded before. Pointers without a stored page are
    skipped as the previous inner join did. A malformed path (non-numeric index onto an array)
    raises instead of yielding None; records() only produces valid paths.
    """
    after = None
    with conn.cursor() as cursor:
        while True:
            condition = sql.SQL(' AND (h.scope_base, h.entity_key) > (%s, %s)') if after else sql.SQL('')
            statement = sql.SQL('SELECT h.scope_base, h.entity_key, p.batch_id IS NULL, (p.payload #> h.record_path)::text '
                                'FROM raw.entity_head h LEFT JOIN {} p ON p.batch_id=h.batch_id AND p.page_no=h.page_no '
                                'WHERE h.dataset=%s AND h.source_account=%s{} '
                                'ORDER BY h.scope_base, h.entity_key LIMIT %s').format(table, condition)
            params = [dataset, account]
            if after:
                params.extend(after)
            params.append(PARENT_ENTITY_BATCH)
            cursor.execute(statement, tuple(params))
            rows = cursor.fetchall()
            if not rows:
                return
            for _, _, missing, document in rows:
                if missing:
                    continue
                yield None if document is None else simplejson.loads(document, use_decimal=True)
            after = (rows[-1][0], rows[-1][1])


def _parent_pages(conn, table, dataset, account):
    """Yield committed parent pages for the account, PARENT_PAGE_BATCH pages per fetch."""
    after = None
    with conn.cursor() as cursor:
        while True:
            condition = sql.SQL(' AND (p.batch_id, p.page_no) > (%s, %s)') if after else sql.SQL('')
            statement = sql.SQL('SELECT p.batch_id, p.page_no, p.payload::text '
                                'FROM raw.current_batch c JOIN {} p ON p.batch_id=c.batch_id '
                                'WHERE c.dataset=%s AND c.source_account=%s{} '
                                'ORDER BY p.batch_id, p.page_no LIMIT %s').format(table, condition)
            params = [dataset, account]
            if after:
                params.extend(after)
            params.append(PARENT_PAGE_BATCH)
            cursor.execute(statement, tuple(params))
            rows = cursor.fetchall()
            if not rows:
                return
            for _, _, payload in rows:
                yield payload
            after = (rows[-1][0], rows[-1][1])


def parent_records(conn, parent, account):
    """Yield parent records for one account, bounded per fetch, for detail and audit callers.

    Client-side cursors keep the autocommit caller free to write between yields and stay valid
    inside phase_audit's REPEATABLE READ transaction. In the detail collector each keyset fetch is
    its own snapshot, so consistency against a parent replacement rests on the shared parent
    endpoint file lock held by run(), not on this generator. Closing it closes the cursor.
    """
    table = sql.Identifier('raw', parent['table'])
    if parent['update_mode'] == 'entity':
        yield from _parent_entity_documents(conn, table, parent['dataset'], account)
    else:
        for payload in _parent_pages(conn, table, parent['dataset'], account):
            for row, _ in records(parent, simplejson.loads(payload, use_decimal=True)):
                yield row


def dependency_rows(conn, spec, contracts, account, runtime, state):
    parent = contracts[spec['dependency']['parent']]
    if spec['id'] != '121':
        yield from parent_records(conn, parent, account)
        return

    for row in parent_records(conn, parent, account):
        code = get(row, 'code')
        yield {'code': code.strip() if isinstance(code, str) else code}

    # 129 may still be collecting on the legacy detail schedule. Snapshot just its
    # published codes under the shared lock, then release it before further API calls.
    # The audit already has a repeatable-read snapshot and needs no file lock.
    links = contracts['129']
    codes = {}
    with ExitStack() as locks:
        if state is not None:
            key = endpoint_key(account, links['endpoint'])
            locks.enter_context(file_lock(state / ('raw-endpoint-' + key + '.lock'), shared=True, wait=True))
        params = [links['dataset'], account]
        phase = sql.SQL('')
        if runtime.get('phase_id'):
            phase = sql.SQL(" AND b.scope->>'phase_id'=ANY(%s)")
            params.append([runtime['phase_id'], *runtime.get('reuse_phases', [])])
        statement = sql.SQL(
            "SELECT p.payload->'data' FROM raw.current_batch c "
            "JOIN raw.collection_batch b USING (batch_id,dataset,source_account,scope_key) "
            "JOIN {} p USING (batch_id,dataset) "
            "WHERE c.dataset=%s AND c.source_account=%s AND c.status='published' AND b.status='published' "
            "AND c.scope_key LIKE 'current:%%' AND NOT (b.scope ? 'creation_day'){}"
        ).format(sql.Identifier('raw', links['table']), phase)
        with conn.transaction(), conn.cursor(name='purchase_links') as cursor:
            cursor.itersize = PARENT_PAGE_BATCH
            cursor.execute(statement, tuple(params))
            for data, in cursor:
                if isinstance(data, list):
                    for link in data:
                        code = get(link, 'poCode')
                        if isinstance(code, str) and code.strip():
                            codes[code.strip()] = None
    for code in codes:
        yield {'code': code}


def run(interface_id, mode, runtime):
    os.umask(0o077)
    contracts = load_contracts()
    if interface_id != '001' and interface_id not in contracts:
        raise PlanError('UNKNOWN_INTERFACE')
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)
    endpoint = '/api_token' if interface_id == '001' else contracts[interface_id]['endpoint']
    account = config['source_account']
    key = endpoint_key(account, endpoint)
    # Different endpoints do not share a run lock or request clock.
    with ExitStack() as locks:
        locks.enter_context(file_lock(state / ('raw-endpoint-' + key + '.lock'), wait=interface_id == '129'))
        api = RawApi(config['erp'], state)
        if interface_id == '001':
            api.token()  # Reuse a valid cache; do not invalidate tokens held by other tasks.
            print(json.dumps({'interface': '001', 'status': 'token_ready', 'secret_logged': False}))
            return
        if runtime.get('scope_confirmed') is not True:
            raise PlanError('SCOPE_NOT_CONFIRMED')
        markets = config.get('market_ids')
        if not markets or any(not isinstance(m, str) or not m.isdecimal() for m in markets) or len(markets) != len(set(markets)):
            raise PlanError('INVALID_MARKET_SCOPE')
        spec = dict(contracts[interface_id])
        overrides = runtime.get('overrides', {}).get(interface_id, {})
        allowed = {'interval_seconds', 'lookback_days', 'method', 'encoding', 'entity_key', 'blocked'}
        if set(overrides) - allowed:
            raise PlanError('INVALID_CONTRACT_OVERRIDE')
        spec.update(overrides)
        if spec['blocked']:
            raise PlanError('CONTRACT_UNRESOLVED_' + '_'.join(spec['blocked']))
        today = datetime.now(ZoneInfo(runtime['timezone'])).date()
        parent = None
        if spec['dependency']:
            parent = contracts[spec['dependency']['parent']]
            parent_key = endpoint_key(account, parent['endpoint'])
            # Sibling details may share the committed parent, but a parent replacement may not race them.
            locks.enter_context(file_lock(state / ('raw-endpoint-' + parent_key + '.lock'), shared=True))
            receipt_suffix = '.daily-complete' if runtime.get('daily_only') else '.initial-complete'
            parent_done = state / ('raw-' + parent['id'] + receipt_suffix)
            if not parent_done.exists():
                raise PlanError('PARENT_NOT_READY')
            parent_receipt = json.loads(parent_done.read_text())
            if runtime.get('phase_id'):
                parent_phases = [runtime['phase_id']]
                if parent['policy'] == 'S':
                    parent_phases += runtime.get('reuse_phases', [])
                if parent_receipt.get('phase_id') not in parent_phases:
                    raise PlanError('PARENT_NOT_READY_FOR_PHASE')
            elif parent_receipt.get('completed_on') != today.isoformat():
                raise PlanError('PARENT_NOT_READY_TODAY')
        port = tunnel_port(interface_id)
        postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': port}
        with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=port), psycopg.connect(**postgres, autocommit=True) as conn:
            if conn.execute('SELECT max(version) FROM core.schema_version').fetchone()[0] not in (2, 3):
                raise PlanError('SCHEMA_VERSION_MISMATCH')
            if not conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))', ('yfn-raw-endpoint:' + key,)).fetchone()[0]:
                raise PlanError('SAME_INTERFACE_RUNNING')
            receipt_suffix = '.daily-complete' if runtime.get('daily_only') else '.initial-complete'
            completion = state / ('raw-' + interface_id + receipt_suffix)
            effective_mode = 'daily' if runtime.get('daily_only') else ('initial' if runtime.get('phase_id') or (mode == 'daily' and not completion.exists()) else mode)
            runtime = dict(runtime)
            if completion.exists():
                old_receipt = json.loads(completion.read_text())
                runtime['last_complete_day'] = old_receipt.get('latest_complete_day', old_receipt['end'])
            publish_scope = publish
            if spec['dataset'] in ('api_107', 'api_057'):
                retention = partial(run_retention, postgres, spec['dataset'], account)
                retention()
                publish_scope = partial(publish, retention=retention)
            if parent:
                ready = 'SELECT 1 FROM raw.current_batch WHERE dataset=%s AND source_account=%s LIMIT 1'
                if interface_id == '121':
                    ready = ("SELECT 1 FROM raw.current_batch c JOIN raw.collection_batch b "
                             "USING (batch_id,dataset,source_account,scope_key) "
                             "WHERE c.dataset=%s AND c.source_account=%s AND b.status='published' "
                             "AND c.scope_key NOT LIKE 'purchase-create-v1:%%' AND NOT (b.scope ? 'creation_day') LIMIT 1")
                if not conn.execute(ready, (parent['dataset'], account)).fetchone():
                    raise PlanError('PARENT_NOT_COLLECTED')
                seen = set()
                for row in dependency_rows(conn, spec, contracts, account, runtime, state):
                    for body in dependency_requests(spec, row, runtime):
                        marker = dumps(body)
                        if marker not in seen:
                            seen.add(marker)
                            capture(conn, api, spec, body, None, None, account, runtime, publish_scope=publish_scope)
            else:
                days = windows(spec, runtime, today, effective_mode)
                if runtime.get('daily_only') and spec.get('range_date_field'):
                    from raw_range import capture_range
                    for body, market in base_requests(spec, runtime, markets, days[0]):
                        capture_range(conn, api, spec, body, days, market, account, runtime)
                else:
                    # Fresh yesterday data is visible before slower historical refreshes.
                    if runtime.get('daily_only') and days != [None]:
                        days = list(reversed(days))
                    for day in days:
                        for body, market in base_requests(spec, runtime, markets, day):
                            capture(conn, api, spec, body, day, market, account, runtime, publish_scope=publish_scope)
            completed_end = runtime['first_end'] if effective_mode == 'initial' else (today - timedelta(days=1)).isoformat()
            completion.write_text(json.dumps({'phase_id': runtime.get('phase_id'), 'start': runtime['first_start'], 'end': completed_end,
                'latest_complete_day': max(completed_end, runtime.get('last_complete_day', completed_end)), 'completed_on': today.isoformat()}))
