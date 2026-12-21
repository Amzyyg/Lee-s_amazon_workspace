"""Synthetic 121 collection and phase audit. No files written, database or API."""
import json
import sys
import unittest
from contextlib import contextmanager, nullcontext
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from raw_plan import PlanError, load_contracts, scope_key, validate_request

sql = SimpleNamespace(SQL=str, Identifier=lambda *names: '.'.join(names))
driver = SimpleNamespace(sql=sql, connect=None)
with patch.dict(sys.modules, {'psycopg': driver, 'psycopg.types.json': SimpleNamespace(Jsonb=dict),
                              'simplejson': SimpleNamespace(dumps=lambda obj, **kwargs: json.dumps(obj))}):
    import raw_collect as raw
    import phase_audit

CONTRACTS = load_contracts()
CONFIG = {'source_account': 'A', 'market_ids': ['1'], 'postgres': {}, 'erp': {}}
RUNTIME = {'config_path': 'synthetic.json', 'scope_confirmed': True, 'daily_only': True,
           'first_start': '2026-01-01', 'first_end': '2026-01-02', 'timezone': 'UTC'}


class Sources(unittest.TestCase):
    def collect(self, orders, pages, interface='121', runtime=RUNTIME, ready=True):
        spec = CONTRACTS[interface]
        parent = CONTRACTS[spec['dependency']['parent']]
        conn = MagicMock()
        held = {}
        link_lock = 'raw-endpoint-' + raw.endpoint_key('A', CONTRACTS['129']['endpoint']) + '.lock'
        captured = []

        @contextmanager
        def lock(path, shared=False, wait=False):
            held[path.name] = (shared, wait)
            yield
            del held[path.name]

        def execute(query, params=()):
            if 'schema_version' in query:
                return SimpleNamespace(fetchone=lambda: (3,))
            if 'pg_try_advisory_lock' in query:
                return SimpleNamespace(fetchone=lambda: (True,))
            self.assertEqual(params, (parent['dataset'], 'A'))
            if interface == '121':
                self.assertIn("NOT LIKE 'purchase-create-v1:", query)
                self.assertIn("NOT (b.scope ? 'creation_day')", query)
            return SimpleNamespace(fetchone=lambda: (1,) if ready else None)

        def select(query, params):
            self.assertEqual(interface, '121')
            if held:
                self.assertEqual(held[link_lock], (True, True))
            self.assertEqual(params[:2], ('api_129', 'A'))
            for fragment in ("p.payload->'data'", 'raw.api_129_relevancepoinfo_query',
                             'raw.current_batch', 'USING (batch_id,dataset,source_account,scope_key)',
                             'c.source_account=%s', "c.status='published'", "b.status='published'",
                             "c.scope_key LIKE 'current:", "NOT (b.scope ? 'creation_day')"):
                self.assertIn(fragment, query)
            phases = None
            if runtime.get('phase_id'):
                self.assertIn("b.scope->>'phase_id'=ANY(%s)", query)
                phases = params[2]
                self.assertEqual(phases, ['initial', 'reuse'])
            else:
                self.assertNotIn('phase_id', query)
            cursor.__iter__.return_value = [(p['data'],) for p in pages
                                            if p.get('account', 'A') == params[1]
                                            and p.get('scope', 'current:{}').startswith('current:')
                                            and 'creation_day' not in p and p.get('status', 'published') == 'published'
                                            and (phases is None or p.get('phase') in phases)]

        def capture(conn, api, spec, body, day, market, account, runtime):
            self.assertEqual(account, 'A')
            if interface == '121':
                self.assertNotIn(link_lock, held)
            validate_request(spec, body)
            captured.append(body)

        conn.execute.side_effect = execute
        cursor = conn.cursor.return_value.__enter__.return_value
        cursor.execute.side_effect = select
        receipt = {'completed_on': datetime.now(timezone.utc).date().isoformat(),
                   'phase_id': runtime.get('phase_id')}
        with (patch.object(raw, 'load_contracts', return_value=CONTRACTS),
              patch.object(raw, 'ZoneInfo', return_value=timezone.utc),
              patch.object(raw.os, 'umask'), patch.object(raw, 'RawApi'),
              patch.object(raw, 'file_lock', lock), patch.object(raw, 'capture', capture),
              patch.object(raw, 'postgres_tunnel', return_value=nullcontext()),
              patch.object(driver, 'connect', return_value=nullcontext(conn)),
              patch.object(Path, 'mkdir'), patch.object(Path, 'write_text'),
              patch.object(Path, 'exists', lambda p: p.name.startswith('raw-' + parent['id'] + '.')),
              patch.object(Path, 'read_text', side_effect=[json.dumps(CONFIG), json.dumps(receipt)]),
              patch.object(raw, 'parent_records', return_value=orders) as source):
            raw.run(interface, 'daily', runtime)
            self.assertFalse(held)
            expected = list(phase_audit.expected_requests(conn, spec, CONTRACTS, runtime, CONFIG))
            source.assert_called_with(conn, parent, 'A')
            self.assertEqual(expected, [scope_key(spec, body, None)[1] for body in captured])
            self.assertEqual(len(expected), len(set(expected)))
            if interface != '121':
                conn.cursor.assert_not_called()
        return captured

    def test_orders_only(self):
        self.assertEqual(self.collect([{'code': 'PO1'}], []), [{'poCode': 'PO1'}])

    def test_links_only(self):
        data = [None, {}, {'poCode': None}, {'poCode': 7}, {'poCode': []}, {'poCode': '  '},
                {'nested': {'poCode': 'ignore'}}, {'poCode': ' PO2 ', 'quantity': 900}]
        self.assertEqual(self.collect([], [{'data': data}]), [{'poCode': 'PO2'}])

    def test_union(self):
        pages = [{'data': [{'poCode': 'PO1'}, {'poCode': ' PO2 '}]}, {'data': [{'poCode': 'PO2'}]}]
        self.assertEqual(self.collect([{'code': ' PO1'}, {'code': 'PO1'}], pages),
                         [{'poCode': 'PO1'}, {'poCode': 'PO2'}])

    def test_isolation(self):
        pages = [dict(data=[{'poCode': 'ignore'}], **meta) for meta in
                 [{'account': 'B'}, {'status': 'failed'}, {'scope': 'purchase-create-v1:current:{}'},
                  {'creation_day': '2026-01-01'}]]
        self.assertEqual(self.collect([], pages), [])
        with self.assertRaisesRegex(PlanError, 'PARENT_NOT_COLLECTED'):
            self.collect([], [{'data': [{'poCode': 'PO2'}]}], ready=False)

    def test_phase(self):
        pages = [{'phase': phase, 'data': [{'poCode': phase}]} for phase in ('initial', 'reuse', 'other')]
        runtime = dict(RUNTIME, phase_id='initial', reuse_phases=['reuse'], daily_only=False)
        self.assertEqual(self.collect([], pages, runtime=runtime), [{'poCode': 'initial'}, {'poCode': 'reuse'}])

    def test_other_details(self):
        for interface in ('119', '129'):
            self.assertEqual(self.collect([{'code': ' PLAN '}], [], interface), [{'code': ' PLAN '}])


if __name__ == '__main__':
    unittest.main()
