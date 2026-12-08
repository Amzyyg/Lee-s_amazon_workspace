"""Narrow offline checks of source selection, native windows, rank parsing and enabled pairs. No network or DB."""
import contextlib
import io
import json
import sys
import types
import urllib.error
from datetime import date
from pathlib import Path
from unittest.mock import patch
import keyword_monitoring as km
import yfn_keyword_monitoring as entry

DAY = date(2026, 10, 29)
ASIN = 'B012345678'
assert km.window(DAY) == (date(2026, 10, 25), DAY)
assert km.window(date(2026, 10, 30)) == (date(2026, 10, 26), date(2026, 10, 30))
assert km.arguments('xydc', 'DE', ASIN, 'key1', DAY) == {
    'country': 'DE', 'asin': ASIN, 'keyword': 'key1', 'start_date': '2026-10-25', 'end_date': '2026-10-29'}
business = {'status': 200, 'cost_credits': 1, 'data': {'country': 'DE', 'asin': ASIN, 'searchTerm': 'key1',
    'dateRangeNotice': '', 'trends': [{'date': '2026-10-29', 'displayPositions': [
        {'displayPosition': 'or', 'page': 1, 'totalRank': 10, 'pageRank': 10},
        {'displayPosition': 'sp', 'page': 2, 'pageRank': 3}]}]}}
points = km.parse_xydc(business, 'DE', ASIN, 'key1', DAY)
assert points[0]['total'] == 10 and points[0]['date'] == DAY
assert points[1]['total'] is None and points[1]['kind'] == 'sp'
sorf = [{'page': 'Page 2', 'position': 'Pos 4/33', 'position_name': 'Organic', 'time': '2026-10-28 16:09'},
        {'page': 'Page 2', 'position': 'Pos 8/33', 'position_name': 'Organic', 'time': '2026-10-28 08:00'}]
p = km.parse_sorftime(sorf, DAY)
assert len(p) == 1 and p[0]['date'] == date(2026, 10, 28) and p[0]['index'] == 4 and p[0]['total'] is None
assert km.source_window('xydc', DAY) == km.window(DAY)
assert km.source_window('sorftime-legacy', DAY) == (None, None)
# Excerpt of the 2026-11-04 real Sorftime response: doc/data envelope, source times, Organic and Video Ad.
observed = {'doc': {'time': 'Exposure time, yyyy-MM-dd HH:mm'}, 'data': [
    {'page': 'Page 2', 'position': 'Pos 57/57', 'position_type': 'Ad', 'position_name': 'Video Ad', 'time': '2026-11-04 05:10'},
    {'page': 'Page 2', 'position': 'Pos 32/57', 'position_type': 'Organic', 'position_name': 'Organic', 'time': '2026-11-04 05:10'},
    {'page': 'Page 2', 'position': 'Pos 54/54', 'position_type': 'Ad', 'position_name': 'Video Ad', 'time': '2026-11-03 00:03'},
    {'page': 'Page 2', 'position': 'Pos 24/54', 'position_type': 'Organic', 'position_name': 'Organic', 'time': '2026-11-03 00:03'},
]}
observed_reply = {'jsonrpc': '2.0', 'id': 2, 'result': {'content': [{'type': 'text', 'text': json.dumps(observed)}]}}
_, parsed = km.parse_business('sorftime-legacy', observed_reply, 'DE', ASIN, 'key1', date(2026, 11, 4))
assert {(x['date'], x['kind'], x['page'], x['index']) for x in parsed} == {
    (date(2026, 11, 4), 'or', 2, 32), (date(2026, 11, 4), 'sbv', 2, 57),
    (date(2026, 11, 3), 'or', 2, 24), (date(2026, 11, 3), 'sbv', 2, 54)}
