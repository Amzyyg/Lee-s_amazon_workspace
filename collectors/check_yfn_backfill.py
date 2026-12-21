"""Offline checks for the historical backfill planner and runner. No ERP, tunnel or database.

The planner is pure, so it is checked directly. The runner is driven end to end with fakes for its clock,
tunnel, connection, endpoint locks and capture primitive, so the lock boundaries, the publication skip and the
blackout pause are observed in the order they happen; no fake can reach a host, a key file or a receipt.
"""
import ast
import json
import sys
import tempfile
import unittest
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from types import ModuleType, SimpleNamespace
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import raw_backfill as backfill  # noqa: E402
from raw_plan import PlanError, load_contracts, scope_key  # noqa: E402

TODAY = date(2026, 12, 10)
SHANGHAI = ZoneInfo('Asia/Shanghai')
EXAMPLE_RUNTIME = HERE / 'backfill_runtime.example.json'
TEMPLATE_KEYS = ['allowed_interfaces', 'backfill_enabled', 'busy_retries', 'config_path', 'phase_id',
                 'scope_confirmed', 'timezone', 'warehouse_ids']


def runtime(**overrides):
    document = {'backfill_enabled': True, 'scope_confirmed': True, 'phase_id': 'hist-test',
                'timezone': 'Asia/Shanghai', 'config_path': '/tmp/collector.json',
                'warehouse_ids': [], 'allowed_interfaces': ['020', '023', '027', '072'],
                'busy_retries': 1}
    document.update(overrides)
    return document


def at(hour, minute, second=0):
    return datetime(2026, 1, 5, hour, minute, second, tzinfo=SHANGHAI)


class FakeClock:
    """A clock that returns the given moments in order and then keeps the last one."""

    def __init__(self, *moments):
        self.moments = list(moments)

    def __call__(self):
        return self.moments.pop(0) if len(self.moments) > 1 else self.moments[0]


class FakeTime:
    def __init__(self, events):
        self.events = events
        self.sleeps = []

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.events.append(('sleep', seconds))


class FakeResult:
    def __init__(self, rows=()):
        self.rows = list(rows)

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return list(self.rows)

    def __iter__(self):
        return iter(self.rows)


class FakeRunnerConnection:
    """Answers only the statements the runner issues, and records every event in order."""

    def __init__(self, refused_advisory=(), events=None, unlock='ok'):
        self.published = set()
        self.refused_advisory = list(refused_advisory)
        self.locked = []
        self.events = [] if events is None else events
        self.unlock = unlock
        self.close_count = 0
        self.after_published_query = None
        self.closed = False
        self.broken = False

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False

    def close(self):
        self.close_count += 1
        self.closed = True
        self.events.append(('close', None))

    def execute(self, statement, params=None):
        text = ' '.join(str(statement).split())
        params = () if params is None else params
        if 'pg_try_advisory_lock' in text:
            key = params[0]
            self.events.append(('advisory-try', key))
            if key in self.refused_advisory:
                self.refused_advisory.remove(key)
                return FakeResult([(False,)])
            self.locked.append(key)
            self.events.append(('advisory-lock', key))
            return FakeResult([(True,)])
        if 'pg_advisory_unlock' in text:
            key = params[0]
            if self.unlock == 'error':
                self.events.append(('advisory-unlock-failed', key))
                raise RuntimeError('ADVISORY_UNLOCK_ERROR')
            if self.unlock == 'false':
                self.events.append(('advisory-unlock-failed', key))
                return FakeResult([(False,)])
            self.locked.remove(key)
            self.events.append(('advisory-unlock', key))
            return FakeResult([(True,)])
        if 'FROM raw.current_batch' in text:
            rows = [(key,) for key in params[2] if key in self.published]
            self.events.append(('published-query', tuple(row[0] for row in rows)))
            hook, self.after_published_query = self.after_published_query, None
            if hook is not None:
                hook(self)
            return FakeResult(rows)
        raise AssertionError('unexpected statement: ' + text[:120])


