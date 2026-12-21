"""Scope, numeric precision, source identity and output validation."""
from __future__ import annotations

import csv
import json
import math
import os
import re
import tempfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

VERSION = '3.0.0'
TZ = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[1]
TABLES = ('sales', 'ad_daily', 'ad_details', 'inventory', 'domestic', 'ledger', 'transit',
          'promotions', 'listings', 'shops', 'coverage', 'regional_sales', 'fba_publications',
          'domestic_publications', 'transit_publication', 'parent_sales', 'returns', 'reviews', 'rates', 'prior_year', 'store_targets', 'target_registry', 'market_sales_days')
FILE_TABLES = TABLES[:11] + TABLES[15:]
METRICS = tuple('units orders sales actual_sales net_profit impressions clicks ad_spend ad_orders ad_sales refunds refund_amount returns'.split())
MONEY = frozenset('sales actual_sales net_profit ad_spend ad_sales refund_amount'.split())
AGE = tuple('age_0_30 age_31_60 age_61_90 age_91_180 age_over_180'.split())
FBA = tuple('available inbound reserved fc_transfer erp_awaiting_out erp_awaiting_shipment on_hand unsellable'.split()) + AGE
DOMESTIC = tuple('available_quantity inbound_quantity reserved_quantity reserved_fc_transfer erp_inbound_working erp_inbound_wait_shipped inventory_quantity defective_quantity po_quantity purchase_quantity'.split())
AD = tuple('impressions clicks cost ad_orders ad_sales daily_budget bid'.split())
NUMBERS = {'sales': METRICS, 'regional_sales': ('units', 'orders'), 'inventory': FBA, 'domestic': DOMESTIC,
           'ad_daily': AD + ('ad_spend',), 'ad_details': AD + ('ad_spend',),
           'listings': ('sale_price',), 'coverage': ('row_count', 'projected_rows'),
           'ledger': ('starting_balance', 'ending_balance', 'receipts', 'customer_shipments', 'customer_returns',
                      'vendor_returns', 'warehouse_transfers', 'found', 'lost', 'damaged', 'disposed',
                      'other_events', 'unknown_events', 'in_transit_between_warehouses'), 'transit': ('transit_days',)}
ROW_ID = ('batch_id', 'page_no', 'row_no')
PROMO_ID = ('source_account', 'market_id', 'kind', 'entity_key', 'batch_id', 'page_no', 'product_ordinal')
AD_KEY = tuple('source_account market_id business_date ad_type report_kind campaign_id group_id source_id target_id keyword_id match_type keyword_text expression search_term placement asin msku'.split())
DETAILS = tuple('bid_adjustment bid_adjustment_name source_expression expression_value resolved_expression resolved_expression_value'.split())
AD_DRILL = frozenset(('keyword', 'target', 'search_keyword', 'search_target', 'search_term'))
AD_ENRICH = frozenset(('placement', 'target', 'keyword', 'campaign'))
IDENTIFIERS = frozenset(('asin', 'msku', 'sku', 'fnsku', 'warehouse_id', 'batch_id', 'page_no', 'row_no', 'ordinal',
                        'source_account', 'market_id', 'campaign_id', 'group_id', 'source_id', 'target_id',
                        'keyword_id', 'listing_id', 'product_ordinal', 'shipment_id'))
DATE_FIELDS = dict.fromkeys(('sales', 'regional_sales', 'ad_daily', 'ad_details', 'coverage', 'market_sales_days'), 'business_date')
DATE_FIELDS.update(ledger='report_date', transit='received_date', parent_sales='business_date', returns='return_day', reviews='review_day')
MISSING = frozenset(('', '-', 'null', 'none', 'na', 'n/a'))


def number(value):
    if value is None or isinstance(value, str) and value.strip().casefold() in MISSING:
        return None
    if not isinstance(value, (str, int, Decimal, float)) or isinstance(value, bool):
        raise ValueError('Expected a finite numeric value')
    try:
        result = Decimal(str(value).strip())
    except InvalidOperation:
        raise ValueError('Invalid numeric value') from None
    if not result.is_finite():
        raise ValueError('Expected a finite numeric value')
    return result


def to_optional_float(value):
    result = number(value)
    if result is None:
        return None
    result = float(result)
    if not math.isfinite(result):
        raise ValueError('Value is outside the finite float range')
    return result


def clean(value):
    if value is None:
        return None
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        raise ValueError('Expected a string or integer identifier')
    return str(value).strip() or None


def upper(value):
    value = clean(value)
    return value.upper() if value is not None else None


