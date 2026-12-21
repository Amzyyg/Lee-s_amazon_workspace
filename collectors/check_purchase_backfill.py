"""Synthetic purchase history checks. No files written, credentials, DB or upstream."""
import io
import json
import sys
import unittest
from contextlib import contextmanager, redirect_stdout
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import purchase_backfill as history
from raw_plan import PlanError, base_requests, get, load_contracts, scope_key

DAY = history.FIRST
ACCOUNT = 'synthetic'
ORDER = {'code': 'PO-A', 'id': 1, 'createdAt': DAY.isoformat() + ' 12:45:00'}
MATCH = {'interface': '122', 'source_account': ACCOUNT, 'row': ORDER}
PROOF = {'validated': True, 'source_account': ACCOUNT, 'created_day': DAY.isoformat(),
         'creation_field': 'createdAt', 'code': 'PO-A', 'id': 1,
         'code_match': dict(MATCH, query_type='exact_code', criteria={'codeList': ['PO-A']}),
         'date_match': dict(MATCH, query_type='creation_day',
                            criteria={'createStartDate': f'{DAY} 00:00:00', 'createEndDate': f'{DAY} 23:59:59'})}


class Pages:
    def __init__(self, store):
        self.store = store
        self.calls = []
        self.documents = {}
        self.orders = [ORDER, dict(ORDER, id=2, code='PO-B')]
        self.fail = None
        self.transform = lambda interface, body, data: data

    def page(self, spec, body):
        assert self.store.in_transaction
        keys = {history.endpoint_key(ACCOUNT, entry['endpoint']) for entry in self.store.specs.values()}
        assert self.store.advisory == {history.ADVISORY_PREFIX + key for key in keys}
        assert self.store.files == {'raw-endpoint-' + key + '.lock' for key in keys}
        interface = spec['id']
        self.calls.append((interface, body))
        if self.fail == (interface, body.get('code')) or self.fail == (interface, None):
            raise PlanError('INTERRUPTED')
        if interface in history.CREATED:
            page = get(body, spec['page_field'])
            day = body[history.CREATED[interface][0]][:10]
            rows = self.orders if interface == '122' else [
                dict(ORDER, id=3 if interface == '120' else 4, code='PLAN' if interface == '120' else 'LOT')]
            if day != DAY.isoformat():
                rows = [dict(row, id=row['id'] + 10, code=row['code'] + '-2', createdAt=f'{day} 12:45:00')
                        for row in rows]
            self.documents.update((row['code'], row['id']) for row in rows if 'id' in row and 'code' in row)
            data = {'rows': rows[page - 1:page], 'total': 2 if interface == '122' else 1, 'page': page}
        else:
            code = body.get('code', body.get('poCode'))
            parent_id = self.documents[code]
            item = {'id': 1, 'fid': parent_id, 'sku': 'SKU', 'product': 'SKU', 'code': code}
            if interface == '121':
                data = {'procureItemVos': [{'product': 'SKU'}],
                        'warehouseProcureItemVos': [{'procureItemVos': [item]}]}
            elif interface == '129':
                data = []
            else:
                field = {'119': 'planItemVoList', '115': 'lotnoItemVOList'}[interface]
                data = {'id': parent_id, 'code': code, field: [item]}
        return 200, {'code': 200, 'data': self.transform(interface, body, data)}


