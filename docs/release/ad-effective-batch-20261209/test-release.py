"""Offline regression checks. Uses local fixtures and stubs only."""
import io
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

BASE = Path(__file__).resolve().parent
G = {'__name__': 'offline_checks'}
for file in ('checks.py', 's0-completed.py', 'stages.py'):
    source = (BASE/file).read_text('utf-8').split("result={'stage':")[0]
    exec(compile(source, file, 'exec'), G)
FOOTER = '## Completed ✅... 2026-12-10 00:32:24  took 24 seconds'
RAW = '{"status":"published"}\n'*14 + FOOTER + '\n \n'
PROJECT = '{"status":"projection_complete","failed":0}\n'


class ReleaseChecks(unittest.TestCase):
    def test_terminal_line(self):
        evidence = lambda s: G['writer_log_evidence'](io.StringIO(s))
        self.assertEqual(evidence(RAW), {'end_markers':1,'projection_complete':0,'errors':0})
        for prose in ['completed', 'run '+FOOTER, FOOTER+' pending', FOOTER+'\nmore output', FOOTER.replace('...', ' now'), FOOTER.replace('✅','❌')]:
            with self.subTest(prose=prose): self.assertEqual(evidence(prose)['end_markers'],0)
        for signal in ['Traceback (most recent call last)', '{"status":"blocked"}', '{"failed":1}']:
            self.assertGreater(evidence(signal+'\n'+RAW)['errors'],0)

    def test_jobs_and_period_evidence(self):
        with tempfile.TemporaryDirectory() as fixture:
            root=Path(fixture); (root/'db').mkdir(); now=1796833973
            con=sqlite3.connect(root/'db/database.sqlite')
            try:
                con.executescript('CREATE TABLE RunningInstances(id,cron_id,status,exit_code,started_at,finished_at,log_path); CREATE TABLE Crontabs(id,command,schedule,isDisabled);')
                con.executemany('INSERT INTO Crontabs VALUES(?,?,?,0)',[(107,'yfn_project','*/1 * * * *'),(66,'yfn_raw','daily')])
                for i,job in enumerate([66,107,66,107,107,66],1):
                    rel=Path('yfn_raw' if job==66 else 'yfn_project')/f'{i}.log'
                    p=root/'log'/rel; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(RAW if job==66 else PROJECT,encoding='utf-8'); os.utime(p,(now-i,now-i))
                    con.execute('INSERT INTO RunningInstances VALUES(?,?,1,0,?,?,?)',(i,job,now-90,now-7+i,str(rel.as_posix())))
                con.execute("INSERT INTO RunningInstances VALUES(7,66,0,NULL,?,NULL,'busy.log')",(now-5,)); con.commit()
                r=G['sample'](root,now); r['publication_window']={'database':'yfn_data','read_only':'on'}
                self.assertEqual([x['instance_id'] for x in r['completed']],[6,5,4,3,2]); self.assertEqual(r['unfinished_instances'],1); self.assertEqual(G['problems'](r),[])
                G.update(LOG=root,P={'stage':'S1'},result={}); G['recent_logs']()
                stats={'published':14,'projected':1,'fact_rows':14,'failed':0}
                with patch.dict(G,db=lambda sql:json.dumps(stats)):
                    G['observations'](now-100,now,True); self.assertEqual(G['result']['observed']['logs']['raw_completed'],3)
                    con.execute('UPDATE RunningInstances SET status=3,exit_code=7 WHERE id=6'); con.commit()
                    with self.assertRaisesRegex(ValueError,'exit evidence'): G['observations'](now-100,now,True)
                failed=G['sample'](root,now); failed['publication_window']=r['publication_window']; self.assertIn('exit_code=7',' '.join(G['problems'](failed)))
                p=root/'log/yfn_raw/1.log'; p.write_text(FOOTER+' is pending',encoding='utf-8')
                with self.assertRaisesRegex(ValueError,'incomplete/failed'): G['recent_logs']()
            finally: con.close()

    def test_sql_gates(self):
        queries=json.loads((BASE/'query-text.json').read_text('utf-8')); product=(BASE/'product-evidence.sql').read_text('utf-8')
        plan=json.dumps([{'Execution Time':1,'Plan':{'Actual Rows':1,'Shared Hit Blocks':1,'Shared Read Blocks':0}}]); timeout=G['StatementTimeout']('statement_timeout')
        def measure(stage, lookup, explain):
            def stub(sql,seconds):
                value=lookup if sql.startswith('SELECT coalesce') else explain
                self.assertEqual(seconds,60 if stage=='S0' else (120 if sql.startswith('EXPLAIN') else 180))
                if isinstance(value,Exception): raise value
                return value
            G.update(result={},P={'stage':stage,'queries':queries,'product_query':product})
            with patch.dict(G,db=stub): G['timings'](stage=='S4',stage=='S4')
            return G['result']
        r=measure('S0',timeout,plan); self.assertTrue(r['asin_lookup']['censored']); self.assertNotIn('asin_campaign_ids',r); self.assertEqual(sum('ms' in m for m in r['sql_ms'].values()),5); self.assertIn('blocked',r['sql_ms']['asin_associated_campaigns'])
        for metric in [r['asin_lookup'], *measure('S0','["123"]',timeout)['sql_ms'].values()]:
            self.assertEqual(metric,{'censored':True,'timeout_ms':60000,'lower_bound_ms':60000,'reason':'statement_timeout'})
        for stage,lookup,explain,error in [('S0',RuntimeError('permission denied'),plan,RuntimeError),('S4',timeout,plan,type(timeout)),('S4','[]',plan,ValueError),('S4','["123"]',timeout,type(timeout)),('S4','["123"]',plan.replace('"Actual Rows": 1','"Actual Rows": 0'),ValueError)]:
            with self.subTest(stage=stage,lookup=lookup):
                with self.assertRaises(error): measure(stage,lookup,explain)
        with patch.object(G['subprocess'],'run',return_value=SimpleNamespace(returncode=1,stderr='ERROR:  canceling statement due to statement timeout')):
            with self.assertRaises(type(timeout)): G['db']('SELECT 1')


if __name__=='__main__':
    unittest.main()
