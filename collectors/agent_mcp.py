"""Local research MCP broker. Startup JSON fields: socketPath, sqlitePath, postgres."""
import http.client
import json
import os
import socketserver
import stat
import sys
from http.server import BaseHTTPRequestHandler
from urllib.parse import quote, urlsplit

import sellersprite_v2 as rpc
from agent_mcp_store import BrokerError, Store, TOOLS
from market_traffic import mark_credential_invalid


class Credentials:
    def __init__(self, postgres):
        self.postgres = postgres

    def active(self, provider):
        import psycopg
        with psycopg.connect(**self.postgres) as conn:
            return conn.execute(
                "SELECT credential_id, secret, updated_at FROM ops.service_credential "
                "WHERE provider_id=%s AND state='active' AND removed_at IS NULL "
                "ORDER BY priority, created_at, credential_id", (provider,)).fetchall()

    def reject(self, key_id, secret):
        import psycopg
        with psycopg.connect(**self.postgres) as conn:
            mark_credential_invalid(conn, key_id, rpc.ERROR_CREDENTIAL_REJECTED, secret)


def post(endpoint, headers, body):
    # Single POST, including on redirects: credentials cannot follow a new location.
    url = urlsplit(endpoint)
    conn = http.client.HTTPSConnection(url.hostname, timeout=45)
    try:
        conn.request('POST', url.path, json.dumps(body).encode(), headers)
        response = conn.getresponse()
        return response.status, response.getheader(rpc.SESSION_HEADER), response.read().decode()
    finally:
        conn.close()


