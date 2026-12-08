"""Offline checks only. Never import raw_collect/collect, open credentials, DB or network."""
import ast
import copy
import json
from datetime import date
from functools import partial
from pathlib import Path
from contracts import ContractError
from raw_plan import (PlanError, base_requests, dependency_requests, load_contracts, page_request,
                      pagination_step, records, scope_key, validate_request, warehouse_scope_name, windows)

root = Path(__file__).parent
for filename in ('raw_plan.py', 'raw_collect.py', 'yfn_raw.py', 'collect.py'):
    ast.parse((root / filename).read_text(encoding='utf-8'))
contracts = load_contracts()
assert len(contracts) == 98
assert len({s['table'] for s in contracts.values()}) == 98
assert not {'096','140','141','055', '056', '078', '184', '185', '186', '187', '188', '189'} & contracts.keys()
# Policy is enforced even if a future generated contract accidentally includes a write/excluded endpoint.
from raw_plan import validate_catalog
decisions = json.loads((root / 'raw_scope_decisions.json').read_text(encoding='utf-8'))
assert decisions['query_only'] is True
assert not set(decisions['excluded_interfaces']) & contracts.keys()
for mutation in ({'id':'025'}, {'endpoint':'/middle/base/rate/update'}, {'access_mode':'write'},
                 {'endpoint':'/purchase/srm/quickInbound/confirm/V2'}, {'dependency':{'parent':'082'}}):
    candidate = {**contracts['012'], **mutation}
    try:
        validate_catalog({'interfaces':[candidate]}, decisions)
    except PlanError:
        pass
    else:
        raise AssertionError('Unsafe/excluded contract accepted')
runtime = json.loads((root / 'raw_runtime.json').read_text())
assert runtime['execution_enabled'] is False
assert runtime['allowed_interfaces'] == []
assert runtime['phase_id'] == 'initial-60d-2026-10-23'
assert len(windows(contracts['070'], runtime, date(2026, 10, 23), 'initial')) == 60
# Preserve a stable synthetic fixture for unit assertions, independent of operational dates.
runtime = {**runtime, 'first_start': '2026-09-23', 'first_end': '2026-10-22'}
runtime['warehouse_ids'] = ['100', '200']  # synthetic identifiers, not real scopes
runtime['domestic_transit_warehouse_ids'] = ['300', '400']  # synthetic identifiers, not real scopes
runtime['scope_confirmed'] = True
sample = {'id': 11, 'code': 'synthetic', 'marketId': 4, 'orderId': 'synthetic-order',
          'shipWarehouseId': 100, 'sku': 'synthetic', 'cdCode': 'synthetic', 'shipmentId': 'synthetic',
          'foOrderCode': 'synthetic', 'attributeName': 'synthetic'}
request_count = 0
for spec in contracts.values():
    days = windows(spec, runtime, date(2026, 10, 23), 'initial')
    if spec['policy'] == 'D':
        assert len(days) == 30
    if spec['policy'] in ('S', 'L'):
        assert days == [None]
    if spec['dependency']:
        bases = [(b, None) for b in dependency_requests(spec, sample, runtime)]
    else:
        bases = list(base_requests(spec, runtime, ['4', '5'], days[0]))
    assert bases, spec['id']
    for base, market in bases:
        request = page_request(spec, base, 1, 0)
        validate_request(spec, request)
        if spec['policy'] == 'D':
            values = [str(__import__('raw_plan').get(request, p))[:10] for p in spec['date_fields']]
            assert values[0] == values[1], spec['id']
        if spec['policy'] == 'S':
            assert not spec['date_fields']
        request_count += 1
    if spec['dependency']:
        assert spec['dependency']['parent'] in contracts

