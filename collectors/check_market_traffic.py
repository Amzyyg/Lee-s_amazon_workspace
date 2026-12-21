"""Offline checks of the market traffic planner, adapters, billing rules and receipt. No database, no network.

Synthetic fixtures below are clearly test data: they are not production seed data and they never leave this file.
Run with the collectors directory as the working directory, for example `python check_market_traffic.py`.
"""
import json
import re
import sys
from datetime import date, timezone, timedelta
from decimal import Decimal
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import market_traffic as mt  # noqa: E402
import sellersprite_v2 as sv  # noqa: E402

BUSINESS_DATE = date(2026, 10, 14)  # a Wednesday in Asia/Shanghai


def request(project_id, site_code, request_id, channel='manual'):
    return {'request_id': request_id, 'project_id': project_id, 'site_code': site_code,
            'module_key': 'marketTraffic', 'channel': channel, 'requested_weeks': 5}


def check_isolation():
    """(a) A/DE, A/FR and B/DE with identical keyword text stay three independent requests and ledger rows."""
    keywords = ['phone stand', 'desk lamp']
    requests = [request('A', 'DE', 'mtr_a_de'), request('A', 'FR', 'mtr_a_fr'), request('B', 'DE', 'mtr_b_de')]
    identities = {mt.scope_identity(item) for item in requests}
    assert identities == {('A', 'DE', 'marketTraffic'), ('A', 'FR', 'marketTraffic'), ('B', 'DE', 'marketTraffic')}
    assert len({item['request_id'] for item in requests}) == 3

    plans = [mt.plan_scope(keywords, [('key_1', 'secret-value-1')], 'sellersprite') for _ in requests]
    assert all(plan['keywords'] == keywords for plan in plans)
    receipts = [mt.build_receipt(item, 'sellersprite', 'sellersprite:keyword_aba_trend', 5, 5, False, [], [],
                                 '2026-09-08', '2026-10-12', 'instance-1', 1, 1) for item in requests]
    assert [receipt['projectId'] for receipt in receipts] == ['A', 'A', 'B']
    assert [receipt['siteCode'] for receipt in receipts] == ['DE', 'FR', 'DE']
    assert [receipt['requestId'] for receipt in receipts] == ['mtr_a_de', 'mtr_a_fr', 'mtr_b_de']
    # (b) a manual request resolves to exactly its own scope: the identity is taken from the request row, and the
    # receipt of that request carries the same project/site, so neither can drift to another scope.
    assert mt.scope_identity(requests[1]) == ('A', 'FR', 'marketTraffic')
    assert (receipts[1]['projectId'], receipts[1]['siteCode']) == ('A', 'FR')


def check_week_window():
    """(c) the first collection selects the latest five complete source weeks and ignores a partial week."""
    starts = [date(2026, 10, 12), date(2026, 10, 5), date(2026, 9, 28), date(2026, 9, 21), date(2026, 9, 14),
              date(2026, 9, 7)]
    selected = mt.latest_complete_weeks(starts, BUSINESS_DATE, 5)
    # period 2026-10-12..2026-10-18 is not complete on 2026-10-14, so it is ignored.
    assert selected == [date(2026, 9, 7), date(2026, 9, 14), date(2026, 9, 21), date(2026, 9, 28), date(2026, 10, 5)]
    assert all(mt.source_week(start)[1] < BUSINESS_DATE for start in selected)
    assert date(2026, 10, 12) not in selected

    points = [{'period_from': date(2026, 10, 12), 'search_volume': Decimal(1), 'aba_rank': 1},
              {'period_from': date(2026, 10, 5), 'search_volume': Decimal(2), 'aba_rank': 2},
              {'period_from': date(2026, 9, 28), 'search_volume': Decimal(3), 'aba_rank': 3},
              {'period_from': date(2026, 9, 21), 'search_volume': Decimal(4), 'aba_rank': 4},
              {'period_from': date(2026, 9, 14), 'search_volume': Decimal(5), 'aba_rank': 5},
              {'period_from': date(2026, 9, 7), 'search_volume': Decimal(6), 'aba_rank': 6}]
    kept, missing, expected = mt.select_window(points, BUSINESS_DATE, 5)
    assert [point['period_from'] for point in kept] == selected
    assert expected == selected
    assert missing == []

    # A gap inside the provider grid is reported as a missing week and never zero-filled.
    gapped = [point for point in points if point['period_from'] != date(2026, 9, 28)]
    kept, missing, expected = mt.select_window(gapped, BUSINESS_DATE, 5)
    assert missing == [date(2026, 9, 28)]
    assert date(2026, 9, 28) not in [point['period_from'] for point in kept]

    # Nothing returned at all: no point, and the receipt states an empty result instead of zeros.
    kept, missing, expected = mt.select_window([], BUSINESS_DATE, 5)
    assert kept == [] and missing == [] and expected == []


