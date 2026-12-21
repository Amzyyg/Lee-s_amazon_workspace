"""Narrow offline check of the competitor snapshot adapter: V2 field/price mapping, source date, failure-only fallback.

No network, no database and no credential: the shared V2 transport is mocked at post_jsonrpc and the write helpers are
patched out, so the assertions only exercise the documented request shape and the parsing/fallback rules.
"""
import json
from datetime import date
from decimal import Decimal
from unittest.mock import patch

import competitor_monitoring as cm
import sellersprite_v2 as sv

DAY = date(2026, 10, 29)
ASIN = 'B012345678'
UPDATED = '2026-10-28 12:00:00'
INCLUDE_FIELDS = ['asin', 'marketplace', 'title', 'imageUrl', 'zoomImageUrl', 'price', 'currency', 'coupon',
                  'subcategories', 'recordUpdatedAt']

# --- request shape and currency of the two documented tools --------------------------------------
assert cm.arguments('sellersprite', 'DE', ASIN) == {
    'marketplace': 'DE', 'asins': [ASIN], 'includeFields': INCLUDE_FIELDS}
assert cm.arguments('sorftime-legacy', 'UK', ASIN) == {'asin': ASIN, 'amz_site': 'GB'}
assert cm.arguments('sorftime-legacy', 'IT', ASIN) == {'asin': ASIN, 'amz_site': 'IT'}
assert cm.interface_of('sellersprite') == 'sellersprite:asin_detail'
assert cm.interface_of('sorftime-legacy') == 'sorftime-legacy:product_detail'
assert cm.SITE_CURRENCY['UK'] == 'GBP' and cm.SITE_CURRENCY['ES'] == 'EUR'

# --- primary: listing price, current coupon kept as text, empty image falls through to the zoom image ------------
detail = {
    'asin': ASIN, 'marketplace': 'DE', 'resultStatus': 'success', 'title': 'Anker Nano Power Bank',
    'price': Decimal('54.99'), 'currency': 'EUR', 'coupon': '[save $20]', 'imageUrl': '',
    'zoomImageUrl': 'https://images.example/600.jpg', 'recordUpdatedAt': UPDATED,
    'subcategories': [{'rank': 8, 'code': '7073960011', 'label': 'Portable Power Banks'}],
}
wire_detail = {**detail, 'price': 54.99}
wire_business = {'items': [wire_detail]}
business = {'items': [detail]}
primary = cm.parse_business('sellersprite', business, ASIN, 'DE', DAY)
assert primary['price'] == '54.99' and primary['price_basis'] == 'listed'
assert primary['coupon'] == '[save $20]'  # current coupon as reported; never subtracted from the listing price
assert primary['image_url'] == 'https://images.example/600.jpg'
assert primary['title'] == 'Anker Nano Power Bank'
assert primary['subcategory_ranks'] == [
    {'name': 'Portable Power Banks', 'code': '7073960011', 'rank': 8}]
assert primary['data_date'] == date(2026, 10, 28) and primary['source_updated_at'] is None

def seller(item_fields):
    """The documented V2 {items:[...]} envelope around one ASIN detail row."""
    return {'items': [item_fields]}


# A coupon the provider did not report is unknown (None), an empty coupon is reported-but-empty ('').
assert cm.parse_sellersprite(seller({**detail, 'coupon': None}), ASIN, 'DE', DAY)['coupon'] is None
assert cm.parse_sellersprite(seller({**detail, 'coupon': ''}), ASIN, 'DE', DAY)['coupon'] == ''
# A missing price stays unknown instead of becoming 0, and an unparseable sub-category rank stays None.
unknown = cm.parse_sellersprite(seller({**detail, 'price': None,
                                        'subcategories': [{'label': 'X', 'code': '1'}]}), ASIN, 'DE', DAY)
assert unknown['price'] is None and unknown['subcategory_ranks'] == [{'name': 'X', 'code': '1', 'rank': None}]
# The source date is the provider's own yyyy-MM-dd calendar date; no unzoned instant is stored.
stale = cm.parse_sellersprite(seller({**detail, 'recordUpdatedAt': '2026-10-24 09:00:00'}), ASIN, 'DE', DAY)
assert stale['data_date'] == date(2026, 10, 24) and stale['source_updated_at'] is None
# An absent or unparseable update time falls back to the collection day.
absent = cm.parse_sellersprite(seller({k: v for k, v in detail.items() if k != 'recordUpdatedAt'}),
                               ASIN, 'DE', DAY)
