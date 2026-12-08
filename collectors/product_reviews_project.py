"""Project published Product Reviews raw pages into the processed core tables. Never makes an ERP request.

Entity mode (api_059 reviews, api_027 return orders): the collector leaves one raw.entity_head per source
entity, and a head names the exact page that carries its record. Every published head is projected,
including heads whose batch is no longer the current batch, and only that head record is read. A head that
moves to a newer batch updates its own processed row in place, so the whole head identity stays addressable
without re-reading an older batch.

Snapshot mode (api_057 customer voice): the current published snapshot of a scope replaces the previous
processed snapshot of that scope inside one transaction. A valid but empty snapshot clears the scope; a page
that cannot be read leaves the last good processed snapshot and its publication row untouched.

The processed publication row is written in the same transaction as the rows it describes, so a failed
projection never publishes metadata. Nothing here collects business data, requests the ERP or runs DDL, and
the module never deletes raw pages or core rows of another module.
"""
import argparse
import json
import os
import sys
from datetime import date
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb
import simplejson

from contracts import number, text
from raw_plan import PlanError, get

ENTITY_TABLES = {'api_059': 'product_review_processed', 'api_027': 'product_return_order_processed'}
ENTITY_PAGES = {'api_059': 'api_059_review_page', 'api_027': 'api_027_returnorder_page'}
SNAPSHOT_DATASET = 'api_057'
SNAPSHOT_PAGE = 'api_057_customervoice_page'
PROGRESS_FILE = 'product_reviews_progress.json'
REQUIRED_OBJECTS = ('core.product_review_processed', 'core.product_return_order_processed',
                    'core.product_voice_of_customer_processed', 'core.product_review_publication',
                    'core.product_review_projected_batch')

REVIEW_FIELDS = (
    ('id', 'id'), ('asin', 'asin'), ('review_id', 'reviewId'), ('star', 'star'),
    ('star_final', 'starFinal'), ('title', 'title'), ('content', 'content'), ('product', 'product'),
    ('market_id', 'marketId'), ('review_date', 'reviewDate'), ('update_date', 'updateDate'),
    ('create_time', 'createTime'), ('product_name', 'productName'), ('listing_title', 'listingTitle'),
    ('product_img_url', 'productImgUrl'), ('category_name', 'categoryName'),
    ('country_name', 'countryName'), ('selling_manager_name', 'sellingManagerName'),
    ('verified', 'verified'), ('exist_image', 'existImage'), ('exist_video', 'existVideo'),
    ('helpful_num', 'helpfulNum'), ('state', 'state'), ('result', 'result'),
    ('review_url', 'reviewUrl'), ('asin_url', 'asinUrl'))

RETURN_FIELDS = (
    ('id', 'id'), ('sku', 'sku'), ('spu', 'spu'), ('asin', 'asin'), ('msku', 'msku'), ('fnsku', 'fnsku'),
    ('reason', 'reason'), ('status', 'status'), ('order_id', 'orderId'), ('image_url', 'imageUrl'),
    ('market_id', 'marketId'), ('create_time', 'createTime'), ('return_date', 'returnDate'),
    ('update_time', 'updateTime'), ('disposition', 'disposition'), ('product_name', 'productName'),
    ('category_name', 'categoryName'), ('listing_title', 'listingTitle'), ('purchase_date', 'purchaseDate'),
    ('variation_asin', 'variationAsin'), ('return_datetime', 'returnDateTime'),
    ('customer_comments', 'customerComments'))

VOC_FIELDS = (
    ('id', 'id'), ('sku', 'sku'), ('asin', 'asin'), ('msku', 'msku'), ('fnsku', 'fnsku'),
    ('market_id', 'marketId'), ('market_name', 'marketName'), ('image_url', 'imageUrl'),
    ('item_name', 'itemName'), ('product_name', 'productName'), ('category_name', 'categoryName'),
    ('pcx_health', 'pcxHealth'), ('last_update', 'lastUpdate'), ('update_time', 'updateTime'),
    ('most_common_return_reason_bucket', 'mostCommonReturnReasonBucket'))