def iso(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Expected an ISO date (YYYY-MM-DD)')
    return date.fromisoformat(value)


def add_identity(parser):
    for flag in ('source-account', 'market', 'asin'):
        parser.add_argument('--' + flag, required=True)
    parser.add_argument('--as-of')


def identity(args):
    d = iso(args.as_of) if args.as_of is not None else datetime.now(TZ).date() - timedelta(days=1)
    account, market, asin = clean(args.source_account), clean(args.market), upper(args.asin)
    if not all((account, market, asin)):
        raise ValueError('Account, market and child ASIN cannot be blank')
    return dict(source_account=account, market_id=market, asin=asin, as_of=d.isoformat())


def metadata(scope, adapter, fetched_at=None):
    d = iso(scope['as_of'])
    return dict(scope, window_start=(d-timedelta(days=90)).isoformat(), window_end=d.isoformat(),
                business_timezone='Asia/Shanghai', fetched_at=fetched_at, adapter=adapter)


def status(reason=None, *, empty=False):
    return {'state': 'unavailable' if reason is not None else 'empty' if empty else 'available', 'reason': reason}


def latest_snapshot(rows):
    timestamps = []
    for row in rows:
        value = row.get('published_at')
        if not value:
            continue
        try:
            stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
        except (AttributeError, ValueError):
            continue
        timestamps.append(stamp.astimezone(TZ) if stamp.tzinfo else stamp.replace(tzinfo=TZ))
    return max(timestamps).isoformat() if timestamps else None


def json_read(path):
    def no_constant(name):
        raise ValueError(f'Unsupported JSON constant: {name}')
    def unique(items):
        result = dict(items)
        if len(result) != len(items):
            raise ValueError('Duplicate JSON object key')
        return result
    return json.loads(Path(path).read_text(encoding='utf-8-sig'), parse_float=Decimal,
                      parse_constant=no_constant, object_pairs_hook=unique)


def json_text(data):
    def encode(value):
        if isinstance(value, Decimal):
            return str(value)
        if isinstance(value, (date, datetime)):
            return value.isoformat()
        raise TypeError(type(value).__name__)
    return json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2, default=encode) + '\n'


def preflight(paths, overwrite, inputs=()):
    resolved = [Path(p).resolve() for p in paths]
    if len(set(resolved)) != len(resolved) or set(resolved).intersection(Path(p).resolve() for p in inputs if p):
        raise ValueError('Output paths must be distinct from each other and from all input paths')
    for path in resolved:
        if path == ROOT or ROOT in path.parents or path.suffix.casefold() == '.zip':
            raise ValueError('Runtime outputs must be outside the installed package and cannot be ZIP archives')
        if path.exists() and (not overwrite or not path.is_file()):
            raise FileExistsError(f'Output already exists: {path.name}')
    return resolved


def write_outputs(items, overwrite):
    staged = []
    try:
        for path, content in items:
            path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=path.parent, delete=False) as handle:
                staged.append((Path(handle.name), path))
                handle.write(content)
        for temp, path in staged:
            if overwrite:
                os.replace(temp, path)
            else:
                os.link(temp, path)
    finally:
        for temp, _ in staged:
            temp.unlink(missing_ok=True)


def table_file(path):
    path = Path(path)
    if path.suffix.casefold() == '.json':
        rows = json_read(path)
        return objects(rows.get('rows') if isinstance(rows, dict) else rows)
    if path.suffix.casefold() != '.csv':
        raise ValueError('Use a .csv or .json input')
    with path.open(encoding='utf-8-sig', newline='') as handle:
        reader = csv.DictReader(handle, strict=True)
        if not reader.fieldnames or any(not h for h in reader.fieldnames) or len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError('CSV requires distinct nonblank headers')
        rows = list(reader)
    if any(None in r or None in r.values() for r in rows):
        raise ValueError('CSV row length does not match the header')
    return rows


def objects(value):
    if not isinstance(value, list) or not all(isinstance(row, dict) for row in value):
        raise ValueError('Expected an array of row objects')
    return value


def key_if_present(row, fields):
    key = tuple(row.get(k) for k in fields)
    return None if any(v is None or v == '' for v in key) else key


def dedup(rows, fields, label):
    seen, answer = {}, []
    for row in rows:
        key = key_if_present(row, fields)
        if key is not None and key in seen:
            if seen[key] != row:
                raise ValueError(f'{label}: conflicting duplicate source row')
            continue
        if key is not None:
            seen[key] = row
        answer.append(row)
    return answer


