"""Opt-in balanced primary routing and bounded fallback for translation_automation.

No credentials, source words or provider bodies are written to the run ledger. A failed
request is checkpointed before fallback. Provider word-attempt failures and exhausted
terms are separate counts. Existing term cooldowns and exact-cache locks remain in force.
"""
import collections
import json
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit


def policy_from_runtime(runtime):
    value = runtime.get('routing')
    if value is None:
        return None
    if not isinstance(value, dict) or value.get('version') != 1:
        raise RuntimeError('INVALID_ROUTING_POLICY')
    primary, fallback = value.get('primary'), value.get('fallback')
    if not isinstance(primary, list) or not 1 <= len(primary) <= 4 or not isinstance(fallback, list) or len(fallback) > 3:
        raise RuntimeError('INVALID_ROUTING_CHANNELS')
    ids = primary + fallback
    if any(not isinstance(item, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', item) for item in ids) or len(set(ids)) != len(ids):
        raise RuntimeError('INVALID_ROUTING_CHANNELS')
    result = {'version': 1, 'primary': list(primary), 'fallback': list(fallback)}
    for name, default, lower, upper in (
            ('max_attempts_per_batch', 4, 1, 4),
            ('max_provider_requests', 120, 1, 120),
            ('channel_cooldown_seconds', 3600, 600, 86400)):
        number = value.get(name, default)
        if isinstance(number, bool) or not isinstance(number, int) or not lower <= number <= upper:
            raise RuntimeError('INVALID_ROUTING_LIMIT')
        result[name] = number
    return result


def selected_lanes(keys, policy):
    """Only the explicitly selected, currently enabled credentials participate; other saved models are untouched."""
    by_id = {key['id']: key for key in keys if key.get('enabled') is True}
    lanes, seen = [], set()
    for identifier in policy['primary'] + policy['fallback']:
        if identifier not in by_id:
            continue
        key = by_id[identifier]
        host = (urlsplit(key['baseUrl']).hostname or '').lower()
        identity = (host, key['model'], key['secret'])
        if not host or identity in seen:
            raise RuntimeError('DUPLICATE_OR_INVALID_ROUTE_TARGET')
        seen.add(identity)
        lanes.append({'id': identifier, 'host': host, 'key': key,
                      'role': 'primary' if identifier in policy['primary'] else 'fallback'})
    return lanes


def balanced_tasks(engine, texts, lanes, limits, rotation=0):
    """Share words, not keys, almost equally; rotate the remainder for tiny queues and interleave bounded batches."""
    if not lanes:
        return collections.deque()
    offset = rotation % len(lanes)
    ordered = lanes[offset:] + lanes[:offset]
    capacity = limits['max_batches'] * limits['batch_size']
    words = sorted(set(texts))[:capacity]
    portions = [engine.build_batches(words[index::len(ordered)], limits['batch_size'], limits['batch_chars'])
                for index in range(len(ordered))]
    tasks = collections.deque()
    for batch_index in range(max((len(batches) for batches in portions), default=0)):
        for lane, batches in zip(ordered, portions):
            if batch_index < len(batches):
                tasks.append((lane, batches[batch_index]))
                if len(tasks) >= limits['max_batches']:
                    return tasks
    return tasks


def fallback_chain(origin, lanes):
    """Own assigned share first; then remaining primaries in saved policy order; then designated reserves."""
    return [origin] + [lane for lane in lanes if lane['id'] != origin['id'] and lane['role'] == 'primary'] + [
        lane for lane in lanes if lane['id'] != origin['id'] and lane['role'] == 'fallback']


def _timestamp(value):
    try:
        result = datetime.fromisoformat(value)
        return result if result.tzinfo else result.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def circuit_history(rows, revision, now):
    """Rows newest-first. Only actual requests count; copied cooldown metadata never extends a circuit."""
    seen, blocked = set(), {}
    for channels in rows:
        if isinstance(channels, str):
            channels = json.loads(channels)
        for item in channels:
            identifier = item.get('credentialId')
            if item.get('revision') != revision or not identifier or not item.get('requests') or identifier in seen:
                continue
            seen.add(identifier)
            until = _timestamp(item.get('circuitUntil'))
            if until and until > now:
                blocked[identifier] = until.isoformat()
    return blocked


class RoutingPass:
    def __init__(self, engine, run_id, revision, lanes, policy, tasks, deadline, circuits=None):
        self.engine, self.run_id, self.revision = engine, run_id, revision
        self.lanes, self.policy, self.tasks, self.deadline = lanes, policy, tasks, deadline
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.budget = engine.AttemptGate()
        self.channel_locks = {lane['id']: threading.Lock() for lane in lanes}
        self.blocked = set(circuits or {})
        self.requests = 0
        self.errors = []
        self.stats = {}
        for lane in lanes:
            identifier, key = lane['id'], lane['key']
            self.stats[identifier] = {
                'credentialId': identifier, 'revision': revision, 'channel': key['channel'], 'model': key['model'],
                'role': lane['role'], 'assigned': 0, 'requests': 0, 'translated': 0, 'failed': 0,
                'fallbackTranslated': 0, 'exhausted': 0, 'errorCode': None, 'failures': [],
                'circuitUntil': (circuits or {}).get(identifier)}
        for lane, texts in tasks:
            self.stats[lane['id']]['assigned'] += len(texts)

    def checkpoint(self, conn):
        # Serialize snapshots and DB writes together: a stale thread must not overwrite a newer failure/success.
        with self.lock:
            conn.execute("UPDATE ops.translation_automation_run SET channels=%s::jsonb, updated_at=clock_timestamp() "
                         "WHERE run_id=%s", (json.dumps(list(self.stats.values()), ensure_ascii=False), self.run_id))
            conn.commit()

    def _attempt(self, conn, lane, work, is_fallback):
        engine, key, identifier = self.engine, lane['key'], lane['id']
        if self.stop.is_set() or time.monotonic() >= self.deadline:
            return 'stop', None
        channel_lock = self.channel_locks[identifier]
        if not channel_lock.acquire(timeout=max(0, self.deadline - time.monotonic())):
            return 'stop', None
        acquired = False
        try:
            with self.lock:
                if identifier in self.blocked:
                    return 'skip', None
                if self.requests >= self.policy['max_provider_requests']:
                    return 'stop', None
            acquired = self.budget.acquire(lane['host'], key['secret'], self.deadline)
            if not acquired or self.stop.is_set() or time.monotonic() >= self.deadline:
                return 'stop', None
            snapshot = engine._gate_snapshot(conn, self.revision)
            current = next((item for item in (snapshot or {}).get('keys', []) if item.get('id') == identifier), None)
            if snapshot is None or current != key or current.get('enabled') is not True:
                with self.lock:
                    self.errors.append('REVISION_OR_KEY_CHANGED')
                self.stop.set()
                return 'stop', None
            # Recheck on EVERY fallback while holding the same exact-term locks, not only before the first request.
            cached = engine._cached_texts(conn, work)
            missing = [text for text in work if text not in cached]
            if not missing:
                return 'success', None
            with self.lock:
                if self.stop.is_set() or time.monotonic() >= self.deadline or self.requests >= self.policy['max_provider_requests']:
                    return 'stop', None
                self.requests += 1
                self.stats[identifier]['requests'] += 1
            start = time.monotonic()
            try:
                translations = engine.translate_batch(current, missing,
                    timeout=min(engine.MAX_CALL_SECONDS, max(1, self.deadline - time.monotonic())))
            except engine.ProviderFailure as error:
                now = datetime.now(timezone.utc)
                with self.lock:
                    row = self.stats[identifier]
                    row['failed'] += len(missing)
                    row['errorCode'] = error.code
                    row['circuitUntil'] = (now + timedelta(seconds=self.policy['channel_cooldown_seconds'])).isoformat()
                    detail = {'code': error.code, 'at': now.isoformat(), 'words': len(missing),
                              'fallback': is_fallback, 'elapsedMs': round((time.monotonic() - start) * 1000)}
                    detail.update(getattr(error, 'detail', {}))
                    row['failures'].append(detail)
                    self.blocked.add(identifier)
                self.checkpoint(conn)  # Failure evidence must be durable BEFORE another paid attempt.
                return 'failure', error.code
            # An uncertain storage result is NOT a provider failure and must never fall through to another provider.
            engine._persist(conn, translations, current['model'], current['channel'])
            with self.lock:
                row = self.stats[identifier]
                row['translated'] += len(translations)
                row['fallbackTranslated'] += len(translations) if is_fallback else 0
                row['lastSuccessAt'] = datetime.now(timezone.utc).isoformat()
                row['circuitUntil'] = None
            self.checkpoint(conn)
            return 'success', None
        finally:
            if acquired:
                self.budget.release(lane['host'], key['secret'])
            channel_lock.release()

    def process_batch(self, conn, origin, batch):
        engine = self.engine
        owned = engine._lock_terms(conn, batch)
        try:
            cached = engine._cached_texts(conn, owned)
            work = [text for text in owned if text not in cached]
            if not work:
                return
            attempts, last_error, last_lane = 0, None, None
            for lane in fallback_chain(origin, self.lanes):
                if self.stop.is_set() or time.monotonic() >= self.deadline or attempts >= self.policy['max_attempts_per_batch']:
                    break
                outcome, code = self._attempt(conn, lane, work, lane['id'] != origin['id'] or lane['role'] == 'fallback')
                if outcome == 'success':
                    return
                if outcome == 'failure':
                    attempts += 1
                    last_error, last_lane = code, lane
                if outcome == 'stop':
                    break
            if last_error and not self.stop.is_set():
                # One term cooldown increment per exhausted chain, not once per failed provider.
                cached_after = engine._cached_texts(conn, work)
                still_missing = [text for text in work if text not in cached_after]
                engine._record_attempts(conn, still_missing, last_error)
                with self.lock:
                    self.stats[last_lane['id']]['exhausted'] += len(still_missing)
                self.checkpoint(conn)
        finally:
            engine._unlock_terms(conn, owned)

    def _worker(self, params):
        import psycopg
        try:
            with psycopg.connect(**dict({'connect_timeout': self.engine.CONNECT_TIMEOUT_SECONDS}, **params)) as conn:
                conn.execute("SET statement_timeout = '%ds'" % self.engine.MAX_STATEMENT_SECONDS)
                conn.commit()
                while not self.stop.is_set() and time.monotonic() < self.deadline:
                    with self.lock:
                        if not self.tasks:
                            return
                        lane, batch = self.tasks.popleft()
                    self.process_batch(conn, lane, batch)
        except Exception:
            with self.lock:
                self.errors.append('ROUTING_STORAGE_OR_WORKER_FAILED')
            self.stop.set()

    def run(self, params):
        threads = [threading.Thread(target=self._worker, args=(params,), name='translation-balanced')
                   for _ in range(min(4, len(self.tasks)))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        if self.errors:
            for row in self.stats.values():
                row['workerErrors'] = sorted(set(self.errors))
        return list(self.stats.values()), self.errors, self.stop.is_set()


def run_pass(engine, conn, params, run_id, revision, keys, pending, limits, policy, started, deadline):
    lanes = selected_lanes(keys, policy)
    rows = conn.execute("SELECT channels FROM ops.translation_automation_run WHERE started_at>=clock_timestamp()-interval '24 hours' "
                        "ORDER BY started_at DESC LIMIT 144").fetchall()
    conn.commit()
    circuits = circuit_history([row[0] for row in rows], revision, started)
    primaries = [lane for lane in lanes if lane['role'] == 'primary' and lane['id'] not in circuits]
    if not primaries:
        primaries = [lane for lane in lanes if lane['role'] == 'fallback' and lane['id'] not in circuits]
    tasks = balanced_tasks(engine, pending, primaries, limits, int(started.timestamp()) // 600)
    route = RoutingPass(engine, run_id, revision, lanes, policy, tasks, deadline, circuits)
    route.checkpoint(conn)
    return route.run(params)