def check_failover():
    """(d) a confirmed credential rejection advances exactly one key; timeout/5xx never do."""
    assert mt.advance_key(0, 2, mt.ERROR_CREDENTIAL_REJECTED) == 1
    assert mt.advance_key(1, 2, mt.ERROR_CREDENTIAL_REJECTED) is None
    assert mt.advance_key(0, 3, mt.ERROR_CREDENTIAL_REJECTED) == 1
    for error in (mt.ERROR_TIMEOUT, mt.ERROR_HTTP, mt.ERROR_AMBIGUOUS, mt.ERROR_UNEXPECTED):
        assert mt.advance_key(0, 3, error) is None, error
    assert mt.FAILOVER_ERRORS == frozenset({mt.ERROR_CREDENTIAL_REJECTED})


def check_null_vs_zero():
    """(e) a real zero survives as zero and a missing value stays missing."""
    assert mt.numeric_or_none('0') == Decimal(0)
    assert mt.numeric_or_none('0') is not None
    assert mt.numeric_or_none('') is None
    assert mt.numeric_or_none(None) is None
    assert mt.numeric_or_none('not-a-number') is None
    assert mt.numeric_or_none('1234') == Decimal(1234)
    assert mt.integer_or_none('0') == 0
    assert mt.integer_or_none('  ') is None

    payload = {'series': {
        'abaRank': [{'date': '2026-10-10', 'value': 0}, {'date': '2026-10-03', 'value': None}],
        'abaSearchVolume': [{'date': '2026-10-10', 'value': '0'}, {'date': '2026-10-03', 'value': ''}]}}
    points = mt.parse_sellersprite_rows(payload)
    assert points[0]['search_volume'] is None and points[0]['aba_rank'] is None
    assert points[1]['search_volume'] == Decimal(0) and points[1]['aba_rank'] == 0


