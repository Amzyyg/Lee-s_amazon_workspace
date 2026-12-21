"""Offline checks for the sale orders processed layer and its projector. No ERP, tunnel or database.

The migration is checked by reading individual definitions of 0040, and the projector is exercised against an
in-memory transactional database that answers exactly the statements it issues. psycopg.connect is replaced by
a tripwire for the whole module, so a live connection attempt would fail the suite instead of reaching a host.
"""
import copy
import json
import re
import sys
import unittest
from contextlib import contextmanager
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import psycopg  # noqa: E402  (patched below; imported only so the tripwire has an object to guard)
from psycopg.types.json import Jsonb  # noqa: E402
import sale_orders_project as projector  # noqa: E402
from raw_plan import PlanError  # noqa: E402

SQL = (HERE.parent / 'database' / 'migrations' / '0040_sale_orders_processed.sql').read_text(encoding='utf-8')
PII_SOURCES = ('buyeremail', 'buyername', 'buyerid', 'addressname', 'addressphone', 'addressline1',
               'addressline2', 'addressline3', 'giftmessagetext', 'memo')
PII_COLUMNS = ('buyer_email', 'buyer_name', 'buyer_id', 'address_name', 'address_phone',
               'address_line1', 'address_line2', 'address_line3', 'gift_message_text', 'memo')
STATE_NAMES = ('batches', 'heads', 'pages', 'pointer', 'orders', 'items', 'refunds', 'publications',
               'ledger')
MIN_DATE = date(1, 1, 1)


def greater(left, right):
    """GREATEST with the null tolerance the migration relies on."""
    if left is None:
        return right
    if right is None:
        return left
    return max(left, right)


def normalized(statement):
    text = statement.as_string(None) if hasattr(statement, 'as_string') else str(statement)
    return ' '.join(text.split())


def plain(value):
    """A stored row holds the value a database column would hold, not the driver's jsonb wrapper."""
    return value.obj if isinstance(value, Jsonb) else value


def row_of(columns, values):
    return {column: plain(value) for column, value in zip(columns, values)}


def live_connection_forbidden(*args, **kwargs):
    raise AssertionError('a live database connection was attempted')


def statements(sql):
    """Every statement of the uncommented file, so a comment cannot satisfy or hide an assertion."""
    return [part.strip() for part in uncommented(sql).split(';') if part.strip()]


def uncommented(sql):
    """SQL with -- comments removed, so a comment can neither satisfy nor hide an assertion."""
    return '\n'.join(line.split('--')[0] for line in sql.splitlines())


def table_body(name):
    match = re.search(r'CREATE TABLE core\.' + name + r' \((.*?)\n\);', SQL, re.S)
    assert match, 'missing table ' + name
    return match.group(1)


def table_columns(name):
    columns = {}
    for line in table_body(name).splitlines():
        line = line.strip()
        if not line or line.startswith(('PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES')):
            continue
        parts = line.split(None, 1)
        columns[parts[0]] = ' '.join(parts[1].split())
    return columns


def view_body(name):
    match = re.search(r'CREATE VIEW mart\.' + name + r' AS\n(.*?);', SQL, re.S)
    assert match, 'missing view ' + name
    return match.group(1)


def view_select(name):
    select, _, source = view_body(name).partition('\nFROM ')
    return select, source


def view_columns(name):
    select, _ = view_select(name)
    return [item.strip().split('.')[-1] for item in select.replace('SELECT ', '', 1).split(',')]


class Result:
    def __init__(self, rows=()):
        self.rows = list(rows)

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return list(self.rows)

    def __iter__(self):
        return iter(self.rows)


class FakeCursor:
    def __init__(self, database):
        self.database = database
        self.rows = []
        self.itersize = None

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False

    def execute(self, statement, params=None):
        self.rows = self.database.page_rows(statement, params)

    def __iter__(self):
        return iter(self.rows)

    def executemany(self, statement, rows):
        self.database.executemany(statement, rows)


