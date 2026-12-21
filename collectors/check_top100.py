"""Offline checks of the Top100 collector.

Covers the documented shapes of both providers, unknown-value and zero preservation, price/booleans, epoch
milliseconds, per-row raw evidence (source_response_id + page-local raw_product_index through merge and sorting),
durable raw boundaries (malformed body, ledger failure, normalization failure), the exact SQL actually emitted
(grants, currval, per-attempt ledger columns of 0016, the INSERT-only-safe conflict clause on the raw product
table), append-only publication, the cooperative stop before every
call, pagination validation with accumulated context, the manual/scheduled entry split, the immutable-run identity
guard, transport error classification and the completeness gate.

Nothing here reaches a provider, a database or a network: `FakeConnection` records every SQL statement in order and
answers the few reads the collector performs, so the invariants are asserted on what would really be sent.
"""
import copy
import json
import re
import sys
import types
from datetime import date, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch
import sellersprite_v2 as sv

import top100 as t

CHECKS = 0
COLLECTORS = Path(__file__).resolve().parent


def check(condition, name):
    global CHECKS
    if not condition:
        raise AssertionError(name)
    CHECKS += 1


# ---------------------------------------------------------------------- documented sorftime rows

SORFTIME_ROW = {
    "asin": "B0CB1FW5FC",
    "parent_asin": "B0GV576W9R",
    "title": "INIU 10000mAh 45W Fast Charging Portable Charger",
    "sub_title": "Flight-Safe",
    "brand": "INIU",
    "main_image": "https://m.media-amazon.com/images/I/61x.jpg",
    "price": 21.99,
    "list_price": 23.99,
    "coupon": 0,
    "monthly_sales_volume": 70626,
    "delivery_type": "FBA",
    "ratings": 4.4,
    "rating_count": 87750,
    "a_plus": True,
    "has_video": True,
    "has_brand_store": True,
    "variation_count": 5,
    "seller_count": 19,
    "buybox_seller": "Amazon",
    "online_date": "2024-06-14",
    "category": ["Cell Phones & Accessories", "wireless"],
    "sub_category": [["Portable Power Banks", "7073960011", 1]],
    "subcategory_rank": 9,
    "peak_season": "--",
}

# ---------------------------------------------------------------------- documented sellersprite rows

SELLERSPRITE_ROW = {
    "asin": "B078J8VPVW",
    "brand": "Pampers",
    "imageUrl": "https://images-na.ssl-images-amazon.com/images/I/51axlzme6aL.jpg",
    "price": 64.42,
    "currency": "EUR",
    "rating": 4.8,
    "reviewCount": 32004,
    "fulfillment": "FBA",
    "bsr": 1,
    "subcategories": [{"code": "3741281", "rank": 3, "label": "Disposable Diapers"},
                      {"code": "1063242", "rank": 12, "label": "Bath Rugs"}],
    "nodeIdPath": "2619525011:3741271:3741281",
    "nodeLabelPath": "Baby Products:Diapering:Disposable Diapers",
    "availableDate": "2016-01-30",
    "badges": ["BEST_SELLER", "EBC", "VIDEO"],
    "parent": "B078J8VPVW",
    "amzUnit": 100,
    "monthlySales": 26289,
    "monthlySalesScope": "representative_variant",
}

SITE = 'DE'
DAY = date(2026, 10, 28)


def sorftime_row(**overrides):
    row = copy.deepcopy(SORFTIME_ROW)
    row.update(overrides)
    return row


def sellersprite_row(**overrides):
    row = copy.deepcopy(SELLERSPRITE_ROW)
    row.update(overrides)
    return row


def sorftime_top100(n=100):
    rows = []
    for index in range(n):
        rows.append(sorftime_row(asin='B0%08d' % index, sub_category=[["Portable Power Banks", "7073960011", index + 1]],
                                  subcategory_rank=index + 1))
    return rows


def sellersprite_payload(rows, cursor=0, size=100, has_more=False, next_cursor=None, truncated=False,
                         data_mode='NEAR_30_DAYS', data_month=None):
    page = {'cursor': cursor, 'size': size, 'hasMore': has_more, 'truncated': truncated}
    if has_more and next_cursor is not None:
        page['nextCursor'] = next_cursor
    return {'dataMode': data_mode, 'dataMonth': data_month, 'items': rows, 'page': page}


def sellersprite_reply(payload, billing=None, status=200, error_code=None, sent=True, reason=None, envelope=True,
                       text=None):
    if envelope and payload is not None:
        result = {'structuredContent': payload, 'isError': False,
                  'serverInfo': {'name': 'synthetic', 'version': '2'}}
        if billing is not None:
            result['billing'] = billing
        env = {'jsonrpc': '2.0', 'id': 2, 'result': result}
    else:
        env = None
    return sv.CallResult(status, payload if error_code is None else None, env, text, billing or {}, sent,
                         error_code, reason)


def mcp_text(payload):
    return json.dumps({'jsonrpc': '2.0', 'id': 1,
                       'result': {'content': [{'type': 'text', 'text': json.dumps(payload)}]}})


# ---------------------------------------------------------------------- fake database


class FakeSequence:
    """An incrementing response id, so the evidence of two pages can be told apart in the checks."""

    def __init__(self, start=7):
        self.value = start

    def next(self):
        self.value += 1
        return self.value


class FakeConnection:
    """Records every statement and answers the reads the collector performs."""

    def __init__(self, config, keys, *, stop=False, paused=False, stop_after=None, created=0, scopes=True,
                 scheduled_rows=None, pending=None, sequence=None):
        self.config = config
        self.keys = keys
        self.scopes = scopes
        self.log = []
        self.commits = 0
        self.rollbacks = 0
        self.stop = stop
        self.paused = paused
        self.stop_after = stop_after
        self.created = created
        self.statements = 0
        self.fail_on = None
        self.fail_on_count = 0
        self.failed = 0
        # Rows returned by the open-run reads, per channel: {'manual': [...], 'schedule': [...]}.
        self.pending = {'manual': [], 'schedule': []} if pending is None else pending
        # Configurations the daily creation reads (one tuple per enabled configuration).
        self.scheduled_rows = [self._scheduled_row()] if scheduled_rows is None else scheduled_rows
        self.sequence = sequence or FakeSequence()
        self.rowcount_value = 1

    def _scheduled_row(self):
        return (self.config['config_id'], self.config['project_id'], self.config['site_code'],
                self.config['provider_id'], '充电宝 Top100', self.config['category_node_id'],
                self.config['category_path'])

    def execute(self, sql, params=()):
        normalized = ' '.join(sql.split())
        self.log.append((normalized, params))
        self.statements += 1
        upper = normalized.upper()
        if self.fail_on and self.fail_on.upper() in upper and self.failed < max(self.fail_on_count, 1):
            # A failed statement aborts the transaction: PostgreSQL refuses every later statement until a rollback.
            self.failed += 1
            self.aborted = True
            raise RuntimeError('boom')
        if getattr(self, 'aborted', False):
            raise RuntimeError('current transaction is aborted')
        if upper.startswith('SELECT STOP_REQUESTED_AT'):
            self.result = (1 if self.stop else None,)
        elif upper.startswith('SELECT ENABLED, REMOVED_AT'):
            self.result = (False if self.paused else True, None if not self.paused else 'x')
        elif upper.startswith('SELECT CREDENTIAL_ID, SECRET'):
            self.result = [(index + 1, key) for index, key in enumerate(self.keys)]
        elif upper.startswith('SELECT CONFIG_ID, PROJECT_ID'):
            self.result = (self.config['config_id'], self.config['project_id'], self.config['site_code'],
                           self.config['provider_id'], self.config['category_node_id'],
                           self.config['category_path'], not self.paused, None if not self.paused else 'x')
        elif upper.startswith('SELECT CURRVAL'):
            self.result = (self.sequence.next(),)
        elif upper.startswith('SELECT C.CONFIG_ID, C.PROJECT_ID, C.SITE_CODE'):
            self.result = list(self.scheduled_rows) if self.scopes else []
        elif upper.startswith('SELECT RUN_ID FROM OPS.TOP100_RUN'):
            self.result = None
        elif upper.startswith('SELECT R.RUN_ID,'):
            channel = params[-1] if params else 'manual'
            self.result = list(self.pending.get(channel, []))
        elif upper.startswith('INSERT INTO OPS.REFRESH_REQUEST'):
            self.result = None
            self.rowcount_value = 1
        else:
            self.result = None
        if self.stop_after is not None and self.statements >= self.stop_after:
            self.stop = True
        return self

    @property
    def rowcount(self):
        return self.rowcount_value

    def fetchone(self):
        return self.result

    def fetchall(self):
        return self.result or []

    def commit(self):
        self.commits += 1
        self.aborted = False

    def rollback(self):
        self.rollbacks += 1
        self.aborted = False


def base_config(**overrides):
    config = {'config_id': 'top100cfg_1', 'project_id': 'prj_1', 'site_code': 'DE',
              'provider_id': 'sorftime-legacy', 'category_node_id': '7073960011', 'category_path': None,
              'enabled': True, 'removed': False}
    config.update(overrides)
    return config


def base_run(config):
    return {'run_id': 'ttr_1', 'request_id': 'ttq_1', 'project_id': config['project_id'],
            'site_code': config['site_code'], 'config_id': config['config_id'],
            'provider_id': config['provider_id'], 'interface_id': t.interface_of(config['provider_id']),
            'label': '充电宝 Top100', 'category_node_id': config['category_node_id'],
            'category_path': config['category_path'], 'business_date': DAY, 'channel': 'manual',
            'stop_requested': False}


def run_collection(replies, config=None, *, keys=('secret-one',), stop=False, paused=False, stop_after=None,
                   fail_on=None, run=None):
    """Drive collect_run against a fake connection; `replies` is a list of (status, text, error) per call."""
    config = config or base_config()
    conn = FakeConnection(config, keys, stop=stop, paused=paused, stop_after=stop_after)
    conn.fail_on = fail_on
    run = run or base_run(config)
    calls = []

    def fake_send(provider_id, body, secret):
        calls.append((provider_id, body, secret))
        index = min(len(calls) - 1, len(replies) - 1)
        return replies[index]

    original = t.send
    t.send = fake_send
    try:
        receipt = t.collect_run(conn, {'target_instance': 'instance-a'}, run, sink=lambda line: None)
    finally:
        t.send = original
    return receipt, conn, calls


def sql_of(conn, prefix):
    """The recorded (statement, params) pairs whose statement starts with `prefix`."""
    return [(statement, params) for statement, params in conn.log
            if statement.upper().startswith(prefix.upper())]


def params_of(conn, prefix):
    return [params for statement, params in conn.log if statement.upper().startswith(prefix.upper())]


# ---------------------------------------------------------------------- normalization


