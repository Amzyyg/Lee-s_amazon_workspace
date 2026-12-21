#!/usr/bin/env python3
"""R5 current-version overlap, race and recovery fixture check (cards 8.4 and 8.5).

Runs on this PC only, against a scratch copy of the disposable loopback PG17 fixture
`reporting_current_rehearsal`. The copy is created with CREATE DATABASE ... TEMPLATE, the SQL scenario
suite and the settled parity check run first, then the two-session races: commit visibility with the
ledger, failure rollback, a stale backfill resumed after a newer commit, lock contention, pointer
deletion, reversal to a smaller batch and atomic option dictionary replacement. The scratch copy is
dropped at the end; the fixture database itself is never modified.

FULL PROJECTOR HOOK: once collectors/reporting_project.py (card 4) exposes project_one, run that path in
place of the direct core.reporting_current_refresh calls made by settle() and by the race sessions; the
assertions in this file stay unchanged.
"""
import os
import queue
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

ROOT = Path(__file__).resolve().parents[2]
PSQL = ROOT / 'tmp/广告有效批次-本地演练/pgsql/bin/psql.exe'
FIXTURE = ROOT / 'tmp/当前版表落地-20261214/fixture'
TEMPLATE = 'reporting_current_rehearsal'
PORT = os.environ.get('R5_REHEARSAL_PORT', '55442')
CHECKS = Path(__file__).resolve().parent
SCENARIOS = CHECKS / 'reporting_current_scenarios.sql'
PARITY = CHECKS / 'reporting_current_parity.sql'

CHECKS_RUN = 0
PHASES = []


def timed(label, action):
    started = time.perf_counter()
    action()
    PHASES.append((label, round((time.perf_counter() - started) * 1000, 1)))


def env(app):
    values = dict(os.environ)
    values.update({'PGHOST': '127.0.0.1', 'PGPORT': PORT, 'PGUSER': 'yfn_admin',
                   'PGPASSFILE': str(FIXTURE / 'pgpass.conf'), 'PGCLIENTENCODING': 'UTF8',
                   'LC_MESSAGES': 'C', 'PGAPPNAME': app})
    return values