class FakeDatabase:
    """An in-memory stand-in that answers exactly the statements the projector issues."""

    def __init__(self):
        self.batches = {}
        self.heads = []
        self.pages = {}
        self.pointer = {}
        self.orders = {}
        self.items = {}
        self.refunds = {}
        self.publications = {}
        self.ledger = {}
        self.statements = []
        self.writes = []
        self.fail_items = False
        self.fail_refunds = False
        self.closed = False
        self.broken = False

    def add_batch(self, batch, dataset, business_date, page_count=1, row_count=0, account='acct',
                  status='published', finished_at=None):
        self.batches[batch] = {'dataset': dataset, 'source_account': account, 'status': status,
                               'business_date': business_date, 'page_count': page_count,
                               'row_count': row_count,
                               'finished_at': finished_at or datetime(2025, 3, 1, tzinfo=timezone.utc)}

    def add_page(self, batch, page_no, payload, dataset='api_020'):
        text = payload if isinstance(payload, str) else json.dumps(payload)
        self.pages.setdefault((dataset, batch), []).append((page_no, text))

    def add_head(self, batch, page_no, scope_base, market, record, record_path, dataset='api_020',
                 account='acct'):
        entity_key = json.dumps([market, record['id']])
        self.heads.append({'dataset': dataset, 'source_account': account, 'batch_id': batch,
                           'page_no': page_no, 'scope_base': scope_base, 'entity_key': entity_key,
                           'record_path': list(record_path)})
        return entity_key

    def set_pointer(self, batch, scope_key, dataset='api_023', account='acct'):
        self.pointer[(dataset, account, scope_key)] = {
            'batch_id': batch, 'published_at': datetime(2025, 3, 1, 12, tzinfo=timezone.utc)}

    def snapshot(self):
        return {'state': copy.deepcopy({name: getattr(self, name) for name in STATE_NAMES}),
                'writes': len(self.writes)}

    def restore(self, snapshot):
        for name, value in snapshot['state'].items():
            setattr(self, name, value)
        del self.writes[snapshot['writes']:]

    @contextmanager
    def transaction(self):
        snapshot = self.snapshot()
        try:
            yield
        except BaseException:
            self.restore(snapshot)
            raise

    def cursor(self, name=None):
        return FakeCursor(self)

    def execute(self, statement, params=None):
        text = normalized(statement)
        self.statements.append(text)
        params = () if params is None else params
        if 'FROM raw.collection_batch' in text:
            return Result(self.batch_rows(text, params))
        if 'FROM core.sale_order_projected_batch' in text:
            return Result([(1,)] if (params[0], params[1], params[2]) in self.ledger else [])
        if 'FROM raw.entity_head' in text:
            return Result([(row['page_no'], row['scope_base'], row['entity_key'], row['record_path'])
                           for row in self.heads
                           if row['dataset'] == params[0] and row['batch_id'] == params[1]
                           and row['source_account'] == params[2]])
        if 'FROM raw.current_batch' in text:
            return Result(self.pointer_rows(params))
        if 'FROM core.sale_order_publication' in text:
            row = self.publications.get((params[0], params[1], params[2]))
            return Result([] if row is None else [(row['batch_id'],)])
        if text.startswith('SELECT entity_key FROM core.sale_order_processed'):
            return Result([(key,) for key in params[2]
                           if self.orders.get((params[0], params[1], key), {}).get('batch_id') == params[3]])
        if text.startswith('DELETE FROM core.sale_order_item_processed'):
            return Result(self.delete_items(params))
        if text.startswith('DELETE FROM core.sale_refund_order_processed'):
            return Result(self.delete_refunds(params))
        if text.startswith('WITH touched AS'):
            return Result(self.publish_orders(params))
        if text.startswith('INSERT INTO core.sale_order_publication'):
            return Result(self.publish_refunds(params))
        if text.startswith('INSERT INTO core.sale_order_projected_batch'):
            return Result(self.record_batch(params))
        raise AssertionError('unexpected statement: ' + text[:140])

    def batch_rows(self, text, params):
        batch = self.batches.get(params[0])
        if batch is None or batch['dataset'] != params[1] or batch['source_account'] != params[2]:
            return []
        if batch['status'] != 'published':
            return []
        if 'page_count' in text:
            return [(batch['page_count'], batch['row_count'], batch['business_date'])]
        return [(batch['business_date'],)]

    def pointer_rows(self, params):
        found = [(scope, entry) for (dataset, account, scope), entry in self.pointer.items()
                 if dataset == params[1] and account == params[2] and entry['batch_id'] == params[0]]
        return [(scope, entry['published_at']) for scope, entry in found]

    def page_rows(self, statement, params):
        text = normalized(statement)
        self.statements.append(text)
        dataset = 'api_020' if 'api_020_order_page' in text else 'api_023'
        return list(self.pages.get((dataset, params[0]), []))

    def delete_items(self, params):
        account, scope_base, keys = params
        for key in keys:
            for item_key in [item_key for item_key in self.items
                             if item_key[0] == (account, scope_base, key)]:
                del self.items[item_key]
        self.writes.append(('delete-items', account, scope_base, list(keys)))
        return []

    def delete_refunds(self, params):
        account, scope_key = params
        for key in [key for key in self.refunds if key[0] == account and key[1] == scope_key]:
            del self.refunds[key]
        self.writes.append(('delete-refunds', account, scope_key))
        return []

    def publish_orders(self, params):
        batch, dataset, warnings = params
        touched = {(row['source_account'], row['scope_base']) for row in self.orders.values()
                   if row['batch_id'] == batch}
        now = datetime(2025, 3, 3, tzinfo=timezone.utc)
        now = datetime(2025, 3, 3, tzinfo=timezone.utc)
        for account, scope in sorted(touched):
            rows = [row for row in self.orders.values()
                    if row['source_account'] == account and row['scope_base'] == scope]
            # DISTINCT ON (business_date DESC NULLS LAST, batch_id DESC): one winning batch per scope, so the
            # published id, day and time all come from that batch instead of from a maximum per column.
            winner = max(rows, key=lambda row: (row['batch_business_date'] is not None,
                                                row['batch_business_date'] or MIN_DATE, row['batch_id']))
            candidate = {'dataset': dataset, 'source_account': account, 'scope_key': scope,
                         'batch_id': winner['batch_id'],
                         'batch_business_date': winner['batch_business_date'],
                         'published_at': self.batches[winner['batch_id']]['finished_at'],
                         'processed_at': now, 'page_count': None, 'row_count': len(rows),
                         'item_count': sum(row['item_count'] for row in rows), 'warnings': warnings}
            key = (dataset, account, scope)
            existing = self.publications.get(key)
            advances = existing is None or ((greater(existing['batch_business_date'], MIN_DATE),
                                             existing['batch_id'])
                                            <= (greater(candidate['batch_business_date'], MIN_DATE),
                                                candidate['batch_id']))
            if existing and not advances:
                for field in ('batch_id', 'batch_business_date', 'published_at'):
                    candidate[field] = existing[field]
            self.publications[key] = candidate
            self.writes.append(('publication', key, candidate['batch_id']))
        return []

    def publish_refunds(self, params):
        dataset, account, scope_key, batch, business_date, published_at, page_count, row_count, warnings = params
        key = (dataset, account, scope_key)
        self.publications[key] = {'dataset': dataset, 'source_account': account, 'scope_key': scope_key,
                                  'batch_id': batch, 'batch_business_date': business_date,
                                  'published_at': published_at,
                                  'processed_at': datetime(2025, 3, 3, tzinfo=timezone.utc),
                                  'page_count': page_count, 'row_count': row_count, 'item_count': 0,
                                  'warnings': warnings}
        self.writes.append(('publication', key, batch))
        return []

    def record_batch(self, params):
        key = (params[0], params[1], params[2])
        if key not in self.ledger:
            self.ledger[key] = {'order_count': params[3], 'item_count': params[4],
                                'refund_count': params[5], 'warnings': params[6]}
            self.writes.append(('ledger', key))
        return []

    def executemany(self, statement, rows):
        if statement is projector.ORDER_INSERT:
            return self.insert_orders(rows)
        if statement is projector.ITEM_INSERT:
            return self.insert_items(rows)
        if statement is projector.REFUND_INSERT:
            return self.insert_refunds(rows)
        raise AssertionError('unexpected executemany statement')

    def insert_orders(self, rows):
        for values in rows:
            row = row_of(projector.ORDER_COLUMNS, values)
            key = (row['source_account'], row['scope_base'], row['entity_key'])
            existing = self.orders.get(key)
            accepted = existing is None or ((greater(existing['batch_business_date'], MIN_DATE),
                                              existing['batch_id'])
                                             <= (greater(row['batch_business_date'], MIN_DATE),
                                                 row['batch_id']))
            if accepted:
                self.orders[key] = row
            self.writes.append(('order', key, 'accepted' if accepted else 'rejected'))
        return []

    def insert_items(self, rows):
        if self.fail_items:
            raise RuntimeError('ITEM_INSERT_FAILED')
        for values in rows:
            row = row_of(projector.ITEM_COLUMNS, values)
            parent = (row['source_account'], row['scope_base'], row['entity_key'])
            if parent not in self.orders:
                raise RuntimeError('ITEM_PARENT_MISSING')
            self.items[(parent, row['item_ordinal'])] = row
            self.writes.append(('item', parent, row['item_ordinal']))
        return []

    def insert_refunds(self, rows):
        if self.fail_refunds:
            raise RuntimeError('REFUND_INSERT_FAILED')
        for values in rows:
            row = row_of(projector.REFUND_COLUMNS, values)
            key = (row['source_account'], row['scope_key'], row['page_no'], row['ordinal'])
            self.refunds[key] = row
            self.writes.append(('refund', key))
        return []