def check_billing():
    """(f) native units are preserved per provider; SellerSprite charges come from the upstream result."""
    assert mt.billable_quantity('xydc', 10, 5) == ('credits', Decimal(3))
    assert mt.billable_quantity('xydc', 21, 5) == ('credits', Decimal(6))
    assert mt.format_quantity(mt.billable_quantity('xydc', 10, 5)[1]) == '3'
    assert mt.format_quantity(mt.billable_quantity('xydc', 1, 1)[1]) == '1'
    assert mt.billable_quantity('sorftime-legacy', 2, 5) == ('callConsumption', Decimal(20))
    assert mt.attempt_charge('sorftime-legacy', 1, 5, 'notSent') == ('callConsumption', '0', 'notCharged')
    assert mt.attempt_charge('sorftime-legacy', 1, 5, 'succeeded') == ('callConsumption', '10', 'estimated')
    assert mt.attempt_charge('xydc', 20, 5, 'succeeded')[2] == 'estimated'

    item = request('A', 'DE', 'mtr_a_de')
    plan = {'provider_id': 'sellersprite', 'interface_id': 'sellersprite:keyword_aba_trend',
            'keywords': ['phone stand'], 'keys': [('sc_1', 'secret-value')]}
    series_data = {'series': {'abaRank': [{'date': '2026-10-10', 'value': 1}]}}
    charged = sv.CallResult(200, series_data, {'jsonrpc': '2.0', 'id': 2, 'result': {
        'structuredContent': series_data}}, None,
        {'chargedUnits': 1, 'remainingUnits': 9, 'requestId': 'req-1'}, True, None)
    assert mt.charge('sellersprite', plan, item, 'failed', charged) == ('request', '1', 'confirmed')
    zero = sv.CallResult(200, {'series': {}}, {'jsonrpc': '2.0', 'id': 2, 'result': {}}, None,
                         {'chargedUnits': 0, 'requestId': 'req-zero'}, True, None)
    assert mt.charge('sellersprite', plan, item, 'succeeded', zero) == ('request', '0', 'confirmed')
    explicit_empty = sv.CallResult(200, {'series': {}}, {'jsonrpc': '2.0', 'id': 2, 'result': {}}, None,
                                   {}, True, None)
    assert mt.charge('sellersprite', plan, item, 'succeeded', explicit_empty) == ('request', '0', 'estimated')
    invalid = sv.CallResult(200, None, {}, None, {}, True, sv.ERROR_UNEXPECTED, 'INVALID_ARGUMENT')
    assert mt.charge('sellersprite', plan, item, 'failed', invalid) == ('request', '0', 'estimated')
    timed_out = sv.CallResult(None, None, None, None, {}, True, sv.ERROR_TIMEOUT)
    assert mt.charge('sellersprite', plan, item, 'failed', timed_out) == ('request', None, 'unknown')

    class Connection:
        def commit(self):
            pass

        def rollback(self):
            pass

    # An upstream charged response with no locally complete week keeps its confirmed upstream charge.
    incomplete_data = {'series': {'abaRank': [{'date': '2026-10-17', 'value': 1}]}}
    incomplete = sv.CallResult(
        200, incomplete_data, {'jsonrpc': '2.0', 'id': 2, 'result': {'structuredContent': incomplete_data}},
        None, {'chargedUnits': 1, 'remainingUnits': 9, 'requestId': 'req-1'}, True, None)
    errors = []
    with mock.patch.object(mt, 'send', return_value=incomplete), \
            mock.patch.object(mt, 'record_raw', return_value=1), \
            mock.patch.object(mt, 'record_ledger') as ledger, \
            mock.patch.object(mt, 'persist_weeks') as persist:
        outcome = mt.collect_keyword(Connection(), {}, item, plan, 'phone stand', BUSINESS_DATE, 1, errors, [])
    assert outcome['persisted'] == 0 and outcome['empty'] is True and errors == []
    assert ledger.call_count == 1 and ledger.call_args.args[4:6] == ('empty', None)
    assert ledger.call_args.args[6:9] == ('request', '1', 'confirmed')
    assert persist.call_count == 0

    # A later write error after the upstream result still posts the upstream charge.
    with mock.patch.object(mt, 'send', return_value=charged), \
            mock.patch.object(mt, 'record_raw', side_effect=RuntimeError('write failed')), \
            mock.patch.object(mt, 'record_ledger') as ledger:
        errors = []
        outcome = mt.collect_keyword(Connection(), {}, item, plan, 'phone stand', BUSINESS_DATE, 1, errors, [])
    assert outcome is None and errors and errors[0]['error'] == 'RuntimeError'
    assert ledger.call_count == 1 and ledger.call_args.args[6:9] == ('request', '1', 'confirmed')


def check_adapters():
    """Only documented shapes are built; an unconfirmed contract fails before any billable call."""
    arguments, headers, url_credential = mt.build_request('sellersprite', 'phone  stand', 'DE', 'secret-value')
    assert arguments == {'marketplace': 'DE', 'keyword': 'phone  stand', 'granularity': 'WEEK',
                         'metrics': ['abaRank', 'abaSearchVolume']}
    assert 'dateRange' not in arguments
    assert headers == {'secret-key': 'secret-value'}
    assert url_credential is None
    assert mt.interface_for('sellersprite')['interface_id'] == 'sellersprite:keyword_aba_trend'
    body = mt.build_mcp_body('sellersprite', arguments)
    assert body['method'] == 'tools/call'
    assert body['params']['name'] == 'keyword_aba_trend'
    arguments, headers, url_credential = mt.build_request('sorftime-legacy', 'phone stand', 'UK', 'secret-value')
    assert arguments['keyword_support_site'] == 'GB'
    assert arguments['type'] == 1
    assert url_credential == 'secret-value'
    assert headers == {}

    try:
        mt.build_request('xydc', 'phone stand', 'DE', 'secret-value')
    except mt.PlanError as exc:
        assert str(exc) == mt.ERROR_CONTRACT
    else:
        raise AssertionError('an unconfirmed adapter built a request')

    # The provider-mandated query-string credential is redacted from any message before it can be logged.
    assert mt.redact('failed with key secret-value', 'secret-value') == 'failed with key [REDACTED]'


