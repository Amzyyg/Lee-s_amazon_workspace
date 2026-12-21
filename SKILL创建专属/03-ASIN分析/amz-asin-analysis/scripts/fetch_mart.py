"""Fetch mart data using a read-only transaction and a single snapshot."""
from __future__ import annotations

import argparse
import importlib
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
from datetime import datetime
from time import perf_counter
from pathlib import Path

sys.dont_write_bytecode = True
from data import TABLES, TZ, VERSION, add_identity, identity, json_read, json_text, metadata, normalize, preflight, status, write_outputs
from mart_queries import AD_PARTS, DETAIL_PARTS, CORE, DEPENDENCY, PRIVILEGES, QUERIES, RELATIONS, START

ADAPTERS = ('psycopg', 'psycopg2', 'pg8000', 'psql', 'node-pg')
ENV_KEYS = frozenset('PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSSLMODE PGSSLROOTCERT'.split())
SSL_MODES = frozenset(('disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'))
SUBSTITUTION = re.compile(r'@([a-z_]+)')


class FetchError(Exception):
    pass


def settings(path=None, env=None):
    env = os.environ if env is None else env
    config = {k: env[k] for k in ENV_KEYS if k in env}
    if path:
        extra = json_read(path)
        if not isinstance(extra, dict) or set(extra) - ENV_KEYS:
            raise FetchError('Connection config may contain only documented PG keys')
        config.update(extra)
    config.setdefault('PGPORT', '5432')
    config.setdefault('PGSSLMODE', 'verify-full')
    for key, value in config.items():
        if key == 'PGPORT' and type(value) is int:
            config[key] = value = str(value)
        if not isinstance(value, str) or any(c in value for c in ('\x00','\n','\r')):
            raise FetchError(f'Invalid runtime value for {key}')
    for key in ('PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD'):
        if not config.get(key, '').strip():
            raise FetchError(f'An explicit runtime {key} is required')
    if re.search(r'://|[=,]', config['PGDATABASE']) or re.search(r'://|[=,]', config['PGHOST']):
        raise FetchError('Supply one host and a database name, not a DSN or host list')
    if not re.fullmatch(r'[0-9]{1,5}', config['PGPORT']) or not 1 <= int(config['PGPORT']) <= 65535:
        raise FetchError('Invalid PGPORT')
    if config['PGSSLMODE'] not in SSL_MODES:
        raise FetchError('Invalid PGSSLMODE')
    if 'PGSSLROOTCERT' in config:
        if config['PGSSLMODE'] not in ('verify-ca','verify-full'):
            raise FetchError('Use PGSSLROOTCERT only with verify-ca or verify-full')
        tls_context(config)
    return config


def tls_context(config):
    mode = config['PGSSLMODE']
    if mode == 'disable':
        return False
    if mode == 'require':
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context
    if mode not in ('verify-ca', 'verify-full'):
        raise FetchError(f'This adapter does not implement SSL mode {mode}')
    try:
        context = ssl.create_default_context(cafile=config.get('PGSSLROOTCERT'))
    except (OSError, ValueError):
        raise FetchError('Invalid or unreadable PGSSLROOTCERT') from None
    context.check_hostname = mode == 'verify-full'
    return context


def env_for(config):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('PG', 'PSQL', 'DATABASE_URL', 'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED'))}
    env.update(config)
    env.update(PGPASSFILE=os.devnull, PGCONNECT_TIMEOUT='10', PGCLIENTENCODING='UTF8')
    return env


def capability(name):
    if name == 'psql':
        return shutil.which('psql')
    if name == 'node-pg':
        node = shutil.which('node')
        if node:
            ran = subprocess.run([node, str(Path(__file__).with_name('fetch_mart_pg.cjs')), '--probe'],
                                 capture_output=True, env=env_for({}), timeout=10)
            if ran.returncode == 0:
                return node
            if ran.returncode != 2:
                raise FetchError('Node pg capability probe failed')
        return None
    try:
        return importlib.import_module(name + '.dbapi' if name == 'pg8000' else name)
    except ModuleNotFoundError as ex:
        if ex.name == name or ex.name == name + '.dbapi':
            return None
        raise FetchError(f'{name} installation could not be loaded') from None


def scoped_bindings(meta):
    return dict(account=meta['source_account'], market=meta['market_id'], asin=meta['asin'],
                start=meta['window_start'], end=meta['window_end'], **dict.fromkeys(QUERIES, '[]'))


def bind(sql, bindings, style):
    values = []
    def adapt(match):
        key = match.group(1)
        if style == 'psql':
            return f":'{key}'"
        values.append(bindings[key])
        return f'${len(values)}' if style == 'node-pg' else '%s'
    return SUBSTITUTION.sub(adapt, sql), values