def order_record(market=1, order_id='A-1', record_id=11, purchase='2025-03-01 10:00:00',
                 update='2025-03-02 09:00:00', items=None, **extra):
    record = {'id': record_id, 'orderId': order_id, 'marketId': market, 'orderStatus': 1,
              'purchaseDate': purchase, 'lastUpdateDate': update, 'currencyCode': 'USD',
              'orderTotal': 12.34,
              'orderTotalAmount': {'currencyAmount': 12.34, 'currencyCode': 'USD', 'currencySymbol': '$'},
              'itemVos': [] if items is None else items}
    record.update(extra)
    return record


def item_record(**extra):
    record = {'id': 501, 'fid': 900, 'itemId': 'ITEM-1', 'asin': 'B0001', 'sellerSku': 'SKU-1',
              'quantityOrdered': 2, 'quantityShipped': 2, 'sellingPrice': 5.5, 'productCost': 3.25,
              'productCostAmount': {'currencyAmount': 3.25, 'currencyCode': 'CNY'},
              'buyerCancelReason': 'changed mind',
              'saleOrderPromotionVOS': [{'itemId': 'ITEM-1', 'promotionId': 'P-1',
                                         'promotionType': 'coupon', 'dropped': 'symbol'}]}
    record.update(extra)
    return record


def page(*records):
    return {'data': {'rows': list(records), 'total': len(records)}}


def refund_record(**extra):
    record = {'orderId': 'A-1', 'marketId': 1, 'msku': 'MSKU-1', 'typeDetail': 'refund',
              'price': 10.5, 'currency': 'USD',
              'baseAmount': {'currencyAmount': 9.9, 'currencyCode': 'CNY'},
              'marketAmount': {'currencyAmount': 77.7, 'currencyCode': 'JPY'},
              'purchaseDate': '2025-03-01 08:00:00', 'settlementTime': '2025-03-05 23:00:00',
              'settlementTimeMarket': '2025-03-04 07:00:00'}
    record.update(extra)
    return record


