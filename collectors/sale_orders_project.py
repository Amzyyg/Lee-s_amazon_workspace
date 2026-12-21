"""Project published sale order (api_020) and refund (api_023) raw pages into the processed core tables.

Order mode (api_020): the collector leaves one raw.entity_head per order, naming the exact page that carries
its record, and only that record is read. Every published head is projected, including heads whose batch is no
longer the current batch, and a head that moves to a newer batch updates its own rows in place. The header and
its item rows are replaced inside one transaction, so a reduced itemVos list cannot leave stale children.

Refund mode (api_023): the current published slice of a scope replaces the previous processed slice of that
scope inside one transaction. A valid but empty slice clears the scope; a slice whose stored pages do not cover
its published page count and declared row count leaves the last good processed slice untouched.

The publication row is written in the same transaction as the rows it describes, so a failed projection never
publishes metadata. Nothing here collects business data, requests the ERP or runs DDL, the module never deletes
raw pages or core rows of another module, and buyer personal fields have no column and no allowlist entry.
"""
import argparse
import json
import os
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from contracts import integer, number, text
from raw_plan import PlanError, get

ORDER_DATASET = 'api_020'
ORDER_PAGE = 'api_020_order_page'
REFUND_DATASET = 'api_023'
REFUND_PAGE = 'api_023_refundorder_page'
IDENTITY = ('source_account', 'scope_base', 'entity_key')
TUNNEL_PORT = 16993
PROGRESS_FILE = 'sale_orders_progress.json'
REQUIRED_OBJECTS = ('core.sale_order_processed', 'core.sale_order_item_processed',
                    'core.sale_refund_order_processed', 'core.sale_order_projected_batch',
                    'core.sale_order_publication')

# Buyer name, email, id, recipient name, phone and street lines have no entry here, and neither does the buyer
# gift message or the internal memo, so none of them can reach core. The administrative area and postal code
# are kept: they carry no name, phone or street address.
ORDER_TEXT = (
    ('id', 'id'), ('order_id', 'orderId'), ('seller_order_id', 'sellerOrderId'), ('market_id', 'marketId'),
    ('sales_channel', 'salesChannel'), ('purchase_date', 'purchaseDate'),
    ('last_update_date', 'lastUpdateDate'), ('update_date', 'updateDate'), ('time_zone', 'timeZone'),
    ('order_type', 'orderType'), ('fulfillment', 'fulfillment'), ('payment_method', 'paymentMethod'),
    ('replaced_order_id', 'replacedOrderId'), ('request_review_status', 'requestReviewStatus'),
    ('currency_code', 'currencyCode'), ('carrier', 'carrier'), ('ship_service_level', 'shipServicelevel'),
    ('shipment_level', 'shipmentLevel'), ('shipment_warehouse', 'shipmentWarehouse'),
    ('shipments_method', 'shipmentsMethod'), ('shipments_method_name', 'shipmentsMethodName'),
    ('ship_currency', 'shipCurrency'), ('earliest_ship', 'earliestShip'), ('last_ship', 'lastShip'),
    ('earliest_delivery', 'earliestDelivery'), ('last_delivery', 'lastDelivery'),
    ('buyer_tax_classifications', 'buyerTaxClassifications'), ('address_country_code', 'addressCountrycode'),
    ('address_state_or_region', 'addressStateorregion'), ('address_city', 'addressCity'),
    ('address_county', 'addressCounty'), ('address_postal_code', 'addressPostalcode'))
ORDER_INTEGERS = (('order_status', 'orderStatus'), ('b2b', 'b2b'), ('tbyb_order', 'tbybOrder'),
                  ('rating', 'rating'), ('refund', 'refund'), ('returns', 'returns'),
                  ('shipment_warehouse_id', 'shipmentWarehouseId'), ('ship_number', 'shipNumber'),
                  ('vat', 'vat'), ('server_id', 'serverId'))
ORDER_FLAGS = (('bogus_flag', 'bogusFlag'), ('evaluation', 'evaluation'), ('vat_permission', 'vatPermission'))
ORDER_NUMBERS = (('order_total', 'orderTotal'), ('ship_price', 'shipPrice'))

