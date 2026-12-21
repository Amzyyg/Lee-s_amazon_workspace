#!/usr/bin/env python3
"""One-statement-at-a-time speed probes for the R5 current-version tables (card 12).

database/checks/reporting_current_speed.sql replays every probe of both variants twice, with
EXPLAIN (ANALYZE, BUFFERS), inside one PL/pgSQL DO block; on production that pushed the
768 MB yfn-postgres container to ~740 MB and was cancelled. This runner parses the same file
and builds the same statements: the per-probe parameters are substituted longest name first,
then the serving relation of the candidate variant is swapped, exactly as the DO block does.
Each statement runs on its own with a 30 s statement timeout, twice (first + repeat).
Transactions are READ ONLY except for --ad-view-sql statements, which create a temporary view
and roll back. No EXPLAIN runs unless --explain is given.

Defaults point at the loopback rehearsal fixture; production runs it with the coordinator's
flags only. Gates are plan-overview.md items 8-9, candidate side, first and repeat run.
"""
import argparse
import os
import re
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
SQL = Path(__file__).resolve().parent / 'reporting_current_speed.sql'
EXPLAIN_OUT = ROOT / 'tmp/当前版表落地-20261214/speed-light-explain.txt'
STATEMENT_TIMEOUT = '30s'
RUN_TIMEOUT = 120
AD_CANDIDATE = 'mart.reporting_ad_current_candidate'
AD_TRY_VIEW = 'pg_temp.reporting_ad_current_try'
PROBE_HEAD = 'INSERT INTO current_speed_probe (seq, probe, swap_from, swap_to, body) VALUES'
CANDIDATE_HEAD = 'INSERT INTO current_speed_probe_candidate (probe, body) VALUES'
PARAMETER_HEAD = 'INSERT INTO current_speed_parameter (probe, name, literal) VALUES'
PROBE_RE = re.compile(r"\(\s*(\d+),\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*\$probe\$(.*?)\$probe\$\s*\)", re.S)
CANDIDATE_RE = re.compile(r"\(\s*'([^']+)',\s*\$probe\$(.*?)\$probe\$\s*\)", re.S)
PARAMETER_RE = re.compile(r"\(\s*'([^']+)',\s*'([^']+)',\s*\$literal\$(.*?)\$literal\$\s*\)", re.S)
TIMING_RE = re.compile(r'^Time:\s+([0-9.]+) ms(?: \([0-9:.]+\))?\s*$', re.M)  # psql appends ' (mm:ss.fff)' from 1 s on
GATES = {
    'ads_campaigns': 2000,
    'ads_overview': 2000,
    'ads_anomalies': 2000,
    'ads_asin_evidence': 2000,
    'ads_asin_campaign': 2000,
    'sales_options': 500,
    'sales_monthly': 2000,
    'overview_facts': 2000,
}


def parse_args(argv=None):
    parser = argparse.ArgumentParser(prog='reporting_current_speed_light.py',
        description='Time each R5 candidate probe statement separately.')
    parser.add_argument('--db', default='reporting_current_rehearsal_r5', help='database to probe')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', default=os.environ.get('R5_REHEARSAL_PORT', '55442'))
    parser.add_argument('--user', default='yfn_admin')
    parser.add_argument('--psql', default=str(PSQL), help='psql executable')
    parser.add_argument('--pgpass', default=str(PGPASS), help='password file handed to libpq')
    parser.add_argument('--sleep', type=float, default=2.0, help='seconds paused between statements')
    parser.add_argument('--with-old', action='store_true', help='also time the old serving-view variant')
    parser.add_argument('--probe', action='append', help='only this probe name (repeatable)')
    parser.add_argument('--ad-view-sql', type=Path, help='SELECT defining a temporary ads candidate view')
    parser.add_argument('--print', action='store_true', help='print the built statements and exit')
    parser.add_argument('--explain', action='store_true',
                        help='write one EXPLAIN (ANALYZE, BUFFERS) per statement, local use only')
    parser.add_argument('--explain-out', default=str(EXPLAIN_OUT), help='file --explain writes')
    return parser.parse_args(argv)


