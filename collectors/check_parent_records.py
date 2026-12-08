"""Focused offline check for the bounded parent_records seam. No database, no network.

Without psycopg/simplejson it reports NOT_RUN rather than faking drivers. The fakes serve seeded
rows in batches to exercise parent iteration, boundedness and early close; they do not interpret
SQL, so live jsonb #> behaviour is only verified in the collector environment.
"""
import json
import sys
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

try:
    import psycopg  # noqa: F401  imported by raw_collect; no connection is opened here
    import simplejson
    from raw_collect import PARENT_ENTITY_BATCH, PARENT_PAGE_BATCH, parent_records
except ImportError as exc:
    print(json.dumps({'status': 'not-run', 'reason': 'MISSING_DRIVER: %s' % exc,
                      'note': 'run where psycopg3 and simplejson are installed; nothing was faked'}))
    sys.exit(2)

ENTITY_PARENT = {'table': 'parent_pages', 'dataset': 'ds_parent', 'update_mode': 'entity'}
RECORD_PARENT = {'table': 'parent_pages', 'dataset': 'ds_parent', 'update_mode': 'records',
                 'record_path': 'data.list', 'total_path': None, 'response_kind': 'array'}


def sql_text(statement):
    if isinstance(statement, str):
        return statement
    return statement.as_string(None)


class Cursor:
    def __init__(self, conn):
        self.conn, self.rows = conn, []
        conn.open_cursors += 1

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        if self.conn.open_cursors:
            self.conn.open_cursors -= 1
        self.rows = []

    def execute(self, statement, params=()):
        self.rows = self.conn.next_batch(sql_text(statement), tuple(params))

    def fetchall(self):
        rows, self.rows = self.rows, []
        return rows


class Conn:
    """Serves seeded rows: entity rows are (scope, key, document_text_or_None[, page_missing])."""

    def __init__(self, entity_rows=(), page_rows=()):
        self.entity_rows, self.page_rows = list(entity_rows), list(page_rows)
        self.entity_at = self.page_at = self.open_cursors = 0
        self.calls = []

    def cursor(self):
        return Cursor(self)

    def next_batch(self, text, params):
        self.calls.append((text, params))
        limit = params[-1]
        if '#>' in text:
            assert 'LIMIT %s' in text, text
            rows = self.entity_rows[self.entity_at:self.entity_at + limit]
            self.entity_at += len(rows)
            return [(row[0], row[1], bool(row[3]) if len(row) > 3 else False, row[2]) for row in rows]
        assert 'current_batch' in text and 'LIMIT %s' in text, text
        rows = self.page_rows[self.page_at:self.page_at + limit]
        self.page_at += len(rows)
        return [(row[0], row[1], row[2]) for row in rows]


def entity_rows(count):
    for n in range(count):
        yield ('scope', 'key-%04d' % n,
               simplejson.dumps({'amount': Decimal('1234567890.123456789'), 'id': 9007199254740993 + n},
                                use_decimal=True))


def page_rows(count):
    for n in range(1, count + 1):
        yield (n, 1, simplejson.dumps({'data': {'list': [{'orderId': 'P%d-a' % n}, {'orderId': 'P%d-b' % n}]}},
                                      use_decimal=True))


def check_extraction_precision_and_filters():
    conn = Conn(entity_rows=[
        ('scope', 'a', simplejson.dumps({'amount': Decimal('1234567890.123456789')}, use_decimal=True)),
        ('scope', 'b', '{"id": 9007199254740993}'),
        ('scope', 'c', None),                 # absent record_path or stored JSON null
        ('scope', 'd', '{"note": "root"}'),    # root record_path names the whole document
        ('scope', 'e', None, True),            # pointer without a stored page is skipped
    ])
    values = list(parent_records(conn, ENTITY_PARENT, 'acct-A'))
    assert len(values) == 4, values
    assert values[0]['amount'] == Decimal('1234567890.123456789') and isinstance(values[0]['amount'], Decimal)
    assert values[1]['id'] == 9007199254740993 and type(values[1]['id']) is int
    assert values[2] is None and values[3] == {'note': 'root'}
    text, params = conn.calls[0]
    assert params == ('ds_parent', 'acct-A', PARENT_ENTITY_BATCH), params
    assert '#>' in text and '"raw"."parent_pages"' in text and 'acct-A' not in text, text
    assert conn.open_cursors == 0
    return {'entities': len(values), 'largeId': values[1]['id']}


def check_bounded_batches():
    entity_conn = Conn(entity_rows=list(entity_rows(300)))
    assert len(list(parent_records(entity_conn, ENTITY_PARENT, 'acct-A'))) == 300
    assert all(call[1][-1] == PARENT_ENTITY_BATCH for call in entity_conn.calls), entity_conn.calls
    assert entity_conn.entity_at == 300 and entity_conn.open_cursors == 0
    page_conn = Conn(page_rows=list(page_rows(20)))
    out = list(parent_records(page_conn, RECORD_PARENT, 'acct-A'))
    assert [row['orderId'] for row in out[:3]] == ['P1-a', 'P1-b', 'P2-a'], out[:3]
    assert len(out) == 40 and page_conn.page_at == 20
    assert all(call[1][-1] == PARENT_PAGE_BATCH for call in page_conn.calls), page_conn.calls
    return {'entityFetches': len(entity_conn.calls), 'entityBatch': PARENT_ENTITY_BATCH,
            'pageFetches': len(page_conn.calls), 'pageBatch': PARENT_PAGE_BATCH, 'records': len(out)}


def check_empty_and_early_close():
    empty = Conn()
    assert list(parent_records(empty, ENTITY_PARENT, 'acct-A')) == []
    assert list(parent_records(empty, RECORD_PARENT, 'acct-A')) == []
    assert empty.open_cursors == 0
    conn = Conn(entity_rows=list(entity_rows(5)))
    generator = parent_records(conn, ENTITY_PARENT, 'acct-A')
    assert next(generator)['id'] == 9007199254740993
    assert conn.open_cursors == 1 and len(conn.calls) == 1
    generator.close()
    assert conn.open_cursors == 0 and len(conn.calls) == 1, (conn.open_cursors, len(conn.calls))
    return {'emptyCalls': len(empty.calls), 'callsBeforeClose': 1, 'openCursorsAfterClose': 0}


def main():
    results, failures = [], []
    for function in (check_extraction_precision_and_filters, check_bounded_batches, check_empty_and_early_close):
        try:
            results.append({'check': function.__name__, 'status': 'passed', 'detail': function()})
        except Exception as exc:  # noqa: BLE001 - report every failure and keep checking
            failures.append({'check': function.__name__, 'status': 'failed',
                             'error': type(exc).__name__ + ': ' + str(exc)})
    print(json.dumps({'status': 'passed' if not failures else 'failed', 'checks': results, 'failures': failures,
                      'databaseConnections': 0, 'liveSqlVerified': False}, indent=2, default=str))
    return 0 if not failures else 1


if __name__ == '__main__':
    sys.exit(main())
