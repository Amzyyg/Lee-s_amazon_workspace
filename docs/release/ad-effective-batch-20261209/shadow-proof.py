"""Run on the coordinator-verified isolated shadow API host, after binding that API to its clone."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

p=argparse.ArgumentParser()
p.add_argument('--run',required=True); p.add_argument('--origin',required=True)
p.add_argument('--api-dll',required=True,type=Path); p.add_argument('--snapshot-id',required=True)
a=p.parse_args()
# Explicit libpq service must resolve to the shadow database used by this API. No default live DB fallback.
if not os.environ.get('PGSERVICE'): raise SystemExit('Set the approved shadow-only PGSERVICE')
sql="""SELECT json_build_object('db',current_database(),'cluster',(SELECT system_identifier::text FROM pg_control_system()),
 'db_oid',(SELECT oid FROM pg_database WHERE datname=current_database()),'epoch',extract(epoch FROM now()),
 'view',encode(sha256(convert_to(pg_get_viewdef('mart.reporting_ad_daily'::regclass,false),'UTF8')),'hex'),
 'drift',(SELECT drift_count FROM mart.reporting_ad_effective_drift),'mappings',(SELECT count(*) FROM core.reporting_ad_effective_batch),
 'rows',(SELECT count(*) FROM mart.reporting_ad_daily WHERE market_id='49' AND business_date BETWEEN DATE '2026-11-09' AND DATE '2026-12-08'),
 'pg',current_setting('server_version_num'),'schema',(SELECT max(version) FROM core.schema_version));"""
r=subprocess.run(['psql','-XAtq','-v','ON_ERROR_STOP=1','-c',sql],check=True,capture_output=True,text=True,env={**os.environ,'PGOPTIONS':'-c search_path=pg_catalog -c timezone=Asia/Shanghai -c default_transaction_read_only=on -c statement_timeout=300000'})
v=json.loads(r.stdout); v.update(run=a.run,origin=a.origin,snapshot=a.snapshot_id,api_sha=hashlib.sha256(a.api_dll.read_bytes()).hexdigest()); print(json.dumps(v))
