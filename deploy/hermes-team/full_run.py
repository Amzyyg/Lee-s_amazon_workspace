"""Fresh bounded seven-role readonly run: deterministic evidence pack, one native agent request per role.

Runs on the Hermes host inside the agent container, fed through stdin by step 24.
Collects fresh evidence with the installed erp_readonly query_rows/aggregate_rows only,
stores it privatly, then runs six specialist roles and one director as isolated
model_trial subprocesses (REVIEW_TASK, zero tools, one HTTP request each).
Generates but never sends any message.
"""
from __future__ import annotations
import datetime as dt
import decimal
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path


ROOT = Path('/opt/data/yfn-readonly-team')
sys.path.insert(0, str(ROOT / 'deps'))
sys.path.insert(0, str(ROOT))
import erp_readonly as m

BATCH = '20261031-full01'
RUN_DIR = ROOT / 'private/full-runs' / BATCH
TRIAL_SOURCE = Path(os.environ.get('HERMES_TRIAL_SOURCE', '/opt/data/yfn-readonly-team/private/full-runs/.model_trial.py'))
EXPECTED_SOURCE_SHA256 = 'e1e2a3b73ba544aa44e4dd6f55b98a60e877dca7fdcc9d785a2a2e844789c951'
TZ = dt.timezone(dt.timedelta(hours=8))
PAGE = 100
MAX_PAGES = 20
PACK_CAP = 20000
LEDGER_CAP = 14000
SECTION_MIN = 600
ROLE_CONTAINER_TIMEOUT = 210
ROLE_WAIT = ROLE_CONTAINER_TIMEOUT + 10
START = time.monotonic()
DEADLINE = START + 830  # keeps >=70s of the 900s container budget for evidence/bundle writes
METRICS = ['units', 'orders', 'sales', 'net_profit', 'ad_spend']
SITES = {'UK': 'UK', 'GB': 'UK', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES', 'DE': 'DE'}
SHOP_COUNTRIES = ['UK', 'GB', 'FR', 'IT', 'ES', 'DE']
PRIORITY = ['UK', 'FR', 'IT', 'ES', 'DE']
ROLE_CN = {'amazon-profit': '利润', 'amazon-operations': '运营', 'amazon-advertising': '广告',
           'amazon-inventory': '库存', 'amazon-experience': '体验', 'amazon-intelligence': '情报'}
SPECIALISTS = ['amazon-profit', 'amazon-operations', 'amazon-advertising',
               'amazon-inventory', 'amazon-experience', 'amazon-intelligence']
ROLE_SEC = {
    'amazon-profit': ['shops', 'site_coverage', 'sales_period', 'sales_yesterday', 'sales_asin7', 'coverage_072'],
    'amazon-operations': ['shops', 'site_coverage', 'sales_period', 'sales_yesterday', 'sales_asin7', 'coverage_072'],
    'amazon-advertising': ['shops', 'site_coverage', 'ads_types', 'ads_sp_detail', 'coverage_040', 'coverage_035', 'coverage_038'],
    'amazon-inventory': ['shops', 'site_coverage', 'fba', 'fba_asin', 'domestic', 'fba_pub107', 'transit'],
    'amazon-experience': ['shops', 'site_coverage', 'returns', 'reviews', 'review_pub'],
    'amazon-intelligence': ['shops', 'site_coverage', 'market', 'traffic_pub', 'keyword', 'competitor', 'top100'],
}
EV = []
IDS = {}
GAPS = []
SCHEMAS = {}
SEC = {}
ATTEMPTED = []


def err(ex):
    if isinstance(ex, m.InputError):
        return {'error': str(ex)}
    state = getattr(ex, 'sqlstate', None)
    return {'error': 'readonly_source_unavailable',
            'sqlstate': state if isinstance(state, str) and re.fullmatch('[A-Z0-9]{5}', state) else None}


def utc_now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def prog(**kw):
    print(json.dumps({'progress': kw}, ensure_ascii=False), flush=True)


def dec(v):
    if v is None or isinstance(v, bool):
        return None
    try:
        return decimal.Decimal(str(v))
    except (decimal.InvalidOperation, ValueError):
        return None


def dsum(values):
    xs = [x for x in (dec(v) for v in values) if x is not None]
    return sum(xs, decimal.Decimal(0)) if xs else None


def fnum(v):
    v = dec(v)
    if v is None:
        return 'null'
    return format(v.normalize(), 'f')


def write600(path, text):
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(text)


def write_over(path, text):
    tmp = Path(str(path) + '.tmp')
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    os.chmod(path, 0o600)


def fields(name):
    if name not in SCHEMAS:
        try:
            with m.connection() as conn:
                SCHEMAS[name] = m.schema_for(conn, name)
        except Exception as ex:  # noqa: BLE001 - recorded, never fatal
            SCHEMAS[name] = {}
            GAPS.append({'stage': 'schema', 'dataset': name, 'error': err(ex)})
    return SCHEMAS[name]


def pick(schema, names, limit=None):
    out = [n for n in names if n in schema]
    return out if limit is None else out[:limit]


def _pages(key, dataset, request, fn, pages=MAX_PAGES):
    eid = 'E%02d' % (len(EV) + 1)
    IDS[key] = eid
    rows, warnings, errors, meta = [], [], [], []
    has_more, capped = False, False
    offset, offset_limit = 0, PAGE * pages
    for _ in range(pages):
        try:
            r = fn(offset)
        except Exception as ex:  # noqa: BLE001 - keep partial evidence
            errors.append(err(ex))
            break
        if not isinstance(r, dict) or 'error' in r:
            body = r if isinstance(r, dict) else {}
            errors.append({'error': body.get('error', 'readonly_source_unavailable'), 'sqlstate': body.get('sqlstate')})
            break
        got = r.get('rows') or []
        rows.extend(got)
        for w in r.get('warnings') or []:
            if w not in warnings:
                warnings.append(w)
        meta.append({'offset': offset, 'returned': r.get('returned'), 'has_more': r.get('has_more'),
                     'retrieved_at': r.get('retrieved_at')})
        has_more = bool(r.get('has_more'))
        # The server can return fewer rows than the page limit (45000-char response cap),
        # so the next offset must advance by rows actually returned, never by the page size.
        advance = len(got)
        if not has_more:
            break
        if advance <= 0:
            errors.append({'error': 'paging_stalled', 'offset': offset})
            break
        if offset + advance > offset_limit:
            capped = True
            break
        offset += advance
    else:
        capped = True
    rec = {'evidence_id': eid, 'dataset': dataset, 'request': request, 'pages': len(meta), 'page_meta': meta,
           'rows_returned': len(rows), 'has_more': has_more, 'paging_cap_rows': offset_limit, 'capped': capped,
           'warnings': warnings, 'errors': errors, 'data_complete': False,
           'source_times': [x['retrieved_at'] for x in meta if x.get('retrieved_at')],
           'completeness_note': 'Rows/paging are not source completeness; check coverage and source dates.',
           'rows': rows}
    EV.append(rec)
    if errors or capped:
        GAPS.append({'stage': 'collect', 'evidence_id': eid, 'dataset': dataset,
                     'errors': errors, 'capped': capped, 'rows_returned': len(rows)})
    return rec


def keep_priority_shops(list_rows):
    """Defensive second filter: only source rows whose country_code is a priority site reach market scope."""
    kept = []
    for r in list_rows or []:
        if isinstance(r, dict) and str(r.get('country_code') or '').strip().upper() in SHOP_COUNTRIES:
            kept.append(r)
    return kept


def q(key, dataset, columns, filters=None, date_from='', date_to='', order_by='', descending=True, what='', pages=MAX_PAGES):
    schema = fields(dataset)
    if not schema:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'dataset_schema_unavailable'})
        return None
    cols = pick(schema, columns)
    order = order_by if order_by in schema else ''
    missing = [c for c in columns if c not in schema]
    if not cols:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'no_supported_columns', 'missing': missing})
        return None
    if order_by and not order:
        missing.append('order_by:' + order_by)
    filters = filters or {}
    absent = sorted(k for k in filters if k not in schema)
    if absent:
        # Dropping a missing filter would silently widen scope, so the request is skipped and the gap recorded.
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'required_filter_field_absent',
                     'absent_filters': absent, 'request_skipped': True, 'missing_columns': missing})
        return None
    flt = dict(filters)
    request = {'tool': 'query_rows', 'columns': cols, 'missing_columns': missing, 'dropped_filters': [],
               'filters': flt, 'date_from': date_from, 'date_to': date_to, 'order_by': order,
               'descending': descending, 'limit': PAGE, 'purpose': what}
    return _pages(key, dataset, request,
                  lambda off: m.query_rows(dataset, cols, flt, date_from, date_to, order, descending, PAGE, off), pages)


