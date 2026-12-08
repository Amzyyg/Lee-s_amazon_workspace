"""Focused offline checks for range/day publishing and daily/phase separation."""
import ast
import copy
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from types import SimpleNamespace

from raw_plan import PlanError, base_requests, get, load_contracts, page_request, pagination_step, put, records, scope_key, validate_request, windows

root = Path(__file__).parent
for name in ('raw_range.py', 'raw_plan.py', 'raw_collect.py', 'yfn_raw.py'):
    ast.parse((root / name).read_text(encoding='utf-8'))
contracts = load_contracts()
runtime = {'first_start': '2026-08-24', 'first_end': '2026-10-22', 'daily_only': True, 'warehouse_ids': ['1'], 'last_complete_day': '2026-08-24'}
for code, days in [('074', 14), ('075', 14), ('177', 7), ('180', 7), ('066', 14)]:
    span = windows(contracts[code], runtime, date(2026, 10, 24), 'daily')
    assert len(span) == days and span[-1] == date(2026, 10, 23)
    assert len(windows(contracts[code], runtime, date(2026, 10, 24), 'initial')) == 60
assert len(windows(contracts['066'], {**runtime, 'daily_only': False}, date(2026, 10, 24), 'daily')) == 61

# Execute exactly the new module's functions without credentials, DB imports or network.
source = ast.parse((root / 'raw_range.py').read_text())
functions = [n for n in source.body if isinstance(n, ast.FunctionDef)]
class Text(str):
    def format(self, *args):
        return Text(str(self).format(*args))
class MemoryDb:
    def __init__(self):
        self.calls, self.next_id, self.payloads, self.published = [], 100, {}, []
    def execute(self, query, params):
        query = str(query)
        self.calls.append((query, params))
        if query.startswith('INSERT INTO raw.collection_batch'):
            self.next_id += 1
            return SimpleNamespace(fetchone=lambda: (self.next_id,))
        if query.startswith('INSERT INTO raw.api_'):
            if len(params) == 3:
                batch, request, payload = params
                page = 1
            else:
                batch, page, request, payload = params[:4]
            self.payloads[batch, page] = payload
        return SimpleNamespace(fetchone=lambda: None)
    @contextmanager
    def transaction(self):
        old = list(self.published)
        try:
            yield
        except Exception:
            self.published[:] = old
            raise
    @contextmanager
    def cursor(self, name):
        db = self
        class Cursor:
            def execute(self, query, params):
                _, batch, field, day = params
                self.rows = [(page, json.dumps([r for r in payload['data']['rows'] if r[field] == day]))
                             for (b, page), payload in db.payloads.items()
                             if b == batch and any(r[field] == day for r in payload['data']['rows'])]
            def __iter__(self):
                return iter(self.rows)
        yield Cursor()
class Api:
    def __init__(self, payload):
        self.payload, self.requests = payload, []
    def page(self, spec, body):
        self.requests.append(copy.deepcopy(body))
        return 200, self.payload
import json
import sys
sql = SimpleNamespace(SQL=Text, Identifier=lambda *parts: '.'.join(parts))
def publish(conn, spec, batch, account, scope_base, scope, pages, count):
    conn.published.append((scope, count, batch))
sys.modules['raw_collect'] = SimpleNamespace(publish=publish)
ns = dict(date=date, sql=sql, simplejson=SimpleNamespace(dumps=json.dumps, loads=lambda value, **kwargs: json.loads(value)), jsonb=lambda x: x, redact=lambda x: (x, []), PlanError=PlanError,
          get=get, put=put, page_request=page_request, pagination_step=pagination_step, records=records,
          scope_key=scope_key, validate_request=validate_request)
exec(compile(ast.Module(body=functions, type_ignores=[]), '<range-functions>', 'exec'), ns)
span = [date(2026, 10, 21), date(2026, 10, 22)]
for code in ('074', '075', '177', '180'):
    spec = contracts[code]
    field = spec['range_date_field']
    payload = {'code': 200, 'data': {'total': 1, 'page': 1, 'rows': [{field: '2026-10-22', 'extra': {'kept': 1}}]}, 'extraTopLevel': 'kept'}
    base, market = next(base_requests(spec, runtime, ['1'], span[0]))
    conn, api = MemoryDb(), Api(payload)
    ns['capture_range'](conn, api, spec, base, span, market, 'synthetic', runtime)
    assert len(api.requests) == 1
    assert [get(api.requests[0], f) for f in spec['date_fields']] == ['2026-10-21', '2026-10-22']
    assert conn.payloads[101, 1] == payload  # Complete original response, not a fabricated day response.
    assert [count for _, count, _ in conn.published] == [0, 1]
    assert conn.payloads[103, 1]['data']['rows'][0]['extra'] == {'kept': 1}
    assert all(scope.startswith(day.isoformat()) for (scope, _, _), day in zip(conn.published, span))
    bad = copy.deepcopy(payload)
    bad['data']['rows'][0][field] = '2026-10-20'
    conn = MemoryDb()
    try:
        ns['capture_range'](conn, Api(bad), spec, base, span, market, 'synthetic', runtime)
    except PlanError as exc:
        assert str(exc) == 'RANGE_RECORD_DATE_INVALID' and not conn.published
        assert conn.payloads[101, 1] == bad
    else:
        raise AssertionError('Out-of-window row published')
print('daily range checks passed: 4 interfaces, preserved raw, empty-day replacement, invalid-date rejection; no network/DB')