def section(text, head, ends):
    begin = text.index(head) + len(head)
    return text[begin:min(text.index(end, begin) for end in ends)]


def read_file():
    """Probe rows, candidate bodies and parameters, parsed out of the shipped probe file."""
    text = SQL.read_text(encoding='utf-8')
    probes = {}
    for match in PROBE_RE.finditer(section(text, PROBE_HEAD, [CANDIDATE_HEAD])):
        probes[match.group(2)] = {'seq': int(match.group(1)), 'swap_from': match.group(3),
                                  'swap_to': match.group(4), 'body': match.group(5)}
    candidates = {match.group(1): match.group(2)
                  for match in CANDIDATE_RE.finditer(section(text, CANDIDATE_HEAD, [PARAMETER_HEAD]))}
    parameters = {}
    for match in PARAMETER_RE.finditer(section(text, PARAMETER_HEAD, ['SET default_transaction_read_only'])):
        parameters.setdefault(match.group(1), []).append((match.group(2), match.group(3)))
    return probes, candidates, parameters


def build(probes, candidates, parameters, with_old=False, ad_view_sql=None):
    """The statements the probe file measures, in seq order, one entry per variant."""
    statements = []
    for probe, item in sorted(probes.items(), key=lambda pair: pair[1]['seq']):
        for variant in (('old', 'candidate') if with_old else ('candidate',)):
            text = candidates.get(probe) if variant == 'candidate' else None
            if text is None:
                text = item['body']
            for name, literal in sorted(parameters.get(probe, []), key=lambda pair: -len(pair[0])):
                text = text.replace('@' + name, literal)
            if variant == 'candidate':
                text = text.replace(item['swap_from'], item['swap_to'])
            try_select = ad_view_sql if variant == 'candidate' and AD_CANDIDATE in text else None
            if try_select is not None:
                text = text.replace(AD_CANDIDATE, AD_TRY_VIEW)
            statements.append({'seq': item['seq'], 'probe': probe, 'variant': variant,
                               'sql': text.strip(), 'try_select': try_select})
    return statements


def psql_env(args):
    values = dict(os.environ)
    values.update({'PGHOST': args.host, 'PGPORT': str(args.port), 'PGUSER': args.user,
                   'PGPASSFILE': args.pgpass, 'PGCLIENTENCODING': 'UTF8',
                   'LC_MESSAGES': 'C', 'PGAPPNAME': 'r5_speed_light'})
    return values


