'use strict';
// Offline tests in a disposable Qinglong /tmp directory; no installed file, credential, DB or provider access by tests.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const h=require('../performance-goals/remote.cjs').guarded();
const sources=['collectors/translation_automation.py','collectors/translation_routing.py',
 'collectors/check_translation_automation.py','collectors/check_translation_routing.py','deploy/qinglong/translation_sync.py'];
const files=sources.map(rel=>({name:path.basename(rel),rel,text:fs.readFileSync(path.join(root,rel),'utf8').replace(/^\uFEFF/,'')}));
const packet=Buffer.from(JSON.stringify(files.map(({name,text})=>({name,text})))).toString('base64');
const python=`import ast,base64,json,os,pathlib,subprocess,sys,tempfile
files=json.loads(base64.b64decode('${packet}'))
result={'syntax':False,'suites':[],'ok':False}
with tempfile.TemporaryDirectory(prefix='yfn-translation-routing-offline-') as directory:
    for entry in files:
        ast.parse(entry['text'],entry['name'])
        pathlib.Path(directory,entry['name']).write_text(entry['text'],encoding='utf-8')
    result['syntax']=True
    for name in ['check_translation_automation.py','check_translation_routing.py']:
        run=subprocess.run([sys.executable,'-B',name],cwd=directory,capture_output=True,text=True,timeout=45)
        payload=None
        for line in run.stdout.splitlines():
            if line.startswith('{'):
                payload=json.loads(line)
        result['suites'].append({'name':name,'exitCode':run.returncode,'result':payload,
            'errorType':run.stderr.splitlines()[-1].split(':')[0] if run.stderr else None})
    result['ok']=all(row['exitCode']==0 and row['result'] and row['result'].get('status')=='passed' for row in result['suites'])
result['temporaryRemoved']=not pathlib.Path(directory).exists()
print('OFFLINE_JSON='+json.dumps(result,ensure_ascii=True))
`;
try {
 const output=h.remote("set -eu\nsudo -n docker exec -i yfn-qinglong /ql/data/yfn-new-private/venv/bin/python -B - <<'ROUTING_OFFLINE'\n"+python+"ROUTING_OFFLINE\n");
 const line=output.split(/\r?\n/).find(l=>l.startsWith('OFFLINE_JSON='));
 if(!line)throw Error('OFFLINE_RESULT_MISSING');
 const result={observedAt:new Date().toISOString(),...JSON.parse(line.slice(13)),files:files.map(f=>({path:f.rel,sha256:crypto.createHash('sha256').update(f.text).digest('hex')}))};
 const dir=path.join(root,'tmp/translation-routing');fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'offline-'+Date.now()+'.json');fs.writeFileSync(file,JSON.stringify(result,null,2));
 if(result.ok && result.temporaryRemoved)fs.writeFileSync(path.join(dir,'offline-passed.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify(result,null,2));
 if(!result.ok||!result.temporaryRemoved)process.exitCode=1;
} catch(e) { console.error(/^[A-Z_]+$/.test(e.message)?e.message:'OFFLINE_EXECUTION_FAILED');process.exitCode=1; }