class FakeLocks:
    """The nonblocking endpoint file lock, recorded and refusable; a nested lock is an error."""

    def __init__(self, events, refused=()):
        self.events = events
        self.refused = list(refused)
        self.depth = 0

    def file_lock(self, path, shared=False, wait=False):
        return self._lock(Path(path).name)

    @contextmanager
    def _lock(self, name):
        if self.depth:
            raise AssertionError('a second endpoint lock was taken while one was held')
        if name in self.refused:
            self.refused.remove(name)
            self.events.append(('lock-busy', name))
            raise PlanError('INTERFACE_OR_PARENT_BUSY')
        self.events.append(('lock-enter', name))
        self.depth = 1
        try:
            yield
        finally:
            self.depth = 0
            self.events.append(('lock-exit', name))


def lock_depth_never_negative(events, test):
    depth = 0
    for event in events:
        if event[0] == 'lock-enter':
            depth += 1
            test.assertEqual(depth, 1, events)
        elif event[0] == 'lock-exit':
            depth -= 1
            test.assertGreaterEqual(depth, 0, events)
        elif event[0] in ('capture', 'advisory-try'):
            test.assertEqual(depth, 1, event)
        elif event[0] == 'sleep':
            test.assertEqual(depth, 0, event)
    test.assertEqual(depth, 0, events)


