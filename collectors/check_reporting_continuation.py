"""Offline checks of the finite, fair projection pass: no DB, SSH, ERP or collector run."""
import ast
import contextlib
import io
import json
import sys
import tempfile
from pathlib import Path

import argparse

from raw_plan import PlanError

WANTED_FUNCTIONS = {'error_code', 'cli_config', 'batch_cap', 'attempt_limit', 'resolve_authorization',
                    'load_cursor', 'save_cursor', 'pass_window', 'next_cursor', 'run_pass'}
WANTED_CONSTANTS = {'DEFAULT_BATCH_CAP', 'PROJECTION_CONFIG', 'PROGRESS_FILE',
                    '_SELECT', 'CANDIDATE_SQL', 'WRAP_SQL', 'PENDING_SQL'}
source_path = Path(__file__).with_name('reporting_project.py')
source = ast.parse(source_path.read_text())
nodes = [n for n in source.body if (isinstance(n, ast.FunctionDef) and n.name in WANTED_FUNCTIONS)
         or (isinstance(n, ast.Assign) and any(getattr(t, 'id', None) in WANTED_CONSTANTS for t in n.targets))]
namespace = {'json': json, 'os': __import__('os'), 'sys': sys, 'Path': Path, 'PlanError': PlanError,
             'argparse': argparse}
exec(compile(ast.Module(body=nodes, type_ignores=[]), '<fair-finite-pass>', 'exec'), namespace)
run_pass, pass_window = namespace['run_pass'], namespace['pass_window']
attempt_limit, cursor_next = namespace['attempt_limit'], namespace['next_cursor']


def raises(error, call, *args, **kwargs):
    try:
        call(*args, **kwargs)
    except error:
        return True
    return False


def fetch(pending, cursor, limit):
    """Same two-query shape as main(): forward window after the cursor, then a wrapped window."""
    after = [row for row in pending if row[1] > cursor][:limit]
    wrap = [row for row in pending if row[1] <= cursor][:limit] if len(after) < limit else []
    return after, wrap


def one_pass(batches, cursor, projected, cap, failing=(), racing=()):
    """One schedule slot: candidates from the cursor, failures stay unprojected, cursor moves on."""
    limit = attempt_limit(cap)
    pending = [row for row in batches if row[1] not in projected]  # mimics the SQL anti-join
    after, wrap = fetch(pending, cursor, limit)
    chosen = pass_window(after, wrap, limit)

    def project(candidate):
        batch = candidate[1]
        if batch in racing:
            return None  # a concurrent pass won the race and already wrote reporting_batch
        if batch in failing:
            raise PlanError('PROJECTION_FAILED')
        if batch in projected:
            return None
        projected.add(batch)
        return 3

    summary = run_pass(chosen, project, cap)
    summary['capped'] = len(pending) > summary['attempts']
    return summary, cursor_next(summary, cursor), [row[1] for row in chosen]


def batch(batch_id):
    return ('040', batch_id, '2026-08-24')


# 1. FOUR PERSISTENT FAILURES OLDER THAN THE ATTEMPT BUDGET MUST NOT HIDE A VALID LATER BATCH.
batches = [batch(i) for i in range(10, 20)]
projected, cursor = set(), 0
s1, cursor, chosen = one_pass(batches, cursor, projected, 2, failing={10, 11, 12, 13})
assert (s1['processed'], s1['failed'], s1['attempts'], cursor) == (0, 4, 4, 13), (s1, cursor)
assert chosen == [10, 11, 12, 13]
s2, cursor, chosen = one_pass(batches, cursor, projected, 2, failing={10, 11, 12, 13})
assert (s2['processed'], s2['attempts'], cursor) == (2, 2, 15), (s2, cursor)  # resumes at 16, past nothing
assert chosen == [14, 15, 16, 17] and projected == {14, 15} and not projected & {10, 11, 12, 13}
while len(projected) < 6:
    _, cursor, _ = one_pass(batches, cursor, projected, 2, failing={10, 11, 12, 13})
assert projected == set(range(14, 20)), projected  # every later arrival reached despite oldest failures

# 2. WRAP: at the tail the scan restarts at the oldest pending batch, so failures are revisited.
s3, cursor, chosen = one_pass([batch(i) for i in range(10, 20)], cursor, projected, 2, failing={10, 11, 12, 13})
assert chosen == [10, 11, 12, 13] and cursor < 19, (chosen, cursor)  # wrapped back to the oldest failures
assert s3['processed'] == 0 and s3['failed'] == 4, s3
batches.append(batch(20))  # a new arrival published while the failures persist
s4, cursor, chosen = one_pass(batches, cursor, projected, 2, failing={10, 11, 12, 13})
assert 20 in chosen and 20 in projected, (chosen, sorted(projected))
# After the underlying raw defect is fixed, the retained batches project on later passes.
for _ in range(4):
    _, cursor, _ = one_pass(batches, cursor, projected, 2)
assert {10, 11, 12, 13} <= projected, sorted(projected)