def agg(key, dataset, groups, sums, filters, date_from='', date_to='', what='', pages=MAX_PAGES):
    schema = fields(dataset)
    if not schema:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'dataset_schema_unavailable'})
        return None
    if len(groups) > 5 or len(sums) > 8:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'group_or_sum_limit_exceeded',
                     'groups': len(groups), 'sums': len(sums), 'request_skipped': True})
        return None
    absent_groups = [g for g in groups if g not in schema]
    if absent_groups:
        # A missing group would merge grains that must stay separate, so never fall back to fewer groups.
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'required_group_field_absent',
                     'absent_groups': absent_groups, 'request_skipped': True})
        return None
    g = pick(schema, groups)
    s = pick(schema, sums)
    missing = [c for c in groups + sums if c not in schema]
    if not s and sums:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'no_supported_sums',
                     'missing': missing, 'request_skipped': True})
        return None
    filters = filters or {}
    absent = sorted(k for k in filters if k not in schema)
    if absent:
        GAPS.append({'stage': 'collect', 'key': key, 'dataset': dataset, 'error': 'required_filter_field_absent',
                     'absent_filters': absent, 'request_skipped': True, 'missing_columns': missing})
        return None
    flt = dict(filters)
    request = {'tool': 'aggregate_rows', 'groups': g, 'sums': s, 'missing_columns': missing,
               'dropped_filters': [], 'filters': flt, 'date_from': date_from, 'date_to': date_to,
               'limit': PAGE, 'purpose': what}
    return _pages(key, dataset, request,
                  lambda off: m.aggregate_rows(dataset, g, s, flt, date_from, date_to, PAGE, off), pages)


def rows(rec):
    return rec['rows'] if rec else []


# ---------------------------------------------------------------- collection
def collect():
    today = dt.datetime.now(TZ).date()
    biz = today - dt.timedelta(days=1)
    day = lambda n: (biz - dt.timedelta(days=n))  # noqa: E731
    C = {'business_date': biz, 'today': today,
         'windows': {'last14': (day(13), day(0)), 'recent7': (day(6), day(0)), 'prior7': (day(13), day(7)), 'last93': (day(92), day(0))}}
    iso = lambda w: (w[0].isoformat(), w[1].isoformat())  # noqa: E731
    w14, w7, p7 = iso(C['windows']['last14']), iso(C['windows']['recent7']), iso(C['windows']['prior7'])
    C['read_started_at'] = utc_now()

    shops = q('shops', 'shops', ['source_account', 'market_id', 'country_code', 'store_name'],
              filters={'country_code': SHOP_COUNTRIES},
              what='shop identity restricted to priority countries UK/GB/FR/IT/ES/DE')
    raw = rows(shops)
    C['shops'] = keep_priority_shops(raw)
    C['shops_excluded_nonpriority'] = len(raw) - len(C['shops'])
    if C['shops_excluded_nonpriority']:
        GAPS.append({'stage': 'collect', 'dataset': 'shops', 'error': 'non_priority_shops_excluded',
                     'excluded_rows': C['shops_excluded_nonpriority'],
                     'rule': 'country_code in ' + '/'.join(SHOP_COUNTRIES)})
    if not C['shops']:
        raise RuntimeError('SHOPS_UNAVAILABLE')
    accounts = sorted({str(r.get('source_account')) for r in C['shops'] if r.get('source_account')})
    if not accounts:
        raise RuntimeError('SHOPS_UNAVAILABLE')
    if len(accounts) > 1:
        # Refuse before any model call instead of silently reporting only accounts[0].
        raise RuntimeError('MULTIPLE_ACCOUNTS_REQUIRES_SCOPE')
    per_acct = {}
    for r in C['shops']:
        mid = r.get('market_id')
        if mid not in (None, ''):
            per_acct.setdefault(str(r.get('source_account')), set()).add(str(mid))
    markets = sorted(per_acct.get(accounts[0], set()))
    if not markets:
        raise RuntimeError('SHOPS_UNAVAILABLE')
    C['accounts'] = accounts
    C['markets'] = markets
    C['markets_by_account'] = {a: sorted(per_acct.get(a, set())) for a in accounts}
    prog(stage='collected', evidence=(shops or {}).get('evidence_id'), shops=len(C['shops']), accounts=len(accounts),
         priority_markets=len(markets), excluded_nonpriority=C['shops_excluded_nonpriority'])

    # Sales 072 per account, daily aggregates over last 14 days, once per account with its own allowed market ids.
    C['sales_daily'] = []
    for i, acct in enumerate(accounts):
        rec = agg('sales_daily:' + acct, 'reporting_sales_daily',
                  ['source_account', 'market_id', 'currency', 'business_date'], METRICS,
                  {'interface_code': '072', 'dimension': 'asin', 'source_account': acct,
                   'market_id': C['markets_by_account'][acct]},
                  w14[0], w14[1], what='072/asin daily units/orders/sales/net_profit/ad_spend')
        C['sales_daily'].append(rec)
        prog(stage='sales_daily', account_index=i, evidence=(rec or {}).get('evidence_id'))

    # Sales 072 ASIN recent7 grouped by shop/asin/currency (raw kept, bounded top rows derived later).
    C['sales_asin'] = []
    for acct in accounts:
        C['sales_asin'].append(agg('sales_asin:' + acct, 'reporting_sales_daily',
                                   ['source_account', 'market_id', 'asin', 'currency'],
                                   ['units', 'sales', 'net_profit', 'ad_spend'],
                                   {'interface_code': '072', 'dimension': 'asin', 'source_account': acct,
                                    'market_id': C['markets_by_account'][acct]},
                                   w7[0], w7[1], what='072/asin recent7 shop/asin/currency sums'))

    # Advertising: SP(040), SB(035), SD(038) campaign aggregates, recent7 and prior7, never mixed.
    acct0 = accounts[0]
    mkt0 = C['markets_by_account'][acct0]
    C['ads'] = {}
    for code in ('040', '035', '038'):
        for period, win in (('recent7', w7), ('prior7', p7)):
            C['ads'][(code, period)] = agg('ads:%s:%s' % (code, period), 'reporting_ad_daily',
                                           ['source_account', 'market_id', 'currency'],
                                           ['impressions', 'clicks', 'cost', 'ad_orders', 'ad_sales'],
                                           {'interface_code': code, 'report_kind': 'campaign', 'source_account': acct0, 'market_id': mkt0},
                                           win[0], win[1], what='%s campaign %s by shop/currency' % (code, period))
    prog(stage='advertising')

    # SP campaign detail recent7 for high-spend / zero-order evidence.
    C['sp_detail'] = agg('sp_detail', 'reporting_ad_details',
                         ['source_account', 'market_id', 'campaign_id', 'currency'],
                         ['impressions', 'clicks', 'cost', 'ad_orders', 'ad_sales'],
                         {'interface_code': '040', 'report_kind': 'campaign', 'source_account': acct0, 'market_id': mkt0},
                         w7[0], w7[1], what='SP campaign detail recent7', pages=10)

    # Coverage: one request per interface code, account filter only, never market filtered.
    C['coverage'] = {}
    for code in ('072', '040', '035', '038'):
        flt = {'interface_code': code, 'source_account': acct0}
        if code == '072':
            flt['dimension'] = 'asin'
        C['coverage'][code] = q('coverage:' + code, 'reporting_coverage',
                                ['interface_code', 'dimension', 'market_id', 'business_date',
                                 'row_count', 'projected_rows', 'published_at', 'warnings'],
                                flt, w14[0], w14[1], order_by='business_date', descending=False,
                                what='coverage %s last14 days, whole batch scope' % code)
    prog(stage='coverage')

    # FBA current inventory: independent of country mapping, separate UK/EU pools, no date filter.
    C['fba'] = agg('fba', 'fba_inventory_current', ['source_account', 'region', 'warehouse_id', 'unit'],
                   ['available', 'inbound', 'reserved', 'on_hand'],
                   {'source_account': acct0, 'region': ['UK', 'EU']}, what='current FBA pools by region/warehouse/unit')
    C['fba_asin'] = agg('fba_asin', 'fba_inventory_current', ['source_account', 'region', 'asin', 'unit'],
                        ['available', 'reserved', 'on_hand'],
                        {'source_account': acct0, 'region': ['UK', 'EU']},
                        what='optional bounded ASIN-level current FBA exposure', pages=5)
    C['domestic'] = agg('domestic', 'domestic_inventory_current', ['source_account', 'warehouse_id', 'unit'],
                        ['available_quantity', 'inbound_quantity', 'reserved_quantity'],
                        {'source_account': acct0}, what='current domestic inventory by warehouse/unit', pages=10)
    C['fba_pub107'] = q('fba_pub107', 'fba_publications', ['dataset', 'published_at', 'business_date', 'row_count'],
                        {'dataset': 'api_107'}, what='publication api_107 current snapshot scope (no date filter)', pages=1)
    C['transit'] = q('transit', 'fba_transit',
                     ['shipped_date', 'received_date', 'transit_days', 'exclusion_reason', 'region', 'mode', 'source_account'],
                     {'source_account': acct0}, C['windows']['last93'][0].isoformat(), C['windows']['last93'][1].isoformat(),
                     order_by='shipped_date', descending=True, what='last93 days safe shipment metadata', pages=3)
    prog(stage='inventory')

    C['returns'] = agg('returns', 'product_return_orders', ['source_account', 'market_id', 'reason', 'asin'],
                       ['quantity'], {'source_account': acct0, 'market_id': mkt0},
                       w7[0], w7[1], what='returns recent7 by market/reason/asin quantity', pages=5)
    C['reviews'] = agg('reviews', 'product_reviews', ['source_account', 'market_id', 'star'], [],
                       {'source_account': acct0, 'market_id': mkt0},
                       w7[0], w7[1], what='reviews recent7 counts by market/star', pages=5)
    C['review_pub'] = q('review_pub', 'product_review_publications', ['dataset', 'published_at', 'processed_at', 'row_count'],
                        {'source_account': acct0}, what='review/return publication scope', pages=1)
    prog(stage='experience')

    C['market'] = agg('market', 'market_traffic_week', ['project_id', 'site_code', 'provider_id', 'period_from', 'period_to'],
                      ['search_volume'], {'site_code': PRIORITY}, C['windows']['last93'][0].isoformat(), C['windows']['last93'][1].isoformat(),
                      what='market weekly rows last93 days, site+project+provider separate', pages=10)
    C['traffic_pub'] = q('traffic_pub', 'market_traffic_publication',
                         ['site_code', 'latest_period_from', 'latest_period_to', 'week_count', 'updated_at'],
                         {'site_code': PRIORITY}, what='market weekly publication scope, priority sites only', pages=1)
    C['keyword'] = q('keyword', 'keyword_rank_daily', ['project_id', 'site_code', 'asin', 'keyword', 'position_type', 'total_rank', 'source_date'],
                     {'site_code': PRIORITY}, w7[0], w7[1], order_by='source_date', descending=True,
                     what='keyword rank last7 bounded sample, position types separate', pages=2)
    C['competitor'] = q('competitor', 'competitor_snapshot_daily', ['project_id', 'site_code', 'asin', 'price_basis', 'currency', 'price', 'data_date'],
                        {'site_code': PRIORITY}, w7[0], w7[1], order_by='data_date', descending=True,
                        what='competitor price/position last7 bounded sample', pages=2)
    C['top100'] = q('top100', 'top100_snapshot', ['snapshot_id', 'business_date'], {'site_code': PRIORITY},
                    w7[0], w7[1], order_by='business_date', descending=True, what='top100 snapshot list recent7, no parent sales sum', pages=1)
    C['read_finished_at'] = utc_now()
    prog(stage='collected_all', evidence_items=len(EV))
    return C