# ncx_rate keeps the source percentage points exactly as reported: it is never scaled, divided by a count or
# recomputed, and order_count keeps the source value whose window the source does not state.
VOC_NUMBERS = (
    ('ncx_rate', 'ncxRate'), ('ncx_count', 'ncxCount'), ('order_count', 'orderCount'),
    ('most_common_return_reason_bucket_count', 'mostCommonReturnReasonBucketCount'),
    ('most_common_return_reason_bucket_percent', 'mostCommonReturnReasonBucketPercent'))

NESTED_FIELDS = {
    'productReviews': (('title', 'title'), ('comment', 'comment')),
    'returnComments': (('memo', 'memo'), ('orderId', 'orderId'), ('returnTime', 'returnTime')),
    'returnSummaries': (('comment', 'comment'), ('orderId', 'orderId')),
    'returnReasonBuckets': (('returnReason', 'returnReason'), ('count', 'count'), ('percent', 'percent'))}
NESTED_COLUMNS = (('product_reviews', 'productReviews'), ('return_comments', 'returnComments'),
                  ('return_summaries', 'returnSummaries'), ('return_reason_buckets', 'returnReasonBuckets'))

IDENTITY = ('source_account', 'scope_base', 'entity_key')
REVIEW_COLUMNS = (('batch_id', 'page_no', 'source_account', 'scope_base', 'entity_key')
                  + tuple(column for column, _ in REVIEW_FIELDS) + ('review_day', 'raw_path'))
# Written out instead of derived from RETURN_FIELDS: quantity is numeric, and every column of the table has to
# appear here. A column that return_row fills but this list omits would silently persist NULL.
RETURN_COLUMNS = (
    'batch_id', 'page_no', 'source_account', 'scope_base', 'entity_key',
    'id', 'sku', 'spu', 'asin', 'msku', 'fnsku', 'reason', 'status', 'order_id', 'image_url', 'market_id',
    'quantity', 'create_time', 'return_date', 'update_time', 'disposition', 'product_name', 'category_name',
    'listing_title', 'purchase_date', 'variation_asin', 'return_datetime', 'customer_comments',
    'return_day', 'raw_path')
VOC_COLUMNS = (('batch_id', 'page_no', 'ordinal', 'source_account', 'scope_key')
               + tuple(column for column, _ in VOC_FIELDS) + tuple(column for column, _ in VOC_NUMBERS)
               + tuple(column for column, _ in NESTED_COLUMNS) + ('last_update_day', 'raw_path'))

# Candidates are published batches that some entity head actually points at (so a head whose batch is no
# longer the current batch is still projected) plus the current pointer of the snapshot dataset. A batch
# already in the ledger is never read again.
ENTITY_SELECT = (
    'SELECT DISTINCT h.dataset, h.batch_id FROM raw.entity_head h '
    'JOIN raw.collection_batch b ON b.batch_id = h.batch_id AND b.dataset = h.dataset '
    "WHERE h.dataset = ANY(%s) AND b.source_account = %s AND b.status = 'published' "
    'UNION '
    'SELECT DISTINCT cur.dataset, cur.batch_id FROM raw.current_batch cur '
    'JOIN raw.collection_batch b ON b.batch_id = cur.batch_id AND b.dataset = cur.dataset '
    "WHERE cur.dataset = %s AND b.source_account = %s AND b.status = 'published' ")
CANDIDATE_SELECT = ('SELECT c.dataset, c.batch_id FROM (' + ENTITY_SELECT + ') c '
                    'LEFT JOIN core.product_review_projected_batch p ON p.batch_id = c.batch_id '
                    'WHERE p.batch_id IS NULL ')
CANDIDATE_SQL = CANDIDATE_SELECT + 'AND c.batch_id > %s ORDER BY c.batch_id LIMIT %s'
WRAP_SQL = CANDIDATE_SELECT + 'AND c.batch_id <= %s ORDER BY c.batch_id LIMIT %s'
PENDING_SQL = 'SELECT count(*) FROM (' + CANDIDATE_SELECT + ') pending'