assert all(x['total'] is None for x in parsed)
# Exact text observed in saved Sorftime response 181; no synthetic ranks and no broad text-error suppression.
empty_reply = {'jsonrpc': '2.0', 'id': 2, 'result': {'content': [{'type': 'text', 'text': 'No relevant data.'}]}}
assert km.parse_business('sorftime-legacy', empty_reply, 'DE', ASIN, 'key1', DAY) == ([], [])
structured_reply = {'result': {**empty_reply['result'], 'structuredContent': observed}}
assert len(km.parse_business('sorftime-legacy', structured_reply, 'DE', ASIN, 'key1', date(2026, 11, 4))[1]) == 4
for provider, reply in [
        ('xydc', empty_reply),
        ('sorftime-legacy', {'result': {**empty_reply['result'], 'isError': True}}),
        ('sorftime-legacy', {**empty_reply, 'error': {'code': -32000}}),
        ('sorftime-legacy', {'result': {'content': [{'type': 'text', 'text': 'Rate limit exceeded'}]}})]:
    try:
        km.parse_business(provider, reply, 'DE', ASIN, 'key1', DAY)
    except km.ProviderFailure:
        pass
    else:
        raise AssertionError('Only the observed Sorftime non-error empty response may normalize to no rows')
# ---------------------------------------------------------------------------------------------------------------
# Transport: BOTH supported providers send one Accept header with both documented media types, because each was
# observed rejecting a reply that only offered one (Sorftime answered HTTP 406 without text/event-stream). The same
# real decoder (market_traffic.decode_mcp_response) parses JSON and SSE, so there is no second transport path. Every
# case below is synthetic: urlopen is patched, nothing leaves the process.
ACCEPT = 'application/json, text/event-stream'


def synthetic_reply(text, status=200):
    return types.SimpleNamespace(status=status, headers={}, read=lambda: text.encode())


def sse(message):
    return 'event: message\ndata: ' + json.dumps(message) + '\n\n'


# Sorftime JSON reply: one POST, request id 2, the exact tool arguments, and the dual Accept header.
sent = []


def sorftime_json(request, timeout=None):
    sent.append((request, json.loads(request.data)))
    return contextlib.nullcontext(synthetic_reply(json.dumps(observed_reply)))


with patch.object(km.urlrequest, 'urlopen', side_effect=sorftime_json) as send:
    status, payload, failure, used = km.Client('sorftime-legacy', 'synthetic-secret').call(
        km.arguments('sorftime-legacy', 'DE', ASIN, 'key1', DAY))
assert send.call_count == 1 and used is True and failure is None and status == 200
assert payload == observed_reply, 'the JSON reply is decoded by the shared decoder unchanged'
assert sent[0][1]['id'] == 2 and sent[0][1]['method'] == 'tools/call'
assert sent[0][1]['params'] == {'name': 'product_ranking_trend_by_keyword',
                                'arguments': km.arguments('sorftime-legacy', 'DE', ASIN, 'key1', DAY)}
assert sent[0][0].get_header('Accept') == ACCEPT and sent[0][0].get_header('User-agent')
assert sent[0][0].get_header('Content-type') == 'application/json'

# The same Sorftime call answered as SSE: the decoder matches the reply by request id and ignores notifications.
notification = {'jsonrpc': '2.0', 'method': 'notifications/progress', 'params': {'progress': 1}}
with patch.object(km.urlrequest, 'urlopen',
                  side_effect=lambda request, timeout=None: contextlib.nullcontext(
                      synthetic_reply(sse(notification) + sse(observed_reply)))) as send:
    status, payload, failure, used = km.Client('sorftime-legacy', 'synthetic-secret').call(
        km.arguments('sorftime-legacy', 'DE', ASIN, 'key1', DAY))
assert send.call_count == 1 and used is True and failure is None and status == 200
assert payload == observed_reply, 'an SSE reply is decoded by the same decoder and the notification is not a reply'
_, points = km.parse_business('sorftime-legacy', payload, 'DE', ASIN, 'key1', date(2026, 11, 4))
assert {(x['date'], x['kind']) for x in points} == {
    (date(2026, 11, 4), 'or'), (date(2026, 11, 4), 'sbv'), (date(2026, 11, 3), 'or'), (date(2026, 11, 3), 'sbv')}

# Xiyou: initialize (JSON), notifications/initialized (no id, no reply body) and exactly ONE billable tools/call
# answered as SSE. Three sends in total: no retry and no fallback request exists.
xydc_reply = {'jsonrpc': '2.0', 'id': 2, 'result': {'structuredContent': business}}
xydc_sent = []


def xydc_transport(request, timeout=None):
    body = json.loads(request.data)
    xydc_sent.append((request, body))
    if body.get('method') == 'initialize':
        return contextlib.nullcontext(synthetic_reply(json.dumps(
            {'jsonrpc': '2.0', 'id': 1, 'result': {'protocolVersion': '2024-11-05', 'capabilities': {}}})))
    if body.get('method') == 'notifications/initialized':
        return contextlib.nullcontext(synthetic_reply(''))
    return contextlib.nullcontext(synthetic_reply(sse(xydc_reply)))


