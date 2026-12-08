"""Project published FBA transit raw pages into the processed core tables and the mart table.

api_151 (FBA shipment) and api_142 (shipment delivery) are entity datasets: the collector leaves one
raw.entity_head per source entity and the head names the exact page and JSON path that carries the
record. This projector reads the current heads of one source account, turns every shipment into one
business observation, and replaces only that account's module rows in one transaction.

A head that is reachable through two publication scopes is deduplicated deterministically (newest batch,
then scope, page and path) before any row is built, so one source record cannot become two observations.
Two different source records that share one business identity (shipmentId, delivery code) are reduced to
their newest batch as well; rows of that newest batch that disagree on the fields this module consumes
fail the rebuild instead of being picked silently, because no exclusion reason can express a conflicting
duplicate source identity.

Nothing here collects business data, requests the ERP API or runs DDL, and the module never deletes raw
pages or rows of another module.
"""
import argparse
import json
import os
import sys
from datetime import date, datetime
from pathlib import Path

import psycopg
from psycopg import sql
import simplejson

from contracts import text
from raw_plan import PlanError, get

SHIPMENTS = 'api_151'
DELIVERIES = 'api_142'
PAGE_TABLES = {'api_151': 'api_151_shipment_page', 'api_142': 'api_142_delivery_page'}
REQUIRED_OBJECTS = ('core.fba_transit_shipment', 'core.fba_transit_delivery',
                    'mart.fba_transit', 'mart.fba_transit_publication')
CANCELLED_STATUSES = frozenset({'CANCELLED', 'DELETED', 'ERROR'})
# The carrier description localizes the transport mode. These are the observed literal fragments for
# road linehaul, rail and sea; the numeric shipment `transport` field is an id and is never read as a mode.
MODE_FRAGMENTS = (('truck', '\u5361\u822a'), ('rail', '\u94c1\u8def'), ('sea', '\u6d77\u8fd0'))
# Explicit UN M49 Europe membership excluding GB/UK, exactly as the business contract lists it. A country
# outside this set and outside UK is outside the regional scope, never automatically Europe.
EUROPE = frozenset(('AL AD AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GG GI GR HR HU IE IM IS IT JE LI '
                    'LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA').split())

SHIPMENT_COLUMNS = ('batch_id', 'page_no', 'source_account', 'scope_base', 'entity_key', 'id',
                    'shipment_id', 'shipment_name', 'status', 'country', 'received_date',
                    'delivery_codes', 'source_updated_at', 'source_published_at', 'raw_path')
DELIVERY_COLUMNS = ('batch_id', 'page_no', 'source_account', 'scope_base', 'entity_key', 'id',
                    'delivery_code', 'shipped_date', 'transport_name', 'from_warehouse_type',
                    'warehouse_type', 'source_updated_at', 'source_published_at', 'raw_path')
MART_COLUMNS = ('source_account', 'shipment_id', 'shipment_name', 'country', 'region', 'mode',
                'delivery_codes', 'transport_name', 'shipped_date', 'received_date', 'transit_days',
                'exclusion_reason', 'shipment_batch_id', 'delivery_batch_id')

# Fields the module consumes when it chooses one record per business identity. They are compared only
# between records of the same newest batch.
SHIPMENT_FIELDS = ('shipment_name', 'status', 'country', 'received_date', 'delivery_codes')
DELIVERY_FIELDS = ('shipped_date', 'transport_name', 'from_warehouse_type', 'warehouse_type')


def insert_statement(table, columns, generated=None):
    """INSERT with one placeholder per column and, optionally, one server-generated column."""
    names = columns + ((generated,) if generated else ())
    values = [sql.Placeholder()] * len(columns) + ([sql.SQL('now()')] if generated else [])
    return sql.SQL('INSERT INTO {} ({}) VALUES ({})').format(
        sql.Identifier(*table.split('.')), sql.SQL(', ').join(map(sql.Identifier, names)),
        sql.SQL(', ').join(values))