def check_parsers():
    """Documented response fields only; a non-documented envelope fails instead of being guessed."""
    mcp = {'jsonrpc': '2.0', 'result': {'structuredContent': {'series': {
        'abaRank': [{'date': '2026-10-10', 'value': 3}, {'date': '2026-09-26', 'value': 0}],
        'abaSearchVolume': [{'date': '2026-10-03', 'value': '0'}, {'date': '2026-10-10', 'value': '12'}]}}}}
    points = mt.parse_response('sellersprite', mt.extract_payload(mcp))
    assert points == [
        {'period_from': date(2026, 9, 20), 'search_volume': None, 'aba_rank': 0},
        {'period_from': date(2026, 9, 27), 'search_volume': Decimal(0), 'aba_rank': None},
        {'period_from': date(2026, 10, 4), 'search_volume': Decimal(12), 'aba_rank': 3},
    ]
    for broken in ({'series': []}, {'series': {'abaRank': 'x'}},
                   {'series': {'abaRank': [{'date': '2026-10-05', 'value': 1}]}},
                   {'series': {'abaRank': [{'date': '2026-10-10', 'value': 1},
                                           {'date': '2026-10-10', 'value': 2}]}}):
        try:
            mt.parse_response('sellersprite', broken)
        except mt.PlanError as exc:
            assert str(exc) == mt.ERROR_UNEXPECTED
        else:
            raise AssertionError('malformed SellerSprite series was treated as empty data')

    sorftime = {'keyword': 'phone stand', 'search_volume_trend': ['20261005', '1500', '20260928', '0'],
                'rank_trend': ['20261005', '12', '20260928', '40'], 'cpc_trend': None}
    points = mt.parse_response('sorftime-legacy', sorftime)
    # The trend arrays are returned newest-ish by week start; the parser orders the weeks ascending.
    assert points[0]['period_from'] == date(2026, 9, 28)
    assert points[0]['search_volume'] == Decimal(0)
    assert points[0]['aba_rank'] == 40
    assert points[1]['period_from'] == date(2026, 10, 5)
    assert points[1]['search_volume'] == Decimal(1500)

    try:
        mt.parse_sorftime_flat(['20261005'])
    except mt.PlanError as exc:
        assert str(exc) == mt.ERROR_UNEXPECTED
    else:
        raise AssertionError('an odd-length flat trend array was accepted')

    try:
        mt.extract_payload({'result': {'content': []}})
    except mt.PlanError as exc:
        assert str(exc) == mt.ERROR_UNEXPECTED
    else:
        raise AssertionError('an unsupported envelope produced a payload')


def check_receipt():
    """The receipt states the resolved window, missing weeks and the truth of an empty upstream week."""
    item = request('A', 'DE', 'mtr_a_de')
    missing = [date(2026, 9, 28)]
    receipt = mt.build_receipt(item, 'sellersprite', 'sellersprite:keyword_aba_trend', 5, 4, False, [], missing,
                               '2026-09-14', '2026-10-11', 'instance-7', 1, 1,
                               notes=['missingSourceWeeks'])
    assert receipt['event'] == 'marketTraffic.complete'
    assert receipt['schemaVersion'] == 1
    assert receipt['targetInstance'] == 'instance-7'
    assert receipt['capabilityKey'] == 'marketTraffic'
    assert receipt['timezone'] == 'Asia/Shanghai'
    assert receipt['weeksPersisted'] == 4
    assert receipt['emptyResult'] is False
    assert receipt['missingWeeks'] == [{'periodFrom': '2026-09-28', 'periodTo': '2026-10-04'}]
    assert receipt['errors'] == []
    # progress is a decimal string in 0..1; the exact scale is not part of the contract.
    assert Decimal(receipt['progress']) == Decimal(1)
    assert receipt['resolvedWindowFrom'] == '2026-09-14'
    assert receipt['resolvedWindowTo'] == '2026-10-11'
    assert receipt['notes'] == ['missingSourceWeeks']
    assert receipt['requestId'] == 'mtr_a_de' and receipt['projectId'] == 'A' and receipt['siteCode'] == 'DE'
    empty = mt.build_receipt(item, 'sellersprite', 'sellersprite:keyword_aba_trend', 5, 0, True, [], [],
                             None, None, 'instance-7', 1, 1, notes=['noUpstreamWeekPublished'])
    assert empty['emptyResult'] is True
    assert empty['resolvedWindowFrom'] is None
    assert json.loads(json.dumps(empty))['completedScopes'] == 1


