"""Project published 063 finance slices into the business analysis core tables and rebuild both pack sets.

api_063 is a daily settlement slice of one profit grain (market, category, father_asin, asin, spu, sku or msku): the
current published batch of a scope replaces the previous slice of that scope inside one transaction, and an empty slice
is published state with a zero row count instead of a stale previous one.

Every line keeps the source local-currency numbers signed and unrounded with PLN at source, because the owner-rights
refresh functions convert them at the account's month rate. Profit is the ex-VAT aggregateData salesMoney plus the nine
signed lines of the approved 064 mapping (decision-d064.md); promo is informational, already inside ex-VAT sales, and is
never added. The whitelist below decides which source field feeds which line, so no numeric field is ever summed into a
line by accident, and a non-zero field outside it is logged instead of added.

The module never collects, requests the ERP, runs DDL or deletes raw pages.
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

from contracts import number, text
from raw_plan import PlanError

DATASET = 'api_063'
PAGE = 'api_063_page_v2'
TUNNEL_PORT = 16994
REQUIRED_OBJECTS = ('core.ba_finance_line', 'core.ba_finance_publication', 'core.ba_pack')
REQUIRED_FUNCTIONS = ('core.ba_refresh_operations(text)', 'core.ba_refresh_finance(text,date)')

# The dimension one grain reports. The same settlement day is collected once per grain and a dimension column of one
# grain is never comparable with another, so query_type and dimension_key travel next to the amounts.
QUERY_DIMENSIONS = (('market', 'marketId'), ('category', 'category'), ('father_asin', 'fatherAsin'),
                    ('asin', 'asin'), ('spu', 'spu'), ('sku', 'sku'), ('msku', 'msku'))
# The approved 064 line mapping. The two 销售税 custom fields live in aggregateData, every other field is top level.
FINANCE_LINES = (
    ('purchase', ('purchaseCost', 'removePurchaseCost', 'inventoryPurchaseCost', 'compensatePurchaseCosts',
                  'compensateReturnCost')),
    ('freight', ('arrivalCost', 'removeArrivalCost', 'inventoryArrivalCost')),
    ('commission', ('salesCommission', 'markupSalesCommission')),
    ('fba_fee', ('fbaDeliveryFee',)),
    ('storage', ('monthStorageFee', 'longStorageFee', 'inventoryRemovalFee', 'returnProcessingFee',
                 'fbaCarrierFees')),
    ('ads', ('spFee', 'sbFee', 'sdFee', 'differenceFee')),
    ('refunds', ('refundPrincipal', 'refundPromotionDiscount', 'refundBuyerShipping', 'refundFbaDeliveryFee',
                 'refundOtherTransactionFee', 'refundSonOther', 'refundCommodityPriceTax',
                 'refundMarketWithholdingTax', 'refundPromotionDiscountTax', 'refundBuyerShippingTax')),
    ('other', ('compensate', 'compensateAdjust', 'liquidationSales', 'liquidationAdjustSales',
               'promotionOtherFeeSon', 'otherTransactionFees', 'subscriptionFee')),
)
SALES_TAX_FIELDS = ('EFPCR23060200098', 'EFPCR23060200110')
PROMO_FIELDS = ('deal', 'coupon', 'promotionDiscount', 'promotionDiscountTax', 'vineEvaluationFee')
DETAIL_LINES = (('detail_cogs', ('purchaseCost', 'arrivalCost')), ('detail_refunds', ('refundPrincipal',)),
                ('detail_storage', ('monthStorageFee', 'longStorageFee')))
# Counts, IDs, revenue subtotals, transfer/debt and FX estimates are never a P&L line, so they are kept out of the
# mapping and out of the unmapped-field log: what the log names is a field the mapping does not know at all.
IGNORED_FIELDS = frozenset((
    'marketId', 'productManagerAccountId', 'sellingManagerId', 'alesAmount', 'fbaSalesAmount', 'fbaSalesMoney',
    'fbmSalesAmount', 'fbmSalesMoney', 'refundAmount', 'returnAmount', 'removeAmount', 'compensateAmount',
    'compensateAdjustAmount', 'saleableReturnAmount', 'noSaleableReturnAmount', 'productMultichannel', 'productPatch',
    'liquidationAmount', 'liquidationAdjustAmount', 'exchangeAmount', 'transfer', 'cardTransfer', 'returnCardTransfer',
    'lossRateAmount', 'estimateActualPrice'))
MAPPED_FIELDS = frozenset(('salesMoney', *SALES_TAX_FIELDS, *PROMO_FIELDS,
                           *(field for _, fields in FINANCE_LINES for field in fields),
                           *(field for _, fields in DETAIL_LINES for field in fields)))

LINE_COLUMNS = ('source_account', 'scope_key', 'page_no', 'ordinal', 'batch_id', 'batch_business_date', 'raw_path',
                'settlement_day', 'query_type', 'market_id', 'dimension_key', 'currency', 'sales',
                *(name for name, _ in FINANCE_LINES), 'tax_net', 'promo', 'profit',
                *(name for name, _ in DETAIL_LINES))
LINE_INSERT = sql.SQL('INSERT INTO core.ba_finance_line ({}) VALUES ({})').format(
    sql.SQL(',').join(map(sql.Identifier, LINE_COLUMNS)),
    sql.SQL(',').join(sql.Placeholder() for _ in LINE_COLUMNS))
PUBLICATION_SQL = ('INSERT INTO core.ba_finance_publication '
                   '(source_account, scope_key, batch_id, settlement_day, published_at, processed_at, row_count) '
                   'VALUES (%s, %s, %s, %s, %s, now(), %s) '
                   'ON CONFLICT (source_account, scope_key) DO UPDATE SET batch_id = EXCLUDED.batch_id, '
                   'settlement_day = EXCLUDED.settlement_day, published_at = EXCLUDED.published_at, '
                   'processed_at = EXCLUDED.processed_at, row_count = EXCLUDED.row_count')
# A slice is projected when it has no publication row yet (the published history bootstrap) or when the current batch
# of its scope is a newer one than the slice published before.
CANDIDATE_SQL = (
    'SELECT p.batch_id, p.scope_key, b.business_date, p.published_at '
    'FROM raw.current_batch p '
    'JOIN raw.collection_batch b ON b.batch_id = p.batch_id AND b.dataset = p.dataset AND b.scope_key = p.scope_key '
    'LEFT JOIN core.ba_finance_publication pub ON pub.source_account = b.source_account '
    'AND pub.scope_key = p.scope_key '
    "WHERE p.dataset = %s AND b.source_account = %s AND b.status = 'published' "
    'AND (pub.batch_id IS NULL OR pub.batch_id <> p.batch_id) '
    'ORDER BY p.batch_id')



def amount(source, field):
    """One documented source number; a missing object or value stays NULL instead of becoming zero."""
    if not isinstance(source, dict):
        return None
    return number(source.get(field))


def group_amount(source, fields):
    """The signed sum of one group's source fields; a missing field contributes zero, as the source SQL does."""
    if not isinstance(source, dict):
        source = {}
    return sum((number(source.get(field)) or Decimal(0) for field in fields), Decimal(0))