ITEM_TEXT = (
    ('id', 'id'), ('fid', 'fid'), ('item_id', 'itemId'), ('asin', 'asin'), ('asin_url', 'asinUrl'),
    ('seller_sku', 'sellerSku'), ('sku', 'sku'), ('spu', 'spu'), ('spu_name', 'spuName'),
    ('product_name', 'productName'), ('listing_title', 'listingTitle'), ('listing_level', 'listingLevel'),
    ('small_image_url', 'smallImageUrl'), ('promotion_id', 'promotionId'),
    ('selling_manager_id', 'sellingManagerId'),
    ('selling_manager_name', 'sellingManagerName'), ('buyer_cancel_reason', 'buyerCancelReason'))
ITEM_INTEGERS = (('quantity_ordered', 'quantityOrdered'), ('quantity_shipped', 'quantityShipped'))
ITEM_FLAGS = (('buyer_requested_cancel', 'buyerRequestedCancel'),)
ITEM_NUMBERS = (('selling_price', 'sellingPrice'), ('item_price', 'itemPrice'), ('item_tax', 'itemTax'),
                ('shipping_price', 'shippingPrice'), ('shipping_tax', 'shippingTax'),
                ('shipping_discount', 'shippingDiscount'), ('promotion_discount', 'promotionDiscount'),
                ('gift_wrap_price', 'giftWrapPrice'), ('gift_wrap_tax', 'giftWrapTax'),
                ('refund_fee', 'refundFee'), ('product_cost', 'productCost'),
                ('product_shipping_cost', 'productShippingCost'),
                ('product_arrive_cost', 'productArriveCost'), ('product_vat', 'productVat'))
# Each cost keeps the source number above and the nested currencyAmount/currencyCode of the same field apart.
COST_SOURCES = (('product_cost', 'productCost'), ('product_shipping_cost', 'productShippingCost'),
                ('product_arrive_cost', 'productArriveCost'), ('product_vat', 'productVat'))
PROMOTION_FIELDS = (('itemId', 'itemId'), ('promotionId', 'promotionId'),
                    ('promotionType', 'promotionType'))

REFUND_TEXT = (('order_id', 'orderId'), ('market_id', 'marketId'), ('msku', 'msku'),
               ('type_detail', 'typeDetail'), ('currency', 'currency'),
               ('purchase_date', 'purchaseDate'), ('settlement_time', 'settlementTime'),
               ('settlement_time_market', 'settlementTimeMarket'))
REFUND_NUMBERS = (('price', 'price'),)

ORDER_COLUMNS = (IDENTITY + ('batch_id', 'batch_business_date', 'page_no', 'raw_path')
                 + tuple(column for column, _ in ORDER_TEXT)
                 + tuple(column for column, _ in ORDER_INTEGERS)
                 + tuple(column for column, _ in ORDER_FLAGS)
                 + tuple(column for column, _ in ORDER_NUMBERS)
                 + ('order_total_amount', 'order_total_currency', 'purchase_day', 'last_update_day',
                    'item_count'))
ITEM_COLUMNS = (IDENTITY + ('item_ordinal', 'batch_id', 'page_no', 'raw_path', 'order_id', 'market_id',
                            'currency_code', 'order_status', 'purchase_day', 'last_update_day')
                + tuple(column for column, _ in ITEM_TEXT)
                + tuple(column for column, _ in ITEM_INTEGERS)
                + tuple(column for column, _ in ITEM_FLAGS)
                + tuple(column for column, _ in ITEM_NUMBERS)
                + tuple(column + suffix for column, _ in COST_SOURCES for suffix in ('_amount', '_currency'))
                + ('sale_order_promotions',))
REFUND_COLUMNS = (('source_account', 'scope_key', 'page_no', 'ordinal', 'batch_id', 'batch_business_date',
                   'raw_path')
                  + tuple(column for column, _ in REFUND_TEXT)
                  + tuple(column for column, _ in REFUND_NUMBERS)
                  + ('base_amount', 'base_currency', 'market_amount', 'market_currency',
                     'purchase_day', 'settlement_day', 'settlement_market_day'))

