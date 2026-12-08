"""Offline checks for the 072 category backfill. No database, no ERP request, no credentials.

The task module imports psycopg and the tunnel only inside main(), so the pure logic can be exercised here
against a fake connection: statement extraction, batch-id validation, the pointer pin, the dry run, candidate
ELIGIBILITY (a batch with nothing fillable must not stay pending), the persisted cursor and the preflight
verdict. The row-number alignment is proven from the real raw_plan.records() source, not from a copy of it.
"""
import io
import json
import os
import tempfile
from pathlib import Path

import backfill_sales_category as task

folder = Path(__file__).resolve().parent
sql_file = folder.parent / 'database' / 'backfills' / '0001_sales_category_072.sql'
plan_file = folder / 'raw_plan.py'


class PlanError(RuntimeError):
    pass


def source_between(text, start_marker, end_marker):
    start = text.index(start_marker)
    return text[start:text.index(end_marker, start)]


# The real record/projection path helpers, taken verbatim from raw_plan.py.
plan_source = io.open(str(plan_file), encoding='utf-8').read()
plan = {'PlanError': PlanError}
exec(compile(source_between(plan_source, 'def get(', 'def put('), '<plan-get>', 'exec'), plan)
exec(compile(source_between(plan_source, 'def records(', 'def pagination_step('), '<plan-records>', 'exec'), plan)
get, records = plan['get'], plan['records']


class Result:
    def __init__(self, row=None, rows=None, rowcount=0):
        self.row = row
        self.rows = rows if rows is not None else ([] if row is None else [row])
        self.rowcount = rowcount

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeConnection:
    """Records every statement and replays queued results in order."""

    def __init__(self, results):
        self.results = list(results)
        self.statements = []
        self.commits = 0

    def execute(self, statement, params=None):
        self.statements.append((str(statement), params))
        return self.results.pop(0) if self.results else Result()

    class _Transaction:
        def __init__(self, owner):
            self.owner = owner

        def __enter__(self):
            return self.owner

        def __exit__(self, *exc):
            self.owner.commits += 1
            return False

    def transaction(self):
        return FakeConnection._Transaction(self)


def updates(connection):
    return [text for text, _ in connection.statements if 'UPDATE core.reporting_sales_daily' in text]


# 1. Row alignment: the fact row_no is the 1-based position, so it equals WITH ORDINALITY, not ordinality-1.
spec = {'record_path': 'data.rows', 'total_path': 'data.total', 'response_kind': 'array'}
payload = {'data': {'total': 3, 'rows': [{'asin': 'A'}, {'asin': 'B'}, {'asin': 'C'}]}}
positions = [(start, row, path) for start, (row, path) in enumerate(records(spec, payload), start=1)]
assert [(start, path[-1]) for start, _, path in positions] == [(1, '0'), (2, '1'), (3, '2')], positions
for start, row, path in positions:
    assert start == int(path[-1]) + 1, (start, path)

statement = task.statement_text()
low_statement = statement.lower()
assert 'ordinality - 1' not in low_statement and 'ordinality-1' not in low_statement
assert 'r.ordinality::int as row_no' in low_statement, 'row_no must be the 1-based ordinality'

# 2. The single statement the task executes is the page-wise update, never a row-by-row JSON lookup.
assert low_statement.count('update core.reporting_sales_daily') == 1
assert statement.count(task.PLACEHOLDER) == 1
for forbidden in ('delete ', 'truncate', 'drop ', 'alter table', 'insert into', 'grant '):
    assert forbidden not in low_statement, forbidden
for required in ('with ordinality', 'jsonb_array_elements', "jsonb_typeof(r.value -> 'category') = 'string'",
                 'f.category is null', 'raw.current_batch', "b.status = 'published'", "i.interface_code = '072'",
                 'set category = expanded.category', 'expanded.asin is not distinct from f.asin',
                 "r.value ->> 'asin' as asin"):
    assert required in low_statement, required

