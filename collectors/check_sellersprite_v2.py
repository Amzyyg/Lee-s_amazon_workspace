"""Offline checks of the shared SellerSprite V2 client. Synthetic fixtures only: no network, no database.

Run from the project root: python -B collectors/check_sellersprite_v2.py
"""
from contextlib import contextmanager
from decimal import Decimal
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import sellersprite_v2 as sv  # noqa: E402

CHECKS = 0
SECRET = 'SYN-FAKE-SECRET-0001'
SECRET_2 = 'SYN-FAKE-SECRET-0002'
SESSION = 'SYN-SESSION-0001'
SESSION_2 = 'SYN-SESSION-0002'


def check(condition, name):
    global CHECKS
    if not condition:
        raise AssertionError(name)
    CHECKS += 1


class Boundary:
    """Mocked transport boundary: records every request and replays scripted replies."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []

    def __call__(self, url, body, headers, timeout):
        self.requests.append({'url': url, 'body': body, 'headers': dict(headers), 'timeout': timeout})
        reply = self.replies.pop(0)
        return reply(body) if callable(reply) else reply


@contextmanager
def boundary(replies):
    fake = Boundary(replies)
    original = sv.post_jsonrpc
    sv.post_jsonrpc = fake
    try:
        yield fake
    finally:
        sv.post_jsonrpc = original


def rpc_result(result, status=200, headers=None):
    def reply(body):
        message = {'jsonrpc': '2.0', 'id': body.get('id'), 'result': result}
        return status, headers or {}, json.dumps(message), None
    return reply


def rpc_error(error, status=200, headers=None):
    def reply(body):
        message = {'jsonrpc': '2.0', 'id': body.get('id'), 'error': error}
        return status, headers or {}, json.dumps(message), None
    return reply


def raw_reply(template, status=200, headers=None):
    def reply(body):
        text = template % body.get('id') if '%s' in template else template
        return status, headers or {}, text, None
    return reply


def handshake(session=SESSION, protocol='2025-03-26'):
    headers = {sv.SESSION_HEADER.lower(): session} if session else {}
    return [rpc_result({'protocolVersion': protocol, 'capabilities': {},
                        'serverInfo': {'name': 'syn'}}, headers=headers),
            (202, {}, '', None)]


def success(data):
    return rpc_result({'structuredContent': data, 'isError': False})


def run_call(reply, tool='asin_detail', secret=SECRET, args=None):
    """Call one tool on a fresh client whose handshake already succeeded."""
    client = sv.SellerSpriteV2(secret)
    with boundary(handshake() + [reply]) as fake:
        result = client.call(tool, args if args is not None else
                             {'marketplace': 'UK', 'asins': ['B0SYN00001']}, 45)
    return result, fake

def check_negotiation_and_session_isolation():
    check(sv.ENDPOINT == 'https://mcp.sellersprite.com/v2/mcp', 'endpoint')
    arguments = {'marketplace': 'UK', 'asins': ['B0SYN00001']}
    client = sv.SellerSpriteV2(SECRET)
    replies = handshake(SESSION, '2025-03-26') + [
        success({'items': [{'asin': 'B0SYN00001'}],
                 'billing': {'chargedUnits': 1, 'remainingUnits': 99, 'requestId': 'req-1'}}),
        success({'items': [{'asin': 'B0SYN00002'}]}),
    ]
    with boundary(replies) as fake:
        first = client.call('asin_detail', arguments, 45)
        second = client.call('asin_detail', arguments, 45)

    check(first.error_code is None and first.data['items'][0]['asin'] == 'B0SYN00001', 'first call succeeds')
    check(first.sent is True and first.status == 200, 'first call sent')
    check(first.billing == {'chargedUnits': 1, 'remainingUnits': 99, 'requestId': 'req-1'}, 'billing retained')
    check(second.error_code is None, 'second call succeeds')
    check([r['body']['method'] for r in fake.requests]
          == ['initialize', 'notifications/initialized', 'tools/call', 'tools/call'], 'no probes, no re-init')
    check(all(r['url'] == sv.ENDPOINT and r['timeout'] == 45 for r in fake.requests), 'endpoint and timeout')

    init, notice, call_one, call_two = fake.requests
    check(init['headers'] == {'secret-key': SECRET}, 'initialize carries only the secret')
    check(init['body']['jsonrpc'] == '2.0' and isinstance(init['body']['id'], int), 'initialize envelope')
    check(init['body']['params']['protocolVersion'] == sv.PROTOCOL_VERSION
          and init['body']['params']['capabilities'] == {}, 'initialize params')
    check(notice['body'] == {'jsonrpc': '2.0', 'method': 'notifications/initialized'}, 'initialized notice')
    check(notice['headers'] == {'secret-key': SECRET, 'MCP-Protocol-Version': '2025-03-26',
                                'Mcp-Session-Id': SESSION}, 'negotiated headers on notice')
    check(call_one['body']['params'] == {'name': 'asin_detail', 'arguments': arguments}, 'flat arguments')
    check('request' not in call_one['body']['params']['arguments'], 'no V1 request wrapper')
    check(call_one['headers'] == {'secret-key': SECRET, 'MCP-Protocol-Version': '2025-03-26',
                                  'Mcp-Session-Id': SESSION}, 'negotiated headers on tools/call')
    check(call_one['body']['id'] != init['body']['id'] and 'id' not in notice['body'], 'unique rpc ids')
    check(call_two['body']['id'] == call_one['body']['id'] + 1, 'incrementing ids')
    check(call_two['headers']['Mcp-Session-Id'] == SESSION, 'session reused without re-initializing')

    # A second key gets its own handshake and never sees the first key's session.
    client_two = sv.SellerSpriteV2(SECRET_2)
    replies = handshake(SESSION_2, '2025-06-18') + [success({'items': [{'asin': 'B0SYN00003'}]})]
    with boundary(replies) as fake_two:
        result_two = client_two.call('asin_list', {'marketplace': 'US'}, 120)
    check(result_two.error_code is None, 'second key succeeds')
    check(fake_two.requests[0]['headers'] == {'secret-key': SECRET_2}, 'second key initialize isolated')
    check(fake_two.requests[1]['headers']['Mcp-Session-Id'] == SESSION_2, 'second key own session on notice')
    check(fake_two.requests[2]['headers']['Mcp-Session-Id'] == SESSION_2
          and fake_two.requests[2]['headers']['MCP-Protocol-Version'] == '2025-06-18', 'second key own session')

    # No session header issued: none is invented or sent.
    client_three = sv.SellerSpriteV2(SECRET)
    replies = handshake(session=None, protocol='2025-06-18') + [success({'items': [{'asin': 'B0SYN00004'}]})]
    with boundary(replies) as fake_three:
        client_three.call('asin_detail', arguments, 45)
    check('Mcp-Session-Id' not in fake_three.requests[1]['headers'], 'no session header on notice when unissued')
    check('Mcp-Session-Id' not in fake_three.requests[2]['headers'], 'no session header on call when unissued')
    check(fake_three.requests[2]['headers']['MCP-Protocol-Version'] == '2025-06-18', 'negotiated protocol')

    # The handshake stays switchable (provisional until live verification).
    client_off = sv.SellerSpriteV2(SECRET, handshake=False)
    with boundary([success({'items': [{'asin': 'B0SYN00005'}]})]) as fake_off:
        result_off = client_off.call('asin_detail', arguments, 45)
    check(result_off.error_code is None and len(fake_off.requests) == 1, 'handshake can be switched off')
    check(fake_off.requests[0]['body']['method'] == 'tools/call'
          and fake_off.requests[0]['headers'] == {'secret-key': SECRET}, 'switched-off call is a bare call')

    # Failed initialize proves tools/call was never sent, and nothing is retried.
    client_fail = sv.SellerSpriteV2(SECRET)
    with boundary([(503, {}, 'busy', None)]) as fake_fail:
        failed = client_fail.call('asin_detail', arguments, 45)
    check(failed.sent is False and failed.error_code == sv.ERROR_HTTP and failed.status == 503, 'init failure')
    check(len(fake_fail.requests) == 1, 'init failure is not retried')
    check(sv.charge(failed, 'asin_detail') == (sv.UNIT, '0', 'notCharged'), 'unsent attempt not charged')

    # Failed notifications/initialized also stops before the business call.
    client_notice = sv.SellerSpriteV2(SECRET)
    replies = handshake()[:1] + [(400, {}, '{"error":{"code":"INVALID_ARGUMENT","message":"x"}}', None)]
    with boundary(replies) as fake_notice:
        notice_failed = client_notice.call('asin_detail', arguments, 45)
    check(notice_failed.sent is False and notice_failed.error_code == sv.ERROR_UNEXPECTED
          and notice_failed.reason == 'INVALID_ARGUMENT', 'notice failure mapped with reason')
    check(len(fake_notice.requests) == 2, 'notice failure stops before tools/call')

    # Session expiry is never a credential rejection and is not resent or re-initialized.
    client_expiry = sv.SellerSpriteV2(SECRET)
    replies = handshake() + [(404, {}, '', None)]
    with boundary(replies) as fake_expiry:
        expired = client_expiry.call('asin_detail', arguments, 45)
    check(expired.sent is True and expired.error_code == sv.ERROR_HTTP
          and expired.error_code != sv.ERROR_CREDENTIAL_REJECTED, 'session expiry not credential rejection')
    check([r['body']['method'] for r in fake_expiry.requests]
          == ['initialize', 'notifications/initialized', 'tools/call'], 'no resend on session expiry')


def check_response_decoding():
    # JSON with exact decimals (a float parser would lose the last digits).
    template = ('{"jsonrpc":"2.0","id":%s,"result":{"isError":false,"structuredContent":'
                '{"items":[{"asin":"B0SYN00001","price":19.99,"monthlyRevenue":123456789.123456789}],'
                '"billing":{"chargedUnits":1,"remainingUnits":1498,"requestId":"req-json"}}}}')
    json_result, _ = run_call(raw_reply(template))
    check(json_result.error_code is None, 'json call ok')
    item = json_result.data['items'][0]
    check(isinstance(item['price'], Decimal) and item['price'] == Decimal('19.99'), 'exact price')
    check(str(item['monthlyRevenue']) == '123456789.123456789', 'exact money decimals')
    check(json_result.billing == {'chargedUnits': 1, 'remainingUnits': 1498, 'requestId': 'req-json'},
          'json billing')

    # SSE with an unrelated notification frame before the matching reply.
    sse = ('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n'
           'event: message\ndata: {"jsonrpc":"2.0","id":%s,"result":{"structuredContent":'
           '{"items":[{"asin":"B0SYN00002","price":7.5}]}}}\n\n')
    sse_result, _ = run_call(raw_reply(sse))
    check(sse_result.error_code is None and sse_result.data['items'][0]['asin'] == 'B0SYN00002', 'sse match')
    check(sse_result.data['items'][0]['price'] == Decimal('7.5'), 'sse exact decimal')

    # structuredContent wins; JSON content[0].text is the fallback.
    both = rpc_result({'structuredContent': {'items': [{'asin': 'B0SYN00003'}]},
                       'content': [{'type': 'text', 'text': '{"items":[{"asin":"B0SYN99999"}]}'}]})
    both_result, _ = run_call(both)
    check(both_result.data['items'][0]['asin'] == 'B0SYN00003', 'structuredContent preferred')
    text_only = rpc_result({'content': [{'type': 'text',
                                         'text': '{"items":[{"asin":"B0SYN00004","price":5.25}]}'}]})
    text_result, _ = run_call(text_only)
    check(text_result.error_code is None and text_result.data['items'][0]['asin'] == 'B0SYN00004', 'content text')
    check(text_result.data['items'][0]['price'] == Decimal('5.25'), 'content text exact decimal')

    # decode_response boundary checks.
    check(sv.decode_response('{"jsonrpc":"2.0","id":7,"result":{"x":1}}', 7)[0]['result'] == {'x': 1},
          'decode matching id')
    check(sv.decode_response('{"jsonrpc":"2.0","id":8,"result":{}}', 7)
          == (None, sv.ERROR_AMBIGUOUS), 'decode unmatched id')
    check(sv.decode_response('', 7) == (None, sv.ERROR_AMBIGUOUS), 'decode empty body')
    check(sv.decode_response('<html>oops</html>', 7) == (None, sv.ERROR_AMBIGUOUS), 'decode malformed body')

    # Undecodable reply and malformed result shapes stay ambiguous, never empty success.
    bad_text, _ = run_call(raw_reply('<html>oops</html>'))
    check(bad_text.error_code == sv.ERROR_AMBIGUOUS and bad_text.data is None, 'undecodable is ambiguous')
    check(bad_text.envelope is None and bad_text.text == '<html>oops</html>', 'undecodable text retained')
    bad_shape, _ = run_call(raw_reply('{"jsonrpc":"2.0","id":%s,"result":"oops"}'))
    check(bad_shape.error_code == sv.ERROR_AMBIGUOUS and bad_shape.data is None, 'malformed result ambiguous')


def check_error_mapping():
    for status in (401, 403):
        result, _ = run_call((status, {}, '{"error":{"code":"AUTH"}}', None))
        check(result.error_code == sv.ERROR_CREDENTIAL_REJECTED and result.status == status
              and result.sent is True, 'credential rejection %d' % status)
        check(sv.charge(result, 'asin_detail') == (sv.UNIT, None, 'unknown'), 'auth failure charge unknown')
    for status in (429, 500, 503):
        result, _ = run_call((status, {}, 'busy', None))
        check(result.error_code == sv.ERROR_HTTP and result.status == status, 'http error %d' % status)
        check(result.error_code != sv.ERROR_CREDENTIAL_REJECTED, 'http %d not credential' % status)
    result, _ = run_call((None, {}, None, sv.ERROR_TIMEOUT))
    check(result.error_code == sv.ERROR_TIMEOUT and result.sent is True and result.status is None, 'timeout')
    check(sv.charge(result, 'asin_list') == (sv.UNIT, None, 'unknown'), 'timeout charge unknown')
    result, _ = run_call(raw_reply('not json at all'))
    check(result.error_code == sv.ERROR_AMBIGUOUS and result.text == 'not json at all', 'malformed reply')
    result, _ = run_call(raw_reply('{"jsonrpc":"2.0","id":999,"result":{"structuredContent":{}}}'))
    check(result.error_code == sv.ERROR_AMBIGUOUS, 'unmatched id ambiguous')

    result, _ = run_call(rpc_error({'code': 'CONTROL_PLANE_UNAVAILABLE', 'message': 'm', 'retryable': True}))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'CONTROL_PLANE_UNAVAILABLE'
          and result.data is None, 'rpc error reason')
    result, _ = run_call(rpc_error({'code': -32602, 'message': 'm'}))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'RPC_ERROR', 'rpc numeric code')

    inner_error = {'error': {'code': 'INVALID_ARGUMENT', 'message': 'bad field', 'retryable': False},
                   'billing': {'reason': 'INVALID_ARGUMENT', 'chargedUnits': 0}, 'requestId': 'req-inv'}
    result, _ = run_call(rpc_result({'isError': True, 'structuredContent': inner_error}))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'INVALID_ARGUMENT'
          and result.data is None, 'isError mapped with reason')
    check(result.billing == {'chargedUnits': 0, 'requestId': 'req-inv'}, 'error billing retained')
    check(sv.charge(result, 'asin_detail') == (sv.UNIT, '0', 'confirmed'), 'reported zero confirmed on IS_ERROR')
    unbilled, _ = run_call(rpc_result({'isError': True, 'structuredContent': {'error': {'code': 'INVALID_ARGUMENT'}}}))
    check(sv.charge(unbilled, 'asin_detail') == (sv.UNIT, '0', 'estimated'), 'INVALID_ARGUMENT estimated zero')
    result, _ = run_call(success(inner_error))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'INVALID_ARGUMENT'
          and result.data is None, 'business error mapped with reason')
    check(result.billing == {'chargedUnits': 0, 'requestId': 'req-inv'}, 'business error billing')
    result, _ = run_call(rpc_result({'content': [{'type': 'text', 'text': json.dumps(
        {'error': {'code': 'CONTROL_PLANE_UNAVAILABLE', 'message': 'later'}})}]}))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'CONTROL_PLANE_UNAVAILABLE',
          'content business error')
    result, _ = run_call(success({'error': {'code': 'INVALID_ARGUMENT'}, 'billing': {'chargedUnits': 0}}))
    check(sv.charge(result, 'asin_list') == (sv.UNIT, '0', 'confirmed'), 'reported zero beats estimate')

    body = {'requestId': 'req-400', 'billing': {'reason': 'INVALID_ARGUMENT', 'chargedUnits': 0},
            'error': {'code': 'INVALID_ARGUMENT', 'message': 'bad', 'retryable': False}}
    result, _ = run_call((400, {}, json.dumps(body), None))
    check(result.error_code == sv.ERROR_UNEXPECTED and result.reason == 'INVALID_ARGUMENT', 'http 400 business')
    check(result.envelope == body, 'http 400 body retained')
    check(result.billing == {'chargedUnits': 0, 'requestId': 'req-400'}, 'http 400 billing retained')
    result, _ = run_call((503, {}, json.dumps({'error': {'code': 'CONTROL_PLANE_UNAVAILABLE'}}), None))
    check(result.error_code == sv.ERROR_HTTP, '5xx body stays http error')
    result, _ = run_call((429, {}, json.dumps({'error': {'code': 'CONTROL_PLANE_UNAVAILABLE'}}), None))
    check(result.error_code == sv.ERROR_HTTP, '429 body stays http error')


def check_billing_and_charge():
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}], 'billing': {'chargedUnits': 1}}))
    check(result.billing == {'chargedUnits': 1}, 'billing missing fields retained')
    check(sv.charge(result, 'asin_detail') == (sv.UNIT, '1', 'confirmed'), 'reported charge confirmed')
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}],
                                  'billing': {'remainingUnits': 1400, 'requestId': 'req-rem'}}))
    check(result.billing == {'remainingUnits': 1400, 'requestId': 'req-rem'}, 'billing without charge retained')
    check(sv.charge(result, 'asin_detail') == (sv.UNIT, '1', 'estimated'), 'missing charge estimated 1')
    check(sv.charge(result, 'future_tool_x') == (sv.UNIT, None, 'unknown'), 'future tool missing charge unknown')
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}],
                                  'billing': {'chargedUnits': 0, 'requestId': 'req-zero'}}))
    check(sv.charge(result, 'asin_detail') == (sv.UNIT, '0', 'confirmed'), 'reported zero confirmed')
    result, _ = run_call(success({'items': [], 'billing': {'remainingUnits': 10}}))
    check(sv.charge(result, 'asin_list') == (sv.UNIT, '0', 'estimated'), 'explicit empty estimated zero')
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}]}))
    check(result.billing == {} and sv.charge(result, 'keyword_aba_trend') == (sv.UNIT, '1', 'estimated'),
          'nonempty success estimated 1')
    check(sv.charge(result, 'future_tool_x') == (sv.UNIT, None, 'unknown'), 'future tool without billing unknown')
    result, _ = run_call(raw_reply('{"jsonrpc":"2.0","id":%s,"result":{"structuredContent":'
                                   '{"items":[{"asin":"B0SYN00001"}],"billing":{"chargedUnits":1.5}}}}'))
    check(result.billing == {'chargedUnits': Decimal('1.5')}, 'decimal chargedUnits exact')
    check(sv.charge(result, 'asin_detail') == (sv.UNIT, '1.5', 'confirmed'), 'decimal charge formatted')
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}]}))
    check(sv.charge(result, 'asin_detail')[1] == '1' and sv.format_quantity(2) == '2'
          and sv.format_quantity(0) == '0', 'quantity formatting')


def check_redaction():
    body = 'failed "%s" and "%s"' % (SECRET, SESSION)
    result, _ = run_call((500, {}, body, None))
    check(SECRET not in result.text and SESSION not in result.text, 'raw echoes scrubbed')
    check('[REDACTED]' in result.text, 'redaction marker present')

    escaped_secret = 'SYN-FAKE-"S"'
    escaped_session = 'SYN-SESS-"1"'
    reply_body = {'jsonrpc': '2.0', 'id': 2,
                  'error': {'code': 'AUTH_REJECTED',
                            'message': 'rejected %s / %s' % (escaped_secret, escaped_session)}}
    client = sv.SellerSpriteV2(escaped_secret)
    replies = handshake(session=escaped_session) + [raw_reply(json.dumps(reply_body))]
    with boundary(replies):
        escaped = client.call('asin_detail', {'marketplace': 'UK'}, 45)
    check(escaped.error_code == sv.ERROR_UNEXPECTED and escaped.reason == 'AUTH_REJECTED', 'escaped error mapped')
    rendered = json.dumps(escaped.envelope)
    check(escaped_secret not in rendered and escaped_session not in rendered, 'escaped echoes scrubbed')
    check(json.dumps(escaped_secret)[1:-1] not in rendered, 'json-escaped form scrubbed')
    check('[REDACTED]' in escaped.envelope['error']['message'], 'escaped message redacted')

    echoed = success({'items': [{'asin': 'B0SYN00001', 'title': 'x ' + SECRET + ' y'}],
                      'billing': {'requestId': SESSION}})
    result, _ = run_call(echoed)
    rendered = json.dumps(result.envelope)
    check(SECRET not in rendered and SESSION not in rendered, 'success echoes scrubbed')
    check(result.data['billing']['requestId'] == '[REDACTED]' and SECRET not in result.data['items'][0]['title'],
          'success data redacted')


def check_single_dispatch():
    for tool in ('keyword_aba_trend', 'asin_list', 'asin_detail', 'future_tool_x'):
        client = sv.SellerSpriteV2(SECRET)
        replies = handshake() + [success({'items': [{'asin': 'B0SYN00001'}]})]
        with boundary(replies) as fake:
            result = client.call(tool, {'marketplace': 'US'}, 45)
        check(result.error_code is None, 'tool %s ok' % tool)
        check([r['body']['method'] for r in fake.requests]
              == ['initialize', 'notifications/initialized', 'tools/call'], 'tool %s one dispatch' % tool)
        check(fake.requests[2]['body']['params']['name'] == tool, 'tool %s name' % tool)
        expected = (sv.UNIT, '1', 'estimated') if tool in sv.MIGRATED_TOOLS else (sv.UNIT, None, 'unknown')
        check(sv.charge(result, tool) == expected, 'tool %s charge' % tool)
    result, _ = run_call(success({'items': [{'asin': 'B0SYN00001'}],
                                  'billing': {'chargedUnits': 1, 'remainingUnits': 10}}), tool='future_tool_x')
    check(sv.charge(result, 'future_tool_x') == (sv.UNIT, '1', 'confirmed'), 'future tool reported charge')


def main():
    check_negotiation_and_session_isolation()
    check_response_decoding()
    check_error_mapping()
    check_billing_and_charge()
    check_redaction()
    check_single_dispatch()
    print(json.dumps({'offlineChecks': CHECKS, 'status': 'passed', 'networkCalls': 0,
                      'databaseConnections': 0}))


if __name__ == '__main__':
    main()
