"""Offline checks: fake providers/DB only. Run python -B check_translation_routing.py."""
import collections
import json
import sys
import time
from datetime import datetime, timedelta, timezone

import translation_automation as engine
import translation_routing as routing
from check_translation_automation import FakeConnection, Probe, fake_psycopg, key, patched

checks = 0


def check(value, name):
    global checks
    if not value:
        raise AssertionError(name)
    checks += 1


def policy(**changes):
    return routing.policy_from_runtime({'routing': dict(version=1, primary=['a', 'b', 'c'], fallback=['d'], **changes)})


def keys():
    return [key(letter, index + 1, host=letter + '.example.com', channel='channel-' + letter)
            for index, letter in enumerate('abcd')]


class Harness:
    def __init__(self, outcome=None, settings=None, cached=None, snapshots=None, circuits=None, delay=0):
        self.keys = keys()
        self.policy = settings or policy()
        self.lanes = routing.selected_lanes(self.keys, self.policy)
        self.probe = Probe(outcome, delay=delay)
        self.cache = set(cached or [])
        self.attempts, self.events = [], []
        self.conn = FakeConnection()
        self.snapshots = snapshots or [{'keys': self.keys}]
        self.gates = 0
        self.route = routing.RoutingPass(engine, 'fixture-run', 'rev_1', self.lanes, self.policy,
                                        collections.deque(), time.monotonic() + 20, circuits)

    def gate(self, conn, revision):
        value = self.snapshots[min(self.gates, len(self.snapshots) - 1)]
        self.gates += 1
        return value

    def persist(self, conn, translations, model, channel):
        self.events.append(('persist', channel))
        self.cache.update(translations)

    def record(self, conn, words, code):
        self.attempts.append((list(words), code))

    def context(self, **extra):
        values = dict(_gate_snapshot=self.gate, _cached_texts=lambda conn, texts=None: set(self.cache),
                      _lock_terms=lambda conn, texts: list(texts), _unlock_terms=lambda conn, texts: None,
                      _persist=self.persist, _record_attempts=self.record, translate_batch=self.probe.translate)
        values.update(extra)
        return patched(engine, **values)

    def batch(self, words=None, origin=0, **extra):
        with self.context(**extra):
            self.route.process_batch(self.conn, self.lanes[origin], words or ['fixture-term'])

    def checkpoint_rows(self):
        return [json.loads(args[0]) for sql, args in self.conn.executed if 'SET channels=' in sql]