def error_code(exc):
    return str(exc) if isinstance(exc, PlanError) else type(exc).__name__


def upsert_statement(table, columns, key):
    return sql.SQL('INSERT INTO core.{} ({}) VALUES ({}) ON CONFLICT ({}) DO UPDATE SET {}').format(
        sql.Identifier(table),
        sql.SQL(',').join(map(sql.Identifier, columns)),
        sql.SQL(',').join(sql.Placeholder() for _ in columns),
        sql.SQL(',').join(map(sql.Identifier, key)),
        sql.SQL(',').join(sql.SQL('{}=EXCLUDED.{}').format(sql.Identifier(column), sql.Identifier(column))
                          for column in columns if column not in key))


REVIEW_INSERT = upsert_statement('product_review_processed', REVIEW_COLUMNS, IDENTITY)
RETURN_INSERT = upsert_statement('product_return_order_processed', RETURN_COLUMNS, IDENTITY)
VOC_INSERT = sql.SQL('INSERT INTO core.product_voice_of_customer_processed ({}) VALUES ({})').format(
    sql.SQL(',').join(map(sql.Identifier, VOC_COLUMNS)),
    sql.SQL(',').join(sql.Placeholder() for _ in VOC_COLUMNS))


def source_day(value):
    """First ISO calendar date of a stored source value; anything else stays None instead of being invented."""
    if not isinstance(value, str) or len(value) < 10:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def nested(value, source):
    """One documented entry shape per nested array; a missing or non-array value stays NULL, not []."""
    if value is None:
        return None
    if not isinstance(value, list):
        raise PlanError('NESTED_ARRAY_INVALID_' + source)
    entries = []
    for entry in value:
        if not isinstance(entry, dict):
            raise PlanError('NESTED_ENTRY_INVALID_' + source)
        entries.append({target: text(entry.get(key)) for target, key in NESTED_FIELDS[source]})
    return entries


def json_value(value):
    return None if value is None else Jsonb(value)


def entity_record(record, entity_key):
    if not isinstance(record, dict):
        raise PlanError('HEAD_RECORD_MISSING')
    # raw_collect stores the JSON tuple [marketId, id], not the bare id.
    if simplejson.loads(entity_key, use_decimal=True) != [record.get('marketId'), record.get('id')]:
        raise PlanError('HEAD_IDENTITY_MISMATCH')
    return record


def review_row(record, batch, page_no, account, scope, entity_key, path):
    values = entity_record(record, entity_key)
    row = {'batch_id': batch, 'page_no': page_no, 'source_account': account, 'scope_base': scope,
           'entity_key': entity_key}
    row.update({column: text(values.get(source)) for column, source in REVIEW_FIELDS})
    row['review_day'] = source_day(values.get('reviewDate'))
    row['raw_path'] = path
    return [row[column] for column in REVIEW_COLUMNS]


def return_row(record, batch, page_no, account, scope, entity_key, path):
    values = entity_record(record, entity_key)
    row = {'batch_id': batch, 'page_no': page_no, 'source_account': account, 'scope_base': scope,
           'entity_key': entity_key}
    row.update({column: text(values.get(source)) for column, source in RETURN_FIELDS})
    row['quantity'] = number(values.get('quantity'))
    row['return_day'] = source_day(values.get('returnDate'))
    row['raw_path'] = path
    return [row[column] for column in RETURN_COLUMNS]


def voc_row(record, batch, page_no, ordinal, account, scope, path):
    if not isinstance(record, dict):
        raise PlanError('SNAPSHOT_ROW_NOT_OBJECT')
    row = {'batch_id': batch, 'page_no': page_no, 'ordinal': ordinal, 'source_account': account,
           'scope_key': scope}
    row.update({column: text(record.get(source)) for column, source in VOC_FIELDS})
    row.update({column: number(record.get(source)) for column, source in VOC_NUMBERS})
    row.update({column: json_value(nested(record.get(source), source)) for column, source in NESTED_COLUMNS})
    row['last_update_day'] = source_day(record.get('lastUpdate'))
    row['raw_path'] = path
    return [row[column] for column in VOC_COLUMNS]