def sqlstate(error):
    value = getattr(error, 'sqlstate', None) or getattr(error, 'pgcode', None)
    if not value and error.args and isinstance(error.args[0], dict):
        value = error.args[0].get('C')
    return value if isinstance(value, str) and re.fullmatch(r'[0-9A-Z]{5}', value) else None


def query_error(operation, state):
    return FetchError(f'{operation} failed: SQLSTATE {state}' if state else f'{operation} failed (connection, TLS, or client error)')


def connect(module, adapter, config):
    params = dict(host=config['PGHOST'], port=int(config['PGPORT']), user=config['PGUSER'], password=config['PGPASSWORD'])
    if adapter == 'pg8000':
        return module.connect(**params, database=config['PGDATABASE'], timeout=10, ssl_context=tls_context(config))
    params.update(dbname=config['PGDATABASE'], connect_timeout=10, sslmode=config['PGSSLMODE'], passfile=os.devnull)
    if config.get('PGSSLROOTCERT'):
        params['sslrootcert'] = config['PGSSLROOTCERT']
    # libpq otherwise reads inherited service, options and TLS settings even with explicit arguments.
    pg_env = {k: v for k, v in os.environ.items() if k.upper().startswith('PG')}
    try:
        for k in pg_env:
            os.environ.pop(k, None)
        os.environ['PGPASSFILE'] = os.devnull
        os.environ['PGCLIENTENCODING'] = 'UTF8'
        return module.connect(**params)
    finally:
        os.environ.pop('PGPASSFILE', None)
        os.environ.pop('PGCLIENTENCODING', None)
        os.environ.update(pg_env)


def run_driver(module, adapter, config, bindings, timings=None):
    connection = None
    operation = f'{adapter} connection'
    try:
        connection = connect(module, adapter, config)
        connection.autocommit = True
        cursor = connection.cursor()
        for cmd in START:
            cursor.execute(cmd)
        operation = 'mart privilege precheck'
        cursor.execute(PRIVILEGES)
        grants = dict(zip(RELATIONS, cursor.fetchone()))
        if any(grants[name] is not True for name in CORE):
            raise FetchError('Core mart permission denied: ' + ', '.join(sorted(n for n in CORE if grants[n] is not True)))
        result = {}
        for name, query in QUERIES.items():
            operation = name
            if grants[DEPENDENCY.get(name, name)] is not True:
                result[name] = None
                continue
            optional = DEPENDENCY.get(name, name) not in CORE
            if optional:
                cursor.execute('SAVEPOINT optional_mart')
            cmd, values = bind(query, bindings, adapter)
            try:
                started = perf_counter()
                cursor.execute(cmd, values)
                payload, = cursor.fetchone()
                if timings is not None:
                    timings[name] = round(perf_counter() - started, 3)
            except Exception as error:
                if not optional or sqlstate(error) != '42501':
                    raise
                cursor.execute('ROLLBACK TO SAVEPOINT optional_mart')
                payload = None
            if optional:
                cursor.execute('RELEASE SAVEPOINT optional_mart')
            result[name] = payload
            if payload is not None:
                bindings[name] = payload
        operation = 'read-only transaction commit'
        cursor.execute('COMMIT')
        return result
    except FetchError:
        raise
    except Exception as error:
        raise query_error(operation, sqlstate(error)) from None
    finally:
        if connection is not None:
            connection.close()  # Any still-open read-only transaction is rolled back on disconnect.


def psql_program():
    commands = [f'\\set {key} []' for key in QUERIES] + [cmd + ';' for cmd in START]
    commands.extend([PRIVILEGES, '\\gset grant_'])
    for name in sorted(CORE):
        commands.extend([f'\\if :grant_{name}', '\\else', f'\\echo FAILURE {name} 42501', 'SELECT 1 / 0;', '\\endif'])
    for name, query in QUERIES.items():
        privilege = DEPENDENCY.get(name, name)
        sql, _ = bind(query, {}, 'psql')
        if privilege in CORE:
            commands.extend([f'\\echo SECTION {name}', sql, f'\\gset result_', f'\\set {name} :result_payload', f'\\echo ROW {name} :{name}'])
            continue
        commands.extend([f'\\if :grant_{privilege}', 'SAVEPOINT optional_mart;', f'\\echo SECTION {name}',
                         '\\set ON_ERROR_STOP off', sql, '\\gset result_', '\\set captured_state :SQLSTATE',
                         '\\set captured_error :ERROR', '\\set ON_ERROR_STOP on',
                         '\\if :captured_error', 'ROLLBACK TO SAVEPOINT optional_mart;', 'RELEASE SAVEPOINT optional_mart;',
                         "SELECT :'captured_state' = '42501' AS permitted_failure", '\\gset', '\\if :permitted_failure',
                         f'\\echo UNAVAILABLE {name}', '\\else', f'\\echo FAILURE {name} :captured_state', 'SELECT 1 / 0;',
                         '\\endif', '\\else', 'RELEASE SAVEPOINT optional_mart;', f'\\set {name} :result_payload',
                         f'\\echo ROW {name} :{name}', '\\endif', '\\else', f'\\echo UNAVAILABLE {name}', '\\endif'])
    return '\n'.join(commands + ['COMMIT;', '\\echo COMMITTED', ''])


