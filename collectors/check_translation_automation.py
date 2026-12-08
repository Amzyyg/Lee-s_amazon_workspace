"""Offline checks of the background translation worker's pure logic, its lane scheduling, its per-attempt gate behaviour,
and of the snapshot installation helper.

Run from the `collectors` directory with any Python 3.11+ interpreter:

    python -B check_translation_automation.py

Nothing here imports psycopg, opens a socket, reads a real credential or calls a provider at module import time: the DB
layer is replaced by an in-memory fake and the provider by a scripted fake for the worker-loop checks. The snapshot helper
is imported from deploy/qinglong and run against a temporary private directory. Exit code 0 and one JSON line on success.
"""
import contextlib
import importlib.util
import json
import os
import stat
import sys
import tempfile
import threading
import time
import types
from datetime import datetime, timedelta, timezone
from pathlib import Path

import translation_automation as engine

checks = 0
_MISSING = object()


def check(condition, name):
    global checks
    if not condition:
        raise AssertionError(name)
    checks += 1


def key(identifier, priority, host='api.example.com', enabled=True, channel=None, model=None):
    return {'id': identifier, 'channel': channel or ('channel-' + identifier),
            'baseUrl': 'https://' + host + '/v1', 'model': model or ('model-' + identifier),
            'secret': 'secret-' + identifier + '-01', 'enabled': enabled, 'priority': priority}


def snapshot_file(directory, revision, keys):
    path = Path(directory) / 'translation-keys.json'
    path.write_text(json.dumps({'version': 1, 'revision': revision, 'targetLanguage': 'zh-CN', 'keys': keys}),
                    encoding='utf-8')
    return path


@contextlib.contextmanager
def patched(module, **values):
    saved = {name: getattr(module, name, _MISSING) for name in values}
    for name, value in values.items():
        setattr(module, name, value)
    try:
        yield
    finally:
        for name, value in saved.items():
            if value is _MISSING:
                delattr(module, name)
            else:
                setattr(module, name, value)


class FakeResult:
    def __init__(self, rows=None):
        self._rows = rows or []

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class FakeConnection:
    """Only the calls the lane worker/gate helpers make; no SQL is parsed."""

    def __init__(self):
        self.executed = []

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def execute(self, sql, params=None):
        self.executed.append((sql, params))
        return FakeResult()

    def commit(self):
        return None


@contextlib.contextmanager
def fake_psycopg(connection):
    module = types.ModuleType('psycopg')
    module.connect = lambda **_kwargs: connection
    saved = sys.modules.get('psycopg')
    sys.modules['psycopg'] = module
    try:
        yield
    finally:
        if saved is None:
            sys.modules.pop('psycopg', None)
        else:
            sys.modules['psycopg'] = saved


def gate_payload(revision, keys):
    return {'version': 1, 'revision': revision, 'targetLanguage': 'zh-CN', 'keys': keys}


class Probe:
    """Scripted fake provider that MEASURES the real overlap of concurrent worker attempts."""

    def __init__(self, outcome=None, delay=0.06):
        self.outcome = outcome or (lambda _key, texts: {text: '译文-' + text for text in texts})
        self.delay = delay
        self.lock = threading.Lock()
        self.calls = []
        self.overall = 0
        self.max_overall = 0
        self.host_now, self.max_host = {}, {}
        self.secret_now, self.max_secret = {}, {}

    def translate(self, attempt_key, texts, timeout=None):
        host = attempt_key['baseUrl'].split('//', 1)[1].split('/', 1)[0]
        shared = (host, attempt_key['secret'])
        with self.lock:
            self.calls.append((attempt_key['id'], list(texts)))
            self.overall += 1
            self.max_overall = max(self.max_overall, self.overall)
            self.host_now[host] = self.host_now.get(host, 0) + 1
            self.max_host[host] = max(self.max_host.get(host, 0), self.host_now[host])
            self.secret_now[shared] = self.secret_now.get(shared, 0) + 1
            self.max_secret[shared] = max(self.max_secret.get(shared, 0), self.secret_now[shared])
        try:
            if self.delay:
                time.sleep(self.delay)
            outcome = self.outcome(attempt_key, texts)
            if isinstance(outcome, engine.ProviderFailure):
                raise outcome
            return outcome
        finally:
            with self.lock:
                self.overall -= 1
                self.host_now[host] -= 1
                self.secret_now[shared] -= 1


