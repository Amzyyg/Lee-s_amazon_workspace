"""Shared SellerSprite MCP V2 client for every collector that calls SellerSprite.

Streamable HTTP JSON-RPC 2.0 at https://mcp.sellersprite.com/v2/mcp, the secret only in the
secret-key header, flat params.arguments beside params.name. The initialization exchange
(initialize -> Mcp-Session-Id -> notifications/initialized) is provisional and unverified
(tmp/sellersprite-v2-migration-20261221/spec/11-live-verification.md): no paid probes, no
retries and no resend on session expiry. One instance holds one credential's session, so
sessions stay isolated per key and are never logged or stored. No database access.
"""
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
import json
import re

ENDPOINT = 'https://mcp.sellersprite.com/v2/mcp'
SESSION_HEADER = 'Mcp-Session-Id'
PROTOCOL_HEADER = 'MCP-Protocol-Version'
PROTOCOL_VERSION = '2025-06-18'  # requested; the server's result.protocolVersion wins (provisional)

ERROR_CREDENTIAL_REJECTED = 'CREDENTIAL_REJECTED'
ERROR_TIMEOUT = 'TIMEOUT'
ERROR_HTTP = 'HTTP_ERROR'
ERROR_AMBIGUOUS = 'AMBIGUOUS_RESPONSE'
ERROR_UNEXPECTED = 'RESPONSE_CONTRACT_UNEXPECTED'

UNIT = 'request'
MIGRATED_TOOLS = frozenset({'keyword_aba_trend', 'asin_list', 'asin_detail'})
BILLING_KEYS = ('chargedUnits', 'remainingUnits', 'requestId')
SAFE_REASON = re.compile(r'^[A-Z][A-Z0-9_]{0,63}$')
REDACTED = '[REDACTED]'


@dataclass(frozen=True)
class CallResult:
    """One tools/call attempt: HTTP status, business data (None on any error), the redacted decoded
    envelope or the redacted undecodable text, safe raw billing, whether tools/call was sent, the
    safe error code and the safe reason."""
    status: object
    data: object
    envelope: object
    text: object
    billing: object
    sent: bool
    error_code: object
    reason: object = None


def redact(text, *credentials):
    """Remove credential and session echoes, including their JSON-escaped forms."""
    for value in credentials:
        if isinstance(value, str) and value:
            text = text.replace(json.dumps(value, ensure_ascii=False)[1:-1], REDACTED)
            text = text.replace(json.dumps(value, ensure_ascii=True)[1:-1], REDACTED)
            text = text.replace(value, REDACTED)
    return text


def decode_response(text, request_id):
    """Decode the JSON-RPC reply matching request_id from JSON or SSE, preserving exact decimals."""
    if not isinstance(text, str) or not text.strip():
        return None, ERROR_AMBIGUOUS
    messages = []
    try:
        messages.append(json.loads(text, parse_float=Decimal))
    except (json.JSONDecodeError, ValueError):
        for event in re.split(r'\r?\n\r?\n', text.strip()):
            data = '\n'.join(line[5:].lstrip(' ') for line in event.splitlines() if line.startswith('data:'))
            if not data:
                continue
            try:
                messages.append(json.loads(data, parse_float=Decimal))
            except (json.JSONDecodeError, ValueError):
                continue
    matching = [message for message in messages
                if isinstance(message, dict) and message.get('id') is not None
                and str(message.get('id')) == str(request_id)
                and ('result' in message or 'error' in message)]
    if len(matching) == 1:
        return matching[0], None
    return None, ERROR_AMBIGUOUS