assert absent['data_date'] == DAY and absent['source_updated_at'] is None
assert cm.parse_sellersprite(seller({**detail, 'recordUpdatedAt': 'not-a-time'}), ASIN, 'DE', DAY)[
    'data_date'] == DAY
# Selection: the matching ASIN and site row wins over another ASIN or another site.
selected = cm.parse_sellersprite({'items': [
    {**detail, 'asin': 'B0OTHER000', 'price': Decimal('1')},
    {**detail, 'marketplace': 'FR', 'price': Decimal('2')},
    {**detail, 'price': Decimal('54.99')},
]}, ASIN, 'DE', DAY)
assert selected['price'] == '54.99'
# A wrong ASIN or site is a scope failure, never a snapshot or an empty answer.
for mismatch_payload, mismatch_site, expected_code in (
        (seller({**detail, 'asin': 'B0OTHER000'}), 'DE', 'SCOPE_MISMATCH'),
        (seller({**detail, 'marketplace': 'FR'}), 'DE', 'MARKETPLACE_MISMATCH')):
    try:
        cm.parse_sellersprite(mismatch_payload, ASIN, mismatch_site, DAY)
    except cm.ProviderFailure as exc:
        assert str(exc) == expected_code, str(exc)
    else:
        raise AssertionError('mismatch accepted: ' + expected_code)
# resultStatus no_data and genuinely empty items[] are successful empties, not failures.
assert cm.parse_business('sellersprite', seller({**detail, 'resultStatus': 'no_data'}), ASIN, 'DE', DAY) is None
assert cm.parse_business('sellersprite', {'items': []}, ASIN, 'DE', DAY) is None

# --- secondary: price already after coupon, positional and object sub-category forms ----------------------
sorf = {'asin': ASIN, 'title': 'Anker Nano Power Bank', 'price': 54.99, 'list_price': 59.99, 'coupon': 5.0,
        'sub_category': [['Portable Power Banks', '7073960011', '8', '20261011']]}
secondary = cm.parse_business('sorftime-legacy',
                              {'result': {'content': [{'type': 'text', 'text': json.dumps(sorf)}]}}, ASIN, 'DE', DAY)
assert secondary['price'] == '54.99' and secondary['price_basis'] == 'afterCoupon'
assert secondary['coupon'] == 'EUR 5' and secondary['image_url'] is None and secondary['source_updated_at'] is None
assert secondary['subcategory_ranks'] == [{'name': 'Portable Power Banks', 'code': '7073960011', 'rank': 8}]
assert cm.parse_sorftime({**sorf, 'sub_category': [{'name': 'Jar Opener', 'node_id': '123', 'rank': '4'}]},
                         ASIN, 'DE', DAY)['subcategory_ranks'] == [{'name': 'Jar Opener', 'code': '123', 'rank': 4}]
assert cm.parse_sorftime({k: v for k, v in sorf.items() if k != 'coupon'}, ASIN, 'DE', DAY)['coupon'] is None

# --- secondary coupon: the documented sign is turned into a readable display text, never re-interpreted ----------
# Negative = percent off, positive = amount off in the site currency, 0 = explicitly no coupon, absent = unknown.
assert cm.parse_sorftime({**sorf, 'coupon': -20}, ASIN, 'DE', DAY)['coupon'] == '20%'
assert cm.parse_sorftime({**sorf, 'coupon': -15.5}, ASIN, 'DE', DAY)['coupon'] == '15.5%'
assert cm.parse_sorftime({**sorf, 'coupon': 5}, ASIN, 'DE', DAY)['coupon'] == 'EUR 5'
assert cm.parse_sorftime({**sorf, 'coupon': 5}, ASIN, 'UK', DAY)['coupon'] == 'GBP 5'
assert cm.parse_sorftime({**sorf, 'coupon': 5.5}, ASIN, 'IT', DAY)['coupon'] == 'EUR 5.5'
assert cm.parse_sorftime({**sorf, 'coupon': 0}, ASIN, 'DE', DAY)['coupon'] == ''
assert cm.parse_sorftime({**sorf, 'coupon': 0.0}, ASIN, 'DE', DAY)['coupon'] == ''
assert cm.parse_sorftime({**sorf, 'coupon': None}, ASIN, 'DE', DAY)['coupon'] is None
# The after-coupon price itself is never recomputed from the coupon: the provider price is stored unchanged.
assert cm.parse_sorftime({**sorf, 'coupon': -20}, ASIN, 'DE', DAY)['price'] == '54.99'

