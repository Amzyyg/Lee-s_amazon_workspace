"""Offline retention checks using the writer, publisher and in-memory SQL fakes."""
import ast
import json
import subprocess
import sys
from contextlib import contextmanager, redirect_stdout
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import StringIO
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

from contracts import number, text
from raw_plan import PlanError, get, records


ROOT = Path(__file__).parent
SHANGHAI = timezone(timedelta(hours=8))
NOW = datetime(2026, 12, 24, 16, tzinfo=timezone.utc)
TODAY = NOW.astimezone(SHANGHAI).date()
ACCOUNT = 'synthetic'


class SqlText(str):
    def format(self, *args):
        return SqlText(super().format(*args))

    def join(self, parts):
        return SqlText(super().join(parts))


SQL = SimpleNamespace(SQL=SqlText, Identifier=lambda *parts: '.'.join(parts), Placeholder=lambda: '%s')


def load_nodes(filename, namespace, keep):
    source = ast.parse((ROOT / filename).read_text(encoding='utf-8'))
    nodes = ast.Module(body=[node for node in source.body if keep(node)], type_ignores=[])
    exec(compile(nodes, filename, 'exec'), namespace)
    return source


writer = ModuleType('daily_snapshot_retention')
writer.__dict__.update(sql=SQL, text=text, number=number, date=date, PlanError=PlanError, get=get, records=records,
                       Jsonb=lambda value: value,
                       simplejson=SimpleNamespace(loads=lambda value, use_decimal: json.loads(value, parse_float=Decimal)))
load_nodes('product_reviews_project.py', writer.__dict__, lambda node:
           getattr(node, 'name', None) in ('source_day', 'nested', 'json_value')
           or isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
           and node.targets[0].id in ('VOC_FIELDS', 'VOC_NUMBERS', 'NESTED_FIELDS'))
load_nodes('daily_snapshot_retention.py', writer.__dict__, lambda node: not isinstance(node, ast.ImportFrom)
           and not (isinstance(node, ast.Import) and node.names[0].name in ('simplejson', 'psycopg'))
           and not isinstance(node, ast.If))
namespace = {'sql': SQL, 'subprocess': subprocess, 'sys': sys, 'Path': Path, 'json': json,
             '__file__': str(ROOT / 'raw_collect.py')}
raw_tree = load_nodes('raw_collect.py', namespace, lambda node:
                      getattr(node, 'name', None) in ('publish', 'run_retention')
                      or isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                      and node.targets[0].id == 'RETENTION_PASS_SECONDS')
publish = namespace['publish']
run_retention = namespace['run_retention']


def result(*rows):
    return SimpleNamespace(fetchone=lambda: rows[0] if rows else None, fetchall=lambda: list(rows))


