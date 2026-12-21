"""Offline checks for the declared TOTAL_CHANGED scope restart. No network, DB or credentials."""
import io
import json
from datetime import date
from pathlib import Path

from raw_plan import PlanError, page_request, pagination_step, records, scope_key, validate_request, warehouse_scope_name

root = Path(__file__).parent
source = io.open(str(root / 'raw_collect.py'), encoding='utf-8').read()
start = source.index('def capture_pages(')
end = source.index('\n# Parent rows are read in bounded keyset batches')
fragment = source[start:end]
compile(fragment, '<capture>', 'exec')

contracts = json.loads(io.open(str(root / 'raw_contracts.json'), encoding='utf-8').read())['interfaces']
today = date(2026, 10, 24)


class SqlText(str):
    def format(self, *args):
        return SqlText(str(self).format(*args))


class Result:
    def __init__(self, value):
        self.value = value

    def fetchone(self):
        return self.value


class FakeConnection:
    """Records statements; hands out increasing batch ids to INSERT ... RETURNING batch_id."""
    def __init__(self):
        self.calls, self.next_batch = [], 101

    def execute(self, statement, params):
        text = str(statement)
        self.calls.append((text, params))
        if 'INSERT INTO raw.collection_batch' in text:
            batch, self.next_batch = self.next_batch, self.next_batch + 1
            return Result((batch,))
        return Result(None)

    def failed_batches(self):
        return [params for text, params in self.calls if "SET status='failed'" in text]


class ScriptedApi:
    """Source totals advance per request; the last total repeats, so a pass can stay consistent."""
    def __init__(self, totals):
        self.totals, self.requests = totals, []

    def page(self, spec, body):
        page = body['page']
        self.requests.append(page)
        total = self.totals[min(len(self.requests) - 1, len(self.totals) - 1)]
        start = (page - 1) * spec['page_size']
        count = max(0, min(spec['page_size'], total - start))
        return 200, {'code': 200, 'data': {'total': total, 'rows': [{'orders': 1}] * count}}


class EmptyRowsApi:
    def page(self, spec, body):
        return 200, {'code': 200, 'data': {'total': 500, 'rows': []}}


def run(spec_id, api):
    spec = dict([c for c in contracts if c['id'] == spec_id][0])
    published, events = [], []

    def publish(conn, spec, batch, account, scope_base, scope, pages, row_count):
        published.append({'batch': batch, 'pages': pages, 'rows': row_count})

    namespace = {'sql': type('Sql', (), {'SQL': SqlText, 'Identifier': lambda *parts: '.'.join(parts)}),
                 'json': json, 'PlanError': PlanError, 'page_request': page_request,
                 'pagination_step': pagination_step, 'records': records, 'scope_key': scope_key,
                 'warehouse_scope_name': warehouse_scope_name,
                 'validate_request': validate_request, 'jsonb': lambda value: value,
                 'redact': lambda payload: (payload, []), 'publish': publish,
                 'print': lambda text: events.append(json.loads(text))}
    exec(compile(fragment, '<capture>', 'exec'), namespace)
    conn = FakeConnection()
    base = {'groupByType': 'asin', 'showCurrencyType': 'YUAN',
            'beginDate': today.isoformat(), 'endDate': today.isoformat()}
    raised = None
    try:
        namespace['capture'](conn, api, spec, base, today, '4', 'synthetic-account', {})
    except PlanError as exc:
        raised = str(exc)
    return {'spec': spec, 'conn': conn, 'published': published, 'events': events, 'raised': raised}


# Only the contract that declares the restart may use it; the shared pagination guard stays in raw_plan.
assert [c['total_change_restarts'] for c in contracts if c['id'] == '072'] == [1]
assert not [c for c in contracts if c['id'] == '073' and 'total_change_restarts' in c]

# The observed drift: pages agree on 748, then the source reports 749 on the next page.
drift_api = ScriptedApi([748, 749])
drift = run('072', drift_api)
assert drift['raised'] is None, drift['raised']
assert drift['events'][0]['status'] == 'restart_after_total_changed' and drift['events'][0]['restarts'] == 1
assert drift['events'][-1]['status'] == 'published'
assert len(drift['published']) == 1 and drift['published'][0]['rows'] == 749 and drift['published'][0]['pages'] == 8
assert [params[0] for params in drift['conn'].failed_batches()] == ['TOTAL_CHANGED']
assert drift['conn'].failed_batches()[0][1] == 101 and drift['published'][0]['batch'] == 102
# The restarted scope re-reads page 1 instead of continuing the abandoned page sequence.
assert drift_api.requests == [1, 2, 1, 2, 3, 4, 5, 6, 7, 8], drift_api.requests

# One declared restart only: a second drift fails the scope instead of looping.
exhausted = run('072', ScriptedApi([748, 749, 749, 750]))
assert exhausted['raised'] == 'TOTAL_CHANGED', exhausted['raised']
assert exhausted['published'] == [] and len(exhausted['conn'].failed_batches()) == 2
assert [params[0] for params in exhausted['conn'].failed_batches()] == ['TOTAL_CHANGED', 'TOTAL_CHANGED']

# A contract without the declaration keeps the previous single attempt.
undeclared = run('073', ScriptedApi([748, 749]))
assert undeclared['raised'] == 'TOTAL_CHANGED', undeclared['raised']
assert undeclared['published'] == [] and len(undeclared['conn'].failed_batches()) == 1

# The restart covers a moved total only; an incomplete page is still a hard failure.
incomplete = run('072', EmptyRowsApi())
assert incomplete['raised'] == 'PAGINATION_INCOMPLETE', incomplete['raised']
assert incomplete['published'] == [] and len(incomplete['conn'].failed_batches()) == 1
print(json.dumps({'restart_checks': 'passed', 'erp_requests': 0, 'database_connections': 0}))