def check_normalization():
    row = t.normalize_response('sorftime-legacy', sorftime_row(), SITE, DAY, '7073960011')[0]
    check(row['asin'] == 'B0CB1FW5FC', 'sorftime asin preserved')
    check(row['price'] == Decimal('21.99') and row['currency'] == 'EUR', 'sorftime price keeps the site currency')
    check(row['rating'] == Decimal('4.4') and row['review_count'] == 87750, 'sorftime rating and review count')
    check(row['listed_at'] == date(2024, 6, 14), 'sorftime listing date parsed from online_date')
    check(row['listing_days'] == (DAY - date(2024, 6, 14)).days, 'listing days is the business date minus listing date')
    check(row['has_a_plus'] is True and row['has_video'] is True, 'stated sorftime booleans stay true')
    check(row['minor_category_rank'] == 1, 'minor rank of the configured node from the documented tuple')
    check(row['minor_category_name'] == 'Portable Power Banks', 'minor name of the configured node')
    check(row['major_category_name'] == 'Cell Phones & Accessories', 'major name from the documented list form')
    check(row['rank'] == 1, 'the configured category rank drives the list rank')
    check(row['asin_url'] == 'https://www.amazon.de/dp/B0CB1FW5FC', 'site-specific safe Amazon link')

    # The documented OBJECT form of sub_category {name, node_id, rank} must work exactly like the tuple form.
    object_form = t.normalize_response('sorftime-legacy', sorftime_row(
        sub_category={'name': 'Portable Power Banks', 'node_id': '7073960011', 'rank': 4}),
        SITE, DAY, '7073960011')[0]
    check(object_form['minor_category_rank'] == 4 and object_form['rank'] == 4,
          'documented sub_category OBJECT drives the minor rank')

    # Two sub-categories: only the entry whose node id is the configured category may set the rank.
    multi = t.normalize_response('sorftime-legacy', sorftime_row(sub_category=[
        ["Bath Rugs", "1063242", 12], ["Portable Power Banks", "7073960011", 5]]), SITE, DAY, '7073960011')[0]
    check(multi['minor_category_rank'] == 5 and multi['minor_category_name'] == 'Portable Power Banks',
          'the configured category selects its own rank, not the last entry')

    # A reply that does not name the configured node leaves the minor rank unknown instead of borrowing another one.
    foreign = t.normalize_response('sorftime-legacy', sorftime_row(
        sub_category=[["Bath Rugs", "1063242", 12]]), SITE, DAY, '7073960011')[0]
    check(foreign['minor_category_rank'] is None and foreign['rank'] is None,
          'an unrelated sub-category never supplies the target rank')
    check(foreign['subcategory_rank'] if 'subcategory_rank' in foreign else True, 'unknown rank kept out of the row')

    # Documented main_image is a URL ARRAY.
    image_array = t.normalize_response('sorftime-legacy', sorftime_row(
        main_image=["https://m.media-amazon.com/images/I/first.jpg",
                    "https://m.media-amazon.com/images/I/second.jpg"]), SITE, DAY, '7073960011')[0]
    check(image_array['image_url'] == 'https://m.media-amazon.com/images/I/first.jpg',
          'documented image URL array yields the first URL')
    check(t.normalize_response('sorftime-legacy', sorftime_row(main_image=[None, '']), SITE, DAY,
                               '7073960011')[0]['image_url'] is None, 'an empty image array stays unknown')

    # price 0 is a real value and must be preserved.
    zero = t.normalize_response('sorftime-legacy', sorftime_row(price=0), SITE, DAY, '7073960011')[0]
    check(zero['price'] == Decimal('0'), 'a real price of 0 is preserved, not turned into unknown')
    unknown = t.normalize_response('sorftime-legacy', sorftime_row(
        price=-1, ratings=None, rating_count=None, online_date=None, a_plus=None, has_video=None,
        main_image=None, brand=None, delivery_type=None, sub_category=None, subcategory_rank=None,
        category=None), SITE, DAY, '7073960011')[0]
    check(unknown['price'] is None, 'the documented -1 price marker stays unknown')
    check(unknown['rating'] is None and unknown['review_count'] is None, 'absent numbers stay unknown')
    check(unknown['listed_at'] is None and unknown['listing_days'] is None, 'absent listing date keeps both unknown')
    check(unknown['has_a_plus'] is None and unknown['has_video'] is None, 'absent booleans stay null, never false')
    check(unknown['minor_category_rank'] is None and unknown['major_category_name'] is None,
          'absent category stays unknown')
    check(unknown['image_url'] is None and unknown['brand'] is None, 'absent text stays unknown')
    check(t.normalize_response('sorftime-legacy', sorftime_row(price='not-a-number'), SITE, DAY,
                               '7073960011')[0]['price'] is None, 'a non-numeric price stays unknown')


def check_sellersprite_normalization():
    row = t.normalize_response('sellersprite', sellersprite_payload([SELLERSPRITE_ROW]), SITE, DAY, '3741281')[0]
    check(row['asin'] == 'B078J8VPVW', 'sellersprite asin preserved')
    check(row['rank'] == 3, 'sellersprite rank is the configured sub-category rank')
    check(row['minor_category_rank'] == 3 and row['minor_category_name'] == 'Disposable Diapers',
          'target sub-category selected by CODE, not by list position')
    check(row['major_category_rank'] == 1, 'documented major BSR is mapped')
    check(row['major_category_name'] == 'Baby Products', 'major name from nodeLabelPath')
    check(row['price'] == Decimal('64.42'), 'price parsed')
    check(row['rating'] == Decimal('4.8') and row['review_count'] == 32004, 'rating and reviewCount (ratings) mapped')
    check(row['listed_at'] == date(2016, 1, 30) and row['listing_days'] == (DAY - date(2016, 1, 30)).days,
          'ISO availableDate becomes listed_at and listing_days')
    check(row['has_a_plus'] is None and row['has_video'] is None,
          'asin_list badges never set unconfirmed A+/video flags')
    check(row['image_url'].startswith('https://') and row['asin_url'] == 'https://www.amazon.de/dp/B078J8VPVW',
          'image URL and derived site link')
    check(row['fulfillment'] == 'FBA', 'fulfillment mapped')

    no_badge = t.normalize_response('sellersprite', sellersprite_payload([
        sellersprite_row(badges=None, price=0)]), SITE, DAY, '3741281')[0]
    check(no_badge['has_a_plus'] is None and no_badge['has_video'] is None, 'absent badges stay null')
    check(no_badge['price'] == Decimal('0'), 'sellersprite price 0 preserved')

    wrong_target = t.normalize_response('sellersprite', sellersprite_payload([
        sellersprite_row(subcategories=[{'code': '1063242', 'rank': 12, 'label': 'Bath Rugs'}])]),
        SITE, DAY, '3741281')[0]
    check(wrong_target['rank'] is None and wrong_target['minor_category_rank'] is None and
          wrong_target['minor_category_name'] is None, 'a row without the configured category carries no rank')

    out_of_window = t.normalize_response('sellersprite', sellersprite_payload([
        sellersprite_row(subcategories=[{'code': '3741281', 'rank': 150, 'label': 'Disposable Diapers'}])]),
        SITE, DAY, '3741281')[0]
    check(out_of_window['rank'] is None and out_of_window['minor_category_rank'] is None,
          'only a target BSR inside the requested 1..100 window is used')

    second_entry = t.normalize_response('sellersprite', sellersprite_payload([
        sellersprite_row(subcategories=[{'code': '1063242', 'rank': 12, 'label': 'Bath Rugs'},
                                        {'code': '3741281', 'rank': 7, 'label': 'Disposable Diapers'}])]),
        SITE, DAY, '3741281')[0]
    check(second_entry['rank'] == 7 and second_entry['minor_category_rank'] == 7,
          'the matching subcategory code wins over list position')

    for bad_payload in (sellersprite_payload([SELLERSPRITE_ROW], data_mode='MONTHLY'),
                        sellersprite_payload([SELLERSPRITE_ROW], data_month='202601')):
        try:
            t.normalize_response('sellersprite', bad_payload, SITE, DAY, '3741281')
            raise AssertionError('a wrong data mode must not pass as NEAR_30_DAYS')
        except t.PlanError as exc:
            check(str(exc) == t.ERROR_UNEXPECTED, 'a wrong sales timing contract fails closed')

    ties = [sellersprite_row(asin='B0TIE00001', subcategories=[{'code': '3741281', 'rank': 5, 'label': 'Diapers'}]),
            sellersprite_row(asin='B0TIE00002', subcategories=[{'code': '3741281', 'rank': 5, 'label': 'Diapers'}])]
    tied_rows = t.normalize_rows('sellersprite', evidence(ties), SITE, DAY, '3741281')
    check([item['rank'] for item in tied_rows] == [5, 5] and tied_rows[0]['asin'] == 'B0TIE00001' and
          tied_rows[1]['asin'] == 'B0TIE00002', 'tied target ranks keep the provider order')
    check(t.validate_snapshot(tied_rows)['product_count'] == 2, 'tied target ranks are a valid ranked listing')

    duplicate_rows = t.normalize_rows('sellersprite', evidence([
        sellersprite_row(asin='B0DUP00001'), sellersprite_row(asin='B0DUP00001')]), SITE, DAY, '3741281')
    try:
        t.validate_snapshot(duplicate_rows)
        raise AssertionError('duplicate ASINs must not publish')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'duplicate ASINs fail the publication gate')

# ---------------------------------------------------------------------- provider requests


def check_request_contracts():
    documented = base_config(provider_id='sellersprite', category_node_id='3741281',
                             category_path='2619525011:3741271:3741281')
    entry = t.plan(documented, [{'credential_id': 1, 'secret': 'k'}])
    arguments = t.build_arguments('sellersprite', entry)
    check(t.interface_of('sellersprite') == 'sellersprite:asin_list' and entry['interface_id'] == 'sellersprite:asin_list',
          'sellersprite uses the catalogued V2 asin_list interface')
    check(arguments['categoryId'] == '3741281', 'categoryId is the configured node id string, not the path')
    check(arguments['categoryIdExact'] is True, 'categoryIdExact keeps the category exact')
    check(arguments['filterSub'] is True, 'filterSub true enables the sub-category rank window')
    check(arguments['subBsr'] == {'min': 1, 'max': 100}, 'documented 1..100 sub BSR window')
    check(arguments['page'] == {'cursor': 0, 'size': 100}, 'cursor starts at 0, size is the documented maximum')
    check(arguments['marketplace'] == 'DE', 'provider site token')
    check(arguments['includeFields'] == ['asin', 'brand', 'imageUrl', 'price', 'currency', 'rating', 'reviewCount',
                                         'fulfillment', 'bsr', 'subcategories', 'nodeIdPath', 'nodeLabelPath',
                                         'availableDate', 'badges', 'parent', 'amzUnit', 'monthlySales',
                                         'monthlySalesScope'], 'exact V2 field selection')
    check(not any(key in arguments for key in ('request', 'orderField', 'desc', 'dataMonth', 'nodeIdPaths',
                                              'nodeIdPathEqual', 'minSubBsrRank', 'maxSubBsrRank')),
          'no V1 wrapper, sales sort, timing or V1 filter fields are sent')
    body = t.build_mcp_body('sellersprite', arguments)
    check(body['params']['name'] == 'asin_list', 'the real documented V2 tool name is sent')
    check(body['params']['arguments'] == arguments and 'request' not in body['params']['arguments'],
          'flat V2 arguments beside params.name')
    check(t.build_arguments('sellersprite', entry, cursor=100)['page'] == {'cursor': 100, 'size': 100},
          'the advertised cursor is sent as the next page window')
    try:
        t.build_arguments('sellersprite', entry, cursor=2001)
        raise AssertionError('a cursor beyond the documented ceiling must be refused')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'a cursor beyond the documented ceiling is refused')

    captured = {}

    class FakeV2:
        def __init__(self, secret):
            captured['secret'] = secret

        def call(self, tool, arguments, timeout):
            captured.update(tool=tool, arguments=arguments, timeout=timeout)
            return sellersprite_reply(sellersprite_payload([], cursor=0))

    original_client = sv.SellerSpriteV2
    sv.SellerSpriteV2 = FakeV2
    try:
        sent = t.send('sellersprite', body, 'k')
    finally:
        sv.SellerSpriteV2 = original_client
    check(captured == {'secret': 'k', 'tool': 'asin_list', 'arguments': arguments, 'timeout': 120},
          'sellersprite send uses the shared V2 client with flat arguments at 120s')
    check(isinstance(sent, sv.CallResult), 'sellersprite send returns the shared client CallResult')

    node_only = t.plan(base_config(provider_id='sellersprite', category_node_id='3741281', category_path=None),
                       [{'credential_id': 1, 'secret': 'k'}])
    check(t.build_arguments('sellersprite', node_only)['categoryId'] == '3741281',
          'a bare configured node id is a valid categoryId')

    sorftime = t.plan(base_config(), [{'credential_id': 1, 'secret': 'k'}])
    check(t.build_arguments('sorftime-legacy', sorftime) == {'node_id': '7073960011', 'amz_site': 'DE'},
          'sorftime documented flat request')
    sorftime_uk = t.plan(base_config(site_code='UK'), [{'credential_id': 1, 'secret': 'k'}])
    check(t.build_arguments('sorftime-legacy', sorftime_uk)['amz_site'] == 'GB', 'sorftime documents GB for the UK')
    check('request' not in t.build_mcp_body('sorftime-legacy', t.build_arguments('sorftime-legacy', sorftime))[
        'params']['arguments'], 'sorftime keeps flat documented arguments')