def normalize_table(rows, name, scope, file_mode):
    clean_rows = []
    d = iso(scope['as_of'])
    for raw in rows:
        row = dict(raw)
        if file_mode and 'source_account' not in row:
            row['source_account'] = scope['source_account']
        account = clean(row.get('source_account'))
        if account != scope['source_account']:
            if file_mode or account is None:
                raise ValueError(f'{name}: invalid or conflicting source_account')
            continue
        for k in IDENTIFIERS.intersection(row):
            row[k] = clean(row[k])
        if 'asin' in row:
            row['asin'] = upper(row['asin'])
        if name in ('sales', 'regional_sales', 'inventory', 'domestic', 'ledger', 'listings', 'promotions', 'returns', 'reviews') and row.get('asin') != scope['asin']:
            continue
        if name in ('listings', 'promotions', 'ad_daily', 'ad_details', 'parent_sales', 'returns', 'reviews', 'store_targets', 'target_registry', 'market_sales_days') and row.get('market_id') != scope['market_id']:
            continue
        if name in ('sales', 'regional_sales'):
            # Missing tags in explicitly named legacy ASIN sales exports refer to this source only.
            required = {'interface_code': '072', 'source_key': 'salesAnalysis', 'dimension': 'asin'}
            if file_mode:
                for field, expected in required.items():
                    row.setdefault(field, expected)
            if not all(clean(row.get(k)) == v if k != 'dimension' else (clean(row.get(k)) or '').casefold() == v for k, v in required.items()):
                if file_mode and any(k not in raw for k in required):
                    raise ValueError('Ambiguous legacy sales source metadata')
                continue
            row.update(required)
            if not row.get('market_id'):
                raise ValueError('ASIN sales row has no market_id')
        if name in DATE_FIELDS:
            field = DATE_FIELDS[name]
            if name == 'transit' and (not row.get(field) or row.get('exclusion_reason')):
                continue
            if not row.get(field) or not d-timedelta(days=90) <= iso(row[field]) <= d:
                continue
        for field in NUMBERS.get(name, ()):
            if field in row:
                try:
                    row[field] = number(row[field])
                except ValueError as exc:
                    raise ValueError(f'{name}.{field}: {exc}') from exc
        if 'currency' in row:
            row['currency'] = upper(row['currency'])
        if name == 'promotions':
            # The source shop join may multiply the same event/product with different labels.
            row.pop('shop_name', None)
            row.pop('country', None)
        if name in ('ad_daily', 'ad_details'):
            row['ad_type'] = upper(row.get('ad_type'))
            kind = (clean(row.get('report_kind')) or '').lower()
            row['report_kind'] = kind
            if name == 'ad_details' and kind not in AD_ENRICH:
                continue
            if kind not in AD_DRILL | {'campaign', 'placement', 'product'} or not row.get('ad_type') or not row.get('campaign_id'):
                raise ValueError(f'{name}: ad row is missing report or campaign identity')
            cost, alias = row.get('cost'), row.pop('ad_spend', None)
            if cost is not None and alias is not None and cost != alias:
                raise ValueError(f'{name}: cost conflicts with same-row ad_spend alias')
            row['cost'] = cost if cost is not None else alias
        clean_rows.append(row)
    if name == 'promotions':
        key = PROMO_ID
    elif name in ('ledger', 'inventory', 'domestic'):
        key = ('batch_id', 'page_no', 'ordinal')
    elif name == 'transit':
        key = ('source_account', 'shipment_id')
    else:
        key = ROW_ID
    return dedup(clean_rows, key, name)


def ad_links(rows, target):
    for kind in ('product', None):
        links = {(r['ad_type'], r['campaign_id'], r.get('group_id')) for r in rows
                 if r.get('asin') == target and (not kind or r['report_kind'] == kind)}
        if links:
            return links
    return set()


def linked(row, target, links):
    if row.get('asin') not in (None, target):
        return False
    return any(row['ad_type'] == ad and row['campaign_id'] == campaign and
               (row['report_kind'] in ('campaign', 'placement') or None in (row.get('group_id'), group) or
                row.get('group_id') == group) for ad, campaign, group in links)


def ad_natural(row):
    kind = row['report_kind']
    if kind == 'keyword' and not (row.get('keyword_id') or row.get('keyword_text') or row.get('source_id')):
        raise ValueError('Natural advertising identity requires a keyword discriminator')
    if kind == 'target' and not (row.get('target_id') or row.get('expression') or row.get('source_id')):
        raise ValueError('Natural advertising identity requires a target discriminator')
    if kind == 'placement' and not row.get('placement'):
        raise ValueError('Natural placement identity requires placement')
    return tuple(row.get(k) for k in AD_KEY)