def unmapped(record, aggregate, warnings):
    """Name every non-zero numeric field the mapping does not know; none of them is ever added to a line."""
    for source in (record, aggregate):
        if not isinstance(source, dict):
            continue
        for field, value in source.items():
            if isinstance(value, bool) or not isinstance(value, (int, Decimal)) or not value:
                continue
            if field not in MAPPED_FIELDS and field not in IGNORED_FIELDS:
                warnings.add('UNMAPPED_063_NONZERO_' + field)


def finance_row(record, request, batch, business_date, page_no, ordinal, account, scope, path, warnings):
    """One settlement line: source sales and the ten signed lines, profit from sales plus those lines."""
    query_type = text(request.get('queryType'))
    dimension = dict(QUERY_DIMENSIONS).get(query_type)
    started = request.get('startDate')
    settlement = date.fromisoformat(started[:10]) if isinstance(started, str) and len(started) >= 10 else None
    aggregate = record.get('aggregateData')
    sales = amount(aggregate, 'salesMoney')
    lines = {name: group_amount(record, fields) for name, fields in FINANCE_LINES}
    lines['tax_net'] = group_amount(aggregate, SALES_TAX_FIELDS)
    row = {'source_account': account, 'scope_key': scope, 'page_no': page_no, 'ordinal': ordinal,
           'batch_id': batch, 'batch_business_date': business_date, 'raw_path': path,
           'settlement_day': settlement, 'query_type': query_type,
           'market_id': text(record.get('marketId')),
           'dimension_key': text(record.get(dimension)) if dimension else None,
           'currency': text(record.get('currency')), 'sales': sales,
           'promo': group_amount(record, PROMO_FIELDS),
           'profit': None if sales is None else sales + sum(lines.values(), Decimal(0)), **lines}
    row.update({name: group_amount(record, fields) for name, fields in DETAIL_LINES})
    unmapped(record, aggregate, warnings)
    return [row[column] for column in LINE_COLUMNS]