# --- marketplace scope: a reported marketplace must be the requested one, an absent echo is not invented ---------
assert cm.parse_sellersprite(seller({**detail, 'marketplace': 'de'}), ASIN, 'DE', DAY)['price']
assert cm.parse_sellersprite(seller({k: v for k, v in detail.items() if k != 'marketplace'}),
                             ASIN, 'DE', DAY)['price'] == '54.99'
try:
    cm.parse_sellersprite(seller({**detail, 'marketplace': 'FR'}), ASIN, 'DE', DAY)
except cm.ProviderFailure as exc:
    assert str(exc) == 'MARKETPLACE_MISMATCH', str(exc)
else:
    raise AssertionError('sellersprite marketplace mismatch accepted')
try:
    cm.parse_business('sorftime-legacy', {'result': {'structuredContent': {**sorf, 'marketplace': 'GB'}}},
                      ASIN, 'DE', DAY)
except cm.ProviderFailure as exc:
    assert str(exc) == 'MARKETPLACE_MISMATCH', str(exc)
else:
    raise AssertionError('sorftime marketplace mismatch accepted')

# --- a successful empty answer is empty, never a failure, and never spends the fallback -------------------------
for empty_business in ({'items': []},
                       {'items': [{'asin': ASIN, 'marketplace': 'DE', 'resultStatus': 'no_data'}]}):
    assert cm.parse_business('sellersprite', empty_business, ASIN, 'DE', DAY) is None, empty_business
# An empty detail object from the secondary is equally empty.
assert cm.parse_business('sorftime-legacy', {'result': {'content': [{'type': 'text', 'text': '{}'}]}},
                         ASIN, 'DE', DAY) is None
# persist_snapshot keeps the site currency and no unzoned source instant.
persisted = []


class SnapshotConnection:
    def execute(self, sql, params=()):
        persisted.append(params)
        return self

    def commit(self):
        pass


cm.persist_snapshot(SnapshotConnection(), 1, {'project': 'synthetic-project', 'site': 'UK'}, ASIN, DAY, primary)
cm.persist_snapshot(SnapshotConnection(), 2, {'project': 'synthetic-project', 'site': 'DE'}, ASIN, DAY, primary)
assert persisted[0][9] == 'GBP' and persisted[1][9] == 'EUR'
assert persisted[0][14] is None and persisted[0][5] == date(2026, 10, 28)

# --- fallback: one primary attempt, the secondary only after a provider failure ----------------------------
class Connection:
    """Stands in for the DB connection: the credential ring always answers with one synthetic key."""

    def execute(self, sql, params=()):
        return self

    def fetchone(self):
        return ('fake-key-id', 'synthetic-secret')

    def commit(self):
        pass


class FakeClient:
    def __init__(self, result):
        self.result = result

    def call(self, args):
        return self.result


scope = {'project': 'synthetic-project', 'site': 'DE'}
primary_data = {'items': [detail]}
primary_ok = (200, {'result': {'structuredContent': primary_data}}, None, True,
              sv.CallResult(200, primary_data, None, None, {}, True, None))
