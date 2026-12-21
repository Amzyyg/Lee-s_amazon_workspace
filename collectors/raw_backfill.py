"""Historical backfill of the four released interfaces (020, 023, 027, 072) over a requested day window.

The driver is deliberately separate from the daily collectors: it reads its own default-closed private runtime
file, never touches `daily_runtime.json` or `raw_runtime.json`, and never writes the `.initial-complete` or
`.daily-complete` receipts, so a backfill cannot make the daily schedule believe a window is done.

A unit is the smallest lockable piece of work: `072` is locked per (day, variant) because its eight groupByType
variants are eight independent requests, and `020`/`023`/`027` are locked per day. Each unit acquires the same
nonblocking endpoint file lock and the same PostgreSQL advisory lock the daily tasks use, so a backfill politely
backs off instead of queueing behind a scheduled run, and both locks are released on every outcome.

Scopes already published at any phase are skipped before a lock is taken or a request is sent, so re-running a
window costs no upstream request. The Asia/Shanghai blackout windows hand the daytime `072` slots and the
Qinglong night crons back to the schedule by exiting cleanly before locking anything.

Every runtime import (psycopg, raw_collect, raw_coordination, tunnel) stays inside the execution helpers, so
this module imports on a machine without psycopg, fcntl or simplejson and the planner stays checkable offline.
"""
import argparse
import json
import os
import re
import sys
import time
from datetime import date, datetime, time as clock_time, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

from raw_plan import PlanError, base_requests, load_contracts, scope_key

TIMEZONE = 'Asia/Shanghai'
HISTORY_FIRST = date(2025, 1, 1)
HISTORY_LAST = date(2026, 8, 23)
INTERFACES = ('020', '023', '027', '072')
# 072 is locked per (day, variant); the other three publish one scope per day.
VARIANT_INTERFACE = '072'
PORT_BASE = 16800
ADVISORY_PREFIX = 'yfn-raw-endpoint:'
BUSY_CODES = ('INTERFACE_OR_PARENT_BUSY', 'SAME_INTERFACE_RUNNING')
BUSY_RETRIES = 3
BUSY_DELAY_SECONDS = 15
# 072 runtime validation accepts pagesize 10..1000 (500 runtime-verified); daily contracts stay untouched.
BACKFILL_PAGE_SIZES = {'072': 500}
MIN_PAGE_SIZE = 10
MAX_PAGE_SIZE = 1000
# Start is inclusive and end exclusive, with the guard minutes the schedule needs before its own slot.
NIGHT_BLACKOUT = ((clock_time(0, 35), clock_time(1, 20)),)
BLACKOUT_072_DAY = (clock_time(7, 45), clock_time(19, 0))
BLACKOUT_072_NIGHT = (clock_time(1, 30), clock_time(2, 30))
BLACKOUT = {'020': NIGHT_BLACKOUT, '023': NIGHT_BLACKOUT, '027': NIGHT_BLACKOUT,
            '072': (BLACKOUT_072_DAY, BLACKOUT_072_NIGHT)}


def error_code(exc):
    """Error class or plan code only; upstream bodies and exception messages never reach the log."""
    if isinstance(exc, PlanError) and re.fullmatch(r'[A-Z0-9_]+', str(exc)):
        return str(exc)
    name = type(exc).__name__
    return name if re.fullmatch(r'[A-Za-z0-9_]+', name) else 'EXCEPTION'


def read_runtime(path):
    """The private backfill file is the only authorization; there is no default path and no folder scan."""
    runtime_path = Path(path)
    if not runtime_path.is_file():
        raise PlanError('RUNTIME_FILE_MISSING')
    return json.loads(runtime_path.read_text(encoding='utf-8-sig'), parse_float=Decimal)