# 3. The whole SQL file is aligned and keeps its guards.
raw_text = io.open(str(sql_file), encoding='utf-8').read().lower()
raw_file = '\n'.join(line for line in raw_text.split('\n') if not line.strip().startswith('--'))
assert 'raw_path' not in raw_file, 'the slow per-fact raw_path join is still present'
assert 'ordinality - 1' not in raw_file, 'the off-by-one row number is still in the SQL file'
assert raw_file.count('r.ordinality::int as row_no') == 2
assert raw_file.count('is not distinct from') >= 2
assert 'begin;' in raw_file and 'commit;' in raw_file and 'for share of c' in raw_file
for note in ('751', '338'):
    assert note in raw_text, 'the expected batch 68662 shape is missing: ' + note

# 4. Candidate ELIGIBILITY: a batch is pending only when a NULL fact has a usable raw category.
eligibility = task.ELIGIBLE_SQL.lower()
assert 'jsonb_typeof(r.value->\'category\')=\'string\'' in eligibility.replace(' ', '')
assert "btrim(coalesce(r.value->>'category',''))<>''" in eligibility.replace(' ', '').replace('"', "'")
assert 'exists (select 1 from core.reporting_sales_daily f' in eligibility
assert 'f.category is null' in eligibility
assert 'with ordinality' in eligibility, 'the scan must expand each page once, not per fact'
assert 'c.batch_id>%s' in eligibility, 'the scan must be bounded by a cursor'
assert 'limit %s' in eligibility
# The informational NULL count exists but is a different query, so it can never define the backlog.
assert 'FACTS_WITHOUT_CATEGORY_SQL' in dir(task)

# 5. The statement file resolves next to the scripts first, then from the repository layout.
resolved = task.statement_path()
assert resolved.is_file() and resolved.name == task.STATEMENT_NAME
assert task.statement_text(resolved) == statement
saved_candidates = task.STATEMENT_CANDIDATES
task.STATEMENT_CANDIDATES = (task.STATEMENT_CANDIDATES[0].with_name('does-not-exist.sql'),)
try:
    task.statement_path()
except task.BackfillError as exc:
    assert str(exc) == 'STATEMENT_FILE_MISSING', str(exc)
else:
    raise AssertionError('a missing statement file must fail loudly')
finally:
    task.STATEMENT_CANDIDATES = saved_candidates

# 6. Only a positive integer batch id is substituted.
assert task.substitute_batch('x ' + task.PLACEHOLDER + ' y', 68662) == 'x 68662 y'
for bad in (0, -1, '68662', True, None, 3.0):
    try:
        task.substitute_batch('x ' + task.PLACEHOLDER + ' y', bad)
    except task.BackfillError:
        pass
    else:
        raise AssertionError('accepted batch id ' + repr(bad))

# 7. A current published batch is pinned first and then updated, in one transaction.
current = FakeConnection([Result(row=(1,)), Result(rowcount=338)])
assert task.apply_batch(current, statement, 68662) == {'batch': 68662, 'status': 'updated', 'rows': 338}
assert current.commits == 1 and len(current.statements) == 2
assert 'for share of c' in current.statements[0][0].lower() and current.statements[0][1] == (68662,)
assert 'update core.reporting_sales_daily' in current.statements[1][0].lower()
assert 'is not distinct from f.asin' in current.statements[1][0].lower()

# 8. A retired batch, a dry run and an invalid id never write.
stale = FakeConnection([Result(row=None)])
assert task.apply_batch(stale, statement, 68662) == {'batch': 68662, 'status': 'skipped_not_current'}
assert updates(stale) == []
dry = FakeConnection([Result(row=(1,)), Result(row=(12,))])
assert task.apply_batch(dry, statement, 68662, dry_run=True) == {
    'batch': 68662, 'status': 'dry_run', 'facts_without_category': 12}
assert updates(dry) == []
empty = FakeConnection([])
for bad in (0, -3, '68662'):
    try:
        task.apply_batch(empty, statement, bad)
    except task.BackfillError:
        pass
    else:
        raise AssertionError('accepted batch id ' + repr(bad))
assert empty.statements == []

