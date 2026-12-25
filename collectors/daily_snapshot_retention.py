"""Keep a daily copy of published inventory and buyer voice batches."""
import json
import sys
from contextlib import closing

import psycopg
import simplejson
from psycopg import sql

from product_reviews_project import VOC_FIELDS, VOC_NUMBERS, json_value, nested, number, source_day, text
from raw_plan import get, records


CONNECT_TIMEOUT_SECONDS = 10
LOCK_TIMEOUT_SECONDS = 5
STATEMENT_TIMEOUT_SECONDS = 60
PAGE_TABLES = {
    'api_107': 'api_107_inventory_page',
    'api_057': 'api_057_customervoice_page',
}
COMMON_COLUMNS = ('batch_id', 'page_no', 'ordinal', 'published_at', 'snapshot_day', 'source_account', 'scope_key')
INVENTORY_TEXT = (
    ('sku', 'sku'), ('msku', 'msku'), ('asin', 'asin'), ('fnsku', 'fnsku'),
    ('product_id', 'productId'), ('warehouse_id', 'warehouseId'),
    ('warehouse_type', 'warehouseType'), ('unit', 'unit'),
)
DOMESTIC_NUMBERS = (
    ('available_quantity', 'availableQuantity'), ('inbound_quantity', 'inboundQuantity'),
    ('reserved_quantity', 'reservedQuantity'), ('reserved_fc_transfer', 'reservedFCTransfer'),
    ('erp_inbound_working', 'erpInboundWorking'), ('erp_inbound_wait_shipped', 'erpInboundWaitShipped'),
    ('inventory_quantity', 'inventoryQuantity'), ('defective_quantity', 'defectiveQuantity'),
)
FBA_NUMBERS = (
    ('available', 'availableQuantity'), ('inbound', 'inboundQuantity'),
    ('reserved', 'reservedQuantity'), ('fc_transfer', 'reservedFCTransfer'),
    ('erp_awaiting_out', 'erpInboundWorking'), ('erp_awaiting_shipment', 'erpInboundWaitShipped'),
    ('on_hand', 'inventoryQuantity'), ('unsellable', 'defectiveQuantity'),
    ('age_0_30', 'inventoryAge0to1Month'), ('age_31_60', 'inventoryAge1to2Month'),
    ('age_61_90', 'inventoryAge2to3Month'), ('age_91_180', 'inventoryAge3to6Month'),
)
FBA_STAGES = (
    ('erp_inbound_shipped', 'erpInboundShipped'), ('erp_inbound_receiving', 'erpInboundReceiving'),
    ('fc_processing', 'reservedFCProcessing'), ('customer_orders', 'reservedCustomerOrders'),
    ('good_available', 'goodAvailableQuantity'),
)
INVENTORY_ROWS = (
    ' FROM raw.api_107_inventory_page p '
    """CROSS JOIN LATERAL (SELECT p.payload #> '{data,rows}' AS items) AS page
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE
            WHEN (page.items IS NULL OR page.items = 'null'::jsonb)
                AND p.payload #> '{data,total}' = '0'::jsonb
                AND p.payload #>> '{data,total}' = '0' THEN '[]'::jsonb
            WHEN jsonb_path_exists(page.items, '$[*] ? (@.type() != "object")') THEN 'null'::jsonb
            ELSE COALESCE(page.items, 'null'::jsonb)
        END
    ) WITH ORDINALITY AS r(value, ordinality) """
    "WHERE p.batch_id = %s AND p.dataset = 'api_107' AND (%s OR r.value->>'warehouseType' = 'FBA')"
)
VOC_RECORDS = {'record_path': 'data.rows', 'total_path': None, 'response_kind': 'array'}
RETAINED_VOC_FIELDS = tuple(
    (column, field) for column, field in VOC_FIELDS
    if column in ('id', 'sku', 'asin', 'msku', 'fnsku', 'market_id', 'market_name',
                  'pcx_health', 'last_update', 'update_time', 'most_common_return_reason_bucket')
)
VOC_COLUMNS = (COMMON_COLUMNS + tuple(column for column, _ in RETAINED_VOC_FIELDS + VOC_NUMBERS)
               + ('last_update_day', 'return_reason_buckets'))


