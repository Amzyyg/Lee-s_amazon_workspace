"""Narrow offline check of the competitor snapshot adapter: field/price mapping, source date, failure-only fallback.

No network, no database and no credential: the transport is replaced by a fake client and the two write helpers are
patched out, so the assertions only exercise the documented request shape and the parsing/fallback rules.
"""
import json
from datetime import date, datetime
from unittest.mock import patch

import competitor_monitoring as cm

DAY = date(2026, 10, 29)
ASIN = 'B012345678'
# 2026-10-29 12:00 Asia/Shanghai, as the epoch milliseconds the seller detail reports.
UPDATED = int(datetime(2026, 10, 29, 12, 0, tzinfo=cm.CHINA).timestamp() * 1000)

# --- request shape and currency of the two documented tools --------------------------------------
assert cm.arguments('sellersprite', 'DE', ASIN) == {'asin': ASIN, 'marketplace': 'DE'}
assert cm.arguments('sorftime-legacy', 'UK', ASIN) == {'asin': ASIN, 'amz_site': 'GB'}
assert cm.arguments('sorftime-legacy', 'IT', ASIN) == {'asin': ASIN, 'amz_site': 'IT'}
assert cm.interface_of('sellersprite') == 'sellersprite:asin_detail_with_coupon_trend'
assert cm.interface_of('sorftime-legacy') == 'sorftime-legacy:product_detail'
assert cm.SITE_CURRENCY['UK'] == 'GBP' and cm.SITE_CURRENCY['ES'] == 'EUR'

# --- primary: listing price, coupon kept as text, empty image falls through to the zoom image ------------
detail = {
    'code': 'OK',
    'data': {
        'asin': {
            'asin': ASIN, 'marketplace': 'DE', 'title': 'Anker Nano Power Bank',
            'price': 54.99, 'coupon': '[save $20]', 'imageUrl': '',
            'zoomImageUrl': 'https://images.example/600.jpg', 'updatedTime': UPDATED,
            'subcategories': {'rank': 8, 'code': '7073960011', 'label': 'Portable Power Banks'},
        },
        'couponTrends': [{'date': '2026-10-20', 'type': 'M', 'asinPrice': 59.99,
                          'couponPrice': 5.0, 'finalPrice': 54.99}],
    },
}
primary = cm.parse_business('sellersprite', {'result': {'structuredContent': detail}}, ASIN, 'DE', DAY)
assert primary['price'] == '54.99' and primary['price_basis'] == 'listed'
assert primary['coupon'] == '[save $20]'  # kept as reported; never subtracted from the listing price
assert primary['image_url'] == 'https://images.example/600.jpg'
assert primary['title'] == 'Anker Nano Power Bank'
assert primary['subcategory_ranks'] == [
    {'name': 'Portable Power Banks', 'code': '7073960011', 'rank': 8}]
assert primary['data_date'] == DAY and primary['source_updated_at'] == datetime(2026, 10, 29, 12, 0, tzinfo=cm.CHINA)

def seller(detail_fields):
    """The documented business envelope {code, data:{asin, couponTrends}} around one ASIN detail."""
    return {'code': 'OK', 'data': {'asin': detail_fields, 'couponTrends': []}}


# A coupon the provider did not report is unknown (None), an empty coupon is reported-but-empty ('').
assert cm.parse_sellersprite(seller({**detail['data']['asin'], 'coupon': None}), ASIN, 'DE', DAY)['coupon'] is None
assert cm.parse_sellersprite(seller({**detail['data']['asin'], 'coupon': ''}), ASIN, 'DE', DAY)['coupon'] == ''
# A missing price stays unknown instead of becoming 0, and an unparseable sub-category rank stays None.
unknown = cm.parse_sellersprite(seller({**detail['data']['asin'], 'price': None,
                                        'subcategories': [{'label': 'X', 'code': '1'}]}), ASIN, 'DE', DAY)
assert unknown['price'] is None and unknown['subcategory_ranks'] == [{'name': 'X', 'code': '1', 'rank': None}]
# The source date is the provider's own update date, never the collection day of a stale detail.
stale = cm.parse_sellersprite(seller({
    **detail['data']['asin'],
    'updatedTime': int(datetime(2026, 10, 24, 9, 0, tzinfo=cm.CHINA).timestamp() * 1000)}), ASIN, 'DE', DAY)
