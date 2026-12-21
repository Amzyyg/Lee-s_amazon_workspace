"""Creation-day purchase history. --start and --end are inclusive, dry unless --live.

Live requires --proof pointing to an independently verified JSON record with
validated=true, source_account, code, id, created_day (ISO), creation_field,
code_match and date_match. Each match contains interface, source_account,
query_type, criteria (filters only) and the returned row.
First request just that day. Other windows require all its published scopes.
"""
import argparse
import json
import os
import sys
from contextlib import ExitStack
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from itertools import groupby
from pathlib import Path

from raw_backfill import (ADVISORY_PREFIX, PORT_BASE, error_code, market_scope,
                          read_runtime, release_advisory)
from raw_coordination import endpoint_key, file_lock
from raw_plan import (PlanError, base_requests, dependency_requests, get, load_contracts,
                      page_request, pagination_step, records, scope_key, validate_request)

FIRST, LAST = date(2026, 6, 15), date(2026, 12, 15)
# docs/原始层接口更新策略.md, rows 122, 120 and 116.
CREATED = {
    '122': ('createStartDate', 'createEndDate', 'datetime'),
    '120': ('createdStartDate', 'createdEndDate', 'date'),
    '116': ('beginCreatedAt', 'endCreatedAt', 'date'),
}
# The dated business-row CSVs in exports/数据库导出-20261205 and the API field
# descriptions in tmp/数据盘点-20261212/07-接口字段.md agree on these response fields.
CREATION_FIELD = {'122': 'createdAt', '120': 'createdAt', '116': 'createdAt'}
CHILDREN = {'122': ('121',), '120': ('119', '129'), '116': ('115',)}
PHASE = 'purchase-create-v1'


@dataclass
class Request:
    spec: dict
    day: date
    body: dict
    market: str
    parent_row: dict = None

    def __post_init__(self):
        self.first_page = page_request(self.spec, self.body, 1, 0)
        validate_request(self.spec, self.first_page)
        self.scope_base, key = scope_key(self.spec, self.body, self.day)
        self.scope = PHASE + ':' + key


def purchase_specs(runtime):
    catalog = load_contracts()
    specs = {}
    for parent, children in CHILDREN.items():
        for interface in (parent, *children):
            spec = dict(catalog[interface])
            overrides = runtime.get('overrides', {}).get(interface, {})
            if set(overrides) - {'interval_seconds', 'lookback_days', 'method', 'encoding', 'entity_key', 'blocked'}:
                raise PlanError('INVALID_CONTRACT_OVERRIDE')
            spec.update(overrides)
            if spec['blocked']:
                raise PlanError('CONTRACT_UNRESOLVED_' + interface)
            if interface == parent:
                start, end, fmt = CREATED[parent]
                spec.update(date_fields=[start, end], date_formats=[fmt, fmt])
            elif spec['dependency']['parent'] != parent:
                raise PlanError('PURCHASE_PARENT_MISMATCH')
            specs[interface] = spec
    return specs


def plan(start, end, specs, runtime, markets):
    if not FIRST <= start <= end <= LAST:
        raise PlanError('INVALID_PURCHASE_WINDOW')
    requests = []
    for offset in range((end - start).days + 1):
        day = start + timedelta(days=offset)
        for parent in CREATED:
            spec = specs[parent]
            for body, market in base_requests(spec, runtime, markets, day):
                requests.append(Request(spec, day, body, market))
    return requests


def details(parent, rows, specs, runtime):
    seen = set()
    for row in rows:
        for interface in CHILDREN[parent.spec['id']]:
            spec = specs[interface]
            for body in dependency_requests(spec, row, runtime):
                request = Request(spec, parent.day, body, None, row)
                key = (interface, request.scope)
                if key in seen:
                    raise PlanError('SOURCE_ENTITY_KEY_DUPLICATE')
                seen.add(key)
                yield request


def source_id(value):
    if type(value) is int or isinstance(value, str):
        value = str(value)
        if value.isascii() and value.isdecimal():
            return value
    raise PlanError('SOURCE_ENTITY_KEY_MISSING')


def source_code(value):
    if not isinstance(value, str) or not value.strip() or value != value.strip():
        raise PlanError('SOURCE_ENTITY_KEY_MISSING')
    return value