class Store:
    """Track committed day state, page writes and the existing endpoint locks."""
    def __init__(self, specs):
        self.specs = specs
        self.current, self.pages, self.metadata = {}, {}, {}
        self.advisory, self.files = set(), set()
        self.commits, self.attempted_pages = [], []
        self.in_transaction = False
        self.busy = None

    @contextmanager
    def transaction(self):
        assert len(self.advisory) == len(self.files) == 7 and not self.in_transaction
        saved = deepcopy((self.current, self.pages, self.metadata))
        self.in_transaction = True
        try:
            yield
        except Exception:
            self.current, self.pages, self.metadata = saved
            raise
        else:
            self.commits.append(set(self.current) - set(saved[0]))
        finally:
            self.in_transaction = False

    @contextmanager
    def lock(self, path):
        assert not self.in_transaction and path.name not in self.files
        self.files.add(path.name)
        try:
            yield
        finally:
            assert not self.in_transaction
            self.files.remove(path.name)

    def execute(self, query, params):
        result = None
        if 'pg_try_advisory_lock' in query:
            assert not self.in_transaction and params[0] not in self.advisory
            if params[0] == self.busy:
                return SimpleNamespace(fetchone=lambda: (False,))
            self.advisory.add(params[0])
            return SimpleNamespace(fetchone=lambda: (True,))
        if 'pg_advisory_unlock' in query:
            assert not self.in_transaction
            self.advisory.remove(params[0])
            return SimpleNamespace(fetchone=lambda: (True,))
        assert self.in_transaction
        if query.startswith('SELECT c.batch_id FROM raw.current_batch'):
            batch = self.current.get(params[:3])
            if batch and self.metadata[batch].get('day_atomic') and self.metadata[batch]['creation_day'] == params[3]:
                result = (batch,)
        elif query.startswith('INSERT INTO raw.collection_batch'):
            assert ',NULL,' in query and params[2].startswith('purchase-create-v1:') and params[-1]['day_atomic']
            batch = len(self.pages) + 1
            self.pages[batch] = []
            self.metadata[batch] = params[-1]
            result = (batch,)
        elif query.startswith('INSERT INTO raw.api_'):
            self.pages[params[0]].append((params[1], json.dumps(params[3])))
            self.attempted_pages.append((query.split()[2].split('(')[0], params[1]))
        elif query.startswith('SELECT page_no,payload::text'):
            return self.pages[params[0]]
        elif query.startswith('INSERT INTO raw.current_batch'):
            self.current[params[:3]] = params[3]
        else:
            assert query.startswith("UPDATE raw.collection_batch SET status='published'"), query
        return SimpleNamespace(fetchone=lambda: result)


