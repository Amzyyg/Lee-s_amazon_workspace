"""Read-only S0 snapshot. Sample executions before evaluating their outcomes."""
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import time

SOURCES = """FROM RunningInstances i JOIN Crontabs c ON c.id=i.cron_id
WHERE (c.command LIKE '%yfn_project%' OR c.command LIKE '%yfn_raw%'
       OR c.command LIKE '%raw_range%' OR c.command LIKE '%raw_plan%')"""
FINISH = 'CASE WHEN i.finished_at>100000000000 THEN i.finished_at/1000.0 ELSE i.finished_at END'


def inspect_log(data, raw_path, project):
    root = (data / 'log').resolve(strict=True)
    if not isinstance(raw_path, str) or not raw_path:
        return {'problem': 'missing log_path'}
    candidates = {(base / raw_path).resolve() for base in (root, data)}
    matches = [p for p in candidates if p.is_relative_to(root) and p.is_file()]
    if len(matches) != 1:
        return {'problem': 'expected one existing file under data/log', 'matches': len(matches)}
    path = matches[0]
    with path.open(encoding='utf-8', errors='strict') as stream:
        evidence = writer_log_evidence(stream)
    marker = 'projection_complete' if project else 'end_markers'
    return {'file': str(path.relative_to(root)), **evidence,
            'healthy': evidence['errors'] == 0 and evidence[marker] > 0}


def sample(data, now):
    # Use one SQLite snapshot for the schedule, unfinished count, and ordered completions.
    with closing(sqlite3.connect((data/'db'/'database.sqlite').resolve().as_uri()+'?mode=ro', uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        schedule = db.execute("SELECT id,schedule,isDisabled FROM Crontabs WHERE command LIKE '%yfn_project%' ORDER BY id").fetchall()
        unfinished = db.execute('SELECT count(*) '+SOURCES+' AND i.finished_at IS NULL').fetchone()[0]
        # Check finish storage for recent starts. Older unrelated history is outside this observation.
        start = FINISH.replace('finished_at', 'started_at')
        malformed = db.execute('SELECT count(*) '+SOURCES+f" AND {start} BETWEEN ? AND ?"
                               " AND i.finished_at IS NOT NULL AND typeof(i.finished_at) != 'integer'",
                               (now-48*3600, now)).fetchone()[0]
        rows = db.execute(f"""SELECT i.id,i.cron_id,i.status,i.exit_code,{FINISH} AS finish,
            i.log_path,c.command LIKE '%yfn_project%' {SOURCES}
            AND {FINISH} BETWEEN ? AND ? ORDER BY finish DESC,i.id DESC LIMIT 5""", (now-48*3600,now)).fetchall()
    entries = []
    for instance, job, status, code, finish, path, project in rows:
        try:
            log = inspect_log(data, path, project)
        except (OSError, UnicodeError, ValueError, RuntimeError) as error:
            log = {'problem': 'log unreadable or path invalid', 'error_type': type(error).__name__}
        entries.append({'instance_id': instance, 'cron_id': job, 'finished_epoch': finish,
                        'status': status, 'exit_code': code, 'kind': 'project' if project else 'raw', 'log': log})
    return {'observed_epoch': now, 'window_hours': 48, 'projection_id_schedule_disabled': schedule,
            'unfinished_instances': unfinished, 'unsupported_finish_values': malformed, 'completed': entries}


def problems(report):
    errors = []
    if not any(job and cron == '*/1 * * * *' and disabled == 0
               for job, cron, disabled in report['projection_id_schedule_disabled']):
        errors.append('minute projector schedule not enabled')
    pg = report['publication_window']
    if pg['database'] != 'yfn_data' or pg['read_only'] != 'on':
        errors.append('unexpected publication database or read mode')
    if report['unsupported_finish_values']:
        errors.append('unsupported finish timestamps on recent instances')
    rows = report['completed']
    if len(rows) != 5:
        errors.append(f'expected five finished executions within 48h, found {len(rows)}')
    files = set()
    for row in rows:
        label = f"instance {row['instance_id']} cron {row['cron_id']}"
        if row['exit_code'] != 0:
            errors.append(f"{label}: exit_code={row['exit_code']}")
        log = row['log']
        if not log.get('healthy'):
            errors.append(f"{label}: {log.get('problem', 'unhealthy log; see marker/error counts')}")
        if 'file' in log:
            if log['file'] in files:
                errors.append(f'{label}: log shared with another sampled execution')
            files.add(log['file'])
    return errors

def main():
    report = sample(Path('/opt/yfn-qinglong/data'), time.time())
    processes = subprocess.check_output(['docker','top','yfn-qinglong','-eo','pid,args'], text=True).splitlines()[1:]
    report['active_writer_processes'] = sum(any(script in line for script in ('yfn_project.py','yfn_raw.py','raw_range.py')) for line in processes)
    # The runner supplies checks.py's db() and CODES. db() sets the session read-only.
    report['publication_window'] = json.loads(db(f"""WITH recent AS (
        SELECT finished_at AT TIME ZONE 'Asia/Shanghai' AS at_local FROM raw.collection_batch b
        JOIN raw.interface_catalog c USING(dataset) WHERE b.status='published' AND c.interface_code IN {CODES}
        AND b.finished_at >= now()-interval '7 days')
        SELECT json_build_object('database',current_database(),'read_only',current_setting('transaction_read_only'),
        'publications_7d',count(*),'most_recent_shanghai',max(at_local),'published_in_evening_window_7d',
        count(*) FILTER(WHERE at_local::time>=time '20:30' AND at_local::time<time '23:30')) FROM recent;""", seconds=15))
    report['problems'] = problems(report)
    print(json.dumps(report, ensure_ascii=True))


if __name__ == '__main__':
    main()