# ---------------------------------------------------------------- derived facts
def site_map(C):
    out, mkt_site = {}, {}
    for r in C['shops']:
        cc = str(r.get('country_code') or '').upper()
        site = SITES.get(cc, cc or 'UNKNOWN')
        mid = str(r.get('market_id'))
        mkt_site[mid] = site
        out.setdefault(site, {'markets': [], 'accounts': []})
        if mid not in out[site]['markets']:
            out[site]['markets'].append(mid)
        acct = str(r.get('source_account'))
        if acct not in out[site]['accounts']:
            out[site]['accounts'].append(acct)
    return out, mkt_site


def day_maps(C):
    per = {}
    for rec in C['sales_daily']:
        for r in rows(rec):
            key = (str(r.get('source_account')), str(r.get('market_id')), str(r.get('currency')))
            d = str(r.get('business_date') or '')
            if not d:
                continue
            per.setdefault(key, {})[d] = r
    return per


def day_block(daymap, win):
    a, b = win
    days = [(a + dt.timedelta(days=i)).isoformat() for i in range((b - a).days + 1)]
    observed = [d for d in days if d in daymap]
    out = {'window': [a.isoformat(), b.isoformat()], 'days_expected': len(days), 'observed_days': len(observed),
           'missing_days': [d for d in days if d not in daymap]}
    for mt in METRICS:
        out[mt] = dsum([daymap[d].get('sum_' + mt) for d in observed])
        out['present_' + mt] = sum(int(daymap[d].get('present_' + mt) or 0) for d in observed)
    out['rows'] = sum(int(daymap[d].get('row_count') or 0) for d in observed)
    return out


def compare_block(recent, prior):
    out = {'provisional': True, 'reason': 'source_coverage_completeness_not_proven'}
    for mt in ('sales', 'net_profit', 'units', 'ad_spend'):
        a, b = dec(recent.get(mt)), dec(prior.get(mt))
        out['delta_' + mt] = (a - b) if a is not None and b is not None else None
    if recent['observed_days'] < recent['days_expected'] or prior['observed_days'] < prior['days_expected']:
        out['reason'] = 'missing_days_in_period'
    return out


# ---------------------------------------------------------------- evidence text
def shops_lines(C):
    sm, mkt_site = site_map(C)
    out = ['all shops returned after the priority-country filter (identity from source):']
    for r in C['shops']:
        out.append('shops %s account=%s market_id=%s country_code=%s site=%s shop=%s' % (
            IDS['shops'], r.get('source_account'), r.get('market_id'), r.get('country_code'),
            mkt_site.get(str(r.get('market_id'))), r.get('store_name') or 'n/a'))
    out.append('shops scope rule: country_code in %s ; rows_after_filter=%d excluded_nonpriority=%d '
               '(excluded shops are NOT part of any market list)' % (
                   '/'.join(SHOP_COUNTRIES), len(C['shops']), C.get('shops_excluded_nonpriority', 0)))
    out.append('priority sites from source mapping: ' + ', '.join(
        '%s=%s' % (s, '/'.join(sm[s]['markets'])) for s in PRIORITY if s in sm))
    out.append('shops not returned in priority sites: ' + (', '.join(s for s in PRIORITY if s not in sm) or 'none'))
    return out


def site_cover_lines(C):
    sm, mkt_site = site_map(C)

    def count(recs, label):
        seen = {}
        for rec in recs:
            for r in rows(rec):
                if label == 'sales_days':
                    site = mkt_site.get(str(r.get('market_id')), 'UNKNOWN')
                    seen.setdefault(site, set()).add(str(r.get('business_date')))
                elif label in ('ads', 'returns', 'reviews', 'market'):
                    if label == 'market':
                        site = str(r.get('site_code') or 'UNKNOWN').upper()
                        site = SITES.get(site, site)
                    else:
                        site = mkt_site.get(str(r.get('market_id')), 'UNKNOWN')
                    seen[site] = seen.get(site, 0) + 1
        return seen
    sales = count(C['sales_daily'], 'sales_days')
    ads = count([C['ads'][k] for k in C['ads']], 'ads')
    ret = count([C['returns']], 'returns')
    rev = count([C['reviews']], 'reviews')
    mkt = count([C['market']], 'market')
    out = ['five-site coverage summary (rows/days actually returned, not completeness proof):']
    for s in PRIORITY:
        out.append('site=%s markets=%s sales_days=%d ads_rows=%d returns_rows=%d review_rows=%d market_rows=%d' % (
            s, '/'.join(sm.get(s, {}).get('markets', [])) or 'not_returned',
            len(sales.get(s, set())), ads.get(s, 0), ret.get(s, 0), rev.get(s, 0), mkt.get(s, 0)))
    return out


def sales_period_lines(C):
    per = day_maps(C)
    _, mkt_site = site_map(C)
    out = ['sales 072/asin shop-currency period blocks (Decimal sums; missing day is not zero; ad_spend shown once, net_profit already net of ads):']
    for key in sorted(per):
        acct, market, cur = key
        recent = day_block(per[key], C['windows']['recent7'])
        prior = day_block(per[key], C['windows']['prior7'])
        cmp_ = compare_block(recent, prior)
        for label, b in (('recent7', recent), ('prior7', prior)):
            out.append(
                'sales %s site=%s market=%s cur=%s %s window=%s..%s observed=%d/%d missing=%s units=%s orders=%s sales=%s net_profit=%s ad_spend=%s present_sales=%d rows=%d' % (
                    IDS['sales_daily:' + acct], mkt_site.get(market, '?'), market, cur, label,
                    b['window'][0], b['window'][1], b['observed_days'], b['days_expected'],
                    ','.join(b['missing_days']) or 'none', fnum(b['units']), fnum(b['orders']), fnum(b['sales']),
                    fnum(b['net_profit']), fnum(b['ad_spend']), b['present_sales'], b['rows']))
        out.append('compare site=%s market=%s cur=%s delta_sales=%s delta_net_profit=%s delta_units=%s provisional=%s reason=%s' % (
            mkt_site.get(market, '?'), market, cur, fnum(cmp_['delta_sales']), fnum(cmp_['delta_net_profit']),
            fnum(cmp_['delta_units']), cmp_['provisional'], cmp_['reason']))
    if not per:
        out.append('no 072 daily rows returned for last14 days; see coverage evidence')
    return out


def sales_day_lines(C):
    per = day_maps(C)
    _, mkt_site = site_map(C)
    y = C['business_date'].isoformat()
    win = C['windows']['last14']
    out = ['sales 072/asin daily detail for business_date=%s only; full 14-day rows stay in server evidence.json and the '
           'window/observed/missing day counts per series are in sales_period:' % y]
    series, shown = 0, 0
    for key in sorted(per):
        acct, market, cur = key
        series += 1
        r = per[key].get(y)
        if r is None:
            out.append('day %s site=%s market=%s cur=%s d=%s NOT_RETURNED (unknown, not zero)' % (
                IDS['sales_daily:' + acct], mkt_site.get(market, '?'), market, cur, y))
            continue
        shown += 1
        out.append('day %s site=%s market=%s cur=%s d=%s units=%s orders=%s sales=%s net_profit=%s ad_spend=%s present_sales=%s rows=%s' % (
            IDS['sales_daily:' + acct], mkt_site.get(market, '?'), market, cur, y,
            fnum(r.get('sum_units')), fnum(r.get('sum_orders')), fnum(r.get('sum_sales')),
            fnum(r.get('sum_net_profit')), fnum(r.get('sum_ad_spend')), r.get('present_sales'), r.get('row_count')))
    out.append('yesterday-only summary: shop/currency series=%d with_business_date_row=%d window=%s..%s' % (
        series, shown, win[0].isoformat(), win[1].isoformat()))
    return out