class MigrationChecks(unittest.TestCase):
    def test_five_core_tables_and_their_keys(self):
        expected = {
            'sale_order_processed': 'source_account, scope_base, entity_key',
            'sale_order_item_processed': 'source_account, scope_base, entity_key, item_ordinal',
            'sale_refund_order_processed': 'source_account, scope_key, page_no, ordinal',
            'sale_order_projected_batch': 'dataset, source_account, batch_id',
            'sale_order_publication': 'dataset, source_account, scope_key',
        }
        created = re.findall(r'CREATE TABLE core\.(\w+)', SQL)
        self.assertEqual(sorted(created), sorted(expected))
        for name, key in expected.items():
            self.assertIn('PRIMARY KEY (' + key + ')', table_body(name))

    def test_child_foreign_key_cascades_and_repeats_dimensions(self):
        body = table_body('sale_order_item_processed')
        self.assertIn('FOREIGN KEY (source_account, scope_base, entity_key)', body)
        self.assertIn('REFERENCES core.sale_order_processed (source_account, scope_base, entity_key) '
                      'ON DELETE CASCADE', body)
        columns = table_columns('sale_order_item_processed')
        for column in ('order_id', 'market_id', 'currency_code', 'order_status', 'purchase_day',
                       'last_update_day', 'item_ordinal', 'raw_path', 'sale_order_promotions'):
            self.assertIn(column, columns)

    def test_mart_views_are_explicit_column_copies(self):
        for view, table in (('sale_orders', 'sale_order_processed'),
                            ('sale_order_items', 'sale_order_item_processed'),
                            ('sale_order_publications', 'sale_order_publication')):
            self.assertEqual(view_columns(view), list(table_columns(table)), view)
        self.assertEqual(sorted(re.findall(r'CREATE VIEW mart\.(\w+)', SQL)),
                         ['sale_order_items', 'sale_order_publications', 'sale_orders',
                          'sale_refund_orders'])

    def test_refund_view_joins_the_publication_on_scope_and_batch(self):
        _, source = view_select('sale_refund_orders')
        self.assertEqual(view_columns('sale_refund_orders'),
                         list(table_columns('sale_refund_order_processed'))
                         + ['published_at', 'processed_at'])
        self.assertIn('JOIN core.sale_order_publication p', source)
        for predicate in ("p.dataset = 'api_023'", 'p.source_account = f.source_account',
                          'p.scope_key = f.scope_key', 'p.batch_id = f.batch_id'):
            self.assertIn(predicate, source)

    def test_numeric_boolean_date_and_array_types(self):
        orders = table_columns('sale_order_processed')
        for column in ('order_total', 'order_total_amount', 'ship_price'):
            self.assertTrue(orders[column].startswith('numeric'), column)
        for column in ('purchase_day', 'last_update_day', 'batch_business_date'):
            self.assertTrue(orders[column].startswith('date'), column)
        self.assertTrue(orders['order_status'].startswith('integer'))
        self.assertTrue(orders['bogus_flag'].startswith('boolean'))
        self.assertTrue(orders['raw_path'].startswith('text[]'))
        items = table_columns('sale_order_item_processed')
        for column in ('selling_price', 'item_price', 'product_cost', 'product_cost_amount',
                       'product_shipping_cost_amount', 'product_arrive_cost_amount',
                       'product_vat_amount', 'refund_fee'):
            self.assertTrue(items[column].startswith('numeric'), column)
        for column in ('product_cost_currency', 'product_shipping_cost_currency',
                       'product_arrive_cost_currency', 'product_vat_currency'):
            self.assertTrue(items[column].startswith('text'), column)
        self.assertTrue(items['quantity_ordered'].startswith('integer'))
        self.assertTrue(items['buyer_requested_cancel'].startswith('boolean'))
        self.assertTrue(items['sale_order_promotions'].startswith('jsonb'))
        refunds = table_columns('sale_refund_order_processed')
        for column in ('price', 'base_amount', 'market_amount'):
            self.assertTrue(refunds[column].startswith('numeric'), column)
        for column in ('purchase_day', 'settlement_day', 'settlement_market_day'):
            self.assertTrue(refunds[column].startswith('date'), column)
        self.assertTrue(refunds['settlement_time_market'].startswith('text'))

    def test_pii_columns_are_absent_and_admin_area_is_kept(self):
        columns = set(re.findall(r'CREATE TABLE core\.(\w+)', SQL))
        self.assertEqual(len(columns), 5)
        stored = set()
        for name in columns:
            stored |= set(table_columns(name))
        for column in ('address_country_code', 'address_state_or_region', 'address_city',
                       'address_county', 'address_postal_code', 'buyer_cancel_reason'):
            self.assertIn(column, stored)
        for forbidden in PII_COLUMNS:
            self.assertNotIn(forbidden, stored)
        body = ' '.join(table_body(name) for name in columns).lower().replace('_', '')
        for source in PII_SOURCES:
            self.assertNotIn(source, body)

    def test_grants_follow_the_three_roles(self):
        code = uncommented(SQL)
        granted = [statement for statement in statements(SQL) if statement.startswith('GRANT')]
        collector = next(item for item in granted if item.endswith('TO yfn_collector'))
        self.assertIn('GRANT SELECT, INSERT, UPDATE, DELETE ON', collector)
        for table in ('sale_order_processed', 'sale_order_item_processed',
                      'sale_refund_order_processed', 'sale_order_projected_batch',
                      'sale_order_publication'):
            self.assertIn('core.' + table, collector)
        reader = next(item for item in granted if item.endswith('TO yfn_reader'))
        self.assertTrue(reader.startswith('GRANT SELECT ON mart.'))
        for view in ('sale_orders', 'sale_order_items', 'sale_refund_orders',
                     'sale_order_publications'):
            self.assertIn('mart.' + view, reader)
        # The optional viewer role is granted only where it already exists, and never the collector tables.
        viewer = code[code.index('DO $grants$'):]
        self.assertIn("WHERE rolname = 'yfn_data_viewer'", viewer)
        self.assertIn('pg_catalog.pg_roles', viewer)
        self.assertIn('GRANT USAGE ON SCHEMA mart TO %I', viewer)
        self.assertIn('GRANT SELECT ON mart.sale_orders', viewer)
        self.assertNotIn('yfn_data_viewer', collector + reader)
        self.assertNotIn('hermes_reader', code)

    def test_schema_version_is_untouched(self):
        code = uncommented(SQL)
        for verb in ('INSERT INTO core.schema_version', 'UPDATE core.schema_version',
                     'DELETE FROM core.schema_version'):
            self.assertNotIn(verb, code)
        self.assertIn('max(version) FROM core.schema_version) IS DISTINCT FROM 3', code)
        self.assertTrue(SQL.startswith('--'))
        self.assertIn('\nBEGIN;', code)
        self.assertTrue(code.rstrip().endswith('COMMIT;'))