with patch.object(km.urlrequest, 'urlopen', side_effect=xydc_transport) as send:
    status, payload, failure, used = km.Client('xydc', 'synthetic-secret').call(
        km.arguments('xydc', 'DE', ASIN, 'key1', DAY))
assert send.call_count == 3 and used is True and failure is None and status == 200
assert [body.get('id') for _, body in xydc_sent] == [1, None, 2]
assert [body['method'] for _, body in xydc_sent] == ['initialize', 'notifications/initialized', 'tools/call']
assert xydc_sent[2][1]['params'] == {'name': 'get_asin_keyword_rank_trends',
                                     'arguments': km.arguments('xydc', 'DE', ASIN, 'key1', DAY)}
assert all(request.get_header('Accept') == ACCEPT for request, _ in xydc_sent)
assert xydc_sent[0][0].get_header('Authorization') == 'Bearer synthetic-secret'
assert payload == xydc_reply, 'the Xiyou SSE tools/call reply is decoded by the shared decoder'
data, points = km.parse_business('xydc', payload, 'DE', ASIN, 'key1', DAY)
assert data == business and {(x['date'], x['kind']) for x in points} == {(DAY, 'or'), (DAY, 'sp')}

# A real transport rejection is preserved: the status, the provider body and the failure code, after ONE send.
rejected = 'Accept must include application/json and text/event-stream'


def reject(request, timeout=None):
    raise urllib.error.HTTPError(request.full_url, 406, 'Not Acceptable', {}, io.BytesIO(rejected.encode()))


client = km.Client('sorftime-legacy', 'synthetic-secret')
with patch.object(km.urlrequest, 'urlopen', side_effect=reject) as send:
    status, payload, failure, used = client.call(km.arguments('sorftime-legacy', 'DE', ASIN, 'key1', DAY))
assert send.call_count == 1 and used is True and status == 406 and failure == 'HTTP_ERROR'
assert payload == {'responseText': rejected} and client.last_text == rejected, 'non-2xx body is never lost'

# An MCP/business error in a 200 reply is a failure, and the raw error payload is still preserved.
for reply, expected in [
        ({'jsonrpc': '2.0', 'id': 2, 'error': {'code': -32000, 'message': 'internal'}}, 'MCP_TOOL_ERROR'),
        ({'jsonrpc': '2.0', 'id': 2, 'result': {'isError': True, 'content': [
            {'type': 'text', 'text': '{"code":"ERROR_SERVER_INTERNAL","message":"internal","data":null}'}]}},
         'MCP_TOOL_ERROR')]:
    with patch.object(km.urlrequest, 'urlopen',
                      side_effect=lambda request, timeout=None, reply=reply: contextlib.nullcontext(
                          synthetic_reply(json.dumps(reply)))) as send:
        status, payload, failure, used = km.Client('sorftime-legacy', 'synthetic-secret').call(
            km.arguments('sorftime-legacy', 'DE', ASIN, 'key1', DAY))
    assert send.call_count == 1 and status == 200 and failure is None and payload == reply, reply
    try:
        km.parse_business('sorftime-legacy', payload, 'DE', ASIN, 'key1', DAY)
    except km.ProviderFailure as exc:
        assert str(exc) == expected, exc
    else:
        raise AssertionError('an MCP or inner business error must never normalize to rows')

# Enabled pair selection: only listed combinations collect; a new combination is off until it is selected.
assert km.parse_pairs(None) == []
assert km.selected_pairs([ASIN], ['key1'], []) == []
assert km.selected_pairs([ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}]) == [(ASIN, 'key1')]
assert km.selected_pairs([ASIN], ['key1', 'key2'], [{'asin': ASIN, 'keyword': ' Key1 '}]) == [(ASIN, 'key1')]
assert km.selected_pairs(['B012345678', 'B987654321'], ['key1'],
                         [{'asin': 'b012345678', 'keyword': 'KEY1'}]) == [(ASIN, 'key1')]