def enrich_ad(daily, details, target, file_mode=False):
    links = ad_links(daily, target)
    rows = [dict(r) for r in daily if linked(r, target, links)]
    by_id = {key_if_present(r, ROW_ID): r for r in rows if key_if_present(r, ROW_ID)}
    by_key = defaultdict(list)
    if file_mode and details:
        for r in rows:
            if r['report_kind'] in AD_ENRICH:
                by_key[ad_natural(r)].append(r)
    compact = lambda r: tuple(r.get(k) for k in ('ad_type','report_kind','business_date','campaign_id','group_id','keyword_id','target_id','placement','currency'))
    daily_keys = {compact(r):r for r in rows}
    used = set()
    for detail in details:
        if not linked(detail, target, links):
            continue
        rid = key_if_present(detail, ROW_ID)
        match = by_id.get(rid) if rid else daily_keys.get(compact(detail))
        if file_mode and match is None:
            matches = [r for r in by_key[ad_natural(detail)] if not (rid and key_if_present(r, ROW_ID))]
            if len(matches) > 1:
                raise ValueError('Ambiguous natural ad detail match')
            match = matches[0] if matches else None
        if match is None:
            continue
        if id(match) in used:
            raise ValueError('More than one detail row matches the same advertising fact')
        used.add(id(match))
        for field in set(detail) & set(match) - set(DETAILS) - {'state', 'serving_status'}:
            if detail[field] is not None and match[field] is not None and detail[field] != match[field]:
                raise ValueError(f'Ad detail conflicts with daily fact field {field}')
        match.update({f: detail[f] for f in (*DETAILS, 'serving_status', 'state') if detail.get(f) is not None})
    for row in rows:
        row['source_report_kind'] = row['report_kind']
        if row['report_kind'] in ('search_target', 'search_keyword'):
            row['report_kind'] = 'search_term'
    return rows


BUCKETS = {'fba_inbound': 'inbound', 'fc_transfer': 'fc_transfer', 'domestic_available': 'available_quantity',
           'domestic_po': 'po_quantity', 'domestic_purchase': 'purchase_quantity'}


def relay_plan(raw, scope):
    result = {}
    for item in objects(raw):
        r = dict(item)
        if not isinstance(r.get('plan_id'), str):
            raise ValueError('Relay plan_id must be a non-empty string')
        if 'lot_id' in r and (not isinstance(r['lot_id'], str) or not r['lot_id'].strip()):
            raise ValueError('Relay lot_id must be a non-empty string when supplied')
        if 'lot_id' in r:
            r['lot_id'] = r['lot_id'].strip()
        for flag in ('disjoint_confirmed', 'split_delivery'):
            if type(r.setdefault(flag, False)) is not bool:
                raise ValueError(f'Relay {flag} must be a JSON boolean')
        if r['split_delivery'] and 'lot_id' not in r:
            raise ValueError('Relay split_delivery requires lot_id')
        for k in ('plan_id', 'source_account', 'warehouse_id'):
            r[k] = clean(r.get(k))
        r['asin'], r['region'] = upper(r.get('asin')), upper(r.get('region'))
        bucket = r.get('source_bucket')
        r['quantity'] = number(r.get('quantity'))
        if (not r['plan_id'] or r['plan_id'] in result or r['source_account'] != scope['source_account'] or
                r['asin'] != scope['asin'] or not r['region'] or bucket not in BUCKETS or
                r['quantity'] is None or r['quantity'] <= 0 or type(r.get('confirmed')) is not bool or
                bucket.startswith('domestic_') and not r['warehouse_id']):
            raise ValueError('Invalid or duplicate relay plan allocation')
        iso(r.get('available_date'))
        result[r['plan_id']] = r
    return [result[k] for k in sorted(result)]


def recent_actions(raw, d):
    results = []
    for item in objects(raw):
        when = iso(item.get('action_date'))
        review = iso(item['review_after']) if 'review_after' in item else when + timedelta(days=3)
        if (when > d+timedelta(days=1) or review < when or type(item.get('executed')) is not bool or
                item.get('action_type') not in ('bid_change', 'budget_change', 'price_change', 'target_change', 'other') or
                not isinstance(item.get('description'), str) or not item['description'].strip()):
            raise ValueError('Invalid recent action')
        row = {k: clean(item.get(k)) for k in ('campaign_id', 'group_id', 'target_id', 'keyword_id', 'search_term')}
        results.append(dict(row, action_date=when.isoformat(), action_type=item['action_type'],
                            description=item['description'], executed=item['executed'], review_after=review.isoformat()))
    return results