SHIPMENT_INSERT = insert_statement('core.fba_transit_shipment', SHIPMENT_COLUMNS)
DELIVERY_INSERT = insert_statement('core.fba_transit_delivery', DELIVERY_COLUMNS)
MART_INSERT = insert_statement('mart.fba_transit', MART_COLUMNS, generated='processed_at')

# Current published head of every entity this account has, one row per entity key. A head is read from
# the batch it points at, even when that batch is no longer the newest batch of its scope.
HEADS_SQL = """
SELECT dataset, batch_id, page_no, scope_base, entity_key, record_path, batch_finished_at
FROM (
    SELECT h.dataset, h.batch_id, h.page_no, h.scope_base, h.entity_key, h.record_path,
           b.finished_at AS batch_finished_at,
           row_number() OVER (PARTITION BY h.dataset, h.entity_key
                              ORDER BY h.batch_id DESC, h.scope_base, h.page_no, h.record_path) AS rn
    FROM raw.entity_head h
    JOIN raw.collection_batch b ON b.batch_id = h.batch_id AND b.dataset = h.dataset
    WHERE h.dataset = ANY(%s) AND b.source_account = %s AND b.status = 'published'
) ranked
WHERE rn = 1
ORDER BY dataset, entity_key
"""

PUBLICATION_SQL = """
INSERT INTO mart.fba_transit_publication
    (source_account, processed_at, shipment_source_at, delivery_source_at, shipment_count,
     delivery_count, warnings)
VALUES (%s, now(), %s, %s, %s, %s, ARRAY[]::text[])
ON CONFLICT (source_account) DO UPDATE SET
    processed_at = EXCLUDED.processed_at,
    shipment_source_at = EXCLUDED.shipment_source_at,
    delivery_source_at = EXCLUDED.delivery_source_at,
    shipment_count = EXCLUDED.shipment_count,
    delivery_count = EXCLUDED.delivery_count,
    warnings = EXCLUDED.warnings
"""


def error_code(exc):
    return str(exc) if isinstance(exc, PlanError) else type(exc).__name__


def source_day(value):
    """First ten characters of a strict ISO calendar date; anything else stays None."""
    if not isinstance(value, str) or len(value) < 10:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def source_moment(value):
    """Strict ISO date-time of a stored source value; anything else stays None instead of being guessed."""
    if not isinstance(value, str) or len(value) < 19:
        return None
    try:
        return datetime.fromisoformat(value[:19])
    except ValueError:
        return None


def classify_mode(value):
    """Recognized transport mode of a raw transportName, or the reason it cannot be classified."""
    if not isinstance(value, str):
        return None, 'unknownMode'
    found = [mode for mode, fragment in MODE_FRAGMENTS if fragment in value]
    if not found:
        return None, 'unknownMode'
    if len(found) > 1:
        return None, 'ambiguousMode'
    return found[0], None


def country_code(value):
    """Source country as an upper-case code; a blank or non-text value stays None."""
    if not isinstance(value, str) or not value.strip():
        return None
    return value.strip().upper()


def normalize_country(value):
    """Row-output country: GB is reported as UK, every other source code stays upper-case."""
    code = country_code(value)
    return 'UK' if code in ('GB', 'UK') else code


def classify_region(value):
    """Regional scope of a source country: UK, the rest of Europe, or None when out of scope."""
    code = country_code(value)
    if code is None:
        return None
    if code in ('GB', 'UK'):
        return 'UK'
    return 'EU' if code in EUROPE else None


def status_code(value):
    return value.strip().upper() if isinstance(value, str) else None


def unique_codes(value):
    """Exact dlCodeList order with duplicate strings collapsed; a malformed list is a raw defect."""
    if value is None:
        return []
    if not isinstance(value, list):
        raise PlanError('FBA_TRANSIT_DELIVERY_CODES_NOT_ARRAY')
    codes = []
    for entry in value:
        if not isinstance(entry, str):
            raise PlanError('FBA_TRANSIT_DELIVERY_CODE_NOT_TEXT')
        if entry not in codes:
            codes.append(entry)
    return codes