class Broker:
    def __init__(self, store, credentials, send=post):
        self.store = store
        self.credentials = credentials
        self.send = send

    def handle(self, route, body):
        try:
            if route == '/status':
                return 200, {'mcps': [self.status(p) for p in TOOLS]}
            if route == '/begin':
                return 200, self.store.begin(body)
            provider = body['providerId']
            if provider not in TOOLS:
                raise BrokerError('mcpDenied')
            if route == '/save':
                self.store.save(body)
                return 200, self.status(provider)
            if route == '/probe':
                return 200, self.probe(body)
            if route == '/call':
                return 200, self.call(body)
            raise BrokerError('invalidRequest')
        except BrokerError as error:
            return error.response()
        except (KeyError, TypeError, ValueError):
            return BrokerError('invalidRequest').response()
        except Exception:
            # Driver and transport exceptions may contain credentials.
            return BrokerError('mcpUnavailable').response()

    def status(self, provider):
        try:
            keys = self.credentials.active(provider)
        except Exception:
            keys = None
        return self.store.status(provider, keys)

    def probe(self, body):
        if body.get('confirmPossibleCharge') is not True:
            raise BrokerError('mcpDenied')
        return self.call({'providerId': body['providerId']}, probe=True)

    def call(self, body, probe=False):
        provider = body['providerId']
        previous = None
        keys = self.credentials.active(provider)
        for key_id, secret, updated in keys:
            attempt, cached = self.store.reserve(body, key_id, updated, probe, previous)
            if cached is not None:
                return cached
            try:
                result = self.exchange(provider, secret, body, probe, keys)
            except BrokerError as error:
                self.store.finish(attempt, error.code, error.reason)
                if error.code != 'credentialsMissing':
                    raise
                self.credentials.reject(key_id, secret)
                previous = attempt
            except Exception:
                self.store.finish(attempt, 'outcomeUnknown')
                raise BrokerError('outcomeUnknown') from None
            else:
                return self.store.finish(attempt, 'ok', result)
        if not probe and not keys:
            # A prior result remains reusable after credential removal.
            _, cached = self.store.reserve(body, None, None, False, None)
            return cached
        raise BrokerError('credentialsMissing')

    def exchange(self, provider, secret, body, probe, keys):
        headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
                   'User-Agent': 'research/1.0'}
        if provider == 'xydc':
            endpoint = 'https://mcp.xydc.com/mcp'
            headers['Authorization'] = 'Bearer ' + secret
            version = '2024-11-05'
        else:
            endpoint = rpc.ENDPOINT
            headers['secret-key'] = secret
            version = rpc.PROTOCOL_VERSION
        sensitive = [value for _, key, _ in keys for value in (key, quote(key, safe=''))]

        def request(message):
            status, session, raw = self.send(endpoint, dict(headers), message)
            if session:
                headers[rpc.SESSION_HEADER] = session
                sensitive.extend((session, quote(session, safe='')))
            if status in (401, 403):
                raise BrokerError('credentialsMissing')
            if 'id' not in message:
                if not 200 <= status < 300:
                    raise BrokerError('mcpUnavailable')
                return
            envelope, error = rpc.decode_response(raw, message['id'])
            if not error and envelope.get('error') is not None:
                reason = rpc.error_reason(envelope, 'RPC_ERROR')
                raise BrokerError('toolFailed', rpc.redact(reason, *sensitive))
            if error or not isinstance(envelope.get('result'), dict):
                raise BrokerError('outcomeUnknown')
            if envelope['result'].get('isError'):
                reason = rpc.error_reason(rpc.extract_data(envelope['result']), 'IS_ERROR')
                raise BrokerError('toolFailed', rpc.redact(reason, *sensitive))
            if not 200 <= status < 300:
                raise BrokerError('outcomeUnknown')
            return envelope

        try:
            init = request({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
                'protocolVersion': version, 'capabilities': {},
                'clientInfo': {'name': 'research', 'version': '1.0'}}})
            headers[rpc.PROTOCOL_HEADER] = init['result']['protocolVersion']
            request({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        except BrokerError as error:
            if error.code == 'credentialsMissing':
                raise
            raise BrokerError('mcpUnavailable') from None
        except Exception:
            raise BrokerError('mcpUnavailable') from None
        if probe:
            response = request({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'})
            names = {item['name'] for item in response['result']['tools']}
            return {'status': 'ok', 'tools': [t for t in TOOLS[provider] if t in names],
                    'billingKnown': False}

        response = request({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call',
                            'params': {'name': body['tool'], 'arguments': body['arguments']}})
        result = response['result']
        data = rpc.extract_data(result)
        if isinstance(data, dict) and data.get('error'):
            raise BrokerError('toolFailed', rpc.redact(rpc.error_reason(data, 'BUSINESS_ERROR'), *sensitive))
        if data is None and result.get('content') == []:
            data = []
        if data is None:
            raise BrokerError('outcomeUnknown')
        receipt = rpc.extract_billing(data, response)
        if provider == 'xydc' and isinstance(data, dict) and 'cost_credits' in data:
            receipt['cost_credits'] = data['cost_credits']
        # Decode text content before scrubbing nested echoes and escaped keys.
        encoded = json.dumps({'status': 'ok', 'data': data, 'receipt': receipt},
                             default=float, allow_nan=False)
        return json.loads(rpc.redact(encoded, *sensitive))


def remove_socket(path):
    if os.path.lexists(path) and stat.S_ISSOCK(os.lstat(path).st_mode):
        os.unlink(path)


def request_length(value):
    length = int(value)
    if not 0 <= length <= 262144:
        raise ValueError('Invalid request length')
    return length


def serve(config):
    os.umask(0o077)
    broker = Broker(Store(config['sqlitePath']), Credentials(config['postgres']))

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            # No request or exception logging on the credential boundary.
            return

        def do_POST(self):
            try:
                body = json.loads(self.rfile.read(request_length(self.headers['Content-Length'])))
            except (TypeError, ValueError):
                status, result = BrokerError('invalidRequest').response()
            else:
                status, result = broker.handle(self.path, body)
            payload = json.dumps(result).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    path = config['socketPath']
    remove_socket(path)
    with socketserver.ThreadingUnixStreamServer(path, Handler) as server:
        try:
            os.chmod(path, 0o660)
            server.serve_forever()
        finally:
            remove_socket(path)


if __name__ == '__main__':
    with open(sys.argv[1], encoding='utf-8-sig') as source:
        serve(json.load(source))
