from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import traceback


def report_error(kind, error, tb):
    own = [e.lineno for e in traceback.extract_tb(tb) if e.filename == '<stdin>']
    print('QINGLONG_CHECK_' + kind.__name__.upper() + '_LINE_' + str(own[-1] if own else 0), file=sys.stderr)


sys.excepthook = report_error

now = datetime.now(timezone(timedelta(hours=8)))
root = Path('/opt/yfn-qinglong/data')
with sqlite3.connect(f'file:{root}/db/database.sqlite?mode=ro', uri=True) as db:
    db.execute('pragma query_only=ON')
    fields = {r[1] for r in db.execute('pragma table_info(Crontabs)')}
    display = [f for f in ('id', 'name', 'schedule', 'isDisabled', 'status', 'last_execution_time', 'last_execution_duration') if f in fields]
    rows = db.execute('SELECT '+','.join(display)+" FROM Crontabs WHERE command LIKE '%yfn_project%' OR command LIKE '%raw_range%' OR command LIKE '%yfn_raw%' OR command LIKE '%raw_plan%' ORDER BY id LIMIT 300").fetchall()
    if not rows:
        raise SystemExit('No matching Qinglong schedules; verify selectors')
    jobs = [dict(zip(display, r)) for r in rows]
    disabled = next((f for f in fields if f.lower().replace('_','') == 'isdisabled'), None)
    proj = db.execute('SELECT id,schedule,' + (disabled or 'NULL') + " FROM Crontabs WHERE command LIKE '%yfn_project%' LIMIT 20").fetchall()
    instance_fields = [r[1] for r in db.execute('pragma table_info(RunningInstances)')]
    print(json.dumps({'observed_shanghai':now.isoformat(timespec='seconds'), 'schedule_count':len(jobs), 'projection_id_schedule_disabled':proj, 'instance_fields':instance_fields}, ensure_ascii=False))
logdir = root / 'log'
recent = sorted((p for p in logdir.glob('*/*') if p.is_file() and ('project' in p.parent.name.lower() or 'yfn_raw' in p.parent.name.lower())), key=lambda p:p.stat().st_mtime, reverse=True)[:12]
for p in recent[:5]:
    with p.open(encoding='utf-8', errors='strict') as stream:
        evidence = writer_log_evidence(stream)
    print(json.dumps({'log_kind':'project' if 'project' in p.parent.name.lower() else 'raw', 'modified_shanghai':datetime.fromtimestamp(p.stat().st_mtime,now.tzinfo).isoformat(timespec='seconds'), **evidence}))
processes = subprocess.run(['docker','top','yfn-qinglong','-eo','pid,args'],capture_output=True,check=True,text=True).stdout.splitlines()[1:]
print(json.dumps({'active_writer_processes':sum(any(n in line for n in ('yfn_project.py','yfn_raw.py','raw_range.py')) for line in processes), 'recent_log_files_examined':min(len(recent),5)}))
pg = ['docker','exec','-i','-e','PGOPTIONS=-c statement_timeout=15000 -c default_transaction_read_only=on','yfn-postgres','psql','-XAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data']
sql = """WITH recent AS (SELECT finished_at AT TIME ZONE 'Asia/Shanghai' AS at_local FROM raw.collection_batch b JOIN raw.interface_catalog c USING(dataset) WHERE b.status='published' AND c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') AND b.finished_at >= now()-interval '7 days') SELECT current_database(), current_setting('transaction_read_only'), count(*), max(at_local), count(*) FILTER (WHERE at_local::time >= time '20:30' AND at_local::time < time '23:30') FROM recent;"""
r = subprocess.run(pg, input=sql, text=True, capture_output=True, timeout=25, check=False)
if r.returncode:
    raise SystemExit('Read-only publication check failed: '+str(r.returncode))
print('database|read_only|publications_7d|most_recent_shanghai|published_in_evening_window_7d')
print(r.stdout.strip())