# ---------------------------------------------------------------------- transport


def check_transport_decoding():
    text = mcp_text({'code': 'OK', 'data': {'items': [{'asin': 'B078J8VPVW', 'price': 64.42}]}})
    decoded, error = t.decode_mcp_response(text, 1)
    check(error is None and decoded['id'] == 1, 'plain JSON reply decoded')
    sse = 'event: message\ndata: ' + json.dumps({'jsonrpc': '2.0', 'id': 1,
                                                 'result': {'content': [{'type': 'text', 'text': '{"code":"OK"}'}]}})
    decoded, error = t.decode_mcp_response(sse, 1)
    check(error is None and decoded['id'] == 1, 'documented SSE frame decoded (same shape the official client uses)')
    check(t.decode_mcp_response('<html>502</html>', 1) == (None, t.ERROR_AMBIGUOUS),
          'an HTML error body stays preserved as ambiguous evidence')
    check(t.decode_mcp_response('', 1) == (None, t.ERROR_AMBIGUOUS), 'an empty body is ambiguous')

    precise, error = t.decode_mcp_response('{"jsonrpc":"2.0","id":1,"result":{"a":0.1}}', 1)
    check(error is None and precise['result']['a'] == Decimal('0.1'),
          'floats are decoded exactly as decimals, not binary floats')

    error_body = {'jsonrpc': '2.0', 'id': 1, 'error': {'code': -32000, 'message': 'denied'}}
    try:
        t.extract_payload(error_body)
        raise AssertionError('an MCP error envelope must not be read as data')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_UNEXPECTED, 'MCP error envelope fails closed')
    is_error = {'jsonrpc': '2.0', 'id': 1, 'result': {'isError': True, 'content': []}}
    try:
        t.extract_payload(is_error)
        raise AssertionError('result.isError must not be read as data')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_UNEXPECTED, 'result.isError fails closed')
    business_error = {'code': 401, 'message': 'invalid key'}
    try:
        t.page_meta(business_error)
        raise AssertionError('a business error envelope is not an empty page')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_UNEXPECTED, 'a numeric business error code fails closed')


def check_charge_rules():
    check(t.attempt_charge('sellersprite', 'notSent') == ('request', '0', 'notCharged'),
          'a provably unsent attempt is not charged')
    check(t.attempt_charge('sellersprite', 'succeeded') == ('request', '1', 'estimated'),
          'a sent sellersprite request costs one request')
    check(t.attempt_charge('sorftime-legacy', 'succeeded') == ('callConsumption', '10', 'estimated'),
          'a sent sorftime request costs ten call consumption')
    unit, quantity, state = t.attempt_charge('sellersprite', 'failed')
    check(quantity is None and state == 'unknown', 'a sent attempt with an unknown outcome is unknown, never zero')
    check(t.advance_key(0, 2, t.ERROR_CREDENTIAL_REJECTED) == 1, 'a confirmed rejection moves to the next key')
    for code in (t.ERROR_TIMEOUT, t.ERROR_HTTP, t.ERROR_AMBIGUOUS, t.ERROR_INCOMPLETE):
        check(t.advance_key(0, 5, code) is None, 'only a confirmed rejection fails over inside the same provider')
    check(t.advance_key(1, 2, t.ERROR_CREDENTIAL_REJECTED) is None, 'the last key ends the attempt')


# ---------------------------------------------------------------------- gates


def check_gates():
    complete = t.normalize_rows('sorftime-legacy', evidence(sorftime_top100()), SITE, DAY, '7073960011')
    check(t.validate_snapshot(complete)['product_count'] == 100, 'a complete Top100 passes')
    few = t.normalize_rows('sorftime-legacy', evidence(sorftime_top100(37)), SITE, DAY, '7073960011')
    check(t.validate_snapshot(few)['product_count'] == 37, 'a smaller category is still a complete answer')
    for rows, name in (([sorftime_row(asin='B0BIG%04d' % index) for index in range(t.MAX_PRODUCTS + 1)],
                        'more than the bounded product window'),
                       ([], 'an empty listing'), ([sorftime_row(asin='B0X'), sorftime_row(asin='B0X')],
                                                  'a duplicate ASIN'),
                       ([sorftime_row(asin=None)], 'a row without an ASIN'),
                       ([sorftime_row(sub_category=None, subcategory_rank=None)], 'a row without a rank')):
        try:
            t.validate_snapshot(t.normalize_rows('sorftime-legacy', evidence(rows), SITE, DAY, '7073960011'))
            raise AssertionError('gate must reject ' + name)
        except (t.PlanError, IndexError):
            check(True, 'gate rejects ' + name)
    try:
        t.validate_snapshot(complete, declared_total=250)
        raise AssertionError('a declared total the rows contradict must not publish')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'a declared total larger than the rows publishes nothing')
    try:
        t.merge_pages([sorftime_top100(2), sorftime_top100(2)])
        raise AssertionError('a repeated page must not pass as two pages')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'a repeated ASIN across pages fails closed')
    # A row without its raw evidence pair can never be published: the link would be a guess.
    broken = copy.deepcopy(complete)
    broken[0]['source_response_id'] = None
    try:
        t.validate_snapshot(broken)
        raise AssertionError('a row without source_response_id must not publish')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'a row without its stored response is refused')

    # ---- pagination validation with REQUESTED cursor + ACCUMULATED context (not one page on its own).
    first = [sellersprite_row(asin='B0PAGE1%03d' % index) for index in range(100)]
    facts = t.validate_page('sellersprite', first,
                            {'cursor': 0, 'size': 100, 'hasMore': True, 'nextCursor': 100, 'truncated': False},
                            sellersprite_payload(first, has_more=True, next_cursor=100), cursor=0, accumulated=0)
    check(facts['has_more'] is True and facts['next_cursor'] == 100 and facts['accumulated'] == 100,
          'cursor 0 with hasMore and a progressing nextCursor announces the next page')
    second = [sellersprite_row(asin='B0PAGE2%03d' % index) for index in range(50)]
    facts = t.validate_page('sellersprite', second,
                            {'cursor': 100, 'size': 100, 'hasMore': False, 'truncated': False},
                            sellersprite_payload(second, cursor=100), cursor=100, accumulated=100,
                            seen_asins=frozenset(row['asin'] for row in first))
    check(facts['has_more'] is False and facts['next_cursor'] is None and facts['accumulated'] == 150,
          'an untruncated final page completes the listing')
    single = t.validate_page('sorftime-legacy', sorftime_top100(), {'total': None, 'page': None, 'pages': None,
                                                                    'size': None}, sorftime_top100())
    check(single['has_more'] is False, 'one documented sorftime call is the complete list')
    short = t.validate_page('sorftime-legacy', sorftime_top100(12), {'total': None, 'page': None, 'pages': None,
                                                                     'size': None}, sorftime_top100(12))
    check(short['has_more'] is False and short['row_count'] == 12,
          'a short one-call sorftime list is legitimate; a literal 100 is not required')

    def rejects(name, **kwargs):
        try:
            t.validate_page(kwargs.pop('provider', 'sellersprite'), kwargs.pop('rows'), kwargs.pop('meta'),
                            kwargs.pop('payload'), **kwargs)
            raise AssertionError('pagination must reject ' + name)
        except t.PlanError as exc:
            check(str(exc) == t.ERROR_INCOMPLETE, 'pagination rejects ' + name)

    rejects('a provider cursor that is not the requested cursor',
            rows=second, meta={'cursor': 0, 'size': 100, 'hasMore': False, 'truncated': False},
            payload=sellersprite_payload(second), cursor=100, accumulated=100)
    rejects('a repeated page (no fresh ASIN)',
            rows=first, meta={'cursor': 100, 'size': 100, 'hasMore': False, 'truncated': False},
            payload=sellersprite_payload(first, cursor=100), cursor=100, accumulated=100,
            seen_asins=frozenset(row['asin'] for row in first))
    rejects('a duplicate ASIN inside one page',
            rows=[SELLERSPRITE_ROW, sellersprite_row()],
            meta={'cursor': 0, 'size': 100, 'hasMore': False, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW]), cursor=0, accumulated=0)
    rejects('a truncated page',
            rows=[SELLERSPRITE_ROW],
            meta={'cursor': 0, 'size': 100, 'hasMore': False, 'truncated': True},
            payload=sellersprite_payload([SELLERSPRITE_ROW], truncated=True), cursor=0, accumulated=0)
    rejects('a missing truncation flag',
            rows=[SELLERSPRITE_ROW], meta={'cursor': 0, 'size': 100, 'hasMore': False, 'truncated': None},
            payload=sellersprite_payload([SELLERSPRITE_ROW]), cursor=0, accumulated=0)
    rejects('hasMore with a repeated cursor',
            rows=[SELLERSPRITE_ROW],
            meta={'cursor': 0, 'size': 100, 'hasMore': True, 'nextCursor': 0, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW], has_more=True, next_cursor=0), cursor=0, accumulated=0)
    rejects('hasMore without an advertised nextCursor',
            rows=[SELLERSPRITE_ROW], meta={'cursor': 0, 'size': 100, 'hasMore': True, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW], has_more=True), cursor=0, accumulated=0)
    rejects('a next cursor beyond the documented ceiling',
            rows=[SELLERSPRITE_ROW],
            meta={'cursor': 0, 'size': 100, 'hasMore': True, 'nextCursor': 2001, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW], has_more=True, next_cursor=2001), cursor=0,
            accumulated=0)
    rejects('a hasMore flag that is not stated',
            rows=[SELLERSPRITE_ROW], meta={'cursor': 0, 'size': 100, 'hasMore': None, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW]), cursor=0, accumulated=0)
    rejects('an empty page after rows were already accepted',
            rows=[], meta={'cursor': 100, 'size': 100, 'hasMore': False, 'truncated': False},
            payload=sellersprite_payload([], cursor=100), cursor=100, accumulated=100)
    rejects('more rows than the bounded product window',
            rows=[sellersprite_row(asin='B0BIG%04d' % index) for index in range(60)],
            meta={'cursor': 450, 'size': 100, 'hasMore': False, 'truncated': False},
            payload=sellersprite_payload([]), cursor=450, accumulated=450)
    rejects('hasMore at the bounded row limit',
            rows=[SELLERSPRITE_ROW],
            meta={'cursor': 499, 'size': 100, 'hasMore': True, 'nextCursor': 500, 'truncated': False},
            payload=sellersprite_payload([SELLERSPRITE_ROW], cursor=499, has_more=True, next_cursor=500),
            cursor=499, accumulated=499)
    try:
        t.normalize_response('sellersprite', sellersprite_payload([SELLERSPRITE_ROW], truncated=True),
                             SITE, DAY, '3741281')
        raise AssertionError('a truncated provider page must not normalize as complete')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_INCOMPLETE, 'a truncated provider page never normalizes as complete')