# Candidates are published batches some order head actually points at (so an order whose batch is no longer the
# current batch is still projected) plus the current slice of the refund dataset. A batch already in the ledger
# is never read again.
CANDIDATE_SELECT = (
    'SELECT c.dataset, c.batch_id FROM ('
    'SELECT DISTINCT h.dataset, h.batch_id FROM raw.entity_head h '
    'JOIN raw.collection_batch b ON b.batch_id = h.batch_id AND b.dataset = h.dataset '
    "WHERE h.dataset = %s AND b.source_account = %s AND b.status = 'published' "
    'UNION '
    'SELECT DISTINCT cur.dataset, cur.batch_id FROM raw.current_batch cur '
    'JOIN raw.collection_batch b ON b.batch_id = cur.batch_id AND b.dataset = cur.dataset '
    "WHERE cur.dataset = %s AND b.source_account = %s AND b.status = 'published'"
    ') c LEFT JOIN core.sale_order_projected_batch p '
    'ON p.dataset = c.dataset AND p.batch_id = c.batch_id '
    'WHERE p.batch_id IS NULL ')
CANDIDATE_SQL = CANDIDATE_SELECT + 'AND c.batch_id > %s ORDER BY c.batch_id LIMIT %s'
WRAP_SQL = CANDIDATE_SELECT + 'AND c.batch_id <= %s ORDER BY c.batch_id LIMIT %s'
PENDING_SQL = 'SELECT count(*) FROM (' + CANDIDATE_SELECT + ') pending'


def placeholders(columns):
    return sql.SQL(',').join(sql.Placeholder() for _ in columns)


def assignments(columns, key):
    return sql.SQL(',').join(sql.SQL('{}=EXCLUDED.{}').format(sql.Identifier(column), sql.Identifier(column))
                             for column in columns if column not in key)


def insert_statement(table, columns):
    return sql.SQL('INSERT INTO core.{} ({}) VALUES ({})').format(
        sql.Identifier(table), sql.SQL(',').join(map(sql.Identifier, columns)), placeholders(columns))


# An order row belongs to the newest batch that reported it: an older business day or, within one business day,
# a lower batch id never overwrites it, so a late backfill pass cannot roll an order back to an older state.
ORDER_INSERT = sql.SQL(
    'INSERT INTO core.sale_order_processed ({}) VALUES ({}) '
    'ON CONFLICT (source_account, scope_base, entity_key) DO UPDATE SET {} '
    "WHERE (COALESCE(core.sale_order_processed.batch_business_date, DATE '0001-01-01'), "
    'core.sale_order_processed.batch_id) <= '
    "(COALESCE(EXCLUDED.batch_business_date, DATE '0001-01-01'), EXCLUDED.batch_id)").format(
        sql.SQL(',').join(map(sql.Identifier, ORDER_COLUMNS)), placeholders(ORDER_COLUMNS),
        assignments(ORDER_COLUMNS, IDENTITY))
ITEM_INSERT = insert_statement('sale_order_item_processed', ITEM_COLUMNS)
REFUND_INSERT = insert_statement('sale_refund_order_processed', REFUND_COLUMNS)
# The parents whose stored row is this batch are exactly the ones this batch accepted; the children of an order
# that kept a newer state are never touched.
ACCEPTED_SQL = ('SELECT entity_key FROM core.sale_order_processed '
                'WHERE source_account = %s AND scope_base = %s AND entity_key = ANY(%s) AND batch_id = %s')
CLEAR_ITEMS_SQL = ('DELETE FROM core.sale_order_item_processed '
                   'WHERE source_account = %s AND scope_base = %s AND entity_key = ANY(%s)')
LEDGER_SQL = ('SELECT 1 FROM core.sale_order_projected_batch '
              'WHERE dataset = %s AND source_account = %s AND batch_id = %s')


def error_code(exc):
    return str(exc) if isinstance(exc, PlanError) else type(exc).__name__


def source_day(value):
    """First ISO calendar date of a stored source value; anything else stays None instead of being invented."""
    if not isinstance(value, str) or len(value) < 10:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def flag(value):
    """A source boolean stays a boolean; a missing value stays NULL instead of becoming false."""
    if value is None or isinstance(value, bool):
        return value
    raise PlanError('FLAG_NOT_BOOLEAN')


