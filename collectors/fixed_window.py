"""Fixed-window collection: three server-resolved windows over the existing capture primitives.

The planner is pure so it can be checked offline. Every runtime import (psycopg, the
collector, the tunnel) stays inside execute(), which only runs after the gate passes.
"""
import json
import os
import re
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from zoneinfo import ZoneInfo

from raw_plan import PlanError, base_requests, load_contracts

TIMEZONE = 'Asia/Shanghai'
RUNTIME_FILE = 'fixed_window_runtime.json'
PROJECTION_LOCK_KEY = 'yfn-reporting-project'
PROJECTION_LOCK_TIMEOUT = '30s'
SCHEMA_VERSION = 3
# Today's totals still move upstream; any window that contains today must say so.
TODAY_WARNING = ('Today is provisional upstream data: values may still change and are not final '
                 'Amazon attribution.')
# Day offsets relative to today, one entry per fixed tunnel port.
CAPABILITIES = {
    'recentTwoDayAdsSales': {
        'offsets': (-1, 0),
        'interfaces': ['035', '037', '038', '039', '040', '041', '042', '043',
                       '048', '049', '050', '051', '052', '053'],
        'tunnel_port': 16970,
    },
    'todaySpSales': {
        'offsets': (0,),
        'interfaces': ['040', '041', '042', '043', '051', '052', '053', '070', '072'],
        'tunnel_port': 16971,
    },
    'salesYesterdayToday': {
        'offsets': (-1, 0),
        'interfaces': ['070', '072'],
        'tunnel_port': 16972,
    },
}


def resolve_window(capability, today):
    """Server-resolved window for one capability; the caller never supplies dates."""
    entry = CAPABILITIES.get(capability)
    if entry is None:
        raise PlanError('UNKNOWN_CAPABILITY')
    start = today + timedelta(days=entry['offsets'][0])
    end = today + timedelta(days=entry['offsets'][-1])
    if start > end or end > today:
        raise PlanError('INVALID_FIXED_WINDOW')
    return start, end


def window_days(capability, today):
    start, end = resolve_window(capability, today)
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


def provisional_warnings(start, end, today):
    return [TODAY_WARNING] if start <= today <= end else []


def progress_fraction(projected, expected):
    """Decimal fraction string 0..1 with at most four decimals; null when nothing was planned."""
    if expected <= 0:
        return None
    value = (Decimal(projected) / Decimal(expected)).quantize(Decimal('0.0001'), rounding=ROUND_HALF_UP)
    return format(value.normalize(), 'f')


def full_window_verified(expected, completed, projected, errors):
    """Truthful completion: every planned scope is published and confirmed in core."""
    return expected > 0 and completed == expected and projected == expected and not errors


def build_receipt(capability, start, end, target_instance, expected, completed, projected, errors, warnings):
    return {'event': 'collection.complete',
            'schemaVersion': 1,
            'targetInstance': target_instance,
            'capabilityKey': capability,
            'windowStart': start.isoformat(),
            'windowEnd': end.isoformat(),
            'timezone': TIMEZONE,
            'fullWindowVerified': full_window_verified(expected, completed, projected, errors),
            'progress': progress_fraction(projected, expected),
            'expectedScopes': expected,
            'completedScopes': completed,
            'projectedScopes': projected,
            'warnings': list(warnings),
            'errors': list(errors)}


def plan_scopes(capability, contracts, runtime, markets, today):
    """Every (interface, day, market, variant) request in execution order, contract variants intact."""
    entry = CAPABILITIES.get(capability)
    if entry is None:
        raise PlanError('UNKNOWN_CAPABILITY')
    days = window_days(capability, today)
    scopes = []
    for interface in entry['interfaces']:
        spec = contracts.get(interface)
        if spec is None:
            raise PlanError('UNKNOWN_INTERFACE')
        if spec['dependency']:
            raise PlanError('CAPABILITY_DEPENDENCY_UNSUPPORTED')
        if spec['policy'] != 'D':
            raise PlanError('CAPABILITY_POLICY_MISMATCH')
        if spec['blocked']:
            raise PlanError('CONTRACT_UNRESOLVED_' + '_'.join(spec['blocked']))
        for day in days:
            for body, market in base_requests(spec, runtime, markets, day):
                scopes.append({'interface': interface, 'day': day, 'market': market, 'body': body})
    return scopes