# Rolling days preserve date identity and exclude today.
spec = contracts['070']
rolling = windows(spec, runtime, date(2026, 10, 23), 'daily')
assert rolling == [date(2026, 10, 9 + i) for i in range(14)]
request1 = next(base_requests(spec, runtime, ['4'], date(2026, 10, 1)))[0]
request2 = next(base_requests(spec, runtime, ['4'], date(2026, 10, 2)))[0]
assert scope_key(spec, request1, date(2026, 10, 1))[1] != scope_key(spec, request2, date(2026, 10, 2))[1]
assert scope_key(spec, request1, date(2026, 10, 1)) == scope_key(spec, request1, date(2026, 10, 1))
# One interface can hold disjoint warehouse groups as separate publication scopes. The pre-existing
# scope must keep its ids and its scope key, so adding a group cannot republish or duplicate it, and a
# declared scope is planned as its own request instead of one merged warehouse list.
scoped = [body for body, _ in base_requests(contracts['107'], runtime, ['4'], None)]
assert scoped == [{'filterQuantity': False, 'warehouseIds': [100, 200]},
                  {'filterQuantity': False, 'warehouseIds': [300, 400]}], 'warehouse scopes are not planned one request each'
assert scoped[0] == next(base_requests({**contracts['107'], 'warehouse_scopes': None,
                                        'bindings': {'warehouseIds': 'warehouse_ids'}}, runtime, ['4'], None))[0]
assert scope_key(contracts['107'], scoped[0], None)[1] != scope_key(contracts['107'], scoped[1], None)[1]
assert warehouse_scope_name(contracts['107'], scoped[0], runtime) == 'fba'
assert warehouse_scope_name(contracts['107'], scoped[1], runtime) == 'domestic_transit'
assert warehouse_scope_name(contracts['070'], next(base_requests(contracts['070'], runtime, ['4'], None))[0], runtime) is None
empty_scope = {**runtime, 'domestic_transit_warehouse_ids': []}
try:
    list(base_requests(contracts['107'], empty_scope, ['4'], None))
except PlanError as error:
    assert str(error) == 'EXPLICIT_WAREHOUSES_REQUIRED'
else:
    raise AssertionError('Empty declared warehouse scope accepted')
assert windows(contracts['173'], runtime, date(2026, 10, 23), 'daily') == [date(2026, 9, 1), date(2026, 10, 1)]
assert windows(contracts['028'], runtime, date(2026, 10, 23), 'daily') == [None]

# Full pagination, nested total and failures cannot masquerade as successful empty pages.
payload = {'code': 200, 'data': {'total': 2, 'rows': [{'marketListVos': [{}, {}]}]}}
current = records(contracts['009'], payload)
assert pagination_step(contracts['009'], payload, current, 0, None, 1, 0)[0] is True
for payload in [{'data': {'total': 3, 'rows': []}}, {'data': {'total': -1, 'rows': []}}]:
    try:
        pagination_step(contracts['070'], payload, records(contracts['070'], payload), 0, None, 1, 0)
    except PlanError:
        pass
    else:
        raise AssertionError('Incomplete page accepted')
# Run the SP request builder without executing the collector's module-level imports.
collect_tree = ast.parse((root / 'collect.py').read_text(encoding='utf-8'))
sp_builder = next(n for n in collect_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'page_request')
sp_namespace = {'ContractError': ContractError}
exec(compile(ast.Module(body=[sp_builder], type_ignores=[]), '<isolated-sp-request>', 'exec'), sp_namespace)
ad_day = date(2026, 10, 1)
ad_base = {'marketId': 4, 'startDataDate': ad_day.isoformat(), 'endDataDate': ad_day.isoformat()}
raw_builder = partial(page_request, {**contracts['040'], 'page_size': 25}, {**ad_base, 'nextId': 99})
legacy_builder = partial(sp_namespace['page_request'], 'sp_campaign', ad_day, '4', ['4'])
for build, error_type, count in ((raw_builder, PlanError, 25), (legacy_builder, ContractError, 100)):
    for first_cursor in (None, 0):
        assert build(1, first_cursor) == {**ad_base, 'count': count}
    next_id = 9223372036854775806
    assert build(2, next_id) == {**ad_base, 'count': count, 'nextId': next_id}
    for invalid_cursor in (-1, False, True):
        try:
            build(2, invalid_cursor)
        except error_type:
            pass
        else:
            raise AssertionError(f'Invalid cursor accepted: {invalid_cursor!r}')