def psql(args, text):
    command = [args.psql, '-X', '-q', '-A', '-t', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-d', args.db]
    return subprocess.run(command, input=text, capture_output=True, text=True, encoding='utf-8',
                          errors='replace', env=psql_env(args), timeout=RUN_TIMEOUT)


def transaction_start(statement):
    try_select = statement['try_select']
    begin = 'BEGIN READ ONLY;' if try_select is None else 'BEGIN READ WRITE;'
    text = "%s\nSET LOCAL statement_timeout = '%s';\n" % (begin, STATEMENT_TIMEOUT)
    if try_select is not None:
        text += 'CREATE TEMP VIEW %s AS\n%s;\n' % (AD_TRY_VIEW, try_select)
    return text


def run_statement(args, statement):
    """Time the count query without timing the temporary view DDL."""
    text = (transaction_start(statement) + "\\timing on\nSELECT count(*) FROM (\n%s\n) probe_rows;\n"
            "\\timing off\nROLLBACK;\n" % statement['sql'])
    started = time.perf_counter()
    result = psql(args, text)
    wall = round((time.perf_counter() - started) * 1000, 1)
    if result.returncode:
        return {'rows': None, 'ms': None, 'wall': wall,
                'error': (result.stderr or result.stdout).strip().splitlines()[:1]}
    rows = None
    for line in result.stdout.splitlines():
        if line.strip().isdigit():
            rows = int(line.strip())
    timing = TIMING_RE.search(result.stdout)
    return {'rows': rows, 'ms': float(timing.group(1)) if timing else None, 'wall': wall, 'error': None}


def ms_text(run):
    return 'error' if run['ms'] is None else '%.1fms' % run['ms']


def explain(args, statements):
    """One EXPLAIN (ANALYZE, BUFFERS) per statement, collected in one local file."""
    blocks = []
    failed = 0
    for statement in statements:
        text = transaction_start(statement) + "EXPLAIN (ANALYZE, BUFFERS)\n%s;\nROLLBACK;\n" % statement['sql']
        result = psql(args, text)
        if result.returncode:
            failed += 1
        blocks.append('=== #%d %s %s ===\n%s' % (
            statement['seq'], statement['probe'], statement['variant'],
            (result.stdout if not result.returncode else (result.stderr or result.stdout)).strip()))
    Path(args.explain_out).write_text('\n\n'.join(blocks) + '\n', encoding='utf-8')
    print('explain: %d statements, %d failed, written to %s'
          % (len(statements), failed, args.explain_out))
    return 0 if not failed else 1


def main(argv=None):
    args = parse_args(argv)
    for label, path in (('psql', args.psql), ('password file', args.pgpass)):
        if not Path(path).exists():
            print('FAIL missing %s: %s' % (label, path))
            return 2
    try:
        ad_view_sql = None
        if args.ad_view_sql:
            ad_view_sql = args.ad_view_sql.read_text(encoding='utf-8-sig').strip().removesuffix(';')
        statements = build(*read_file(), with_old=args.with_old, ad_view_sql=ad_view_sql)
        statements = [s for s in statements if not args.probe or s['probe'] in args.probe]
    except (ValueError, OSError) as error:
        print('FAIL cannot read %s: %s' % (SQL, error))
        return 2
    if not statements:
        print('FAIL no statements parsed from %s' % SQL)
        return 2
    if args.print:
        for statement in statements:
            print('-- #%d %s %s' % (statement['seq'], statement['probe'], statement['variant']))
            if statement['try_select'] is not None:
                print(transaction_start(statement) + statement['sql'] + ';\nROLLBACK;')
                print()
                continue
            print(statement['sql'])
            print()
        print('statements: %d' % len(statements))
        return 0
    if args.explain:
        return explain(args, statements)
    started = time.perf_counter()
    failed = 0
    for index, statement in enumerate(statements):
        first = run_statement(args, statement)
        repeat = run_statement(args, statement)
        gate = GATES.get(statement['probe']) if statement['variant'] == 'candidate' else None
        ok = not first['error'] and not repeat['error'] and (
            gate is None or (first['ms'] is not None and repeat['ms'] is not None
                             and max(first['ms'], repeat['ms']) <= gate))
        if not ok:
            failed += 1
        if gate is None:
            verdict = ''
        else:
            verdict = ' PASS gate=%dms' % gate if ok else ' FAIL gate=%dms' % gate
        print('#%d %s %s rows=%s first=%s repeat=%s%s'
              % (statement['seq'], statement['probe'], statement['variant'],
                 'error' if first['rows'] is None else first['rows'],
                 ms_text(first), ms_text(repeat), verdict))
        for run in (first, repeat):
            if run['error']:
                print('  error: %s' % run['error'])
        if index + 1 < len(statements):
            time.sleep(args.sleep)
    print('statements: %d  failed: %d  wall: %.1fs'
          % (len(statements), failed, time.perf_counter() - started))
    print('speed_light: %s' % ('PASS' if not failed else 'FAIL'))
    return 0 if not failed else 1


if __name__ == '__main__':
    sys.exit(main())
