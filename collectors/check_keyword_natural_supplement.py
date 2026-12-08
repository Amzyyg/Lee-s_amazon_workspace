"""Natural-gap supplement checks. Production orchestration/parsers; synthetic transport/storage only."""
import json
from datetime import date, timedelta
from unittest.mock import patch
import keyword_monitoring as km

DAY = date(2026, 11, 5)
DAYS = [DAY - timedelta(days=4-i) for i in range(5)]
ASIN = 'B012345678'
SCOPE = {'project': 'p', 'site': 'DE', 'provider': 'sorftime-legacy', 'natural_check': True}


class Cursor:
    def __init__(self, rows=()):
        self.rows = list(rows)
    def fetchone(self):
        return self.rows[0] if self.rows else None
    def fetchall(self):
        return self.rows


class Connection:
    def __init__(self, saved=(), missing_key=None):
        # project, site, ASIN, keyword, day, position, provider, total, page, index
        self.observations = list(saved)
        self.missing_key = missing_key
        self.checks, self.usage, self.queries = [], [], []
    def execute(self, sql, params=()):
        if sql.startswith('SELECT credential_id'):
            return Cursor([] if params[0] == self.missing_key else [('credential', 'synthetic-secret')])
        if sql.startswith('INSERT INTO core.keyword_rank_observation'):
            self.observations.append(tuple(params[1:11]))
        elif sql.startswith('SELECT DISTINCT source_date'):
            assert "position_type='or'" in sql and "provider_id IN ('sorftime-legacy','xydc')" in sql
            assert 'source_date BETWEEN %s AND %s' in sql and 'total_rank IS NOT NULL OR page IS NOT NULL OR page_rank IS NOT NULL' in sql
            self.queries.append(params)
            project, site, asin, keyword, start, end = params
            return Cursor([(r[4],) for r in self.observations
                           if r[:4] == (project, site, asin, keyword) and r[5] == 'or'
                           and r[6] in ('sorftime-legacy', 'xydc') and start <= r[4] <= end
                           and any(value is not None for value in r[7:10])])
        elif sql.startswith('INSERT INTO ops.keyword_natural_check'):
            self.checks.append(params)
        elif sql.startswith('INSERT INTO ops.usage_ledger'):
            self.usage.append(params)
        else:
            raise AssertionError('Unexpected database statement in bounded check')
        return Cursor()
    def commit(self):
        pass


class Client:
    last_text = '{}'
    def __init__(self, response):
        self.response = response
        self.calls = []
    def call(self, args):
        self.calls.append(args)
        return self.response


def sorftime(days=(), videos=()):
    data = [{'page': 'Page 2', 'position': 'Pos 31/57', 'position_name': kind, 'time': str(day)+' 05:10'}
            for kind, dates in [('Organic', days), ('Video Ad', videos)] for day in dates]
    return 200, {'result': {'content': [{'type': 'text', 'text': json.dumps({'doc': {}, 'data': data})}]}}, None, True


def xiyou(days=()):
    data = {'status': 200, 'cost_credits': 1, 'data': {'country': 'DE', 'asin': ASIN, 'searchTerm': 'key1',
            'trends': [{'date': str(day), 'displayPositions': [{'displayPosition': 'or', 'totalRank': 7, 'page': 1, 'pageRank': 7}]} for day in days]}}
    return 200, {'result': {'structuredContent': data}}, None, True


def stored(day, kind='or', provider='xydc', asin=ASIN, keyword='key1', project='p', site='DE', values=(7, 1, 7)):
    return (project, site, asin, keyword, day, kind, provider, *values)


def exercise(primary, secondary, saved=(), scope=None, guard=None, missing_key=None):
    conn = Connection(saved, missing_key)
    clients = {('sorftime-legacy', 'synthetic-secret'): Client(primary), ('xydc', 'synthetic-secret'): Client(secondary)}
    raw = []
    def record(*args):
        raw.append({'provider': args[3], 'number': args[2], 'arguments': args[6], 'from': args[7]['date'], 'to': args[8]})
        return len(raw)
    with patch.object(km, 'record_raw', side_effect=record):
        result = km.collect_pair(conn, clients, 'request', scope or SCOPE, ASIN, 'key1', DAY, 0, guard)
    return conn, clients, raw, result


# All natural dates exist; no video observations at all must NOT trigger supplementation.
conn, clients, raw, result = exercise(sorftime(DAYS), xiyou(DAYS))
assert [r['provider'] for r in raw] == ['sorftime-legacy'] and result == (1, None, False)
assert clients[('xydc', 'synthetic-secret')].calls == [] and conn.checks[0][5:7] == ([], False)