def asin_lines(C):
    _, mkt_site = site_map(C)
    allrows = []
    for rec in C['sales_asin']:
        allrows.extend((rec, r) for r in rows(rec))
    out = ['sales 072/asin recent7 shop/asin/currency rows (raw on disk; paginated cap recorded per evidence):']
    for rec in C['sales_asin']:
        out.append('source %s rows=%d has_more=%s capped=%s warnings=%s errors=%s' % (
            rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['warnings'] or 'none', rec['errors'] or 'none'))
    if not allrows:
        out.append('no ASIN rows returned for recent7; absence is not zero, see coverage 072')
        return out
    complete = not any(rec['has_more'] or rec['capped'] or rec['errors'] for rec in C['sales_asin'])
    totals, curs = {}, set()
    for rec, r in allrows:
        cur = str(r.get('currency'))
        curs.add(cur)
        totals.setdefault(cur, {'units': [], 'sales': [], 'net_profit': [], 'ad_spend': []})
        for mt in ('units', 'sales', 'net_profit', 'ad_spend'):
            totals[cur][mt].append(r.get('sum_' + mt))
    for cur in sorted(totals):
        out.append('asin-total cur=%s units=%s sales=%s net_profit=%s ad_spend=%s complete=%s' % (
            cur, fnum(dsum(totals[cur]['units'])), fnum(dsum(totals[cur]['sales'])),
            fnum(dsum(totals[cur]['net_profit'])), fnum(dsum(totals[cur]['ad_spend'])), complete))
    out.append('ranking is within each currency (top5 each); no listed order implies cross-currency money magnitude:')
    for cur in sorted(curs):
        currows = [x for x in allrows if str(x[1].get('currency')) == cur]
        negall = sorted([x for x in currows if (dec(x[1].get('sum_net_profit')) or 0) < 0],
                        key=lambda x: dec(x[1].get('sum_net_profit')))
        out.append('cur=%s negative_net_profit_rows=%d (top5 by value inside this currency)' % (cur, len(negall)))
        for rec, r in negall[:5]:
            out.append('neg %s cur=%s site=%s market=%s asin=%s units=%s sales=%s net_profit=%s ad_spend=%s rows=%s' % (
                rec['evidence_id'], cur, mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'), r.get('asin'),
                fnum(r.get('sum_units')), fnum(r.get('sum_sales')),
                fnum(r.get('sum_net_profit')), fnum(r.get('sum_ad_spend')), r.get('row_count')))
        for rec, r in sorted(currows, key=lambda x: dec(x[1].get('sum_units')) or 0, reverse=True)[:5]:
            out.append('units %s cur=%s site=%s market=%s asin=%s units=%s sales=%s net_profit=%s' % (
                rec['evidence_id'], cur, mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'), r.get('asin'),
                fnum(r.get('sum_units')), fnum(r.get('sum_sales')), fnum(r.get('sum_net_profit'))))
    out.append('per-ASIN period change: NOT computable in this run (no prior7 ASIN aggregate); do not claim ASIN decline.')
    return out