def main():
    check(routing.policy_from_runtime({}) is None, 'legacy mode remains explicit and backward compatible')
    for bad in ({'version': 2}, {'version': 1, 'primary': [], 'fallback': []},
                {'version': 1, 'primary': ['a', 'a'], 'fallback': []},
                {'version': 1, 'primary': ['a'], 'fallback': ['a']},
                {'version': 1, 'primary': ['a'], 'fallback': [], 'max_provider_requests': True},
                {'version': 1, 'primary': ['a'], 'fallback': [], 'max_attempts_per_batch': 5}):
        try:
            routing.policy_from_runtime({'routing': bad})
            raise AssertionError('bad policy accepted')
        except RuntimeError:
            check(True, 'invalid policy rejected before network access')
    p = policy()
    lanes = routing.selected_lanes(keys(), p)
    limits = {'max_batches': 120, 'batch_size': 50, 'batch_chars': 10000}
    tasks = routing.balanced_tasks(engine, ['word-%04d' % index for index in range(1000)], lanes[:3], limits)
    counts = collections.Counter()
    all_words = []
    for lane, batch in tasks:
        counts[lane['id']] += len(batch)
        all_words += batch
    check(sorted(counts.values()) == [333, 333, 334], '1000 words divided almost equally across three primaries')
    check(len(all_words) == len(set(all_words)) == 1000, 'initial partitions neither duplicate nor lose terms')
    check('d' not in counts, 'reserve receives no initial allocation')
    check([routing.balanced_tasks(engine, ['one'], lanes[:3], limits, i)[0][0]['id'] for i in range(3)] == ['a', 'b', 'c'],
          'single-word queues rotate their first channel')
    small = routing.balanced_tasks(engine, ['w%03d' % i for i in range(1000)], lanes[:3], dict(limits, max_batches=3, batch_size=3))
    check(len(small) == 3 and all(len(batch) == 3 for lane, batch in small), 'canary budget bounds initial terms to nine')
    check([lane['id'] for lane in routing.fallback_chain(lanes[1], lanes)] == ['b', 'a', 'c', 'd'], 'fallback priority excludes already-tried origin')
    check([lane['id'] for lane in routing.selected_lanes([dict(k, enabled=k['id'] != 'b') for k in keys()], p)] == ['a', 'c', 'd'],
          'disabled credential excluded without modifying saved configuration')
    dup = keys()
    dup[3] = dict(dup[0], id='d')
    try:
        routing.selected_lanes(dup, p)
        raise AssertionError('duplicate billed identity accepted')
    except RuntimeError:
        check(True, 'same host/model/key cannot be billed as two fallback identities')

    four = routing.policy_from_runtime({'routing': dict(p, primary=['d', 'a', 'b', 'c'], fallback=[])})
    four_lanes = routing.selected_lanes(keys(), four)
    check([lane['id'] for lane in four_lanes] == ['d', 'a', 'b', 'c'] and all(lane['role'] == 'primary' for lane in four_lanes),
          'SiliconFlow, Spark, Laomo and Tencent are all first-tier primaries in requested order')
    four_tasks = routing.balanced_tasks(engine, ['four-%04d' % i for i in range(1000)], four_lanes, limits)
    four_counts = collections.Counter()
    four_words = []
    for lane, batch in four_tasks:
        four_counts[lane['id']] += len(batch)
        four_words.extend(batch)
    check(four_counts == {'d': 250, 'a': 250, 'b': 250, 'c': 250}, '1000 words give each first-tier channel 250 words')
    check(len(four_words) == len(set(four_words)) == 1000, 'four-primary initial shares are disjoint and complete')
    check([routing.balanced_tasks(engine, ['one'], four_lanes, limits, i)[0][0]['id'] for i in range(4)] == ['d', 'a', 'b', 'c'],
          'tiny-queue remainder rotates over all four primaries')
    check([lane['id'] for lane in routing.fallback_chain(four_lanes[1], four_lanes)] == ['a', 'd', 'b', 'c'],
          'failed initial channel is not retried; remaining first-tier channels follow requested order')
    h = Harness(settings=four, delay=0.02)
    h.route.tasks = routing.balanced_tasks(engine, ['four-live-%02d' % i for i in range(80)], h.lanes, dict(limits, batch_size=5))
    with fake_psycopg(h.conn), h.context():
        rows, errors, stopped = h.route.run({})
    check(not errors and not stopped and len(h.cache) == 80 and {identifier for identifier, _ in h.probe.calls} == set('abcd'),
          'all four primaries actually receive initial work with fake providers')
    check(1 < h.probe.max_overall <= 4 and all(value == 1 for value in h.probe.max_host.values()),
          'four-channel concurrency preserves serialization within each channel')
    h = Harness(settings=four, outcome=lambda k, terms: engine.ProviderFailure('TRANSPORT'))
    h.batch()
    check([identifier for identifier, _ in h.probe.calls] == ['d', 'a', 'b', 'c'] and len(h.attempts) == 1,
          'four-primary exhausted chain remains four bounded attempts and one term cooldown')

    h = Harness()
    h.batch()
    check([item[0] for item in h.probe.calls] == ['a'], 'successful primary does not invoke fallback')
    check(h.route.stats['a']['translated'] == 1 and not h.attempts, 'success persisted without failure cooldown')
    h.batch()
    check(len(h.probe.calls) == 1, 'exact cache prevents second billing')

    h = Harness(lambda k, terms: engine.ProviderFailure('TRANSPORT', phase='response_headers', exception_type='TimeoutError')
                if k['id'] == 'a' else {word: 'translated' for word in terms})
    h.batch(['fixture-term', 'second-term'])
    check([item[0] for item in h.probe.calls] == ['a', 'b'], 'failed primary hands same missing words to next primary')
    check(h.route.stats['a']['failed'] == 2 and h.route.stats['b']['fallbackTranslated'] == 2, 'failed attempts and recovered words remain distinct')
    check(not h.attempts and sum(row['exhausted'] for row in h.route.stats.values()) == 0, 'recovered words are not cooled as exhausted')
    check(h.checkpoint_rows()[0][0]['failures'][0]['phase'] == 'response_headers', 'safe error phase is durable before successful fallback')
    h.batch(['third-term'])
    check([item[0] for item in h.probe.calls] == ['a', 'b', 'b'], 'failed primary skipped for all remaining work in this pass')
    serialized = json.dumps(h.checkpoint_rows())
    check('fixture-term' not in serialized and 'secret-' not in serialized and 'https://' not in serialized, 'ledger contains no source text, key or endpoint')

    h = Harness(lambda k, terms: engine.ProviderFailure('MALFORMED', reason='ID_MISSING') if k['id'] != 'd'
                else {word: 'translated' for word in terms})
    h.batch()
    check([item[0] for item in h.probe.calls] == ['a', 'b', 'c', 'd'], 'reserve reached only after three primary failures')
    check(h.route.stats['d']['fallbackTranslated'] == 1 and not h.attempts, 'last-resort success completes the term')

    h = Harness(lambda k, terms: engine.ProviderFailure('HTTP_STATUS', http_status=429))
    h.batch()
    check(len(h.probe.calls) == 4, 'exhausted chain never retries the same provider')
    check(h.attempts == [(['fixture-term'], 'HTTP_STATUS')], 'one cooldown increment for exhausted chain rather than four')
    check(sum(row['failed'] for row in h.route.stats.values()) == 4 and sum(row['exhausted'] for row in h.route.stats.values()) == 1,
          'provider failure word-attempts do not inflate unique exhausted terms')
    check(all(row['failures'][0]['httpStatus'] == 429 for row in h.route.stats.values()), 'actual HTTP status retained safely')

    for option in ({'max_attempts_per_batch': 2}, {'max_provider_requests': 2}):
        h = Harness(lambda k, terms: engine.ProviderFailure('TRANSPORT'), settings=policy(**option))
        h.batch()
        check(len(h.probe.calls) == 2 and len(h.attempts) == 1, 'per-chain and global request caps each stop fallback')

    h = Harness(lambda k, terms: engine.ProviderFailure('TRANSPORT'), snapshots=[{'keys': keys()}, None])
    h.batch()
    check(len(h.probe.calls) == 1 and h.route.stop.is_set(), 'revision change stops before fallback')
    check(not h.attempts, 'administrative stop not misrecorded as new exhausted failure')
    changed = keys()
    changed[1] = dict(changed[1], model='changed')
    h = Harness(lambda k, terms: engine.ProviderFailure('TRANSPORT'), snapshots=[{'keys': keys()}, {'keys': changed}])
    h.batch()
    check(len(h.probe.calls) == 1 and h.route.stop.is_set(), 'changed credential stops fallback without using old snapshot')

    h = Harness()
    def failed_persist(*args):
        raise RuntimeError('CACHE_UNCERTAIN')
    try:
        h.batch(_persist=failed_persist)
        raise AssertionError('uncertain storage was swallowed')
    except RuntimeError:
        check(len(h.probe.calls) == 1, 'uncertain persistence never invokes another paid provider')
    h = Harness()
    h.route.deadline = time.monotonic() - 1
    h.batch()
    check(not h.probe.calls, 'expired whole-run budget sends no request')

    h = Harness()
    def becomes_cached(k, words):
        h.cache.update(words)
        return engine.ProviderFailure('TRANSPORT')
    h.probe.outcome = becomes_cached
    h.batch()
    check(len(h.probe.calls) == 1 and not h.attempts, 'cache rechecked before fallback, not just before original attempt')

    now = datetime.now(timezone.utc)
    until = (now + timedelta(hours=1)).isoformat()
    old = [{'credentialId': 'a', 'revision': 'rev_1', 'requests': 1, 'circuitUntil': until}]
    copied = [{'credentialId': 'a', 'revision': 'rev_1', 'requests': 0, 'circuitUntil': until}]
    check(routing.circuit_history([copied, old], 'rev_1', now) == {'a': until}, 'cooldown survives subsequent empty passes without extending')
    check(routing.circuit_history([old], 'rev_2', now) == {}, 'changed configuration revision does not reuse stale circuit state')
    check(routing.circuit_history([old], 'rev_1', now + timedelta(hours=2)) == {}, 'channel cooldown expires')
    success = [{'credentialId': 'a', 'revision': 'rev_1', 'requests': 1, 'circuitUntil': None}]
    check(routing.circuit_history([success, old], 'rev_1', now) == {}, 'later success supersedes older failure')
    h = Harness(circuits={'a': until})
    h.batch()
    check([item[0] for item in h.probe.calls] == ['b'], 'persisted open circuit bypasses known failing primary')

    h = Harness(delay=0.01)
    h.route.tasks = routing.balanced_tasks(engine, ['parallel-%03d' % i for i in range(120)], h.lanes[:3], dict(limits, batch_size=5))
    with fake_psycopg(h.conn), h.context():
        rows, errors, stopped = h.route.run({})
    check(not errors and not stopped and len(h.cache) == 120, 'threaded worker completes all disjoint assigned terms')
    check(1 < h.probe.max_overall <= 3 and all(v == 1 for v in h.probe.max_host.values()), 'three channels overlap while each channel stays serialized')
    check(len([term for _, terms in h.probe.calls for term in terms]) == 120, 'threaded initial work has no duplicate requests')
    check(sum(row['requests'] for row in rows) == h.route.requests, 'per-channel and global request ledgers agree')

    h = Harness(settings=policy(max_provider_requests=4), delay=0.01)
    h.route.tasks = routing.balanced_tasks(engine, ['bounded-%02d' % i for i in range(30)], h.lanes[:3], dict(limits, batch_size=1))
    with fake_psycopg(h.conn), h.context():
        rows, errors, stopped = h.route.run({})
    check(len(h.probe.calls) == h.route.requests == 4, 'shared request budget is atomic under concurrent workers')

    h = Harness()
    h.route.tasks = collections.deque([(h.lanes[0], ['storage-fixture'])])
    with fake_psycopg(h.conn), h.context(_persist=failed_persist):
        rows, errors, stopped = h.route.run({})
    check(stopped and len(h.probe.calls) == 1 and rows[0]['workerErrors'] == ['ROUTING_STORAGE_OR_WORKER_FAILED'],
          'storage error stops worker and remains durable ledger metadata')

    class FailingCheckpoint(FakeConnection):
        def execute(self, sql, params=None):
            if 'SET channels=' in sql:
                raise RuntimeError('CHECKPOINT_UNAVAILABLE')
            return super().execute(sql, params)
    h = Harness(lambda k, terms: engine.ProviderFailure('TRANSPORT'))
    h.route.tasks = collections.deque([(h.lanes[0], ['checkpoint-fixture'])])
    with fake_psycopg(FailingCheckpoint()), h.context():
        rows, errors, stopped = h.route.run({})
    check(stopped and len(h.probe.calls) == 1, 'failure checkpoint must succeed before a fallback request is allowed')

    h = Harness()
    reads = [0]
    def stop_during_cache(conn, texts=None):
        reads[0] += 1
        if reads[0] == 2:
            h.route.stop.set()
        return set()
    h.batch(_cached_texts=stop_during_cache)
    check(not h.probe.calls, 'stop/deadline is rechecked after cache read immediately before request')

    # Existing transport contracts, now with precise safe diagnostics. No network is opened.
    class Response:
        status = 200
    class Connection:
        status = 200
        failure = None
        def __init__(self, *args):
            self.sock = None
        def request(self, *args, **kwargs):
            if self.failure == 'request':
                raise OSError('must-not-be-logged')
        def getresponse(self):
            if self.failure == 'headers':
                raise TimeoutError('must-not-be-logged')
            response = Response()
            response.status = self.status
            return response
        def close(self):
            pass
    valid = json.dumps({'choices': [{'message': {'content': json.dumps({'items': [{'id': '0', 'translation': '译文'}]})}}]}).encode()
    for failure, status, expected_code, phase in [('headers', 200, 'TRANSPORT', 'response_headers'),
                                                ('request', 200, 'TRANSPORT', 'request'),
                                                (None, 401, 'HTTP_STATUS', 'response_headers')]:
        Connection.failure, Connection.status = failure, status
        with patched(engine, resolve_public=lambda *args: [], ValidatedHttpsConnection=Connection, _read_http_body=lambda *args: valid):
            try:
                engine.translate_batch(keys()[0], ['fixture-term'])
                raise AssertionError('expected provider failure')
            except engine.ProviderFailure as error:
                check(error.code == expected_code and error.detail['phase'] == phase, 'precise transport phase retained')
                check('must-not-be-logged' not in str(error.detail), 'raw exception message excluded')
                if status == 401:
                    check(error.detail['httpStatus'] == 401, 'non-2xx status preserved without reading error body')
    Connection.failure, Connection.status = None, 200
    with patched(engine, resolve_public=lambda *args: [], ValidatedHttpsConnection=Connection, _read_http_body=lambda *args: valid):
        check(engine.translate_batch(keys()[0], ['fixture-term']) == {'fixture-term': '译文'}, 'exact successful mapping preserved')
    malformed = json.dumps({'choices': [{'message': {'content': '{"items":[]}'}}]})
    try:
        engine.parse_mapping(malformed, ['0'])
        raise AssertionError('missing id accepted')
    except engine.ProviderFailure as error:
        check(error.detail['reason'] == 'ID_MISSING', 'malformed mapping reports actionable reason without body')
    check(engine.classify_run(1, 0, 0, [], False) == 'completed', 'recovered run may complete while provider failures stay in channel history')
    print(json.dumps({'status': 'passed', 'routingChecks': checks, 'providerCalls': 0, 'networkCalls': 0, 'databaseConnections': 0}))


if __name__ == '__main__':
    try:
        main()
    except AssertionError as error:
        print(json.dumps({'status': 'failed', 'check': str(error), 'routingChecks': checks}))
        sys.exit(1)