class OrderProjectionChecks(unittest.TestCase):
    """The real projector against synthetic multi-item 020 pages and an in-memory database."""

    def setUp(self):
        self.db = FakeDatabase()
        tripwire = patch.object(psycopg, 'connect', side_effect=live_connection_forbidden)
        tripwire.start()
        self.addCleanup(tripwire.stop)

    def publish(self, batch, records, day=date(2025, 3, 1), scope='scope-1', account='acct',
                page_count=1, finished_at=None):
        self.db.add_batch(batch, 'api_020', day, page_count=page_count, row_count=len(records),
                          account=account, finished_at=finished_at)
        self.db.add_page(batch, 1, page(*records))
        keys = []
        for record in records:
            keys.append(self.db.add_head(batch, 1, scope, record['marketId'], record,
                                         ['data', 'rows', '0'], account=account))
        return keys

    def test_locks_the_heads_and_projects_a_batch_that_is_not_current(self):
        self.publish(2, [order_record(order_id='A-2', record_id=12)], day=date(2025, 3, 2))
        self.publish(1, [order_record(order_id='A-1', record_id=11, items=[item_record()])])
        self.db.set_pointer(2, '2025-03-02:{"marketIds":[1]}')
        self.assertEqual(projector.project_orders(self.db, 1, 'acct'), 1)
        head_select = next(text for text in self.db.statements if 'FROM raw.entity_head' in text)
        self.assertTrue(head_select.endswith('ORDER BY page_no, entity_key FOR SHARE'), head_select)
        batch_select = next(text for text in self.db.statements if 'FROM raw.collection_batch' in text)
        self.assertTrue(batch_select.endswith('FOR SHARE'), batch_select)
        self.assertEqual(len(self.db.orders), 1)
        self.assertEqual(self.db.orders[('acct', 'scope-1', json.dumps([1, 11]))]['batch_id'], 1)

    def test_exact_source_values_days_amounts_and_retained_fields(self):
        record = order_record(addressCountrycode='US', addressStateorregion='CA', addressCity='LA',
                             addressCounty='Kern', addressPostalcode='90001',
                             items=[item_record(),
                                    item_record(asin='B0002', productCost=None,
                                                productCostAmount=None, saleOrderPromotionVOS=None)])
        self.publish(1, [record])
        self.assertEqual(projector.project_orders(self.db, 1, 'acct'), 1)
        row = next(iter(self.db.orders.values()))
        entity_key = row['entity_key']
        self.assertEqual(row['order_total'], Decimal('12.34'))
        self.assertEqual(row['order_total_amount'], Decimal('12.34'))
        self.assertEqual(row['order_total_currency'], 'USD')
        self.assertEqual(row['purchase_date'], '2025-03-01 10:00:00')
        self.assertEqual(row['purchase_day'], date(2025, 3, 1))
        self.assertEqual(row['last_update_day'], date(2025, 3, 2))
        self.assertEqual(row['batch_business_date'], date(2025, 3, 1))
        self.assertIsNone(row['rating'])
        self.assertIsNone(row['replaced_order_id'])
        self.assertEqual(row['item_count'], 2)
        for column, value in (('address_country_code', 'US'), ('address_state_or_region', 'CA'),
                             ('address_city', 'LA'), ('address_county', 'Kern'),
                             ('address_postal_code', '90001')):
            self.assertEqual(row[column], value)
        first = self.db.items[(('acct', 'scope-1', entity_key), 1)]
        second = self.db.items[(('acct', 'scope-1', entity_key), 2)]
        self.assertEqual(first['selling_price'], Decimal('5.5'))
        self.assertEqual(first['product_cost'], Decimal('3.25'))
        self.assertEqual(first['product_cost_amount'], Decimal('3.25'))
        self.assertEqual(first['product_cost_currency'], 'CNY')
        self.assertEqual(first['buyer_cancel_reason'], 'changed mind')
        self.assertTrue(first['buyer_requested_cancel'] is None)
        self.assertIsNone(second['product_cost_amount'])
        self.assertIsNone(second['sale_order_promotions'])
        self.assertEqual(first['raw_path'], ['data', 'rows', '0', 'itemVos', '0'])
        self.assertEqual(second['raw_path'], ['data', 'rows', '0', 'itemVos', '1'])
        self.assertEqual(first['sale_order_promotions'],
                         [{'itemId': 'ITEM-1', 'promotionId': 'P-1', 'promotionType': 'coupon'}])
        self.assertEqual(projector.PROMOTION_FIELDS,
                         (('itemId', 'itemId'), ('promotionId', 'promotionId'),
                          ('promotionType', 'promotionType')))

    def test_pii_is_rejected_including_nested_fields(self):
        sentinel = 'PII-SENTINEL'
        record = order_record(buyerName=sentinel, buyerEmail=sentinel, buyerId=sentinel,
                              addressName=sentinel, addressPhone=sentinel, addressLine1=sentinel,
                              addressLine2=sentinel, addressLine3=sentinel,
                              giftMessageText=sentinel, memo=sentinel,
                              address={'addressName': sentinel, 'buyerPhone': sentinel},
                              items=[item_record(giftMessageText=sentinel, buyerEmail=sentinel,
                                                 memo=sentinel)])
        self.publish(1, [record])
        self.assertEqual(projector.project_orders(self.db, 1, 'acct'), 1)
        self.assertNotIn(sentinel, repr((self.db.orders, self.db.items)))
        allowlists = (projector.ORDER_TEXT + projector.ITEM_TEXT + projector.ORDER_INTEGERS
                      + projector.ITEM_INTEGERS + projector.ORDER_FLAGS + projector.ITEM_FLAGS
                      + projector.ORDER_NUMBERS + projector.ITEM_NUMBERS)
        sources = {source.lower() for _, source in allowlists}
        for forbidden in PII_SOURCES:
            self.assertFalse([source for source in sources if forbidden in source], forbidden)

    def test_shrinking_and_empty_items_replace_only_accepted_children(self):
        key = ('acct', 'scope-1', json.dumps([1, 11]))
        self.publish(1, [order_record(items=[item_record(), item_record(asin='B0002'),
                                            item_record(asin='B0003')])])
        self.assertEqual(projector.project_orders(self.db, 1, 'acct'), 1)
        self.assertEqual(len(self.db.items), 3)
        self.publish(2, [order_record(items=[item_record()])], day=date(2025, 3, 2))
        self.assertEqual(projector.project_orders(self.db, 2, 'acct'), 1)
        self.assertEqual(len(self.db.items), 1)
        self.assertEqual(self.db.orders[key]['batch_id'], 2)
        self.publish(3, [order_record(items=[])], day=date(2025, 3, 3))
        self.assertEqual(projector.project_orders(self.db, 3, 'acct'), 1)
        self.assertEqual(self.db.items, {})
        self.assertEqual(self.db.orders[key]['item_count'], 0)

    def test_stale_batch_is_rejected_and_keeps_the_newer_children(self):
        key = ('acct', 'scope-1', json.dumps([1, 11]))
        self.publish(1, [order_record(items=[item_record()])], day=date(2025, 3, 2))
        projector.project_orders(self.db, 1, 'acct')
        self.publish(2, [order_record(items=[item_record(), item_record(asin='B0002')])],
                     day=date(2025, 3, 1))
        self.assertEqual(projector.project_orders(self.db, 2, 'acct'), 0)
        self.assertEqual(len(self.db.items), 1)
        self.assertEqual(self.db.orders[key]['batch_id'], 1)
        self.assertIn(('order', key, 'rejected'), self.db.writes)
        self.assertIn(('api_020', 'acct', 2), self.db.ledger)

    def test_replayed_batch_changes_nothing(self):
        self.publish(1, [order_record(items=[item_record()])])
        self.assertEqual(projector.project_orders(self.db, 1, 'acct'), 1)
        state = copy.deepcopy((self.db.orders, self.db.items, self.db.ledger, self.db.publications))
        writes = len(self.db.writes)
        self.assertIsNone(projector.project_orders(self.db, 1, 'acct'))
        self.assertEqual((self.db.orders, self.db.items, self.db.ledger, self.db.publications), state)
        self.assertEqual(len(self.db.writes), writes)
        self.assertEqual(len(self.db.ledger), 1)

    def test_publication_counts_the_whole_scope(self):
        self.publish(1, [order_record(items=[item_record(), item_record(asin='B0002')])])
        projector.project_orders(self.db, 1, 'acct')
        publication = self.db.publications[('api_020', 'acct', 'scope-1')]
        self.assertEqual(publication['batch_id'], 1)
        self.assertEqual(publication['row_count'], 1)
        self.assertEqual(publication['item_count'], 2)
        self.assertIsNone(publication['page_count'])
        self.assertEqual(publication['batch_business_date'], date(2025, 3, 1))

    def test_out_of_order_backfill_keeps_a_coherent_publication_tuple(self):
        # A backfilled batch can carry a higher batch id with an older business day, so the published pointer
        # must never pair the newer id with the older day or with a later batch's completion time.
        self.publish(5, [order_record(order_id='A-1', record_id=11, items=[item_record()])],
                     day=date(2025, 3, 1), finished_at=datetime(2025, 3, 1, 8, tzinfo=timezone.utc))
        self.publish(7, [order_record(order_id='A-2', record_id=12, items=[item_record()])],
                     day=date(2025, 2, 1), finished_at=datetime(2025, 3, 9, 8, tzinfo=timezone.utc))
        projector.project_orders(self.db, 5, 'acct')
        projector.project_orders(self.db, 7, 'acct')
        publication = self.db.publications[('api_020', 'acct', 'scope-1')]
        self.assertEqual((publication['batch_id'], publication['batch_business_date'],
                          publication['published_at']),
                         (5, date(2025, 3, 1), datetime(2025, 3, 1, 8, tzinfo=timezone.utc)))
        self.assertEqual((publication['row_count'], publication['item_count']), (2, 2))
        # A genuinely newer business day advances the id, the day and the time together.
        self.publish(8, [order_record(order_id='A-2', record_id=12, items=[item_record()])],
                     day=date(2025, 3, 2), finished_at=datetime(2025, 3, 10, 8, tzinfo=timezone.utc))
        projector.project_orders(self.db, 8, 'acct')
        publication = self.db.publications[('api_020', 'acct', 'scope-1')]
        self.assertEqual((publication['batch_id'], publication['batch_business_date'],
                          publication['published_at']),
                         (8, date(2025, 3, 2), datetime(2025, 3, 10, 8, tzinfo=timezone.utc)))
        self.assertEqual((publication['row_count'], publication['item_count']), (2, 2))

    def test_missing_head_page_rolls_back_rows_ledger_and_publication(self):
        self.publish(1, [order_record(items=[item_record()])])
        self.db.heads[0]['page_no'] = 2
        with self.assertRaises(PlanError) as caught:
            projector.project_orders(self.db, 1, 'acct')
        self.assertEqual(str(caught.exception), 'HEAD_PAGE_MISSING')
        self.assertEqual((self.db.orders, self.db.items, self.db.ledger, self.db.publications),
                         ({}, {}, {}, {}))

    def test_item_insert_failure_rolls_back_the_whole_batch(self):
        self.publish(1, [order_record(items=[item_record()])])
        self.db.fail_items = True
        with self.assertRaises(RuntimeError):
            projector.project_orders(self.db, 1, 'acct')
        self.assertEqual((self.db.orders, self.db.items, self.db.ledger, self.db.publications),
                         ({}, {}, {}, {}))

    def test_candidate_scan_and_guarded_upsert(self):
        for fragment in ('raw.entity_head', 'raw.current_batch', 'core.sale_order_projected_batch',
                         'p.batch_id IS NULL', 'ORDER BY c.batch_id LIMIT'):
            self.assertIn(fragment, projector.CANDIDATE_SQL)
        self.assertEqual(projector.CANDIDATE_SQL.count('%s'), 6)
        text = projector.ORDER_INSERT.as_string(None)
        self.assertIn("COALESCE(core.sale_order_processed.batch_business_date, DATE '0001-01-01')", text)
        self.assertIn('core.sale_order_processed.batch_id) <= (COALESCE(EXCLUDED.batch_business_date',
                      text)
        self.assertIn('EXCLUDED.batch_id)', text)