try:
    pagination_step(contracts['040'], {'data': [{}] * 100, 'extObj': 0}, [({}, ['data',str(i)]) for i in range(100)], 0, None, 1, 0)
except PlanError:
    pass
else:
    raise AssertionError('Stalled cursor accepted')
# Verified upstream terminal page: fewer than count rows and no extObj is complete.
assert pagination_step(contracts['040'], {'data':[{}] * 77}, [({},['data',str(i)]) for i in range(77)], 0, None, 1, 0)[0]
assert pagination_step(contracts['040'], {'data':[{}] * 100,'extObj':'9223372036854775806'}, [({},['data',str(i)]) for i in range(100)], 0, None, 1, 0)[3] == 9223372036854775806
# Runtime entry checks the closed switch before importing the collector or reading secrets.
entry = (root / 'yfn_raw.py').read_text()
assert entry.index("runtime.get('execution_enabled')") < entry.index('from raw_collect import run')
# Exercise the actual publisher with an in-memory transaction recorder, not a database.
from contextlib import contextmanager
from types import SimpleNamespace
source = ast.parse((root / 'raw_collect.py').read_text())
publisher = next(n for n in source.body if isinstance(n, ast.FunctionDef) and n.name == 'publish')
class SqlText(str):
    def format(self, *args):
        return SqlText(str(self).format(*args))
class MemoryConnection:
    def __init__(self, fail=False):
        self.calls, self.committed, self.rolled_back, self.fail = [], False, False, fail
    @contextmanager
    def transaction(self):
        try:
            yield
            self.committed = True
        except Exception:
            self.calls = []
            self.rolled_back = True
            raise
    def execute(self, statement, params):
        self.calls.append((str(statement), params))
        if self.fail and str(statement).startswith('INSERT INTO raw.current_batch'):
            raise RuntimeError('synthetic publication failure')
        return SimpleNamespace(fetchone=lambda: (7,))
namespace = {'sql': SimpleNamespace(SQL=SqlText, Identifier=lambda *parts: '.'.join(parts)), 'PlanError': PlanError}
exec(compile(ast.Module(body=[publisher], type_ignores=[]), '<isolated-publisher>', 'exec'), namespace)
conn = MemoryConnection()
namespace['publish'](conn, contracts['070'], 8, 'synthetic', '{}', '2026-10-01:{}', 1, 0)
assert conn.committed
assert conn.calls[-1] == ('DELETE FROM raw.api_070_productanalyzemultiindex_page WHERE batch_id=%s', (7,))
assert conn.calls[-2][1] == ('product_performance', 'synthetic', '2026-10-01:{}', 8)
failed = MemoryConnection(fail=True)
try:
    namespace['publish'](failed, contracts['070'], 8, 'synthetic', '{}', '2026-10-01:{}', 1, 0)
except RuntimeError:
    assert failed.rolled_back and not failed.committed and not failed.calls
else:
    raise AssertionError('Publication failure accepted')
# Restart after a long pause fills the gap instead of losing days outside the rolling window.
gap_runtime = {**runtime, 'last_complete_day': '2026-10-01'}
assert windows(contracts['070'], gap_runtime, date(2026, 10, 23), 'daily')[0] == date(2026, 10, 2)
assert windows(contracts['173'], {**runtime, 'last_complete_day': '2026-08-31'}, date(2027, 1, 3), 'daily')[0] == date(2026, 9, 1)
print(json.dumps({'offline_checks': 'passed', 'interfaces': 97, 'synthetic_requests': request_count,
                  'network_calls': 0, 'database_connections': 0, 'collector_executions': 0}))