def record_batch(conn, dataset, batch, count, warnings):
    conn.execute('INSERT INTO core.product_review_projected_batch '
                 '(batch_id, dataset, projected_at, row_count, warnings) VALUES (%s, %s, now(), %s, %s) '
                 'ON CONFLICT (batch_id) DO NOTHING',
                 (batch, dataset, count, sorted(warnings)))


def publish_entity(conn, dataset, table, batch, warnings):
    """Publish every scope this batch wrote, counting the whole scope rather than only the new rows.

    published_at is the newest raw batch completion time of the scope, because an entity dataset has no
    per-scope pointer of its own; processed_at and row_count describe the processed rows as they are now.
    """
    conn.execute(sql.SQL(
        'WITH touched AS (SELECT DISTINCT source_account, scope_base FROM core.{} WHERE batch_id = %s) '
        'INSERT INTO core.product_review_publication '
        '(dataset, source_account, scope_base, batch_id, published_at, processed_at, page_count, row_count, warnings) '
        'SELECT %s, f.source_account, f.scope_base, max(f.batch_id), max(b.finished_at), now(), NULL, count(*), %s '
        'FROM core.{} f JOIN touched t USING (source_account, scope_base) '
        'JOIN raw.collection_batch b ON b.batch_id = f.batch_id '
        'GROUP BY f.source_account, f.scope_base '
        'ON CONFLICT (dataset, source_account, scope_base) DO UPDATE SET '
        'batch_id = GREATEST(core.product_review_publication.batch_id, EXCLUDED.batch_id), '
        'published_at = GREATEST(core.product_review_publication.published_at, EXCLUDED.published_at), '
        'processed_at = GREATEST(core.product_review_publication.processed_at, EXCLUDED.processed_at), '
        'row_count = EXCLUDED.row_count, warnings = EXCLUDED.warnings'
    ).format(sql.Identifier(table), sql.Identifier(table)), (batch, dataset, sorted(warnings)))


def project_entity(conn, dataset, batch, account):
    """Project the head records one published batch carries; an unchanged batch is never projected twice."""
    table = ENTITY_TABLES[dataset]
    statement = REVIEW_INSERT if dataset == 'api_059' else RETURN_INSERT
    build = review_row if dataset == 'api_059' else return_row
    with conn.transaction():
        published = conn.execute(
            'SELECT 1 FROM raw.collection_batch WHERE batch_id = %s AND dataset = %s AND source_account = %s '
            "AND status = 'published' FOR SHARE", (batch, dataset, account)).fetchone()
        if not published:
            return None
        if conn.execute('SELECT 1 FROM core.product_review_projected_batch WHERE batch_id = %s',
                        (batch,)).fetchone():
            return None
        heads = conn.execute(
            'SELECT page_no, source_account, scope_base, entity_key, record_path FROM raw.entity_head '
            'WHERE dataset = %s AND batch_id = %s AND source_account = %s ORDER BY page_no, entity_key',
            (dataset, batch, account)).fetchall()
        warnings = set()
        if not heads:
            warnings.add('NO_ENTITY_HEAD')
        by_page = {}
        for page_no, head_account, scope, entity_key, record_path in heads:
            by_page.setdefault(page_no, []).append((head_account, scope, entity_key, list(record_path)))
        written = 0
        seen = set()
        with conn.cursor(name='product_reviews_entity_pages') as pages:
            pages.itersize = 1
            pages.execute(sql.SQL('SELECT page_no, payload::text FROM raw.{} WHERE batch_id = %s ORDER BY page_no')
                          .format(sql.Identifier(ENTITY_PAGES[dataset])), (batch,))
            for page_no, payload_json in pages:
                targets = by_page.get(page_no)
                if not targets:
                    continue
                seen.add(page_no)
                payload = simplejson.loads(payload_json, use_decimal=True)
                page_rows = [build(get(payload, path), batch, page_no, head_account, scope, entity_key, path)
                             for head_account, scope, entity_key, path in targets]
                with conn.cursor() as writer:
                    writer.executemany(statement, page_rows)
                written += len(page_rows)
        if set(by_page) - seen:
            # A head that names a page this batch does not carry is a raw defect, not an empty entity.
            raise PlanError('HEAD_PAGE_MISSING')
        publish_entity(conn, dataset, table, batch, warnings)
        record_batch(conn, dataset, batch, written, warnings)
    return written


