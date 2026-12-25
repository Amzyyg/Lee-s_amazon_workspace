"""Broker-owned policy, immutable run manifests and durable dispatch records."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import sqlite3


TOOLS = {
    'sellersprite': ('category_search', 'category_report_detail', 'category_trend',
                     'category_demand_report', 'asin_list', 'asin_detail', 'asin_review_list',
                     'keyword_batch_info', 'keyword_trend'),
    'xydc': ('get_asin_orders_last_30_days', 'get_keyword_info', 'get_multi_asin_keyword_comparison'),
}
ERRORS = {
    'invalidRequest': (400, 'Invalid broker request.'),
    'mcpDenied': (403, 'Service or tool access denied.'),
    'settingsConflict': (409, 'Service settings changed.'),
    'planChanged': (409, 'The confirmed plan changed.'),
    'outcomeUnknown': (409, 'Outcome unknown. The reserved call cannot be sent again.'),
    'budgetExceeded': (422, 'Call limit reached.'),
    'toolFailed': (502, 'Tool failed.'),
    'mcpUnavailable': (503, 'Broker unavailable.'),
    'credentialsMissing': (503, 'No active credential.'),
}


class BrokerError(Exception):
    def __init__(self, code, reason=None):
        self.code = code
        self.reason = reason

    def response(self):
        status, message = ERRORS[self.code]
        return status, {'error': {'code': self.code, 'message': self.reason or message}}


def timestamp():
    # Contemporary Asia/Shanghai calendar time, including on hosts without zone files.
    return datetime.now(timezone(timedelta(hours=8))).isoformat()


class Store:
    def __init__(self, path):
        self.path = path
        with self.transaction() as db:
            db.execute("CREATE TABLE IF NOT EXISTS services(provider TEXT PRIMARY KEY, policy TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS runs(run_id TEXT PRIMARY KEY, manifest TEXT NOT NULL)")
            db.execute("""CREATE TABLE IF NOT EXISTS attempts(
                id INTEGER PRIMARY KEY, run_id TEXT, step_id TEXT, provider TEXT NOT NULL,
                tool TEXT NOT NULL, fingerprint TEXT, credential_id TEXT, key_updated TEXT,
                started TEXT NOT NULL, finished TEXT, outcome TEXT NOT NULL, response TEXT)""")
            db.execute("CREATE INDEX IF NOT EXISTS by_run ON attempts(run_id, provider, fingerprint)")
            db.execute("CREATE INDEX IF NOT EXISTS by_service ON attempts(provider, started)")
            for provider in TOOLS:
                db.execute("INSERT OR IGNORE INTO services VALUES (?,?)", (provider, json.dumps({
                    'providerId': provider, 'revision': 0, 'enabled': False, 'agents': [],
                    'tools': [], 'maxBillableCalls': 0})))

    @contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        try:
            with db:
                db.execute('BEGIN IMMEDIATE')
                yield db
        finally:
            db.close()

    def policy(self, db, provider):
        if provider not in TOOLS:
            raise BrokerError('mcpDenied')
        return json.loads(db.execute("SELECT policy FROM services WHERE provider=?", (provider,)).fetchone()[0])

    def status(self, provider, keys):
        with self.transaction() as db:
            policy = self.policy(db, provider)
            probe = db.execute("SELECT * FROM attempts WHERE provider=? AND tool='tools/list' "
                               "ORDER BY id DESC LIMIT 1", (provider,)).fetchone()
            usage = db.execute("SELECT count(*), count(*) FILTER(WHERE outcome IN ('pending','outcomeUnknown')) "
                               "FROM attempts WHERE provider=? AND substr(started,1,7)=? AND run_id IS NOT NULL "
                               "AND outcome NOT IN ('credentialsMissing','mcpUnavailable')",
                               (provider, timestamp()[:7])).fetchone()
            state = 'unavailable' if keys is None else 'active' if keys else 'missing'
            last = None
            if probe:
                last = json.loads(probe['response']) if probe['outcome'] == 'ok' else {
                    'status': probe['outcome'], 'tools': [], 'billingKnown': False}
                if keys and probe['outcome'] == 'ok' and keys[0][0] == probe['credential_id'] and (
                        str(keys[0][2]) == probe['key_updated']):
                    state = 'verified'
                elif keys == [] and probe['outcome'] == 'credentialsMissing':
                    state = 'rejected'
            policy.update(availableTools=list(TOOLS[provider]), keyState=state, lastProbe=last,
                          usage={'monthCalls': usage[0], 'monthUncertain': usage[1]})
            return policy

    def save(self, body):
        provider = body['providerId']
        with self.transaction() as db:
            policy = self.policy(db, provider)
            if type(body['revision']) is not int or body['revision'] != policy['revision']:
                raise BrokerError('settingsConflict')
            limit = body['maxBillableCalls']
            if (type(limit) is not int or not 0 <= limit <= 100 or type(body['enabled']) is not bool
                    or not isinstance(body['agents'], list) or not isinstance(body['tools'], list)):
                raise BrokerError('invalidRequest')
            if not set(body['agents']) <= {'category', 'product', 'voc'} or not set(body['tools']) <= set(TOOLS[provider]):
                raise BrokerError('mcpDenied')
            policy.update(revision=policy['revision'] + 1, enabled=body['enabled'],
                          agents=body['agents'], tools=body['tools'], maxBillableCalls=limit)
            db.execute("UPDATE services SET policy=? WHERE provider=?", (json.dumps(policy), provider))

    def authorize(self, policy, entry, step):
        if (entry not in ('category', 'product') or not policy['enabled'] or entry not in policy['agents']
                or step['tool'] not in policy['tools']):
            raise BrokerError('mcpDenied')
        if step['policyRevision'] != policy['revision']:
            raise BrokerError('planChanged')
        if not policy['maxBillableCalls']:
            raise BrokerError('budgetExceeded')

    def begin(self, body):
        run = body['runId']
        manifest = {name: body[name] for name in ('entry', 'planId', 'revision')}
        if (not all(isinstance(value, str) and value for value in (run, manifest['planId']))
                or type(manifest['revision']) is not int or not body['steps']):
            raise BrokerError('invalidRequest')
        steps = manifest['steps'] = {}
        with self.transaction() as db:
            for item in body['steps']:
                step_id = item['stepId']
                step = {key: item[key] for key in ('providerId', 'tool', 'calls', 'policyRevision')}
                if (not isinstance(step_id, str) or not step_id or step_id in steps
                        or type(step['calls']) is not int or step['calls'] < 1
                        or type(step['policyRevision']) is not int):
                    raise BrokerError('invalidRequest')
                self.authorize(self.policy(db, step['providerId']), manifest['entry'], step)
                steps[step_id] = step
            encoded = json.dumps(manifest, sort_keys=True)
            prior = db.execute("SELECT manifest FROM runs WHERE run_id=?", (run,)).fetchone()
            if prior and prior[0] != encoded:
                raise BrokerError('planChanged')
            db.execute("INSERT OR IGNORE INTO runs VALUES (?,?)", (run, encoded))
            return {'runId': run}

    def reserve(self, body, key_id, updated, probe, previous):
        provider = body['providerId']
        run = step_id = fingerprint = None
        tool = 'tools/list'
        with self.transaction() as db:
            if not probe:
                run, step_id, tool = body['runId'], body['stepId'], body['tool']
                row = db.execute("SELECT manifest FROM runs WHERE run_id=?", (run,)).fetchone()
                if not row:
                    raise BrokerError('mcpDenied')
                manifest = json.loads(row[0])
                steps = manifest['steps']
                step = steps.get(step_id)
                if not step or step['providerId'] != provider or step['tool'] != tool:
                    raise BrokerError('planChanged')
                args = body['arguments']
                if not isinstance(args, dict):
                    raise BrokerError('invalidRequest')
                if tool == 'asin_review_list' and (
                        type(args.get('limit')) is not int or not 1 <= args['limit'] <= 20):
                    raise BrokerError('invalidRequest')
                canonical = json.dumps(args, sort_keys=True, separators=(',', ':'), allow_nan=False)
                fingerprint = hashlib.sha256(canonical.encode()).hexdigest()
                prior = db.execute("SELECT id, outcome, response FROM attempts WHERE run_id=? AND provider=? "
                                   "AND tool=? AND fingerprint=? AND outcome NOT IN ('credentialsMissing','mcpUnavailable') "
                                   "ORDER BY id DESC LIMIT 1",
                                   (run, provider, tool, fingerprint)).fetchone()
                if prior and prior['id'] != previous:
                    if prior['outcome'] == 'ok':
                        result = json.loads(prior['response'])
                        result['reused'] = True
                        return None, result
                    if prior['outcome'] == 'toolFailed':
                        raise BrokerError('toolFailed', json.loads(prior['response']))
                    raise BrokerError('outcomeUnknown')
                policy = self.policy(db, provider)
                self.authorize(policy, manifest['entry'], step)
                confirmed = sum(s['calls'] for s in steps.values() if s['providerId'] == provider)
                total, step_used = db.execute(
                    "SELECT count(*), count(*) FILTER(WHERE step_id=?) FROM attempts WHERE run_id=? AND provider=? "
                    "AND outcome NOT IN ('credentialsMissing','mcpUnavailable')",
                    (step_id, run, provider)).fetchone()
                if total >= min(confirmed, policy['maxBillableCalls']) or step_used >= step['calls']:
                    raise BrokerError('budgetExceeded')
                if key_id is None:
                    raise BrokerError('credentialsMissing')
            attempt = db.execute(
                "INSERT INTO attempts(run_id,step_id,provider,tool,fingerprint,credential_id,key_updated,started,outcome) "
                "VALUES(?,?,?,?,?,?,?,?,'pending')",
                (run, step_id, provider, tool, fingerprint, key_id, str(updated), timestamp())).lastrowid
            return attempt, None

    def finish(self, attempt, outcome, result=None):
        with self.transaction() as db:
            if outcome == 'ok' and 'data' in result:
                used = db.execute("SELECT count(*) FROM attempts WHERE (run_id,provider)="
                                  "(SELECT run_id,provider FROM attempts WHERE id=?) "
                                  "AND outcome NOT IN ('credentialsMissing','mcpUnavailable')", (attempt,)).fetchone()[0]
                result.update(used=used, reused=False)
            db.execute("UPDATE attempts SET finished=?,outcome=?,response=? WHERE id=?",
                       (timestamp(), outcome, json.dumps(result) if result else None, attempt))
            return result