def creation_day(row, interface):
    field = CREATION_FIELD.get(interface)
    if field is None:
        raise PlanError('CREATION_FIELD_UNVERIFIED_' + interface)
    stamp = row.get(field)
    try:
        created = datetime.strptime(stamp, '%Y-%m-%d %H:%M:%S')
    except (TypeError, ValueError):
        raise PlanError('CREATION_TIMESTAMP_INVALID_' + interface) from None
    if created.isoformat(sep=' ') != stamp:
        raise PlanError('CREATION_TIMESTAMP_INVALID_' + interface)
    return created.date()


def validate_proof(proof, account):
    if (not isinstance(proof, dict) or proof.get('validated') is not True
            or not account or proof.get('source_account') != account
            or proof.get('creation_field') != CREATION_FIELD.get('122')
            or '122' not in CREATION_FIELD):
        raise PlanError('VALIDATED_SAMPLE_REQUIRED')
    code = source_code(proof.get('code'))
    source_id(proof.get('id'))
    try:
        day = date.fromisoformat(proof.get('created_day'))
    except (TypeError, ValueError):
        raise PlanError('SAMPLE_DAY_INVALID') from None
    if day.isoformat() != proof['created_day']:
        raise PlanError('SAMPLE_DAY_INVALID')
    if not FIRST <= day <= LAST:
        raise PlanError('SAMPLE_OUTSIDE_WINDOW')
    start, end, _ = CREATED['122']
    stamp = None
    for key, query_type, criteria in (
            ('code_match', 'exact_code', {'codeList': [code]}),
            ('date_match', 'creation_day', {start: f'{day} 00:00:00', end: f'{day} 23:59:59'})):
        match = proof.get(key)
        if (not isinstance(match, dict) or match.get('interface') != '122'
                or match.get('source_account') != account or match.get('query_type') != query_type
                or match.get('criteria') != criteria or not isinstance(match.get('row'), dict)):
            raise PlanError('SAMPLE_QUERY_MISMATCH')
        row = match['row']
        if not matches_sample(row, proof, day) or (stamp is not None and row[proof['creation_field']] != stamp):
            raise PlanError('SAMPLE_MISMATCH')
        stamp = row[proof['creation_field']]
    return day


def matches_sample(row, proof, day):
    return (row.get('code') == proof['code'] and source_id(row.get('id')) == source_id(proof['id'])
            and creation_day(row, '122') == day)


def validate_parent_page(request, payload, rows, page, ids, codes):
    interface = request.spec['id']
    if interface not in CREATION_FIELD:
        raise PlanError('CREATION_FIELD_UNVERIFIED_' + interface)
    response_page = get(payload, 'data.page')
    # 116 exports use page 0 on empty first-page results.
    empty_delivery = (interface == '116' and page == 1 and response_page == 0
                      and get(payload, 'data.total') == 0 and not rows)
    if type(response_page) is not int or (response_page != page and not empty_delivery):
        raise PlanError('PAGE_MISMATCH')
    for row, _ in rows:
        day = creation_day(row, interface)
        if day != request.day or not FIRST <= day <= LAST:
            raise PlanError('CREATION_DAY_MISMATCH_' + interface)
        document_id, code = source_id(row.get('id')), source_code(row.get('code'))
        if document_id in ids or code in codes:
            raise PlanError('SOURCE_ENTITY_KEY_DUPLICATE')
        ids.add(document_id)
        codes.add(code)


def detail_items(document, field):
    items = document.get(field)
    if not isinstance(items, list) or not items or any(not isinstance(item, dict) for item in items):
        raise PlanError('DETAIL_ITEMS_INVALID')
    return items