assert km.selected_pairs([ASIN], ['key1'], [{'asin': 'B000000000', 'keyword': 'key1'}]) == []
assert km.selected_pairs([ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'gone'}]) == []
# Migration 0024 backfill: a preexisting scope keeps every saved combination enabled; jsonb may arrive as text.
legacy_pairs = [{'asin': ASIN, 'keyword': 'key1'}, {'asin': ASIN, 'keyword': 'key2'}]
assert km.selected_pairs([ASIN], ['key1', 'key2'], legacy_pairs) == [(ASIN, 'key1'), (ASIN, 'key2')]
assert km.selected_pairs([ASIN], ['key1', 'key2'], json.dumps(legacy_pairs)) == [(ASIN, 'key1'), (ASIN, 'key2')]
try:
    km.selected_pairs([ASIN], ['key1'], {'asin': ASIN, 'keyword': 'key1'})
except RuntimeError:
    pass
else:
    raise AssertionError('unreadable enabled_pairs must not enable anything')

class Connection:
    def execute(self, sql, params=()):
        return self
    def fetchone(self):
        return ('fake-key-id', 'synthetic-secret')
    def commit(self):
        pass

class Client:
    last_text = '{}'
    def __init__(self, result):
        self.result = result
    def call(self, args):
        return self.result

scope = {'project': 'synthetic-project', 'site': 'DE', 'provider': 'xydc'}
for primary, expected_error in [(business, None),
                                ({**business, 'data': {**business['data'], 'trends': []}}, None),
                                ({'status': 503, 'cost_credits': 0, 'data': {'error': True}}, 'XYDC_BUSINESS_ERROR')]:
    calls = []
    clients = {('xydc', 'synthetic-secret'): Client((200, {'result': {'structuredContent': primary}}, None, True)),
               ('sorftime-legacy', 'synthetic-secret'): Client((200, {'result': {'content': [{'type': 'text', 'text': json.dumps(sorf)}]}}, None, True))}
    with patch.object(km, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), patch.object(km, 'record_usage'):
        count, error, skipped = km.collect_pair(Connection(), clients, 'request', scope, ASIN, 'key1', DAY, 0)
    assert calls == ['xydc'] and count == 1 and error == expected_error and skipped is False

# Choosing Sorftime calls only Sorftime, never Xiyou first.
def failing_clients():
    return {('xydc', 'synthetic-secret'): Client((200, {'result': {'structuredContent': {'status': 503, 'cost_credits': 0, 'data': {'error': True}}}}, None, True)),
            ('sorftime-legacy', 'synthetic-secret'): Client((200, {'result': {'content': [{'type': 'text', 'text': json.dumps(sorf)}]}}, None, True))}

calls = []
with patch.object(km, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), patch.object(km, 'record_usage'):
    count, error, skipped = km.collect_pair(Connection(), failing_clients(), 'request',
                                           {**scope, 'provider': 'sorftime-legacy'}, ASIN, 'key1', DAY, 0)
assert calls == ['sorftime-legacy'] and count == 1 and skipped is False and error is None

calls = []
empty_clients = failing_clients()
empty_clients[('sorftime-legacy', 'synthetic-secret')] = Client((200, empty_reply, None, True))
with patch.object(km, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), patch.object(km, 'record_usage') as usage:
    count, error, skipped = km.collect_pair(Connection(), empty_clients, 'request',
                                           {**scope, 'provider': 'sorftime-legacy'}, ASIN, 'key1', DAY, 0)
assert calls == ['sorftime-legacy'] and count == 1 and error is None and skipped is False
assert usage.call_args.args[-2:] == (None, True), 'Known empty response is empty, not failed, and never falls back'

# A pair that is already deselected before dispatch issues no request at all.
calls = []
with patch.object(km, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), patch.object(km, 'record_usage'):
    count, error, skipped = km.collect_pair(Connection(), failing_clients(), 'request', scope, ASIN, 'key1', DAY, 0,
                                           guard=lambda: False)
assert calls == [] and count == 0 and skipped is True and error is None

# One skipped pair does not stop the following independently selected pairs. No DB, no tunnel: dispatch_pairs
# receives the saved state from a scripted callable and the fake connection/patched writers.
PAIR2 = 'B987654321'
selected_state = (True, [ASIN, PAIR2], ['key1'],
                  [{'asin': ASIN, 'keyword': 'key1'}, {'asin': PAIR2, 'keyword': 'key1'}], 'xydc')