# 9. The eligible scan passes the cursor, the scan bound and the fill limit, and counts nothing else.
listing = FakeConnection([Result(rows=[(68662,), (68671,)])])
assert task.eligible_batches(listing, 68600, 50, 20) == [68662, 68671]
assert listing.statements[0][1] == (68600, 50, 20)
for bad_scan, bad_limit in ((0, 20), (50, 0), (-5, 20), (50, -1)):
    try:
        task.eligible_batches(listing, 0, bad_scan, bad_limit)
    except task.BackfillError:
        pass
    else:
        raise AssertionError('accepted scan/limit ' + repr((bad_scan, bad_limit)))
for bad_cursor in (-1, '68662', None):
    try:
        task.eligible_batches(listing, bad_cursor, 50, 20)
    except task.BackfillError:
        pass
    else:
        raise AssertionError('accepted cursor ' + repr(bad_cursor))

# 10. The cursor persists across runs and round-trips, so a long scan can resume instead of restarting.
handle, cursor_path = tempfile.mkstemp(suffix='.json')
os.close(handle)
os.unlink(cursor_path)
assert task.load_cursor(cursor_path) == 0, 'a missing progress file means the oldest batch'
assert task.save_cursor(68671, cursor_path) == 68671
assert task.load_cursor(cursor_path) == 68671
io.open(cursor_path, 'w', encoding='utf-8').write(json.dumps({'last_batch_id': 'oops'}))
try:
    task.load_cursor(cursor_path)
except task.BackfillError as exc:
    assert str(exc) == 'CURSOR_INVALID', str(exc)
else:
    raise AssertionError('a malformed cursor must fail loudly')
for bad in (-1, '68671', None):
    try:
        task.save_cursor(bad, cursor_path)
    except task.BackfillError:
        pass
    else:
        raise AssertionError('saved cursor ' + repr(bad))
os.unlink(cursor_path)

# 11. Preflight: the verdict blocks misalignment, re-runs and ASIN mismatches, and reports what the source
#     itself cannot fill (which is not a backlog).
preflight_sql = task.PREFLIGHT_SQL.lower()
assert 'r.ordinality::int as row_no' in preflight_sql
assert 'full join' in preflight_sql and 'facts_without_raw_row' in preflight_sql
assert 'facts_without_raw_category' in preflight_sql
assert 'is not distinct from' in preflight_sql and 'is distinct from' in preflight_sql
clean = FakeConnection([Result(row=(8, 751, 338, 413, 0, 0, 338, 0, 0))])
report = task.preflight(clean, 68662)
assert report == {'batch': 68662, 'status': 'preflight', 'pages': 8, 'raw_rows': 751, 'facts': 338,
                  'raw_rows_without_fact': 413, 'facts_without_raw_row': 0, 'facts_already_set': 0,
                  'would_update': 338, 'facts_without_raw_category': 0, 'path_mismatches': 0,
                  'safe_to_run': True, 'eligible': True}, report
assert clean.statements[0][1] == (68662, 68662)
sourceless = task.preflight(FakeConnection([Result(row=(8, 751, 338, 413, 0, 0, 0, 338, 0))]), 68662)
assert sourceless['eligible'] is False and sourceless['would_update'] == 0, 'a batch with no raw category is finished'
assert task.preflight(FakeConnection([Result(row=(8, 751, 338, 413, 338, 0, 0, 0, 0))]), 68662)['safe_to_run'] is False
assert task.preflight(FakeConnection([Result(row=(8, 751, 338, 413, 0, 0, 338, 0, 3))]), 68662)['safe_to_run'] is False
assert task.preflight(FakeConnection([Result(row=(8, 751, 338, 413, 0, 338, 0, 0, 0))]), 68662)['safe_to_run'] is False

# 12. The informational NULL count is separate from the backlog definition.
assert 'FACTS_WITHOUT_CATEGORY_SQL' in dir(task) and 'f.category is null' in task.FACTS_WITHOUT_CATEGORY_SQL.lower()
assert 'limit' not in task.FACTS_WITHOUT_CATEGORY_SQL.lower(), 'the informational count must not drive the backlog'

print(json.dumps({'backfill_checks': 'passed', 'row_no': 'ordinality (1-based)',
                  'eligibility': 'raw category required', 'cursor': 'persisted and validated',
                  'erp_requests': 0, 'database_connections': 0}))