no_data = {'items': [{'asin': ASIN, 'marketplace': 'DE', 'resultStatus': 'no_data'}]}
secondary_ok = (200, {'result': {'content': [{'type': 'text', 'text': json.dumps(sorf)}]}}, None, True, None)
scenarios = [
    # successful primary: one row, no second paid call
    (primary_ok, ['sellersprite'], None, ['sellersprite']),
    # successful but no_data primary: still no fallback, and no core row
    ((200, {'result': {'structuredContent': no_data}}, None, True,
      sv.CallResult(200, no_data, None, None, {}, True, None)),
     ['sellersprite'], None, []),
    # provider business failure: one secondary attempt, which stores the snapshot
    ((200, {'result': {'isError': True, 'structuredContent': {'error': {'code': 'INVALID_ARGUMENT'}}}},
      'RESPONSE_CONTRACT_UNEXPECTED', True, None),
     ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
    # confirmed credential rejection of the primary: one secondary attempt
    ((401, None, 'CREDENTIAL_REJECTED', True, None), ['sellersprite', 'sorftime-legacy'], None,
     ['sorftime-legacy']),
    # network timeout of the primary: one secondary attempt
    ((None, None, 'TIMEOUT', True, None), ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
    # MCP tool error envelope: one secondary attempt
    ((200, {'result': {'isError': True}}, 'RESPONSE_CONTRACT_UNEXPECTED', True, None),
     ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
]
for primary_result, expected, expected_error, expected_writes in scenarios:
    calls = []
    writes = []
    clients = {('sellersprite', 'synthetic-secret'): FakeClient(primary_result),
               ('sorftime-legacy', 'synthetic-secret'): FakeClient(secondary_ok)}
    with patch.object(cm, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), \
            patch.object(cm, 'record_usage'), \
            patch.object(cm, 'persist_snapshot', side_effect=lambda *a: writes.append(a[5]['provider_id'])):
        number, error, skipped = cm.collect_asin(Connection(), clients, 'request', scope, ASIN, DAY, 0)
    assert skipped is False, skipped
    assert calls == expected, (calls, expected)
    assert number == len(expected) and error == expected_error, (number, error)
    assert writes == expected_writes, (writes, expected_writes)
print('PASS: primary/secondary field and price mapping, source date, coupon shapes, failure-only fallback (6 scenarios)')

# --- the watchlist is re-read before EVERY supplier call, including the fallback --------------------------------
# The primary attempt fails; the target is then disabled, so the secondary is never dispatched.
calls = []
with patch.object(cm, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), \
        patch.object(cm, 'record_usage'), \
        patch.object(cm, 'persist_snapshot'), \
        patch.object(cm, 'still_enabled', side_effect=[True, False]):
    number, error, skipped = cm.collect_asin(Connection(), clients, 'request', scope, ASIN, DAY, 0)
assert calls == ['sellersprite'], calls
# The skipped target keeps the failure the primary attempt already recorded; the caller counts it as skipped.
assert skipped is True and number == 1 and error is not None, (skipped, error, number)

# A target already gone before the first call costs nothing at all.
calls = []
with patch.object(cm, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), \
        patch.object(cm, 'record_usage'), patch.object(cm, 'still_enabled', return_value=False):
    number, error, skipped = cm.collect_asin(Connection(), clients, 'request', scope, ASIN, DAY, 0)
assert calls == [] and skipped is True and number == 0, (calls, skipped, number)

# --- a collector bug is not a provider failure: it fails the job instead of spending a fallback call -------------
calls = []
ledger = []
bug_clients = {('sellersprite', 'synthetic-secret'): FakeClient(primary_ok),
               ('sorftime-legacy', 'synthetic-secret'): FakeClient(secondary_ok)}
with patch.object(cm, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), \
        patch.object(cm, 'record_usage', side_effect=lambda *a: ledger.append(a[8])), \
        patch.object(cm, 'parse_business', side_effect=RuntimeError('collector-bug')):
    try:
        cm.collect_asin(Connection(), bug_clients, 'request', scope, ASIN, DAY, 0)
    except RuntimeError:
        pass
    else:
        raise AssertionError('a non-provider exception was swallowed into a fallback')
assert calls == ['sellersprite'], calls
assert ledger == ['COLLECTOR_ERROR'], ledger

# --- credential routing: shared V2 transport for SellerSprite, URL-encoded key for Sorftime ---------------
v2_calls = []


def fake_v2_transport(url, body, headers, timeout):
    v2_calls.append((url, body.get('method'), headers, timeout))
    if body.get('method') == 'initialize':
        reply = {'jsonrpc': '2.0', 'id': body.get('id'),
                 'result': {'protocolVersion': '2025-06-18', 'capabilities': {}}}
        return 200, {'mcp-session-id': 'SYN-SESSION-0001'}, json.dumps(reply), None
    if body.get('method') == 'notifications/initialized':
        return 202, {}, '', None
    reply = {'jsonrpc': '2.0', 'id': body.get('id'),
             'result': {'structuredContent': wire_business,
                        'billing': {'chargedUnits': 1, 'remainingUnits': 99, 'requestId': 'req-v2'}}}
    return 200, {}, json.dumps(reply), None


args = cm.arguments('sellersprite', 'DE', ASIN)
with patch.object(sv, 'post_jsonrpc', side_effect=fake_v2_transport):
    status, payload, failure, sent_flag, result = cm.Client('sellersprite', 'plain-secret').call(args)
assert status == 200 and failure is None and sent_flag is True and result.error_code is None
assert [entry[0] for entry in v2_calls] == [sv.ENDPOINT] * 3
assert [entry[1] for entry in v2_calls] == ['initialize', 'notifications/initialized', 'tools/call']
assert all(entry[3] == 45 for entry in v2_calls)
assert v2_calls[0][2] == {'secret-key': 'plain-secret'}
assert v2_calls[1][2] == {'secret-key': 'plain-secret', 'MCP-Protocol-Version': '2025-06-18',
                          'Mcp-Session-Id': 'SYN-SESSION-0001'}
assert v2_calls[2][2] == v2_calls[1][2]
assert payload['result']['structuredContent']['items'][0]['price'] == Decimal('54.99')
assert 'plain-secret' not in repr(payload) and 'SYN-SESSION-0001' not in repr(payload)


class RawConnection:
    def __init__(self):
        self.calls = []

    def execute(self, sql, params=()):
        self.calls.append((sql, params))
        return self

    def fetchone(self):
        return (7,)

    def commit(self):
        pass


raw_conn = RawConnection()
cm.record_raw(raw_conn, 'cm_req_raw', 1, 'sellersprite', scope, ASIN, args, DAY, 200, None, payload, None)
raw_payload = raw_conn.calls[0][1][11]
assert '"price": "54.99"' in raw_payload, raw_payload
assert 'plain-secret' not in raw_payload and 'SYN-SESSION-0001' not in raw_payload, raw_payload
sent = []


def fake_send(provider, body, headers, url_credential):
    sent.append((provider, headers, url_credential))
    return 200, secondary_ok[1], None


with patch.object(cm, 'send', side_effect=fake_send):
    status, payload, failure, sent_flag, result = cm.Client('sorftime-legacy', 'a+b@c/d').call(
        {'asin': ASIN, 'amz_site': 'DE'})
assert sent == [('sorftime-legacy', {}, 'a%2Bb%40c%2Fd')], sent
assert failure is None and result is None

# --- card 01 billing in the usage ledger: billed success, zero, empty and ambiguous charge -----------------------
class UsageConnection:
    def __init__(self):
        self.rows = []

    def execute(self, sql, params=()):
        self.rows.append(params)
        return self

    def commit(self):
        pass


def v2_call_captured(data, billing=None):
    def transport(url, body, headers, timeout):
        if body.get('method') == 'initialize':
            reply = {'jsonrpc': '2.0', 'id': body.get('id'),
                     'result': {'protocolVersion': '2025-06-18', 'capabilities': {}}}
            return 200, {'mcp-session-id': 'SYN-SESSION-0002'}, json.dumps(reply), None
        if body.get('method') == 'notifications/initialized':
            return 202, {}, '', None
        result_body = {'structuredContent': data}
        if billing is not None:
            result_body['billing'] = billing
        reply = {'jsonrpc': '2.0', 'id': body.get('id'), 'result': result_body}
        return 200, {}, json.dumps(reply, default=lambda value: format(value, 'f') if isinstance(value, Decimal)
                                   else str(value)), None

    with patch.object(sv, 'post_jsonrpc', side_effect=transport):
        _, _, _, _, call_result = cm.Client('sellersprite', 'billing-secret').call(args)
    return call_result


billed = v2_call_captured(wire_business, {'chargedUnits': 1, 'remainingUnits': 98, 'requestId': 'req-billed'})
conn = UsageConnection()
cm.record_usage(conn, 'cm_req_1', scope, 1, 'sellersprite', DAY, 'key-id', billed.sent, billed.error_code, False,
                billed)
row = conn.rows[0]
assert row[7] == 'succeeded' and row[8] is None and row[9] == 'request' and row[10] == '1' \
    and row[11] == 'confirmed', row

zero = v2_call_captured(wire_business, {'chargedUnits': 0, 'remainingUnits': 98, 'requestId': 'req-zero'})
conn = UsageConnection()
cm.record_usage(conn, 'cm_req_2', scope, 2, 'sellersprite', DAY, 'key-id', zero.sent, zero.error_code, False, zero)
row = conn.rows[0]
assert row[7] == 'succeeded' and row[10] == '0' and row[11] == 'confirmed', row

empty = v2_call_captured({'items': []})
conn = UsageConnection()
cm.record_usage(conn, 'cm_req_3', scope, 3, 'sellersprite', DAY, 'key-id', empty.sent, empty.error_code, True, empty)
row = conn.rows[0]
assert row[7] == 'empty' and row[10] == '0' and row[11] == 'estimated', row


def ambiguous_transport(url, body, headers, timeout):
    if body.get('method') == 'initialize':
        reply = {'jsonrpc': '2.0', 'id': body.get('id'), 'result': {'protocolVersion': '2025-06-18'}}
        return 200, {}, json.dumps(reply), None
    if body.get('method') == 'notifications/initialized':
        return 202, {}, '', None
    return 200, {}, '<html>oops</html>', None


with patch.object(sv, 'post_jsonrpc', side_effect=ambiguous_transport):
    _, _, _, _, ambiguous = cm.Client('sellersprite', 'billing-secret').call(args)
assert ambiguous.error_code == sv.ERROR_AMBIGUOUS and ambiguous.sent is True
conn = UsageConnection()
cm.record_usage(conn, 'cm_req_4', scope, 4, 'sellersprite', DAY, 'key-id', ambiguous.sent,
                ambiguous.error_code, False, ambiguous)
row = conn.rows[0]
assert row[7] == 'failed' and row[8] == sv.ERROR_AMBIGUOUS and row[10] is None and row[11] == 'unknown', row
print('PASS: per-attempt watchlist recheck, skipped targets, collector errors, credential routing, billing')

# --- manual entry vs daily entry: one flag, one collector, two disjoint queues --------------------------------
# The manual entry consumes ONLY pending channel=manual requests; the daily entry never reads that queue and creates
# the scheduled work itself. Pending rows are never closed as INTERRUPTED_RUN (that would destroy an accepted request).
import inspect as _inspect

assert "channel='manual' AND state='pending'" in cm.MANUAL_PENDING_SQL, cm.MANUAL_PENDING_SQL
assert "module_key='competitorMonitoring'" in cm.MANUAL_PENDING_SQL, cm.MANUAL_PENDING_SQL
assert "Pending rows are deliberately untouched" in (cm.interrupted_requests.__doc__ or ''), cm.interrupted_requests.__doc__
_interrupted_body = _inspect.getsource(cm.interrupted_requests)
assert "state='processing'" in _interrupted_body, _interrupted_body
assert "('pending', 'processing')" not in _interrupted_body, 'a pending manual request must never be failed by a pass'
_claim_body = _inspect.getsource(cm.claim_manual_request)
for _fragment in ("state='processing'", "channel='manual'", "state='pending'", 'business_date=coalesce',
                  'resolved_window_from=coalesce'):
    assert _fragment in _claim_body, _fragment
_run_body = _inspect.getsource(cm.run)
assert 'MANUAL_PENDING_SQL' in _run_body and 'DAILY_SCOPES_SQL' in _run_body, _run_body
assert 'INSERT INTO ops.refresh_request' in _run_body, _run_body

# The entry flag is the only difference, and a non-boolean mode is refused before anything is read or dispatched.
try:
    cm.run(manual='scheduled')
except RuntimeError as exc:
    assert str(exc) == 'INVALID_ENTRY_FLAG', str(exc)
else:
    raise AssertionError('a non-boolean entry flag was accepted')
_entry_source = cm.Path(__file__).with_name('yfn_competitor_monitoring.py').read_text(encoding='utf-8')
assert '--manual' in _entry_source and '*sys.argv[1:]' in _entry_source, 'the entry must forward --manual'
assert 'run(manual=bool(args.manual))' in _entry_source, _entry_source

class LockedConnection:
    """Stands in for a connection that cannot take the advisory lock and needs no query result."""

    def execute(self, sql, params=()):
        return self

    def fetchone(self):
        return (False,)

    def commit(self):
        pass

    def rollback(self):
        pass


# A lock that is already held makes a daily pass report idle immediately, while a manual pass waits and then gives up
# without a provider call (the accepted request keeps its chance to be claimed by a later pass).
with patch.object(cm, 'MANUAL_LOCK_WAIT_SECONDS', 0):
    assert cm.acquire_lock(LockedConnection(), manual=False) is False
    assert cm.acquire_lock(LockedConnection(), manual=True) is False

# --- one scope's outcome: every ASIN collected is completed, a skipped target stops the run honestly ------------


def fake_collect(conn, clients, request, scope, asin, day, number):
    return number + 1, None, False


with patch.object(cm, 'collect_asin', side_effect=fake_collect):
    receipt = cm.process_scope(LockedConnection(), {}, 'cmq_1', 'synthetic-project', 'DE', [ASIN, 'B0ABCDEFGH'],
                               DAY, 'manual')
assert receipt['status'] == 'completed' and receipt['completedAsins'] == 2 and receipt['expectedAsins'] == 2, receipt
assert receipt['channel'] == 'manual' and receipt['progress'] == 1.0, receipt

with patch.object(cm, 'collect_asin', side_effect=lambda *a: (a[6] + 1, None, True)):
    skipped_receipt = cm.process_scope(LockedConnection(), {}, 'cmq_2', 'synthetic-project', 'DE', [ASIN], DAY, 'schedule')
assert skipped_receipt['status'] == 'stopped' and skipped_receipt['skippedAsins'] == 1, skipped_receipt
assert 'skippedDisabledTargets' in skipped_receipt['notes'], skipped_receipt

with patch.object(cm, 'collect_asin', side_effect=RuntimeError('collector-bug')):
    failed_receipt = cm.process_scope(LockedConnection(), {}, 'cmq_3', 'synthetic-project', 'DE', [ASIN], DAY, 'manual')
assert failed_receipt['status'] == 'failed', failed_receipt
assert failed_receipt['error'] == 'COLLECTION_FAILED_RuntimeError', failed_receipt

# --- the completion record names exactly this request, scope, channel and time zone ---------------------------
record = cm.completion_record(receipt, 'synthetic-project', 'DE')
assert record['event'] == 'competitorMonitoring.complete' and record['schemaVersion'] == 1, record
assert record['capabilityKey'] == 'competitorMonitoring' and record['channel'] == 'manual', record
assert record['requestId'] == 'cmq_1' and record['projectId'] == 'synthetic-project' and record['siteCode'] == 'DE', record
assert record['state'] == 'completed' and record['timezone'] == 'Asia/Shanghai', record
assert record['errorCode'] is None and record['expectedAsins'] == 2 and record['completedAsins'] == 2, record
stopped_record = cm.completion_record(skipped_receipt, 'synthetic-project', 'DE')
assert stopped_record['state'] == 'stopped' and stopped_record['errorCode'] == 'CONFIGURATION_CHANGED', stopped_record
assert stopped_record['channel'] == 'schedule', stopped_record
failed_record = cm.completion_record(failed_receipt, 'synthetic-project', 'DE')
assert failed_record['errorCode'] == 'COLLECTION_FAILED_RuntimeError', failed_record
assert 'secret' not in json.dumps(record).lower(), record
print('PASS: manual/daily queue split, lock behaviour, one-scope outcome and completion record (offline)')