def ads_lines(C):
    _, mkt_site = site_map(C)
    out = ['advertising 040 SP / 035 SB / 038 SD campaign aggregates, recent7 and prior7 separately (never mixed):']
    for code, typ in (('040', 'SP'), ('035', 'SB'), ('038', 'SD')):
        for period in ('recent7', 'prior7'):
            rec = C['ads'].get((code, period))
            if rec is None:
                out.append('%s %s: NOT_COLLECTED' % (typ, period))
                continue
            out.append('%s %s %s code=%s rows=%d has_more=%s capped=%s errors=%s' % (
                typ, period, rec['evidence_id'], code, rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
            if not rec['rows']:
                out.append('%s %s: zero rows returned for this type/period; interpreted together with coverage evidence, absence is not zero' % (typ, period))
            for r in rec['rows'][:30]:
                out.append('%s %s %s site=%s market=%s cur=%s impressions=%s clicks=%s cost=%s ad_orders=%s ad_sales=%s present_cost=%s rows=%s' % (
                    typ, period, rec['evidence_id'], mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'),
                    r.get('currency'), fnum(r.get('sum_impressions')), fnum(r.get('sum_clicks')), fnum(r.get('sum_cost')),
                    fnum(r.get('sum_ad_orders')), fnum(r.get('sum_ad_sales')), r.get('present_cost'), r.get('row_count')))
            if len(rec['rows']) > 30:
                out.append('%s %s: %d further shop/currency rows on disk' % (typ, period, len(rec['rows']) - 30))
    return out


def _int(v):
    if v is None or isinstance(v, bool):
        return None
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def sp_detail_lines(C):
    _, mkt_site = site_map(C)
    rec = C['sp_detail']
    out = ['SP(040) campaign detail recent7, high-spend and zero-order observed signal (no fixed ratio target):']
    if not rec:
        out.append('SP campaign detail NOT_COLLECTED')
        return out
    out.append('sp_detail %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    cand = [r for r in rec['rows'] if (dec(r.get('sum_cost')) or 0) > 0]
    orders_null, orders_incomplete, known_zero = 0, 0, []
    for r in cand:
        n = dec(r.get('sum_ad_orders'))
        present, total = _int(r.get('present_ad_orders')), _int(r.get('row_count'))
        if n is None:
            orders_null += 1
            continue
        if present is None or total is None or present != total:
            orders_incomplete += 1
            continue
        if n == 0:
            known_zero.append(r)
    out.append('order fields: cost>0 campaigns=%d sum_ad_orders_null=%d present_ad_orders_incomplete=%d known_zero_order=%d '
               '(null or incomplete orders are UNKNOWN, never treated as zero)' % (
                   len(cand), orders_null, orders_incomplete, len(known_zero)))
    out.append('highest spend campaigns recent7, ranked within each currency (top5 each; no cross-currency magnitude):')
    for cur in sorted({str(r.get('currency')) for r in cand}):
        for r in sorted([x for x in cand if str(x.get('currency')) == cur],
                        key=lambda x: dec(x.get('sum_cost')), reverse=True)[:5]:
            out.append('spend %s site=%s market=%s campaign=%s cur=%s cost=%s clicks=%s ad_orders=%s ad_sales=%s present_cost=%s present_ad_orders=%s rows=%s' % (
                rec['evidence_id'], mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'), r.get('campaign_id'),
                r.get('currency'), fnum(r.get('sum_cost')), fnum(r.get('sum_clicks')),
                fnum(r.get('sum_ad_orders')), fnum(r.get('sum_ad_sales')), r.get('present_cost'),
                r.get('present_ad_orders'), r.get('row_count')))
    if not cand:
        out.append('no campaign row with cost>0 in returned SP detail rows; absence is not zero')
    out.append('confirmed zero-order signal only (sum_ad_orders is 0 with every row reporting it), ranked within currency:')
    for cur in sorted({str(r.get('currency')) for r in known_zero}):
        for r in sorted([x for x in known_zero if str(x.get('currency')) == cur],
                        key=lambda x: dec(x.get('sum_cost')), reverse=True)[:5]:
            out.append('zeroorder %s site=%s market=%s campaign=%s cur=%s cost=%s clicks=%s impressions=%s ad_orders=0 present_ad_orders=%s rows=%s' % (
                rec['evidence_id'], mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'), r.get('campaign_id'),
                r.get('currency'), fnum(r.get('sum_cost')), fnum(r.get('sum_clicks')), fnum(r.get('sum_impressions')),
                r.get('present_ad_orders'), r.get('row_count')))
    if not known_zero:
        out.append('no campaign with confirmed zero ad_orders in returned rows (null/incomplete orders stay unknown, not zero)')
    return out


def coverage_lines(C, code):
    rec = C['coverage'].get(code)
    out = ['reporting_coverage interface_code=%s last14 days, account filter only, market_id NOT filtered (whole batch scope):' % code]
    if not rec:
        out.append('coverage %s NOT_COLLECTED' % code)
        return out
    dates = sorted({str(r.get('business_date')) for r in rows(rec) if r.get('business_date')})
    null_market = sum(1 for r in rows(rec) if r.get('market_id') in (None, ''))
    out.append('coverage %s %s rows=%d distinct_dates=%d null_market_rows=%d has_more=%s capped=%s errors=%s dates=%s' % (
        code, rec['evidence_id'], rec['rows_returned'], len(dates), null_market, rec['has_more'], rec['capped'],
        rec['errors'] or 'none', ','.join(dates) or 'none'))
    for r in rows(rec)[:14]:
        out.append('cov %s d=%s market=%s dimension=%s rows=%s projected=%s published=%s warnings=%s' % (
            rec['evidence_id'], r.get('business_date'), r.get('market_id'), r.get('dimension'),
            r.get('row_count'), r.get('projected_rows'), r.get('published_at'), r.get('warnings')))
    if len(rec['rows']) > 14:
        out.append('cov %s: %d further coverage rows on disk' % (rec['evidence_id'], len(rec['rows']) - 14))
    out.append('note: NULL market_id means a whole-batch coverage row; do not read it as missing shop data.')
    return out


def fba_lines(C):
    rec = C['fba']
    out = ['FBA current inventory by region/warehouse/unit (shared pools; never multiplied by shops, no country mapping):']
    if not rec:
        out.append('fba_inventory_current NOT_COLLECTED')
        return out
    out.append('fba %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    tot = {'available': [], 'inbound': [], 'reserved': [], 'on_hand': []}
    for r in rec['rows']:
        for mt in tot:
            tot[mt].append(r.get('sum_' + mt))
        out.append('fba %s region=%s warehouse=%s unit=%s available=%s inbound=%s reserved=%s on_hand=%s present_available=%s rows=%s' % (
            rec['evidence_id'], r.get('region'), r.get('warehouse_id'), r.get('unit'),
            fnum(r.get('sum_available')), fnum(r.get('sum_inbound')), fnum(r.get('sum_reserved')),
            fnum(r.get('sum_on_hand')), r.get('present_available'), r.get('row_count')))
    for mt in tot:
        out.append('fba-total %s %s=%s' % (rec['evidence_id'], mt, fnum(dsum(tot[mt]))))
    out.append('units are mixed in totals above only as separate rows; do not add across different unit rows or shops.')
    return out


def fba_asin_lines(C):
    rec = C['fba_asin']
    out = ['optional bounded ASIN-level current FBA exposure (item risk support; partial by design):']
    if not rec:
        out.append('FBA ASIN grouping NOT_COLLECTED')
        return out
    out.append('fba_asin %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    top = sorted(rec['rows'], key=lambda r: dec(r.get('sum_available')) or 0, reverse=True)[:10]
    for r in top:
        out.append('fba-item %s region=%s asin=%s unit=%s available=%s reserved=%s on_hand=%s' % (
            rec['evidence_id'], r.get('region'), r.get('asin'), r.get('unit'),
            fnum(r.get('sum_available')), fnum(r.get('sum_reserved')), fnum(r.get('sum_on_hand'))))
    return out


def domestic_lines(C):
    rec = C['domestic']
    out = ['domestic inventory current by warehouse/unit:']
    if not rec:
        out.append('domestic_inventory_current NOT_COLLECTED')
        return out
    out.append('domestic %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    for r in rec['rows'][:20]:
        out.append('domestic %s warehouse=%s unit=%s available=%s inbound=%s reserved=%s rows=%s' % (
            rec['evidence_id'], r.get('warehouse_id'), r.get('unit'), fnum(r.get('sum_available_quantity')),
            fnum(r.get('sum_inbound_quantity')), fnum(r.get('sum_reserved_quantity')), r.get('row_count')))
    return out


def fba_pub_lines(C):
    rec = C['fba_pub107']
    out = ['FBA publication api_107 (current snapshot scope, no date filter; NULL business_date expected):']
    if not rec:
        out.append('fba_publications api_107 NOT_COLLECTED')
        return out
    out.append('fba_pub107 %s rows=%d has_more=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['errors'] or 'none'))
    for r in rows(rec):
        out.append('pub107 %s dataset=%s business_date=%s row_count=%s published_at=%s' % (
            rec['evidence_id'], r.get('dataset'), r.get('business_date'), r.get('row_count'), r.get('published_at')))
    if not rec['rows']:
        out.append('no api_107 publication row returned; current FBA scope unknown')
    return out


def transit_lines(C):
    rec = C['transit']
    out = ['FBA transit last93 days, safe shipment metadata only (no ETA promise, no pooled mean across region/mode):']
    if not rec:
        out.append('fba_transit NOT_COLLECTED')
        return out
    excluded = {}
    for r in rec['rows']:
        if r.get('exclusion_reason'):
            key = str(r.get('exclusion_reason'))
            excluded[key] = excluded.get(key, 0) + 1
    valid, invalid = [], 0
    for r in rec['rows']:
        d = dec(r.get('transit_days'))
        if r.get('exclusion_reason'):
            continue
        if not r.get('received_date') or d is None or d < 0:
            invalid += 1
            continue
        valid.append(r)
    bymode = {}
    for r in rec['rows']:
        k = (str(r.get('region')), str(r.get('mode')))
        bymode[k] = bymode.get(k, 0) + 1
    out.append('transit %s rows=%d has_more=%s capped=%s errors=%s usable_duration_rows=%d unusable_rows_without_reason=%d excluded_reason_counts=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none',
        len(valid), invalid, json.dumps(excluded, ensure_ascii=False)))
    for (region, mode) in sorted(bymode):
        out.append('transit %s region=%s mode=%s shipments=%d' % (rec['evidence_id'], region, mode, bymode[(region, mode)]))
    means = {}
    for r in valid:
        means.setdefault((str(r.get('region')), str(r.get('mode'))), []).append(dec(r.get('transit_days')))
    if means:
        out.append('transit mean_transit_days per region+mode (received, exclusion-free, non-negative only; modes never pooled):')
        for (region, mode) in sorted(means):
            xs = means[(region, mode)]
            out.append('transit-mean %s region=%s mode=%s mean_transit_days=%s n=%d' % (
                rec['evidence_id'], region, mode, (dsum(xs) / len(xs)).quantize(decimal.Decimal('0.01')), len(xs)))
    else:
        out.append('transit mean_transit_days=null (no received, exclusion-free, non-negative transit_days row)')
    out.append('transit dates are shipment metadata, not a forecast; do not state arrival dates or ETAs.')
    return out


def returns_lines(C):
    _, mkt_site = site_map(C)
    rec = C['returns']
    out = ['returns recent7 by market/reason/asin quantity (quantity is not a return rate; no purchase denominator here):']
    if not rec:
        out.append('product_return_orders NOT_COLLECTED')
        return out
    out.append('returns %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    per_market, per_reason = {}, {}
    for r in rec['rows']:
        qty = dec(r.get('sum_quantity'))
        site = mkt_site.get(str(r.get('market_id')), '?')
        per_market.setdefault((site, str(r.get('market_id'))), []).append(qty)
        per_reason[str(r.get('reason'))] = per_reason.get(str(r.get('reason')), []) + [qty]
    for (site, market) in sorted(per_market):
        out.append('returns-site %s site=%s market=%s quantity=%s' % (rec['evidence_id'], site, market, fnum(dsum(per_market[(site, market)]))))
    for reason in sorted(per_reason):
        out.append('returns-reason %s reason=%s quantity=%s' % (rec['evidence_id'], reason, fnum(dsum(per_reason[reason]))))
    for r in rec['rows'][:20]:
        out.append('returns-row %s site=%s market=%s asin=%s reason=%s quantity=%s rows=%s' % (
            rec['evidence_id'], mkt_site.get(str(r.get('market_id')), '?'), r.get('market_id'), r.get('asin'),
            r.get('reason'), fnum(r.get('sum_quantity')), r.get('row_count')))
    if not rec['rows']:
        out.append('no returns row returned for recent7; absence is not zero returns')
    return out


def reviews_lines(C):
    _, mkt_site = site_map(C)
    rec = C['reviews']
    out = ['reviews recent7 counts by market/star (existing sample only, filtered updates, no review text/customer identity):']
    if not rec:
        out.append('product_reviews NOT_COLLECTED')
        return out
    out.append('reviews %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    per_market = {}
    for r in rec['rows']:
        site = mkt_site.get(str(r.get('market_id')), '?')
        key = (site, str(r.get('market_id')))
        per_market.setdefault(key, 0)
        per_market[key] += int(r.get('row_count') or 0)
        out.append('review %s site=%s market=%s star=%s count=%s' % (
            rec['evidence_id'], site, r.get('market_id'), r.get('star'), r.get('row_count')))
    for (site, market) in sorted(per_market):
        out.append('review-site %s site=%s market=%s count=%d' % (rec['evidence_id'], site, market, per_market[(site, market)]))
    if not rec['rows']:
        out.append('no review row returned for recent7; absence is not zero reviews')
    return out


def review_pub_lines(C):
    rec = C['review_pub']
    out = ['experience publication scope (product_review_publications), filtered updates not a full inventory claim:']
    if not rec:
        out.append('product_review_publications NOT_COLLECTED')
        return out
    out.append('review_pub %s rows=%d has_more=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['errors'] or 'none'))
    for r in rows(rec)[:10]:
        out.append('pub %s dataset=%s processed_at=%s row_count=%s published_at=%s' % (
            rec['evidence_id'], r.get('dataset'), r.get('processed_at'), r.get('row_count'), r.get('published_at')))
    return out


def market_lines(C):
    rec = C['market']
    out = ['market traffic weekly rows last93 days, site+project+provider kept separate:']
    if not rec:
        out.append('market_traffic_week NOT_COLLECTED')
        return out
    out.append('market %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    for r in rec['rows'][:25]:
        out.append('market %s site=%s project=%s provider=%s period=%s..%s search_volume=%s rows=%s' % (
            rec['evidence_id'], r.get('site_code'), r.get('project_id'), r.get('provider_id'),
            r.get('period_from'), r.get('period_to'), fnum(r.get('sum_search_volume')), r.get('row_count')))
    sites = sorted({str(r.get('site_code')).upper() for r in rec['rows'] if r.get('site_code')})
    out.append('market sites observed=%s ; priority sites missing=%s (source may only cover some sites)' % (
        ','.join(sites) or 'none', ','.join(s for s in PRIORITY if s not in sites) or 'none'))
    return out


def traffic_pub_lines(C):
    rec = C['traffic_pub']
    out = ['market weekly publication scope:']
    if not rec:
        out.append('market_traffic_publication NOT_COLLECTED')
        return out
    out.append('traffic_pub %s rows=%d has_more=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['errors'] or 'none'))
    for r in rows(rec)[:10]:
        out.append('traffic_pub %s site=%s latest=%s..%s weeks=%s updated_at=%s' % (
            rec['evidence_id'], r.get('site_code'), r.get('latest_period_from'), r.get('latest_period_to'),
            r.get('week_count'), r.get('updated_at')))
    return out


def keyword_lines(C):
    rec = C['keyword']
    out = ['keyword/rank last7 bounded sample with identity keys (position types separate, not full market):']
    if not rec:
        out.append('keyword_rank_daily NOT_COLLECTED')
        return out
    out.append('keyword %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    bytype = {}
    for r in rec['rows']:
        bytype[str(r.get('position_type'))] = bytype.get(str(r.get('position_type')), 0) + 1
    for t in sorted(bytype):
        out.append('keyword %s position_type=%s rows=%d (types never merged)' % (rec['evidence_id'], t, bytype[t]))
    for r in rec['rows'][:12]:
        out.append('keyword-row %s site=%s project=%s asin=%s keyword=%s position_type=%s total_rank=%s data_date=%s' % (
            rec['evidence_id'], r.get('site_code'), r.get('project_id'), r.get('asin'), r.get('keyword'),
            r.get('position_type'), r.get('total_rank'), r.get('source_date')))
    if not rec['rows']:
        out.append('no keyword row returned for last7; absence is not zero')
    return out


def competitor_lines(C):
    rec = C['competitor']
    out = ['competitor price last7 bounded sample with price_basis/currency identity (no price change claim without matched prior data):']
    if not rec:
        out.append('competitor_snapshot_daily NOT_COLLECTED')
        return out
    out.append('competitor %s rows=%d has_more=%s capped=%s errors=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['capped'], rec['errors'] or 'none'))
    for r in rec['rows'][:12]:
        out.append('competitor-row %s site=%s project=%s asin=%s price_basis=%s currency=%s price=%s data_date=%s' % (
            rec['evidence_id'], r.get('site_code'), r.get('project_id'), r.get('asin'), r.get('price_basis'),
            r.get('currency'), fnum(r.get('price')), r.get('data_date')))
    if not rec['rows']:
        out.append('no competitor row returned for last7; absence is not zero')
    return out


def top100_lines(C):
    rec = C['top100']
    out = ['top100 snapshot list recent7 (list presence only; no parent sales sum, no product titles):']
    if not rec:
        out.append('top100_snapshot NOT_COLLECTED')
        return out
    out.append('top100 %s rows=%d has_more=%s errors=%s snapshots=%s' % (
        rec['evidence_id'], rec['rows_returned'], rec['has_more'], rec['errors'] or 'none',
        ','.join(sorted({str(r.get('snapshot_id')) for r in rows(rec)})) or 'none'))
    return out


def build_sections(C):
    SEC.update({
        'shops': shops_lines(C), 'site_coverage': site_cover_lines(C),
        'sales_period': sales_period_lines(C), 'sales_yesterday': sales_day_lines(C),
        'sales_asin7': asin_lines(C), 'ads_types': ads_lines(C), 'ads_sp_detail': sp_detail_lines(C),
        'coverage_072': coverage_lines(C, '072'), 'coverage_040': coverage_lines(C, '040'),
        'coverage_035': coverage_lines(C, '035'), 'coverage_038': coverage_lines(C, '038'),
        'fba': fba_lines(C), 'fba_asin': fba_asin_lines(C), 'domestic': domestic_lines(C),
        'fba_pub107': fba_pub_lines(C), 'transit': transit_lines(C),
        'returns': returns_lines(C), 'reviews': reviews_lines(C), 'review_pub': review_pub_lines(C),
        'market': market_lines(C), 'traffic_pub': traffic_pub_lines(C), 'keyword': keyword_lines(C),
        'competitor': competitor_lines(C), 'top100': top100_lines(C),
    })


def header_line(C, extra):
    w = C['windows']
    return ('BATCH %s business_date=%s (Asia/Shanghai yesterday) today=%s | last14=%s..%s | recent7=%s..%s | prior7=%s..%s | last93=%s..%s | '
            'read_started=%s read_finished=%s | %s | 五站UK/FR/IT/ES/DE同等重点；金额分币种；缺失日不是0；net_profit已含广告费不重复扣；data_complete=false。'
            % (BATCH, C['business_date'].isoformat(), C['today'].isoformat(),
               w['last14'][0], w['last14'][1], w['recent7'][0], w['recent7'][1], w['prior7'][0], w['prior7'][1],
               w['last93'][0], w['last93'][1], C['read_started_at'], C['read_finished_at'], extra))


def _budgeted(text, used, lines, cap, share, label):
    """Append whole lines up to this section's share or the pack cap; the marker states exactly what was hidden."""
    spent, cut = 0, len(lines)
    for j, line in enumerate(lines):
        cost = len(line) + 1
        if spent + cost > share or used + spent + cost > cap:
            cut = j
            break
        text.append(line)
        spent += cost
    used += spent
    if cut < len(lines):
        marker = ('[... %s section budget %d chars: %d/%d lines shown; full text in server evidence.json/ledger.txt]'
                  % (label, share, cut, len(lines)))
        if used + len(marker) + 1 <= cap:
            text.append(marker)
            used += len(marker) + 1
    return used


def render(keys, cap=PACK_CAP):
    """Every requested section gets a bounded share of the pack instead of the first sections eating the cap."""
    keys = list(keys)
    text, used = [], 0
    for i, key in enumerate(keys):
        lines = SEC.get(key) or ['%s: NO_SECTION' % key]
        left = max(0, cap - used)
        reserve = SECTION_MIN * (len(keys) - i - 1)
        share = max(SECTION_MIN, left - reserve)
        used = _budgeted(text, used, lines, cap, share, key)
        if used >= cap:
            text.append('[... pack cap %d reached: sections omitted here: %s]' % (cap, ','.join(keys[i + 1:]) or 'none'))
            break
    return '\n'.join(text)


LEDGER_KEYS = ['shops', 'site_coverage', 'sales_period', 'sales_yesterday', 'sales_asin7', 'ads_types',
               'ads_sp_detail', 'coverage_072', 'fba', 'domestic', 'fba_pub107', 'transit', 'returns',
               'reviews', 'market', 'traffic_pub', 'keyword', 'competitor', 'top100']


def ledger_lines(C, cap=LEDGER_CAP):
    out = ['MASTER FACT LEDGER batch=%s business_date=%s read_cutoff=%s (every domain gets a bounded share; truncated sections are marked)'
           % (BATCH, C['business_date'], C['read_finished_at'])]
    used = len(out[0]) + 1
    for i, key in enumerate(LEDGER_KEYS):
        lines = SEC.get(key) or ['%s: NO_SECTION' % key]
        left = max(0, cap - used)
        reserve = SECTION_MIN * (len(LEDGER_KEYS) - i - 1)
        share = max(SECTION_MIN, left - reserve)
        used = _budgeted(out, used, lines, cap, share, 'ledger:' + key)
        if used >= cap:
            out.append('[... ledger cap %d reached; domains not shown here: %s; full text on disk]'
                       % (cap, ','.join(LEDGER_KEYS[i + 1:]) or 'none'))
            return '\n'.join(out)
    for g in GAPS:
        line = 'GAP ' + json.dumps(g, ensure_ascii=False)
        if used + len(line) + 1 > cap:
            out.append('[... ledger gaps truncated]')
            break
        out.append(line)
        used += len(line) + 1
    return '\n'.join(out)


# ---------------------------------------------------------------- model roles
COMMON_RULES = (
    '你是{batch}批次的{cn}岗（{role}）。这是一次全新的真实只读试跑：可信只读采集器已在本次运行中直接读取生产只读库，'
    '并把证据编号（E01…）提供在下方。你没有任何工具，只能依据下方证据文本做一次分析；不得调用工具、不得假设、不得补充证据外数据。\n'
    '硬性规则：1) 每个数字后标注证据编号；没有证据就写“未知/未覆盖”，不推断原因、涨跌或因果。'
    '2) 缺失日不是0，null保持未知；金额按币种分开、绝不混币；net_profit已扣广告费，不得重复扣ad_spend。'
    '3) recent7与prior7比较只在证据给出时引用，并标注“暂定，覆盖完整性未证明”。'
    '4) 不把店铺ID当国家；不把FBA仓池按店铺累加或混单位；不声称已执行任何业务操作；不默认建议亏损清仓。'
    '5) 只做一次回答，中文600至800字，结构：事实（带证据编号）、未知与缺口、建议（仅分析建议）。'
    '最后一行固定写：本报告为一次有界只读试跑，覆盖完整性未证明，仅建议未执行。\n'
    '本岗侧重点：{focus}\n'
)
ROLE_FOCUS = {
    'amazon-profit': '利润：按站点/币种看recent7与prior7的sales/net_profit/ad_spend，指出亏损或利润下滑的ASIN级证据（只在有ASIN数据时），说明net_profit口径与暂定比较。',
    'amazon-operations': '运营：按站点/店铺看销量、订单与销售，指出有证据的店铺级异常与需要人工核查的ASIN（只在有ASIN数据时），两段比较为暂定。',
    'amazon-advertising': '广告：SP/SB/SD三类分开，recent7与prior7分开；描述花费、点击、归因订单/销售与高花费零订单活动信号，不设固定比率目标，不混类型或期间。',
    'amazon-inventory': '库存：FBA UK/EU独立仓池与国内仓当前量、107发布范围、近93天货件时效；不推算补货量或覆盖天数，不给ETA承诺。',
    'amazon-experience': '体验：近7天退货数量按站点/原因/ASIN、评论按站点/星级计数；数量不是退货率，评论只是样本，不读正文与客户身份。',
    'amazon-intelligence': '情报：市场周数据按站点/项目/渠道分开，关键词与竞品为近7天有限样本，Top100仅快照列表；明确缺失站点与分页上限，不做全市场结论。',
}
DIRECTOR_TASK = (
    '你是{batch}批次的运营总管（amazon-director）。六岗报告与主事实台账已由可信只读采集器在本次运行中生成，'
    '你没有任何工具，只能引用下方内容，不得调用、不得新增数据、不得重算未给出的指标。\n'
    '规则：1) 每项结论标注引用岗位与证据编号（E01…）；数字只能来自六个专业岗报告或主事实台账，'
    '台账被章节预算截断时以专业岗报告为准，两份输入都没有的数字不得出现。2) 金额分币种，不混币；缺失日不是0；'
    'net_profit已含广告费不重复扣。3) 五个站点UK/FR/IT/ES/DE逐一给出覆盖状态（有数据/部分/未返回）。4) 比较一律标注暂定。'
    '5) 不得声称已执行任何业务操作、不得声称定时或自动协作已启用、不得默认建议亏损清仓。\n'
    '输出四部分：执行摘要、优先核查（最多3项，每项注明岗位/实际指标/证据编号/不确定性/建议）、数据限制（含五站覆盖、缺失日、暂定比较、coverage未证明）、下一步。'
    '1000中文字内。最后一行固定写：仅分析建议，未执行业务操作；七岗结果来自一次有界只读试跑。\n'
)


def _last_summary(text):
    found = None
    for line in (text or '').splitlines():
        line = line.strip()
        if line.startswith('{'):
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            if isinstance(obj, dict):
                found = obj
    return found


def run_model(role, task_path, reports_path=None, container_timeout=ROLE_CONTAINER_TIMEOUT):
    """One isolated native-trial subprocess: container-side kill bound plus a longer parent wait."""
    env = dict(os.environ)
    env.update({'HERMES_TRIAL_ROLE': role, 'HERMES_TRIAL_MODE': 'live', 'PYTHONDONTWRITEBYTECODE': '1'})
    env.pop('HERMES_TRIAL_RESUME', None)
    payload = {'trial': str(TRIAL_SOURCE), 'task': str(task_path), 'batch': BATCH}
    if reports_path:
        payload['reports'] = str(reports_path)
    tmo = shutil.which('timeout')
    cmd = ([tmo, '--kill-after=5s', '%ds' % container_timeout] if tmo else []) + [
        sys.executable, '-B', str(RUN_DIR / 'role_bootstrap.py')]
    try:
        r = subprocess.run(cmd, input=json.dumps(payload), capture_output=True, text=True,
                           timeout=ROLE_WAIT, env=env, cwd='/tmp')
    except subprocess.TimeoutExpired as ex:
        partial = _last_summary(ex.stdout if isinstance(ex.stdout, str) else (ex.stdout or b'').decode('utf-8', 'replace'))
        return {'role': role, 'status': 'MODEL_TIMEOUT', 'timeout_kind': 'parent_wait_exceeded',
                'report': '', 'report_raw_chars': 0, 'http_requests': None, 'http_status': [],
                'api_calls': None, 'input_tokens': None, 'output_tokens': None, 'cache_read_tokens': None,
                'total_tokens': None, 'cost_status': 'unknown', 'cost_usd': None,
                'protected_files_unchanged': (partial or {}).get('protected_files_unchanged'),
                'http_count_status': 'unknown_after_kill_not_zero'}
    summary = _last_summary(r.stdout)
    if r.returncode == 124 and not isinstance(summary, dict):
        return {'role': role, 'status': 'MODEL_TIMEOUT', 'timeout_kind': 'container_timeout_kill_after',
                'exit_code': r.returncode, 'report': '', 'report_raw_chars': 0, 'http_requests': None,
                'http_status': [], 'api_calls': None, 'input_tokens': None, 'output_tokens': None,
                'cache_read_tokens': None, 'total_tokens': None, 'cost_status': 'unknown', 'cost_usd': None,
                'protected_files_unchanged': None, 'http_count_status': 'unknown_after_kill_not_zero'}
    if not isinstance(summary, dict):
        return {'role': role, 'status': 'NO_MODEL_SUMMARY', 'exit_code': r.returncode, 'report': '',
                'http_requests': None, 'http_status': [], 'cost_status': 'unknown',
                'http_count_status': 'unknown_no_summary'}
    report = summary.get('report_for_review') or ''
    wire = summary.get('http_attempts') or []
    accepted = (summary.get('status') == 'MODEL_RUN_COMPLETED_PENDING_REVIEW' and summary.get('completed')
                and not summary.get('failed') and bool(report) and len(wire) == 1
                and isinstance(wire[0], dict) and wire[0].get('status') == 200
                and summary.get('protected_files_unchanged') is True and r.returncode == 0)
    return {'role': role, 'status': 'MODEL_RUN_COMPLETED_PENDING_REVIEW' if accepted else str(summary.get('status')),
            'run_id': summary.get('run_id'), 'model': summary.get('model'), 'exit_code': r.returncode,
            'report': report if accepted else '', 'report_raw_chars': len(report),
            'http_requests': len(wire), 'http_status': [w.get('status') for w in wire if isinstance(w, dict)],
            'api_calls': summary.get('api_calls'), 'input_tokens': summary.get('input_tokens'),
            'output_tokens': summary.get('output_tokens'), 'cache_read_tokens': summary.get('cache_read_tokens'),
            'total_tokens': summary.get('total_tokens'),
            'cost_status': summary.get('cost_status'), 'cost_usd': summary.get('estimated_cost_usd'),
            'blocked_non_trial_http': summary.get('blocked_non_trial_http'),
            'protected_files_unchanged': summary.get('protected_files_unchanged'),
            'http_count_status': 'known'}


def model_totals(recs):
    total = {'http_requests': 0, 'http_requests_known_subtotal': 0, 'input_tokens': None,
             'output_tokens': None, 'cache_read_tokens': None, 'total_tokens': None, 'api_calls': None}
    unknown = []
    for r in recs:
        v = r.get('http_requests')
        if isinstance(v, int):
            total['http_requests'] += v
            total['http_requests_known_subtotal'] += v
        else:
            unknown.append(r.get('role'))
        for k in ('input_tokens', 'output_tokens', 'cache_read_tokens', 'total_tokens', 'api_calls'):
            x = r.get(k)
            if isinstance(x, int):
                total[k] = (total[k] or 0) + x
    if unknown:
        total['http_requests'] = None
        total['http_requests_unknown_roles'] = unknown
    total['cost_status'] = 'unknown'
    return total


# ---------------------------------------------------------------- main
BOOTSTRAP = '''
import json,sys
from pathlib import Path
p=json.load(sys.stdin)
trial=Path(p['trial']).read_text()
task=Path(p['task']).read_text()
g={'__name__':'__main__','REVIEW_TASK':task,'REVIEW_OF':p['batch']}
if p.get('reports'):
    g['DIRECTOR_REPORTS']=json.loads(Path(p['reports']).read_text())
exec(compile(trial,'<native-trial>','exec'),g)
'''


def source_hash_ok():
    path = ROOT / 'erp_readonly.py'
    try:
        return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == EXPECTED_SOURCE_SHA256
    except OSError:
        return False


def main():
    RUN_DIR.parent.mkdir(mode=0o700, exist_ok=True)
    try:
        os.mkdir(RUN_DIR, 0o700)
    except FileExistsError:
        print(json.dumps({'batch_id': BATCH, 'status': 'ABORT_RUN_DIR_EXISTS', 'run_dir': str(RUN_DIR),
                          'note': 'existing run preserved; no rerun to avoid automatic paid model calls'}))
        return 4
    os.chmod(RUN_DIR, 0o700)
    for sub in ('roles', 'tasks'):
        (RUN_DIR / sub).mkdir(mode=0o700)
        os.chmod(RUN_DIR / sub, 0o700)
    lock = RUN_DIR / 'run.lock'
    fd = os.open(str(lock), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.write(fd, str(os.getpid()).encode())
    os.close(fd)
    if not TRIAL_SOURCE.is_file():
        print(json.dumps({'batch_id': BATCH, 'status': 'ABORT_TRIAL_SOURCE_MISSING'}))
        return 3
    if not source_hash_ok():
        print(json.dumps({'batch_id': BATCH, 'status': 'ABORT_READONLY_SOURCE_HASH_MISMATCH', 'model_calls': 0}))
        return 5
    write600(RUN_DIR / 'role_bootstrap.py', BOOTSTRAP)
    prog(stage='run_dir_ready', run_dir=str(RUN_DIR))

    C = collect()
    build_sections(C)
    write_over(RUN_DIR / 'evidence.json', json.dumps(
        {'batch_id': BATCH, 'business_date': C['business_date'].isoformat(), 'windows': {
            k: [v[0].isoformat(), v[1].isoformat()] for k, v in C['windows'].items()},
         'read_started_at': C['read_started_at'], 'read_finished_at': C['read_finished_at'],
         'read_is_bounded_interval_not_one_transaction_snapshot': True,
         'data_complete': False, 'evidence': EV}, ensure_ascii=False))
    write_over(RUN_DIR / 'evidence_manifest.json', json.dumps(
        [{k: e[k] for k in ('evidence_id', 'dataset', 'request', 'rows_returned', 'pages', 'has_more',
                            'paging_cap_rows', 'capped', 'warnings', 'errors', 'source_times')} for e in EV],
        ensure_ascii=False, indent=1))
    ledger = ledger_lines(C)
    write_over(RUN_DIR / 'ledger.txt', ledger + '\n')
    prog(stage='evidence_saved', evidence_items=len(EV), evidence_rows=sum(len(e['rows']) for e in EV))

    role_recs, director = [], None
    for role in SPECIALISTS:
        remaining = DEADLINE - time.monotonic()
        if remaining < ROLE_WAIT + 5:
            role_recs.append({'role': role, 'status': 'SKIPPED_OVERALL_DEADLINE', 'report': '',
                              'http_requests': 0, 'http_status': [], 'cost_status': 'not_attempted'})
            GAPS.append({'stage': 'model', 'role': role, 'error': 'overall_deadline_reached',
                         'remaining_sec': int(remaining)})
            continue
        header = header_line(C, 'EVIDENCE PACK for ' + role)
        task = COMMON_RULES.format(batch=BATCH, cn=ROLE_CN[role], role=role, focus=ROLE_FOCUS[role])
        task += header + '\n' + render(ROLE_SEC[role]) + '\n'
        task += ('证据编号说明：E01为shops；其余编号见各行；证据包按章节预算截断，出现 section budget 标记表示该节未全部展示，'
                 '完整证据保存在服务器evidence.json；单个模型请求超时后HTTP次数记为未知，不记为0。')
        path = RUN_DIR / 'tasks' / (role + '.txt')
        write600(path, task)
        ATTEMPTED.append(role)
        rec = run_model(role, path, container_timeout=ROLE_CONTAINER_TIMEOUT)
        rec['pack_chars'] = len(task)
        role_recs.append(rec)
        write_over(RUN_DIR / 'roles' / (role + '.json'), json.dumps(rec, ensure_ascii=False, indent=1))
        prog(stage='role_done', role=role, status=rec.get('status'), chars=len(rec.get('report') or ''),
             http_requests=rec.get('http_requests'))

    ok_reports = [r for r in role_recs if r.get('status') == 'MODEL_RUN_COMPLETED_PENDING_REVIEW' and r.get('report')]
    remaining = DEADLINE - time.monotonic()
    if len(ok_reports) == 6 and remaining >= ROLE_WAIT:
        reports = [{'role': r['role'], 'run_id': r.get('run_id'), 'report': r['report']} for r in ok_reports]
        reports_path = RUN_DIR / 'roles' / 'director_input.json'
        write_over(reports_path, json.dumps(reports, ensure_ascii=False, indent=1))
        header = header_line(C, 'DIRECTOR INPUT: six specialist reports plus master fact ledger')
        task = (DIRECTOR_TASK.format(batch=BATCH) + header + '\n=== MASTER FACT LEDGER (evidence ids; every domain bounded) ===\n' + ledger +
                '\n=== SIX SPECIALIST REPORTS (JSON) ===\n' + json.dumps(reports, ensure_ascii=False) + '\n')
        path = RUN_DIR / 'tasks' / 'amazon-director.txt'
        write600(path, task)
        ATTEMPTED.append('amazon-director')
        director = run_model('amazon-director', path, reports_path=reports_path,
                             container_timeout=ROLE_CONTAINER_TIMEOUT)
        director['pack_chars'] = len(task)
        write_over(RUN_DIR / 'roles' / 'amazon-director.json', json.dumps(director, ensure_ascii=False, indent=1))
        prog(stage='director_done', status=director.get('status'), chars=len(director.get('report') or ''))
    elif len(ok_reports) == 6:
        GAPS.append({'stage': 'director', 'error': 'director_deadline_insufficient',
                     'remaining_sec': int(remaining)})
    else:
        GAPS.append({'stage': 'director', 'error': 'six_complete_reports_required',
                     'completed_roles': [r['role'] for r in ok_reports]})

    allrec = role_recs + ([director] if director else [])
    totals = model_totals(allrec)
    complete = (len(ok_reports) == 6 and director and director.get('report')
                and director.get('status') == 'MODEL_RUN_COMPLETED_PENDING_REVIEW')
    status = 'FULL_RUN_COMPLETED_PENDING_REVIEW' if complete else ('FULL_RUN_PARTIAL' if ok_reports or EV else 'FULL_RUN_FAIL')
    bundle = {
        'batch_id': BATCH, 'status': status, 'business_date': C['business_date'].isoformat(),
        'windows': {k: [v[0].isoformat(), v[1].isoformat()] for k, v in C['windows'].items()},
        'read_cutoff': C['read_finished_at'], 'read_started_at': C['read_started_at'],
        'market_scope_from_source': {'accounts': C['accounts'], 'market_ids': C['markets']},
        'evidence_manifest': str(RUN_DIR / 'evidence_manifest.json'),
        'evidence_items': len(EV), 'evidence_rows_returned': sum(len(e['rows']) for e in EV),
        'specialists': [{k: r.get(k) for k in ('role', 'status', 'run_id', 'http_requests', 'http_status',
                                               'api_calls', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'total_tokens',
                                               'cost_status', 'pack_chars')} for r in role_recs],
        'reports': [{'role': r['role'], 'run_id': r.get('run_id'), 'report': r.get('report')} for r in ok_reports],
        'director': ({k: director.get(k) for k in ('role', 'status', 'run_id', 'http_requests', 'http_status',
                                                   'api_calls', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'total_tokens',
                                                   'cost_status', 'report')} if director else None),
        'model_totals': totals, 'gaps': GAPS,
        'missing_days_are_not_zero': True, 'comparisons_provisional': True,
        'coverage_completeness_proven': False, 'semantic_completeness': 'UNKNOWN',
        'model_quality_certified': False,
        'business_writes': 0, 'messages_sent': 0, 'schedules_created': 0, 'services_restarted': 0,
        'collection_only_readonly': True, 'network_collection': 0,
    }
    write_over(RUN_DIR / 'bundle.json', json.dumps(bundle, ensure_ascii=False, indent=1))
    write_over(RUN_DIR / 'director.json', json.dumps({
        'batch_id': BATCH, 'business_date': C['business_date'].isoformat(),
        'windows': bundle['windows'], 'read_cutoff': C['read_finished_at'],
        'director_run_id': (director or {}).get('run_id'), 'report': (director or {}).get('report') or '',
        'model_completions': len(ok_reports) + (1 if complete else 0),
        'specialist_completions': len(ok_reports),
        'specialists': bundle['specialists'],
        'partial': not bool(complete), 'gaps': GAPS,
        'semantic_completeness': 'UNKNOWN', 'model_quality_certified': False,
        'business_operations_executed': False, 'messages_sent': 0, 'schedules_created': 0}, ensure_ascii=False, indent=1))
    summary = {'batch_id': BATCH, 'status': status, 'business_date': C['business_date'].isoformat(),
               'windows': bundle['windows'], 'read_cutoff': C['read_finished_at'],
               'evidence_items': bundle['evidence_items'], 'evidence_rows': bundle['evidence_rows_returned'],
               'specialist_completed': len(ok_reports), 'model_completions': len(ok_reports) + (1 if complete else 0),
               'model_totals': totals, 'gaps': GAPS,
               'roles': [{k: r.get(k) for k in ('role', 'status', 'run_id', 'http_requests', 'http_status', 'cost_status')} for r in role_recs],
               'director': ({k: director.get(k) for k in ('status', 'run_id', 'http_requests', 'http_status', 'cost_status')} if director else None),
               'run_dir': str(RUN_DIR), 'bundle': str(RUN_DIR / 'bundle.json'),
               'semantic_completeness': 'UNKNOWN', 'model_quality_certified': False,
               'business_writes': 0, 'messages_sent': 0, 'schedules_created': 0, 'services_restarted': 0}
    write_over(RUN_DIR / 'receipt.json', json.dumps(summary, ensure_ascii=False, indent=1))
    print(json.dumps({'batch_summary': summary}, ensure_ascii=False), flush=True)
    print('===DIRECTOR_REPORT===\n' + ((director or {}).get('report') or '(no director report: incomplete roles)'), flush=True)
    print('===FACT_LEDGER===\n' + ledger, flush=True)
    print('===END===', flush=True)
    return 0 if complete else 2


if __name__ == '__main__':
    try:
        code = main()
    except Exception as ex:  # noqa: BLE001 - bounded failure, no internal text leaked
        failed = {'SHOPS_UNAVAILABLE': 'ABORT_MAIN_DB_UNAVAILABLE',
                  'MULTIPLE_ACCOUNTS_REQUIRES_SCOPE': 'ABORT_MULTIPLE_ACCOUNTS_REQUIRES_SCOPE',
                  }.get(str(ex), 'FULL_RUN_FAIL')
        payload = {'batch_id': BATCH, 'status': failed, 'error_type': type(ex).__name__,
                   'model_calls': (None if ATTEMPTED else 0),
                   'model_calls_status': 'unknown_after_interruption' if ATTEMPTED else 'none_attempted',
                   'attempted_roles': list(ATTEMPTED), 'cost_status': 'unknown',
                   'details_withheld': True, 'gaps': GAPS[-8:]}
        try:
            if RUN_DIR.is_dir():
                write_over(RUN_DIR / 'receipt.json', json.dumps(payload, ensure_ascii=False, indent=1))
        except Exception:
            pass
        print(json.dumps(payload, ensure_ascii=False), flush=True)
        code = 3 if failed.startswith('ABORT') else 1
    raise SystemExit(code)
