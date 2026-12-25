import json
import socket
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from agent_mcp import Broker, remove_socket, request_length
from agent_mcp_store import Store


PRIMARY = 'sellersprite'
SECOND = 'xydc'
SECRET = 'test-secret-"α&'
SESSION = 'test-session-α'


class Fixture:
    def __init__(self):
        self.keys = [('first', SECRET, 1)]
        self.posts = []

    def active(self, provider):
        return list(self.keys)

    def reject(self, key_id, secret):
        self.keys = [item for item in self.keys if item[0] != key_id]

    def send(self, endpoint, headers, body):
        self.posts.append((endpoint, headers, body))
        method = body['method']
        if method == 'initialize':
            result = {'protocolVersion': '2025-06-18'}
        elif method == 'notifications/initialized':
            return 202, None, ''
        elif method == 'tools/list':
            result = {'tools': [{'name': 'asin_list'}, {'name': 'capture'}, {'name': SECRET}]}
        else:
            data = {'items': [{'echo': SECRET + SESSION}], 'cost_credits': 2}
            result = {'content': [{'type': 'text', 'text': json.dumps(data)}],
                      'billing': {'chargedUnits': 1, 'remainingUnits': 10, 'requestId': SESSION}}
        return 200, SESSION, json.dumps({'jsonrpc': '2.0', 'id': body['id'], 'result': result})


