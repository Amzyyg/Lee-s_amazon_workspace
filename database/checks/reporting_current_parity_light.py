#!/usr/bin/env python3
"""Memory-light chunked parity runner for the R5 current-version tables (card 11).

The settled parity check database/checks/reporting_current_parity.sql compares every row in both
directions inside one snapshot; on production that exceeded the 768 MB yfn-postgres container and was
killed. This runner keeps the same evidence bounded in memory and time: it reads the live scope keys
from core.reporting_current_scope, walks them in chunks, and for each chunk compares only a per-scope
row count and an order-independent fingerprint of mart.reporting_ad_daily, mart.reporting_sales_daily,
mart.reporting_ad_current_candidate and mart.reporting_sales_current_candidate. It also runs the small
option-dictionary comparison and the column order/type check.

Chunk statements use a 4 MB work_mem, no parallel gather and a 60 s statement timeout. With
--ad-view-sql they compare only ads in a transaction that creates a temporary view and rolls back.
Ordinary chunks run READ ONLY. Differences are recorded per scope and rechecked once on their
own after --recheck-after seconds, because a difference usually clears on the next projector pass. The
exit status is non-zero when a scope still differs after the recheck, an option or shape check fails,
or a chunk failed.

Defaults point at the loopback rehearsal (tmp/当前版表落地-20261214/fixture/pgpass.conf, port 55442,
database reporting_current_rehearsal_r5). Production runs it with the coordinator's flags only.
"""
import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

ROOT = Path(__file__).resolve().parents[2]
PSQL = ROOT / 'tmp/广告有效批次-本地演练/pgsql/bin/psql.exe'
PGPASS = ROOT / 'tmp/当前版表落地-20261214/fixture/pgpass.conf'
SQL = Path(__file__).resolve().parent / 'reporting_current_parity_light.sql'
KEYS_SQL = ('SELECT source_account, scope_key FROM core.reporting_current_scope '
            'GROUP BY 1, 2 ORDER BY 1, 2')
CHUNK_TIMEOUT = 360


def parse_args(argv=None):
    parser = argparse.ArgumentParser(prog='reporting_current_parity_light.py',
        description='Chunked, read-only parity of the R5 current tables against the public views.')
    parser.add_argument('--db', default='reporting_current_rehearsal_r5', help='database to check')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', default=os.environ.get('R5_REHEARSAL_PORT', '55442'))
    parser.add_argument('--user', default='yfn_admin')
    parser.add_argument('--psql', default=str(PSQL), help='psql executable')
    parser.add_argument('--pgpass', default=str(PGPASS), help='password file handed to libpq')
    parser.add_argument('--ad-view-sql', type=Path, help='SELECT defining a temporary ads candidate view')
    parser.add_argument('--chunk', type=int, default=300, help='scopes per chunk statement')
    parser.add_argument('--sleep', type=float, default=1.0, help='seconds paused between chunks')
    parser.add_argument('--recheck-after', type=float, default=90.0,
                        help='seconds to wait before rechecking the differing scopes once')
    return parser.parse_args(argv)


def psql_env(args):
    values = dict(os.environ)
    values.update({'PGHOST': args.host, 'PGPORT': str(args.port), 'PGUSER': args.user,
                   'PGPASSFILE': args.pgpass, 'PGCLIENTENCODING': 'UTF8',
                   'LC_MESSAGES': 'C', 'PGAPPNAME': 'r5_parity_light'})
    return values


def psql(args, text, timeout=CHUNK_TIMEOUT, variables=None):
    command = [args.psql, '-X', '-q', '-A', '-t', '-F', '|', '-v', 'ON_ERROR_STOP=1']
    for key, value in (variables or {}).items():
        command += ['-v', '%s=%s' % (key, value)]
    command += ['-d', args.db]
    return subprocess.run(command, input=text, capture_output=True, text=True, encoding='utf-8',
                          errors='replace', env=psql_env(args), timeout=timeout)


def file_text():
    return SQL.read_text(encoding='utf-8')


def psql_variable(text):
    """Escape a raw SQL fragment so psql's \\set single-quoted value yields it verbatim."""
    return text.replace('\\', '\\\\').replace("'", "\\'")


def values_list(keys):
    """The chunk key list as a SQL VALUES list, escaped once for SQL and once for the psql variable."""
    rows = ','.join("('%s','%s')" % (account.replace("'", "''"), scope.replace("'", "''"))
                    for account, scope in keys)
    return psql_variable(rows)


def query(args, text, variables=None, timeout=120):
    result = psql(args, text, timeout=timeout, variables=variables)
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip().splitlines()[:1])
    return [line.split('|') for line in result.stdout.splitlines() if line]


def read_keys(args):
    return [(row[0], row[1]) for row in query(args, KEYS_SQL + ';\n') if row]