def validate_runtime(runtime):
    """Backfill is a separate, default-closed gate; a missing or loose value fails closed."""
    if not isinstance(runtime, dict):
        raise PlanError('RUNTIME_NOT_OBJECT')
    if runtime.get('backfill_enabled') is not True:
        raise PlanError('BACKFILL_NOT_ENABLED')
    if runtime.get('scope_confirmed') is not True:
        raise PlanError('SCOPE_NOT_CONFIRMED')
    phase = runtime.get('phase_id')
    if not isinstance(phase, str) or not phase:
        raise PlanError('PHASE_ID_REQUIRED')
    if runtime.get('timezone') != TIMEZONE:
        raise PlanError('TIMEZONE_NOT_VERIFIED')
    if not runtime.get('config_path'):
        raise PlanError('CONFIG_PATH_REQUIRED')
    warehouses = runtime.get('warehouse_ids')
    if (not isinstance(warehouses, list)
            or any(not isinstance(w, str) or not w.isdecimal() for w in warehouses)
            or len(warehouses) != len(set(warehouses))):
        raise PlanError('INVALID_WAREHOUSE_SCOPE')
    released = runtime.get('allowed_interfaces')
    if (not isinstance(released, list) or not released or any(item not in INTERFACES for item in released)
            or len(released) != len(set(released))):
        raise PlanError('INVALID_INTERFACE_ALLOWLIST')
    retries = runtime.get('busy_retries', BUSY_RETRIES)
    if type(retries) is not int or retries < 0:
        raise PlanError('INVALID_BUSY_RETRIES')
    sizes = runtime.get('page_sizes')
    if sizes is not None:
        if (not isinstance(sizes, dict)
                or any(k not in INTERFACES or type(v) is not int or not (MIN_PAGE_SIZE <= v <= MAX_PAGE_SIZE)
                       for k, v in sizes.items())):
            raise PlanError('INVALID_PAGE_SIZES')
    return runtime


def effective_spec(spec, runtime, page_size=None):
    """Apply an explicit or backfill-default page size on a shallow copy so contracts stay immutable."""
    chosen = page_size
    if chosen is None:
        chosen = (runtime.get('page_sizes') or {}).get(spec['id'], BACKFILL_PAGE_SIZES.get(spec['id']))
    if chosen is None:
        return dict(spec)
    if type(chosen) is not int or not (MIN_PAGE_SIZE <= chosen <= MAX_PAGE_SIZE):
        raise PlanError('INVALID_PAGE_SIZES')
    return {**spec, 'page_size': chosen}


def market_scope(config):
    """The daily configuration owns the market list; the backfill only reads it so scope keys stay identical."""
    markets = config.get('market_ids')
    if (not markets or any(not isinstance(m, str) or not m.isdecimal() for m in markets)
            or len(markets) != len(set(markets))):
        raise PlanError('INVALID_MARKET_SCOPE')
    return markets


def is_blackout(interface_id, now_shanghai, allow_daytime=False):
    """True while a scheduled task owns this interface's upstream slot."""
    windows = BLACKOUT.get(interface_id)
    if windows is None:
        raise PlanError('UNKNOWN_INTERFACE')
    if allow_daytime and interface_id == '072':
        windows = (BLACKOUT_072_NIGHT,)
    current = now_shanghai.time()
    return any(start <= current < end for start, end in windows)


def shanghai_now():
    return datetime.now(ZoneInfo(TIMEZONE))


def request_days(start, end, order, today):
    """Requested inclusive history days in release order; never today and never outside the released window."""
    if start > end:
        raise PlanError('INVALID_DATE_RANGE')
    if start < HISTORY_FIRST or end > HISTORY_LAST:
        raise PlanError('WINDOW_OUTSIDE_RELEASED_HISTORY')
    if end >= today:
        raise PlanError('WINDOW_NOT_HISTORICAL')
    days = [start + timedelta(days=offset) for offset in range((end - start).days + 1)]
    return list(reversed(days)) if order == 'desc' else days


def plan_scopes(runtime, interface, start, end, order, contracts, markets, today):
    """Every lockable unit of the window in execution order, with the contract's variants left intact.

    A unit carries the exact request bodies the contract produces, so the scope key of each body is the same
    one the daily collector publishes under and the publication skip is exact.
    """
    if interface not in runtime['allowed_interfaces']:
        raise PlanError('INTERFACE_NOT_ALLOWED')
    spec = contracts.get(interface)
    if spec is None:
        raise PlanError('UNKNOWN_INTERFACE')
    units = []
    for day in request_days(start, end, order, today):
        requests = []
        for body, market in base_requests(spec, runtime, markets, day):
            scope_base, scope = scope_key(spec, body, day)
            requests.append({'body': body, 'market': market, 'scope_base': scope_base, 'scope_key': scope})
        if interface == VARIANT_INTERFACE:
            for index, request in enumerate(requests, start=1):
                units.append({'interface': interface, 'day': day, 'variant': index, 'requests': [request]})
        else:
            units.append({'interface': interface, 'day': day, 'variant': None, 'requests': requests})
    return units


