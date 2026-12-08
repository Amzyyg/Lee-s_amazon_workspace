"""Guarded coverage fix; payload contains source only, never credentials."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path('/opt/data/yfn-readonly-team')
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def replace(p,data):
    fd,tmp=tempfile.mkstemp(prefix='.business-fix-',dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        os.chmod(tmp,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

p=json.load(sys.stdin)
assert set(p)=={'erp_readonly.py','check_readonly.py','QUERY_SKILL.md'}
receipt=json.loads((ROOT/'installation-receipt.json').read_text())
protected={**receipt['protected_hashes'],**receipt['created_config_hashes']}
def protected_ok():return all(Path(f).is_file() and digest(Path(f))==h for f,h in protected.items())
assert protected_ok(),'PROTECTED_CHANGED'
targets={ROOT/'erp_readonly.py':('erp_readonly.py','35e112ee50174dee95dddeea1263cac576f4cada1e32ba24690385004773833b'),
         ROOT/'check_readonly.py':('check_readonly.py','a300f19762b87f061a414088c1b340ce8df3b98f89ab1c3b7d0cbe91096e4de5')}
for role in receipt['profiles']:
    targets[Path('/opt/data/profiles')/role/'skills/yfn-readonly-queries/SKILL.md']=('QUERY_SKILL.md','9507f24dff2ca6c882427cad5ac7e586eb23acdc5f6984e993786cfaccf355ec')
for file,(_,old_hash) in targets.items():assert not file.is_symlink() and digest(file)==old_hash,'TARGET_CHANGED'
for name in ['erp_readonly.py','check_readonly.py']:compile(p[name],name,'exec')
with tempfile.TemporaryDirectory(prefix='business-fix-stage-',dir=ROOT) as tmp:
    stage=Path(tmp);(stage/'deps').symlink_to(ROOT/'deps',target_is_directory=True)
    for name in ['erp_readonly.py','check_readonly.py']:(stage/name).write_text(p[name])
    r=subprocess.run([sys.executable,'-B',str(stage/'check_readonly.py')],capture_output=True,text=True,timeout=30)
    if r.returncode:
        print(json.dumps({'status':'OFFLINE_FAIL','details_withheld':True}));raise SystemExit(1)
    test=json.loads(r.stdout.strip());assert test['status']=='PASS' and test['offline_checks']==77
    assert protected_ok()
    originals={f:f.read_bytes() for f in targets}
    backup=ROOT/'business-fix-before-20261031-coverage'
    backup.mkdir(mode=0o700,exist_ok=False)
    for i,(file,data) in enumerate(originals.items()):
        b=backup/str(i);b.write_bytes(data);b.chmod(0o600)
    changed=[]
    try:
        for file,(name,old_hash) in targets.items():
            assert digest(file)==old_hash,'TARGET_CHANGED_DURING_UPDATE'
            replace(file,p[name].encode());changed.append(file)
        assert protected_ok(),'PROTECTED_CHANGED_AFTER'
        for file,(name,_) in targets.items():assert file.read_bytes()==p[name].encode()
    except Exception:
        for file in changed:replace(file,originals[file])
        raise
    result={'status':'PASS','offline':test,'files_updated':len(targets),'query_skills_updated':len(receipt['profiles']),
            'protected_files_unchanged':True,'new_hashes':{name:hashlib.sha256(text.encode()).hexdigest() for name,text in p.items()},
            'model_calls':0,'business_writes':0,'services_restarted':0}
    out=ROOT/'business-coverage-fix-receipt.json';out.write_text(json.dumps(result,indent=2)+'\n');out.chmod(0o600)
    print(json.dumps(result))