class PurchaseChecks(unittest.TestCase):
    def setUp(self):
        self.specs = history.purchase_specs({})
        self.store = Store(self.specs)
        self.api = Pages(self.store)
        lock = patch.object(history, 'file_lock', self.store.lock)
        lock.start()
        self.addCleanup(lock.stop)
        modules = {
            'psycopg': SimpleNamespace(sql=SimpleNamespace(SQL=str, Identifier=lambda *names: '.'.join(names))),
            'simplejson': SimpleNamespace(loads=lambda text, use_decimal: json.loads(text)),
            'collect': SimpleNamespace(NoRedirect=None, dumps=json.dumps, jsonb=lambda x: x,
                                       redact=lambda x: (x, [])),
            'tunnel': SimpleNamespace(postgres_tunnel=None),
        }
        mocks = patch.dict(sys.modules, modules)
        mocks.start()
        self.addCleanup(mocks.stop)

    def window(self, end=DAY, proof=PROOF):
        units = history.plan(DAY, end, self.specs, {}, [])
        history.process_window(self.store, self.api, Path('synthetic'), units, self.specs, {}, [], proof, ACCOUNT)

    def test_bounds_and_dry_default(self):
        self.assertEqual(len(history.plan(DAY, history.LAST, self.specs, {}, [])), 184 * 3)
        for start, end in [(DAY - timedelta(days=1), DAY), (DAY, history.LAST + timedelta(days=1)),
                           (history.LAST, DAY)]:
            with self.assertRaisesRegex(PlanError, 'INVALID_PURCHASE_WINDOW'):
                history.plan(start, end, self.specs, {}, [])
        args = ['--start', '2026-12-15', '--end', '2026-12-15']
        with patch.object(history, 'read_runtime', side_effect=AssertionError), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(history.main(args), 0)
            self.assertEqual(json.loads(out.getvalue())['list_scopes'], 3)
            self.assertEqual(history.main(args + ['--live']), 1)

    def test_filters_and_keys(self):
        daily = load_contracts()
        orders, plans, lots = history.plan(DAY, DAY, self.specs, {}, [])
        self.assertEqual(orders.first_page, {'pageInfo': {'page': 1, 'pagesize': 100},
                                             'createStartDate': '2026-06-15 00:00:00',
                                             'createEndDate': '2026-06-15 23:59:59'})
        self.assertEqual(plans.body, {'createdStartDate': '2026-06-15', 'createdEndDate': '2026-06-15'})
        self.assertEqual(lots.body, {'beginCreatedAt': '2026-06-15', 'endCreatedAt': '2026-06-15'})
        for unit in (orders, plans, lots):
            spec = daily[unit.spec['id']]
            body, _ = next(base_requests(spec, {}, [], DAY))
            base, key = scope_key(spec, body, DAY)
            self.assertEqual(unit.scope_base, base)
            self.assertNotEqual(unit.scope, key)
            self.assertTrue(set(spec['date_fields']).isdisjoint(unit.first_page))
        child, = history.details(orders, [ORDER], self.specs, {})
        self.assertNotEqual(child.scope, scope_key(child.spec, child.body, None)[1])
        for interface, spec in self.specs.items():
            for key in ('endpoint', 'method', 'encoding', 'interval_seconds', 'dependency'):
                self.assertEqual(spec[key], daily[interface][key])

    def test_pagination_and_document_mapping(self):
        self.window()
        self.assertEqual([body['pageInfo']['page'] for i, body in self.api.calls if i == '122'], [1, 2])
        self.assertEqual([(i, body) for i, body in self.api.calls if i not in history.CREATED], [
            ('121', {'poCode': 'PO-A'}), ('121', {'poCode': 'PO-B'}),
            ('119', {'code': 'PLAN'}), ('129', {'code': 'PLAN'}), ('115', {'code': 'LOT'})])
        self.assertEqual(len(self.store.current), 8)
        self.assertEqual([len(commit) for commit in self.store.commits], [8])
        before = list(self.api.calls)
        self.window()
        self.assertEqual(self.api.calls, before)

    def test_partial_pages_and_publication_checks(self):
        self.api.orders = [ORDER]
        with self.assertRaisesRegex(PlanError, 'PAGINATION_INCOMPLETE'):
            self.window()
        self.api.orders.append(ORDER)
        with self.assertRaisesRegex(PlanError, 'SOURCE_ENTITY_KEY_DUPLICATE'):
            self.window()
        self.assertFalse(self.store.current)
        self.assertFalse(self.store.pages)
        self.api.orders[1] = dict(ORDER, id=2)
        with self.assertRaisesRegex(PlanError, 'SOURCE_ENTITY_KEY_DUPLICATE'):
            self.window()
        self.api.orders[1] = dict(ORDER, code='PO-B', id=None)
        with self.assertRaisesRegex(PlanError, 'SOURCE_ENTITY_KEY_MISSING'):
            self.window()
        self.api.orders[1] = dict(ORDER, code=' ')
        with self.assertRaisesRegex(PlanError, 'SOURCE_ENTITY_KEY_MISSING'):
            self.window()
        self.api.orders[1] = dict(ORDER, id=2, code='PO-B')
        self.window()
        self.assertEqual(len(self.store.current), 8)

    def test_resume_and_require_complete_pilot(self):
        wider = DAY + timedelta(days=1)
        with self.assertRaisesRegex(PlanError, 'COMPLETE_PILOT_REQUIRED'):
            self.window(wider)
        self.assertFalse(self.api.calls)
        self.api.fail = ('129', 'PLAN')
        with self.assertRaisesRegex(PlanError, 'INTERRUPTED'):
            self.window()
        self.assertFalse(self.store.current)
        before = list(self.api.calls)
        with self.assertRaisesRegex(PlanError, 'COMPLETE_PILOT_REQUIRED'):
            self.window(wider)
        self.assertEqual(self.api.calls, before)
        self.api.fail = None
        self.window()
        self.assertEqual([i for i, _ in self.api.calls[len(before):]],
                         ['122', '122', '121', '121', '120', '119', '129', '116', '115'])
        pilot = dict(self.store.current)
        self.api.fail = ('115', 'LOT-2')
        with self.assertRaisesRegex(PlanError, 'INTERRUPTED'):
            self.window(wider)
        self.assertEqual(self.store.current, pilot)
        self.assertEqual(len(self.store.pages), 8)
        self.api.fail = None
        before = len(self.api.calls)
        self.window(wider)
        self.assertEqual([i for i, _ in self.api.calls[before:]],
                         ['122', '122', '121', '121', '120', '119', '129', '116', '115'])
        self.assertEqual(len(self.store.current), 16)

    def test_sample_proof_and_actual_pilot(self):
        for change in [{'validated': False}, {'source_account': 'other'}, {'code': 'OTHER'},
                       {'date_match': dict(PROOF['date_match'], row=dict(ORDER, id=4))},
                       {'date_match': PROOF['code_match']},
                       {'date_match': dict(PROOF['date_match'], criteria={'beginUpdateTime': f'{DAY} 00:00:00'})},
                       {'code_match': dict(PROOF['code_match'], criteria={'codeList': ['PO-A', 'PO-B']})},
                       {'code_match': dict(PROOF['code_match'], source_account='other')},
                       {'code_match': dict(PROOF['code_match'], interface='120')},
                       {'creation_field': 'updateTime'}, {'id': None}, {'created_day': '2026-06-16'},
                       {'created_day': '2026-06-14'}]:
            with self.assertRaises(PlanError):
                self.window(proof={**PROOF, **change})
        self.assertFalse(self.store.pages)
        self.assertFalse(self.api.calls)
        self.api.orders[0] = dict(ORDER, createdAt=f'{DAY} 00:00:00')
        with self.assertRaisesRegex(PlanError, 'PILOT_SAMPLE_MISSING'):
            self.window()
        self.assertFalse(self.store.current)

    def test_validate_final_page_and_every_creation_row_before_storage(self):
        for interface, page in [('122', 2), ('120', 1), ('116', 1)]:
            for change, error in [
                    ({'page': page + 1}, 'PAGE_MISMATCH'), ({'page': True}, 'PAGE_MISMATCH'),
                    ({'page': None}, 'PAGE_MISMATCH'), ({'rows': [dict(ORDER, createdAt='2026-06-14 08:00:00')]},
                                                       'CREATION_DAY_MISMATCH'),
                    ({'rows': [dict(ORDER, createdAt='2026-06-16 08:00:00')]}, 'CREATION_DAY_MISMATCH'),
                    ({'rows': [{'id': 8, 'code': 'OTHER', 'updateTime': ORDER['createdAt']}]},
                     'CREATION_TIMESTAMP_INVALID'),
                    ({'rows': [dict(ORDER, createdAt='malformed')]}, 'CREATION_TIMESTAMP_INVALID')]:
                with self.subTest(interface=interface, change=change):
                    self.api.transform = lambda i, body, data: (
                        dict(data, **change) if i == interface and data['page'] == page else data)
                    self.store.attempted_pages.clear()
                    with self.assertRaisesRegex(PlanError, error):
                        self.window()
                    self.assertNotIn(('raw.' + self.specs[interface]['table'], page), self.store.attempted_pages)
                    self.assertFalse(self.store.pages)
        self.api.transform = lambda i, body, data: {'page': 0, 'rows': [], 'total': 0} if i == '116' else data
        with patch.dict(history.CREATION_FIELD, {i: 'createdAt' for i in ('122', '120')}, clear=True):
            with self.assertRaisesRegex(PlanError, 'CREATION_FIELD_UNVERIFIED_116'):
                self.window()
        self.assertFalse(self.store.pages)
        self.window()
        self.assertEqual(len(self.store.current), 7)

    def test_reject_malformed_or_mismatched_details(self):
        wrong_line = {'id': 1, 'product': 'SKU', 'fid': 99, 'code': 'PO-A'}
        duplicate_link = {'poCode': 'PO-A', 'sku': 'SKU'}
        for interface, reply, error in [
                ('121', {}, 'DETAIL_ITEMS_INVALID'),
                ('121', {'procureItemVos': [{'product': 'SKU'}]}, 'DETAIL_ITEMS_INVALID'),
                ('121', {'procureItemVos': [{'product': 'SKU'}],
                         'warehouseProcureItemVos': [{'procureItemVos': [wrong_line]}]}, 'DETAIL_PARENT_MISMATCH'),
                ('121', {'procureItemVos': [{'product': 'SKU'}],
                         'warehouseProcureItemVos': [{'procureItemVos': [dict(wrong_line, fid=1, code='OTHER')]}]},
                 'DETAIL_PARENT_MISMATCH'),
                ('121', {'procureItemVos': [{'product': 'OTHER'}],
                         'warehouseProcureItemVos': [{'procureItemVos': [dict(wrong_line, fid=1)]}]},
                 'DETAIL_ITEMS_MISMATCH'),
                ('119', {'id': 3, 'code': 'PLAN', 'planItemVoList': []}, 'DETAIL_ITEMS_INVALID'),
                ('119', {'id': 3, 'code': 'PLAN', 'planItemVoList': [1]}, 'DETAIL_ITEMS_INVALID'),
                ('115', {'id': 7, 'code': 'LOT'}, 'DETAIL_PARENT_MISMATCH'),
                ('115', {'id': 4, 'code': 'LOT', 'lotnoItemVOList': [dict(wrong_line, fid=4)] * 2},
                 'SOURCE_ENTITY_KEY_DUPLICATE'),
                ('129', None, 'RESPONSE_ARRAY_REQUIRED'),
                ('129', [{'poCode': 'PO-A'}], 'SOURCE_ENTITY_KEY_MISSING'),
                ('129', [duplicate_link] * 2, 'SOURCE_ENTITY_KEY_DUPLICATE')]:
            with self.subTest(interface=interface, reply=reply):
                self.api.transform = lambda i, body, data: reply if i == interface else data
                with self.assertRaisesRegex(PlanError, error):
                    self.window()
                self.assertFalse(self.store.current)
                self.assertFalse(self.store.pages)
        self.api.transform = lambda i, body, data: [duplicate_link] if i == '129' else data
        self.window()
        self.assertEqual(len(self.store.current), 8)

    def test_locks_and_independent_replay(self):
        daily = load_contracts()
        spec = daily['122']
        body, _ = next(base_requests(spec, {}, [], DAY))
        daily_key = spec['dataset'], ACCOUNT, scope_key(spec, body, DAY)[1]
        self.store.current[daily_key] = 999
        self.store.metadata[999] = {}
        self.store.busy = history.ADVISORY_PREFIX + history.endpoint_key(ACCOUNT, daily['129']['endpoint'])
        with self.assertRaisesRegex(PlanError, 'SAME_INTERFACE_RUNNING'):
            self.window()
        self.assertFalse(self.store.files or self.store.advisory or self.api.calls)
        self.store.busy = None
        self.window()
        self.assertEqual(self.store.current[daily_key], 999)
        self.store.current[daily_key] = 998
        before = list(self.api.calls)
        self.window()
        self.assertEqual(self.api.calls, before)
        self.assertEqual(self.store.current[daily_key], 998)
        child = next(key for key in self.store.current if key[0] == 'api_121')
        del self.store.current[child]
        with self.assertRaisesRegex(PlanError, 'COMPLETE_DAY_REQUIRED'):
            self.window()
        self.assertEqual(self.api.calls, before)

    def test_legacy_partial_publication_cannot_qualify_as_pilot(self):
        parent = history.plan(DAY, DAY, self.specs, {}, [])[0]
        key = parent.spec['dataset'], ACCOUNT, parent.scope
        self.store.current[key] = 1
        self.store.pages[1] = []
        self.store.metadata[1] = {'creation_day': DAY.isoformat()}
        with self.assertRaisesRegex(PlanError, 'COMPLETE_PILOT_REQUIRED'):
            self.window(DAY + timedelta(days=1))
        self.assertFalse(self.api.calls)
        self.window()
        self.assertNotEqual(self.store.current[key], 1)
        self.assertEqual(len(self.store.current), 8)


if __name__ == '__main__':
    unittest.main()