def project_scope(conn, batch, account, scope, business_date, published_at, log):
    """Replace the finance lines of one scope with its published slice, publishing its row count with them.

    A slice whose stored pages do not cover its published page count, or whose rows do not add up to the declared row
    count, is skipped and logged: replacing the published lines on it would present a missing page as a valid day.
    """
    published = conn.execute(
        'SELECT page_count, row_count FROM raw.collection_batch WHERE batch_id = %s AND dataset = %s '
        "AND source_account = %s AND status = 'published'", (batch, DATASET, account)).fetchone()
    if not published:
        return None
    page_count, declared_rows = published
    rows = []
    warnings = set()
    fetched = set()
    settlement = None
    with conn.cursor(name='ba_finance_pages') as pages:
        pages.itersize = 1
        pages.execute(sql.SQL('SELECT page_no,request_parameters::text,payload::text FROM raw.{} '
                              'WHERE batch_id=%s ORDER BY page_no').format(sql.Identifier(PAGE)), (batch,))
        for page_no, request_json, payload_json in pages:
            fetched.add(page_no)
            request = json.loads(request_json, parse_float=Decimal)
            payload = json.loads(payload_json, parse_float=Decimal)
            data = payload.get('data') if isinstance(payload, dict) else None
            records = data.get('rows') if isinstance(data, dict) else None
            if not isinstance(records, list):
                raise PlanError('SLICE_ROWS_NOT_ARRAY')
            for ordinal, record in enumerate(records, start=1):
                if not isinstance(record, dict):
                    raise PlanError('SLICE_ROW_NOT_OBJECT')
                rows.append(finance_row(record, request, batch, business_date, page_no, ordinal, account, scope,
                                        ['data', 'rows', str(ordinal - 1)], warnings))
            if settlement is None and isinstance(request.get('startDate'), str):
                settlement = date.fromisoformat(request['startDate'][:10])
    # A zero-row slice is a fetched page whose row array is empty. A batch whose stored pages do not cover its
    # published page count, or whose rows do not add up to the declared row count, is incomplete, and replacing the
    # published lines on it would present a missing page as an empty but valid day.
    if page_count < 1 or fetched != set(range(1, page_count + 1)) or len(rows) != declared_rows:
        log({'scope_key': scope, 'batch': batch, 'status': 'skipped', 'error': 'SLICE_INCOMPLETE'})
        return None
    # The previous slice of this scope and the row count of the new one are written together, so an empty slice is
    # published as an empty day instead of leaving the previous slice in place.
    conn.execute('DELETE FROM core.ba_finance_line WHERE source_account=%s AND scope_key=%s', (account, scope))
    if rows:
        with conn.cursor() as writer:
            writer.executemany(LINE_INSERT, rows)
    conn.execute(PUBLICATION_SQL, (account, scope, batch, settlement, published_at, len(rows)))
    if warnings:
        log({'scope_key': scope, 'batch': batch, 'status': 'unmapped_fields', 'fields': sorted(warnings)})
    return len(rows)