# The requested example: natural gaps trigger ONE five-day Xiyou call, filling November 3 but not inventing 4/5.
conn, clients, raw, result = exercise(sorftime(DAYS[:2], [DAY]), xiyou(DAYS[:3]))
assert [r['provider'] for r in raw] == ['sorftime-legacy', 'xydc'] and [r['number'] for r in raw] == [1, 2]
assert result == (2, None, False) and conn.checks[0][3:7] == (DAYS[0], DAY, DAYS[3:], True)
assert raw[0]['from'] is None and raw[0]['to'] is None and raw[0]['arguments']['page'] == 1
assert raw[1]['arguments']['start_date'] == '2026-11-01' and raw[1]['arguments']['end_date'] == '2026-11-05'
assert len(clients[('xydc', 'synthetic-secret')].calls) == 1 and len(conn.usage) == 2
assert {r[4] for r in conn.observations if r[5] == 'or'} == set(DAYS[:3])
assert [row[3] for row in conn.usage] == ['sorftime-legacy', 'xydc']

# Video dates do not cover natural gaps, nor do other ASINs/keywords/projects/sites or null rank records.
noise = [stored(day, kind='sbv') for day in DAYS]
noise += [stored(day, asin='B999999999') for day in DAYS]
noise += [stored(day, keyword='other') for day in DAYS]
noise += [stored(day, project='other') for day in DAYS]
noise += [stored(day, site='FR') for day in DAYS]
noise += [stored(day, values=(None, None, None)) for day in DAYS]
noise += [stored(DAYS[0]-timedelta(days=1)), stored(DAY+timedelta(days=1))]
conn, clients, raw, result = exercise(sorftime(videos=DAYS), xiyou(), noise)
assert len(raw) == 2 and conn.checks[0][5] == DAYS

# Existing history from either source covers the window; no redundant supplement after an empty primary response.
conn, clients, raw, result = exercise(sorftime(), xiyou(), [stored(day) for day in DAYS])
assert len(raw) == 1 and conn.checks[0][5] == []

# Xiyou-selected scopes never call Sorftime in reverse, even while two days remain missing.
conn, clients, raw, result = exercise(sorftime(DAYS), xiyou(DAYS[:3]), scope={**SCOPE, 'provider': 'xydc'})
assert [r['provider'] for r in raw] == ['xydc'] and not clients[('sorftime-legacy', 'synthetic-secret')].calls
assert conn.checks[0][5:7] == (DAYS[3:], False)

# Legacy accepted requests lack the new policy: keep one source, no new check and no extra call.
conn, clients, raw, result = exercise(sorftime(), xiyou(DAYS), scope={k:v for k,v in SCOPE.items() if k != 'natural_check'})
assert len(raw) == 1 and conn.checks == [] and conn.queries == []

# A primary failure can be supplemented once; both evidence/usage records survive independently.
error = (503, None, 'HTTP_503', True)
conn, clients, raw, result = exercise(error, xiyou(DAYS))
assert result == (2, None, False) and conn.checks[0][5:] == ([], True, 'HTTP_503', None)
assert conn.usage[0][7] == 'failed' and conn.usage[1][7] == 'succeeded'

# Supplement failures are not retried and never produce zero ranks for missing days.
conn, clients, raw, result = exercise(sorftime(DAYS[:2]), error)
assert result == (2, 'HTTP_503', False) and conn.checks[0][5:] == (DAYS[2:], True, None, 'HTTP_503')
assert len(clients[('xydc', 'synthetic-secret')].calls) == 1

# Missing supplementary credentials are recorded as notSent, not charged and not falsely described as noData.
conn, clients, raw, result = exercise(sorftime(DAYS[:2]), xiyou(DAYS), missing_key='xydc')
assert result == (2, 'CREDENTIALS_MISSING', False) and conn.checks[0][-1] == 'CREDENTIALS_MISSING'
assert clients[('xydc', 'synthetic-secret')].calls == []
assert conn.usage[1][7] == 'notSent' and conn.usage[1][10:12] == (0, 'notCharged')

# A source/pair change after the primary stops before supplementary transport; primary evidence remains.
checks = iter([True, True, False])
conn, clients, raw, result = exercise(sorftime(DAYS[:2]), xiyou(DAYS), guard=lambda: next(checks))
assert len(raw) == 1 and result == (1, None, True) and conn.checks == []
assert conn.observations and clients[('xydc', 'synthetic-secret')].calls == []

# If already disabled, no call and no fabricated check/failure row.
conn, clients, raw, result = exercise(sorftime(), xiyou(), guard=lambda: False)
assert result == (0, None, True) and raw == [] and conn.checks == []

# Crossing a month uses exactly D-4..D, not a day-of-month shortcut.
conn = Connection()
assert km.missing_natural_dates(conn, SCOPE, ASIN, 'key1', date(2026, 12, 2)) == [date(2026, 11, 28)+timedelta(days=i) for i in range(5)]
print('PASS: natural-only five-day coverage, one bounded supplement, existing history reuse, exact scope, no reverse fallback, legacy budget, transport/notSent evidence, source-change stop and month boundary; no network or real DB')