deselected_state = (True, [ASIN, PAIR2], ['key1'], [{'asin': PAIR2, 'keyword': 'key1'}], 'xydc')
states = [selected_state, deselected_state, selected_state, selected_state]
def current_state():
    return states.pop(0) if len(states) > 1 else states[0]
dispatched = []
with patch.object(km, 'record_raw', side_effect=lambda *a: dispatched.append(a[4]) or len(dispatched)), \
        patch.object(km, 'record_usage'), patch.object(km, 'parse_business', return_value=({}, [])):
    attempts, completed, skipped, error, stopped = km.dispatch_pairs(
        Connection(), failing_clients(), 'request', scope, [(ASIN, 'key1'), (PAIR2, 'key1')], DAY, current_state)
assert dispatched == [PAIR2], dispatched
assert attempts == 1 and completed == 1 and skipped == 1 and error is None and stopped is True

# A globally disabled scope skips every remaining pair without any HTTP call.
disabled_state = (False, [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc')
dispatched = []
with patch.object(km, 'record_raw', side_effect=lambda *a: dispatched.append(a[4]) or len(dispatched)), \
        patch.object(km, 'record_usage'), patch.object(km, 'parse_business', return_value=({}, [])):
    attempts, completed, skipped, error, stopped = km.dispatch_pairs(
        Connection(), failing_clients(), 'request', scope, [(ASIN, 'key1')], DAY, lambda: disabled_state)
assert dispatched == [] and attempts == 0 and completed == 0 and skipped == 1 and error is None and stopped is True

# A source change during a run stops remaining calls instead of switching providers mid-request.
dispatched = []
with patch.object(km, 'record_raw', side_effect=lambda *a: dispatched.append(a[3]) or len(dispatched)), patch.object(km, 'record_usage'):
    changed_source = (*selected_state[:4], 'sorftime-legacy')
    attempts, completed, skipped, error, stopped = km.dispatch_pairs(
        Connection(), failing_clients(), 'request', scope, [(ASIN, 'key1')], DAY, lambda: changed_source)
assert dispatched == [] and attempts == 0 and skipped == 1 and stopped

# ---------------------------------------------------------------------------------------------------------------
# Immediate manual entry vs the daily entry. The flag decides WHICH queue one pass owns: the manual pass consumes
# only pending channel=manual requests of the scopes that were submitted, the daily pass creates exactly one request
# per configured scope. Everything below runs offline against a scripted connection; no database, tunnel, scheduler
# or provider call happens.

class FakeCursor:
    def __init__(self, rows=(), rowcount=1):
        self._rows = list(rows)
        self.rowcount = rowcount

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class FakeConnection:
    """Scripted local database: every statement is recorded and nothing leaves the process."""

    def __init__(self, manual_rows=(), scopes=(), processing_rows=(), lock=True, claim=1, insert_rowcount=1,
                 open_rows=(), state_rows=((True, [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc'),), schema_ready=True):
        self.log = []
        self.manual_rows = [row if len(row) == 5 else (*row, []) for row in manual_rows]
        self.scopes = list(scopes)
        self.state_rows = list(state_rows)
        self.processing_rows = list(processing_rows)
        self.lock = lock
        self.claim = claim
        self.insert_rowcount = insert_rowcount
        self.open_rows = list(open_rows)
        self.schema_ready = schema_ready

    def execute(self, sql, params=()):
        flat = ' '.join(sql.split())
        self.log.append((flat, params))
        if "to_regclass('ops.keyword_natural_check')" in flat:
            return FakeCursor([(self.schema_ready,)])
        if 'pg_try_advisory_lock' in flat:
            return FakeCursor([(self.lock,)])
        if flat.startswith('SELECT request_id FROM ops.refresh_request') and "state='processing'" in flat:
            return FakeCursor([(row,) for row in self.processing_rows])
        if "channel='manual' AND r.state='pending'" in flat:
            return FakeCursor(self.manual_rows)
        if flat.startswith('SELECT request_id,channel FROM ops.refresh_request'):
            return FakeCursor(self.open_rows)
        if 'cardinality(c.asins)>0' in flat:
            return FakeCursor(self.scopes)
        if 'FROM ops.keyword_monitor_configuration c' in flat:
            return FakeCursor(self.state_rows)
        if flat.startswith('INSERT INTO ops.refresh_request'):
            return FakeCursor(rowcount=self.insert_rowcount)
        if "SET state='processing'" in flat:
            return FakeCursor(rowcount=self.claim)
        return FakeCursor(rowcount=1)

    def commit(self):
        pass

    def rollback(self):
        pass

    def params(self, needle):
        return [params for sql, params in self.log if needle in sql]

    def texts(self, needle):
        return [sql for sql, _ in self.log if needle in sql]


class FakeRuntimeFile:
    text = json.dumps({'execution_enabled': True, 'scope_confirmed': True, 'timezone': 'Asia/Shanghai',
                       'config_path': '/fake/private/collector.json'})

    def with_name(self, name):
        assert name == 'keyword_monitoring_runtime.json', name
        return self

    def read_text(self, encoding=None, **kwargs):
        return self.text


class FakeConfigFile:
    text = json.dumps({'postgres': {'dbname': 'synthetic'}})

    def read_text(self, encoding=None, **kwargs):
        return self.text

    @property
    def parent(self):
        return self

    def __truediv__(self, other):
        return self


def run_pass(connection, dispatched, manual):
    """One offline pass of run(); dispatch_pairs is a recorder, so no provider is ever contacted."""
    psycopg = types.ModuleType('psycopg')

    class Connect:
        def __enter__(self):
            return connection

        def __exit__(self, *exc):
            return False

    psycopg.connect = lambda **kwargs: Connect()
    tunnel = types.ModuleType('tunnel')

    class Tunnel:
        def __enter__(self):
            return None

        def __exit__(self, *exc):
            return False

    tunnel.postgres_tunnel = lambda *args, **kwargs: Tunnel()

    def record(conn, clients, request, scope, pairs, day, guard=None):
        dispatched.append({'request': request, 'pairs': pairs, 'scope': scope})
        return 1, 1, 0, None, False

    out = io.StringIO()
    with patch.dict(sys.modules, {'psycopg': psycopg, 'tunnel': tunnel}), \
            patch.object(km, 'Path', lambda value=None: FakeRuntimeFile() if str(value).endswith('.py') else FakeConfigFile()), \
            patch.object(km, 'dispatch_pairs', record), \
            patch('builtins.print', lambda *a, **k: out.write(' '.join(str(item) for item in a) + '\n')):
        code = km.run(manual=manual)
    return code, [json.loads(line) for line in out.getvalue().splitlines() if line]


SELECTED = (True, [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc')
FINISH_SQL = 'UPDATE ops.refresh_request SET state=%s,finished_at=now()'

# A manual pass collects ONLY the accepted request of the submitted scope: no request row is created, no other
# configured scope is read, and the pending request itself is claimed by its own id.
connection = FakeConnection(manual_rows=[('kmq_1', 'synthetic-project', 'DE', 'xydc')], scopes=[SELECTED],
                            processing_rows=['km_old'])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=True)
assert code == 0, (code, lines)
assert [item['request'] for item in dispatched] == ['kmq_1'], dispatched
assert dispatched[0]['pairs'] == [(ASIN, 'key1')] and dispatched[0]['scope'] == {'project': 'synthetic-project', 'site': 'DE', 'provider': 'xydc'}
assert connection.params('INSERT INTO ops.refresh_request') == [], 'the manual entry must never create a request row'
assert connection.texts('cardinality(c.asins)>0') == [], 'the manual entry must never scan other configured scopes'
assert connection.params("SET state='processing'") == [('kmq_1',)], 'the manual request is claimed by its request id'
assert connection.params(FINISH_SQL) == [('completed', None, None, ['rollingFiveDays', 'selectedSourceOnly'], 'kmq_1')]
# The claimed request records the same source window a daily request records, so the run history never shows a
# window nobody asked for.
windows = connection.params('resolved_window_from=coalesce(resolved_window_from,%s)')
assert len(windows) == 1 and windows[0][2] == 'kmq_1' and windows[0][0] < windows[0][1], windows
# A leftover 'processing' row is closed only because this pass holds the module lock, and only when it is still
# processing: a pending manual request is never turned into INTERRUPTED_RUN.
interrupted = connection.params("error_code='INTERRUPTED_RUN'")
assert interrupted == [(['interruptedRun', 'noAutomaticReplay'], 'km_old')], interrupted
assert all("AND state='processing'" in sql for sql in connection.texts("error_code='INTERRUPTED_RUN'"))
receipt = [line for line in lines if line.get('requestId') == 'kmq_1' and 'event' not in line]
assert len(receipt) == 1 and receipt[0]['status'] == 'completed' and receipt[0]['channel'] == 'manual', receipt
events = [line for line in lines if line.get('event') == 'keywordMonitoring.complete']
assert len(events) == 1, lines
event = events[0]
assert event['schemaVersion'] == 1 and event['capabilityKey'] == 'keywordMonitoring' and event['channel'] == 'manual'
assert event['requestId'] == 'kmq_1' and event['projectId'] == 'synthetic-project' and event['siteCode'] == 'DE'
assert event['state'] == 'completed' and event['timezone'] == 'Asia/Shanghai' and event['expectedPairs'] == 1
assert event['completedPairs'] == 1 and event['skippedPairs'] == 0 and event['errorCode'] is None

# The daily pass creates the request of every configured scope (already claimed by the insert), never touches the
# manual queue, and writes the same completion record for its own request.
connection = FakeConnection(scopes=[('synthetic-project', 'DE', [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc')])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=False)
assert code == 0, (code, lines)
inserts = connection.params('INSERT INTO ops.refresh_request')
assert len(inserts) == 1, inserts
insert_sql = connection.texts('INSERT INTO ops.refresh_request')[0]
assert "'keywordMonitoring','schedule'" in insert_sql and "'processing'" in insert_sql, insert_sql
assert connection.params("SET state='processing'") == [], 'the daily request is claimed by its own insert'
assert connection.params("channel='manual' AND r.state='pending'") == [], 'the daily entry never reads the manual queue'
assert [item['request'] for item in dispatched] == [inserts[0][0]], (inserts, dispatched)
daily_events = [line for line in lines if line.get('event') == 'keywordMonitoring.complete']
assert len(daily_events) == 1 and daily_events[0]['channel'] == 'schedule' and daily_events[0]['requestId'] == inserts[0][0]

# Sorftime's scheduled identity and unspecified date window remain truthful.
sorf_state = (*SELECTED[:4], 'sorftime-legacy')
connection = FakeConnection(scopes=[('synthetic-project', 'DE', [ASIN], ['key1'], SELECTED[3], 'sorftime-legacy')], state_rows=[sorf_state])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=False)
inserts = connection.params('INSERT INTO ops.refresh_request')
assert code == 0 and inserts[0][3:7] == ('sorftime-legacy', 'sorftime-legacy:product_ranking_trend_by_keyword', None, None)
assert dispatched[0]['scope']['provider'] == 'sorftime-legacy'
assert connection.params(FINISH_SQL)[0][3] == ['latest20Observations', km.NATURAL_GAP_POLICY]
assert inserts[0][-1] == [km.NATURAL_GAP_POLICY] and dispatched[0]['scope']['natural_check'] is True

connection = FakeConnection(manual_rows=[('kmq_new', 'synthetic-project', 'DE', 'sorftime-legacy', [km.NATURAL_GAP_POLICY])], state_rows=[sorf_state])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=True)
assert code == 0 and dispatched[0]['scope']['natural_check'] is True
assert connection.params(FINISH_SQL)[0][3] == ['latest20Observations', km.NATURAL_GAP_POLICY]
connection = FakeConnection(schema_ready=False)
try:
    run_pass(connection, [], manual=False)
except RuntimeError as exc:
    assert str(exc) == 'NATURAL_CHECK_MIGRATION_REQUIRED'
else:
    raise AssertionError('Missing check storage must stop before accepting or charging a run')
assert connection.params('INSERT INTO ops.refresh_request') == []

# An open request of the scope (for example a manual refresh still running at 09:00) makes the daily insert refuse:
# the scope is reported with the request that blocks it instead of silently disappearing for the whole day.
connection = FakeConnection(scopes=[('synthetic-project', 'DE', [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc')],
                            insert_rowcount=0, open_rows=[('kmq_9', 'manual')])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=False)
assert code == 0 and dispatched == []
skips = [line for line in lines if line.get('status') == 'skipped']
assert len(skips) == 1 and skips[0]['reason'] == 'OPEN_REQUEST', skips
assert skips[0]['openRequestId'] == 'kmq_9' and skips[0]['openChannel'] == 'manual', skips

# A manual request another pass already claimed is never processed twice and never retried.
connection = FakeConnection(manual_rows=[('kmq_1', 'synthetic-project', 'DE', 'xydc')], scopes=[SELECTED], claim=0)
dispatched = []
code, lines = run_pass(connection, dispatched, manual=True)
assert code == 0 and dispatched == []
assert [line['reason'] for line in lines if line.get('status') == 'skipped'] == ['ALREADY_CLAIMED'], lines
assert connection.params(FINISH_SQL) == [], 'a lost claim must not finalize the request of another pass'

# Paused or emptied after acceptance: no provider call, and the accepted request is closed explicitly instead of
# staying open and blocking the next daily run.
connection = FakeConnection(manual_rows=[('kmq_2', 'synthetic-project', 'DE', 'xydc')],
                            state_rows=[(False, [ASIN], ['key1'], [{'asin': ASIN, 'keyword': 'key1'}], 'xydc')])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=True)
assert dispatched == [], dispatched
assert connection.params(FINISH_SQL) == [('stopped', 'CONFIGURATION_CHANGED',
                                          'No provider call was made: the scope or its selection is no longer collectable.',
                                          ['notSent'], 'kmq_2')], connection.params(FINISH_SQL)
assert not [line for line in lines if line.get('event') == 'keywordMonitoring.complete'], 'no record without a run'

# A removed scope is a failure, not a silent success.
connection = FakeConnection(manual_rows=[('kmq_3', 'gone-project', 'DE', 'xydc')], state_rows=[])
dispatched = []
code, lines = run_pass(connection, dispatched, manual=True)
assert dispatched == [] and code == 1, (code, lines)
assert connection.params(FINISH_SQL) == [('failed', 'SCOPE_REMOVED',
                                          'No provider call was made: the scope or its selection is no longer collectable.',
                                          ['notSent'], 'kmq_3')]

# Anything that is not the boolean flag is refused before any work starts.
try:
    km.run(manual='scheduled')
except RuntimeError as invalid:
    assert str(invalid) == 'INVALID_ENTRY_FLAG', invalid
else:
    raise AssertionError('a non-boolean entry flag must be refused')


class EntryPath:
    """Fake interpreter path: the deployed venv already exists, so the entry does not re-exec."""

    def __init__(self, value='entry'):
        self.value = value

    def is_file(self):
        return True

    def absolute(self):
        return self

    def __str__(self):
        return '/ql/data/yfn-new-private/venv/bin/python'

    def __eq__(self, other):
        return isinstance(other, EntryPath)

    def __hash__(self):
        return 0


calls = []


def record_run(manual=False):
    calls.append(manual)
    return 'collected'


original_argv = sys.argv
try:
    # The flag reaches run() unchanged through the interpreter switch, and nothing else does.
    for argv, expected in ((['yfn_keyword_monitoring.py', '--manual'], True),
                           (['yfn_keyword_monitoring.py'], False)):
        sys.argv = list(argv)
        with patch.object(entry, 'Path', EntryPath), patch.object(km, 'run', record_run):
            assert entry.main() == 'collected'
        assert calls[-1] is expected, (argv, calls)
    # An unknown flag is refused by the parser instead of starting the daily pass.
    sys.argv = ['yfn_keyword_monitoring.py', '--scheduled']
    with patch.object(entry, 'Path', EntryPath), patch.object(km, 'run', record_run), \
            contextlib.redirect_stderr(io.StringIO()) as errors:
        try:
            entry.main()
        except SystemExit as exit_code:
            assert exit_code.code == 2, exit_code.code
        else:
            raise AssertionError('an unknown flag must not start any collection')
    assert calls == [True, False], calls
    assert 'unrecognized arguments' in errors.getvalue(), errors.getvalue()
finally:
    sys.argv = original_argv

print('PASS: accepted natural-gap policy binding, legacy source-only requests, native windows, Xiyou positions, real Sorftime doc/data and video '
      'positions, known empty text, source dates, the dual Accept header on both providers with JSON and SSE decoding, '
      'preserved non-2xx/MCP/business errors, single-send behaviour, enabled pair selection and source-change stop; and '
      'the entry contract: manual pass '
      'collects only pending channel=manual requests of the submitted scope without creating any row, daily pass '
      'creates one already-claimed schedule row per configured scope and reports an open request instead of '
      'vanishing, atomic claim prevents double processing, lock evidence only closes leftover processing rows, '
      'paused/removed scopes are closed without a provider call, the completion record names the exact request, and '
      '--manual is forwarded while an unknown flag is refused before any collection')