def inventory_copy(domestic):
    country = 'warehouse_country' if domestic else 'region'
    fields = INVENTORY_TEXT + ((country, 'warehouseCountry'),)
    if domestic:
        table = 'domestic_inventory_daily'
        numbers = DOMESTIC_NUMBERS + (
            ('po_quantity', 'poQuantity'), ('purchase_quantity', 'purchaseQuantity'), ('pl_quantity', 'plQuantity'),
        )
    else:
        table = 'fba_inventory_age_daily'
        numbers = FBA_NUMBERS
    columns = COMMON_COLUMNS + tuple(column for column, _ in fields + numbers)
    values = ["p.batch_id", "p.page_no", "r.ordinality::int", "%s", "%s", "%s", "%s"]
    values.extend(f"NULLIF(r.value->>'{field}', '')" for _, field in fields)
    values.extend(f"NULLIF(r.value->>'{field}', '')::numeric" for _, field in numbers)
    if not domestic:
        columns += tuple(column for column, _ in FBA_STAGES) + ('age_over_180',)
        for _, field in FBA_STAGES:
            value = f"NULLIF(r.value->>'{field}', '')"
            values.append(f"CASE WHEN pg_input_is_valid({value}, 'numeric') THEN {value}::numeric END")
        values.append(
            "NULLIF(r.value->>'inventoryAge6to9Month', '')::numeric + "
            "NULLIF(r.value->>'inventoryAge9to12Month', '')::numeric + "
            "NULLIF(r.value->>'inventoryAge12MonthUp', '')::numeric"
        )
    target = sql.SQL('INSERT INTO {} ({}) SELECT ').format(
        sql.Identifier('core', table), sql.SQL(', ').join(map(sql.Identifier, columns)))
    return target + sql.SQL(', '.join(values) + INVENTORY_ROWS)


def buyer_voice_values(record):
    values = [text(record.get(field)) for _, field in RETAINED_VOC_FIELDS]
    values.extend(number(record.get(field)) for _, field in VOC_NUMBERS)
    values.extend((source_day(record.get('lastUpdate')),
                   json_value(nested(record.get('returnReasonBuckets'), 'returnReasonBuckets'))))
    return values


def copy_buyer_voice(conn, batch, published_at, day, account, scope):
    insert = sql.SQL('INSERT INTO core.buyer_voice_daily ({}) VALUES ({})').format(
        sql.SQL(', ').join(map(sql.Identifier, VOC_COLUMNS)),
        sql.SQL(', ').join(sql.Placeholder() for _ in VOC_COLUMNS))
    with conn.cursor(name='daily_buyer_voice_pages') as pages, conn.cursor() as writer:
        pages.itersize = 1
        pages.execute('SELECT page_no, payload::text FROM raw.api_057_customervoice_page '
                      'WHERE batch_id = %s ORDER BY page_no', (batch,))
        for page_no, payload_text in pages:
            payload = simplejson.loads(payload_text, use_decimal=True)
            total = get(payload, 'data.total')
            if get(payload, 'data.rows') is None and type(total) is int and total == 0:
                continue
            rows = records(VOC_RECORDS, payload)
            writer.executemany(insert, (
                (batch, page_no, ordinal, published_at, day, account, scope, *buyer_voice_values(row))
                for ordinal, (row, _) in enumerate(rows, start=1)
            ))


BATCH_SQL = """
    SELECT b.scope_key, b.scope->>'warehouse_scope', b.page_count, b.row_count,
           COALESCE(c.published_at, b.finished_at),
           (COALESCE(c.published_at, b.finished_at) AT TIME ZONE 'Asia/Shanghai')::date,
           (now() AT TIME ZONE 'Asia/Shanghai')::date
    FROM raw.collection_batch b
    LEFT JOIN raw.current_batch c USING (batch_id, dataset, source_account, scope_key)
    WHERE b.batch_id = %s AND b.dataset = %s AND b.source_account = %s AND b.status = 'published'
"""
DAY_MATCH = 'dataset = %s AND source_account = %s AND scope_key = %s AND snapshot_day = %s'
PUBLICATION = 'core.daily_snapshot_publication'
PRUNE_SQL = f"""
    DELETE FROM {PUBLICATION}
    WHERE dataset = %s AND source_account = %s AND scope_key = %s AND snapshot_day < %s::date - 399
      AND EXISTS (SELECT 1 FROM {PUBLICATION} WHERE {DAY_MATCH})
"""