class PlannerChecks(unittest.TestCase):
    def setUp(self):
        self.contracts = load_contracts()
        self.markets = ['1', '2']
        self.runtime = runtime()

    def plan(self, interface, start, end, order='desc', runtime_document=None, today=TODAY):
        return backfill.plan_scopes(runtime_document or self.runtime, interface, start, end, order,
                                    self.contracts, self.markets, today)

    def test_default_order_is_descending_and_explicit_ascending_is_forward(self):
        descending = self.plan('027', date(2025, 1, 1), date(2025, 1, 3))
        ascending = self.plan('027', date(2025, 1, 1), date(2025, 1, 3), order='asc')
        self.assertEqual([unit['day'] for unit in descending],
                         [date(2025, 1, 3), date(2025, 1, 2), date(2025, 1, 1)])
        self.assertEqual([unit['day'] for unit in ascending],
                         [date(2025, 1, 1), date(2025, 1, 2), date(2025, 1, 3)])

    def test_both_inclusive_endpoints_are_planned(self):
        self.assertEqual([unit['day'] for unit in self.plan('020', date(2025, 1, 1), date(2025, 1, 1))],
                         [date(2025, 1, 1)])
        self.assertEqual(sorted(unit['day'] for unit in
                                self.plan('020', date(2025, 1, 1), date(2025, 1, 2))),
                         [date(2025, 1, 1), date(2025, 1, 2)])
        self.assertEqual([unit['day'] for unit in
                          self.plan('020', date(2026, 8, 23), date(2026, 8, 23))],
                         [date(2026, 8, 23)])

    def test_bounds_reject_reversed_early_late_and_today(self):
        cases = (
            ((date(2025, 1, 2), date(2025, 1, 1)), TODAY, 'INVALID_DATE_RANGE'),
            ((date(2024, 12, 31), date(2025, 1, 1)), TODAY, 'WINDOW_OUTSIDE_RELEASED_HISTORY'),
            ((date(2026, 8, 24), date(2026, 8, 24)), TODAY, 'WINDOW_OUTSIDE_RELEASED_HISTORY'),
            ((date(2026, 8, 22), date(2026, 8, 23)), date(2026, 8, 23), 'WINDOW_NOT_HISTORICAL'),
        )
        for (start, end), today, code in cases:
            with self.assertRaises(PlanError) as caught:
                self.plan('020', start, end, today=today)
            self.assertEqual(str(caught.exception), code, (start, end))

    def test_authorization_gates_and_interface_subsets(self):
        gates = (
            ({'backfill_enabled': False}, 'BACKFILL_NOT_ENABLED'),
            ({'scope_confirmed': False}, 'SCOPE_NOT_CONFIRMED'),
            ({'phase_id': ''}, 'PHASE_ID_REQUIRED'),
            ({'timezone': 'UTC'}, 'TIMEZONE_NOT_VERIFIED'),
            ({'config_path': ''}, 'CONFIG_PATH_REQUIRED'),
            ({'warehouse_ids': ['x']}, 'INVALID_WAREHOUSE_SCOPE'),
            ({'warehouse_ids': ['1', '1']}, 'INVALID_WAREHOUSE_SCOPE'),
            ({'allowed_interfaces': ['019']}, 'INVALID_INTERFACE_ALLOWLIST'),
            ({'allowed_interfaces': []}, 'INVALID_INTERFACE_ALLOWLIST'),
            ({'busy_retries': -1}, 'INVALID_BUSY_RETRIES'),
        )
        for override, code in gates:
            with self.assertRaises(PlanError) as caught:
                backfill.validate_runtime(runtime(**override))
            self.assertEqual(str(caught.exception), code, override)
        subset = runtime(allowed_interfaces=['072'])
        with self.assertRaises(PlanError) as caught:
            self.plan('020', date(2025, 1, 1), date(2025, 1, 1), runtime_document=subset)
        self.assertEqual(str(caught.exception), 'INTERFACE_NOT_ALLOWED')
        self.assertEqual(len(self.plan('072', date(2025, 1, 1), date(2025, 1, 1),
                                       runtime_document=subset)), 8)
        with self.assertRaises(PlanError) as caught:
            self.plan('019', date(2025, 1, 1), date(2025, 1, 1))
        self.assertEqual(str(caught.exception), 'INTERFACE_NOT_ALLOWED')

    def test_072_has_eight_distinct_scopes_per_day_and_the_others_one(self):
        variants = self.contracts['072']['variants']
        self.assertEqual(len(variants), 8)
        units = self.plan('072', date(2025, 1, 1), date(2025, 1, 2))
        self.assertEqual(len(units), 2 * len(variants))
        for day in (date(2025, 1, 1), date(2025, 1, 2)):
            daily = [unit for unit in units if unit['day'] == day]
            self.assertEqual([unit['variant'] for unit in daily], list(range(1, 9)))
            self.assertEqual(len({unit['requests'][0]['scope_key'] for unit in daily}), len(variants))
            self.assertEqual({unit['requests'][0]['body']['groupByType'] for unit in daily},
                             {variant['groupByType'] for variant in variants})
        for interface in ('020', '023', '027'):
            units = self.plan(interface, date(2025, 1, 1), date(2025, 1, 2))
            self.assertEqual([unit['variant'] for unit in units], [None, None])
            self.assertTrue(all(len(unit['requests']) == 1 for unit in units))
            self.assertEqual(len({unit['requests'][0]['scope_key'] for unit in units}), 2)
            self.assertEqual([unit['requests'][0]['body']['marketIds'] for unit in units],
                             [[1, 2], [1, 2]])

    def test_ports_are_the_released_per_interface_ports(self):
        self.assertEqual({interface: backfill.PORT_BASE + int(interface)
                          for interface in backfill.INTERFACES},
                         {'020': 16820, '023': 16823, '027': 16827, '072': 16872})

    def test_every_blackout_boundary_on_both_sides(self):
        for interface in ('020', '023', '027'):
            self.assertFalse(backfill.is_blackout(interface, at(0, 34, 59)))
            self.assertTrue(backfill.is_blackout(interface, at(0, 35)))
            self.assertTrue(backfill.is_blackout(interface, at(1, 19, 59)))
            self.assertFalse(backfill.is_blackout(interface, at(1, 20)))
            self.assertFalse(backfill.is_blackout(interface, at(12, 0)))
        for moment, expected in (((7, 44), False), ((7, 45), True), ((12, 0), True),
                                 ((18, 59), True), ((19, 0), False), ((1, 29), False),
                                 ((1, 30), True), ((2, 29), True), ((2, 30), False)):
            self.assertEqual(backfill.is_blackout('072', at(*moment)), expected, moment)
        with self.assertRaises(PlanError) as caught:
            backfill.is_blackout('019', at(12, 0))
        self.assertEqual(str(caught.exception), 'UNKNOWN_INTERFACE')