def schema_ready(conn):
    for name in REQUIRED_OBJECTS:
        if conn.execute('SELECT to_regclass(%s)', (name,)).fetchone()[0] is None:
            return False
    for signature in REQUIRED_FUNCTIONS:
        if conn.execute('SELECT to_regprocedure(%s)', (signature,)).fetchone()[0] is None:
            return False
    return True


def run(conn, account, log=lambda event: None):
    """Drain the published 063 slices that are missing or replaced, then rebuild both pack sets in one snapshot."""
    if not schema_ready(conn):
        log({'module': 'business_analysis', 'status': 'skipped', 'error': 'BUSINESS_ANALYSIS_SCHEMA_NOT_READY'})
        return {'status': 'business_analysis_skipped', 'error': 'BUSINESS_ANALYSIS_SCHEMA_NOT_READY',
                'scopes': 0, 'records': 0, 'skipped': 0, 'as_of': None, 'erp_requests': 0}
    with conn.transaction():
        # One repeatable-read transaction per run: the replaced slices and the two rebuilt pack sets commit as one
        # snapshot, so a reader never sees new finance lines next to packs built from the previous ones.
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        candidates = conn.execute(CANDIDATE_SQL, (DATASET, account)).fetchall()
        records = 0
        skipped = 0
        for batch, scope, business_date, published_at in candidates:
            count = project_scope(conn, batch, account, scope, business_date, published_at, log)
            if count is None:
                skipped += 1
                continue
            records += count
            log({'scope_key': scope, 'batch': batch, 'status': 'projected', 'records': count})
        # Operations returns the as-of date both pack sets share; finance needs it as its month anchor.
        as_of = conn.execute('SELECT core.ba_refresh_operations(%s)', (account,)).fetchone()[0]
        conn.execute('SELECT core.ba_refresh_finance(%s, %s)', (account, as_of))
    return {'status': 'business_analysis_complete', 'scopes': len(candidates), 'records': records,
            'skipped': skipped, 'as_of': as_of.isoformat() if as_of else None, 'erp_requests': 0}


def main(argv=None):
    """Manual bootstrap and the daily projector entry; one run publishes every changed 063 slice."""
    parser = argparse.ArgumentParser(
        prog='business_analysis_project.py',
        description='Project published 063 finance slices and rebuild the business analysis packs. No ERP request.')
    parser.add_argument('--config', help='path to reporting_runtime.json (default: next to this script)')
    arguments = parser.parse_args(argv)
    os.umask(0o077)
    from reporting_project import resolve_authorization
    from tunnel import postgres_tunnel

    runtime = resolve_authorization(arguments.config)
    config_path = runtime['config_path']
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=TUNNEL_PORT), \
            psycopg.connect(**{**config['postgres'], 'port': TUNNEL_PORT}, autocommit=True) as conn:
        if not conn.execute("SELECT pg_try_advisory_lock(hashtextextended('yfn-business-analysis-project', 0))"
                            ).fetchone()[0]:
            raise PlanError('PROJECTION_ALREADY_RUNNING')
        summary = run(conn, config['source_account'], log=lambda event: print(json.dumps(event)))
        print(json.dumps(summary))
        return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(json.dumps({'status': 'failed', 'error': str(exc) if isinstance(exc, PlanError) else type(exc).__name__}))
        sys.exit(1)
