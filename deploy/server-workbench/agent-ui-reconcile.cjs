'use strict';
// Only reconcile the failed upload, without replaying it or exposing remote errors/secrets.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const h=require('./run.cjs'); const batch=path.join(h.root,'tmp/agent-ui-cloud-20261113');
const command=path.join(h.root,'docs/release/server-workbench/agent-ui-20261113-02a-reconcile.txt');
function main(){
  const mode=process.argv[2];
  if(mode==='prepare'){
    const plan=JSON.parse(fs.readFileSync(path.join(batch,'plan.json'),'utf8'));
    const encoded=zlib.deflateSync(fs.readFileSync(path.join(h.root,'docs/release/server-workbench/agent-ui-20261113-02-upload.txt'))).toString('base64');
    const source=`# READ-ONLY reconciliation after unknown upload result. No replay, install, switch or restart.\n# node .\\deploy\\server-workbench\\agent-ui-reconcile.cjs run\nimport base64,zlib,pathlib,hashlib,json,subprocess\nbase=pathlib.Path('/opt/yfn-workbench')\nsource=zlib.decompress(base64.b64decode('${encoded}'))\nsyntax={'ok':True}\ntry: compile(source,'reviewed-upload-command','exec')\nexcept SyntaxError as error: syntax={'ok':False,'type':'SyntaxError','line':error.lineno,'offset':error.offset}\nincoming=base/'incoming'/${JSON.stringify(plan.releaseId)}\narchive=incoming/'release.tar.gz'\nprint(json.dumps({'ok':True,'phase':'reconcile','readOnly':True,'machineFingerprint':hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest(),'current':str((base/'current').resolve()),'incomingExists':incoming.exists(),'incomingFiles':sorted(p.name for p in incoming.iterdir()) if incoming.is_dir() else [],'archiveBytes':archive.stat().st_size if archive.is_file() else None,'archiveSha256':hashlib.sha256(archive.read_bytes()).hexdigest() if archive.is_file() else None,'candidateExists':(base/'releases'/${JSON.stringify(plan.releaseId)}).exists(),'syntax':syntax,'serviceStates':{unit:subprocess.run(['systemctl','show',unit,'--property=ActiveState,MainPID,ExecMainStartTimestamp','--no-pager'],capture_output=True,text=True,check=True).stdout.strip() for unit in ('yfn-workbench-api.service','yfn-workbench-web.service','yfn-workbench-agent.service')}}))\n`;
    fs.writeFileSync(command,source,{flag:'wx'});console.log('READ_ONLY_RECONCILIATION_COMMAND_PREPARED');return;
  }
  if(mode!=='run')throw Error('MODE_REQUIRED');
  const receipt=path.join(batch,'02a-reconcile.json');if(fs.existsSync(receipt))throw Error('RECEIPT_EXISTS_DO_NOT_REPLAY');
  const result=JSON.parse(h.python(fs.readFileSync(command,'utf8')));fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));
}
try{main();}catch(error){console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'RECONCILIATION_RESULT_UNKNOWN');process.exitCode=1;}