def validate_detail(request, records_):
    interface = request.spec['id']
    if interface == '129':
        seen = set()
        for row, _ in records_:
            key = (source_code(row.get('poCode')), source_code(row.get('sku')))
            if key in seen:
                raise PlanError('SOURCE_ENTITY_KEY_DUPLICATE')
            seen.add(key)
        return

    document = records_[0][0]
    parent = request.parent_row
    document_id, code = source_id(parent['id']), parent['code']
    if interface == '121':
        if (('id' in document and source_id(document['id']) != document_id)
                or ('code' in document and document['code'] != code)):
            raise PlanError('DETAIL_PARENT_MISMATCH')
        products = {source_code(item.get('product')) for item in detail_items(document, 'procureItemVos')}
        # The 121 raw export carries purchase order ID and code on the
        # warehouse items, while the top-level items omit both links.
        items = [item for warehouse in detail_items(document, 'warehouseProcureItemVos')
                 for item in detail_items(warehouse, 'procureItemVos')]
        sku_field = 'product'
        if products != {source_code(item.get(sku_field)) for item in items}:
            raise PlanError('DETAIL_ITEMS_MISMATCH')
    else:
        if source_id(document.get('id')) != document_id or document.get('code') != code:
            raise PlanError('DETAIL_PARENT_MISMATCH')
        item_field, sku_field = {'115': ('lotnoItemVOList', 'product'),
                                 '119': ('planItemVoList', 'sku')}[interface]
        items = detail_items(document, item_field)

    seen = set()
    for item in items:
        if source_id(item.get('fid')) != document_id or (interface == '121' and item.get('code') != code):
            raise PlanError('DETAIL_PARENT_MISMATCH')
        source_code(item.get(sku_field))
        line_id = source_id(item.get('id'))
        if line_id in seen:
            raise PlanError('SOURCE_ENTITY_KEY_DUPLICATE')
        seen.add(line_id)


def process_window(conn, api, state, requests, specs, runtime, markets, proof, account):
    pilot = validate_proof(proof, account)

    def process_day(units, verify_only):
        with day_locks(conn, state, account, specs), conn.transaction():
            batches = [published_batch(conn, account, unit) for unit in units]
            replay = all(batches)
            if verify_only and not replay:
                raise PlanError('COMPLETE_PILOT_REQUIRED')
            for parent, batch in zip(units, batches):
                sample = proof if parent.day == pilot and parent.spec['id'] == '122' else None
                rows = capture_scope(conn, api, account, parent, sample, batch if replay else None)
                for child in details(parent, rows, specs, runtime):
                    child_batch = published_batch(conn, account, child) if replay else None
                    if replay and child_batch is None:
                        raise PlanError('COMPLETE_DAY_REQUIRED')
                    capture_scope(conn, api, account, child, None, child_batch)

    if requests[0].day != pilot or requests[-1].day != pilot:
        process_day(plan(pilot, pilot, specs, runtime, markets), True)
    for _, units in groupby(requests, key=lambda request: request.day):
        process_day(list(units), False)


def day_locks(conn, state, account, specs):
    with ExitStack() as locks:
        for interface in sorted(specs):
            key = endpoint_key(account, specs[interface]['endpoint'])
            locks.enter_context(file_lock(state / ('raw-endpoint-' + key + '.lock')))
            advisory = ADVISORY_PREFIX + key
            if not conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))',
                                (advisory,)).fetchone()[0]:
                raise PlanError('SAME_INTERFACE_RUNNING')
            locks.callback(release_advisory, conn, advisory)
        return locks.pop_all()


def published_batch(conn, account, request):
    result = conn.execute(
        'SELECT c.batch_id FROM raw.current_batch c JOIN raw.collection_batch b '
        'USING (batch_id,dataset,source_account,scope_key) '
        'WHERE c.dataset=%s AND c.source_account=%s AND c.scope_key=%s '
        "AND b.scope->'day_atomic'='true'::jsonb AND b.scope->>'creation_day'=%s",
        (request.spec['dataset'], account, request.scope, request.day.isoformat())).fetchone()
    return result[0] if result else None