def project_snapshot(conn, batch, account):
    """Replace the processed snapshot of one scope with the current published batch, or leave it untouched."""
    with conn.transaction():
        # The publication timestamp and the scope come from the current pointer, which is locked while its
        # pages are read. raw.collection_batch has no published_at column: finished_at is collection completion
        # and is not substituted for publication time.
        current = conn.execute(
            'SELECT scope_key, published_at FROM raw.current_batch WHERE batch_id = %s AND dataset = %s '
            'AND source_account = %s FOR SHARE', (batch, SNAPSHOT_DATASET, account)).fetchone()
        if not current:
            return None
        scope, published_at = current
        if conn.execute('SELECT 1 FROM core.product_review_projected_batch WHERE batch_id = %s',
                        (batch,)).fetchone():
            return None
        # page_count is the number of pages the collector actually stored for this published batch.
        published = conn.execute(
            'SELECT page_count FROM raw.collection_batch WHERE batch_id = %s AND dataset = %s '
            "AND source_account = %s AND status = 'published'", (batch, SNAPSHOT_DATASET, account)).fetchone()
        if not published:
            return None
        page_count = published[0]
        previous = conn.execute(
            'SELECT batch_id FROM core.product_review_publication WHERE dataset = %s AND source_account = %s '
            'AND scope_base = %s FOR UPDATE', (SNAPSHOT_DATASET, account, scope)).fetchone()
        if previous and previous[0] >= batch:
            # A newer snapshot of this scope is already published; an older pass never overwrites it.
            return None
        # The whole snapshot is read and validated before anything is deleted, so an unreadable payload can
        # never empty a scope that already had a good processed snapshot.
        rows = []
        fetched = set()
        with conn.cursor(name='product_reviews_snapshot_pages') as pages:
            pages.itersize = 1
            pages.execute(sql.SQL('SELECT page_no, payload::text FROM raw.{} WHERE batch_id = %s ORDER BY page_no')
                          .format(sql.Identifier(SNAPSHOT_PAGE)), (batch,))
            for page_no, payload_json in pages:
                fetched.add(page_no)
                payload = simplejson.loads(payload_json, use_decimal=True)
                data = payload.get('data') if isinstance(payload, dict) else None
                records = data.get('rows') if isinstance(data, dict) else None
                if not isinstance(records, list):
                    raise PlanError('SNAPSHOT_ROWS_NOT_ARRAY')
                for ordinal, record in enumerate(records, start=1):
                    rows.append(voc_row(record, batch, page_no, ordinal, account, scope,
                                        ['data', 'rows', str(ordinal - 1)]))
        # A zero-row snapshot is a fetched page whose row array is empty. A batch whose stored pages do not cover
        # its published page_count is incomplete, and clearing the scope on it would present a missing page as an
        # empty but valid snapshot, so it fails here and the transaction keeps the last good publication.
        if page_count < 1 or fetched != set(range(1, page_count + 1)):
            raise PlanError('SNAPSHOT_PAGES_INCOMPLETE')
        conn.execute('DELETE FROM core.product_voice_of_customer_processed '
                     'WHERE source_account = %s AND scope_key = %s', (account, scope))
        if rows:
            with conn.cursor() as writer:
                writer.executemany(VOC_INSERT, rows)
        conn.execute(
            'INSERT INTO core.product_review_publication '
            '(dataset, source_account, scope_base, batch_id, published_at, processed_at, page_count, row_count, warnings) '
            'VALUES (%s, %s, %s, %s, %s, now(), %s, %s, %s) '
            'ON CONFLICT (dataset, source_account, scope_base) DO UPDATE SET batch_id = EXCLUDED.batch_id, '
            'published_at = EXCLUDED.published_at, processed_at = EXCLUDED.processed_at, '
            'page_count = EXCLUDED.page_count, row_count = EXCLUDED.row_count, warnings = EXCLUDED.warnings',
            (SNAPSHOT_DATASET, account, scope, batch, published_at, page_count, len(rows), []))
        record_batch(conn, SNAPSHOT_DATASET, batch, len(rows), [])
    return len(rows)