def check_runtime_authorization():
    runtime = {'execution_enabled': True, 'scope_confirmed': True, 'timezone': 'Asia/Shanghai',
               'target_instance': 'instance-7', 'config_path': '/ql/data/yfn-new-private/collector.json'}
    assert mt.validate_runtime(runtime) is runtime
    for broken, code in (
            ({**runtime, 'execution_enabled': False}, 'EXECUTION_NOT_AUTHORIZED'),
            ({**runtime, 'scope_confirmed': False}, 'SCOPE_NOT_CONFIRMED'),
            ({**runtime, 'timezone': 'UTC'}, 'TIMEZONE_NOT_VERIFIED'),
            ({**runtime, 'target_instance': ''}, 'TARGET_INSTANCE_REQUIRED'),
            ({**runtime, 'config_path': ''}, 'CONFIG_PATH_REQUIRED')):
        try:
            mt.validate_runtime(broken)
        except mt.PlanError as exc:
            assert str(exc) == code
        else:
            raise AssertionError('broken runtime accepted: ' + code)


def check_week_payload():
    assert mt.week_payload([date(2026, 10, 5)]) == [{'periodFrom': '2026-10-05', 'periodTo': '2026-10-11'}]
    assert mt.source_week(date(2026, 10, 5)) == (date(2026, 10, 5),
                                                 date(2026, 10, 5) + timedelta(days=6))


def check_global_ring_reuse():
    """One global ring serves A/DE, A/FR and B/DE, yet every scope keeps its own request, receipt and business rows."""
    ring = [('sc_1', 'secret-one'), ('sc_2', 'secret-two')]
    scopes = [('prj_a', 'DE'), ('prj_a', 'FR'), ('prj_b', 'DE')]
    keyword = 'phone stand'

    plans = [mt.plan_scope([keyword], ring, 'sellersprite') for _ in scopes]
    assert all(plan['keys'] == ring for plan in plans), 'the ring must be identical for every scope'
    assert all(plan['interface_id'] == 'sellersprite:keyword_aba_trend' for plan in plans)

    receipts = []
    for index, (project_id, site_code) in enumerate(scopes):
        receipts.append(mt.build_receipt(
            {'request_id': 'req_' + str(index), 'project_id': project_id, 'site_code': site_code},
            'sellersprite', 'sellersprite:keyword_aba_trend', 5, 5, False, [], [],
            '2026-09-07', '2026-10-11', 'instance-1', 1, 1))

    assert len({receipt['requestId'] for receipt in receipts}) == 3, 'one request per scope'
    assert len({(receipt['projectId'], receipt['siteCode']) for receipt in receipts}) == 3, 'attribution must stay per scope'
    assert len({mt.scope_identity({'project_id': receipt['projectId'], 'site_code': receipt['siteCode']})
                for receipt in receipts}) == 3

    # The shared credential does not merge business output: each scope resolves its own window from its own response.
    business_date = date(2026, 10, 21)
    payload_a_de = {'series': {
        'abaRank': [{'date': '2026-10-10', 'value': 11}, {'date': '2026-10-03', 'value': 12}],
        'abaSearchVolume': [{'date': '2026-10-10', 'value': '1500'}, {'date': '2026-10-03', 'value': '1400'}]}}
    payload_a_fr = {'series': {'abaSearchVolume': [{'date': '2026-10-10', 'value': '77'}]}}
    payload_b_de = {'series': {}}
    windows = []
    for payload in (payload_a_de, payload_a_fr, payload_b_de):
        points = mt.parse_response('sellersprite', payload)
        kept, missing, expected = mt.select_window(points, business_date, 5)
        windows.append(([(point['period_from'].isoformat(), point['search_volume']) for point in kept],
                        [week.isoformat() for week in missing]))
    assert windows[0][0] == [('2026-09-27', Decimal(1400)), ('2026-10-04', Decimal(1500))]
    assert windows[1][0] == [('2026-10-04', Decimal(77))]
    assert windows[2][0] == [] and len(windows[2][1]) == 0
    assert windows[0][0] != windows[1][0] != windows[2][0]