def published_scopes(conn, dataset, account, scope_keys):
    """Scopes this dataset already published at any phase; a published scope is never requested again."""
    keys = sorted({key for key in scope_keys if key})
    if not keys:
        return set()
    rows = conn.execute('SELECT scope_key FROM raw.current_batch WHERE dataset = %s AND source_account = %s '
                        'AND scope_key = ANY(%s)', (dataset, account, keys)).fetchall()
    return {row[0] for row in rows}


def db_healthy(conn):
    return not conn.closed and not conn.broken


def release_advisory(conn, advisory):
    """Release the endpoint advisory lock; a session lock that cannot be released drops its connection.

    A leaked session advisory lock would outlive this unit and block every later unit and every scheduled task
    on the same endpoint, so an unlock that raises or reports no lock closes the connection instead of letting
    the lock survive into the rest of the run.
    """
    try:
        released = conn.execute('SELECT pg_advisory_unlock(hashtextextended(%s,0))',
                                (advisory,)).fetchone()[0]
    except Exception:
        conn.close()
        raise
    if released is not True:
        conn.close()
        raise PlanError('ADVISORY_UNLOCK_FAILED')


def attempt_unit(conn, api, spec, unit, account, state, runtime, probe_one=False, allow_daytime=False):
    """One attempt: both locks, a publication recheck, then only the captures this unit still needs.

    The file lock is nonblocking and the advisory lock is tried once, so a scheduled run that owns the endpoint
    makes this unit busy instead of queueing it. The advisory lock is released inside the file lock block, so
    the endpoint is never left holding a PostgreSQL lock whose file lock is already free.
    """
    from raw_collect import capture
    from raw_coordination import endpoint_key, file_lock

    key = endpoint_key(account, spec['endpoint'])
    advisory = ADVISORY_PREFIX + key
    locked = False
    with file_lock(state / ('raw-endpoint-' + key + '.lock')):
        try:
            if not conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))',
                                (advisory,)).fetchone()[0]:
                raise PlanError('SAME_INTERFACE_RUNNING')
            locked = True
            if not probe_one and is_blackout(spec['id'], shanghai_now(), allow_daytime=allow_daytime):
                return 'paused'
            published = published_scopes(conn, spec['dataset'], account,
                                         [request['scope_key'] for request in unit['requests']])
            captured = 0
            for request in unit['requests']:
                if request['scope_key'] in published:
                    continue
                if capture(conn, api, spec, request['body'], unit['day'], request['market'], account,
                           runtime):
                    captured += 1
            return 'captured' if captured else 'skipped'
        finally:
            if locked:
                release_advisory(conn, advisory)


def run_unit(conn, api, spec, unit, account, state, runtime, retries, probe_one=False, allow_daytime=False):
    """Capture one unit, retrying a busy endpoint a bounded number of times outside both locks."""
    attempts = 0
    max_retries = 0 if probe_one else retries
    while True:
        if not probe_one and is_blackout(spec['id'], shanghai_now(), allow_daytime=allow_daytime):
            return 'paused'
        try:
            return attempt_unit(conn, api, spec, unit, account, state, runtime,
                                probe_one=probe_one, allow_daytime=allow_daytime)
        except Exception as exc:
            if error_code(exc) not in BUSY_CODES or attempts >= max_retries:
                raise
            attempts += 1
            # Neither lock is held here: wait outside them so the scheduled task can finish its own slot.
            time.sleep(BUSY_DELAY_SECONDS)