assert stale['data_date'] == date(2026, 10, 24)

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
assert cm.parse_sellersprite(seller({**detail['data']['asin'], 'marketplace': 'de'}), ASIN, 'DE', DAY)['price']
assert cm.parse_sellersprite(seller({k: v for k, v in detail['data']['asin'].items() if k != 'marketplace'}),
                             ASIN, 'DE', DAY)['price'] == '54.99'
for bad_provider, bad_payload, bad_site in (('sellersprite', seller({**detail['data']['asin'], 'marketplace': 'FR'}),
                                             'DE'),
                                            ('sorftime-legacy', {**sorf, 'marketplace': 'GB'}, 'DE')):
    try:
        cm.parse_business(bad_provider, {'result': {'structuredContent': bad_payload}}, ASIN, bad_site, DAY)
    except cm.ProviderFailure as exc:
        assert str(exc) == 'MARKETPLACE_MISMATCH', str(exc)
    else:
        raise AssertionError('marketplace mismatch accepted for ' + bad_provider)

# --- a successful empty answer is empty, never a failure, and never spends the fallback -------------------------
for empty_business in ({'code': 'OK', 'data': None}, {'code': 'OK', 'data': {'asin': None}},
                       {'code': 'OK', 'data': {'asin': {}}}, {'code': 'OK'}):
    assert cm.parse_business('sellersprite', {'result': {'structuredContent': empty_business}}, ASIN, 'DE',
                             DAY) is None, empty_business
# An empty detail object from the secondary is equally empty.
assert cm.parse_business('sorftime-legacy', {'result': {'content': [{'type': 'text', 'text': '{}'}]}},
                         ASIN, 'DE', DAY) is None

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
primary_ok = (200, {'result': {'structuredContent': detail}}, None, True)
secondary_ok = (200, {'result': {'content': [{'type': 'text', 'text': json.dumps(sorf)}]}}, None, True)
scenarios = [
    # successful primary: one row, no second paid call
    (primary_ok, ['sellersprite'], None, ['sellersprite']),
    # successful but empty primary detail: still no fallback, and no core row
    ((200, {'result': {'structuredContent': {'code': 'OK', 'data': {'asin': {}}}}}, None, True),
     ['sellersprite'], None, []),
    # provider business failure: one secondary attempt, which stores the snapshot
    ((200, {'result': {'structuredContent': {'code': 'ERROR', 'data': {}}}}, None, True),
     ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
    # confirmed credential rejection of the primary: one secondary attempt
    ((401, None, 'CREDENTIAL_REJECTED', True), ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
    # network failure of the primary: one secondary attempt
    ((None, None, 'NETWORK_ERROR', True), ['sellersprite', 'sorftime-legacy'], None, ['sorftime-legacy']),
    # MCP tool error envelope: one secondary attempt
    ((200, {'result': {'isError': True}}, None, True), ['sellersprite', 'sorftime-legacy'], None,
     ['sorftime-legacy']),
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
with patch.object(cm, 'record_raw', side_effect=lambda *a: calls.append(a[3]) or len(calls)), \
        patch.object(cm, 'record_usage', side_effect=lambda *a: ledger.append(a[8])), \
        patch.object(cm, 'parse_business', side_effect=RuntimeError('collector-bug')):
    try:
        cm.collect_asin(Connection(), clients, 'request', scope, ASIN, primary_ok, 0)
    except RuntimeError:
        pass
    else:
        raise AssertionError('a non-provider exception was swallowed into a fallback')
assert calls == ['sellersprite'], calls
assert ledger == ['COLLECTOR_ERROR'], ledger

# --- credential routing: SellerSprite in the secret-key header, Sorftime URL-encoded, no SellerSprite URL key ---
sent = []


def fake_send(provider, body, headers, url_credential):
    sent.append((provider, headers, url_credential))
    return 200, primary_ok[1], None


with patch.object(cm, 'send', side_effect=fake_send):
    cm.Client('sellersprite', 'plain-secret').call({'asin': ASIN, 'marketplace': 'DE'})
    cm.Client('sorftime-legacy', 'a+b@c/d').call({'asin': ASIN, 'amz_site': 'DE'})
assert sent[0] == ('sellersprite', {'secret-key': 'plain-secret'}, None), sent[0]
assert sent[1] == ('sorftime-legacy', {}, 'a%2Bb%40c%2Fd'), sent[1]
print('PASS: per-attempt watchlist recheck, skipped targets, collector errors, credential routing')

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