class MemoryConnection:
    def __init__(self):
        self.batches, self.pages, self.current = {}, {}, {}
        self.publications, self.details = {}, {}
        self.in_transaction = False
        self.closed = self.broken = False
        self.fail_detail_batch = None
        self.missing_table = False
        self.calls = []

    def add(self, batch, dataset, scope, rows, *, finished=NOW, published=None, status='published',
            current=True, warehouse_scope=None, page_count=1, account=ACCOUNT, payload=None):
        self.batches[batch] = (dataset, account, scope, warehouse_scope, status, finished, page_count, len(rows))
        self.pages[batch] = {1: payload if payload is not None else {'data': {'rows': rows, 'total': len(rows)}}}
        if current:
            self.current[dataset, account, scope] = (batch, published or finished)

    @contextmanager
    def transaction(self):
        assert not self.in_transaction
        self.in_transaction = True
        state = deepcopy((self.batches, self.pages, self.current, self.publications, self.details))
        try:
            yield
        except Exception:
            self.batches, self.pages, self.current, self.publications, self.details = state
            raise
        finally:
            self.in_transaction = False

    def execute(self, statement, params):
        statement = ' '.join(statement.split())
        self.calls.append((statement, params))
        if statement.startswith('SELECT b.batch_id FROM raw.collection_batch'):
            assert "'published'" in statement and 'EXISTS' in statement
            return result(*((batch,) for batch, meta in sorted(self.batches.items(), reverse=True)
                            if meta[:2] == params and meta[4] == 'published' and batch in self.pages))
        assert self.in_transaction
        if statement.startswith('SELECT batch_id FROM raw.current_batch'):
            return result(self.current[params][:1]) if params in self.current else result()
        if statement.startswith('UPDATE raw.collection_batch'):
            page_count, row_count, batch = params
            self.batches[batch] = (*self.batches[batch][:4], 'published', NOW, page_count, row_count)
            return result()
        if statement.startswith('INSERT INTO raw.current_batch'):
            self.current[params[:3]] = (params[3], NOW)
            return result()
        if statement.startswith('SELECT b.scope_key'):
            batch, dataset, account = params
            stored_dataset, stored_account, scope, warehouse, status, finished, count, rows = self.batches[batch]
            assert "b.status = 'published'" in statement and "AT TIME ZONE 'Asia/Shanghai'" in statement
            if (dataset, account, 'published') != (stored_dataset, stored_account, status):
                return result()
            pointer = self.current.get((dataset, account, scope))
            published = pointer[1] if pointer and pointer[0] == batch else finished
            return result((scope, warehouse, count, rows, published, published.astimezone(SHANGHAI).date(), TODAY))
        if statement.startswith('SELECT count(*), min(page_no)'):
            page_numbers = self.pages.get(params[0], {})
            return result((len(page_numbers), min(page_numbers, default=None), max(page_numbers, default=None)))
        return self.execute_copy(statement, params)

    def execute_copy(self, statement, params):
        publication = writer.PUBLICATION
        if statement.startswith('SELECT published_at, batch_id'):
            assert 'FOR UPDATE' not in statement
            if self.missing_table:
                raise RuntimeError('synthetic sensitive database error')
            old = self.publications.get(params)
            return result((old[1], old[0])) if old else result()
        if statement.startswith(f'INSERT INTO {publication}'):
            self.publications[params[:4]] = params[4:]
            return result()
        if statement.startswith(f'DELETE FROM {publication}'):
            if 'EXISTS' in statement:
                scope, today = params[:3], params[3]
                assert 'snapshot_day < %s::date - 399' in statement and params[4:] == (*scope, today)
                keys = [key for key in self.publications if key[:3] == scope
                        and key[3] < today - timedelta(days=399)] if (*scope, today) in self.publications else []
            else:
                keys = [params]
            for key in keys:
                previous = self.publications.pop(key, None)
                if previous:
                    self.details.pop(previous[0], None)
            return result()
        if statement.startswith('DELETE FROM raw.'):
            batch = params[0]
            if 'NOT EXISTS' in statement:
                assert params == (batch, batch)
                if any(pointer[0] == batch for pointer in self.current.values()):
                    return result()
            self.pages.pop(batch, None)
            return result()
        if "r.value->>'warehouseType' = 'FBA'" in statement:
            batch, domestic = params[-2:]
            assert "page.items = 'null'::jsonb" in statement and "p.payload #>> '{data,total}' = '0'" in statement
            assert "ELSE COALESCE(page.items, 'null'::jsonb)" in statement and 'jsonb_path_exists' in statement
            rows = []
            for page, payload in self.pages[batch].items():
                total = get(payload, 'data.total')
                if get(payload, 'data.rows') is None and type(total) is int and total == 0:
                    continue
                page_rows = records(writer.VOC_RECORDS, payload)
                rows.extend((page, ordinal, row) for ordinal, (row, _) in enumerate(page_rows, start=1)
                            if domestic or row.get('warehouseType') == 'FBA')
            if statement.startswith('SELECT count(*)'):
                return result((len(rows),))
            if self.fail_detail_batch == batch:
                raise RuntimeError('synthetic sensitive row content')
            table = 'domestic_inventory_daily' if domestic else 'fba_inventory_age_daily'
            assert statement.startswith(f'INSERT INTO core.{table}')
            if rows:
                self.details[batch] = rows
            return result()
        raise AssertionError(statement)

    @contextmanager
    def cursor(self, name=None):
        class Pages:
            def execute(inner, statement, params):
                assert 'WHERE batch_id = %s' in statement
                inner.rows = [(page, json.dumps(payload)) for page, payload in self.pages[params[0]].items()]

            def __iter__(inner):
                return iter(inner.rows)

        class Writer:
            def executemany(inner, statement, rows):
                assert statement.startswith('INSERT INTO core.buyer_voice_daily')
                for row in rows:
                    self.details.setdefault(row[0], []).append(dict(zip(writer.VOC_COLUMNS, row)))

        yield Pages() if name else Writer()


def keep(conn, dataset, batch, account=ACCOUNT):
    writer.copy_batch(conn, dataset, account, batch)


def key(dataset, scope, day=TODAY, account=ACCOUNT):
    return dataset, account, scope, day