def build_transit_row(shipment, deliveries):
    """One business observation from one shipment row and the same account's delivery map.

    Exactly one unique associated delivery can supply the start date and the mode. The first applicable
    exclusion wins, and an excluded observation keeps a NULL duration: no zero, clamped or expected date
    is ever substituted, and the source receiving milestone alone is enough for a valid receipt date.
    """
    codes = list(shipment.get('delivery_codes') or [])
    account = shipment['source_account']
    # The exact link is a delivery code of the same source account. A code that belongs to another account
    # is not an association: no cross-account match is made, so the observation stays missingDelivery.
    matched = [deliveries[code] for code in codes
               if code in deliveries and deliveries[code].get('source_account') == account]
    single = matched[0] if len(codes) == 1 and matched else None
    mode = transport = shipped = None
    mode_reason = None
    if single is not None:
        transport = single.get('transport_name')
        shipped = single.get('shipped_date')
        mode, mode_reason = classify_mode(transport)
    received = shipment.get('received_date')

    if status_code(shipment.get('status')) in CANCELLED_STATUSES:
        reason = 'cancelled'
    elif not codes:
        reason = 'missingDelivery'
    elif len(codes) > 1:
        reason = 'multipleDeliveries'
    elif not matched:
        reason = 'missingDelivery'
    elif mode_reason is not None:
        reason = mode_reason
    elif shipped is None:
        reason = 'missingShippedDate'
    elif received is None:
        reason = 'missingReceivedDate'
    elif (received - shipped).days < 0:
        reason = 'negativeDuration'
    else:
        reason = None

    return {'source_account': shipment['source_account'],
            'shipment_id': shipment['shipment_id'],
            'shipment_name': shipment.get('shipment_name'),
            'country': normalize_country(shipment.get('country')),
            'region': classify_region(shipment.get('country')),
            'mode': mode,
            'delivery_codes': codes,
            'transport_name': transport,
            'shipped_date': shipped,
            'received_date': received,
            'transit_days': None if reason is not None else (received - shipped).days,
            'exclusion_reason': reason,
            'shipment_batch_id': shipment['batch_id'],
            'delivery_batch_id': None if single is None else single['batch_id']}


def latest_per_identity(rows, key_field, fields, source):
    """Newest record per business identity, never silently using conflicting newest records.

    Entity heads are already unique per raw entity key. Two different source records can still carry one
    business identity (two api_151 ids naming one shipmentId, two api_142 ids naming one delivery code).
    The newest batch wins, ordered deterministically inside it. Records of that newest batch that disagree
    on the fields this module consumes cannot be represented by any exclusion reason, so they fail the
    account rebuild; rows of an older batch are simply superseded.
    """
    groups = {}
    for row in rows:
        key = row.get(key_field)
        if key is None:
            raise PlanError('FBA_TRANSIT_' + source + '_IDENTITY_MISSING')
        groups.setdefault(key, []).append(row)
    result = {}
    for key, group in groups.items():
        newest = max(row['batch_id'] for row in group)
        ranked = sorted((row for row in group if row['batch_id'] == newest),
                        key=lambda row: (row['scope_base'], row['page_no'], row['entity_key']))
        chosen = ranked[0]
        for other in ranked[1:]:
            if any(other[field] != chosen[field] for field in fields):
                raise PlanError('FBA_TRANSIT_' + source + '_IDENTITY_CONFLICT')
        result[key] = chosen
    return result


def head_record(payload, head):
    """The one record a raw entity head names, checked against its own identity key."""
    record = get(payload, head['raw_path'])
    if not isinstance(record, dict):
        raise PlanError('FBA_TRANSIT_HEAD_RECORD_MISSING')
    # The collector keys every entity head by the JSON tuple [marketId, id], exactly as for the other entity
    # datasets, so a bare [id] key is not this collector's identity and is rejected. api_142 records carry no
    # marketId, and their stored key therefore starts with a JSON null.
    if simplejson.loads(head['entity_key'], use_decimal=True) != [record.get('marketId'), record.get('id')]:
        raise PlanError('FBA_TRANSIT_HEAD_IDENTITY_MISMATCH')
    return record