def check_shared_ring_source():
    """The ring is read from the global table in deterministic order, and only active credentials are used."""
    text = Path(mt.__file__).read_text(encoding='utf-8')
    assert 'FROM ops.service_credential' in text
    assert 'FROM ops.provider_credential' not in text, 'the per-scope key table must no longer be read'
    assert "state = 'active'" in text
    assert 'ORDER BY priority, created_at, credential_id' in text
    # A confirmed rejection is the only evidence that may change a credential's state, and it changes it for everyone.
    assert mt.FAILOVER_ERRORS == frozenset({mt.ERROR_CREDENTIAL_REJECTED})
    assert 'state = \'invalid\', last_invalid_at = now()' in text
    assert mt.advance_key(0, 2, mt.ERROR_CREDENTIAL_REJECTED) == 1
    assert mt.advance_key(0, 2, mt.ERROR_TIMEOUT) is None
    assert mt.advance_key(0, 2, mt.ERROR_HTTP) is None
    assert mt.advance_key(0, 2, mt.ERROR_AMBIGUOUS) is None
    # The ledger keeps the scope and the native unit of every attempt, so a shared key never merges attribution.
    for column in ('project_id', 'site_code', 'request_id', 'provider_id', 'interface_id', 'unit', 'charge_state',
                   'business_date'):
        assert column in text


def check_migration_preservation():
    """Static review of 0017: values move into the global table, nothing is dropped, and the guards are present."""
    migration = HERE.parent / 'database' / 'migrations' / '0017_shared_service_credentials.sql'
    assert migration.is_file(), 'migration file not found: ' + str(migration)
    sql = migration.read_text(encoding='utf-8')
    required = [
        'CREATE TABLE ops.service_credential',
        'CREATE TABLE ops.service_credential_legacy_link',
        'GROUP BY provider_id, secret',
        'HAVING count(DISTINCT state) > 1',
        'INSERT INTO ops.service_credential_legacy_link',
        'REVOKE INSERT, UPDATE, DELETE ON ops.provider_credential FROM yfn_ops_app',
        "WHERE state <> 'disabled'",
        'GRANT SELECT ON ops.service_credential TO yfn_collector',
    ]
    for fragment in required:
        assert fragment in sql, 'missing migration guarantee: ' + fragment
    assert 'DROP TABLE' not in sql and 'TRUNCATE' not in sql and 'DELETE FROM ops.provider_credential' not in sql
    # The file only states in a comment that the projection schema version is untouched; what must be absent is a write
    # to that table, and the script must stay a single transaction.
    assert 'INSERT INTO core.schema_version' not in sql and 'UPDATE core.schema_version' not in sql
    # The role is mentioned in a comment only; what must be absent is a privilege statement that changes it.
    for line in sql.splitlines():
        statement = line.strip()
        if 'yfn_reader' in statement and statement.upper().startswith(('GRANT', 'REVOKE', 'ALTER')):
            raise AssertionError('the reader role must not change: ' + statement)
    assert sql.count('BEGIN;') == 1 and sql.count('COMMIT;') == 1