def check_mapping_and_days():
    conn = MemoryConnection()
    inventory = [{'warehouseType': 'TRANSIT', 'sku': 'transit'}, {'warehouseType': 'FBA', 'sku': 'fba'}]
    yesterday = TODAY - timedelta(days=1)
    conn.add(1, 'api_107', 'domestic', inventory, warehouse_scope='domestic_transit',
             finished=NOW - timedelta(seconds=1), published=NOW)
    conn.add(2, 'api_107', 'fba', inventory, finished=NOW - timedelta(seconds=1))
    conn.add(3, 'api_057', 'voice', [{'lastUpdate': '2026-12-24T11:00:00', 'ncxRate': '',
                                     'productReviews': [{'comment': 'never retained'}],
                                     'returnReasonBuckets': [{'returnReason': 'SIZE', 'count': 2, 'comment': 'discard'}]}])
    conn.add(4, 'api_057', 'empty', [])
    for batch, dataset in ((1, 'api_107'), (2, 'api_107'), (3, 'api_057'), (4, 'api_057')):
        keep(conn, dataset, batch)
    assert conn.publications[key('api_107', 'domestic')][2] == 2
    assert conn.publications[key('api_107', 'fba', yesterday)][2] == 1
    assert len(conn.details[1]) == 2 and conn.details[2] == [(1, 2, inventory[1])]
    row, = conn.details[3]
    assert row['ncx_rate'] is None and row['sku'] is None and row['last_update_day'] == yesterday
    assert row['return_reason_buckets'] == [{'returnReason': 'SIZE', 'count': '2', 'percent': None}]
    assert 'product_reviews' not in row and 'discard' not in str(row)
    assert conn.publications[key('api_057', 'empty')][2] == 0
    assert key('api_057', 'empty', yesterday) not in conn.publications and 4 not in conn.details
    domestic, fba = map(writer.inventory_copy, (True, False))
    assert "NULLIF(r.value->>'plQuantity', '')::numeric" in domestic
    assert "CASE WHEN pg_input_is_valid(NULLIF(r.value->>'goodAvailableQuantity', ''), 'numeric')" in fba
    assert ("NULLIF(r.value->>'inventoryAge6to9Month', '')::numeric + "
            "NULLIF(r.value->>'inventoryAge9to12Month', '')::numeric + "
            "NULLIF(r.value->>'inventoryAge12MonthUp', '')::numeric") in fba


def check_replacement_and_recovery():
    conn = MemoryConnection()
    scope = key('api_107', 'fba')
    row = [{'warehouseType': 'FBA'}]
    conn.add(1, 'api_107', 'fba', row)
    keep(conn, 'api_107', 1)
    conn.add(2, 'api_107', 'fba', row, finished=NOW + timedelta(seconds=2))
    conn.add(3, 'api_107', 'fba', row, finished=NOW + timedelta(seconds=1), current=False)
    conn.add(4, 'api_107', 'fba', row, status='failed', current=False)
    conn.add(5, 'api_107', 'fba', row, status='running', current=False)
    conn.add(6, 'api_107', 'other', row, page_count=2, current=False)
    writer.recover_pending(conn, 'api_107', ACCOUNT)
    keep(conn, 'api_107', 2)
    assert conn.publications == {scope: (2, NOW + timedelta(seconds=2), 1)}
    assert set(conn.details) == {2}
    assert set(conn.pages) == {2, 4, 5, 6}