def arguments(db):
    return [str(PSQL), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-d', db]


def run(db, sql, app='r5_overlap_check', timeout=180):
    return subprocess.run(arguments(db), input=sql, capture_output=True, text=True,
                          encoding='utf-8', errors='replace', env=env(app), timeout=timeout)


def scalar(db, sql, app='r5_overlap_check'):
    result = run(db, sql, app)
    if result.returncode:
        raise AssertionError('%s: %s' % (app, (result.stderr or result.stdout).strip().splitlines()[:1]))
    return result.stdout.strip()


def require(label, db, sql, expected):
    seen = scalar(db, sql)
    if seen != expected:
        raise AssertionError('%s: %r != %r (%s)' % (label, seen, expected, sql))
    global CHECKS_RUN
    CHECKS_RUN += 1
    print('  ok  %s' % label)


def execute(label, db, sql, app='r5_overlap_check'):
    result = run(db, sql, app)
    if result.returncode:
        raise AssertionError('%s: %s' % (label, '\n'.join(result.stderr.strip().splitlines()[:4])))
    global CHECKS_RUN
    CHECKS_RUN += 1
    print('  ok  %s' % label)


def expects_error(label, db, sql, code, app='r5_overlap_check'):
    result = run(db, sql, app)
    if result.returncode == 0:
        raise AssertionError('%s: expected SQLSTATE %s, statement succeeded' % (label, code))
    if code not in result.stderr:
        raise AssertionError('%s: expected SQLSTATE %s, got %s'
                             % (label, code, result.stderr.strip().splitlines()[:1]))
    global CHECKS_RUN
    CHECKS_RUN += 1
    print('  ok  %s (%s)' % (label, code))


class Session:
    """One long-lived psql session; `sync` waits until every statement before it has finished."""

    def __init__(self, db, name):
        self.name = name
        self.proc = subprocess.Popen(arguments(db), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.PIPE, env=env(name), text=True, encoding='utf-8',
                                     errors='replace', bufsize=1)
        self.lines = queue.Queue()
        self.errors = []
        threading.Thread(target=self._pump, daemon=True).start()
        threading.Thread(target=self._pump_errors, daemon=True).start()

    def _pump(self):
        for line in self.proc.stdout:
            self.lines.put(line.rstrip('\n'))

    def _pump_errors(self):
        for line in self.proc.stderr:
            self.errors.append(line.rstrip('\n'))

    def send(self, sql):
        self.proc.stdin.write(sql.strip() + '\n')
        self.proc.stdin.flush()

    def sync(self, marker='##r5-sync', timeout=60):
        self.send('\\echo ' + marker)
        deadline = time.time() + timeout
        while True:
            remaining = deadline - time.time()
            if remaining <= 0:
                raise AssertionError('%s: timed out waiting for %s; %s'
                                     % (self.name, marker, ' '.join(self.errors[-3:])))
            try:
                if self.lines.get(timeout=remaining) == marker:
                    return
            except queue.Empty:
                continue

    def hold(self, sql):
        self.send(sql)
        self.sync()

    def close(self):
        try:
            self.proc.stdin.write('\\q\n')
            self.proc.stdin.flush()
        except Exception:
            pass
        try:
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()


def create_scratch():
    identity = scalar('postgres', """SELECT inet_server_addr() = inet '127.0.0.1'
        AND current_setting('server_version_num')::int / 10000 = 17
        AND EXISTS (SELECT FROM pg_database WHERE datname = '%s')""" % TEMPLATE)
    if identity != 't':
        raise AssertionError('unexpected fixture identity or loopback PG17 unavailable')
    name = 'reporting_current_rehearsal_scratch_' + uuid.uuid4().hex[:8]
    execute('create scratch copy', 'postgres', 'CREATE DATABASE %s TEMPLATE %s' % (name, TEMPLATE))
    return name


def drop_scratch(name, db_driver='postgres'):
    execute('drop scratch copy', db_driver, 'DROP DATABASE IF EXISTS %s WITH (FORCE)' % name)


def run_file(label, db, path, variables=None, timeout=900):
    args = [str(PSQL), '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-v', 'scratch_db=' + db]
    for key, value in (variables or {}).items():
        args += ['-v', '%s=%s' % (key, value)]
    args += ['-d', db, '-f', str(path)]
    started = time.perf_counter()
    result = subprocess.run(args, capture_output=True, text=True, encoding='utf-8', errors='replace',
                            env=env('r5_overlap_' + label), timeout=timeout)
    elapsed = round((time.perf_counter() - started) * 1000, 1)
    if result.returncode:
        raise AssertionError('%s: %s' % (label, '\n'.join(result.stderr.strip().splitlines()[-6:])))
    global CHECKS_RUN
    CHECKS_RUN += 1
    print('  ok  %s (%s ms)' % (label, elapsed))
    return result


SEED = """
INSERT INTO raw.collection_batch (batch_id,dataset,source_account,scope_key,endpoint,scope,status,finished_at,page_count,row_count)
OVERRIDING SYSTEM VALUE VALUES
 (9301,'sp_campaign','acct-race','race','/fixture','{}','published','2026-12-20 09:00+00',1,1),
 (9302,'sp_campaign','acct-race','race','/fixture','{}','published','2026-12-21 09:00+00',1,1),
 (9303,'sp_campaign','acct-race','race','/fixture','{}','published','2026-12-22 09:00+00',1,1),
 (9304,'sp_campaign','acct-race','race','/fixture','{}','published','2026-12-23 09:00+00',1,1),
 (9306,'sp_campaign','acct-lock','lock','/fixture','{}','published','2026-12-24 09:00+00',1,1),
 (9307,'sp_campaign','acct-lock','lock','/fixture','{}','published','2026-12-25 09:00+00',1,1),
 (9401,'product_performance','acct-dict','dict','/fixture','{}','published','2026-12-20 09:00+00',1,2),
 (9402,'product_performance','acct-dict','dict','/fixture','{}','published','2026-12-21 09:00+00',1,2);
INSERT INTO core.reporting_ad_daily (batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
    business_date,market_id,campaign_id,currency_source,clicks)
VALUES (9301,1,1,'{}','040','SP','campaign','2026-12-20','49','race-a','fixture',1),
       (9304,1,1,'{}','040','SP','campaign','2026-12-23','49','race-a','fixture',4),
       (9306,1,1,'{}','040','SP','campaign','2026-12-24','49','race-lock','fixture',6),
       (9307,1,1,'{}','040','SP','campaign','2026-12-25','49','race-lock','fixture',7);
INSERT INTO core.reporting_sales_daily (batch_id,page_no,row_no,raw_path,interface_code,source_key,dimension,
    business_date,market_id,asin,owner,currency,orders,category)
VALUES (9401,1,1,'{}','070','salesAnalysis','asin','2026-12-20','49','asin-r','alice','USD',1,'A,B'),
       (9401,1,2,'{}','070','salesAnalysis','asin','2026-12-20','49','asin-r','carol','USD',1,'B');
INSERT INTO core.reporting_batch (batch_id,interface_code,row_count) VALUES
 (9301,'040',1),(9304,'040',1),(9306,'040',1),(9307,'040',1),(9401,'070',2);
INSERT INTO raw.current_batch (dataset,source_account,scope_key,batch_id,published_at) VALUES
 ('sp_campaign','acct-race','race',9301,'2026-12-20 10:00+00'),
 ('sp_campaign','acct-lock','lock',9306,'2026-12-24 10:00+00'),
 ('product_performance','acct-dict','dict',9401,'2026-12-20 10:00+00');
CREATE TABLE public.r5_backfill_cursor (scope text PRIMARY KEY, last_batch bigint NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now());
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');
SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');
SELECT core.reporting_current_refresh('product_performance','acct-dict','dict');
"""

RACE_BATCH = """SELECT coalesce(string_agg(DISTINCT batch_id::text, ','), '-')
    FROM mart.reporting_ad_current_candidate WHERE source_account = 'acct-race' AND scope_key = 'race'"""
RACE_EFFECTIVE = """SELECT coalesce(effective_batch_id::text, '-') FROM core.reporting_current_scope
    WHERE source_account = 'acct-race' AND scope_key = 'race'"""
LEDGER = """SELECT count(*) FROM core.reporting_batch WHERE batch_id = %s"""
FAST = """SELECT count(*) FROM core.reporting_current_drift_fast WHERE source_account = '%s'"""
DRIFT = """SELECT count(*) FROM core.reporting_current_drift WHERE source_account = '%s'"""
MEMBERS_STORED = """SELECT coalesce(string_agg(part || '=' || value, ',' ORDER BY part, value), '-')
    FROM core.reporting_sales_option_current WHERE source_account = 'acct-dict'"""


def publish_pointer(db, account, scope, batch, published_at, dataset='sp_campaign'):
    execute('publish pointer %s/%s batch %s' % (account, scope, batch),
            db, """UPDATE raw.current_batch SET batch_id = %s, published_at = '%s'
                   WHERE dataset = '%s' AND source_account = '%s' AND scope_key = '%s'"""
            % (batch, published_at, dataset, account, scope))


def case_commit_visibility(db):
    print('commit visibility of the projection and the ledger')
    publish_pointer(db, 'acct-race', 'race', 9302, '2026-12-21 10:00+00')
    require('unprojected pointer keeps the fallback rows', db, RACE_BATCH, '9301')
    require('ledger row for the pointer batch is absent', db, LEDGER % 9302, '0')
    projector = Session(db, 'r5_overlap_projector')
    try:
        projector.hold("""BEGIN;
INSERT INTO core.reporting_batch (batch_id,interface_code,row_count) VALUES (9302,'040',1);
INSERT INTO core.reporting_ad_daily (batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
    business_date,market_id,campaign_id,currency_source,clicks)
VALUES (9302,1,1,'{}','040','SP','campaign','2026-12-21','49','race-a','fixture',2);
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');""")
        require('uncommitted projection is invisible', db, RACE_BATCH, '9301')
        require('uncommitted ledger row is invisible', db, LEDGER % 9302, '0')
        require('uncommitted scope state is invisible', db, RACE_EFFECTIVE, '9301')
        projector.send('COMMIT;')
        projector.sync()
        require('projected batch appears at commit', db, RACE_BATCH, '9302')
        require('ledger row appears with it', db, LEDGER % 9302, '1')
        require('scope state appears with it', db, RACE_EFFECTIVE, '9302')
    finally:
        projector.close()
    require('no reconciliation pass was needed', db, FAST % 'acct-race', '0')


def case_failure_rollback(db):
    print('failed projection transaction rolls back completely')
    publish_pointer(db, 'acct-race', 'race', 9303, '2026-12-22 10:00+00')
    projector = Session(db, 'r5_overlap_failure')
    try:
        projector.hold("""BEGIN;
INSERT INTO core.reporting_batch (batch_id,interface_code,row_count) VALUES (9303,'040',1);
INSERT INTO core.reporting_ad_daily (batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
    business_date,market_id,campaign_id,currency_source,clicks)
VALUES (9303,1,1,'{}','040','SP','campaign','2026-12-22','49','race-a','fixture',3);
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');""")
        projector.send('ROLLBACK;')
        projector.sync()
    finally:
        projector.close()
    require('failed transaction left no ledger row', db, LEDGER % 9303, '0')
    require('failed transaction left the previous batch', db, RACE_BATCH, '9302')
    require('failed transaction left the previous scope state', db, RACE_EFFECTIVE, '9302')
    execute('retry the same projection', db, """BEGIN;
INSERT INTO core.reporting_batch (batch_id,interface_code,row_count) VALUES (9303,'040',1);
INSERT INTO core.reporting_ad_daily (batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,
    business_date,market_id,campaign_id,currency_source,clicks)
VALUES (9303,1,1,'{}','040','SP','campaign','2026-12-22','49','race-a','fixture',3);
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');
COMMIT;""")
    require('retry settles the projection', db, RACE_BATCH, '9303')
    require('retry wrote the ledger row', db, LEDGER % 9303, '1')


def case_stale_backfill(db):
    print('stale backfill resumed after a newer commit')
    backfill = Session(db, 'r5_overlap_backfill')
    try:
        backfill.hold("""BEGIN;
INSERT INTO public.r5_backfill_cursor (scope,last_batch) VALUES ('race',9303);
SELECT batch_id FROM raw.current_batch WHERE dataset = 'sp_campaign'
   AND source_account = 'acct-race' AND scope_key = 'race';""")
        execute('newer publication commits batch 9304 with its refresh', db, """BEGIN;
UPDATE raw.current_batch SET batch_id = 9304, published_at = '2026-12-23 10:00+00'
 WHERE dataset = 'sp_campaign' AND source_account = 'acct-race' AND scope_key = 'race';
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');
COMMIT;""")
        require('newer commit is served', db, RACE_BATCH, '9304')
        backfill.send("SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');")
        backfill.send("UPDATE public.r5_backfill_cursor SET last_batch = 9304, updated_at = now() WHERE scope = 'race';")
        backfill.send('COMMIT;')
        backfill.sync()
    finally:
        backfill.close()
    require('stale backfill did not overwrite the newer batch', db, RACE_BATCH, '9304')
    require('stale backfill kept the newer scope state', db, RACE_EFFECTIVE, '9304')
    require('committed retry key is kept', db,
            "SELECT last_batch FROM public.r5_backfill_cursor WHERE scope = 'race'", '9304')
    crash = Session(db, 'r5_overlap_crash')
    try:
        crash.hold("""BEGIN;
UPDATE public.r5_backfill_cursor SET last_batch = 9302 WHERE scope = 'race';
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');""")
        crash.send('ROLLBACK;')
        crash.sync()
    finally:
        crash.close()
    require('interrupted chunk kept the committed retry key', db,
            "SELECT last_batch FROM public.r5_backfill_cursor WHERE scope = 'race'", '9304')
    require('interrupted chunk kept the newer state', db, RACE_BATCH, '9304')
    execute('resume the chunk after the newer commit', db, """BEGIN;
SELECT core.reporting_current_refresh('sp_campaign','acct-race','race');
UPDATE public.r5_backfill_cursor SET last_batch = 9304, updated_at = now() WHERE scope = 'race';
COMMIT;""")
    require('resumed chunk leaves no fast drift', db, FAST % 'acct-race', '0')
    require('resumed chunk leaves no full drift', db, DRIFT % 'acct-race', '0')


def case_lock_contention(db):
    print('lock contention on the scope')
    holder = Session(db, 'r5_overlap_holder')
    try:
        holder.hold("""BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('sp_campaign','acct-lock','lock')::text, 37));""")
        expects_error('refresh times out on the held scope lock', db,
                      "SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');", '55P03')
        require('a timed-out refresh changed nothing', db,
                """SELECT effective_batch_id FROM core.reporting_current_scope
                   WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '9306')
        holder.send('ROLLBACK;')
        holder.sync()
    finally:
        holder.close()
    execute('retry after the lock is released', db,
            "SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');")
    require('retry settles the scope', db, FAST % 'acct-lock', '0')
    require('retry leaves no full drift', db, DRIFT % 'acct-lock', '0')


def case_pointer_deletion(db):
    print('pointer deletion')
    execute('delete the pointer', db, """DELETE FROM raw.current_batch WHERE dataset = 'sp_campaign'
             AND source_account = 'acct-lock' AND scope_key = 'lock';""")
    require('fast drift catches the deleted pointer', db,
            """SELECT count(*) FROM core.reporting_current_drift_fast
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '1')
    execute('refresh after the deletion', db,
            "SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');")
    require('scope row removed', db,
            """SELECT count(*) FROM core.reporting_current_scope
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '0')
    require('stored facts removed', db,
            """SELECT count(*) FROM core.reporting_ad_current
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '0')
    require('candidate rows removed', db,
            """SELECT count(*) FROM mart.reporting_ad_current_candidate
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '0')
    require('no drift remains', db, FAST % 'acct-lock', '0')


def case_reversal(db):
    print('reversal to a smaller batch id')
    execute('restore a pointer on batch 9307', db, """INSERT INTO raw.current_batch
        (dataset,source_account,scope_key,batch_id,published_at)
        VALUES ('sp_campaign','acct-lock','lock',9307,'2026-12-25 10:00+00');""")
    execute('refresh batch 9307', db,
            "SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');")
    require('larger batch is served', db,
            """SELECT batch_id FROM mart.reporting_ad_current_candidate
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '9307')
    publish_pointer(db, 'acct-lock', 'lock', 9306, '2026-12-24 10:00+00')
    execute('refresh the reverted pointer', db,
            "SELECT core.reporting_current_refresh('sp_campaign','acct-lock','lock');")
    require('reversal serves the smaller batch', db,
            """SELECT batch_id FROM mart.reporting_ad_current_candidate
               WHERE source_account = 'acct-lock' AND scope_key = 'lock'""", '9306')
    require('reversal leaves no full drift', db, DRIFT % 'acct-lock', '0')


def case_dictionary(db):
    print('atomic option dictionary replacement')
    old = 'category=A,category=B,owner=alice,owner=carol'
    new = 'category=B,category=C,owner=carol,owner=dave'
    require('initial stored members', db, MEMBERS_STORED, old)
    execute('publish batch 9402 with its projection', db, """BEGIN;
INSERT INTO core.reporting_batch (batch_id,interface_code,row_count) VALUES (9402,'070',2);
INSERT INTO core.reporting_sales_daily (batch_id,page_no,row_no,raw_path,interface_code,source_key,dimension,
    business_date,market_id,asin,owner,currency,orders,category)
VALUES (9402,1,1,'{}','070','salesAnalysis','asin','2026-12-21','49','asin-r','carol','USD',1,'B'),
       (9402,1,2,'{}','070','salesAnalysis','asin','2026-12-21','49','asin-r','dave','USD',1,'C');
UPDATE raw.current_batch SET batch_id = 9402, published_at = '2026-12-21 10:00+00'
 WHERE dataset = 'product_performance' AND source_account = 'acct-dict' AND scope_key = 'dict';
COMMIT;""")
    replacement = Session(db, 'r5_overlap_dictionary')
    try:
        replacement.hold("BEGIN;\nSELECT core.reporting_current_refresh('product_performance','acct-dict','dict');")
        require('uncommitted replacement leaves the stored dictionary whole', db, MEMBERS_STORED, old)
        replacement.send('ROLLBACK;')
        replacement.sync()
    finally:
        replacement.close()
    require('rolled-back replacement left the dictionary whole', db, MEMBERS_STORED, old)
    execute('commit the dictionary replacement', db,
            "SELECT core.reporting_current_refresh('product_performance','acct-dict','dict');")
    require('committed replacement is exact and complete', db, MEMBERS_STORED, new)
    require('committed replacement serves the new sales rows', db,
            """SELECT count(*) FROM mart.reporting_sales_current_candidate
               WHERE source_account = 'acct-dict' AND scope_key = 'dict' AND batch_id = 9402""", '2')
    require('dictionary replacement leaves no full drift', db, DRIFT % 'acct-dict', '0')


def main():
    if not PSQL.exists():
        print('FAIL missing portable psql: %s' % PSQL)
        return 1
    if not (FIXTURE / 'pgpass.conf').exists():
        print('FAIL missing fixture credentials: %s' % (FIXTURE / 'pgpass.conf'))
        return 1
    started = time.perf_counter()
    scratch = None
    try:
        scratch = create_scratch()
        timed('scenario suite', lambda: run_file('scenario suite', scratch, SCENARIOS))
        timed('parity settled (pre-race)', lambda: run_file('parity (settled)', scratch, PARITY, {'settle': 1}))
        timed('race fixture seed', lambda: execute('race fixture seed', scratch, SEED))
        timed('commit visibility', lambda: case_commit_visibility(scratch))
        timed('failure rollback', lambda: case_failure_rollback(scratch))
        timed('stale backfill', lambda: case_stale_backfill(scratch))
        timed('lock contention', lambda: case_lock_contention(scratch))
        timed('pointer deletion', lambda: case_pointer_deletion(scratch))
        timed('reversal', lambda: case_reversal(scratch))
        timed('dictionary replacement', lambda: case_dictionary(scratch))
        timed('parity final', lambda: run_file('parity (final)', scratch, PARITY, {'settle': 1}))
        timed('final drift and shape', lambda: (
            require('final full drift is empty', scratch,
                    'SELECT count(*) FROM core.reporting_current_drift', '0'),
            require('final fast drift is empty', scratch,
                    'SELECT count(*) FROM core.reporting_current_drift_fast', '0'),
            expect_definition_shape(scratch)))
    except AssertionError as error:
        print('FAIL %s' % error)
        return 1
    finally:
        if scratch:
            try:
                drop_scratch(scratch)
            except AssertionError as error:
                print('WARN %s' % error)
    print('fresh timings (ms):')
    for label, elapsed in PHASES:
        print('  %-28s %8.1f' % (label, elapsed))
    print('PASS %s checks in %.1f s' % (CHECKS_RUN, time.perf_counter() - started))
    return 0


def expect_definition_shape(db):
    require('public views still expose the original columns', db,
            """SELECT (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'mart.reporting_ad_daily'::regclass
                       AND a.attnum > 0 AND NOT a.attisdropped)
                   = (SELECT count(*) FROM pg_attribute a
                      WHERE a.attrelid = 'mart.reporting_ad_current_candidate'::regclass
                        AND a.attnum > 0 AND NOT a.attisdropped)
               AND (SELECT count(*) FROM pg_attribute a
                    WHERE a.attrelid = 'mart.reporting_sales_daily'::regclass
                      AND a.attnum > 0 AND NOT a.attisdropped)
                   = (SELECT count(*) FROM pg_attribute a
                      WHERE a.attrelid = 'mart.reporting_sales_current_candidate'::regclass
                        AND a.attnum > 0 AND NOT a.attisdropped)""", 't')


if __name__ == '__main__':
    sys.exit(main())