def shipment_row(record, head, account):
    row = {'batch_id': head['batch_id'], 'page_no': head['page_no'], 'source_account': account,
           'scope_base': head['scope_base'], 'entity_key': head['entity_key'],
           'raw_path': head['raw_path'],
           'id': text(record.get('id')), 'shipment_id': text(record.get('shipmentId')),
           'shipment_name': text(record.get('name')), 'status': text(record.get('status')),
           'country': text(record.get('shipToCountryCode')),
           'received_date': source_day(record.get('receivingAt')),
           'delivery_codes': unique_codes(record.get('dlCodeList')),
           'source_updated_at': source_moment(record.get('updatedAt')), 'source_published_at': None}
    return row


def delivery_row(record, head, account):
    row = {'batch_id': head['batch_id'], 'page_no': head['page_no'], 'source_account': account,
           'scope_base': head['scope_base'], 'entity_key': head['entity_key'],
           'raw_path': head['raw_path'],
           'id': text(record.get('id')), 'delivery_code': text(record.get('code')),
           'shipped_date': source_day(record.get('confirmShipmentDate')),
           'transport_name': text(record.get('transportName')),
           'from_warehouse_type': text(record.get('fromWarehouseType')),
           'warehouse_type': text(record.get('warehouseType')),
           'source_updated_at': source_moment(record.get('updateTime')), 'source_published_at': None}
    return row


def read_heads(conn, account):
    heads = {SHIPMENTS: [], DELIVERIES: []}
    query = conn.execute(HEADS_SQL, ([SHIPMENTS, DELIVERIES], account))
    for dataset, batch, page_no, scope, entity_key, record_path, finished_at in query:
        heads[dataset].append({'batch_id': batch, 'page_no': page_no, 'scope_base': scope,
                               'entity_key': entity_key, 'raw_path': list(record_path),
                               'batch_finished_at': finished_at})
    return heads


def page_payloads(conn, table, wanted):
    """Payloads of exactly the stored pages the heads name; a page that is missing raises instead."""
    pairs = sorted(wanted)
    if not pairs:
        return {}
    statement = sql.SQL('SELECT p.batch_id, p.page_no, p.payload::text FROM raw.{} p '
                        'JOIN unnest(%s::bigint[], %s::integer[]) AS k(batch_id, page_no) '
                        'ON k.batch_id = p.batch_id AND k.page_no = p.page_no'
                        ).format(sql.Identifier(table))
    rows = conn.execute(statement, ([batch for batch, _ in pairs],
                                    [page for _, page in pairs])).fetchall()
    payloads = {(batch, page): simplejson.loads(payload) for batch, page, payload in rows}
    if set(pairs) - set(payloads):
        raise PlanError('FBA_TRANSIT_PAGE_MISSING')
    return payloads


def core_rows(conn, account, dataset, heads, build):
    """Every head record of one dataset, read and validated before anything is written."""
    payloads = page_payloads(conn, PAGE_TABLES[dataset], {(h['batch_id'], h['page_no']) for h in heads})
    return [build(head_record(payloads[(head['batch_id'], head['page_no'])], head), head, account)
            for head in heads]


def newest_completion(heads):
    """Newest collection completion among the published source batches the included heads came from."""
    values = [head['batch_finished_at'] for head in heads if head['batch_finished_at'] is not None]
    return max(values) if values else None