def check_publish_hook_and_failure():
    conn = MemoryConnection()
    scope = 'fba'
    row = [{'warehouseType': 'FBA'}]
    conn.add(1, 'api_107', scope, row, finished=NOW - timedelta(seconds=1))
    conn.add(2, 'api_107', scope, row, status='running', current=False)
    conn.missing_table = True
    spec = {'dataset': 'api_107', 'table': writer.PAGE_TABLES['api_107'], 'update_mode': 'scope'}
    publish(conn, spec, 2, ACCOUNT, scope, scope, 1, 1)
    log = StringIO()
    with redirect_stdout(log):
        writer.retain_batch(conn, 'api_107', ACCOUNT, 2)
    assert conn.current['api_107', ACCOUNT, scope] == (2, NOW)
    assert set(conn.pages) == {1, 2} and conn.publications == {}
    assert json.loads(log.getvalue()) == {
        'code': 'DAILY_SNAPSHOT_RETENTION_FAILED', 'dataset': 'api_107', 'batch_id': 2}
    conn.missing_table = False
    writer.recover_pending(conn, 'api_107', ACCOUNT)
    assert conn.publications[key('api_107', scope)][0] == 2
    assert conn.publications[key('api_107', scope, TODAY - timedelta(days=1))][0] == 1
    assert set(conn.pages) == {2}

    conn.add(3, 'api_107', scope, row, status='running', current=False)
    conn.fail_detail_batch = 3
    # Equal timestamps still order consecutively published batches by id.
    publish(conn, spec, 3, ACCOUNT, scope, scope, 1, 1)
    log = StringIO()
    with redirect_stdout(log):
        writer.retain_batch(conn, 'api_107', ACCOUNT, 3)
    assert json.loads(log.getvalue()) == {
        'code': 'DAILY_SNAPSHOT_RETENTION_FAILED', 'dataset': 'api_107', 'batch_id': 3}
    assert conn.current['api_107', ACCOUNT, scope][0] == 3
    assert conn.publications[key('api_107', scope)][0] == 2 and 2 in conn.details and 3 in conn.pages
    conn.fail_detail_batch = None
    writer.recover_pending(conn, 'api_107', ACCOUNT)
    assert conn.publications[key('api_107', scope)][0] == 3 and 2 not in conn.details

    conn.add(4, 'product_performance', scope, row)
    conn.add(5, 'product_performance', scope, row, status='running', current=False)
    spec = {'dataset': 'product_performance', 'table': 'api_070_productanalyzemultiindex_page',
            'update_mode': 'scope'}
    def forbid_retention(*args):
        raise AssertionError('other dataset launched retention')

    publish(conn, spec, 5, ACCOUNT, scope, scope, 1, 1, retention=forbid_retention)
    assert conn.calls[-1] == ('DELETE FROM raw.api_070_productanalyzemultiindex_page WHERE batch_id=%s', (4,))
    assert 4 not in conn.pages and 5 in conn.pages
    run = ast.unparse(next(node for node in raw_tree.body if getattr(node, 'name', None) == 'run'))
    assert run.index('pg_try_advisory_lock') < run.index('retention()') < run.index('capture(')
    assert run.index('capture(') < run.index('completion.write_text(')


def check_empty_payload_shapes():
    for dataset, warehouse in (('api_057', None), ('api_107', 'domestic_transit'), ('api_107', 'fba')):
        conn = MemoryConnection()
        for batch, data in enumerate(({'total': 0}, {'total': 0, 'rows': None}), start=1):
            scope = str(batch)
            conn.add(batch, dataset, scope, [], warehouse_scope=warehouse, payload={'data': data})
            keep(conn, dataset, batch)
            assert conn.publications[key(dataset, scope)][2] == 0 and batch not in conn.details
        malformed = ({'total': 1}, {'total': 1, 'rows': None}, {'total': '0'}, {'total': False},
                     {'total': 0, 'rows': {}}, {'total': 0, 'rows': [0]})
        for batch, data in enumerate(malformed, start=3):
            scope = str(batch)
            conn.add(batch, dataset, scope, [], warehouse_scope=warehouse, payload={'data': data})
            try:
                keep(conn, dataset, batch)
            except PlanError:
                assert key(dataset, scope) not in conn.publications and batch in conn.pages
            else:
                raise AssertionError('malformed rows stored as empty')


def install_worker_fakes(mode):
    """Replace third-party dependencies inside an otherwise real worker process."""
    if mode == 'import':
        sys.modules['psycopg'] = None
        return

    class Connection:
        closed = broken = False

        def __init__(self):
            self.settings = []

        @contextmanager
        def transaction(self):
            yield

        def execute(self, query, params):
            if query.startswith('SELECT set_config'):
                self.settings.append((query.split("'")[1], params[0]))
                return result()
            assert self.settings == [('lock_timeout', '5s'), ('statement_timeout', '60s')]
            if 'SELECT b.batch_id FROM' in query:
                return result()
            assert 'SELECT b.scope_key' in query
            print('worker entered', flush=True)
            if mode == 'disconnect':
                self.broken = True
                raise OSError('synthetic sensitive disconnect')
            if mode == 'hang':
                from time import sleep
                sleep(20)
            return result()

        def close(self):
            self.closed = True
            print('worker closed', flush=True)

    def connect(**settings):
        assert settings == {'host': '127.0.0.1', 'port': 15432, 'password': 'synthetic-secret',
                            'autocommit': True, 'connect_timeout': 10}
        if mode == 'connect':
            raise OSError('synthetic sensitive connection error')
        return Connection()

    sys.modules.update({
        'psycopg': SimpleNamespace(sql=SQL, connect=connect),
        'psycopg.types': ModuleType('psycopg.types'),
        'psycopg.types.json': SimpleNamespace(Jsonb=lambda value: value),
        'simplejson': SimpleNamespace(loads=json.loads),
    })