class RefundProjectionChecks(unittest.TestCase):
    """The real 023 transaction against a fake pointer, publication and paginated slice rows."""

    def setUp(self):
        self.db = FakeDatabase()
        tripwire = patch.object(psycopg, 'connect', side_effect=live_connection_forbidden)
        tripwire.start()
        self.addCleanup(tripwire.stop)

    def add_slice(self, batch, page_rows, scope='s-1', account='acct', day=date(2025, 3, 5),
                  page_count=None, row_count=None):
        total = sum(len(rows) for rows in page_rows)
        self.db.add_batch(batch, 'api_023', day, page_count=page_count or len(page_rows),
                          row_count=total if row_count is None else row_count, account=account)
        for page_no, rows in enumerate(page_rows, start=1):
            self.db.add_page(batch, page_no, page(*rows), dataset='api_023')
        self.db.set_pointer(batch, scope, account=account)
        return total

    def test_locks_pointer_and_publication_and_rejects_stale_batch(self):
        self.add_slice(2, [[refund_record()]])
        self.db.publications[('api_023', 'acct', 's-1')] = {'batch_id': 3}
        self.assertIsNone(projector.project_refunds(self.db, 2, 'acct'))
        self.assertEqual(self.db.refunds, {})
        pointer = next(text for text in self.db.statements if 'FROM raw.current_batch' in text)
        self.assertTrue(pointer.endswith('FOR SHARE'), pointer)
        publication = next(text for text in self.db.statements
                           if 'FROM core.sale_order_publication' in text)
        self.assertTrue(publication.endswith('FOR UPDATE'), publication)
        self.assertLess(self.db.statements.index(pointer), self.db.statements.index(publication))
        self.assertNotIn('delete-refunds', {write[0] for write in self.db.writes})
        self.db.publications[('api_023', 'acct', 's-1')] = {'batch_id': 2}
        self.assertIsNone(projector.project_refunds(self.db, 2, 'acct'))

    def test_three_currency_pairs_and_derived_days(self):
        self.add_slice(1, [[refund_record()]])
        self.assertEqual(projector.project_refunds(self.db, 1, 'acct'), 1)
        row = next(iter(self.db.refunds.values()))
        self.assertEqual(row['price'], Decimal('10.5'))
        self.assertEqual(row['currency'], 'USD')
        self.assertEqual(row['base_amount'], Decimal('9.9'))
        self.assertEqual(row['base_currency'], 'CNY')
        self.assertEqual(row['market_amount'], Decimal('77.7'))
        self.assertEqual(row['market_currency'], 'JPY')
        self.assertEqual({row['currency'], row['base_currency'], row['market_currency']},
                         {'USD', 'CNY', 'JPY'})
        self.assertEqual(row['purchase_day'], date(2025, 3, 1))
        self.assertEqual(row['settlement_day'], date(2025, 3, 5))
        self.assertEqual(row['settlement_market_day'], date(2025, 3, 4))
        self.assertEqual(row['settlement_time_market'], '2025-03-04 07:00:00')
        self.assertEqual(row['raw_path'], ['data', 'rows', '0'])
        self.assertEqual(row['batch_business_date'], date(2025, 3, 5))

    def test_incomplete_pages_are_rejected_before_any_deletion(self):
        self.add_slice(1, [[refund_record()]])
        projector.project_refunds(self.db, 1, 'acct')
        before = copy.deepcopy((self.db.refunds, self.db.publications, self.db.ledger))
        self.add_slice(2, [[refund_record(orderId='A-2')]], page_count=2)
        seen = len(self.db.statements)
        with self.assertRaises(PlanError) as caught:
            projector.project_refunds(self.db, 2, 'acct')
        self.assertEqual(str(caught.exception), 'SLICE_INCOMPLETE')
        self.assertFalse([text for text in self.db.statements[seen:]
                          if text.startswith('DELETE FROM core.sale_refund_order_processed')])
        self.assertEqual((self.db.refunds, self.db.publications, self.db.ledger), before)

    def test_declared_row_count_mismatch_is_rejected(self):
        self.add_slice(1, [[refund_record()]], row_count=5)
        with self.assertRaises(PlanError) as caught:
            projector.project_refunds(self.db, 1, 'acct')
        self.assertEqual(str(caught.exception), 'SLICE_INCOMPLETE')
        self.assertEqual((self.db.refunds, self.db.publications, self.db.ledger), ({}, {}, {}))

    def test_duplicate_lines_are_kept_at_distinct_ordinals(self):
        self.add_slice(1, [[refund_record(), refund_record()]])
        self.assertEqual(projector.project_refunds(self.db, 1, 'acct'), 2)
        self.assertEqual(sorted(key[3] for key in self.db.refunds), [1, 2])
        rows = list(self.db.refunds.values())
        fields = ('order_id', 'price', 'currency', 'base_amount', 'market_amount', 'settlement_day')
        self.assertEqual([{field: row[field] for field in fields} for row in rows],
                         [{field: rows[0][field] for field in fields}] * 2)

    def test_valid_empty_slice_clears_the_scope_and_publishes(self):
        self.add_slice(1, [[refund_record()]])
        projector.project_refunds(self.db, 1, 'acct')
        self.add_slice(2, [[]])
        self.assertEqual(projector.project_refunds(self.db, 2, 'acct'), 0)
        self.assertEqual(self.db.refunds, {})
        publication = self.db.publications[('api_023', 'acct', 's-1')]
        self.assertEqual((publication['batch_id'], publication['row_count'],
                          publication['page_count']), (2, 0, 1))
        self.assertEqual(self.db.ledger[('api_023', 'acct', 2)]['refund_count'], 0)
        # Upstream ERP sends {"rows": null, "total": 0} on zero-refund days (same rule as raw_plan.records).
        self.db.add_batch(3, 'api_023', date(2025, 3, 6), page_count=1, row_count=0)
        self.db.add_page(3, 1, {'data': {'page': 1, 'rows': None, 'total': 0}}, dataset='api_023')
        self.db.set_pointer(3, 's-1')
        self.assertEqual(projector.project_refunds(self.db, 3, 'acct'), 0)
        self.assertEqual(self.db.publications[('api_023', 'acct', 's-1')]['batch_id'], 3)
        self.db.add_batch(4, 'api_023', date(2025, 3, 7), page_count=1, row_count=2)
        self.db.add_page(4, 1, {'data': {'page': 1, 'rows': None, 'total': 2}}, dataset='api_023')
        self.db.set_pointer(4, 's-1')
        with self.assertRaises(PlanError) as caught:
            projector.project_refunds(self.db, 4, 'acct')
        self.assertEqual(str(caught.exception), 'SLICE_ROWS_NOT_ARRAY')

    def test_neighbouring_accounts_and_scopes_are_untouched(self):
        self.add_slice(1, [[refund_record()]])
        projector.project_refunds(self.db, 1, 'acct')
        original = dict(self.db.refunds[('acct', 's-1', 1, 1)])
        self.db.refunds[('other', 's-1', 1, 1)] = dict(original)
        self.db.refunds[('acct', 's-2', 1, 1)] = dict(original)
        self.add_slice(2, [[refund_record(orderId='A-2')]])
        projector.project_refunds(self.db, 2, 'acct')
        self.assertIn(('other', 's-1', 1, 1), self.db.refunds)
        self.assertIn(('acct', 's-2', 1, 1), self.db.refunds)
        self.assertEqual(self.db.refunds[('acct', 's-1', 1, 1)]['order_id'], 'A-2')

    def test_insertion_failure_rolls_back_slice_publication_and_ledger(self):
        self.add_slice(1, [[refund_record()]])
        projector.project_refunds(self.db, 1, 'acct')
        before = copy.deepcopy((self.db.refunds, self.db.publications, self.db.ledger))
        self.db.fail_refunds = True
        self.add_slice(2, [[refund_record(orderId='A-2')]])
        with self.assertRaises(RuntimeError):
            projector.project_refunds(self.db, 2, 'acct')
        self.assertEqual((self.db.refunds, self.db.publications, self.db.ledger), before)


if __name__ == '__main__':
    unittest.main()