def run_lanes(keys, batches, snapshots, probe, budget=None, cached=None, gate_log=None):
    """Drive the real lane scheduler plus the bounded worker threads against a fake DB, gate and provider."""
    lanes = engine.execution_lanes(keys)
    tasks = engine.plan_lane_tasks(lanes, engine.distribute(batches, lanes))
    results = engine.lane_stats(lanes)
    stopped, errors, lock = set(), [], threading.Lock()
    stop_event = threading.Event()
    persisted, attempts, cached_calls = [], [], []
    gate_calls = {'count': 0}

    def gate(_conn, _revision):
        if gate_log is not None:
            gate_log.append('gate')
        index = min(gate_calls['count'], len(snapshots) - 1)
        gate_calls['count'] += 1
        return snapshots[index]

    def cached_texts(_conn, texts=None):
        cached_calls.append(list(texts or []))
        return set(cached or ())

    args = ({}, 'rev_1', tasks, time.monotonic() + 30, stop_event, budget or engine.AttemptGate(), results,
            stopped, lock, errors)
    threads = [threading.Thread(target=engine._lane_worker, args=args)
               for _ in range(min(len({lane['index'] for lane, _batch in tasks}), engine.MAX_LANE_THREADS))]
    with fake_psycopg(FakeConnection()), patched(
            engine,
            _gate_snapshot=gate,
            _lock_terms=lambda _conn, texts: list(texts),
            _unlock_terms=lambda _conn, _texts: None,
            _cached_texts=cached_texts,
            _persist=lambda _conn, translations, model, channel: persisted.append(
                (model, channel, dict(translations))),
            _record_attempts=lambda _conn, texts, code: attempts.append((list(texts), code)),
            translate_batch=probe.translate):
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
    return {'lanes': lanes, 'results': results, 'channels': engine.aggregate_results(results),
            'providerCalls': probe.calls, 'gateCalls': gate_calls['count'], 'persisted': persisted,
            'attempts': attempts, 'cachedCalls': cached_calls, 'errors': errors, 'stopped': stopped,
            'stopEvent': stop_event}