def replace_account(conn, account, shipments, deliveries, observations, shipment_at, delivery_at):
    """Replace this account's module rows and publish their state in the caller's transaction."""
    conn.execute('DELETE FROM mart.fba_transit WHERE source_account = %s', (account,))
    conn.execute('DELETE FROM core.fba_transit_shipment WHERE source_account = %s', (account,))
    conn.execute('DELETE FROM core.fba_transit_delivery WHERE source_account = %s', (account,))
    with conn.cursor() as writer:
        if shipments:
            writer.executemany(SHIPMENT_INSERT, [[row[column] for column in SHIPMENT_COLUMNS]
                                                for row in shipments])
        if deliveries:
            writer.executemany(DELIVERY_INSERT, [[row[column] for column in DELIVERY_COLUMNS]
                                                for row in deliveries])
        if observations:
            writer.executemany(MART_INSERT, [[row[column] for column in MART_COLUMNS]
                                             for row in observations])
    conn.execute(PUBLICATION_SQL, (account, shipment_at, delivery_at, len(observations),
                                   len(deliveries)))


def rebuild(conn, account):
    """One full rebuild of this account's current heads, atomic over core, mart and publication."""
    with conn.transaction():
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        heads = read_heads(conn, account)
        for dataset in (SHIPMENTS, DELIVERIES):
            if not heads[dataset]:
                # A published raw batch without heads, or no published batch at all, is a source that is
                # not available: it must not be published as a successful empty snapshot.
                raise PlanError('FBA_TRANSIT_SOURCE_UNAVAILABLE')
        shipments = core_rows(conn, account, SHIPMENTS, heads[SHIPMENTS], shipment_row)
        deliveries = core_rows(conn, account, DELIVERIES, heads[DELIVERIES], delivery_row)
        by_shipment = latest_per_identity(shipments, 'shipment_id', SHIPMENT_FIELDS, 'SHIPMENT')
        by_code = latest_per_identity(deliveries, 'delivery_code', DELIVERY_FIELDS, 'DELIVERY')
        observations = [build_transit_row(row, by_code) for row in by_shipment.values()]
        replace_account(conn, account, shipments, deliveries, observations,
                        newest_completion(heads[SHIPMENTS]), newest_completion(heads[DELIVERIES]))
    valid = sum(1 for row in observations if row['exclusion_reason'] is None)
    return {'shipments': len(observations), 'deliveries': len(deliveries), 'shipment_rows': len(shipments),
            'valid': valid, 'excluded': len(observations) - valid}


def schema_ready(conn):
    for name in REQUIRED_OBJECTS:
        if conn.execute('SELECT to_regclass(%s)', (name,)).fetchone()[0] is None:
            return False
    return True


def run(conn, account, cap=None, log=lambda event: None):
    """One finite full rebuild of this account's current FBA transit entity heads.

    `cap` is accepted so the scheduled pass can call every projector with the same signature; a full
    account rebuild of the observed source size is not batch-capped, and the whole rebuild is one
    transaction, so a failure leaves the previous account publication in place.
    """
    if not schema_ready(conn):
        log({'module': 'fba_transit', 'status': 'skipped', 'error': 'FBA_TRANSIT_SCHEMA_NOT_READY'})
        return {'status': 'fba_transit_skipped', 'error': 'FBA_TRANSIT_SCHEMA_NOT_READY',
                'processed': 0, 'skipped': 0, 'failed': 0, 'erp_requests': 0}
    try:
        summary = rebuild(conn, account)
    except Exception as exc:
        code = error_code(exc)
        log({'module': 'fba_transit', 'status': 'failed', 'error': code})
        return {'status': 'fba_transit_failed', 'error': code, 'processed': 0, 'skipped': 0,
                'failed': 1, 'erp_requests': 0}
    log({'module': 'fba_transit', 'status': 'projected', 'shipments': summary['shipments'],
         'deliveries': summary['deliveries'], 'valid': summary['valid']})
    return {'status': 'fba_transit_complete', 'processed': summary['shipments'],
            'failed': 0, 'skipped': 0, 'valid': summary['valid'], 'excluded': summary['excluded'],
            'deliveries': summary['deliveries'], 'erp_requests': 0}


def main(argv=None):
    """Manual bootstrap entry for the processed layer; the scheduled pass calls run() itself."""
    parser = argparse.ArgumentParser(prog='fba_transit_project.py',
                                     description='Project published FBA transit raw pages. No ERP request.')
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