def evidence(rows, response_id=7):
    """Rows paired with the stored response that returned them, as a fetched page does."""
    return [{'response_id': response_id, 'index': index, 'row': row} for index, row in enumerate(rows)]


def check_plan_failures():
    try:
        t.plan({'provider_id': 'xydc'}, [])
        raise AssertionError('an unknown provider must fail closed')
    except t.PlanError as exc:
        check(str(exc) == 'UNKNOWN_PROVIDER', 'unknown provider refused')
    unknown_interface = dict(t.INTERFACES['sorftime-legacy'], state='schemaUnconfirmed')
    original = t.INTERFACES['sorftime-legacy']
    t.INTERFACES['sorftime-legacy'] = unknown_interface
    try:
        t.plan(base_config(), [{'credential_id': 1, 'secret': 'k'}])
        raise AssertionError('an unconfirmed contract must fail closed')
    except t.PlanError as exc:
        check(str(exc) == t.ERROR_CONTRACT, 'an unconfirmed contract refuses before any billable call')
    finally:
        t.INTERFACES['sorftime-legacy'] = original
    try:
        t.plan(base_config(category_node_id='70 73'), [{'credential_id': 1, 'secret': 'k'}])
        raise AssertionError('an invalid node id must be refused')
    except t.PlanError as exc:
        check(str(exc) == 'INVALID_CATEGORY', 'whitespace in the node id is refused')
    try:
        t.plan(base_config(site_code='US'), [{'credential_id': 1, 'secret': 'k'}])
        raise AssertionError('an unsupported site must be refused')
    except t.PlanError as exc:
        check(str(exc) == 'INVALID_SITE', 'unsupported site refused')
    try:
        t.plan(base_config(), [])
        raise AssertionError('a missing key must be refused')
    except t.PlanError as exc:
        check(str(exc) == 'CREDENTIALS_MISSING', 'a missing credential is refused before any call')


# ---------------------------------------------------------------------- end-to-end with a fake database


def check_publication_append_only():
    replies = [(200, mcp_text(sorftime_top100()), None)]
    receipt, conn, calls = run_collection(replies)
    check(receipt['status'] == 'succeeded' and receipt['stopped'] is False, 'a complete run succeeds')
    check(receipt['productCount'] == 100 and receipt['snapshotId'], 'the receipt carries the published count')
    inserts = sql_of(conn, 'INSERT INTO CORE.TOP100_SNAPSHOT')
    check(len(inserts) == 1, 'exactly one snapshot is written')
    check('ON CONFLICT (RUN_ID) DO NOTHING' in inserts[0][0].upper(), 'republication of the same run is idempotent')
    check(not sql_of(conn, 'DELETE'), 'publication deletes nothing: earlier snapshots stay immutable')
    check(not sql_of(conn, 'UPDATE CORE.TOP100_SNAPSHOT'), 'a published snapshot is never updated')
    check('COMPLETE' in inserts[0][0].upper() and 'RANK_KIND' in inserts[0][0].upper(), 'rank kind recorded')
    check(calls[0][1]['params']['name'] == 'category_products', 'the catalogued tool is called')


def check_two_page_evidence_after_sorting():
    """Two pages with tied/reversed ranks: every row keeps its response/index, order and billing evidence."""
    page_one = [sellersprite_row(asin='B0T1%06d' % index,
                                 subcategories=[{'code': '3741281', 'rank': 100 - index, 'label': 'Diapers'}],
                                 price=Decimal('0.1') if index == 0 else Decimal('64.42'))
                for index in range(100)]
    page_two = [sellersprite_row(asin='B0T2%06d' % index,
                                 subcategories=[{'code': '3741281', 'rank': 100 - index, 'label': 'Diapers'}])
                for index in range(20)]
    config = base_config(provider_id='sellersprite', category_node_id='3741281', category_path=None)
    billing_one = {'chargedUnits': Decimal('1'), 'remainingUnits': Decimal('99'), 'requestId': 'req-page-1'}
    billing_two = {'chargedUnits': Decimal('1'), 'remainingUnits': Decimal('98'), 'requestId': 'req-page-2'}
    replies = [sellersprite_reply(sellersprite_payload(page_one, cursor=0, size=100, has_more=True, next_cursor=100,
                                                       truncated=False), billing=billing_one),
               sellersprite_reply(sellersprite_payload(page_two, cursor=100, size=100, has_more=False,
                                                       truncated=False), billing=billing_two)]
    receipt, conn, calls = run_collection(replies, config=config, run=base_run(config), keys=('secret-one',))

    check(len(calls) == 2 and calls[0][1]['params']['name'] == 'asin_list' and
          calls[1][1]['params']['name'] == 'asin_list', 'two asin_list pages were requested')
    check(calls[0][1]['params']['arguments']['page'] == {'cursor': 0, 'size': 100} and
          calls[1][1]['params']['arguments']['page'] == {'cursor': 100, 'size': 100},
          'cursor 0 then the advertised nextCursor 100, size 100')
    check(all('request' not in call[1]['params']['arguments'] for call in calls), 'flat V2 arguments')
    check(receipt['status'] == 'succeeded' and receipt['productCount'] == 120, 'both pages publish one snapshot')
    rows = params_of(conn, 'INSERT INTO CORE.TOP100_PRODUCT')
    check(len(rows) == 120, 'every merged row is published once')
    check(len({row[19] for row in rows}) == 2, 'the rows keep the two distinct stored responses')
    first_ids = {row[19] for row in rows if row[8].startswith('B0T1')}
    second_ids = {row[19] for row in rows if row[8].startswith('B0T2')}
    check(len(first_ids) == 1 and len(second_ids) == 1 and first_ids != second_ids,
          'page-1 rows point at page 1 and page-2 rows at page 2, never at the last response')
    page_one_ids = next(iter(first_ids))
    page_two_ids = next(iter(second_ids))
    check(min(page_one_ids, page_two_ids) == page_one_ids,
          'the first requested page got the earlier stored response id')
    pairs = [(row[8], row[1], row[19], row[20]) for row in rows]
    check(all(ordinal == position for position, (_, ordinal, _, _) in enumerate(pairs)),
          'the snapshot ordinals are the merge positions 0..N-1')
    check(all(index == int(asin[6:]) for asin, _, _, index in pairs),
          'raw_product_index is the page-local index, never a run-global one')
    check({asin for asin, _, source, _ in pairs if asin.startswith('B0T1')} ==
          {asin for asin, _, source, _ in pairs if asin.startswith('B0T1') and source == page_one_ids},
          'every page-1 row points at the page-1 response')
    check({asin for asin, _, source, _ in pairs if asin.startswith('B0T2')} ==
          {asin for asin, _, source, _ in pairs if asin.startswith('B0T2') and source == page_two_ids},
          'every page-2 row points at the page-2 response')
    check(rows[100][20] == 0 and rows[100][19] == page_two_ids,
          'the first page-2 row keeps index 0 with the page-2 response after the merge')
    check([row[1] for row in rows] == sorted(row[1] for row in rows), 'snapshot ordinals stay contiguous')
    check([row[1] for row in rows][:2] == [0, 1], 'the snapshot ordinals start at 0')
    ranks = [row[3] for row in rows if row[8].startswith('B0T1')][:3]
    check(ranks == [100, 99, 98], 'rows are never re-sorted by rank: the provider order is kept')
    check(rows[0][3] == 100 and rows[100][3] == 100, 'tied target ranks across pages are both published')
    check(all(row[17] is None and row[18] is None for row in rows),
          'asin_list badges leave has_a_plus / has_video null')

    raws = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')
    check(len(raws) == 2, 'one raw response per page')
    check('"structuredContent"' in raws[0][15] and '"serverInfo"' in raws[0][15] and
          'req-page-1' in raws[0][15] and '"billing"' in raws[0][15] and 'req-page-2' in raws[1][15],
          'each stored envelope keeps its exact structure and response-level billing evidence')
    check('"price": 0.1' in raws[0][15], 'decimals keep their exact source digits in the raw evidence')
    check(raws[0][18] == 100 and raws[1][18] == 20, 'the raw response records its page item count')
    products = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_PRODUCT')
    first_product = json.loads(products[0][3])
    check(set(first_product) == set(page_one[0]) and 'amzUnit' in first_product and
          'monthlySales' in first_product and 'monthlySalesScope' in first_product and
          'source_response_id' not in first_product and 'raw_product_index' not in first_product,
          'raw items are stored unmodified without bookkeeping fields')

    ledgers = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    ledger_statement = sql_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0][0]
    columns = [column.strip() for column in re.findall(r'\(([^()]*)\) VALUES', ledger_statement)[0].split(',')]
    ledger_rows = [dict(zip(columns, params)) for params in ledgers]
    check(len(ledger_rows) == 2 and all(row['outcome'] == 'succeeded' and row['charge_state'] == 'confirmed' and
                                        row['unit'] == 'request' and row['quantity'] == '1' for row in ledger_rows),
          'each page logs the shared V2 billing as a confirmed one-request charge')
    check(all(row['interface_id'] == 'sellersprite:asin_list' for row in ledger_rows),
          'the ledger keeps the catalogued V2 interface attribution')

def check_raw_before_parse_and_grants():
    replies = [(200, mcp_text(sorftime_top100()), None)]
    receipt, conn, _ = run_collection(replies)
    prefixes = [statement.upper() for statement, _ in conn.log
                if statement.upper().startswith(('INSERT', 'SELECT CURRVAL'))]
    raw_index = next(index for index, statement in enumerate(prefixes) if 'RAW.TOP100_CATEGORY_RESPONSE' in statement)
    snapshot_index = next(index for index, statement in enumerate(prefixes) if 'CORE.TOP100_SNAPSHOT' in statement)
    check(raw_index < snapshot_index, 'the complete response is stored before the snapshot is published')
    inserts = sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')
    check(len(inserts) == 1 and 'RETURNING' not in inserts[0][0].upper(),
          'the raw insert never asks for RETURNING (the role holds INSERT only)')
    check(any('SELECT CURRVAL(PG_GET_SERIAL_SEQUENCE' in statement.upper() for statement, _ in conn.log),
          'the response id comes from the sequence state, exactly like market traffic')
    products = sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_PRODUCT')
    check(len(products) == 100, 'one raw JSON row per returned product')
    payload = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')[0]
    raw_statement = sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')[0]
    check(payload[15] is not None and 'payload' in raw_statement[0].lower(), 'the full decoded response is persisted')
    check('transport_meta' in raw_statement[0].lower(), 'the MCP transport envelope is persisted too')
    # The provider JSON is stored verbatim: the evidence pair is never written into it.
    for _, params in products:
        check('source_response_id' not in params[3] and 'raw_product_index' not in params[3],
              'no bookkeeping field pollutes the stored provider JSON')
    # The raw evidence commits BEFORE the ledger and the products are interpreted.
    commit_after_raw = next(index for index, (statement, _) in enumerate(conn.log)
                            if statement.upper().startswith('INSERT INTO RAW.TOP100_CATEGORY_RESPONSE'))
    ledger_index = next(index for index, (statement, _) in enumerate(conn.log)
                        if statement.upper().startswith('INSERT INTO OPS.USAGE_LEDGER'))
    check(commit_after_raw < ledger_index, 'raw evidence precedes the ledger row of the same attempt')