class BrokerTests(unittest.TestCase):
    def test_request_length(self):
        for value, error in ((None, TypeError), ('-1', ValueError), ('262145', ValueError)):
            with self.subTest(value=value), self.assertRaises(error):
                request_length(value)
        self.assertEqual(request_length('262144'), 262144)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'broker.sqlite'
        self.fixture = Fixture()
        self.broker = Broker(Store(self.path), self.fixture, self.fixture.send)
        self.policy = dict(providerId=PRIMARY, enabled=True, revision=0, agents=['category'],
                           tools=['asin_list'], maxBillableCalls=2)
        self.step = dict(stepId='page', providerId=PRIMARY, policyRevision=1, tool='asin_list', calls=2)
        self.run = dict(runId='run', entry='category', planId='plan', revision=1, steps=[self.step])
        self.request = dict(runId='run', providerId=PRIMARY, stepId='page', tool='asin_list',
                            arguments={'marketplace': 'UK', 'page': {'size': 100, 'page': 0}})

    def start(self):
        self.assertEqual(self.broker.handle('/save', self.policy)[0], 200)
        self.assertEqual(self.broker.handle('/begin', self.run), (200, {'runId': 'run'}))

    def usage(self):
        return self.broker.handle('/status', {})[1]['mcps'][0]['usage']

    def test_broker(self):
        for service in self.broker.handle('/status', {})[1]['mcps']:
            self.assertFalse(service['enabled'])
            self.assertEqual((service['agents'], service['tools'], service['maxBillableCalls']), ([], [], 0))
        self.assertEqual(self.broker.handle('/begin', self.run)[0], 403)
        self.assertEqual(self.broker.handle('/call', self.request)[0], 403)
        for value in (False, 1, 'true'):
            self.assertEqual(self.broker.handle('/probe', dict(providerId=PRIMARY, confirmPossibleCharge=value))[0], 403)
        self.assertEqual(self.fixture.posts, [])
        status, result = self.broker.handle('/probe', dict(providerId=PRIMARY, confirmPossibleCharge=True))
        self.assertEqual((status, result), (200, dict(status='ok', tools=['asin_list'], billingKnown=False)))
        self.assertEqual([p[2]['method'] for p in self.fixture.posts],
                         ['initialize', 'notifications/initialized', 'tools/list'])
        self.assertEqual(self.broker.handle('/status', {})[1]['mcps'][0]['keyState'], 'verified')
        self.assertEqual(self.usage()['monthCalls'], 0)

    def test_policy_and_manifest(self):
        for limit in (True, 1.5, -1, 101):
            self.assertEqual(self.broker.handle('/save', dict(self.policy, maxBillableCalls=limit))[0], 400)
        self.assertEqual(self.broker.handle('/save', dict(self.policy, tools=['capture']))[0], 403)
        self.start()
        self.assertEqual(self.broker.handle('/save', self.policy)[0], 409)
        self.assertEqual(self.broker.handle('/begin', dict(self.run, entry='product'))[0], 403)
        self.assertEqual(self.broker.handle('/begin', dict(self.run, planId='new'))[0], 409)
        self.assertEqual(self.broker.handle('/call', dict(self.request, tool='asin_detail'))[0], 409)
        self.assertEqual(self.broker.handle('/save', dict(self.policy, revision=1, enabled=False))[0], 200)
        self.assertEqual(self.broker.handle('/call', self.request)[0], 403)
        self.assertEqual(self.fixture.posts, [])

    def test_receipt_redaction_and_reuse(self):
        self.start()
        status, first = self.broker.handle('/call', self.request)
        self.assertEqual(status, 200)
        self.assertEqual(first['receipt']['chargedUnits'], 1)
        self.assertEqual((first['used'], first['reused']), (1, False))
        self.assertEqual(self.fixture.posts[0][1]['secret-key'], SECRET)
        self.assertEqual(self.fixture.posts[-1][1]['Mcp-Session-Id'], SESSION)
        self.assertNotIn(SECRET, self.fixture.posts[0][0])
        self.request['arguments'] = {'page': {'page': 0, 'size': 100}, 'marketplace': 'UK'}
        self.fixture.keys.clear()
        restarted = Broker(Store(self.path), self.fixture, self.fixture.send)
        self.assertEqual(restarted.handle('/call', self.request), (200, dict(first, reused=True)))
        self.assertEqual(len(self.fixture.posts), 3)
        self.assertEqual(self.usage(), {'monthCalls': 1, 'monthUncertain': 0})
        for token in ('test-secret', 'test-session'):
            self.assertNotIn(token, json.dumps(first))
            self.assertNotIn(token.encode(), self.path.read_bytes())

    def test_rotation(self):
        self.policy.update(providerId=SECOND, tools=['get_keyword_info'])
        self.step.update(providerId=SECOND, tool='get_keyword_info')
        self.request.update(providerId=SECOND, tool='get_keyword_info', arguments={'keywords': ['term']})
        self.fixture.keys.append(('next', 'replacement-secret', 2))
        self.start()

        def reject_first(endpoint, headers, body):
            if headers['Authorization'] == 'Bearer ' + SECRET:
                return 401, None, ''
            self.assertEqual(headers['Authorization'], 'Bearer replacement-secret')
            self.assertNotIn('secret-key', headers)
            return self.fixture.send(endpoint, headers, body)

        self.broker.send = reject_first
        status, response = self.broker.handle('/call', self.request)
        self.assertEqual(status, 200)
        self.assertEqual(response['receipt']['cost_credits'], 2)
        self.assertNotIn('test-secret', json.dumps(response))
        self.assertEqual(response['used'], 1)
        self.assertEqual(len(self.fixture.keys), 1)

    def test_release_before_dispatch_and_rejection(self):
        self.policy['maxBillableCalls'] = self.step['calls'] = 1
        self.start()
        for stage in ('initialize', 'notifications/initialized', 'tools/call'):
            def fail(endpoint, headers, body):
                if body['method'] == stage:
                    if stage == 'tools/call':
                        return 403, None, ''
                    raise TimeoutError()
                return self.fixture.send(endpoint, headers, body)

            self.broker.send = fail
            self.assertEqual(self.broker.handle('/call', self.request)[0], 503)
            self.assertEqual(self.usage(), {'monthCalls': 0, 'monthUncertain': 0})
        self.fixture.keys.append(('new', SECRET, 2))
        self.broker.send = self.fixture.send
        self.assertEqual(self.broker.handle('/call', self.request)[1]['used'], 1)
        self.assertEqual(self.usage()['monthCalls'], 1)

    def test_known_errors_and_empty(self):
        self.policy['maxBillableCalls'] = self.step['calls'] = 3
        self.start()
        responses = [
            {'error': {'code': 'INVALID_INPUT', 'message': SECRET}},
            {'result': {'isError': True, 'structuredContent': {'error': {'code': SECRET}}}},
            {'result': {'content': []}},
        ]

        def send(endpoint, headers, body):
            if body['method'] == 'tools/call':
                return 200, SESSION, json.dumps(dict(responses.pop(0), id=body['id']))
            return self.fixture.send(endpoint, headers, body)

        self.broker.send = send
        for page, reason in enumerate(('INVALID_INPUT', 'IS_ERROR')):
            self.request['arguments'] = {'page': {'page': page}}
            for _ in range(2):
                self.assertEqual(self.broker.handle('/call', self.request),
                                 (502, {'error': {'code': 'toolFailed', 'message': reason}}))
        self.assertEqual(self.usage(), {'monthCalls': 2, 'monthUncertain': 0})
        self.request['arguments'] = {'page': {'page': 2}}
        self.assertEqual(self.broker.handle('/call', self.request)[1]['data'], [])
        self.assertNotIn(b'test-secret', self.path.read_bytes())

    @unittest.skipUnless(hasattr(socket, 'AF_UNIX'), 'Unix sockets unavailable')
    def test_leftover_socket(self):
        path = self.path.with_suffix('.sock')
        with socket.socket(socket.AF_UNIX) as sock:
            sock.bind(str(path))
        remove_socket(path)
        self.assertFalse(path.exists())
        remove_socket(self.path)
        self.assertTrue(self.path.is_file())

    def test_interruption(self):
        self.start()
        self.fixture.keys.append(('next', 'other', 2))
        for i, failure in enumerate((TimeoutError, ConnectionResetError)):
            self.request['arguments'] = {'page': {'page': i}}

            def drop(endpoint, headers, body):
                if body['method'] == 'tools/call':
                    raise failure(SECRET + SESSION)
                return self.fixture.send(endpoint, headers, body)

            self.broker.send = drop
            status, result = self.broker.handle('/call', self.request)
            self.assertEqual((status, result['error']['code']), (409, 'outcomeUnknown'))
            self.assertNotIn(SECRET, str(result))
            self.assertNotIn(SESSION, str(result))
            restarted = Broker(Store(self.path), self.fixture, self.fixture.send)
            self.assertEqual(restarted.handle('/call', self.request), (status, result))
        self.assertEqual(len(self.fixture.posts), 4)
        self.assertEqual(self.usage(), {'monthCalls': 2, 'monthUncertain': 2})

    def test_restart_after_reservation(self):
        self.start()
        self.broker.store.reserve(self.request, 'first', 1, False, None)
        restarted = Broker(Store(self.path), self.fixture, self.fixture.send)
        self.assertEqual(restarted.handle('/call', self.request)[1]['error']['code'], 'outcomeUnknown')
        self.assertEqual(self.fixture.posts, [])
        self.assertEqual(self.usage(), {'monthCalls': 1, 'monthUncertain': 1})

    def test_concurrent_limits(self):
        for configured, confirmed in ((2, 4), (4, 2)):
            with self.subTest(configured=configured):
                self.policy.update(maxBillableCalls=configured, revision=0 if configured == 2 else 1)
                self.step.update(calls=confirmed, policyRevision=self.policy['revision'] + 1)
                self.run['runId'] = str(configured)
                self.assertEqual(self.broker.handle('/save', self.policy)[0], 200)
                self.assertEqual(self.broker.handle('/begin', self.run)[0], 200)
                start = Barrier(8)

                def call(index):
                    start.wait()
                    request = dict(self.request, runId=str(configured), arguments={'page': {'page': index}})
                    return self.broker.handle('/call', request)[0]

                with ThreadPoolExecutor(max_workers=8) as pool:
                    self.assertEqual(sorted(pool.map(call, range(8))), [200] * 2 + [422] * 6)
        self.assertEqual(sum(body['method'] == 'tools/call' for _, _, body in self.fixture.posts), 4)

    def test_month(self):
        self.start()
        with patch('agent_mcp_store.timestamp', return_value='2026-12-31T23:59:59+08:00'):
            self.broker.store.reserve(self.request, 'first', 1, False, None)
            self.assertEqual(self.usage()['monthUncertain'], 1)
        with patch('agent_mcp_store.timestamp', return_value='2027-01-01T00:00:00+08:00'):
            self.assertEqual(self.usage(), {'monthCalls': 0, 'monthUncertain': 0})