def normalize(bundle, scope, file_mode=False):
    if not isinstance(bundle, dict) or bundle.get('schema_version') not in ('2.0.0', VERSION):
        raise ValueError('Expected a supported mart bundle schema')
    meta = bundle.get('meta')
    if not isinstance(meta, dict) or any(meta.get(k) != v for k, v in scope.items()):
        raise ValueError('Bundle identity/date differs from explicitly requested scope')
    if meta.get('window_end') != scope['as_of'] or not iso(meta['window_start']) <= iso(scope['as_of']):
        raise ValueError('Invalid bounded bundle metadata')
    tables, statuses = {}, {}
    for name in TABLES:
        rows = objects(bundle['tables'].get(name, []))
        state = bundle['table_status'].get(name, status('not_provided'))
        if (not isinstance(state, dict) or state.get('state') not in ('available', 'empty', 'unavailable') or
                'reason' not in state or state['state'] == 'unavailable' and (not state['reason'] or rows) or
                state['state'] == 'empty' and rows):
            raise ValueError(f'{name}: invalid table availability')
        statuses[name] = dict(state)
        if state['state'] == 'available' and not rows:
            statuses[name]['state'] = 'empty'
        tables[name] = normalize_table(rows, name, scope, file_mode)
    if statuses['sales']['state'] == 'unavailable':
        raise ValueError('Core sales input unavailable')
    if not file_mode and meta.get('adapter') != 'files' and statuses['coverage']['state'] == 'unavailable':
        raise ValueError('Bundle core coverage input unavailable')
    if file_mode:
        tables['regional_sales'] = [{k: r[k] for k in ('source_account', 'market_id', 'asin', 'business_date',
                                     'batch_id', 'page_no', 'row_no', 'scope_key', 'published_at', 'interface_code',
                                     'source_key', 'dimension', 'units', 'orders') if k in r} for r in tables['sales']]
        statuses['regional_sales'] = status(empty=not tables['regional_sales'])
    tables['sales'] = [r for r in tables['sales'] if r['market_id'] == scope['market_id']]
    parent_keys = {x.strip() for r in tables['sales'] for x in str(r.get('parent_asin') or '').split(',') if x.strip()}
    currencies={r.get('currency') for r in tables['sales']}
    currency=next(iter(currencies)) if len(currencies)==1 else None
    tables['parent_sales'] = [r for r in tables['parent_sales'] if currency and r.get('currency')==currency
                             and parent_keys.intersection(x.strip() for x in str(r.get('parent_asin') or '').split(','))]
    tables['product_links'] = [r for r in tables['ad_daily'] if r['report_kind']=='product' and currency and r.get('currency')==currency]
    links=ad_links(tables['product_links'],scope['asin'])
    tables['target_history'] = [r for r in tables['ad_daily'] if r['report_kind'] in ('keyword','target')
                                and r.get('currency')==currency and linked(r,scope['asin'],links)]
    tables['ad_daily'] = enrich_ad(tables['ad_daily'], tables['ad_details'], scope['asin'], file_mode)
    out = {'schema_version': VERSION, 'meta': metadata(scope, meta['adapter'], meta['fetched_at']),
           'tables': tables, 'table_status': statuses}
    if 'warehouse_regions' in bundle:
        out['warehouse_regions'] = normalize_regions(bundle['warehouse_regions'], scope)
    if 'relay_plan' in bundle:
        out['relay_plan'] = relay_plan(bundle['relay_plan'], scope)
    return out


def normalize_regions(raw, scope):
    return [dict(source_account=r['source_account'], warehouse_id=clean(r.get('warehouse_id')), region=upper(r.get('region')))
            for r in objects(raw) if r.get('source_account') == scope['source_account'] and clean(r.get('warehouse_id')) and upper(r.get('region'))]


def load_inputs(args, scope):
    files = {name: getattr(args, name) for name in FILE_TABLES if getattr(args, name) is not None}
    if args.bundle:
        if files:
            raise ValueError('Do not mix bundle and per-table inputs')
        result = normalize(json_read(args.bundle), scope)
    else:
        if 'sales' not in files:
            raise ValueError('Provide --bundle or --sales')
        result = normalize(dict(schema_version=VERSION, meta=metadata(scope, 'files'),
                                tables={k: table_file(files[k]) if k in files else [] for k in TABLES},
                                table_status={k: status(None if k in files else 'not_provided') for k in TABLES}), scope, True)
    if args.relay_plan:
        candidate = relay_plan(json_read(args.relay_plan), scope)
        if 'relay_plan' in result and result['relay_plan'] != candidate:
            raise ValueError('Bundle and --relay-plan disagree')
        result['relay_plan'] = candidate
    return result