def run(runtime_path, interface, start, end, order='desc', sink=print, page_size=None, probe_one=False,
        allow_daytime=False):
    """Plan the requested window, capture every unit, emit one final JSON line and return the exit code."""
    os.umask(0o077)
    summary = {'status': 'backfill_incomplete', 'interface': interface, 'order': order,
               'window': [start.isoformat(), end.isoformat()], 'planned': 0, 'captured': 0,
               'skipped': 0, 'failed': 0, 'errors': []}
    if probe_one:
        summary['probe_one'] = True
    if allow_daytime:
        summary['allow_daytime'] = True
    try:
        runtime = validate_runtime(read_runtime(runtime_path))
        contracts = load_contracts()
        raw_spec = contracts.get(interface)
        if raw_spec is None:
            raise PlanError('UNKNOWN_INTERFACE')
        spec = effective_spec(raw_spec, runtime, page_size=page_size)
        summary['page_size'] = spec['page_size']
        config_path = Path(runtime['config_path'])
        config = json.loads(config_path.read_text(encoding='utf-8-sig'), parse_float=Decimal)
        markets = market_scope(config)
        account = config.get('source_account')
        if not account:
            raise PlanError('SOURCE_ACCOUNT_REQUIRED')
        units = plan_scopes(runtime, interface, start, end, order, contracts, markets, shanghai_now().date())
    except Exception as exc:
        summary['errors'].append(error_code(exc))
        sink(json.dumps(summary))
        return 1
    summary['planned'] = len(units)

    import psycopg

    from raw_collect import RawApi
    from tunnel import postgres_tunnel

    port = PORT_BASE + int(interface)
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)
    postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': port}
    retries = runtime.get('busy_retries', BUSY_RETRIES)
    try:
        with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=port), \
                psycopg.connect(**postgres, autocommit=True) as conn:
            api = RawApi(config['erp'], state)
            for unit in units:
                if not probe_one and is_blackout(interface, shanghai_now(), allow_daytime=allow_daytime):
                    summary['status'] = 'paused_for_blackout'
                    break
                done = published_scopes(conn, spec['dataset'], account,
                                        [request['scope_key'] for request in unit['requests']])
                if len(done) == len(unit['requests']):
                    summary['skipped'] += 1
                    continue
                try:
                    outcome = run_unit(conn, api, spec, unit, account, state, runtime, retries,
                                       probe_one=probe_one, allow_daytime=allow_daytime)
                except Exception as exc:
                    summary['failed'] += 1
                    summary['errors'].append({'date': unit['day'].isoformat(), 'variant': unit['variant'],
                                              'error': error_code(exc)})
                    if probe_one or not db_healthy(conn):
                        break
                    continue
                if outcome == 'paused':
                    summary['status'] = 'paused_for_blackout'
                    break
                summary['captured' if outcome == 'captured' else 'skipped'] += 1
                if probe_one and summary['captured'] >= 1:
                    summary['status'] = 'probe_complete'
                    break
    except Exception as exc:
        summary['errors'].append(error_code(exc))
        sink(json.dumps(summary))
        return 1
    if summary['status'] not in ('paused_for_blackout', 'probe_complete'):
        summary['status'] = 'backfill_incomplete' if summary['failed'] else 'backfill_complete'
    sink(json.dumps(summary))
    return 0 if summary['status'] in ('backfill_complete', 'paused_for_blackout', 'probe_complete') else 1


def main(argv=None):
    """Entry point: the runtime file, interface and day window are all explicit; nothing is inferred."""
    parser = argparse.ArgumentParser(
        prog='raw_backfill.py',
        description='Historical backfill of 020/023/027/072. Reads only the private backfill runtime file.')
    parser.add_argument('--runtime', required=True, help='path to the private backfill_runtime.json')
    parser.add_argument('--interface', required=True, choices=INTERFACES, help='released interface id')
    parser.add_argument('--start', required=True, help='first day, YYYY-MM-DD, at or after 2025-01-01')
    parser.add_argument('--end', required=True,
                        help='last day, YYYY-MM-DD, at or before 2026-08-23 and strictly before today')
    parser.add_argument('--order', choices=('desc', 'asc'), default='desc',
                        help='day order, newest first by default')
    parser.add_argument('--page-size', type=int, default=None,
                        help='optional single-run page size override (10..1000)')
    parser.add_argument('--probe-one', action='store_true',
                        help='capture at most one unpublished unit under nonblocking locks and exit')
    parser.add_argument('--allow-daytime', action='store_true',
                        help='run 072 through daytime when daytime cron 115 is explicitly paused; 01:30-02:30 blackout stays active')
    arguments = parser.parse_args(argv)
    try:
        start, end = date.fromisoformat(arguments.start), date.fromisoformat(arguments.end)
    except ValueError:
        print(json.dumps({'status': 'failed', 'error': 'INVALID_DATE'}))
        return 1
    return run(arguments.runtime, arguments.interface, start, end, arguments.order,
               page_size=arguments.page_size, probe_one=arguments.probe_one,
               allow_daytime=arguments.allow_daytime)


if __name__ == '__main__':
    sys.exit(main())