class RunnerChecks(unittest.TestCase):
    """The real runner with fakes for its clock, tunnel, connection, locks and capture primitive."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.config = self.folder / 'collector.json'
        self.config.write_text(json.dumps({'source_account': 'acct', 'market_ids': ['1'],
                                           'postgres': {'dbname': 'yfn'},
                                           'erp': {'base_url': 'https://erp.invalid'}}),
                               encoding='utf-8')
        self.runtime_file = self.folder / 'backfill_runtime.json'
        self.write_runtime()
        self.contracts = load_contracts()

    def write_runtime(self, **overrides):
        document = {'backfill_enabled': True, 'scope_confirmed': True, 'phase_id': 'hist-test',
                    'timezone': 'Asia/Shanghai', 'config_path': str(self.config),
                    'warehouse_ids': [], 'allowed_interfaces': ['020', '023', '027', '072'],
                    'busy_retries': 1}
        document.update(overrides)
        self.runtime_file.write_text(json.dumps(document), encoding='utf-8')

    def endpoint_token(self, interface):
        return 'key' + self.contracts[interface]['endpoint'].replace('/', '_')

    def lock_file(self, interface):
        return 'raw-endpoint-' + self.endpoint_token(interface) + '.lock'

    def advisory_key(self, interface):
        return 'yfn-raw-endpoint:' + self.endpoint_token(interface)

    def drive(self, interface, start, end, order='desc', connection=None, clock=None,
              refused_locks=(), refused_advisory=(), page_size=None, probe_one=False,
              allow_daytime=False):
        events, ports, captures = [], [], []
        connection = FakeRunnerConnection(refused_advisory, events) if connection is None else connection
        connection.events = events
        locks = FakeLocks(events, refused_locks)
        clock = FakeClock(at(10, 0)) if clock is None else clock
        fake_time = FakeTime(events)
        token = lambda account, endpoint: 'key' + endpoint.replace('/', '_')

        @contextmanager
        def postgres_tunnel(config_path, local_port=None):
            ports.append(local_port)
            events.append(('tunnel', local_port))
            yield

        psycopg_module = ModuleType('psycopg')

        def connect(**kwargs):
            events.append(('connect', kwargs.get('port')))
            return connection

        psycopg_module.connect = connect
        raw_collect = ModuleType('raw_collect')

        class RawApi:
            def __init__(self, config, state):
                events.append(('api', Path(state).name))

        def capture(conn, api, spec, base, day, market, account, runtime):
            captures.append({'interface': spec['id'], 'day': day, 'market': market,
                             'body': base, 'phase': runtime['phase_id'],
                             'page_size': spec['page_size']})
            events.append(('capture', spec['id'], day.isoformat()))
            connection.published.add(scope_key(spec, base, day)[1])
            return 1

        raw_collect.RawApi = RawApi
        raw_collect.capture = capture
        coordination = ModuleType('raw_coordination')
        coordination.endpoint_key = token
        coordination.file_lock = locks.file_lock
        tunnel = ModuleType('tunnel')
        tunnel.postgres_tunnel = postgres_tunnel
        modules = {'tunnel': tunnel, 'psycopg': psycopg_module, 'raw_collect': raw_collect,
                   'raw_coordination': coordination}
        saved = {name: sys.modules.get(name) for name in modules}
        sys.modules.update(modules)
        original_clock, original_time = backfill.shanghai_now, backfill.time
        backfill.shanghai_now, backfill.time = clock, fake_time
        lines = []
        try:
            code = backfill.run(self.runtime_file, interface, start, end, order, sink=lines.append,
                                page_size=page_size, probe_one=probe_one, allow_daytime=allow_daytime)
        finally:
            backfill.shanghai_now, backfill.time = original_clock, original_time
            for name, module in saved.items():
                if module is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = module
        self.assertEqual(len(lines), 1, lines)
        return SimpleNamespace(code=code, summary=json.loads(lines[0]), events=events, ports=ports,
                               captures=captures, connection=connection, locks=locks, time=fake_time)

    def test_one_tunnel_per_run_and_every_capture_under_both_locks(self):
        result = self.drive('020', date(2025, 1, 1), date(2025, 1, 3))
        self.assertEqual(result.code, 0)
        self.assertEqual(result.summary['status'], 'backfill_complete')
        self.assertEqual((result.summary['planned'], result.summary['captured'],
                          result.summary['skipped'], result.summary['failed']), (3, 3, 0, 0))
        self.assertEqual(result.ports, [16820])
        self.assertEqual(len(result.captures), 3)
        self.assertEqual({capture['phase'] for capture in result.captures}, {'hist-test'})
        self.assertEqual({capture['market'] for capture in result.captures}, {None})
        lock_depth_never_negative(result.events, self)
        self.assertEqual(result.connection.locked, [])
        self.assertEqual({event[1] for event in result.events if event[0] == 'advisory-lock'},
                         {self.advisory_key('020')})
        self.assertEqual({event[1] for event in result.events if event[0] == 'lock-enter'},
                         {self.lock_file('020')})
        kinds = [event[0] for event in result.events]
        self.assertEqual((kinds.count('lock-enter'), kinds.count('lock-exit')), (3, 3))

    def test_published_scopes_are_skipped_before_locks_and_requests(self):
        connection = FakeRunnerConnection()
        first = self.drive('020', date(2025, 1, 1), date(2025, 1, 3), connection=connection)
        self.assertEqual(first.summary['captured'], 3)
        second = self.drive('020', date(2025, 1, 1), date(2025, 1, 3), connection=connection)
        self.assertEqual((second.summary['planned'], second.summary['skipped'],
                          second.summary['captured']), (3, 3, 0))
        self.assertEqual(second.captures, [])
        self.assertFalse([event for event in second.events
                          if event[0] in ('lock-enter', 'lock-busy', 'advisory-try', 'capture')])
        self.assertEqual(second.ports, [16820])

    def test_under_lock_recheck_skips_the_capture(self):
        start = date(2025, 1, 1)
        document = backfill.validate_runtime(backfill.read_runtime(self.runtime_file))
        units = backfill.plan_scopes(document, '020', start, start, 'desc', self.contracts,
                                     ['1'], TODAY)
        scope = units[0]['requests'][0]['scope_key']
        connection = FakeRunnerConnection()
        connection.after_published_query = lambda db: db.published.add(scope)
        result = self.drive('020', start, start, connection=connection)
        self.assertEqual(result.captures, [])
        self.assertEqual((result.summary['planned'], result.summary['skipped'],
                          result.summary['captured']), (1, 1, 0))
        self.assertIn('lock-enter', [event[0] for event in result.events])

    def test_advisory_lock_is_released_inside_the_file_lock_and_a_failed_release_closes(self):
        start = date(2025, 1, 1)
        plain = self.drive('020', start, date(2025, 1, 2))
        kinds = [event[0] for event in plain.events]
        self.assertEqual(kinds.count('advisory-unlock'), 2)
        for index, kind in enumerate(kinds):
            if kind == 'lock-exit':
                # The advisory lock is already gone when the endpoint file lock is released.
                before = kinds[:index]
                self.assertEqual(before.count('advisory-unlock'), before.count('lock-exit') + 1)
        leaked = FakeRunnerConnection(unlock='false')
        refused = self.drive('020', start, start, connection=leaked)
        self.assertEqual((leaked.close_count, leaked.closed), (1, True))
        self.assertIn(('close', None), leaked.events)
        self.assertEqual((refused.summary['failed'], refused.summary['captured']), (1, 0))
        self.assertEqual([error['error'] for error in refused.summary['errors']],
                         ['ADVISORY_UNLOCK_FAILED'])
        broken = FakeRunnerConnection(unlock='error')
        errored = self.drive('020', start, start, connection=broken)
        self.assertEqual((broken.close_count, broken.closed), (1, True))
        self.assertEqual([error['error'] for error in errored.summary['errors']], ['RuntimeError'])

    def test_busy_file_lock_and_busy_advisory_retry_outside_the_locks(self):
        start = date(2025, 1, 1)
        locked = self.drive('020', start, start, refused_locks=[self.lock_file('020')])
        kinds = [event[0] for event in locked.events]
        self.assertEqual((kinds.count('lock-busy'), kinds.count('lock-enter')), (1, 1))
        self.assertEqual(len(locked.captures), 1)
        self.assertEqual(locked.time.sleeps, [backfill.BUSY_DELAY_SECONDS])
        lock_depth_never_negative(locked.events, self)
        advisory = self.drive('020', start, start, refused_advisory=[self.advisory_key('020')])
        kinds = [event[0] for event in advisory.events]
        self.assertEqual((kinds.count('advisory-try'), kinds.count('lock-enter')), (2, 2))
        self.assertEqual(len(advisory.captures), 1)
        self.assertEqual(advisory.time.sleeps, [backfill.BUSY_DELAY_SECONDS])
        lock_depth_never_negative(advisory.events, self)
        self.write_runtime(busy_retries=0)
        bounded = self.drive('020', start, start, refused_advisory=[self.advisory_key('020')])
        self.assertEqual((bounded.summary['failed'], bounded.captures, bounded.code),
                         (1, [], 1))
        self.assertEqual(bounded.time.sleeps, [])

    def test_blackout_pauses_cleanly_and_the_next_run_resumes(self):
        connection = FakeRunnerConnection()
        paused = self.drive('020', date(2025, 1, 1), date(2025, 1, 3), connection=connection,
                            clock=FakeClock(at(0, 30), at(0, 30), at(0, 30), at(0, 30), at(0, 36)))
        self.assertEqual(paused.code, 0)
        self.assertEqual(paused.summary['status'], 'paused_for_blackout')
        self.assertEqual((paused.summary['planned'], paused.summary['captured'],
                          paused.summary['failed']), (3, 1, 0))
        self.assertEqual(paused.connection.locked, [])
        lock_depth_never_negative(paused.events, self)
        resumed = self.drive('020', date(2025, 1, 1), date(2025, 1, 3), connection=connection,
                             clock=FakeClock(at(10, 0)))
        self.assertEqual(resumed.summary['status'], 'backfill_complete')
        self.assertEqual((resumed.summary['skipped'], resumed.summary['captured']), (1, 2))
        self.assertEqual(sorted(capture['day'] for capture in resumed.captures),
                         [date(2025, 1, 1), date(2025, 1, 2)])

    def test_template_is_disabled_secret_free_and_refused_by_the_gate(self):
        text = EXAMPLE_RUNTIME.read_text(encoding='utf-8')
        example = json.loads(text)
        self.assertEqual(sorted(example), TEMPLATE_KEYS)
        self.assertIs(example['backfill_enabled'], False)
        self.assertIs(example['scope_confirmed'], False)
        self.assertEqual(example['timezone'], 'Asia/Shanghai')
        for word in ('appkey', 'app_key', 'password', 'secret', 'token', 'private_key', 'bearer'):
            self.assertNotIn(word, text.lower())
        with self.assertRaises(PlanError) as caught:
            backfill.validate_runtime(example)
        self.assertEqual(str(caught.exception), 'BACKFILL_NOT_ENABLED')

    def test_072_uses_500_page_size_without_changing_contract_or_scope_key_and_probe_one_caps_at_one(self):
        self.assertEqual(self.contracts['072']['page_size'], 100)
        resolved = backfill.effective_spec(self.contracts['072'], runtime())
        self.assertEqual(resolved['page_size'], 500)
        self.assertEqual(self.contracts['072']['page_size'], 100)
        sample_day = date(2025, 1, 2)
        units = backfill.plan_scopes(runtime(), '072', sample_day, sample_day, 'desc',
                                     self.contracts, ['1'], TODAY)
        for unit in units:
            body = unit['requests'][0]['body']
            self.assertEqual(scope_key(self.contracts['072'], body, sample_day),
                             scope_key(resolved, body, sample_day))
        for invalid in ({'page_sizes': {'072': 5}}, {'page_sizes': {'072': 1001}},
                        {'page_sizes': {'999': 200}}, {'page_sizes': 'bad'}):
            with self.assertRaises(PlanError) as caught:
                backfill.validate_runtime(runtime(**invalid))
            self.assertEqual(str(caught.exception), 'INVALID_PAGE_SIZES', invalid)
        # Normal daytime 072 run still pauses immediately with 0 captures.
        daytime_normal = self.drive('072', sample_day, sample_day, clock=FakeClock(at(10, 0)))
        self.assertEqual((daytime_normal.code, daytime_normal.summary['status'],
                          daytime_normal.summary['captured']), (0, 'paused_for_blackout', 0))
        # Daytime --probe-one captures at most 1 unpublished unit under both locks with page_size=500.
        probe = self.drive('072', sample_day, sample_day, clock=FakeClock(at(10, 0)), probe_one=True)
        self.assertEqual((probe.code, probe.summary['status'], probe.summary['captured'],
                          probe.summary['page_size']), (0, 'probe_complete', 1, 500))
        self.assertEqual(len(probe.captures), 1)
        self.assertEqual(probe.captures[0]['page_size'], 500)
        lock_depth_never_negative(probe.events, self)
        # Busy endpoint during --probe-one fails fast with 0 sleeps so it never queues behind daytime cron.
        busy_probe = self.drive('072', sample_day, sample_day, clock=FakeClock(at(10, 0)),
                                refused_locks=[self.lock_file('072')], probe_one=True)
        self.assertEqual((busy_probe.code, busy_probe.summary['captured'], busy_probe.time.sleeps),
                         (1, 0, []))
        # --allow-daytime permits daytime 072 runs while keeping the 01:30-02:30 nightly lookback blackout.
        self.assertFalse(backfill.is_blackout('072', at(10, 0), allow_daytime=True))
        self.assertTrue(backfill.is_blackout('072', at(1, 46), allow_daytime=True))
        daytime_full = self.drive('072', sample_day, sample_day, clock=FakeClock(at(10, 0)),
                                  allow_daytime=True)
        self.assertEqual((daytime_full.code, daytime_full.summary['status'],
                          daytime_full.summary['captured']), (0, 'backfill_complete', 8))

    def test_no_completion_receipts_and_no_live_imports(self):
        result = self.drive('027', date(2025, 1, 1), date(2025, 1, 2))
        self.assertEqual(len(result.captures), 2)
        state = self.folder / 'collector-state'
        self.assertTrue(state.is_dir())
        self.assertEqual([path.name for path in state.iterdir() if 'complete' in path.name], [])
        for name in ('tunnel', 'raw_collect', 'raw_coordination', 'fcntl'):
            self.assertNotIn(name, sys.modules)
        for module in ('raw_backfill.py', 'yfn_backfill.py'):
            tree = ast.parse((HERE / module).read_text(encoding='utf-8'))
            for node in tree.body:
                if isinstance(node, ast.Import):
                    names = {alias.name for alias in node.names}
                elif isinstance(node, ast.ImportFrom):
                    names = {node.module or ''}
                else:
                    continue
                self.assertFalse(names & {'psycopg', 'simplejson', 'raw_collect', 'tunnel',
                                         'raw_coordination', 'fcntl'}, (module, names))


if __name__ == '__main__':
    unittest.main()