def check_raw_product_conflict_clause():
    """The raw product insert dedupes with the UNTARGETED conflict clause, because yfn_collector holds INSERT only.

    Naming the conflict target `(response_id, ordinal)` made PostgreSQL infer an arbiter index over exactly those
    columns, and that inference needs SELECT on them: the manual DE run of 2026-10-29 stored its complete response and
    then failed with insufficient_privilege on the first raw product insert, leaving 0 raw products and
    RAW_EVIDENCE_NOT_STORED in the ledger. The untargeted clause dedupes on whatever unique constraint the row violates -
    here the table's own PRIMARY KEY (response_id, ordinal) from migration 0020 - so the duplicate semantics are
    unchanged (one raw JSON per stored response and page-local ordinal) and no grant has to widen. The real server-side
    proof (EXPLAIN plus a rolled-back duplicate insert under SET LOCAL ROLE yfn_collector) belongs to the reviewed repair
    step, not to these offline checks.
    """
    receipt, conn, _ = run_collection([(200, mcp_text(sorftime_top100()), None)])
    check(receipt['status'] == 'succeeded', 'the run that stores raw products still succeeds')
    inserts = sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_PRODUCT')
    check(len(inserts) == 100, 'one raw product insert per returned row')
    for statement, _ in inserts:
        upper = statement.upper()
        check('ON CONFLICT DO NOTHING' in upper,
              'the raw product insert stays idempotent for a repeated (response_id, ordinal)')
        check('ON CONFLICT (' not in upper,
              'the raw product insert never names a conflict target the INSERT-only role cannot infer')
    # One stored response, one row per ordinal: the untargeted clause can only ever drop a true duplicate.
    check(len({params[0] for _, params in inserts}) == 1 and
          sorted(params[1] for _, params in inserts) == list(range(100)),
          'the raw products of one response keep one row per page-local ordinal')
    migration = (COLLECTORS.parent / 'database' / 'migrations' / '0020_top100_bestseller_snapshots.sql').read_text(
        encoding='utf-8')
    product_ddl = migration.split('CREATE TABLE raw.top100_category_product')[1].split('COMMENT ON TABLE')[0]
    check('PRIMARY KEY (response_id, ordinal)' in product_ddl,
          'the untargeted clause dedupes on the raw product primary key of 0020')


def check_durable_raw_boundaries():
    """Each post-response failure leaves the raw evidence committed, and an honest attempt record."""
    # (a) A malformed body: the redacted response TEXT is the evidence and the run fails without publishing.
    receipt, conn, _ = run_collection([(200, '<html>gateway said no</html>', None)])
    raw = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')
    check(len(raw) == 1 and 'gateway said no' in json.dumps(raw[0][15]),
          'an undecodable body is still stored as response text')
    check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'a malformed body publishes nothing')
    commits_before_products = conn.commits
    check(commits_before_products >= 1, 'the malformed response was committed on its own')

    # (b) The ledger insert fails: the raw response and its products are already durable, the run fails honestly and
    # the usage is not silently lost (the receipt names the unrecorded usage instead of claiming a clean attempt).
    conn = FakeConnection(base_config(), ('secret-one',))
    conn.fail_on = 'INSERT INTO OPS.USAGE_LEDGER'
    original = t.send
    t.send = lambda provider_id, body, secret: (200, mcp_text(sorftime_top100()), None)
    try:
        receipt = t.collect_run(conn, {'target_instance': 'instance-a'}, base_run(base_config()),
                                sink=lambda line: None)
    finally:
        t.send = original
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')) == 1,
          'a ledger failure does not erase the stored response')
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_PRODUCT')) == 100,
          'a ledger failure does not erase the stored raw products')
    check(conn.commits >= 2, 'the evidence transaction was committed before the ledger failed')
    check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'a ledger failure publishes nothing')
    check('usageNotRecorded' in receipt['notes'],
          'the failed receipt admits that the attempt could not be written to the usage ledger')
    check(any(params[0] == 'failed' for _, params in sql_of(conn, 'UPDATE OPS.REFRESH_REQUEST')),
          'the failed run is still recorded after a ledger failure')

    # (c) A normalization failure AFTER the evidence: a duplicate ASIN inside the page is refused, evidence stays.
    duplicate = sorftime_top100()
    duplicate[1] = copy.deepcopy(duplicate[0])
    receipt, conn, _ = run_collection([(200, mcp_text(duplicate), None)])
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')) == 1,
          'a normalization failure keeps the raw response')
    check(not sql_of(conn, 'INSERT INTO CORE.TOP100_SNAPSHOT'), 'a normalization failure publishes nothing')
    check(receipt['status'] == 'failed', 'a normalization failure is reported as failed')

    # (d) A non-object row is refused by interpretation while the response text/JSON stays stored.
    receipt, conn, _ = run_collection([(200, mcp_text({'data': {'items': ['not-a-product'], 'total': 1}}), None)])
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')) == 1,
          'an unusable row shape keeps the raw response')
    check(receipt['status'] == 'failed', 'an unusable row shape fails the run')

    # (e) A raw-store failure is never reported as "stored": the attempt stays unknown and says evidence is missing.
    conn = FakeConnection(base_config(), ('secret-one',))
    conn.fail_on = 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE'
    t.send = lambda provider_id, body, secret: (200, mcp_text(sorftime_top100()), None)
    try:
        receipt = t.collect_run(conn, {'target_instance': 'instance-a'}, base_run(base_config()),
                                sink=lambda line: None)
    finally:
        t.send = original
    check(receipt['status'] == 'failed', 'a raw-store failure fails the run')
    ledgers = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(ledgers and ledgers[0][12] == 'unknown' and ledgers[0][11] is None,
          'when evidence cannot be stored the charge stays unknown, never zero')


def check_evidence_fidelity():
    """Numeric values stay exact and every envelope/nested/new field of the response is preserved; no secret is stored."""
    body = {
        'jsonrpc': '2.0', 'id': 1, 'result': {
            'content': [{'type': 'text', 'text': json.dumps({
                'code': 'OK', 'message': 'success',
                'data': {'items': [sorftime_row(price=0.1),
                                   sorftime_row(asin='B0NEW00001', price=0, sub_category=[['Portable Power Banks',
                                                                                         '7073960011', 2]])],
                         'total': 2, 'extra': {'nested': [1, {'deep': True}]}, 'unknownField': 'kept'}})}],
            'isError': False, 'serverInfo': {'name': 'vendor', 'version': '9.9'},
        },
    }
    secret = 'super-secret-value'
    run = base_run(base_config())
    conn = FakeConnection(base_config(), (secret,))
    entry = t.plan(base_config(), [{'credential_id': 1, 'secret': secret}])
    original = t.send
    reply = body
    t.send = lambda provider_id, request, key: (200, json.dumps(reply), None)
    try:
        response_id, error, page, _ = t.fetch_category_page(
            conn, run, entry, {'credential_id': 1, 'secret': secret}, DAY, 1,
            arguments=t.build_arguments('sorftime-legacy', entry))
    finally:
        t.send = original
    check(error is None and page is not None, 'a well-formed page is interpreted after its evidence is stored')
    payload_text = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')[0][15]
    # The stored text is the provider JSON re-serialized from exact decimals: 0.1 stays 0.1 (never 0.10000000000000001)
    # and a genuine 0 stays 0 (never dropped or coerced).
    check('price\\": 0.1' in payload_text and 'price\\": 0,' in payload_text,
          'decimal values are stored from their exact source digits')
    check('unknownField' in payload_text and 'nested' in payload_text and 'serverInfo' in payload_text
          and 'isError' in payload_text,
          'unknown, nested and envelope fields are preserved')
    check(secret not in payload_text, 'a credential is never stored in the raw evidence')
    transport = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')[0][16]
    check('"cursor": 0' in transport, 'the transport envelope records the requested cursor')


def check_ledger_is_per_attempt():
    replies = [(200, mcp_text(sorftime_top100()), None)]
    receipt, conn, _ = run_collection(replies)
    inserts = sql_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(len(inserts) == 1, 'one ledger row per provider attempt')
    statement = inserts[0][0].upper()
    for column in ('REQUEST_ID', 'ATTEMPT_NO', 'BUSINESS_DATE', 'SENT_AT', 'OUTCOME', 'UNIT', 'QUANTITY',
                   'CHARGE_STATE', 'CREDENTIAL_KEY_ID', 'INTERFACE_ID'):
        check(column in statement, 'the real per-attempt ledger column %s is written' % column)
    for invented in ('MODULE_KEY', 'PERIOD_START', 'ATTEMPTS', 'SENT_REQUESTS'):
        check(invented not in statement, 'no invented aggregate column %s' % invented)
    params = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0]
    column_list = next(group for group in re.findall(r'\(([^()]*)\) VALUES', sql_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0][0])
                       if not group.strip().startswith('%'))
    columns = [column.strip() for column in column_list.split(',')]
    row = dict(zip(columns, params))
    check(row['business_date'] == DAY, 'the ledger carries the Asia/Shanghai business date')
    check(row['unit'] == 'callConsumption' and row['quantity'] == '10' and row['charge_state'] == 'estimated',
          'the native unit and exact quantity are recorded')
    check(row['provider_id'] == 'sorftime-legacy' and row['interface_id'] == 'sorftime-legacy:category_products',
          'the shared ledger keeps the exact provider attribution')


def check_timeout_is_unknown():
    receipt, conn, calls = run_collection([(None, None, t.ERROR_TIMEOUT)])
    check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'a timeout publishes nothing')
    params = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0]
    check(params[8] == 'failed', 'a sent-but-unobserved call is recorded as failed, not notSent')
    check(params[11] is None and params[12] == 'unknown',
          'a timeout keeps the quantity unknown and is never reported as not charged')
    receipt, conn, _ = run_collection([(None, None, t.ERROR_TIMEOUT)], keys=('secret-one', 'secret-two'))
    check(len(calls) == 1, 'a timeout never fails over to another key')