# 3. RESTART: the cursor survives a process restart; a crash before saving re-runs the same window.
with tempfile.TemporaryDirectory() as folder:
    progress = Path(folder) / namespace['PROGRESS_FILE']
    assert namespace['load_cursor'](progress) == 0  # absent cursor starts at the oldest batch
    namespace['save_cursor'](progress, 17)
    assert namespace['load_cursor'](progress) == 17
    assert progress.is_file() and progress.read_text(encoding='utf-8') == '{"last_batch_id": 17}'
    projected = set()
    rows = [batch(i) for i in range(10, 25)]
    _, nxt, chosen = one_pass(rows, namespace['load_cursor'](progress), projected, 2)
    assert chosen[:2] == [18, 19] and nxt == 19 and projected == {18, 19}, (chosen, nxt)
    # Crash before the cursor save: the stale cursor re-runs the window, yet nothing is projected twice
    # (reporting_batch excludes 18/19) and the pass still moves forward.
    summary, nxt, chosen = one_pass(rows, namespace['load_cursor'](progress), projected, 2)
    assert projected == {18, 19, 20, 21} and nxt == 21, (sorted(projected), nxt)
    assert summary['skipped'] == 0 and summary['processed'] == 2
    progress.write_text(json.dumps({'last_batch_id': -1}), encoding='utf-8')
    assert raises(PlanError, namespace['load_cursor'], progress)
# A racing pass that already projected a selected batch yields a skip that consumes no cap budget.
summary, nxt, chosen = one_pass([batch(10), batch(11), batch(12)], 0, set(), 1, racing={10})
assert chosen == [10, 11] and summary['skipped'] == 1 and summary['processed'] == 1, (chosen, summary)
assert nxt == 11

# 4. BUDGET: processed batches, attempts and capped (pending > attempts) are reported separately.
summary, cursor, chosen = one_pass([batch(i) for i in range(10, 20)], 0, set(), 3)
assert summary == {'processed': 3, 'skipped': 0, 'failed': 0, 'attempts': 3, 'last_batch_id': 12,
                  'capped': True}, summary
assert cursor == 12 and chosen == [10, 11, 12, 13, 14, 15]  # resumes at 13, never past an unread candidate
assert namespace['attempt_limit'](3) == 6 and namespace['batch_cap']({}) == namespace['DEFAULT_BATCH_CAP'] == 5
assert namespace['batch_cap']({'batch_cap': 500}) == 500  # operator budget, no arbitrary ceiling
for bad in (0, -1, True, 2.0, '5'):
    assert raises(PlanError, namespace['batch_cap'], {'batch_cap': bad}), bad

# 5. Candidate selection keeps the publication gate, account filter and status filter.
candidate, wrap, pending = namespace['CANDIDATE_SQL'], namespace['WRAP_SQL'], namespace['PENDING_SQL']
for statement in (candidate, wrap, pending):
    assert 'raw.current_batch' in statement and 'core.reporting_batch' in statement, statement
    assert "b.status='published'" in statement and 'r.batch_id IS NULL' in statement, statement
    assert 'b.source_account=%s' in statement, statement
assert 'b.batch_id>%s ORDER BY b.batch_id LIMIT %s' in candidate
assert 'b.batch_id<=%s ORDER BY b.batch_id LIMIT %s' in wrap
assert 'ORDER BY' not in pending

# 6. Authorization stays separate from the raw collection gate, default closed, file-based config path.
with tempfile.TemporaryDirectory() as folder:
    folder = Path(folder)
    db_config = folder / 'collector.json'
    db_config.write_text(json.dumps({'postgres': {'dbname': 'yfn'}, 'source_account': 'A1'}), encoding='utf-8')
    assert raises(PlanError, namespace['resolve_authorization'], None, folder)  # no config -> closed
    (folder / 'raw_runtime.json').write_text(json.dumps({'execution_enabled': True, 'config_path': str(db_config)}))
    # No legacy fallback to the raw collection gate: the user wants a separate pipeline.
    assert raises(PlanError, namespace['resolve_authorization'], None, folder)
    (folder / namespace['PROJECTION_CONFIG']).write_text(json.dumps({'projection_enabled': True, 'config_path': str(folder)}))
    assert raises(PlanError, namespace['resolve_authorization'], None, folder)  # directory is not a config file
    (folder / namespace['PROJECTION_CONFIG']).write_text(json.dumps({'projection_enabled': True, 'batch_cap': 120,
                                                                    'config_path': str(db_config)}))
    authorized = namespace['resolve_authorization'](None, folder)
    assert authorized == {'config_path': db_config, 'batch_cap': 120}, authorized
    (folder / namespace['PROJECTION_CONFIG']).write_text(json.dumps({'projection_enabled': False, 'config_path': str(db_config)}))
    assert raises(PlanError, namespace['resolve_authorization'], None, folder)
    explicit = folder / 'manual.json'
    explicit.write_text(json.dumps({'projection_enabled': True, 'config_path': str(db_config)}), encoding='utf-8')
    assert namespace['resolve_authorization'](explicit, folder)['batch_cap'] == 5
    assert raises(PlanError, namespace['resolve_authorization'], folder / 'missing.json', folder)

# 7. CLI: standard argparse, optional --config, and main stays decoupled from the collection gate.
cli = namespace['cli_config']
assert cli(['--config', 'x.json']) == 'x.json' and cli(['--config=x.json']) == 'x.json' and cli([]) is None
with contextlib.redirect_stderr(io.StringIO()):
    assert raises(SystemExit, cli, ['--force'])
main_node = [n for n in source.body if isinstance(n, ast.FunctionDef) and n.name == 'main'][0]
entry = ast.get_source_segment(source_path.read_text(), main_node)
assert 'execution_enabled' not in entry and 'resolve_authorization' in entry
assert 'load_cursor' in entry and 'save_cursor' in entry and 'CANDIDATE_SQL' in entry and 'WRAP_SQL' in entry

print(json.dumps({'continuation_checks': 'passed', 'fairness_case': 'failures_older_than_attempt_budget',
                  'database_connections': 0, 'erp_requests': 0, 'ssh_sessions': 0}))