def load_helper():
    candidates = [
        Path(__file__).resolve().parents[1] / 'deploy' / 'qinglong' / 'translation_sync.py',
        Path(__file__).resolve().with_name('translation_sync.py'),
    ]
    for path in candidates:
        if path.is_file():
            spec = importlib.util.spec_from_file_location('translation_sync_helper', path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module
    raise RuntimeError('SYNC_HELPER_NOT_FOUND')


def expect_helper_error(helper, code, call, name):
    try:
        call()
    except helper.HelperError as error:
        check(str(error) == code, name)
        return
    check(False, name)


def main():
    # ---------------------------------------------------------------- exact trim identity and exclusions
    check(engine.trim('  Blue Ring \u3000') == 'Blue Ring', 'Trim removes only the defined whitespace set')
    check(engine.classify('Blue Ring') == 'valid', 'A normal term is translatable')
    check(engine.classify('B0ABCDE123') == 'asin', 'An ASIN-only term is excluded')
    check(engine.classify('b0abcde123') == 'asin', 'The ASIN-only rule ignores letter case like the SQL pattern')
    check(engine.classify('B0ABCDE12') == 'valid', 'A 9-character B0-prefixed word is not an ASIN')
    check(engine.classify('x' * 501) == 'toolong', 'A term over 500 characters is excluded')
    check(engine.classify('   ') == 'empty', 'An empty term is excluded')
    check(engine.classify('蓝 Ring') == 'valid', 'Unicode is preserved as written')

    now = datetime(2026, 5, 1, 12, 0, tzinfo=timezone.utc)
    terms = ['Blue Ring', ' blue ring ', 'B0ABCDE123', 'x' * 501, '', 'Ring']
    pending, excluded, cooling = engine.select_work(terms, {'Blue Ring'}, {}, now)
    check(pending == ['blue ring', 'Ring'],
          'Only uncached valid terms are pending and case is NOT folded (Blue Ring != blue ring)')
    check(excluded == 3, 'Empty, ASIN-only and over-length terms are counted as excluded')
    check(cooling == 0, 'A term without an attempt record is scheduled')

    attempts = {'Ring': (1, now - timedelta(minutes=10))}
    check(engine.select_work(['Ring'], set(), attempts, now)[0] == [],
          'A term that failed minutes ago stays in cooldown instead of being charged again')
    old = {'Ring': (1, now - timedelta(hours=2))}
    check(engine.select_work(['Ring'], set(), old, now)[0] == ['Ring'], 'The cooldown expires after attempts*1h')
    capped = {'Ring': (100, now - timedelta(hours=23))}
    check(engine.select_work(['Ring'], set(), capped, now)[0] == [], 'The cooldown is capped at 24 hours')
    check(engine.select_work(['Ring'], set(), capped, now)[2] == 1, 'A cooling term is reported separately')

    # ---------------------------------------------------------------- runtime-controlled, strict, bounded limits
    defaults = engine.runtime_limits({})
    check(defaults == {'batch_size': 50, 'batch_chars': 10000, 'max_batches': 120, 'max_seconds': 480},
          'Absent runtime keys keep the documented defaults')
    first_run = engine.runtime_limits({'batch_size': 5, 'max_batches_per_run': 3})
    check(first_run['batch_size'] == 5 and first_run['max_batches'] == 3 and first_run['max_seconds'] == 480,
          'The bounded first verification uses 5-word batches and 3 batches without editing source constants')
    for bad in ({'batch_size': 0}, {'batch_size': 51}, {'batch_size': True}, {'batch_size': '5'},
                {'max_batch_chars': 99}, {'max_batch_chars': 10001}, {'max_batches_per_run': 0},
                {'max_batches_per_run': 121}, {'max_run_seconds': 29}, {'max_run_seconds': 481}):
        try:
            engine.runtime_limits(bad)
            check(False, 'An out-of-range runtime limit must be refused: ' + repr(bad))
        except RuntimeError as error:
            check(str(error) == 'INVALID_RUNTIME_LIMIT', 'An out-of-range runtime limit is refused: ' + repr(bad))
    check(engine.runtime_limits({'batch_size': 1})['batch_size'] == 1 and
          engine.runtime_limits({'max_run_seconds': 30})['max_seconds'] == 30,
          'The documented runtime lower bounds are accepted')

    # ---------------------------------------------------------------- batches, channels, distribution
    batches = engine.build_batches([str(index) for index in range(120)])
    check(all(len(batch) <= engine.MAX_BATCH_ITEMS for batch in batches) and
          sum(len(batch) for batch in batches) == 120, 'Batches never exceed 50 items and lose nothing')
    long_terms = ['y' * 500] * 30
    long_batches = engine.build_batches(long_terms)
    check(all(sum(len(text) for text in batch) <= engine.MAX_BATCH_CHARS for batch in long_batches),
          'Batches never exceed 10000 characters')

    # ---------------------------------------------------------------- execution lanes: one per unique credential tuple
    # A three-host fixture with eleven saved configurations, priority order deliberately mixed across providers:
    #   one.example.com   k-one-a (model-a), k-one-b (model-b)
    #   two.example.com   k-two-a (model-a) and k-two-b (model-b) behind ONE shared secret
    #   three.example.com k-three-a, k-three-b, k-three-c (each own model + secret)
    # plus an exact duplicate of k-one-a's tuple and one disabled configuration.
    fixture = [
        key('k-two-a', 1, host='two.example.com', channel='two', model='model-a'),
        key('k-one-a', 2, host='one.example.com', channel='one', model='model-a'),
        key('k-three-a', 3, host='three.example.com', channel='three', model='model-a'),
        key('k-two-b', 4, host='two.example.com', channel='two', model='model-b'),
        key('k-one-b', 5, host='one.example.com', channel='one', model='model-b'),
        key('k-three-b', 6, host='three.example.com', channel='three', model='model-b'),
        dict(key('k-one-a-dup', 7, host='one.example.com', channel='one', model='model-a'), secret='secret-k-one-a-01'),
        key('k-three-c', 8, host='three.example.com', channel='three', model='model-c'),
        key('k-three-d', 9, host='three.example.com', channel='three', model='model-d'),
        key('k-three-e', 10, host='three.example.com', channel='three', model='model-e'),
        key('k-disabled', 11, host='one.example.com', channel='one', model='model-f', enabled=False)
    ]
    fixture[0]['secret'] = 'shared-two'
    fixture[3]['secret'] = 'shared-two'
    lanes = engine.execution_lanes(fixture)
    check(len(lanes) == 9, 'One lane per unique enabled host+model+secret tuple; a duplicate tuple is coalesced')
    check(all(lane['key']['enabled'] is True for lane in lanes), 'A disabled configuration never becomes a lane')
    check([lane['host'] for lane in lanes[:3]] == ['two.example.com', 'one.example.com', 'three.example.com'],
          'The lane order is provider-interleaved: one lane per host in saved priority order, not a full host block')
    check([lane['host'] for lane in lanes[:7]] == ['two.example.com', 'one.example.com', 'three.example.com',
                                                   'two.example.com', 'one.example.com', 'three.example.com',
                                                   'three.example.com'],
          'A host with many keys only fills the later windows instead of the whole first batch window')
    check([lane['index'] for lane in lanes] == list(range(len(lanes))), 'Every lane carries its own stable index')
    tuples = [(lane['host'], lane['model'], lane['key']['secret']) for lane in lanes]
    check(len(set(tuples)) == len(tuples), 'No lane repeats another lane exactly (an identical tuple is never billed twice)')
    shared = [lane for lane in lanes if lane['key']['secret'] == 'shared-two']
    check(len(shared) == 2 and {lane['model'] for lane in shared} == {'model-a', 'model-b'},
          'The same key used by two models inside one host stays two lanes sharing that key rate limit')

    # Every enabled configuration participates; nothing is dropped by a host or lane count limit.
    many = [key('m%02d' % index, index, host='api%d.example.com' % (index % 6), model='model-%02d' % index)
            for index in range(16)]
    check(len(engine.execution_lanes(many)) == 16,
          'All 16 enabled configurations become lanes instead of being truncated to four hosts')
    hostless = dict(key('nohost', 1), baseUrl='https:///v1')
    check(engine.execution_lanes([hostless]) == [], 'A credential without a resolvable host never becomes a lane')
    check(engine.execution_lanes([key('off', 1, enabled=False)]) == [], 'No enabled credential means no lane at all')

    many_batches = [['term-%03d' % index] for index in range(120)]
    assignments = engine.distribute(many_batches, lanes)
    flat = [text for lane_batches in assignments for batch in lane_batches for text in batch]
    check(sorted(flat) == sorted(['term-%03d' % index for index in range(120)]),
          'Every batch is assigned to exactly one lane, so no term is ever sent twice')
    check(len(assignments) == len(lanes), 'Every lane receives its own batch list')
    check([len(entry) for entry in assignments] == [14, 14, 14, 13, 13, 13, 13, 13, 13],
          'Batches are spread over all lanes round-robin instead of piling onto the first provider')
    check(engine.distribute([['w']], []) == [], 'No lane receives work when no lane exists')

    # A bounded first run on real data: 15 words, 5 per batch, three hosts -> every lane gets one initial batch.
    three_hosts = engine.execution_lanes([key('h1', 1, host='one.example.com'), key('h2', 2, host='two.example.com'),
                                          key('h3', 3, host='three.example.com')])
    first_batches = engine.build_batches(['word-%02d' % index for index in range(15)], 5, 10000)
    first_split = engine.distribute(first_batches, three_hosts)
    check(len(first_batches) == 3 and all(len(batch) == 5 for batch in first_batches) and
          [len(entry) for entry in first_split] == [1, 1, 1],
          '15 words / batch_size 5 over three hosts gives each host exactly one initial batch')

    # The worker FIFO must interleave by batch round: lane block A3/B2/C1 may not hand all three A batches first.
    a_batches, b_batches, c_batches = [['a1'], ['a2'], ['a3']], [['b1'], ['b2']], [['c1']]
    planned = engine.plan_lane_tasks(three_hosts, [a_batches, b_batches, c_batches])
    check([lane['index'] for lane, _batch in planned] == [0, 1, 2, 0, 1, 0],
          'The worker FIFO interleaves lanes by batch round: every lane runs its first batch before any lane runs a second')
    expected = [a_batches[0], b_batches[0], c_batches[0], a_batches[1], b_batches[1], a_batches[2]]
    check(len(planned) == len(expected) and all(
              batch is wanted for (_lane, batch), wanted in zip(planned, expected)),
          'Interleaving keeps every batch exactly once: no batch is duplicated, dropped or reordered inside its lane')

    # ---------------------------------------------------------------- bounded in-flight permits: 12 total / 4 host / 2 secret
    def measure(hosts, secret_of):
        budget = engine.AttemptGate()
        counting = {'now': 0, 'max': 0}
        guard = threading.Lock()
        deadline = time.monotonic() + 60

        def hold(host, secret):
            granted = budget.acquire(host, secret, deadline)
            try:
                if granted:
                    with guard:
                        counting['now'] += 1
                        counting['max'] = max(counting['max'], counting['now'])
                    time.sleep(0.2)
            finally:
                if granted:
                    with guard:
                        counting['now'] -= 1
                    budget.release(host, secret)

        holders = [threading.Thread(target=hold, args=(host, secret_of(host, index)))
                   for index, host in enumerate(hosts)]
        for holder in holders:
            holder.start()
        for holder in holders:
            holder.join()
        return counting['max']

    check(measure(['one.example.com'] * 16, lambda _host, index: 'secret-%02d' % index) <= engine.MAX_HOST_INFLIGHT,
          'A single provider host never exceeds four in-flight attempts')
    check(measure(['api%d.example.com' % (index % 4) for index in range(16)],
                  lambda _host, index: 'secret-%02d' % index) <= engine.MAX_LANE_THREADS,
          'The whole worker never exceeds twelve in-flight attempts across hosts')
    shared_peak = measure(['one.example.com'] * 8, lambda _host, _index: 'one-shared-secret')
    check(shared_peak <= engine.MAX_SECRET_INFLIGHT,
          'One secret reused by many models of one host never exceeds two in-flight attempts')
    check(shared_peak >= 2, 'Two attempts on the same shared secret can still overlap (no accidental serialization)')

    # ---------------------------------------------------------------- strict mapping and snapshot validation
    mapping = engine.parse_mapping(json.dumps({'choices': [{'message': {'content': json.dumps(
        {'items': [{'id': '0', 'translation': '阿尔法'}, {'id': '1', 'translation': '贝塔'}]})}}]}), ['0', '1'])
    check(mapping == {'0': '阿尔法', '1': '贝塔'}, 'A complete id mapping is accepted')
    for bad in ([{'id': '0', 'translation': '阿尔法'}],
                [{'id': '0', 'translation': '阿尔法'}, {'id': '0', 'translation': '重复'}],
                [{'id': '0', 'translation': '阿尔法'}, {'id': '1', 'translation': '  '}],
                [{'id': '0', 'translation': '阿尔法'}, {'id': '2', 'translation': '额外'}]):
        payload = json.dumps({'choices': [{'message': {'content': json.dumps({'items': bad})}}]})
        try:
            engine.parse_mapping(payload, ['0', '1'])
            check(False, 'A partial, duplicated, empty or invented mapping must be rejected')
        except engine.ProviderFailure as failure:
            check(failure.code == 'MALFORMED', 'A partial, duplicated, empty or invented mapping is rejected')

    with tempfile.TemporaryDirectory() as directory:
        path = snapshot_file(directory, 'rev_7', [key('a', 1)])
        loaded = engine.load_snapshot(path, 'rev_7')
        check(loaded is not None and loaded['revision'] == 'rev_7', 'A current snapshot is loadable')
        check(engine.load_snapshot(path, 'rev_8') is None, 'A stale revision blocks every send')
        broken = snapshot_file(directory, 'rev_9', [dict(key('a', 1), secret='short')])
        check(engine.load_snapshot(broken, 'rev_9') is None, 'An invalid snapshot is refused, never used')
        check(engine.load_snapshot(Path(directory) / 'absent.json', 'rev_9') is None,
              'A missing snapshot is refused, never treated as empty')
        empty = snapshot_file(directory, 'rev_10', [])
        check(engine.load_snapshot(empty, 'rev_10') is not None, 'An empty key list is a valid snapshot')

    # ---------------------------------------------------------------- durable gate
    check(engine.gate_allows((True, 'synced', 'rev_3', 'rev_3'), 'rev_3'),
          'The worker may send only with enabled + synced + applied == desired')
    check(not engine.gate_allows((True, 'pending', 'rev_3', 'rev_2'), 'rev_3'),
          'A pending revision blocks the worker')
    check(not engine.gate_allows((False, 'synced', 'rev_3', 'rev_3'), 'rev_3'),
          'A disabled row blocks the worker')
    check(not engine.gate_allows((True, 'failed', 'rev_4', 'rev_3'), 'rev_4'),
          'A failed revision blocks the worker')
    check(not engine.gate_allows(None, 'rev_3'), 'A missing row blocks the worker')
    check(not engine.gate_allows((True, 'synced', 'rev_3', 'rev_3'), 'rev_4'),
          'A snapshot of another revision blocks the worker')

    # ---------------------------------------------------------------- run status: measured, never fake-complete
    check(engine.classify_run(0, 0, 0, []) == 'completed', 'Nothing pending and no error is completed')
    check(engine.classify_run(4, 0, 0, []) == 'completed', 'A pass that translated everything is completed')
    check(engine.classify_run(0, 15, 15, ['TRANSPORT']) == 'failed',
          'A cold run whose attempts all failed is failed, never completed')
    check(engine.classify_run(0, 0, 15, []) == 'partial',
          'Only cooling terms remain -> still uncached -> partial, never completed')
    check(engine.classify_run(3, 2, 2, []) == 'partial', 'A partially translated pass is partial')
    check(engine.classify_run(3, 0, 0, ['CHANNEL_FAILED']) == 'partial',
          'A channel failure is never reported as completed')
    check(engine.classify_run(3, 0, 0, [], True) == 'partial',
          'A pass stopped by a changed gate is partial even when nothing else remains')

    # ---------------------------------------------------------------- permits and the gate immediately before a request
    # The gate is read AFTER the permit wait: with one global permit the attempts strictly alternate
    # gate -> request -> gate -> request, so no request is ever sent on a gate read taken before a wait.
    keys = [key('a', 1, channel='primary', model='model-a'),
            key('b', 2, channel='primary', model='model-b')]
    log = []

    def ordered(attempt_key, texts):
        log.append('provider-' + attempt_key['id'])
        return {text: '译文-' + text for text in texts}

    outcome = run_lanes(keys, [['term-one'], ['term-two']], [gate_payload('rev_1', keys)],
                        Probe(outcome=ordered, delay=0.02), budget=engine.AttemptGate(global_limit=1),
                        gate_log=log)
    check(len(log) == 4 and log[0] == 'gate' and log[2] == 'gate' and log[1].startswith('provider-') and
          log[3].startswith('provider-'),
          'The gate is re-read after the permit wait, immediately before every request')
    check(len(outcome['persisted']) == 2, 'Both lanes translate once a permit becomes free')

    # A credential deleted from the CURRENT snapshot stops the lane before the request (no stale lane entry is used).
    single = [key('a', 1, channel='primary', model='model-a')]
    outcome = run_lanes(single, [['term-one', 'term-two']], [gate_payload('rev_1', [])], Probe(delay=0.0))
    check(outcome['gateCalls'] == 1 and not outcome['providerCalls'] and not outcome['persisted'],
          'A credential deleted from the current snapshot is never used: the lane stops before the request')
    check(outcome['stopEvent'].is_set() and outcome['channels'] == [
        {'channel': 'primary', 'model': 'model-a', 'translated': 0, 'failed': 0, 'errorCode': 'KEY_CHANGED'}],
          'A changed key stops every send and is reported as KEY_CHANGED without inventing a failure')
    check(outcome['attempts'] == [], 'No cooldown is recorded for terms that were never sent')

    # A definitive rejection pauses only its own lane; the other lane keeps translating with its own model.
    def reject_a(attempt_key, texts):
        if attempt_key['id'] == 'a':
            return engine.ProviderFailure('MALFORMED')
        return {text: '译文-' + text for text in texts}

    outcome = run_lanes(keys, [['term-one'], ['term-two']], [gate_payload('rev_1', keys)],
                        Probe(outcome=reject_a, delay=0.02))
    check(sorted(call[0] for call in outcome['providerCalls']) == ['a', 'b'],
          'A rejected credential is attempted exactly once: no rotation onto another key of the same host')
    check(outcome['persisted'] == [('model-b', 'primary', {'term-two': '译文-term-two'})],
          'One failed lane does not stop the other lane from translating')
    check(outcome['attempts'] == [(['term-one'], 'MALFORMED')],
          'The rejected lane cools its own terms down instead of retrying them')
    check({entry['model'] for entry in outcome['channels']} == {'model-a', 'model-b'} and
          {entry['errorCode'] for entry in outcome['channels']} == {None, 'MALFORMED'},
          'Run stats are reported by actual channel/model, including the lane that failed')

    # Unknown upstream outcome (transport/timeout): never resent, attempts cooled down, counted as failed.
    transport_key = key('a', 1, channel='primary', model='model-a')
    outcome = run_lanes([transport_key], [['term-one', 'term-two']], [gate_payload('rev_1', [transport_key])],
                        Probe(outcome=lambda _key, _texts: engine.ProviderFailure('TRANSPORT'), delay=0.0))
    check(len(outcome['providerCalls']) == 1 and outcome['providerCalls'][0][1] == ['term-one', 'term-two'],
          'A transport outcome is never resent: its batch is sent exactly once')
    check(outcome['attempts'] == [(['term-one', 'term-two'], 'TRANSPORT')] and
          outcome['channels'] == [{'channel': 'primary', 'model': 'model-a', 'translated': 0, 'failed': 2,
                                   'errorCode': 'TRANSPORT'}] and not outcome['persisted'],
          'An unknown outcome cools the terms down and is counted as failed, not translated')

    # Every lane participates; stats are per actual channel/model and no term is sent twice.
    keys = [key('a', 1, channel='primary', model='model-a'),
            key('b', 2, channel='primary', model='model-b'),
            key('c', 3, host='api.other.example', channel='other', model='model-c')]
    outcome = run_lanes(keys, [['one'], ['two'], ['three'], ['four']], [gate_payload('rev_1', keys)],
                        Probe(delay=0.02))
    check(sorted(call[1][0] for call in outcome['providerCalls']) == ['four', 'one', 'three', 'two'],
          'All lanes take batches: no configuration waits for another lane to finish first')
    check([(entry['channel'], entry['model'], entry['translated']) for entry in outcome['channels']] ==
          [('primary', 'model-a', 2), ('other', 'model-c', 1), ('primary', 'model-b', 1)],
          'Run stats are reported by the actual channel/model of every lane that translated')

    # The batch's cache is fetched ONCE and cached terms are dropped before the request.
    cached_keys = [key('a', 1, channel='primary', model='model-a')]
    outcome = run_lanes(cached_keys, [['kept-one', 'cached-one'], ['kept-two', 'cached-two']],
                        [gate_payload('rev_1', cached_keys)], Probe(delay=0.0),
                        cached={'cached-one', 'cached-two'})
    check(sorted(call[1] for call in outcome['providerCalls']) == [['kept-one'], ['kept-two']],
          'Terms already cached under the word lock are never sent again')
    check(len(outcome['cachedCalls']) == 2 and all(len(entry) == 2 for entry in outcome['cachedCalls']),
          'The cache of one batch is fetched once per batch, not once per term')

    # ---------------------------------------------------------------- snapshot helper: atomic, serialized, monotonic
    helper = load_helper()
    with tempfile.TemporaryDirectory() as directory:
        private = Path(directory)
        helper.PRIVATE_DIR = private
        helper.SNAPSHOT_PATH = private / 'translation-keys.json'
        helper.SNAPSHOT_LOCK_PATH = private / '.translation-keys.lock'
        helper.check_directory = lambda: None

        first = json.dumps({'revision': 'rev_7', 'targetLanguage': 'zh-CN',
                            'keys': [key('a', 1), key('b', 2)]})
        installed = helper.install(first)
        check(installed['revision'] == 'rev_7' and len(installed['keys']) == 2 and
              helper.read_installed() == installed,
              'A valid payload installs the canonical snapshot and reads back identically')
        check(not list(private.glob('.translation-keys.*.tmp')),
              'No temporary snapshot file is left behind after an atomic install')
        if os.name == 'posix':
            check(stat.S_IMODE(helper.SNAPSHOT_PATH.stat().st_mode) & 0o077 == 0,
                  'The installed snapshot stays owner-only (0600)')

        before = helper.SNAPSHOT_PATH.read_bytes()
        helper.install(first)
        check(helper.SNAPSHOT_PATH.read_bytes() == before,
              'Re-installing the identical revision does not rewrite the fixed snapshot')

        conflicted = json.dumps({'revision': 'rev_7', 'targetLanguage': 'zh-CN',
                                 'keys': [key('a', 1, model='other-model'), key('b', 2)]})
        expect_helper_error(helper, 'REVISION_CONFLICT', lambda: helper.install(conflicted),
                            'The same revision with different content is refused (no silent overwrite)')
        check(helper.SNAPSHOT_PATH.read_bytes() == before, 'A conflicting revision leaves the snapshot untouched')

        older = json.dumps({'revision': 'rev_6', 'targetLanguage': 'zh-CN', 'keys': [key('c', 3)]})
        expect_helper_error(helper, 'REVISION_STALE', lambda: helper.install(older),
                            'A lower numeric revision is refused instead of overwriting newer keys')
        check(helper.SNAPSHOT_PATH.read_bytes() == before, 'A stale revision leaves the snapshot untouched')

        newer = json.dumps({'revision': 'rev_8', 'targetLanguage': 'zh-CN', 'keys': [key('c', 3)]})
        helper.install(newer)
        check(helper.read_installed()['revision'] == 'rev_8' and
              helper.read_installed()['keys'] == [key('c', 3)],
              'A newer revision replaces the fixed snapshot exactly')

        expected = helper.read_installed()
        tampered = json.loads(helper.SNAPSHOT_PATH.read_text(encoding='utf-8'))
        tampered['keys'][0]['model'] = 'tampered-model'
        helper.SNAPSHOT_PATH.write_text(json.dumps(tampered), encoding='utf-8')
        expect_helper_error(helper, 'SNAPSHOT_CONFLICT', lambda: helper.verify(expected),
                            'Verification compares the FULL installed snapshot, not only ids and counts')
        helper.SNAPSHOT_PATH.write_text('not json', encoding='utf-8')
        check(helper.read_installed() is None, 'An unreadable installed snapshot is reported as absent, not trusted')
        helper.SNAPSHOT_PATH.unlink()
        helper.install(newer)
        check(helper.read_installed()['revision'] == 'rev_8', 'A missing snapshot is installed from scratch')

        for bad in ({'revision': 'rev_9', 'targetLanguage': 'en-US', 'keys': []},
                    {'revision': 'nope', 'targetLanguage': 'zh-CN', 'keys': []},
                    {'revision': 'rev_9', 'targetLanguage': 'zh-CN', 'keys': [dict(key('a', 1), extra=1)]},
                    {'revision': 'rev_9', 'targetLanguage': 'zh-CN', 'keys': [key('a', 1), key('a', 2)]}):
            expect_helper_error(helper, 'PAYLOAD_INVALID', lambda payload=bad: helper.parse(json.dumps(payload)),
                                'A malformed payload is refused before any write')

    # ---------------------------------------------------------------- public-address classification
    import ipaddress
    check(engine.is_public(ipaddress.ip_address('93.184.216.34')), 'A public address is allowed')
    for blocked in ('127.0.0.1', '10.1.2.3', '192.168.1.5', '169.254.169.254', '::1', 'fd00::1'):
        check(not engine.is_public(ipaddress.ip_address(blocked)), 'A local address is blocked: ' + blocked)

    # ---------------------------------------------------------------- receipt carries no secret
    line = json.dumps(engine.receipt('tranrun_x', 'partial', 2, 1, 3, 3292, 0,
                                     [{'channel': 'siliconflow', 'model': 'm', 'translated': 2, 'failed': 1,
                                       'errorCode': 'TRANSPORT'}], 'note'))
    check('secret' not in line.lower() and 'https://' not in line, 'The worker receipt carries no key, endpoint or URL')

    print(json.dumps({'offlineChecks': checks, 'status': 'passed', 'networkCalls': 0, 'databaseConnections': 0,
                      'providerCalls': 0}))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except AssertionError as error:
        print(json.dumps({'status': 'failed', 'check': str(error), 'offlineChecks': checks}))
        sys.exit(1)