def check_record_raw_without_select():
    """The collector role holds INSERT but not SELECT on the raw table, so the response id must not come from RETURNING.

    Regression for the first real manual run (2026-10-28 10:38 +08): `INSERT 鈥?RETURNING response_id` failed with
    insufficient_privilege after the provider request had been sent, the handler then wrote its failure row on the
    aborted transaction, and the pass died with a masked InFailedSqlTransaction before any receipt line existed.
    """
    class FakeCursor:
        def __init__(self, rows):
            self._rows = list(rows)

        def fetchone(self):
            return self._rows.pop(0) if self._rows else None

    class FakeConnection:
        def __init__(self, rows):
            self.rows = rows
            self.statements = []
            self.calls = []

        def execute(self, sql, params=None):
            self.statements.append(sql)
            self.calls.append('execute')
            if 'currval' in sql:
                return FakeCursor([(self.rows,)])
            return FakeCursor([(self.rows,)])

        def rollback(self):
            self.calls.append('rollback')

        def commit(self):
            self.calls.append('commit')

    request = {'request_id': 'mtr_SYN_REGRESSION', 'project_id': 'prj_SYN', 'site_code': 'DE', 'requested_weeks': 5}

    # 1. the response id comes from the session sequence state, never from a RETURNING clause
    conn = FakeConnection(4242)
    response_id = mt.record_raw(conn, request, 1, 'sellersprite', 'sellersprite:keyword_aba_trend', 'SYN-KEYWORD',
                                5, 200, None, None, {'ok': True}, None)
    assert response_id == 4242, 'record_raw must return the id read from currval'
    assert 'RETURNING' not in conn.statements[0].upper(), 'record_raw must not use RETURNING'
    assert 'INSERT INTO raw.market_traffic_response' in conn.statements[0]
    assert 'currval' in conn.statements[1], 'the id must be read with currval'

    # 2. a database refusal keeps a diagnosable, sanitized code (class name plus SQLSTATE, never a message)
    class FakePrivilegeError(Exception):
        sqlstate = '42501'

    assert mt.sanitized_code(FakePrivilegeError('sensitive text is withheld')) == 'FakePrivilegeError:42501'
    assert 'sensitive text' not in mt.sanitized_code(FakePrivilegeError('sensitive text is withheld'))

    # 3. an unexpected failure rolls the aborted transaction back before recording the honest attempt row
    original_send = mt.send

    def failing_send(*args, **kwargs):
        raise FakePrivilegeError('raw insert refused')

    mt.send = failing_send
    try:
        plan = {'provider_id': 'sellersprite', 'interface_id': 'sellersprite:keyword_aba_trend',
                'keywords': ['SYN-KEYWORD'], 'keys': [('sc_SYN_KEY', 'SYN-FAKE-SECRET-0001')]}
        errors = []
        failure_conn = FakeConnection(1)
        outcome = mt.collect_keyword(failure_conn, {'target_instance': 'SYN'}, request, plan, 'SYN-KEYWORD',
                                     date(2026, 10, 28), 1, errors, [])
    finally:
        mt.send = original_send

    assert outcome is None, 'a failed attempt must not report a result'
    assert failure_conn.calls[0] == 'rollback', 'the handler must roll back before writing on the aborted transaction'
    ledger_index = next(index for index, sql in enumerate(failure_conn.statements) if 'ops.usage_ledger' in sql)
    assert failure_conn.statements and 'ops.usage_ledger' in failure_conn.statements[ledger_index]
    assert 'rollback' in failure_conn.calls[:failure_conn.calls.index('execute') + 1]
    assert errors and errors[0]['error'] == 'FakePrivilegeError:42501', 'the recorded code must stay sanitized and diagnostic'
    assert all('RETURNING' not in sql.upper() for sql in failure_conn.statements)