def capture_scope(conn, api, account, request, sample, batch):
    from psycopg import sql
    import simplejson
    from raw_collect import jsonb, redact

    replay = batch is not None
    spec = request.spec
    table = sql.Identifier('raw', spec['table'])
    if replay:
        query = sql.SQL('SELECT page_no,payload::text FROM {} WHERE batch_id=%s ORDER BY page_no').format(table)
        stored = iter(conn.execute(query, (batch,)))
    else:
        metadata = {'phase_id': PHASE, 'scope_base': request.scope_base, 'request': request.body,
                    'policy': spec['policy'], 'creation_day': request.day.isoformat(),
                    'date_is_filter': spec['policy'] == 'E', 'day_atomic': True}
        batch = conn.execute(
            'INSERT INTO raw.collection_batch(dataset,source_account,scope_key,endpoint,market_id,business_date,scope) '
            'VALUES (%s,%s,%s,%s,%s,NULL,%s) RETURNING batch_id',
            (spec['dataset'], account, request.scope, spec['endpoint'], request.market, jsonb(metadata))).fetchone()[0]

    page, cursor, count, expected = 1, 0, 0, None
    rows, ids, codes = [], set(), set()
    while True:
        body = page_request(spec, request.body, page, cursor)
        if replay:
            previous = next(stored, None)
            if previous is None or previous[0] != page:
                raise PlanError('PAGINATION_INCOMPLETE')
            status, clean = 200, simplejson.loads(previous[1], use_decimal=True)
        else:
            status, payload = api.page(spec, body)
            clean, paths = redact(payload)
        if status != 200 or clean.get('code') != 200:
            raise PlanError('UPSTREAM_ERROR')
        current = records(spec, clean)
        if spec['dependency']:
            validate_detail(request, current)
        else:
            validate_parent_page(request, clean, current, page, ids, codes)
            rows.extend(row for row, _ in current)
        done, count, expected, cursor = pagination_step(spec, clean, current, count, expected, page, cursor)
        if not replay:
            conn.execute(sql.SQL('INSERT INTO {}(batch_id,page_no,request_parameters,payload,http_status,'
                                 'response_code,redacted_paths,source_row_count) '
                                 'VALUES (%s,%s,%s,%s,%s,%s,%s,%s)').format(table),
                         (batch, page, jsonb(body), jsonb(clean), status, str(clean['code']), paths, len(current)))
        if done:
            break
        page += 1
    if sample and not any(matches_sample(row, sample, request.day)
                          and row[sample['creation_field']] == sample['date_match']['row'][sample['creation_field']]
                          for row in rows):
        raise PlanError('PILOT_SAMPLE_MISSING')
    if replay:
        if next(stored, None) is not None:
            raise PlanError('PAGINATION_INCOMPLETE')
    else:
        conn.execute("UPDATE raw.collection_batch SET status='published',finished_at=now(),page_count=%s,row_count=%s "
                     'WHERE batch_id=%s', (page, count, batch))
        conn.execute('INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES (%s,%s,%s,%s) '
                     'ON CONFLICT (dataset,source_account,scope_key) DO UPDATE '
                     'SET batch_id=excluded.batch_id,published_at=now()',
                     (spec['dataset'], account, request.scope, batch))
    return rows


def execute(start, end, proof):
    runtime = json.loads(Path(__file__).with_name('daily_runtime.json').read_text(encoding='utf-8-sig'))
    if runtime.get('execution_enabled') is not True or runtime.get('scope_confirmed') is not True:
        raise PlanError('EXECUTION_NOT_AUTHORIZED')
    if runtime['timezone'] != 'Asia/Shanghai':
        raise PlanError('TIMEZONE_NOT_VERIFIED')
    specs = purchase_specs(runtime)
    allowed = runtime.get('allowed_interfaces')
    if allowed is not None and not set(specs).issubset(allowed):
        raise PlanError('INTERFACE_NOT_RELEASED')
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    account, markets = config['source_account'], market_scope(config)
    validate_proof(proof, account)
    requests = plan(start, end, specs, runtime, markets)

    import psycopg
    from raw_collect import RawApi
    from tunnel import postgres_tunnel

    os.umask(0o077)
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)
    port = PORT_BASE + 122
    postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': port}
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=port), \
            psycopg.connect(**postgres, autocommit=True) as conn:
        if conn.execute('SELECT max(version) FROM core.schema_version').fetchone()[0] not in (2, 3):
            raise PlanError('SCHEMA_VERSION_MISMATCH')
        api = RawApi(config['erp'], state)

        process_window(conn, api, state, requests, specs, runtime, markets, proof, account)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start', required=True, type=date.fromisoformat)
    parser.add_argument('--end', required=True, type=date.fromisoformat)
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--proof')
    args = parser.parse_args(argv)
    try:
        if args.live:
            if not args.proof:
                raise PlanError('VALIDATED_SAMPLE_REQUIRED')
            execute(args.start, args.end, read_runtime(args.proof))
            print(json.dumps({'status': 'purchase_backfill_complete'}))
        else:
            requests = plan(args.start, args.end, purchase_specs({}), {}, [])
            print(json.dumps({'status': 'dry_plan', 'list_scopes': len(requests),
                              'requests': [{'interface': r.spec['id'], 'scope_key': r.scope,
                                            'first_page': r.first_page} for r in requests]}))
        return 0
    except Exception as exc:
        print(json.dumps({'status': 'incomplete', 'error': error_code(exc)}))
        return 1


if __name__ == '__main__':
    sys.exit(main())