def check_worker_isolation():
    real_run = subprocess.run
    modes = iter(('disconnect', 'success', 'import', 'connect', 'hang', 'success'))
    responses = []
    settings = {'host': '127.0.0.1', 'port': 15432, 'password': 'synthetic-secret'}

    def run_child(command, **kwargs):
        assert command == [sys.executable, '-m', 'daily_snapshot_retention']
        assert kwargs['timeout'] == 120 and kwargs['stderr'] == subprocess.DEVNULL
        assert json.loads(kwargs['input'])[0] == settings
        mode = next(modes)
        code = ('from check_daily_snapshot_retention import install_worker_fakes; '
                f'install_worker_fakes({mode!r}); '
                'import runpy; runpy.run_module("daily_snapshot_retention", run_name="__main__")')
        if mode == 'hang':
            kwargs['timeout'] = 2
        try:
            response = real_run([sys.executable, '-c', code], stdout=subprocess.PIPE, **kwargs)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
            responses.append((mode, (exc.stdout or b'').decode('utf-8').splitlines(), type(exc)))
            raise
        responses.append((mode, response.stdout.decode('utf-8').splitlines(), None))
        return response

    conn = MemoryConnection()
    spec = {'dataset': 'api_107', 'table': writer.PAGE_TABLES['api_107'], 'update_mode': 'scope'}
    conn.add(1, 'api_107', 'domestic', [], warehouse_scope='domestic_transit')
    conn.add(2, 'api_107', 'domestic', [], status='running', current=False, warehouse_scope='domestic_transit')
    conn.add(3, 'api_107', 'fba', [], status='running', current=False, warehouse_scope='fba')

    def retention(batch, previous):
        assert not conn.in_transaction and not conn.closed and not conn.broken
        run_retention(settings, 'api_107', ACCOUNT, batch, previous)

    log = StringIO()
    with patch.object(subprocess, 'run', run_child), redirect_stdout(log):
        publish(conn, spec, 2, ACCOUNT, 'domestic', 'domestic', 1, 0, retention=retention)
        publish(conn, spec, 3, ACCOUNT, 'fba', 'fba', 1, 0, retention=retention)
        for batch in (4, 5, 6):
            conn.add(batch, 'api_107', 'fba', [], status='running', current=False, warehouse_scope='fba')
            publish(conn, spec, batch, ACCOUNT, 'fba', 'fba', 1, 0, retention=retention)
            assert conn.current['api_107', ACCOUNT, 'fba'][0] == batch
        run_retention(settings, 'api_107', ACCOUNT)
    assert conn.current['api_107', ACCOUNT, 'domestic'][0] == 2
    assert set(conn.pages) == set(range(1, 7)) and not conn.closed and not conn.broken
    failure = {'code': 'DAILY_SNAPSHOT_RETENTION_FAILED', 'dataset': 'api_107'}
    assert responses[0][1] == [
        'worker entered', json.dumps({**failure, 'batch_id': 2}), 'worker closed']
    assert responses[1] == ('success', ['worker entered', 'worker closed'], None)
    assert responses[2] == ('import', [], subprocess.CalledProcessError)
    assert responses[3] == ('connect', [], subprocess.CalledProcessError)
    assert responses[4] == ('hang', ['worker entered'], subprocess.TimeoutExpired)
    assert responses[5] == ('success', ['worker closed'], None)
    assert [json.loads(line) for line in log.getvalue().splitlines()] == [
        {**failure, 'batch_id': batch} for batch in (4, 5, 6)]


def check_prune_boundary():
    conn = MemoryConnection()
    scope = 'voice'
    kept = TODAY - timedelta(days=399)
    expired = TODAY - timedelta(days=400)
    for batch, dataset, account, name, age in (
        (1, 'api_057', ACCOUNT, scope, 400), (2, 'api_057', ACCOUNT, scope, 399),
        (3, 'api_057', ACCOUNT, 'other-scope', 400), (4, 'api_057', 'other-account', scope, 400),
        (5, 'api_107', ACCOUNT, scope, 400),
    ):
        conn.add(batch, dataset, name, [], finished=NOW - timedelta(days=age), account=account)
        keep(conn, dataset, batch, account)
    assert key('api_057', scope, expired) in conn.publications
    conn.add(6, 'api_057', scope, [])
    keep(conn, 'api_057', 6)
    assert key('api_057', scope, expired) not in conn.publications
    assert set(conn.publications) == {
        key('api_057', scope, kept), key('api_057', scope),
        key('api_057', 'other-scope', expired), key('api_057', scope, expired, 'other-account'),
        key('api_107', scope, expired),
    }


if __name__ == '__main__':
    check_mapping_and_days()
    check_replacement_and_recovery()
    check_publish_hook_and_failure()
    check_empty_payload_shapes()
    check_worker_isolation()
    check_prune_boundary()
    print('daily snapshot retention offline checks passed')