def schema_ready(conn):
    for name in REQUIRED_OBJECTS:
        if conn.execute('SELECT to_regclass(%s)', (name,)).fetchone()[0] is None:
            return False
    return True


def run(conn, account, cap, log=lambda event: None):
    """One finite pass over unprojected Product Reviews batches of this source account."""
    # Imported here because reporting_project imports this module for the scheduled pass, and the shared
    # driver (ordered window, wrap, cursor) must stay the single implementation of the pass semantics.
    from reporting_project import attempt_limit, load_cursor, next_cursor, pass_window, run_pass, save_cursor

    if not schema_ready(conn):
        log({'module': 'product_reviews', 'status': 'skipped', 'error': 'PRODUCT_REVIEWS_SCHEMA_NOT_READY'})
        return {'status': 'product_reviews_skipped', 'error': 'PRODUCT_REVIEWS_SCHEMA_NOT_READY',
                'processed': 0, 'skipped': 0, 'failed': 0, 'attempts': 0, 'pending_before': 0,
                'capped': False, 'erp_requests': 0}
    progress = Path(__file__).resolve().parent / PROGRESS_FILE
    cursor = load_cursor(progress)
    limit = attempt_limit(cap)
    scope = (sorted(ENTITY_TABLES), account, SNAPSHOT_DATASET, account)
    after = conn.execute(CANDIDATE_SQL, (*scope, cursor, limit)).fetchall()
    wrap = conn.execute(WRAP_SQL, (*scope, cursor, limit)).fetchall() if len(after) < limit else []
    candidates = [(dataset, batch, None) for dataset, batch in pass_window(after, wrap, limit)]
    pending = conn.execute(PENDING_SQL, scope).fetchone()[0]

    def project(candidate):
        dataset, batch, _ = candidate
        if dataset == SNAPSHOT_DATASET:
            return project_snapshot(conn, batch, account)
        return project_entity(conn, dataset, batch, account)

    summary = run_pass(candidates, project, cap, log=log)
    following = next_cursor(summary, cursor)
    if summary['attempts']:
        save_cursor(progress, following)
    return {'status': 'product_reviews_complete', 'processed': summary['processed'],
            'failed': summary['failed'], 'skipped': summary['skipped'], 'attempts': summary['attempts'],
            'batch_cap': cap, 'capped': pending > summary['attempts'], 'pending_before': pending,
            'cursor': cursor, 'cursor_next': following, 'erp_requests': 0}


def main(argv=None):
    """Manual bootstrap entry for the processed layer; the scheduled pass calls run() itself."""
    parser = argparse.ArgumentParser(prog='product_reviews_project.py',
                                     description='Project published Product Reviews raw pages. No ERP request.')
    parser.add_argument('--config', help='path to reporting_runtime.json (default: next to this script)')
    arguments = parser.parse_args(argv)
    os.umask(0o077)
    from reporting_project import resolve_authorization
    from tunnel import postgres_tunnel

    runtime = resolve_authorization(arguments.config)
    config_path = runtime['config_path']
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=16990), \
            psycopg.connect(**{**config['postgres'], 'port': 16990}, autocommit=True) as conn:
        if not conn.execute("SELECT pg_try_advisory_lock(hashtextextended('yfn-reporting-project', 0))"
                            ).fetchone()[0]:
            raise PlanError('PROJECTION_ALREADY_RUNNING')
        summary = run(conn, config['source_account'], runtime['batch_cap'],
                      log=lambda event: print(json.dumps(event)))
        print(json.dumps(summary))
        return 1 if summary['failed'] else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(json.dumps({'status': 'failed', 'error': error_code(exc)}))
        sys.exit(1)