def nested(value, key):
    """One documented field of a nested amount object; a missing object stays NULL, not zero."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise PlanError('AMOUNT_NOT_OBJECT')
    return value.get(key)


def promotions(value):
    """One documented entry shape per promotion; a missing or non-array value stays NULL, not []."""
    if value is None:
        return None
    if not isinstance(value, list):
        raise PlanError('PROMOTIONS_NOT_ARRAY')
    entries = []
    for entry in value:
        if not isinstance(entry, dict):
            raise PlanError('PROMOTION_NOT_OBJECT')
        entries.append({target: text(entry.get(source)) for target, source in PROMOTION_FIELDS})
    return Jsonb(entries)


def entity_record(record, entity_key):
    if not isinstance(record, dict):
        raise PlanError('HEAD_RECORD_MISSING')
    # raw_collect stores the JSON tuple [marketId, id], not the bare id.
    if json.loads(entity_key) != [record.get('marketId'), record.get('id')]:
        raise PlanError('HEAD_IDENTITY_MISMATCH')
    return record


def item_rows(entries, header, entity_key, scope, path):
    """One based item ordinals from itemVos; a missing, NULL or empty array leaves the order without items."""
    if entries is None:
        return []
    if not isinstance(entries, list):
        raise PlanError('ITEMS_NOT_ARRAY')
    rows = []
    for ordinal, entry in enumerate(entries, start=1):
        if not isinstance(entry, dict):
            raise PlanError('ITEM_NOT_OBJECT')
        row = {'source_account': header['source_account'], 'scope_base': scope, 'entity_key': entity_key,
               'item_ordinal': ordinal, 'batch_id': header['batch_id'], 'page_no': header['page_no'],
               'raw_path': path + ['itemVos', str(ordinal - 1)], 'order_id': header['order_id'],
               'market_id': header['market_id'], 'currency_code': header['currency_code'],
               'order_status': header['order_status'], 'purchase_day': header['purchase_day'],
               'last_update_day': header['last_update_day']}
        row.update({column: text(entry.get(source)) for column, source in ITEM_TEXT})
        row.update({column: integer(entry.get(source)) for column, source in ITEM_INTEGERS})
        row.update({column: flag(entry.get(source)) for column, source in ITEM_FLAGS})
        row.update({column: number(entry.get(source)) for column, source in ITEM_NUMBERS})
        for column, source in COST_SOURCES:
            amount = entry.get(source + 'Amount')
            row[column + '_amount'] = number(nested(amount, 'currencyAmount'))
            row[column + '_currency'] = text(nested(amount, 'currencyCode'))
        row['sale_order_promotions'] = promotions(entry.get('saleOrderPromotionVOS'))
        rows.append([row[column] for column in ITEM_COLUMNS])
    return rows


def order_rows(record, entity_key, batch, business_date, page_no, account, scope, path):
    values = entity_record(record, entity_key)
    header = {'source_account': account, 'scope_base': scope, 'entity_key': entity_key, 'batch_id': batch,
              'batch_business_date': business_date, 'page_no': page_no, 'raw_path': path}
    header.update({column: text(values.get(source)) for column, source in ORDER_TEXT})
    header.update({column: integer(values.get(source)) for column, source in ORDER_INTEGERS})
    header.update({column: flag(values.get(source)) for column, source in ORDER_FLAGS})
    header.update({column: number(values.get(source)) for column, source in ORDER_NUMBERS})
    header['order_total_amount'] = number(nested(values.get('orderTotalAmount'), 'currencyAmount'))
    header['order_total_currency'] = text(nested(values.get('orderTotalAmount'), 'currencyCode'))
    header['purchase_day'] = source_day(values.get('purchaseDate'))
    header['last_update_day'] = source_day(values.get('lastUpdateDate'))
    items = item_rows(values.get('itemVos'), header, entity_key, scope, path)
    header['item_count'] = len(items)
    return [header[column] for column in ORDER_COLUMNS], items


def refund_row(record, batch, business_date, page_no, ordinal, account, scope, path):
    if not isinstance(record, dict):
        raise PlanError('SLICE_ROW_NOT_OBJECT')
    row = {'source_account': account, 'scope_key': scope, 'page_no': page_no, 'ordinal': ordinal,
           'batch_id': batch, 'batch_business_date': business_date, 'raw_path': path}
    row.update({column: text(record.get(source)) for column, source in REFUND_TEXT})
    row.update({column: number(record.get(source)) for column, source in REFUND_NUMBERS})
    row['base_amount'] = number(nested(record.get('baseAmount'), 'currencyAmount'))
    row['base_currency'] = text(nested(record.get('baseAmount'), 'currencyCode'))
    row['market_amount'] = number(nested(record.get('marketAmount'), 'currencyAmount'))
    row['market_currency'] = text(nested(record.get('marketAmount'), 'currencyCode'))
    row['purchase_day'] = source_day(record.get('purchaseDate'))
    row['settlement_day'] = source_day(record.get('settlementTime'))
    row['settlement_market_day'] = source_day(record.get('settlementTimeMarket'))
    return [row[column] for column in REFUND_COLUMNS]


def record_batch(conn, dataset, batch, account, orders, items, refunds, warnings):
    conn.execute('INSERT INTO core.sale_order_projected_batch '
                 '(dataset, source_account, batch_id, order_count, item_count, refund_count, warnings) '
                 'VALUES (%s, %s, %s, %s, %s, %s, %s) '
                 'ON CONFLICT (dataset, source_account, batch_id) DO NOTHING',
                 (dataset, account, batch, orders, items, refunds, sorted(warnings)))


def publish_orders(conn, batch, warnings):
    """Publish every scope this batch touched, counting the whole scope rather than only the new rows.

    An order dataset is an entity dataset and has no per-scope publication pointer, so the newest raw batch of
    the scope stands in for it. A backfill can publish a higher batch id for an older business day, so the batch
    id, business date and publication time are taken from one winning batch as a tuple instead of taking the
    maximum of each column separately; the winner and the existing row are then compared as the same tuple, so
    the published pointer only advances as a whole and never pairs a batch id with another batch's day or time.
    """
    conn.execute(
        'WITH touched AS (SELECT DISTINCT source_account, scope_base FROM core.sale_order_processed '
        'WHERE batch_id = %s), '
        'winner AS (SELECT DISTINCT ON (f.source_account, f.scope_base) f.source_account, f.scope_base, '
        'f.batch_id, f.batch_business_date, b.finished_at '
        'FROM core.sale_order_processed f JOIN touched t USING (source_account, scope_base) '
        'JOIN raw.collection_batch b ON b.batch_id = f.batch_id '
        'ORDER BY f.source_account, f.scope_base, f.batch_business_date DESC NULLS LAST, f.batch_id DESC), '
        'totals AS (SELECT f.source_account, f.scope_base, count(*) AS row_count, '
        'coalesce(sum(f.item_count), 0)::bigint AS item_count '
        'FROM core.sale_order_processed f JOIN touched t USING (source_account, scope_base) '
        'GROUP BY f.source_account, f.scope_base), '
        'candidate AS (SELECT %s::text AS dataset, w.source_account, w.scope_base, w.batch_id, '
        'w.batch_business_date, w.finished_at AS published_at, %s::text[] AS warnings, t.row_count, '
        't.item_count FROM winner w JOIN totals t USING (source_account, scope_base)), '
        'resolved AS (SELECT c.dataset, c.source_account, c.scope_base AS scope_key, '
        'CASE WHEN g.advance THEN c.batch_id ELSE p.batch_id END AS batch_id, '
        'CASE WHEN g.advance THEN c.batch_business_date ELSE p.batch_business_date END '
        'AS batch_business_date, '
        'CASE WHEN g.advance THEN c.published_at ELSE p.published_at END AS published_at, '
        'now() AS processed_at, NULL::integer AS page_count, c.row_count, c.item_count, c.warnings '
        'FROM candidate c '
        'LEFT JOIN core.sale_order_publication p ON p.dataset = c.dataset '
        'AND p.source_account = c.source_account AND p.scope_key = c.scope_base '
        'CROSS JOIN LATERAL (SELECT p.batch_id IS NULL '
        "OR (COALESCE(p.batch_business_date, DATE '0001-01-01'), p.batch_id) "
        "<= (COALESCE(c.batch_business_date, DATE '0001-01-01'), c.batch_id) AS advance) g) "
        'INSERT INTO core.sale_order_publication '
        '(dataset, source_account, scope_key, batch_id, batch_business_date, published_at, processed_at, '
        'page_count, row_count, item_count, warnings) '
        'SELECT dataset, source_account, scope_key, batch_id, batch_business_date, published_at, '
        'processed_at, page_count, row_count, item_count, warnings FROM resolved '
        'ON CONFLICT (dataset, source_account, scope_key) DO UPDATE SET '
        'batch_id = EXCLUDED.batch_id, '
        'batch_business_date = EXCLUDED.batch_business_date, '
        'published_at = EXCLUDED.published_at, '
        'processed_at = EXCLUDED.processed_at, '
        'page_count = EXCLUDED.page_count, row_count = EXCLUDED.row_count, '
        'item_count = EXCLUDED.item_count, warnings = EXCLUDED.warnings',
        (batch, ORDER_DATASET, sorted(warnings)))


def project_orders(conn, batch, account):
    """Project the order records one published batch addresses; a batch already in the ledger is not re-read."""
    with conn.transaction():
        published = conn.execute(
            'SELECT business_date FROM raw.collection_batch WHERE batch_id = %s AND dataset = %s '
            "AND source_account = %s AND status = 'published' FOR SHARE",
            (batch, ORDER_DATASET, account)).fetchone()
        if not published:
            return None
        business_date = published[0]
        if conn.execute(LEDGER_SQL, (ORDER_DATASET, account, batch)).fetchone():
            return None
        heads = conn.execute(
            'SELECT page_no, scope_base, entity_key, record_path FROM raw.entity_head '
            'WHERE dataset = %s AND batch_id = %s AND source_account = %s '
            'ORDER BY page_no, entity_key FOR SHARE',
            (ORDER_DATASET, batch, account)).fetchall()
        warnings = set()
        if not heads:
            warnings.add('NO_ENTITY_HEAD')
        by_page = {}
        for page_no, scope, entity_key, record_path in heads:
            by_page.setdefault(page_no, []).append((scope, entity_key, list(record_path)))
        written = item_written = 0
        seen = set()
        with conn.cursor(name='sale_order_entity_pages') as pages:
            pages.itersize = 1
            pages.execute(sql.SQL('SELECT page_no, payload::text FROM raw.{} WHERE batch_id = %s ORDER BY page_no')
                          .format(sql.Identifier(ORDER_PAGE)), (batch,))
            for page_no, payload_json in pages:
                targets = by_page.get(page_no)
                if not targets:
                    continue
                seen.add(page_no)
                payload = json.loads(payload_json, parse_float=Decimal)
                headers = []
                children = {}
                for scope, entity_key, path in targets:
                    header, rows = order_rows(get(payload, path), entity_key, batch, business_date,
                                              page_no, account, scope, path)
                    headers.append(header)
                    children[(scope, entity_key)] = rows
                with conn.cursor() as writer:
                    writer.executemany(ORDER_INSERT, headers)
                # Only the parents this batch accepted lose their old item rows: an order that kept a newer
                # state still belongs to that newer batch, whose items a late backfill must not delete.
                for scope in {scope for scope, _ in children}:
                    keys = [key for (row_scope, key) in children if row_scope == scope]
                    accepted = [row[0] for row in conn.execute(ACCEPTED_SQL, (account, scope, keys, batch))]
                    if not accepted:
                        continue
                    conn.execute(CLEAR_ITEMS_SQL, (account, scope, accepted))
                    child_rows = [values for key in accepted for values in children[(scope, key)]]
                    written += len(accepted)
                    item_written += len(child_rows)
                    if child_rows:
                        with conn.cursor() as child_writer:
                            child_writer.executemany(ITEM_INSERT, child_rows)
        if set(by_page) - seen:
            # A head that names a page this batch does not carry is a raw defect, not an order without items.
            raise PlanError('HEAD_PAGE_MISSING')
        publish_orders(conn, batch, warnings)
        record_batch(conn, ORDER_DATASET, batch, account, written, item_written, 0, warnings)
    return written


def project_refunds(conn, batch, account):
    """Replace the processed refund slice of one scope with the current published slice, or leave it untouched."""
    with conn.transaction():
        # The scope and its publication time come from the current pointer, which is locked while its pages are
        # read. raw.collection_batch has no published_at column: finished_at is collection completion and is not
        # substituted for publication time.
        current = conn.execute(
            'SELECT scope_key, published_at FROM raw.current_batch WHERE batch_id = %s AND dataset = %s '
            'AND source_account = %s FOR SHARE', (batch, REFUND_DATASET, account)).fetchone()
        if not current:
            return None
        scope, published_at = current
        if conn.execute(LEDGER_SQL, (REFUND_DATASET, account, batch)).fetchone():
            return None
        published = conn.execute(
            'SELECT page_count, row_count, business_date FROM raw.collection_batch WHERE batch_id = %s '
            "AND dataset = %s AND source_account = %s AND status = 'published'",
            (batch, REFUND_DATASET, account)).fetchone()
        if not published:
            return None
        page_count, declared_rows, business_date = published
        previous = conn.execute(
            'SELECT batch_id FROM core.sale_order_publication WHERE dataset = %s AND source_account = %s '
            'AND scope_key = %s FOR UPDATE', (REFUND_DATASET, account, scope)).fetchone()
        if previous and previous[0] >= batch:
            # A newer slice of this scope is already published; an older pass never overwrites it.
            return None
        # The whole slice is read and validated before anything is deleted, so an unreadable page can never
        # empty a scope that already had a good processed slice.
        rows = []
        fetched = set()
        with conn.cursor(name='sale_order_refund_pages') as pages:
            pages.itersize = 1
            pages.execute(sql.SQL('SELECT page_no, payload::text FROM raw.{} WHERE batch_id = %s ORDER BY page_no')
                          .format(sql.Identifier(REFUND_PAGE)), (batch,))
            for page_no, payload_json in pages:
                fetched.add(page_no)
                payload = json.loads(payload_json, parse_float=Decimal)
                data = payload.get('data') if isinstance(payload, dict) else None
                records = data.get('rows') if isinstance(data, dict) else None
                if records is None and isinstance(data, dict) and data.get('total') == 0:
                    records = []
                if not isinstance(records, list):
                    raise PlanError('SLICE_ROWS_NOT_ARRAY')
                for ordinal, record in enumerate(records, start=1):
                    rows.append(refund_row(record, batch, business_date, page_no, ordinal, account, scope,
                                           ['data', 'rows', str(ordinal - 1)]))
        # A zero-row slice is a fetched page whose row array is empty. A batch whose stored pages do not cover
        # its published page_count, or whose rows do not add up to the declared row count, is incomplete, and
        # clearing the scope on it would present a missing page as an empty but valid slice.
        if page_count < 1 or fetched != set(range(1, page_count + 1)) or len(rows) != declared_rows:
            raise PlanError('SLICE_INCOMPLETE')
        conn.execute('DELETE FROM core.sale_refund_order_processed '
                     'WHERE source_account = %s AND scope_key = %s', (account, scope))
        if rows:
            with conn.cursor() as writer:
                writer.executemany(REFUND_INSERT, rows)
        conn.execute(
            'INSERT INTO core.sale_order_publication '
            '(dataset, source_account, scope_key, batch_id, batch_business_date, published_at, processed_at, '
            'page_count, row_count, item_count, warnings) '
            'VALUES (%s, %s, %s, %s, %s, %s, now(), %s, %s, 0, %s) '
            'ON CONFLICT (dataset, source_account, scope_key) DO UPDATE SET batch_id = EXCLUDED.batch_id, '
            'batch_business_date = EXCLUDED.batch_business_date, published_at = EXCLUDED.published_at, '
            'processed_at = EXCLUDED.processed_at, page_count = EXCLUDED.page_count, '
            'row_count = EXCLUDED.row_count, item_count = EXCLUDED.item_count, warnings = EXCLUDED.warnings',
            (REFUND_DATASET, account, scope, batch, business_date, published_at, page_count, len(rows), []))
        record_batch(conn, REFUND_DATASET, batch, account, 0, 0, len(rows), [])
    return len(rows)


def schema_ready(conn):
    for name in REQUIRED_OBJECTS:
        if conn.execute('SELECT to_regclass(%s)', (name,)).fetchone()[0] is None:
            return False
    return True


def run(conn, account, cap, log=lambda event: None):
    """One finite pass over unprojected order and refund batches of this source account."""
    # Imported here because the shared driver (ordered window, wrap, cursor) must stay the single
    # implementation of the pass semantics, and reporting_project imports simplejson at module scope, which
    # the Windows 3.12 verification interpreter does not have.
    from reporting_project import attempt_limit, load_cursor, next_cursor, pass_window, run_pass, save_cursor

    if not schema_ready(conn):
        log({'module': 'sale_orders', 'status': 'skipped', 'error': 'SALE_ORDERS_SCHEMA_NOT_READY'})
        return {'status': 'sale_orders_skipped', 'error': 'SALE_ORDERS_SCHEMA_NOT_READY',
                'processed': 0, 'skipped': 0, 'failed': 0, 'attempts': 0, 'pending_before': 0,
                'capped': False, 'batch_cap': cap, 'cursor': 0, 'cursor_next': 0, 'erp_requests': 0}
    progress = Path(__file__).resolve().parent / PROGRESS_FILE
    cursor = load_cursor(progress)
    limit = attempt_limit(cap)
    scope = (ORDER_DATASET, account, REFUND_DATASET, account)
    after = conn.execute(CANDIDATE_SQL, (*scope, cursor, limit)).fetchall()
    wrap = conn.execute(WRAP_SQL, (*scope, cursor, limit)).fetchall() if len(after) < limit else []
    candidates = [(dataset, batch, None) for dataset, batch in pass_window(after, wrap, limit)]
    pending = conn.execute(PENDING_SQL, scope).fetchone()[0]

    def project(candidate):
        dataset, batch, _ = candidate
        if dataset == REFUND_DATASET:
            return project_refunds(conn, batch, account)
        return project_orders(conn, batch, account)

    summary = run_pass(candidates, project, cap, log=log)
    following = next_cursor(summary, cursor)
    if summary['attempts']:
        save_cursor(progress, following)
    return {'status': 'sale_orders_complete', 'processed': summary['processed'],
            'failed': summary['failed'], 'skipped': summary['skipped'], 'attempts': summary['attempts'],
            'batch_cap': cap, 'capped': pending > summary['attempts'], 'pending_before': pending,
            'cursor': cursor, 'cursor_next': following, 'erp_requests': 0}


def main(argv=None):
    """Manual bootstrap and scheduled entry; one run makes at most --max-passes finite passes."""
    parser = argparse.ArgumentParser(
        prog='sale_orders_project.py',
        description='Project published sale order and refund raw pages. No ERP request.')
    parser.add_argument('--config', help='path to reporting_runtime.json (default: next to this script)')
    parser.add_argument('--batch-cap', type=int,
                        help='projected batches per pass (default: batch_cap of reporting_runtime.json)')
    parser.add_argument('--max-passes', type=int, default=1, help='finite passes in this run (default: 1)')
    arguments = parser.parse_args(argv)
    os.umask(0o077)
    if arguments.max_passes < 1:
        raise PlanError('INVALID_MAX_PASSES')
    from reporting_project import resolve_authorization
    from tunnel import postgres_tunnel

    runtime = resolve_authorization(arguments.config)
    cap = runtime['batch_cap'] if arguments.batch_cap is None else arguments.batch_cap
    if cap < 1:
        raise PlanError('INVALID_BATCH_CAP')
    config_path = runtime['config_path']
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=TUNNEL_PORT), \
            psycopg.connect(**{**config['postgres'], 'port': TUNNEL_PORT}, autocommit=True) as conn:
        if not conn.execute("SELECT pg_try_advisory_lock(hashtextextended('yfn-sale-orders-project', 0))"
                            ).fetchone()[0]:
            raise PlanError('PROJECTION_ALREADY_RUNNING')
        log = lambda event: print(json.dumps(event))
        totals = {'processed': 0, 'skipped': 0, 'failed': 0, 'attempts': 0}
        summary = None
        passes = 0
        # A pass is finite by batch_cap; the remaining passes drain a backlog without waiting for the next slot.
        for _ in range(arguments.max_passes):
            summary = run(conn, config['source_account'], cap, log=log)
            passes += 1
            for key in totals:
                totals[key] += summary[key]
            if not summary['pending_before'] or not summary['attempts']:
                break
        print(json.dumps({'status': summary['status'], 'processed': totals['processed'],
                          'failed': totals['failed'], 'skipped': totals['skipped'],
                          'attempts': totals['attempts'], 'passes': passes, 'batch_cap': cap,
                          'capped': summary['capped'], 'pending_before': summary['pending_before'],
                          'cursor_next': summary['cursor_next'], 'erp_requests': 0}))
        return 1 if totals['failed'] else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(json.dumps({'status': 'failed', 'error': error_code(exc)}))
        sys.exit(1)