def check_scheduled_request_ids():
    """Every new scope of one schedule batch needs its own opaque request_id, because request_id is a global primary key.

    Regression: the id was the local second plus the site code, and one batch inserts every configured scope before
    collection, so project A/DE and project B/DE inserted in the same second collided on the primary key and the whole
    refresh aborted. This check freezes the clock and runs the real planner, so restoring that generator fails it
    deterministically. A scope with an open pending/processing request keeps its exact id and consumes no identity.
    """
    class FakeUniqueViolation(Exception):
        sqlstate = '23505'

    class FakeRequestCursor:
        def __init__(self, rows=()):
            self._rows = list(rows)

        def fetchone(self):
            return self._rows.pop(0) if self._rows else None

        def fetchall(self):
            return list(self._rows)

    class FakeScheduledConnection:
        """ops.project_site / ops.refresh_request double: keeps the rows and enforces the request_id primary key."""

        def __init__(self, scopes, table=()):
            self.scope_rows = list(scopes)
            self.table = [dict(row) for row in table]
            self.statements = []
            self.inserts = []
            self.open_lookups = []
            self.commits = 0

        def execute(self, sql, params=None):
            statement = ' '.join(sql.split())
            self.statements.append(statement)
            if statement.startswith('SELECT s.project_id, s.site_code FROM ops.project_site'):
                return FakeRequestCursor(self.scope_rows)
            if statement.startswith('SELECT request_id FROM ops.refresh_request'):
                project_id, site_code = params
                self.open_lookups.append((project_id, site_code))
                matches = [(row['request_id'],) for row in self.table
                           if (row['project_id'], row['site_code']) == (project_id, site_code)
                           and row['module_key'] == 'marketTraffic' and row['state'] in ('pending', 'processing')]
                return FakeRequestCursor(matches[:1])
            if statement.startswith('INSERT INTO ops.refresh_request'):
                request_id, project_id, site_code, weeks, bound_project, bound_site = params
                assert (project_id, site_code) == (bound_project, bound_site), 'the insert must bind its own scope'
                if any(row['request_id'] == request_id for row in self.table):
                    raise FakeUniqueViolation('duplicate ops.refresh_request.request_id ' + request_id)
                self.table.append({'request_id': request_id, 'project_id': project_id, 'site_code': site_code,
                                   'module_key': 'marketTraffic', 'channel': 'schedule', 'state': 'pending',
                                   'requested_weeks': weeks})
                self.inserts.append(params)
                return FakeRequestCursor()
            raise AssertionError('unexpected statement: ' + statement)

        def commit(self):
            self.commits += 1

    real_datetime = mt.datetime

    class FrozenDatetime(real_datetime):
        """One frozen second: the old timestamp+site id was identical for two scopes inserted in the same second."""

        @classmethod
        def now(cls, tz=None):
            return real_datetime(2026, 10, 28, 9, 30, 0, tzinfo=tz)

    generated = []
    real_uuid = mt.uuid

    class RecordingUuid:
        @staticmethod
        def uuid4():
            value = real_uuid.uuid4()
            generated.append(value)
            return value

    def plan(scopes, table=()):
        """Run the real planner under a frozen clock, a fixed zone and a recording uuid module."""
        conn = FakeScheduledConnection(scopes, table=table)
        del generated[:]
        with mock.patch.object(mt, 'ZoneInfo', lambda name: timezone.utc), \
                mock.patch.object(mt, 'datetime', FrozenDatetime), \
                mock.patch.object(mt, 'uuid', RecordingUuid):
            requests = mt.create_scheduled_requests(conn)
        return conn, requests

    # 1. three scopes without an open request: each fresh scope gets its own identity in one batch
    scopes = [('A', 'DE'), ('A', 'FR'), ('B', 'DE')]
    conn, requests = plan(scopes)
    assert [(item['project_id'], item['site_code']) for item in requests] == scopes, 'the configured scope order is kept'
    assert conn.open_lookups == scopes, 'every scope must still be looked up by project_id+site_code first'
    assert len(conn.inserts) == 3, 'each fresh scope must be inserted exactly once'
    new_ids = [item['request_id'] for item in requests]
    assert all(re.fullmatch(r'mts_[0-9a-f]{32}', request_id) for request_id in new_ids), \
        'the id must be opaque, never timestamp+site derived: ' + repr(new_ids)
    assert len(set(new_ids)) == 3, 'three scopes need three identities: ' + repr(new_ids)
    assert len(generated) == 3 and ['mts_' + value.hex for value in generated] == new_ids, \
        'each id must be the uuid4 consumed for exactly its own scope, in scope order'
    assert [params[0] for params in conn.inserts] == new_ids, 'the returned id must be the inserted id'
    assert [(params[1], params[2]) for params in conn.inserts] == scopes, 'the insert must bind its own scope'
    assert [params[4:6] for params in conn.inserts] == scopes, 'the insert SELECT must bind the same scope'
    assert all(params[3] == mt.COMPLETE_WEEKS for params in conn.inserts), 'the insert must bind the five-week window'
    assert [(row['project_id'], row['site_code'], row['requested_weeks']) for row in conn.table] == \
        [(project_id, site_code, mt.COMPLETE_WEEKS) for project_id, site_code in scopes]
    assert conn.commits == 1, 'one batch is one transaction'

    # 2. an open request of either state is reused exactly: no insert and no identity consumed for that scope
    for state in ('pending', 'processing'):
        scope = ('A', 'DE')
        open_request_id = 'mts_open_' + state
        conn, requests = plan([scope], table=[{'request_id': open_request_id, 'project_id': scope[0],
                                              'site_code': scope[1], 'module_key': 'marketTraffic',
                                              'state': state, 'requested_weeks': 1}])
        assert conn.open_lookups == [scope]
        assert [item['request_id'] for item in requests] == [open_request_id], 'an open request keeps its exact id'
        assert requests[0]['requested_weeks'] == mt.COMPLETE_WEEKS
        assert conn.inserts == [] and generated == [], 'reuse must not insert or consume an identity'
        assert conn.commits == 1


@mock.patch.object(mt, 'ZoneInfo', new=lambda name: timezone(timedelta(hours=8)))
def main():
    checks = [check_isolation, check_week_window, check_failover, check_null_vs_zero, check_billing,
              check_adapters, check_parsers, check_receipt, check_runtime_authorization, check_week_payload,
              check_global_ring_reuse, check_shared_ring_source, check_migration_preservation,
              check_record_raw_without_select, check_scheduled_request_ids]
    for check in checks:
        check()
    print('market traffic checks passed: ' + ', '.join(check.__name__ for check in checks))
    return 0


if __name__ == '__main__':
    sys.exit(main())