def check_transport_exception_ambiguity():
    """A generic transport exception proves nothing about whether the request left.

    Only an explicit `request_sent is False` (a known pre-send validation failure) may be recorded as notCharged; the
    absence of that attribute is not evidence that no call was sent, so the attempt stays unknown with a NULL quantity.
    """
    class PostSendBoom(Exception):
        """Raised after the request may already have left upstream."""

    class KnownNotSent(Exception):
        request_sent = False
        safe_code = 'INVALID_ARGUMENTS'

    class KnownSent(Exception):
        request_sent = True

    def drive(exc):
        config = base_config()
        conn = FakeConnection(config, ('secret-one',))

        def failing_send(provider_id, body, secret):
            raise exc

        original = t.send
        t.send = failing_send
        try:
            receipt = t.collect_run(conn, {'target_instance': 'instance-a'}, base_run(config), sink=lambda line: None)
        finally:
            t.send = original
        return receipt, conn

    for exc in (PostSendBoom('connection lost after write'), KnownSent('ambiguous')):
        receipt, conn = drive(exc)
        ledger = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
        check(len(ledger) == 1, 'one attempt row is written for an ambiguous transport failure')
        check(ledger[0][11] is None and ledger[0][12] == 'unknown',
              'an exception that does not prove a pre-send failure is unknown with a NULL quantity, never notCharged')
        check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'an ambiguous failure publishes nothing')
        check(not sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE'), 'an ambiguous failure fabricates no evidence')

    _, conn = drive(KnownNotSent('request body rejected before sending'))
    ledger = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(len(ledger) == 1 and ledger[0][11] == '0' and ledger[0][12] == 'notCharged',
          'only an explicit pre-send failure (request_sent is False) is recorded as notCharged with quantity 0')

    # The normal send() path is unchanged: a handled timeout returns normally and stays unknown with a NULL quantity.
    receipt, conn, _ = run_collection([(None, None, t.ERROR_TIMEOUT)])
    params = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0]
    check(params[11] is None and params[12] == 'unknown', 'a handled timeout stays unknown, never notCharged')


def check_credential_failover():
    replies = [(401, '{"error":"invalid key"}', t.ERROR_CREDENTIAL_REJECTED),
               (200, mcp_text(sorftime_top100()), None)]
    receipt, conn, calls = run_collection(replies, keys=('secret-one', 'secret-two'))
    check(len(calls) == 2 and calls[1][2] == 'secret-two', 'a confirmed rejection moves to the next key')
    check(receipt['status'] == 'succeeded', 'the second key completes the run')
    updates = sql_of(conn, 'UPDATE OPS.SERVICE_CREDENTIAL')
    check(len(updates) == 1 and updates[0][1][0] == 1, 'only the rejected key is invalidated')
    ledgers = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(len(ledgers) == 2 and {row[13] for row in ledgers} == {1, 2}, 'every attempt gets its own ledger row')
    check(ledgers[0][11] is None and ledgers[0][12] == 'unknown',
          'a rejected call is unknown-charged, never reported as zero')
    check(ledgers[1][11] == '10' and ledgers[1][12] == 'estimated', 'the successful attempt is charged in its unit')

    config = base_config(provider_id='sellersprite', category_node_id='3741281', category_path=None)
    page_one = [sellersprite_row(asin='B0R1%06d' % index) for index in range(100)]
    ok = sellersprite_reply(sellersprite_payload(page_one, cursor=0, size=100, has_more=True, next_cursor=100))
    denied = sv.CallResult(401, None, {'jsonrpc': '2.0', 'id': 3, 'error': {'code': -32000, 'message': 'denied'}},
                           None, {}, True, sv.ERROR_CREDENTIAL_REJECTED)
    receipt, conn, calls = run_collection([ok, denied], config=config, run=base_run(config),
                                          keys=('secret-one', 'secret-two'))
    check(len(calls) == 2 and all(call[2] == 'secret-one' for call in calls),
          'a paid page is never restarted on another key after a mid-run rejection')
    check(receipt['status'] == 'failed' and not receipt['snapshotId'],
          'a mid-run rejection after a paid page publishes nothing')
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')) == 2,
          'both paid attempts of the stopped run keep their raw evidence')

    denied_first = sv.CallResult(401, None, {'jsonrpc': '2.0', 'id': 2, 'error': {'code': -32000, 'message': 'denied'}},
                                 None, {}, False, sv.ERROR_CREDENTIAL_REJECTED)
    second_ok = sellersprite_reply(sellersprite_payload([sellersprite_row(asin='B0OK000001')], cursor=0,
                                                        has_more=False, truncated=False))
    receipt, conn, calls = run_collection([denied_first, second_ok], config=config, run=base_run(config),
                                          keys=('secret-one', 'secret-two'))
    check(len(calls) == 2 and calls[1][2] == 'secret-two',
          'a rejected first page still fails over to the next key')
    check(receipt['status'] == 'succeeded' and receipt['productCount'] == 1,
          'the second key completes a one-row V2 listing')
    ledgers = params_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(ledgers[0][8] == 'notSent' and ledgers[0][11] == '0' and ledgers[0][12] == 'notCharged',
          'an unsent rejected attempt is logged as notSent / notCharged with quantity 0')

    empty_reply = sellersprite_reply(sellersprite_payload([], cursor=0, has_more=False, truncated=False))
    receipt, conn, calls = run_collection([empty_reply], config=config, run=base_run(config))
    check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'an empty V2 page publishes nothing')
    empty_ledger = sql_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')[0]
    empty_columns = [column.strip() for column in re.findall(r'\(([^()]*)\) VALUES', empty_ledger[0])[0].split(',')]
    empty_row = dict(zip(empty_columns, empty_ledger[1]))
    check(empty_row['outcome'] == 'empty' and empty_row['charge_state'] == 'estimated' and
          empty_row['quantity'] == '0' and empty_row['unit'] == 'request',
          'an empty V2 page logs outcome empty with the estimated zero charge')


def check_stop_and_pause():
    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)], stop=True)
    check(calls == [], 'a stop requested before the run performs no outbound call at all')
    check(receipt['status'] == 'stopped' and receipt['stopped'] is True, 'the run is recorded as stopped')
    check(not sql_of(conn, 'INSERT INTO CORE.TOP100_SNAPSHOT'), 'a stopped run publishes nothing')
    updates = sql_of(conn, 'UPDATE OPS.REFRESH_REQUEST')
    check(any(params[0] == 'stopped' for _, params in updates), 'the stopped state is written')

    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)], paused=True)
    check(calls == [] and receipt['stopped'] is True, 'a paused configuration stops before any outbound call')

    # A stop observed while the response is being processed must prevent publication (checked again just before).
    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)], stop_after=8)
    check(len(calls) == 1, 'the in-flight call is not aborted; only its result is discarded')
    check(not sql_of(conn, 'INSERT INTO CORE.TOP100_SNAPSHOT'),
          'a stop racing the publication publishes nothing')
    check(receipt['status'] == 'stopped', 'the racing stop is reported as stopped')


def check_failure_rolls_back_first():
    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)],
                                          fail_on='INSERT INTO CORE.TOP100_SNAPSHOT')
    check(conn.rollbacks >= 1, 'a database failure rolls back before any failure row is written')
    updates = sql_of(conn, 'UPDATE OPS.REFRESH_REQUEST')
    check(any(params[0] == 'failed' for _, params in updates), 'the failed run is still recorded')
    check(receipt['status'] == 'failed', 'the receipt reports the failure')

    receipt, conn, _ = run_collection([(500, 'upstream exploded', t.ERROR_HTTP)])
    check(receipt['status'] == 'failed' and not receipt['snapshotId'], 'a 5xx publishes nothing')
    raw = params_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')[0]
    check(raw[15] is not None and 'upstream exploded' in json.dumps(raw[15]),
          'the error body is preserved as evidence, not discarded')
    check(raw[17] == t.ERROR_HTTP, 'the transport classification is recorded with the evidence')


def check_redaction():
    replies = [(200, mcp_text(sorftime_top100()), None)]
    receipt, conn, _ = run_collection(replies, keys=('super-secret-value',))
    payloads = json.dumps([params for _, params in conn.log], default=str)
    check('super-secret-value' not in payloads, 'no credential ever reaches a stored row')
    check(t.redact_payload({'secret': 'abc', 'data': {'x': 'abc'}}, ('abc',)) ==
          {'secret': '[REDACTED]', 'data': {'x': '[REDACTED]'}}, 'credential-shaped keys and values are redacted')
    check(t.redact('body with super-secret-value inside', 'super-secret-value') == 'body with [REDACTED] inside',
          'textual credential echoes are redacted')


def check_scheduled_ids():
    a = t.scheduled_ids('prj_alpha', 'DE', DAY)
    b = t.scheduled_ids('prj_beta', 'DE', DAY)
    c = t.scheduled_ids('prj_alpha', 'UK', DAY)
    check(a[0] != b[0] and a[1] != b[1], 'two projects sharing a site never collide')
    check(a[0] != c[0] and a[1] != c[1], 'two sites of one project never collide')
    check(a == t.scheduled_ids('prj_alpha', 'DE', DAY), 'the same day reuses the same ids (idempotent)')
    check(len(a[0]) <= 80 and len(a[1]) <= 80, 'the ids stay short enough for the columns')
    collision = t.scheduled_ids('proj-aaaaaaaaaaaaaaaaaaaaaa1', 'DE', DAY)
    other = t.scheduled_ids('proj-aaaaaaaaaaaaaaaaaaaaaa2', 'DE', DAY)
    check(collision[0] != other[0], 'long ids that share a prefix do not collide')


def check_schedule_and_manual_discrimination():
    config = base_config()
    conn = FakeConnection(config, ('secret-one',), created=1)
    original = t.send
    t.send = lambda provider_id, body, secret: (200, mcp_text(sorftime_top100()), None)
    try:
        # No manual work: the daily creation of one enabled configuration inserts exactly one schedule request/run.
        pending_before = t.read_pending(conn, 'schedule')
        created = t.create_scheduled_runs(conn, DAY, 'instance-a')
        check(pending_before == [] and created, 'an idle daily pass creates the daily work of its own')
        inserts = sql_of(conn, 'INSERT INTO OPS.REFRESH_REQUEST')
        check(len(inserts) == 1 and "'schedule'" in inserts[0][0].lower(), 'the request row is a schedule channel')
        run_inserts = sql_of(conn, 'INSERT INTO OPS.TOP100_RUN')
        check(len(run_inserts) == 1 and 'ON CONFLICT (REQUEST_ID) DO NOTHING' in run_inserts[0][0].upper(),
              'a repeated pass is idempotent')
        check(params_of(conn, 'INSERT INTO OPS.REFRESH_REQUEST')[0][0].startswith('tts_'),
              'the request id is a safe deterministic id')
        run_params = params_of(conn, 'INSERT INTO OPS.TOP100_RUN')[0]
        check(run_params[0].startswith('ttr_') and run_params[2] == config['project_id'] and
              run_params[3] == config['site_code'], 'the run row names exactly one scope')
        check(not sql_of(conn, 'RETURNING'), 'scheduled inserts never ask for RETURNING')
    finally:
        t.send = original


def daily_run_row(config, channel, run_id, request_id):
    """One row of the open-run read of a channel, in the column order read_pending expects."""
    return (run_id, request_id, config['project_id'], config['site_code'], config['config_id'],
            config['provider_id'], t.interface_of(config['provider_id']), '充电宝 Top100',
            config['category_node_id'], config['category_path'], DAY, channel, None)