def compare_chunk(args, keys, ad_view_sql):
    """Compare per-scope row counts and fingerprints for the selected views."""
    text = '\\set scope_keys ' + "'" + values_list(keys) + "'\n" + file_text()
    variables = {'ad_view_sql': ad_view_sql} if ad_view_sql is not None else None
    started = time.perf_counter()
    result = psql(args, text, variables=variables)
    elapsed = round((time.perf_counter() - started) * 1000, 1)
    if result.returncode:
        error = (result.stderr or result.stdout).strip().splitlines()[:1]
        return elapsed, [], 'psql failed: %s' % error
    differing = []
    for line in result.stdout.splitlines():
        fields = line.split('|')
        if len(fields) != (6 if ad_view_sql is not None else 10):
            continue
        parts = []
        if fields[2:4] != fields[4:6]:
            parts.append('ad')
        if fields[6:8] != fields[8:10]:
            parts.append('sales')
        if parts:
            differing.append((fields[0], fields[1], '+'.join(parts)))
    return elapsed, differing, None


def compare(args, keys, ad_view_sql):
    """Walk the keys in chunks, pausing between them, and record every differing scope."""
    chunk = max(args.chunk, 1)
    differing = {}
    failures = []
    timings = []
    total = (len(keys) + chunk - 1) // chunk
    for index in range(total):
        part = keys[index * chunk:(index + 1) * chunk]
        try:
            elapsed, found, error = compare_chunk(args, part, ad_view_sql)
        except subprocess.TimeoutExpired:
            elapsed, found, error = None, [], 'psql timed out after %ss' % CHUNK_TIMEOUT
        timings.append(elapsed)
        for account, scope, parts in found:
            differing[(account, scope)] = parts
        print('  chunk %d/%d scopes=%d ms=%s differing=%d%s'
              % (index + 1, total, len(part), elapsed, len(found),
                 '' if not error else ' ' + error))
        if error:
            failures.append((index + 1, error))
        if index + 1 < total:
            time.sleep(args.sleep)
    return differing, failures, timings


def recheck(args, differing, ad_view_sql):
    """Recheck only the differing scopes, once, after the configured pause."""
    keys = sorted(differing)
    print('recheck: %d differing scopes after %.0f s' % (len(keys), args.recheck_after))
    time.sleep(args.recheck_after)
    try:
        _, found, error = compare_chunk(args, keys, ad_view_sql)
    except subprocess.TimeoutExpired:
        return dict(differing), 'psql timed out after %ss' % CHUNK_TIMEOUT
    if error:
        return dict(differing), error
    return {(account, scope): parts for account, scope, parts in found}, None


def main(argv=None):
    args = parse_args(argv)
    if not Path(args.psql).exists():
        print('FAIL missing psql: %s' % args.psql)
        return 2
    if not Path(args.pgpass).exists():
        print('FAIL missing password file: %s' % args.pgpass)
        return 2
    started = time.perf_counter()
    ad_view_sql = None
    shape_ok = True
    option_differences = 0
    try:
        if args.ad_view_sql:
            ad_view_sql = args.ad_view_sql.read_text(encoding='utf-8-sig').strip().removesuffix(';')
        else:
            shapes = query(args, file_text(), {'mode_shape': '1'})
            option = query(args, file_text(), {'mode_option': '1'})
            shape_ok = len(shapes) == 1 and shapes[0] == ['t', 't', 't', 't']
            option_differences = int(option[0][0]) if option else -1
        keys = read_keys(args)
    except (OSError, RuntimeError) as error:
        print('FAIL %s' % error)
        return 2
    print('scopes: %d  chunk: %d  sleep: %ss' % (len(keys), args.chunk, args.sleep))
    if ad_view_sql is None:
        print('shapes exact: %s  option differences: %d' % (shape_ok, option_differences))
    differing, failures, timings = compare(args, keys, ad_view_sql)
    for account, scope, parts in sorted((k[0], k[1], v) for k, v in differing.items()):
        print('  differs %s/%s (%s)' % (account, scope, parts))
    still = differing
    recheck_error = None
    if differing:
        still, recheck_error = recheck(args, differing, ad_view_sql)
        for account, scope in sorted(still):
            print('  still differs %s/%s (%s)' % (account, scope, still[(account, scope)]))
    largest = max([value for value in timings if value is not None], default=0)
    print('chunks: %d  scopes: %d  differing: %d  still differing: %d  failed chunks: %d'
          % (len(timings), len(keys), len(differing), len(still), len(failures)))
    print('timings (ms): total %.1f  largest chunk %.1f'
          % ((time.perf_counter() - started) * 1000, largest))
    passed = not still and shape_ok and option_differences == 0 and not failures
    print('parity_light: %s' % ('PASS' if passed else 'FAIL'))
    if recheck_error:
        print('recheck error: %s' % recheck_error)
    return 0 if passed else 1


if __name__ == '__main__':
    sys.exit(main())
