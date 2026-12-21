"""Focused offline MCP transport regression. Synthetic responses; no database or network."""
import io
import json
from datetime import date, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import market_traffic as mt
import competitor_monitoring as cm
import check_sellersprite_week_dates as week_check


class Response(io.BytesIO):
    def __init__(self, text, status=200, headers=None):
        super().__init__(text.encode('utf8'))
        self.status = status
        self.headers = headers or {}


def handshake():
    init = Response(json.dumps({'jsonrpc': '2.0', 'id': 1, 'result': {
        'protocolVersion': '2025-06-18', 'capabilities': {}}}), 200, {'Mcp-Session-Id': 'SYN-SESSION'})
    return [init, Response('', 202)]


def scripted(replies):
    queue = list(replies)
    requests = []

    def urlopen(request, timeout=None):
        requests.append((request, timeout))
        reply = queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    return urlopen, requests


def headers_of(request):
    return {key.lower(): value for key, value in request.headers.items()}


@patch.object(mt, 'ZoneInfo', new=lambda name: timezone(timedelta(hours=8)))
def main():
    secret = 'SYN-FAKE-KEY-DO-NOT-USE'
    arguments, headers, credential = mt.build_request('sellersprite', 'SYN-KEYWORD', 'DE', secret)
    assert arguments == {'marketplace': 'DE', 'keyword': 'SYN-KEYWORD', 'granularity': 'WEEK',
                         'metrics': ['abaRank', 'abaSearchVolume']}
    body = mt.build_mcp_body('sellersprite', arguments)
    start = date(2026, 9, 20)
    ends = [start + timedelta(weeks=i, days=6) for i in range(5)]
    series = {'abaRank': [{'date': ends[i].isoformat(), 'value': i + 1} for i in range(5)],
              'abaSearchVolume': [{'date': ends[i].isoformat(), 'value': None if i == 1 else str(i)}
                                  for i in range(5)]}
    data = {'keyword': 'SYN-KEYWORD', 'marketplace': 'DE', 'granularity': 'WEEK', 'series': series,
            'billing': {'chargedUnits': 1, 'remainingUnits': 99, 'requestId': 'SYN-REQ-1'}}
    reply = {'jsonrpc': '2.0', 'id': 2, 'result': {'structuredContent': data}}
    sse = (': keepalive\r\n\r\nevent: message\r\ndata: '
           '{"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n'
           'event: message\r\ndata: ' + json.dumps(reply) + '\r\n\r\n')

    for text in (json.dumps(reply), sse):
        urlopen, requests = scripted(handshake() + [Response(text)])
        with patch('urllib.request.urlopen', side_effect=urlopen):
            result = mt.send('sellersprite', body, headers, credential)
        assert len(requests) == 3
        init_request, init_timeout = requests[0]
        assert init_request.full_url == 'https://mcp.sellersprite.com/v2/mcp' and init_timeout == 45
        assert headers_of(init_request)['secret-key'] == secret
        assert json.loads(init_request.data)['method'] == 'initialize'
        notice_request, notice_timeout = requests[1]
        assert notice_timeout == 45 and headers_of(notice_request)['mcp-session-id'] == 'SYN-SESSION'
        call_request, call_timeout = requests[2]
        assert call_request.full_url == 'https://mcp.sellersprite.com/v2/mcp' and call_timeout == 45
        call_headers = headers_of(call_request)
        assert call_headers['secret-key'] == secret and call_headers['mcp-session-id'] == 'SYN-SESSION'
        assert call_headers['accept'] == 'application/json, text/event-stream'
        assert call_headers['content-type'] == 'application/json'
        assert json.loads(call_request.data)['params'] == {'name': 'keyword_aba_trend', 'arguments': arguments}
        assert result.error_code is None and result.sent is True and result.billing['requestId'] == 'SYN-REQ-1'
        points = mt.parse_response('sellersprite', mt.extract_payload(result.envelope))
        kept, missing, expected = mt.select_window(points, date(2026, 10, 28), 5)
        assert len(kept) == len(expected) == 5 and missing == []
        assert {p['period_from'] for p in kept} == {start + timedelta(weeks=i) for i in range(5)}
        by_week = {p['period_from']: p for p in kept}
        assert by_week[start]['search_volume'] == Decimal(0)
        assert by_week[start + timedelta(weeks=1)]['search_volume'] is None
        assert by_week[start + timedelta(weeks=4)]['search_volume'] == Decimal(4)

    rejection = {'jsonrpc': '2.0', 'id': 2, 'error': {'code': -32600, 'message': 'SYN-REJECTED ' + secret}}
    for code in (400, 401):
        urlopen, requests = scripted(handshake() + [Response(json.dumps(rejection), code)])
        with patch('urllib.request.urlopen', side_effect=urlopen):
            result = mt.send('sellersprite', body, headers, credential)
        assert len(requests) == 3 and result.status == code and result.sent is True
        assert result.envelope['error']['code'] == -32600 and secret not in json.dumps(result.envelope)
        assert '[REDACTED]' in result.envelope['error']['message']
        assert result.error_code == (mt.ERROR_HTTP if code == 400 else mt.ERROR_CREDENTIAL_REJECTED)
        assert mt.advance_key(0, 2, result.error_code) == (None if code == 400 else 1)

    for rpc in (rejection, {'jsonrpc': '2.0', 'id': 2, 'result': {'isError': True, 'content': []}}):
        urlopen, requests = scripted(handshake() + [Response(json.dumps(rpc))])
        with patch('urllib.request.urlopen', side_effect=urlopen):
            result = mt.send('sellersprite', body, headers, credential)
        assert len(requests) == 3 and result.status == 200 and result.error_code == mt.ERROR_UNEXPECTED
        assert secret not in json.dumps(result.envelope)

    urlopen, requests = scripted(handshake() + [Response('SYN-NON-JSON ' + secret)])
    with patch('urllib.request.urlopen', side_effect=urlopen):
        result = mt.send('sellersprite', body, headers, credential)
    assert len(requests) == 3 and result.envelope is None and result.error_code == mt.ERROR_AMBIGUOUS
    assert result.text == 'SYN-NON-JSON [REDACTED]'

    urlopen, requests = scripted(handshake() + [URLError(TimeoutError())])
    with patch('urllib.request.urlopen', side_effect=urlopen):
        result = mt.send('sellersprite', body, headers, credential)
    assert (result.status, result.error_code, result.sent) == (None, mt.ERROR_TIMEOUT, True)
    assert result.envelope is None and len(requests) == 3 and mt.advance_key(0, 2, result.error_code) is None

    urlopen, requests = scripted(handshake() + [Response('', 404)])
    with patch('urllib.request.urlopen', side_effect=urlopen):
        expired = mt.send('sellersprite', body, headers, credential)
    assert expired.error_code == mt.ERROR_HTTP and expired.error_code != mt.ERROR_CREDENTIAL_REJECTED
    assert len(requests) == 3  # no resend or re-initialize on session expiry

    class Connection:
        def __init__(self):
            self.calls = []

        def execute(self, sql, params=None):
            self.calls.append((' '.join(sql.split()), params))
            return type('Cursor', (), {'fetchone': lambda self: (1,)})()

        def commit(self):
            pass

        def rollback(self):
            pass

    request = {'request_id': 'SYN-REQUEST', 'project_id': 'SYN-A', 'site_code': 'DE', 'requested_weeks': 5}
    plan = {'provider_id': 'sellersprite', 'interface_id': 'sellersprite:keyword_aba_trend',
            'keywords': ['SYN-KEYWORD'], 'keys': [('SYN-ID', secret)]}
    conn = Connection()
    urlopen, requests = scripted(handshake() + [Response(json.dumps(reply))])
    errors, notes = [], []
    with patch('urllib.request.urlopen', side_effect=urlopen):
        outcome = mt.collect_keyword(conn, {}, request, plan, 'SYN-KEYWORD', date(2026, 10, 28), 1, errors, notes)
    assert outcome['persisted'] == 5 and errors == [] and len(requests) == 3
    raw_params = next(params for sql, params in conn.calls if 'INSERT INTO raw.market_traffic_response' in sql)
    stored = raw_params[11]
    assert secret not in stored
    billing = json.loads(stored)['result']['structuredContent']['billing']
    assert Decimal(str(billing['chargedUnits'])) == Decimal(1) and billing['requestId'] == 'SYN-REQ-1'
    ledger_params = next(params for sql, params in conn.calls if 'INSERT INTO ops.usage_ledger' in sql)
    assert ledger_params[7:9] == ('succeeded', None) and ledger_params[9:12] == ('request', '1', 'confirmed')

    sorftime_arguments = {'asin': 'B012345678', 'amz_site': 'DE'}
    sorftime_reply = {'jsonrpc': '2.0', 'id': 1, 'result': {'content': [
        {'type': 'text', 'text': json.dumps({'asin': 'B012345678'})}]}}
    for text in (json.dumps(sorftime_reply), 'event: message\ndata: ' + json.dumps(sorftime_reply) + '\n\n'):
        with patch('urllib.request.urlopen', return_value=Response(text)) as transport:
            status, payload, error, sent, _ = cm.Client('sorftime-legacy', secret).call(sorftime_arguments)
            sent_request = transport.call_args.args[0]
            sent_headers = headers_of(sent_request)
            assert sent_headers['accept'] == 'application/json, text/event-stream'
            assert sent_headers['content-type'] == 'application/json'
            assert json.loads(sent_request.data)['params']['arguments'] == sorftime_arguments
            assert sent_request.full_url == 'https://mcp.sorftime.com?key=' + secret
            assert transport.call_count == 1
        assert (status, payload, error, sent) == (200, sorftime_reply, None, True)
    not_acceptable = {'jsonrpc': '2.0', 'id': 1, 'error': {'code': -32000,
        'message': 'Not Acceptable: Client must accept both application/json and text/event-stream'}}
    failure = HTTPError('https://example.invalid/mcp', 406, 'synthetic', {},
                        io.BytesIO(json.dumps(not_acceptable).encode('utf8')))
    with patch('urllib.request.urlopen', side_effect=failure) as transport:
        assert cm.Client('sorftime-legacy', secret).call(sorftime_arguments) == (406, not_acceptable, mt.ERROR_HTTP, True, None)
        assert transport.call_count == 1
    partial_end = ends[-1] + timedelta(weeks=1)
    week_payload = {'keyword': 'SYN-KEYWORD', 'marketplace': 'DE', 'granularity': 'WEEK', 'series': {
        'abaRank': [{'date': partial_end.isoformat(), 'value': 99},
                    {'date': ends[4].isoformat(), 'value': 5},
                    {'date': ends[3].isoformat(), 'value': 4},
                    {'date': ends[2].isoformat(), 'value': 3},
                    {'date': ends[0].isoformat(), 'value': 1}],
        'abaSearchVolume': [{'date': ends[4].isoformat(), 'value': '40'},
                            {'date': ends[3].isoformat(), 'value': None},
                            {'date': ends[1].isoformat(), 'value': '0'}]}}
    assert len(week_check.check(week_payload)) == 5
    print('PASS: SellerSprite V2 JSON/SSE transport, endpoint, errors, redaction, no replay, ledger, '
          'unchanged Sorftime, week dates')


if __name__ == '__main__':
    main()