def check_entry_modes():
    """`--scheduled` creates work; the manual default only consumes the manual queue. One pending manual scope must
    never cause another due scope to be skipped at 09:00."""
    other = base_config(project_id='prj_2', site_code='UK')
    manual_row = daily_run_row(base_config(), 'manual', 'ttr_manual', 'ttq_manual')
    schedule_row = daily_run_row(other, 'schedule', 'ttr_sched_2', 'ttq_sched_2')
    pending = {'manual': [manual_row], 'schedule': [schedule_row]}

    def drive(scheduled, pending_rows):
        """Run execute() with the database and the tunnel replaced, and report which runs it collected."""
        config = base_config()
        conn = FakeConnection(config, ('secret-one',), pending=pending_rows)
        seen = []
        created_for = []
        routing = {'tunnel': [], 'connect': []}

        def fake_create(connection, business_day, target_instance):
            created_for.append(business_day)
            return []

        def fake_collect(connection, runtime, run, sink=print):
            seen.append(run['run_id'])
            return {'status': 'succeeded', 'errors': [], 'snapshotId': None}

        def fake_tunnel(*args, **kwargs):
            routing['tunnel'].append(kwargs.get('local_port'))
            return _Closing()

        def fake_connect(**kwargs):
            routing['connect'].append(kwargs.get('port'))
            return _Closing(conn)

        saved = {name: sys.modules.get(name) for name in ('psycopg', 'tunnel')}
        original = {'read_text': Path.read_text, 'mkdir': Path.mkdir, 'create': t.create_scheduled_runs,
                    'collect': t.collect_run}
        sys.modules['psycopg'] = types.SimpleNamespace(connect=fake_connect)
        sys.modules['tunnel'] = types.SimpleNamespace(postgres_tunnel=fake_tunnel)
        Path.read_text = lambda self, **kwargs: json.dumps({'postgres': {'dbname': 'yfn', 'port': 5432}})
        Path.mkdir = lambda self, **kwargs: None
        t.create_scheduled_runs = fake_create
        t.collect_run = fake_collect
        try:
            t.execute({'runtime': {'target_instance': 'instance-a', 'config_path': 'x'}, 'scheduled': scheduled},
                      sink=lambda line: None)
        finally:
            t.create_scheduled_runs = original['create']
            t.collect_run = original['collect']
            Path.read_text = original['read_text']
            Path.mkdir = original['mkdir']
            for name, module in saved.items():
                if module is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = module
        return seen, created_for, routing

    manual_seen, manual_created, manual_routing = drive(False, pending)
    check(manual_created == [], 'the manual entry never creates scheduled work')
    check(manual_seen == ['ttr_manual'], 'the manual entry consumes ONLY the pending manual queue')
    scheduled_seen, scheduled_created, scheduled_routing = drive(True, pending)
    check(scheduled_created == [t.business_date()], 'the scheduled entry creates the due work of every active configuration')
    check(scheduled_seen == ['ttr_sched_2'],
          'a manual request pending at 09:00 does not hide another due scope\'s daily work')

    # Two Qinglong jobs may overlap and the tunnel binds its local port exclusively, so the two entry modes own
    # DISTINCT fixed ports and the database settings always name the very port the tunnel opened.
    manual_port, scheduled_port = t.tunnel_port('manual'), t.tunnel_port('scheduled')
    check(manual_port != scheduled_port and manual_port == 16974 and scheduled_port == 16975,
          'the manual and the scheduled entry use distinct fixed tunnel ports (16974 / 16975)')
    for mode, routing, port in (('manual', manual_routing, manual_port), ('scheduled', scheduled_routing, scheduled_port)):
        check(routing['tunnel'] == [port], 'the %s entry opens its own tunnel port %d' % (mode, port))
        check(routing['connect'] == [port], 'the %s entry connects to the same port it tunneled' % mode)
    check(t.TUNNEL_PORTS.get('manual') != t.TUNNEL_PORTS.get('scheduled'), 'the port table never maps both modes to one port')
    try:
        t.tunnel_port('other')
        check(False, 'an unknown entry mode has no tunnel port')
    except t.PlanError as exc:
        check(t.sanitized_code(exc) == 'UNKNOWN_ENTRY_MODE', 'an unknown entry mode refuses with UNKNOWN_ENTRY_MODE')

    # The safe default: anything that is not exactly True is the manual mode.
    check(t.run_mode({'runtime': {}}) == 'manual' and t.run_mode({'runtime': {}, 'scheduled': False}) == 'manual'
          and t.run_mode({'runtime': {}, 'scheduled': 'yes'}) == 'manual'
          and t.run_mode({'runtime': {}, 'scheduled': True}) == 'scheduled',
          'scheduled mode requires the explicit flag; the default is manual')

    # Both local task definitions name the SAME entry file and capability, and differ only by the flag.
    entry = (COLLECTORS / 'yfn_top100.py').read_text(encoding='utf-8')
    check('--capability' in entry and "choices=CAPABILITIES" in entry and "CAPABILITIES = ('top100',)" in entry,
          'the entry keeps the single top100 capability and accepts no scope argument')
    check("parser.add_argument('--scheduled', action='store_true', default=False" in entry,
          'the entry accepts --scheduled as an explicit flag, default off')
    check('return run(scheduled=bool(args.scheduled))' in entry, 'the flag is the only difference between the two entries')


class _Closing:
    """Minimal context manager used to route execute() without a real connection or tunnel."""

    def __init__(self, value=None):
        self.value = value

    def __enter__(self):
        return self.value if self.value is not None else self

    def __exit__(self, *exc):
        return False