def parse_plain(text):
    """Decode a bare JSON object body (no RPC id, e.g. an HTTP error body), or None."""
    if not isinstance(text, str) or not text.strip():
        return None
    try:
        value = json.loads(text, parse_float=Decimal)
    except (json.JSONDecodeError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def extract_data(result):
    """Business payload: result.structuredContent, else the JSON text of result.content[]."""
    structured = result.get('structuredContent')
    if isinstance(structured, (dict, list)):
        return structured
    content = result.get('content')
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get('type') == 'text' and isinstance(item.get('text'), str):
                try:
                    parsed = json.loads(item['text'], parse_float=Decimal)
                except (json.JSONDecodeError, ValueError):
                    continue
                if isinstance(parsed, (dict, list)):
                    return parsed
    return None


def extract_billing(data, envelope):
    """Safe raw billing only: chargedUnits, remainingUnits and requestId, exact numbers kept."""
    candidates = [data]
    if isinstance(envelope, dict):
        candidates.append(envelope.get('result'))
        candidates.append(envelope)
    billing = {}
    for candidate in candidates:
        if not isinstance(candidate, dict):
            continue
        source = candidate.get('billing')
        if isinstance(source, dict):
            for key in BILLING_KEYS:
                if key in billing or source.get(key) is None:
                    continue
                value = source[key]
                if key == 'requestId':
                    if isinstance(value, str):
                        billing[key] = value
                elif isinstance(value, (int, Decimal)) and not isinstance(value, bool):
                    billing[key] = value
        if 'requestId' not in billing and isinstance(candidate.get('requestId'), str):
            billing['requestId'] = candidate['requestId']
    return billing


def safe_reason(value):
    return value if isinstance(value, str) and SAFE_REASON.match(value) else None


def error_reason(payload, fallback):
    if isinstance(payload, dict):
        error = payload.get('error')
        if isinstance(error, dict):
            reason = safe_reason(error.get('code'))
            if reason:
                return reason
    return fallback


def classify_http_failure(status, redacted, request_id):
    """(redacted decoded body or None, error code, safe reason) for a non-2xx HTTP reply.

    Only a 401/403 is a confirmed credential rejection. 429/5xx stay HTTP_ERROR; a documented
    business error body on another status maps to RESPONSE_CONTRACT_UNEXPECTED with its reason.
    """
    envelope = None
    if request_id is not None:
        envelope, _ = decode_response(redacted, request_id)
    body = envelope if envelope is not None else parse_plain(redacted)
    if status in (401, 403):
        return body, ERROR_CREDENTIAL_REJECTED, None
    if status != 429 and not (isinstance(status, int) and 500 <= status < 600):
        if isinstance(body, dict) and body.get('error') is not None:
            reason = error_reason(body, None)
            if reason is not None:
                return body, ERROR_UNEXPECTED, reason
    return body, ERROR_HTTP, None


def _json_dumps(value):
    try:
        import simplejson
    except ImportError:
        return json.dumps(value, ensure_ascii=False, default=_json_default)
    return simplejson.dumps(value, ensure_ascii=False, use_decimal=True, allow_nan=False)


def _json_default(value):
    if isinstance(value, Decimal):
        return format(value, 'f')
    return str(value)


def post_jsonrpc(url, body, headers, timeout):
    """One HTTPS POST. Returns (status, lowercased response headers, body text, transport error)."""
    import urllib.error
    import urllib.request

    request = urllib.request.Request(url, data=_json_dumps(body).encode('utf-8'), method='POST')
    request.add_header('Content-Type', 'application/json')
    request.add_header('Accept', 'application/json, text/event-stream')
    for name, value in headers.items():
        request.add_header(name, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            text = response.read().decode('utf-8', 'replace')
            response_headers = {key.lower(): value for key, value in response.headers.items()}
            return response.status, response_headers, text, None
    except urllib.error.HTTPError as exc:
        response_headers = {}
        try:
            text = exc.read().decode('utf-8', 'replace')
            if exc.headers is not None:
                response_headers = {key.lower(): value for key, value in exc.headers.items()}
        finally:
            exc.close()
        return exc.code, response_headers, text, None
    except TimeoutError:
        return None, {}, None, ERROR_TIMEOUT
    except urllib.error.URLError as exc:
        return None, {}, None, ERROR_TIMEOUT if isinstance(exc.reason, TimeoutError) else ERROR_HTTP
    except OSError:
        return None, {}, None, ERROR_HTTP


class SellerSpriteV2:
    """One credential's client: its session never crosses keys, is never logged or persisted."""

    def __init__(self, secret, handshake=True):
        self._secret = secret
        self._handshake = handshake
        self._next_id = 1
        self._session_id = None
        self._protocol_version = None
        self._initialized = False

    def _take_id(self):
        request_id = self._next_id
        self._next_id += 1
        return request_id

    def _headers(self):
        headers = {'secret-key': self._secret}
        if self._initialized:
            headers[PROTOCOL_HEADER] = self._protocol_version
            if self._session_id:
                headers[SESSION_HEADER] = self._session_id
        return headers

    def _initialize(self, timeout):
        """Provisional exchange: initialize -> session header (when issued) -> notifications/initialized."""
        request_id = self._take_id()
        body = {'jsonrpc': '2.0', 'id': request_id, 'method': 'initialize',
                'params': {'protocolVersion': PROTOCOL_VERSION, 'capabilities': {},
                           'clientInfo': {'name': 'yfn-workbench', 'version': '1'}}}
        status, response_headers, text, transport_error = post_jsonrpc(
            ENDPOINT, body, {'secret-key': self._secret}, timeout)
        redacted = None if text is None else redact(text, self._secret)
        if transport_error is not None:
            return CallResult(status, None, None, redacted, {}, False, transport_error)
        if not (isinstance(status, int) and 200 <= status < 300):
            decoded, error_code, reason = classify_http_failure(status, redacted, request_id)
            return CallResult(status, None, decoded, None if decoded is not None else redacted,
                              extract_billing(None, decoded), False, error_code, reason)
        envelope, decode_error = decode_response(redacted, request_id)
        if decode_error is not None:
            return CallResult(status, None, None, redacted, {}, False, decode_error)
        if envelope.get('error') is not None:
            return CallResult(status, None, envelope, None, extract_billing(None, envelope), False,
                              ERROR_UNEXPECTED, error_reason(envelope, 'RPC_ERROR'))
        result = envelope.get('result')
        if not isinstance(result, dict):
            return CallResult(status, None, envelope, None, extract_billing(None, envelope), False,
                              ERROR_AMBIGUOUS)
        negotiated = result.get('protocolVersion')
        if not isinstance(negotiated, str) or not negotiated:
            negotiated = PROTOCOL_VERSION
        session_id = response_headers.get(SESSION_HEADER.lower())
        if not isinstance(session_id, str) or not session_id:
            session_id = None
        headers = {'secret-key': self._secret, PROTOCOL_HEADER: negotiated}
        if session_id:
            headers[SESSION_HEADER] = session_id
        notice = {'jsonrpc': '2.0', 'method': 'notifications/initialized'}
        notice_status, _, notice_text, notice_error = post_jsonrpc(ENDPOINT, notice, headers, timeout)
        notice_redacted = None if notice_text is None else redact(notice_text, self._secret, session_id)
        if notice_error is not None:
            return CallResult(notice_status, None, None, notice_redacted, {}, False, notice_error)
        if not (isinstance(notice_status, int) and 200 <= notice_status < 300):
            decoded, error_code, reason = classify_http_failure(notice_status, notice_redacted, None)
            return CallResult(notice_status, None, decoded,
                              None if decoded is not None else notice_redacted,
                              extract_billing(None, decoded), False, error_code, reason)
        self._session_id = session_id
        self._protocol_version = negotiated
        self._initialized = True
        return None

    def call(self, tool, arguments, timeout):
        """One tools/call; never retries or resends on session expiry."""
        if self._handshake and not self._initialized:
            failure = self._initialize(timeout)
            if failure is not None:
                return failure
        request_id = self._take_id()
        body = {'jsonrpc': '2.0', 'id': request_id, 'method': 'tools/call',
                'params': {'name': tool, 'arguments': arguments}}
        status, _, text, transport_error = post_jsonrpc(ENDPOINT, body, self._headers(), timeout)
        credentials = (self._secret, self._session_id)
        redacted = None if text is None else redact(text, *credentials)
        if transport_error is not None:
            return CallResult(status, None, None, redacted, {}, True, transport_error)
        if not (isinstance(status, int) and 200 <= status < 300):
            decoded, error_code, reason = classify_http_failure(status, redacted, request_id)
            return CallResult(status, None, decoded, None if decoded is not None else redacted,
                              extract_billing(None, decoded), True, error_code, reason)
        envelope, decode_error = decode_response(redacted, request_id)
        if decode_error is not None:
            plain = parse_plain(redacted)
            if plain is not None and plain.get('error') is not None:
                return CallResult(status, None, plain, None, extract_billing(plain, None), True,
                                  ERROR_UNEXPECTED, error_reason(plain, 'BUSINESS_ERROR'))
            return CallResult(status, None, None, redacted, {}, True, decode_error)
        if envelope.get('error') is not None:
            return CallResult(status, None, envelope, None, extract_billing(None, envelope), True,
                              ERROR_UNEXPECTED, error_reason(envelope, 'RPC_ERROR'))
        result = envelope.get('result')
        if not isinstance(result, dict):
            return CallResult(status, None, envelope, None, extract_billing(None, envelope), True,
                              ERROR_AMBIGUOUS)
        data = extract_data(result)
        billing = extract_billing(data, envelope)
        if result.get('isError') is True:
            return CallResult(status, None, envelope, None, billing, True, ERROR_UNEXPECTED,
                              error_reason(data, 'IS_ERROR'))
        if data is None:
            return CallResult(status, None, envelope, None, billing, True, ERROR_AMBIGUOUS)
        if isinstance(data, dict) and data.get('error') is not None:
            return CallResult(status, None, envelope, None, billing, True, ERROR_UNEXPECTED,
                              error_reason(data, 'BUSINESS_ERROR'))
        return CallResult(status, data, envelope, None, billing, True, None)


def format_quantity(value):
    quantized = Decimal(value).quantize(Decimal('0.0001'), rounding=ROUND_HALF_UP)
    return format(quantized.normalize(), 'f')


def is_explicit_empty(data):
    if isinstance(data, list):
        return not data
    if isinstance(data, dict):
        for key in ('items', 'series', 'rows', 'list'):
            value = data.get(key)
            if isinstance(value, (list, dict)) and not value:
                return True
    return False


def charge(result, tool):
    """(unit, quantity or None, charge_state) for ops.usage_ledger: reported chargedUnits wins as
    confirmed (including zero); estimated only for the three migrated tools' documented outcomes;
    ambiguous sent attempts stay unknown/NULL; proven unsent attempts are notCharged/0."""
    reported = result.billing.get('chargedUnits') if isinstance(result.billing, dict) else None
    if isinstance(reported, (int, Decimal)) and not isinstance(reported, bool):
        return UNIT, format_quantity(reported), 'confirmed'
    if not result.sent:
        return UNIT, '0', 'notCharged'
    if tool in MIGRATED_TOOLS:
        if result.error_code is None:
            return UNIT, ('0' if is_explicit_empty(result.data) else '1'), 'estimated'
        if result.error_code == ERROR_UNEXPECTED and result.reason == 'INVALID_ARGUMENT':
            return UNIT, '0', 'estimated'
    return UNIT, None, 'unknown'