def read_runtime(folder=None):
    """The schedule directory owns authorization; there is no command-line config flag."""
    path = Path(folder) if folder is not None else Path(__file__).resolve().parent
    path = path / RUNTIME_FILE
    if not path.is_file():
        raise PlanError('RUNTIME_FILE_MISSING')
    return json.loads(path.read_text(encoding='utf-8-sig'))


def validate_runtime(runtime):
    """One fixed window, one deployment identity, explicit warehouses; anything else fails closed."""
    if runtime.get('execution_enabled') is not True:
        raise PlanError('EXECUTION_NOT_AUTHORIZED')
    if runtime.get('scope_confirmed') is not True:
        raise PlanError('SCOPE_NOT_CONFIRMED')
    if runtime.get('timezone') != TIMEZONE:
        raise PlanError('TIMEZONE_NOT_VERIFIED')
    if not runtime.get('config_path'):
        raise PlanError('CONFIG_PATH_REQUIRED')
    warehouses = runtime.get('warehouse_ids')
    if (not isinstance(warehouses, list) or any(not isinstance(w, str) or not w.isdecimal() for w in warehouses)
            or len(warehouses) != len(set(warehouses))):
        raise PlanError('INVALID_WAREHOUSE_SCOPE')
    return runtime


def market_scope(config):
    markets = config.get('market_ids')
    if (not markets or any(not isinstance(m, str) or not m.isdecimal() for m in markets)
            or len(markets) != len(set(markets))):
        raise PlanError('INVALID_MARKET_SCOPE')
    return markets


def sanitized_code(exc):
    """Error class or plan code only; upstream bodies and exception messages never reach the log."""
    if isinstance(exc, PlanError) and re.fullmatch(r'[A-Z0-9_]+', str(exc)):
        return str(exc)
    name = type(exc).__name__
    return name if re.fullmatch(r'[A-Za-z0-9_]+', name) else 'EXCEPTION'


def error_entry(interface, day, exc):
    return {'interface': interface, 'date': day.isoformat() if day else None, 'error': sanitized_code(exc)}


def db_healthy(conn):
    return not conn.closed and not conn.broken