def copy_batch(conn, dataset, account, batch):
    page_table = sql.Identifier('raw', PAGE_TABLES[dataset])
    with conn.transaction():
        metadata = conn.execute(BATCH_SQL, (batch, dataset, account)).fetchone()
        if metadata is None:
            return
        scope, warehouse_scope, page_count, row_count, published_at, day, today = metadata
        coverage = conn.execute(sql.SQL(
            'SELECT count(*), min(page_no), max(page_no) FROM {} WHERE batch_id = %s'
        ).format(page_table), (batch,)).fetchone()
        if coverage != (page_count, 1, page_count):
            return
        key = (dataset, account, scope, day)
        previous = conn.execute(
            f'SELECT published_at, batch_id FROM {PUBLICATION} WHERE {DAY_MATCH}',
            key).fetchone()
        if previous is None or previous < (published_at, batch):
            if dataset == 'api_107':
                domestic = warehouse_scope == 'domestic_transit'
                row_count = conn.execute('SELECT count(*)' + INVENTORY_ROWS, (batch, domestic)).fetchone()[0]
            conn.execute(f'DELETE FROM {PUBLICATION} WHERE {DAY_MATCH}', key)
            conn.execute(
                f'INSERT INTO {PUBLICATION} (dataset, source_account, scope_key, snapshot_day, '
                'batch_id, published_at, row_count) VALUES (%s, %s, %s, %s, %s, %s, %s)',
                (*key, batch, published_at, row_count))
            if dataset == 'api_107':
                conn.execute(inventory_copy(domestic), (published_at, day, account, scope, batch, domestic))
            else:
                copy_buyer_voice(conn, batch, published_at, day, account, scope)

        conn.execute(sql.SQL(
            'DELETE FROM {} WHERE batch_id = %s '
            'AND NOT EXISTS (SELECT 1 FROM raw.current_batch WHERE batch_id = %s)'
        ).format(page_table), (batch, batch))
        conn.execute(PRUNE_SQL, (*key[:3], today, *key[:3], today))


def retention_error(dataset, batch):
    print(json.dumps({'code': 'DAILY_SNAPSHOT_RETENTION_FAILED', 'dataset': dataset, 'batch_id': batch}), flush=True)


def retain_batch(conn, dataset, account, batch):
    try:
        copy_batch(conn, dataset, account, batch)
    except Exception:
        retention_error(dataset, batch)
        return not conn.closed and not conn.broken
    return True


def recover_pending(conn, dataset, account):
    try:
        batches = conn.execute(sql.SQL(
            'SELECT b.batch_id FROM raw.collection_batch b '
            "WHERE b.dataset = %s AND b.source_account = %s AND b.status = 'published' "
            'AND EXISTS (SELECT 1 FROM {} p WHERE p.batch_id = b.batch_id) '
            'ORDER BY b.finished_at DESC, b.batch_id DESC'
        ).format(sql.Identifier('raw', PAGE_TABLES[dataset])), (dataset, account)).fetchall()
    except Exception:
        retention_error(dataset, None)
        return
    for (batch,) in batches:
        if not retain_batch(conn, dataset, account, batch):
            break


def run_pass(postgres, dataset, account, batch, previous):
    settings = {**postgres, 'connect_timeout': CONNECT_TIMEOUT_SECONDS, 'autocommit': True}
    with closing(psycopg.connect(**settings)) as conn:
        conn.execute("SELECT set_config('lock_timeout', %s, false)", (f'{LOCK_TIMEOUT_SECONDS}s',))
        conn.execute("SELECT set_config('statement_timeout', %s, false)", (f'{STATEMENT_TIMEOUT_SECONDS}s',))
        if batch is None:
            recover_pending(conn, dataset, account)
        elif retain_batch(conn, dataset, account, batch) and previous is not None:
            retain_batch(conn, dataset, account, previous)


if __name__ == '__main__':
    run_pass(*json.load(sys.stdin.buffer))