def run_psql(exe, config, bindings):
    args = [exe, '-X', '-w', '-q', '--no-align', '--tuples-only', '-P', 'pager=off', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate']
    for key in ('account', 'market', 'asin', 'start', 'end'):
        args.extend(('-v', f'{key}={bindings[key]}'))
    p = subprocess.run(args + ['-f', '-'], input=psql_program(), capture_output=True, encoding='utf-8', env=env_for(config))
    result, committed, current = {}, False, 'psql connection or snapshot setup'
    for line in p.stdout.split('\n'):
        parts = line.split(' ', 2)
        if parts[0] == 'SECTION':
            current = parts[1]
        if parts[0] == 'FAILURE':
            raise query_error(parts[1], parts[2])
        if parts[0] == 'UNAVAILABLE':
            result[parts[1]] = None
        if parts[0] == 'ROW':
            result[parts[1]] = parts[2]
        if line == 'COMMITTED':
            committed = True
    if p.returncode or not committed or set(result) != set(QUERIES):
        found = re.findall(r'ERROR:\s+([0-9A-Z]{5})\b', p.stderr)
        raise query_error(current, found[-1] if found else None)
    return result


def run_node(node, config, bindings):
    if config['PGSSLMODE'] in ('allow', 'prefer'):
        raise FetchError(f"Node pg does not implement SSL mode {config['PGSSLMODE']}")
    p = subprocess.run([node, str(Path(__file__).with_name('fetch_mart_pg.cjs'))],
                       input=json_text({k: bindings[k] for k in ('account', 'market', 'asin', 'start', 'end')}),
                       capture_output=True, encoding='utf-8', env=env_for(config))
    try:
        result = json.loads(p.stdout)
    except ValueError:
        raise FetchError('Node pg child failed without a protocol response') from None
    if p.returncode or result.get('error'):
        error = result.get('error', {})
        operation = error.get('operation')
        if operation not in set(QUERIES) | {'connection','precheck','commit','setup'}:
            operation = 'Node pg fetch'
        code = error.get('sqlstate')
        raise query_error(operation, code if isinstance(code, str) and re.fullmatch(r'[0-9A-Z]{5}', code) else None)
    if set(result) != set(QUERIES):
        raise FetchError('Incomplete Node pg response')
    return result


def fetch(scope, adapter, cfg):
    for name in ADAPTERS if adapter == 'auto' else (adapter,):
        installed = capability(name)
        if installed is not None:
            break
    else:
        raise FetchError('Requested PostgreSQL adapter unavailable; install a supported client or supply a bundle/files')
    meta = metadata(scope, name, datetime.now(TZ).isoformat())
    bindings = scoped_bindings(meta)
    if name == 'psql':
        result = run_psql(installed, cfg, bindings)
    elif name == 'node-pg':
        result = run_node(installed, cfg, bindings)
    else:
        result = run_driver(installed, name, cfg, bindings, meta.setdefault('query_seconds', {}))
    tables, table_status = {}, {}
    for key in TABLES:
        parts = AD_PARTS if key == 'ad_daily' else DETAIL_PARTS if key == 'ad_details' else [key]
        if any(result.get(part) is None for part in parts):
            tables[key], table_status[key] = [], status('not_available')
        else:
            tables[key] = [row for part in parts for row in json.loads(result[part])]
            table_status[key] = status(empty=not tables[key])
    bundle = dict(schema_version=VERSION, meta=meta, tables=tables, table_status=table_status)
    normalize(bundle, scope)
    return bundle


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_identity(parser)
    parser.add_argument('--out', required=True)
    parser.add_argument('--db-config')
    parser.add_argument('--adapter', default='auto', choices=('auto',) + ADAPTERS)
    parser.add_argument('--overwrite', action='store_true')
    args = parser.parse_args()
    try:
        scope = identity(args)
        out, = preflight((args.out,), args.overwrite, (args.db_config,))
        bundle = fetch(scope, args.adapter, settings(args.db_config))
        write_outputs([(out, json_text(bundle))], args.overwrite)
    except (ValueError, KeyError, OSError, FetchError) as error:
        parser.exit(2, f'Fetch failed: {error if not isinstance(error, OSError) or isinstance(error, FileExistsError) else "configuration or output I/O error"}\n')


if __name__ == '__main__':
    main()