def execute(task, progress):
    """Capture and project every planned scope once, updating progress in place.

    Counts live in the caller's progress mapping so a failure after some scopes keeps
    the successful work visible in the final receipt.
    """
    from contextlib import ExitStack

    import psycopg

    from raw_collect import RawApi, capture
    from raw_coordination import endpoint_key, file_lock
    from reporting_project import project_one
    from tunnel import postgres_tunnel

    runtime, contracts, config = task['runtime'], task['contracts'], task['config']
    account, markets, scopes = task['account'], task['markets'], task['scopes']
    config_path = task['config_path']
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)
    keys = sorted({endpoint_key(account, contracts[scope['interface']]['endpoint']) for scope in scopes})
    port = CAPABILITIES[task['capability']]['tunnel_port']
    # Fixed windows are already published; they never advance a daily/initial completion marker.
    capture_runtime = {**runtime, 'phase_id': None, 'daily_only': False, 'reuse_phases': []}
    postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': port}
    with ExitStack() as locks:
        # Daily/manual tasks share these endpoint names: block before any business request is sent.
        for key in keys:
            locks.enter_context(file_lock(state / ('raw-endpoint-' + key + '.lock')))
        api = RawApi(config['erp'], state)
        with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=port), \
                psycopg.connect(**postgres, autocommit=True) as conn:
            if conn.execute('SELECT max(version) FROM core.schema_version').fetchone()[0] != SCHEMA_VERSION:
                raise PlanError('REPORTING_SCHEMA_NOT_READY')
            for key in keys:
                if not conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))',
                                    ('yfn-raw-endpoint:' + key,)).fetchone()[0]:
                    raise PlanError('SAME_INTERFACE_RUNNING')
            # Projection reuses this country mapping; the fixed task never writes it.
            countries = dict(conn.execute('SELECT market_id,country_code FROM mart.shops WHERE source_account=%s',
                                          (account,)))

            def project(spec, batch, day):
                """Project one published batch under the existing projector lock; ERP is never waiting on it."""
                locked = timeout_set = False
                try:
                    conn.execute("SELECT set_config('lock_timeout', %s, false)", (PROJECTION_LOCK_TIMEOUT,))
                    timeout_set = True
                    try:
                        conn.execute('SELECT pg_advisory_lock(hashtextextended(%s,0))', (PROJECTION_LOCK_KEY,))
                        locked = True
                    except psycopg.Error as exc:
                        if getattr(exc, 'sqlstate', None) == '55P03':
                            raise PlanError('PROJECTION_LOCK_TIMEOUT') from None
                        raise
                    project_one(conn, spec, batch, day, account, markets, countries)
                    # The every-minute projector may already have projected it; its marker is the proof.
                    if not conn.execute('SELECT 1 FROM core.reporting_batch WHERE batch_id=%s', (batch,)).fetchone():
                        raise PlanError('PROJECTION_NOT_CONFIRMED')
                finally:
                    if db_healthy(conn):
                        if locked:
                            conn.execute('SELECT pg_advisory_unlock(hashtextextended(%s,0))', (PROJECTION_LOCK_KEY,))
                        if timeout_set:
                            conn.execute("SELECT set_config('lock_timeout', '0', false)")

            for scope in scopes:
                spec = contracts[scope['interface']]
                try:
                    batch = capture(conn, api, spec, scope['body'], scope['day'], scope['market'],
                                    account, capture_runtime)
                except Exception as exc:
                    progress['errors'].append(error_entry(scope['interface'], scope['day'], exc))
                    if not db_healthy(conn):
                        break
                    continue
                if not batch:
                    progress['errors'].append({'interface': scope['interface'],
                                               'date': scope['day'].isoformat(),
                                               'error': 'BATCH_NOT_RETURNED'})
                    continue
                progress['completed'] += 1
                try:
                    project(spec, batch, scope['day'])
                except Exception as exc:
                    progress['errors'].append(error_entry(scope['interface'], scope['day'], exc))
                    if not db_healthy(conn):
                        break
                    continue
                progress['projected'] += 1


def run(capability, today=None, runtime=None, sink=print):
    """Plan, execute and emit exactly one final receipt; returns the process exit code."""
    os.umask(0o077)
    today = today if today is not None else datetime.now(ZoneInfo(TIMEZONE)).date()
    start, end = resolve_window(capability, today)
    if runtime is None:
        try:
            runtime = read_runtime()
        except Exception as exc:
            # Without the schedule file there is no bound instance, so no receipt can be attributed.
            sink(json.dumps({'status': 'failed', 'error': sanitized_code(exc)}))
            return 1
    target = runtime.get('target_instance')
    if not isinstance(target, str) or not target:
        sink(json.dumps({'status': 'failed', 'error': 'TARGET_INSTANCE_REQUIRED'}))
        return 1
    warnings = provisional_warnings(start, end, today)
    progress = {'completed': 0, 'projected': 0, 'errors': []}
    expected = 0
    try:
        validate_runtime(runtime)
        contracts = load_contracts()
        config_path = Path(runtime['config_path'])
        config = json.loads(config_path.read_text(encoding='utf-8-sig'))
        markets = market_scope(config)
        account = config.get('source_account')
        if not account:
            raise PlanError('SOURCE_ACCOUNT_REQUIRED')
        scopes = plan_scopes(capability, contracts, runtime, markets, today)
        expected = len(scopes)
        execute({'capability': capability, 'runtime': runtime, 'contracts': contracts,
                 'config_path': config_path, 'config': config, 'markets': markets,
                 'account': account, 'scopes': scopes}, progress)
    except Exception as exc:
        progress['errors'].append(error_entry(None, None, exc))
    receipt = build_receipt(capability, start, end, target, expected, progress['completed'],
                            progress['projected'], progress['errors'], warnings)
    sink(json.dumps(receipt))
    return 0 if receipt['fullWindowVerified'] else 1
