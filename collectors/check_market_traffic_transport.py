"""Focused offline MCP transport regression. Synthetic responses; no database or network."""
import io
import json
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import market_traffic as mt
import competitor_monitoring as cm


def main():
    secret = 'SYN-FAKE-KEY-DO-NOT-USE'
    arguments, headers, credential = mt.build_request('sellersprite', 'SYN-KEYWORD', 'DE', secret)
    body = mt.build_mcp_body('sellersprite', arguments)
    start = date(2026, 9, 20)
    rows = [{'date': (start + timedelta(weeks=i, days=6)).isoformat(), 'searches': str(i), 'rank': i + 1}
            for i in range(5)]
    rows[1]['searches'] = None
    reply = {'jsonrpc': '2.0', 'id': 1, 'result': {'content': [
        {'type': 'text', 'text': json.dumps({'code': 'OK', 'data': rows})}]}}

    class Response(io.BytesIO):
        status = 200

    def call_with_reply(text):
        with patch('urllib.request.urlopen', return_value=Response(text.encode('utf8'))) as transport:
            result = mt.send('sellersprite', body, headers, credential)
            request = transport.call_args.args[0]
            assert request.get_header('Accept') == 'application/json, text/event-stream'
            assert json.loads(request.data) == body
            assert transport.call_count == 1
        return result

    sse = (': keepalive\r\n\r\nevent: message\r\ndata: '
           '{"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n'
           'event: message\r\ndata: ' + json.dumps(reply) + '\r\n\r\n')
    for text in (json.dumps(reply), sse):
        status, payload, error = call_with_reply(text)
        assert (status, error, payload) == (200, None, reply)
        points = mt.parse_response('sellersprite', mt.extract_payload(payload))
        kept, missing, expected = mt.select_window(points, date(2026, 10, 28), 5)
        assert len(kept) == len(expected) == 5 and missing == []
        assert {p['period_from'] for p in kept} == {start + timedelta(weeks=i) for i in range(5)}
        by_week = {p['period_from']: p for p in kept}
        assert by_week[start]['search_volume'] == Decimal(0)
        assert by_week[start + timedelta(weeks=1)]['search_volume'] is None
        assert by_week[start + timedelta(weeks=4)]['search_volume'] == Decimal(4)

    # The competitor fallback uses this same transport; Sorftime requires both response media types.
    sorftime_arguments = {'asin': 'B012345678', 'amz_site': 'DE'}
    sorftime_reply = {'jsonrpc': '2.0', 'id': 1, 'result': {'content': [
        {'type': 'text', 'text': json.dumps({'asin': 'B012345678'})}]}}
    for text in (json.dumps(sorftime_reply), 'event: message\ndata: ' + json.dumps(sorftime_reply) + '\n\n'):
        with patch('urllib.request.urlopen', return_value=Response(text.encode('utf8'))) as transport:
            status, payload, error, sent = cm.Client('sorftime-legacy', secret).call(sorftime_arguments)
            request = transport.call_args.args[0]
            assert request.get_header('Accept') == 'application/json, text/event-stream'
            assert request.get_header('Content-type') == 'application/json'
            assert json.loads(request.data)['params']['arguments'] == sorftime_arguments
            assert request.full_url == 'https://mcp.sorftime.com?key=' + secret
            assert transport.call_count == 1
        assert (status, payload, error, sent) == (200, sorftime_reply, None, True)
    not_acceptable = {'jsonrpc': '2.0', 'id': 1, 'error': {'code': -32000,
        'message': 'Not Acceptable: Client must accept both application/json and text/event-stream'}}
    failure = HTTPError('https://example.invalid/mcp', 406, 'synthetic', {},
                        io.BytesIO(json.dumps(not_acceptable).encode('utf8')))
    with patch('urllib.request.urlopen', side_effect=failure) as transport:
        assert cm.Client('sorftime-legacy', secret).call(sorftime_arguments) == (406, not_acceptable, mt.ERROR_HTTP, True)
        assert transport.call_count == 1

    rejection = {'jsonrpc': '2.0', 'id': 1,
                 'error': {'code': -32600, 'message': 'SYN-REJECTED ' + secret}}
    for code in (400, 401):
        failure = HTTPError('https://example.invalid/mcp', code, 'synthetic', {},
                            io.BytesIO(json.dumps(rejection).encode('utf8')))
        with patch('urllib.request.urlopen', side_effect=failure) as transport:
            status, payload, error = mt.send('sellersprite', body, headers, credential)
            assert transport.call_count == 1
        assert status == code and payload['error']['code'] == -32600
        assert secret not in json.dumps(payload) and '[REDACTED]' in payload['error']['message']
        assert error == (mt.ERROR_HTTP if code == 400 else mt.ERROR_CREDENTIAL_REJECTED)
        assert mt.advance_key(0, 2, error) == (None if code == 400 else 1)

    for rpc in (rejection, {'jsonrpc': '2.0', 'id': 1, 'result': {'isError': True, 'content': []}}):
        status, payload, error = call_with_reply(json.dumps(rpc))
        assert status == 200 and error == mt.ERROR_UNEXPECTED
        assert secret not in json.dumps(payload)
    _, payload, error = call_with_reply('SYN-NON-JSON ' + secret)
    assert payload == {'responseText': 'SYN-NON-JSON [REDACTED]'} and error == mt.ERROR_AMBIGUOUS
    assert mt.decode_mcp_response('data: ' + json.dumps(dict(reply, id=2)), 1)[1] == mt.ERROR_AMBIGUOUS
    with patch('urllib.request.urlopen', side_effect=URLError(TimeoutError())) as transport:
        assert mt.send('sellersprite', body, headers, credential) == (None, None, mt.ERROR_TIMEOUT)
        assert transport.call_count == 1

    # A business rejection after sending is failed/unknown, not successful empty data or free/notSent.
    rejected_business = {'jsonrpc': '2.0', 'id': 1, 'result': {'content': [
        {'type': 'text', 'text': json.dumps({'code': 'SYN_REJECTED', 'message': 'synthetic'})}]}}
    request = {'request_id': 'SYN-REQUEST', 'project_id': 'SYN-A', 'site_code': 'DE', 'requested_weeks': 5}
    plan = {'provider_id': 'sellersprite', 'interface_id': 'sellersprite:aba_research_trend',
            'keywords': ['SYN-KEYWORD'], 'keys': [('SYN-ID', secret)]}

    class Connection:
        def commit(self):
            pass

    errors = []
    with (patch.object(mt, 'send', return_value=(200, rejected_business, None)),
          patch.object(mt, 'record_raw', return_value=1) as raw,
          patch.object(mt, 'record_ledger') as ledger,
          patch.object(mt, 'persist_weeks') as persist):
        assert mt.collect_keyword(Connection(), {}, request, plan, 'SYN-KEYWORD', date(2026, 10, 28),
                                  1, errors, []) is None
        assert raw.call_count == ledger.call_count == 1 and persist.call_count == 0
        args = ledger.call_args.args
        assert args[4] == 'failed' and args[5] == mt.ERROR_UNEXPECTED
        assert args[6:9] == ('request', None, 'unknown')
        assert errors[0]['error'] == mt.ERROR_UNEXPECTED
    print('PASS: SellerSprite/Sorftime Accept and JSON/SSE, competitor fallback transport, retained HTTP errors, no blind retry, honest failed usage')


if __name__ == '__main__':
    main()