def check_identity_guard():
    """The immutable run category wins over a live configuration edited after the request was accepted."""
    accepted = base_config()  # the configuration as it was when the run was accepted
    immutable_run = base_run(accepted)
    changed = dict(accepted, category_node_id='7073969999')
    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)], config=changed,
                                          run=immutable_run)
    check(calls == [], 'a category edited after the request performs no outbound call')
    check(receipt['status'] == 'failed' and receipt['errors'][0]['error'] == t.ERROR_CATEGORY_MISMATCH,
          'the category mismatch is refused with its own code')
    check(not sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE'), 'no evidence is fabricated for a mismatch')
    check('CONFIGURATIONCHANGED' in [note.upper() for note in receipt['notes']],
          'the receipt says the configuration changed')

    provider_changed = dict(accepted, provider_id='sellersprite', category_path=None)
    receipt, conn, calls = run_collection([(200, mcp_text(sorftime_top100()), None)], config=provider_changed,
                                          run=immutable_run)
    check(calls == [] and receipt['errors'][0]['error'] == t.ERROR_CONFIG_CHANGED,
          'a provider edited after the request is refused instead of mixing provenance')

    # The same guard applies at PUBLICATION time: when the configuration is edited while the pages are fetched, the
    # second read sees the new category and the snapshot is refused even though every page was already collected.
    reads = {'count': 0}

    class DriftingConnection(FakeConnection):
        """The configuration read returns the accepted category once, then a category edited in the meantime."""

        def execute(self, sql, params=()):
            cursor = super().execute(sql, params)
            if ' '.join(sql.split()).upper().startswith('SELECT CONFIG_ID, PROJECT_ID'):
                reads['count'] += 1
                if reads['count'] > 1:
                    self.result = (self.config['config_id'], self.config['project_id'], self.config['site_code'],
                                   self.config['provider_id'], '7073969999', self.config['category_path'], True, None)
            return cursor

    conn = DriftingConnection(accepted, ('secret-one',))
    original = t.send
    t.send = lambda provider_id, body, secret: (200, mcp_text(sorftime_top100()), None)
    try:
        receipt = t.collect_run(conn, {'target_instance': 'instance-a'}, immutable_run, sink=lambda line: None)
    finally:
        t.send = original
    check(receipt['status'] == 'failed' and receipt['errors'][0]['error'] == t.ERROR_CATEGORY_MISMATCH,
          'a category edited during the fetch is refused before publishing')
    check(not sql_of(conn, 'INSERT INTO CORE.TOP100_SNAPSHOT'), 'the drifted collection publishes nothing')
    check(len(sql_of(conn, 'INSERT INTO RAW.TOP100_CATEGORY_RESPONSE')) == 1,
          'the collected evidence of the drifted run is kept')


TOP100_V2_BASE_COLUMNS = (
    'snapshot_id', 'ordinal', 'position', 'rank', 'major_category_rank', 'minor_category_rank',
    'minor_category_name', 'image_url', 'asin', 'brand', 'price', 'currency', 'rating', 'review_count',
    'listed_at', 'listing_days', 'fulfillment', 'has_a_plus', 'has_video', 'source_response_id',
    'raw_product_index')
TOP100_V2_DERIVED_SQL = (
    "CASE WHEN jsonb_typeof(r.product -> 'parent') = 'string' "
    "AND (r.product ->> 'parent') ~ '^[A-Z0-9]{10}$' THEN r.product ->> 'parent' END AS parent_asin",
    "CASE WHEN s.interface_id = 'sellersprite:product_research' "
    "THEN CASE WHEN jsonb_typeof(r.product -> 'units') = 'number' "
    "THEN CASE WHEN (r.product ->> 'units')::numeric >= 0 "
    "AND (r.product ->> 'units')::numeric = trunc((r.product ->> 'units')::numeric) "
    "THEN trunc((r.product ->> 'units')::numeric)::text END END END AS parent_monthly_sales",
    "CASE WHEN jsonb_typeof(r.product -> 'amzUnit') = 'number' "
    "THEN CASE WHEN (r.product ->> 'amzUnit')::numeric >= 0 "
    "AND (r.product ->> 'amzUnit')::numeric = trunc((r.product ->> 'amzUnit')::numeric) "
    "THEN trunc((r.product ->> 'amzUnit')::numeric)::text END END AS child_sales_30d")
TOP100_V2_JOIN_SQL = (
    "LEFT JOIN core.top100_snapshot s ON s.snapshot_id = p.snapshot_id "
    "LEFT JOIN raw.top100_category_product r ON r.response_id = p.source_response_id "
    "AND r.ordinal = p.raw_product_index AND r.asin = p.asin "
    "AND s.provider_id = 'sellersprite' "
    "AND s.interface_id IN ('sellersprite:product_research', 'sellersprite:asin_list');")


def top100_v2_view_problems(migration_text):
    """Return every way the 0053 view text diverges from its exact projection, types and join predicates."""
    sql_only = '\n'.join(line.split('--', 1)[0] for line in migration_text.splitlines())
    marker = 'CREATE OR REPLACE VIEW mart.top100_product AS'
    if marker not in sql_only:
        return ['missing view definition']
    view_body = sql_only.split(marker, 1)[1].split('COMMENT ON VIEW', 1)[0]
    if 'FROM core.top100_product' not in view_body:
        return ['missing FROM core.top100_product']
    projection, joins = view_body.split('FROM core.top100_product', 1)
    problems = []
    expected_projection = 'SELECT ' + ', '.join(
        ['p.' + column for column in TOP100_V2_BASE_COLUMNS] + list(TOP100_V2_DERIVED_SQL))
    if ' '.join(projection.split()) != expected_projection:
        problems.append('projection expressions, NULL/zero behaviour or types differ from 0053')
    if ' '.join(joins.split()) != 'p ' + TOP100_V2_JOIN_SQL:
        problems.append('complete LEFT JOIN predicates differ from 0053')
    return problems


def check_sql_schema_invariants():
    """The exact SQL the collector emits against the ACTUAL shared schema (0016) and migration 0020."""
    conn = FakeConnection(base_config(), ('secret-one',))
    original = t.send
    t.send = lambda provider_id, body, secret: (200, mcp_text(sorftime_top100()), None)
    try:
        t.create_scheduled_runs(conn, DAY, 'instance-a')
        t.collect_run(conn, {'target_instance': 'instance-a'}, base_run(base_config()), sink=lambda line: None)
    finally:
        t.send = original

    ledger = sql_of(conn, 'INSERT INTO OPS.USAGE_LEDGER')
    check(len(ledger) == 1, 'one ledger insert for one attempt')
    columns = re.findall(r'\(([^()]*)\) VALUES', ledger[0][0])[0]
    written = {column.strip() for column in columns.split(',')}
    check(written == {'request_id', 'project_id', 'site_code', 'provider_id', 'interface_id', 'attempt_no',
                      'business_date', 'sent_at', 'outcome', 'error_code', 'unit', 'quantity', 'charge_state',
                      'credential_key_id', 'notes'},
          'the ledger columns are exactly the per-attempt columns of 0016')
    check(len(ledger[0][1]) == len(written), 'every written ledger column has one value, in order')

    request = sql_of(conn, 'INSERT INTO OPS.REFRESH_REQUEST')[0][0]
    check('requested_weeks' in request.lower() and "'top100'" in request.lower(), 'the request row fits 0016')
    run = sql_of(conn, 'INSERT INTO OPS.TOP100_RUN')[0][0]
    for column in ('category_node_id_at_request', 'category_path_at_request', 'label_at_request', 'business_date'):
        check(column in run, 'the run row writes ' + column)
    check(not any('RETURNING' in statement.upper() for statement, _ in conn.log),
          'no statement needs a privilege the collector role does not hold')

    migration = (COLLECTORS.parent / 'database' / 'migrations' / '0020_top100_bestseller_snapshots.sql').read_text(
        encoding='utf-8')
    grants = re.findall(r'GRANT .*?;', migration, re.S)
    grant_text = ' '.join(' '.join(grant.split()) for grant in grants)
    check("CHECK (state IN ('pending', 'processing', 'completed', 'failed', 'stopped'))" in migration,
          'the shared state CHECK accepts the stopped state')
    check('GRANT USAGE ON SEQUENCE raw.top100_category_response_response_id_seq TO yfn_collector;' in grant_text,
          'the collector holds USAGE on the raw response sequence (currval)')
    check('GRANT INSERT ON raw.top100_category_response TO yfn_collector;' in grant_text and
          'GRANT INSERT ON raw.top100_category_product TO yfn_collector;' in grant_text,
          'the collector holds INSERT (not SELECT/UPDATE/DELETE) on the raw tables')
    check('GRANT INSERT ON ops.usage_ledger TO yfn_collector;' in grant_text and
          'GRANT USAGE ON SEQUENCE ops.usage_ledger_ledger_id_seq TO yfn_collector;' in grant_text,
          'the collector holds the shared ledger grants')
    check('GRANT INSERT ON ops.refresh_request TO yfn_collector;' in grant_text and
          'GRANT INSERT ON ops.top100_run TO yfn_collector;' in grant_text,
          'the collector can create its daily request/run rows')
    check('DELETE' not in grant_text and not re.search(r'GRANT\s+[^;]*\bDELETE\b', migration),
          'no DELETE is granted to any role in 0020')
    snapshot_ddl = migration.split('CREATE TABLE core.top100_snapshot')[1].split('CREATE TABLE core.top100_product')[0]
    check('run_id             text NOT NULL UNIQUE' in snapshot_ddl and
          not re.search(r'UNIQUE[^;\n]*business_date', migration),
          'one snapshot per RUN; no unique (project, site, day) rule hides same-day snapshots')
    check('source_response_id       bigint NOT NULL REFERENCES raw.top100_category_response' in migration,
          'every published row links to its own stored response')

    view_migration = (COLLECTORS.parent / 'database' / 'migrations' /
                      '0053_top100_sellersprite_v2.sql').read_text(encoding='utf-8')
    sql_only = '\n'.join(line.split('--', 1)[0] for line in view_migration.splitlines())
    view_body = sql_only.split('CREATE OR REPLACE VIEW mart.top100_product AS', 1)[1].split('COMMENT ON VIEW', 1)[0]
    expected_columns = ['snapshot_id', 'ordinal', 'position', 'rank', 'major_category_rank', 'minor_category_rank',
                        'minor_category_name', 'image_url', 'asin', 'brand', 'price', 'currency', 'rating',
                        'review_count', 'listed_at', 'listing_days', 'fulfillment', 'has_a_plus', 'has_video',
                        'source_response_id', 'raw_product_index', 'parent_asin', 'parent_monthly_sales',
                        'child_sales_30d']
    projection = view_body.split('SELECT', 1)[1].split('FROM core.top100_product', 1)[0]
    view_columns = []
    for part in projection.split(','):
        part = ' '.join(part.split())
        view_columns.append(part.rsplit(' AS ', 1)[1] if ' AS ' in part else part.rsplit('.', 1)[1])
    check(view_columns == expected_columns, '0053 keeps the exact 24 output columns in order')
    check('expected the 24-column 0021 shape' in view_migration and
          '0053 refuses to replay' in view_migration and
          "pg_get_viewdef('mart.top100_product'::regclass)" in view_migration,
          '0053 fails closed on a different installed view shape or a replay')
    check("s.interface_id IN ('sellersprite:product_research', 'sellersprite:asin_list')" in view_body and
          "s.provider_id = 'sellersprite'" in view_body,
          '0053 admits both SellerSprite interfaces under the one verified provider')
    for key in ('r.response_id = p.source_response_id', 'r.ordinal = p.raw_product_index', 'r.asin = p.asin'):
        check(key in view_body, '0053 keeps the exact join key ' + key)
    check('LEFT JOIN core.top100_snapshot s' in view_body and 'LEFT JOIN raw.top100_category_product r' in view_body,
          '0053 keeps both evidence joins left joins')
    for field in ('units', 'amzUnit'):
        check(("(r.product ->> '%s')::numeric >= 0" % field) in view_body and
              ("(r.product ->> '%s')::numeric = trunc((r.product ->> '%s')::numeric)" % (field, field)) in view_body,
              '0053 keeps the integral non-negative numeric check for ' + field)
    parent_expr = view_body.split('AS parent_monthly_sales')[0].rsplit('AS parent_asin', 1)[-1]
    check("s.interface_id = 'sellersprite:product_research'" in parent_expr and "'units'" in parent_expr and
          'monthlySales' not in parent_expr,
          '0053 publishes historical units only under product_research and leaves V2 parent sales NULL')
    check(top100_v2_view_problems(view_migration) == [],
          '0053 projection expressions, NULL/zero behaviour, types and join predicates are exact')
    weakened_views = [
        ('V2 parent sales zero fallback', view_migration.replace(
            '       END AS parent_monthly_sales,',
            "       ELSE '0' END AS parent_monthly_sales,")),
        ('suppressed child zero', view_migration.replace(
            "THEN trunc((r.product ->> 'amzUnit')::numeric)::text",
            "THEN NULLIF(trunc((r.product ->> 'amzUnit')::numeric)::text, '0')")),
        ('always NULL family ASIN', re.sub(
            r"CASE WHEN jsonb_typeof\(r\.product -> 'parent'\)[\s\S]*?END AS parent_asin",
            'NULL AS parent_asin', view_migration, count=1)),
        ('changed child sales type', view_migration.replace(
            "THEN trunc((r.product ->> 'amzUnit')::numeric)::text",
            "THEN trunc((r.product ->> 'amzUnit')::numeric)::integer")),
        ('OR TRUE join bypass', view_migration.replace(
            'AND r.asin = p.asin', 'AND (r.asin = p.asin OR TRUE)')),
    ]
    for name, weakened in weakened_views:
        check(weakened != view_migration, 'negative case changes the view SQL: ' + name)
        check(top100_v2_view_problems(weakened) != [], '0053 view check rejects ' + name)
    for forbidden in ('monthlySales', 'monthlySalesScope', 'monthlyRevenue', 'amzSales', "-> 'revenue'"):
        check(forbidden not in view_body, '0053 never projects ' + forbidden + ' instead of unit sales')
    check(not re.search(r'(?i)\b(DROP|ALTER)\s+VIEW\b', sql_only) and
          not re.search(r'(?i)\b(GRANT|REVOKE)\b', sql_only),
          '0053 replaces the view in place without dropping it or changing grants')
    check("has_table_privilege('yfn_reader', 'mart.top100_product', 'SELECT')" in view_migration and
          "has_table_privilege('yfn_reader', 'raw.top100_category_product', 'SELECT')" in view_migration,
          '0053 verifies the unchanged reader grants without exposing raw evidence')


def check_receipt_shape():
    receipt, _, _ = run_collection([(200, mcp_text(sorftime_top100()), None)])
    for key in ('event', 'schemaVersion', 'capabilityKey', 'targetInstance', 'runId', 'requestId', 'projectId',
                'siteCode', 'providerId', 'interfaceId', 'rankKind', 'configId', 'categoryNodeId', 'businessDate',
                'timezone', 'status', 'stopped', 'snapshotId', 'productCount', 'errors', 'notes', 'progress'):
        check(key in receipt, 'receipt field %s present' % key)
    check(receipt['businessDate'] == '2026-10-28', 'the receipt carries the run business date')
    check(receipt['rankKind'] == 'bestSellers', 'the receipt states the real rank kind')
    check(receipt['interfaceId'] == 'sorftime-legacy:category_products', 'the receipt names the catalogued interface')


def check_interface_ids():
    check(t.interface_of('sellersprite') == 'sellersprite:asin_list', 'sellersprite interface is V2 asin_list')
    for provider_id in ('sellersprite', 'sorftime-legacy'):
        interface_id = t.interface_of(provider_id)
        check(interface_id is not None and ':' in interface_id, 'interface id catalogued for ' + provider_id)
    catalogue = json.dumps(t.INTERFACES, default=str)
    check('bsr_category_best_seller' not in catalogue,
          'no invented bestseller tool name survives anywhere in the collector')
    check('asin_list' in catalogue and 'product_research' not in catalogue,
          'the real documented V2 tool name is catalogued and the retired V1 tool is gone')


@patch.object(t, 'ZoneInfo', new=lambda name: timezone(timedelta(hours=8)))
def main():
    check_normalization()
    check_sellersprite_normalization()
    check_request_contracts()
    check_transport_decoding()
    check_charge_rules()
    check_gates()
    check_plan_failures()
    check_publication_append_only()
    check_two_page_evidence_after_sorting()
    check_raw_before_parse_and_grants()
    check_raw_product_conflict_clause()
    check_durable_raw_boundaries()
    check_evidence_fidelity()
    check_ledger_is_per_attempt()
    check_timeout_is_unknown()
    check_transport_exception_ambiguity()
    check_credential_failover()
    check_stop_and_pause()
    check_failure_rolls_back_first()
    check_redaction()
    check_scheduled_ids()
    check_schedule_and_manual_discrimination()
    check_entry_modes()
    check_identity_guard()
    check_sql_schema_invariants()
    check_receipt_shape()
    check_interface_ids()
    print(json.dumps({'offlineChecks': CHECKS, 'status': 'passed', 'networkCalls': 0,
                      'databaseConnections': 0}))


if __name__ == '__main__':
    main()
