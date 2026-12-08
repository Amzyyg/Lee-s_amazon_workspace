"""Read-only completeness gate for a frozen collection phase. No ERP requests or schedule changes."""
import json
from datetime import date
from pathlib import Path
import psycopg
from psycopg import sql

from raw_collect import parent_records
from raw_plan import PlanError, base_requests, dependency_requests, load_contracts, scope_key, windows
from tunnel import postgres_tunnel


def expected_requests(conn,spec,contracts,runtime,config):
    if spec['dependency']:
        seen=set()
        parent=contracts[spec['dependency']['parent']]
        for row in parent_records(conn,parent,config['source_account']):
            for body in dependency_requests(spec,row,runtime):
                key=scope_key(spec,body,None)[1]
                if key not in seen:
                    seen.add(key)
                    yield key
    else:
        # Use the frozen end + one day, never move the phase during this audit.
        end=date.fromisoformat(runtime['first_end'])
        for day in windows(spec,runtime,date.fromordinal(end.toordinal()+1),'initial'):
            for body,_ in base_requests(spec,runtime,config['market_ids'],day):
                yield scope_key(spec,body,day)[1]


def audit(conn,runtime,config):
    if not runtime.get('phase_id'):raise PlanError('FROZEN_PHASE_REQUIRED')
    contracts=load_contracts();results=[]
    state=Path(runtime['config_path']).parent/'collector-state'
    for code,spec in contracts.items():
        if code in ('009','028'):
            dataset='shops' if code=='009' else 'listings'
            rows=conn.execute('SELECT count(*) FROM core.published_batch WHERE dataset=%s AND source_account=%s',
                              (dataset,config['source_account'])).fetchone()[0]
            results.append({'interface':code,'status':'reused_existing' if rows else 'missing_existing','publishedBatches':rows})
            continue
        marker=state/('raw-'+code+'.initial-complete')
        receipt=json.loads(marker.read_text()) if marker.exists() else {}
        marker_ok=receipt.get('phase_id')==runtime['phase_id'] and receipt.get('start')==runtime['first_start'] and receipt.get('end')==runtime['first_end']
        reusable = spec['policy']=='S' or (spec['policy']=='L' and contracts[spec['dependency']['parent']]['policy']=='S')
        if reusable and receipt.get('phase_id') in runtime.get('reuse_phases',[]):
            marker_ok=True
        accepted = [runtime['phase_id']]
        if spec['policy'] in ('S', 'M', 'L'):
            accepted += runtime.get('reuse_phases', [])
        current=dict(conn.execute("SELECT p.scope_key,b.batch_id FROM raw.current_batch p JOIN raw.collection_batch b USING(batch_id) WHERE p.dataset=%s AND p.source_account=%s AND b.scope->>'phase_id'=ANY(%s) AND b.status='published'",
                                  (spec['dataset'],config['source_account'],accepted)).fetchall())
        expected=set(expected_requests(conn,spec,contracts,runtime,config))
        missing=expected-current.keys()
        batch_ids=list(current.values())
        invalid=0
        if batch_ids:
            statement=sql.SQL("SELECT count(*) FROM raw.collection_batch b LEFT JOIN (SELECT batch_id,count(*) pages,min(page_no) first_page,max(page_no) last_page,bool_and(http_status=200 AND response_code='200') response_ok FROM raw.{} WHERE batch_id=ANY(%s) GROUP BY batch_id) p USING(batch_id) WHERE b.batch_id=ANY(%s) AND (p.pages IS NULL OR p.pages<>b.page_count OR p.first_page<>1 OR p.last_page<>p.pages OR p.response_ok IS NOT TRUE)").format(sql.Identifier(spec['table']))
            invalid=conn.execute(statement,(batch_ids,batch_ids)).fetchone()[0]
        results.append({'interface':code,'expectedScopes':len(expected),'publishedScopes':len(current),
                        'missingScopes':len(missing),'invalidBatches':invalid,'completionMarkerMatches':marker_ok,
                        'status':'complete' if not missing and not invalid and marker_ok else 'incomplete'})
    return {'phase':runtime['phase_id'],'start':runtime['first_start'],'end':runtime['first_end'],'interfaces':results,
            'success':all(r['status'] in ('complete','reused_existing') for r in results),
            'runtimeTimezone':runtime['timezone'],'processTimezone':__import__('os').environ.get('TZ'),
            'limitations':['Verifies scope, pagination metadata and source success; not a guarantee of upstream historical availability or delayed finality.'],
            'erpRequests':0,'scheduleChanges':0}


def main():
    runtime=json.loads(Path(__file__).with_name('raw_runtime.json').read_text())
    config_path=Path(runtime['config_path']);config=json.loads(config_path.read_text(encoding='utf-8-sig'))
    with postgres_tunnel(config_path.parent/'tunnel.json',local_port=16992),psycopg.connect(**{**config['postgres'],'port':16992},autocommit=True) as conn:
        with conn.transaction():
            conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
            result=audit(conn,runtime,config)
    target=config_path.parent/'collector-state'/('phase-audit-'+runtime['phase_id']+'.json')
    target.write_text(json.dumps(result,indent=2))
    print(json.dumps(result))
    return 0 if result['success'] else 2
