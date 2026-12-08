'use strict';
// Explicit 2026-11-16 Agent-only incremental release. Never replay historical batches.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const cp = require('node:child_process'), zlib = require('node:zlib');
const h = require('./run.cjs');
const root = h.root, prefix = 'agent-foundation-20261116';
const batch = path.join(root, 'tmp/agent-foundation-cloud-20261116');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const need = (value, code) => { if (!value) throw Error(code); };
const read = name => JSON.parse(fs.readFileSync(path.join(batch, name), 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(batch, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const commandPath = name => path.join(root, 'docs/release/server-workbench/' + prefix + '-' + name + '.txt');
function replaceOnce(source, before, after) {
  need(source.split(before).length === 2, 'RELEASE_TEMPLATE_ANCHOR_CHANGED');
  return source.replace(before, after);
}
function walk(folder) {
  const files = [];
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = folder + '/' + entry.name;
    need(!fs.lstatSync(path.join(root, name)).isSymbolicLink(), 'PUBLIC_LINK_NOT_ALLOWED');
    if (entry.isDirectory()) files.push(...walk(name));
    else { need(entry.isFile(), 'PUBLIC_FILE_TYPE_INVALID'); files.push(name); }
  }
  return files.sort();
}
function snapshot() {
  const files = ['frontend/src', 'frontend/public', 'frontend/server', 'agent/src'].flatMap(walk);
  for (const folder of ['frontend', 'agent']) {
    for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      if (entry.isFile() && /^(package(?:-lock)?\.json|(?:tsconfig.*\.json)|vite\.config\.[cm]?ts|index\.html|\.npmrc)$/.test(entry.name)) files.push(folder + '/' + entry.name);
    }
  }
  return [...new Set(files)].sort().map(name => { const data = fs.readFileSync(path.join(root, name)); return { name, bytes: data.length, sha256: sha(data) }; });
}
function verifySources() {
  const built = read('build-verified.json'), actual = snapshot();
  need(JSON.stringify(actual) === JSON.stringify(read('build-source-baseline.json')), 'PRODUCTION_INPUTS_CHANGED_REBUILD_REQUIRED');
  need(sha(Buffer.from(JSON.stringify(actual))) === built.sourceFingerprint, 'BUILD_FINGERPRINT_MISMATCH');
  need(sha(fs.readFileSync(path.join(root, 'frontend/dist/index.html'))) === built.indexSha256, 'BUILT_INDEX_CHANGED');
  return built;
}
function init() {
  need(!fs.existsSync(batch), 'BATCH_EXISTS_DO_NOT_REPLAY'); fs.mkdirSync(batch);
  let source = fs.readFileSync(path.join(root, 'docs/release/server-workbench/agent-ui-20261113-01-preflight.txt'), 'utf8');
  source = replaceOnce(source, 'node .\\deploy\\server-workbench\\agent-ui-step.cjs 01', 'node .\\deploy\\server-workbench\\agent-foundation-release.cjs 01');
  source = replaceOnce(source, 'current Agent UI.', 'latest Skill center and read-only Agent foundation.');
  source = replaceOnce(source, "for route in ('/workspace','/knowledge-base'):", "for route in ('/workspace','/knowledge-base','/assets/skills'):");
  source = replaceOnce(source, "endpoints[route] = code", "endpoints[route] = code\n    if sessions:\n        sid = sessions[0]['id']\n        need(re.fullmatch('[A-Za-z0-9_-]+', sid), 'SESSION_ID_INVALID')\n        for suffix in ('task-context','runs'):\n            code, _ = get_json('http://127.0.0.1:5091/api/agent/sessions/'+sid+'/'+suffix,headers)\n            need(code in (200,404), 'FOUNDATION_PROBE_UNEXPECTED')\n            endpoints['session/'+suffix] = code");
  source = replaceOnce(source, "endpoints['/workspace']!=200 or endpoints['/knowledge-base']!=200", "any(code != 200 for code in endpoints.values())");
  source = replaceOnce(source, "'nodeVersion':cmd(['/opt/yfn-node/current/bin/node','--version'])", "'serviceCwds':{unit:str(pathlib.Path('/proc/'+value['MainPID']+'/cwd').resolve()) for unit,value in units.items()},'nodeVersion':cmd(['/opt/yfn-node/current/bin/node','--version'])");
  fs.writeFileSync(commandPath('01-preflight'), source, { flag: 'wx' });
  console.log(JSON.stringify({ ok: true, prepared: path.relative(root, commandPath('01-preflight')), remoteExecuted: false }));
}
function build() {
  need(!fs.existsSync(path.join(batch, 'build-verified.json')), 'BUILD_RECEIPT_EXISTS');
  const baseline = snapshot(); save('build-source-baseline.json', baseline);
  const log = path.join(process.env.PI_SCRATCH_DIR, prefix + '-build.log');
  const fd = fs.openSync(log, 'wx');
  let result;
  try { result = cp.spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build'], { cwd: path.join(root, 'frontend'), stdio: ['ignore', fd, fd], timeout: 240000, windowsHide: true }); }
  finally { fs.closeSync(fd); }
  need(result.status === 0, 'BUILD_FAILED_SEE_SCRATCH_LOG');
  need(JSON.stringify(snapshot()) === JSON.stringify(baseline), 'SOURCE_CHANGED_DURING_BUILD');
  const built = { ok: true, observedAt: new Date().toISOString(), command: 'npm.cmd run build', exitCode: result.status, sourceFiles: baseline.length, sourceFingerprint: sha(Buffer.from(JSON.stringify(baseline))), indexSha256: sha(fs.readFileSync(path.join(root, 'frontend/dist/index.html'))), log };
  save('build-verified.json', built); console.log(JSON.stringify(built));
}
function tarFile(name, data) {
  need(Buffer.byteLength(name) < 100 && /^[A-Za-z0-9_./-]+$/.test(name) && !name.includes('..'), 'TAR_PATH_INVALID');
  const b = Buffer.alloc(512), put = (s, at, n) => b.write(s, at, n, 'ascii');
  put(name,0,100); put('0000644\0',100,8); put('0000000\0',108,8); put('0000000\0',116,8);
  put(data.length.toString(8).padStart(11,'0')+'\0',124,12); put('00000000000\0',136,12); b.fill(32,148,156);
  put('0',156,1); put('ustar\0',257,6); put('00',263,2); put(b.reduce((a,v)=>a+v,0).toString(8).padStart(6,'0')+'\0 ',148,8);
  return Buffer.concat([b,data,Buffer.alloc((512-data.length%512)%512)]);
}
function collectSecrets(value, values) {
  if (!value || typeof value !== 'object') return;
  for (const [key,item] of Object.entries(value)) {
    if (typeof item === 'string' && item.length >= 8 && /secret|api.?key|password|token|internal.?key|private.?key/i.test(key)) values.add(item);
    else if (item && typeof item === 'object') collectSecrets(item, values);
  }
}
function remoteSource() {
  let source = fs.readFileSync(path.join(__dirname, 'agent-ui-remote.py'), 'utf8');
  const probe = "def foundation_probe():\n    skills = agent('/assets/skills')\n    need(isinstance(skills.get('items'),list),'SKILL_LIST_INVALID')\n    sessions = agent('/sessions')['sessions']\n    checked = 0\n    for row in sessions[:1]:\n        sid = row['id']; need(re.fullmatch('[A-Za-z0-9_-]+',sid),'SESSION_ID_INVALID')\n        need(isinstance(agent('/sessions/'+sid+'/task-context'),dict),'TASK_CONTEXT_INVALID')\n        need(isinstance(agent('/sessions/'+sid+'/runs').get('items'),list),'ROOT_RUN_LIST_INVALID')\n        checked += 1\n    return {'skillCenter200':True,'taskContext200':checked == 1,'rootRuns200':checked == 1,'existingSessionsProbed':checked}\n\n";
  source = replaceOnce(source, 'def activate(p):', probe + 'def activate(p):');
  source = replaceOnce(source, "        services = baseline_guard(p,candidate,False)", "        foundation_probe()\n        services = baseline_guard(p,candidate,False)");
  source = replaceOnce(source, "    workspace = agent('/workspace'); kb = agent('/knowledge-base')", "    foundation_checks = foundation_probe()\n    workspace = agent('/workspace'); kb = agent('/knowledge-base')");
  source = replaceOnce(source, "'checks':{'requiredAgentHealth':True", "'checks':{**foundation_checks,'requiredAgentHealth':True");
  return source;
}
function prepare() {
  need(!fs.existsSync(path.join(batch,'prepared.json')), 'PACKAGE_ALREADY_PREPARED');
  const built = verifySources(), pre = read('01-preflight.json');
  need(pre.ok && pre.readOnly && pre.machineFingerprint === '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b', 'PREFLIGHT_INVALID');
  need(sha(fs.readFileSync(path.join(root,'agent/package-lock.json'))) === pre.agentLockSha256, 'LINUX_DEPENDENCY_LOCK_MISMATCH');
  const values = new Set();
  for (const name of ['private/agent/models.json','private/agent/runtime.json','private/backend.local.json','private/new-server/ssh.local.json']) {
    collectSecrets(JSON.parse(fs.readFileSync(path.join(root,name),'utf8').replace(/^\uFEFF/,'')),values);
  }
  const files = {}, contents = {};
  for (const input of [...walk('frontend/dist'),...walk('agent/src'),'agent/package.json','agent/package-lock.json'].sort()) {
    const name = input.replace(/^frontend\/dist\//,'frontend/');
    need(/^frontend\/(index\.html|mcp\/catalog\.json|assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))$/.test(name) || /^agent\/(src\/[A-Za-z0-9_-]+\.mjs|package(-lock)?\.json)$/.test(name), 'NONPUBLIC_PACKAGE_MEMBER');
    const data = fs.readFileSync(path.join(root,input));
    for (const value of values) need(!data.includes(Buffer.from(value)), 'LOCAL_SECRET_IN_PACKAGE_DETAILS_REDACTED');
    need(!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(data.toString('utf8')), 'PRIVATE_KEY_IN_PACKAGE');
    files[name] = {bytes:data.length,sha256:sha(data)}; contents[name] = data;
  }
  const releaseId = 'agent-ui-' + new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const manifest = {schema:1,releaseId,scope:['frontend','agent-public-runtime','skill-center','readonly-foundation'],built,files};
  const mb = Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  const archive = zlib.gzipSync(Buffer.concat([...Object.entries(contents).map(([n,d])=>tarFile(n,d)),tarFile('release-manifest.json',mb),Buffer.alloc(1024)]),{level:9});
  fs.writeFileSync(path.join(batch,'release.tar.gz'),archive,{flag:'wx'});
  const list = cp.spawnSync('tar.exe',['-tzf',path.join(batch,'release.tar.gz')],{encoding:'utf8',windowsHide:true});
  need(list.status===0 && JSON.stringify(list.stdout.trim().split(/\r?\n/).sort())===JSON.stringify([...Object.keys(files),'release-manifest.json'].sort()),'INDEPENDENT_ARCHIVE_LIST_MISMATCH');
  const extracted = path.join(process.env.PI_SCRATCH_DIR,prefix+'-archive'); fs.mkdirSync(extracted);
  need(cp.spawnSync('tar.exe',['-xzf',path.join(batch,'release.tar.gz'),'-C',extracted],{windowsHide:true}).status===0,'INDEPENDENT_ARCHIVE_EXTRACT_FAILED');
  for(const [name,value] of Object.entries(files)){ const data=fs.readFileSync(path.join(extracted,name)); need(data.length===value.bytes && sha(data)===value.sha256,'ARCHIVE_FILE_HASH_MISMATCH'); }
  need(sha(fs.readFileSync(path.join(extracted,'release-manifest.json')))===sha(mb),'ARCHIVE_MANIFEST_MISMATCH');
  const plan = {schema:1,releaseId,previous:pre.releasePath,machineFingerprint:pre.machineFingerprint,protectedConfigurationsSha256:pre.protectedConfigurationsSha256,agentPrivate:pre.agentPrivate,sessionCount:pre.sessionCount,modelMetadata:pre.modelMetadata,services:pre.services,containers:pre.containers,backendFiles:pre.publicFiles.backend,previousAgentFiles:pre.agentFiles,agentLockSha256:pre.agentLockSha256,archiveSha256:sha(archive),archiveBytes:archive.length,manifestSha256:sha(mb),manifest};
  save('plan.json',plan); fs.writeFileSync(path.join(batch,'manifest.json'),mb,{flag:'wx'});
  for(const [step,phase] of Object.entries({'02':'upload','03':'install','04':'activate','05':'verify'})) {
    const header = '# STEP '+step+' '+phase+' ONLY.\n# node .\\deploy\\server-workbench\\agent-foundation-release.cjs '+step+'\n# Upload uses reviewed public archive bytes via existing strict SSH stdin (base64 in memory, never argv).\n# Agent-only restart at 04; API/Web/data containers unchanged. No private upload, business/provider/collector calls.\n';
    fs.writeFileSync(commandPath(step+'-'+phase),header+remoteSource()+'\nPLAN = json.loads('+JSON.stringify(JSON.stringify(plan))+')\nmain('+JSON.stringify(phase)+', PLAN)\n',{flag:'wx'});
  }
  const result={ok:true,phase:'prepared',releaseId,archiveBytes:archive.length,archiveSha256:sha(archive),frontendFiles:Object.keys(files).filter(n=>n.startsWith('frontend/')).length,agentFiles:Object.keys(files).filter(n=>n.startsWith('agent/')).length,sourceFiles:built.sourceFiles,privateFilesUploaded:0,independentArchiveVerification:true,localSecretScanPassed:true};
  save('prepared.json',result); console.log(JSON.stringify(result));
}
function remote(step) {
  const phases={'01':'preflight','02':'upload','03':'install','04':'activate','05':'verify'},phase=phases[step];
  need(phase,'UNKNOWN_STEP'); const name=step+'-'+phase+'.json'; need(!fs.existsSync(path.join(batch,name)),'RECEIPT_EXISTS_DO_NOT_REPLAY');
  let source=fs.readFileSync(commandPath(step+'-'+phase),'utf8');
  if(step==='02') {
    verifySources(); const p=read('plan.json'),data=fs.readFileSync(path.join(batch,'release.tar.gz'));
    need(data.length===p.archiveBytes && sha(data)===p.archiveSha256,'ARCHIVE_CHANGED');
    source="import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('"+data.toString('base64')+"')))\n"+source;
  }
  const result=JSON.parse(h.python(source,600000)); need(result.phase===phase && (step!=='01'||result.readOnly===true),'UNEXPECTED_RECEIPT_RECONCILE');
  save(name,result); const summary={...result,receipt:path.relative(root,path.join(batch,name))};
  if(step==='01'){delete summary.publicFiles;delete summary.agentFiles;delete summary.agentPrivateFiles;}
  console.log(JSON.stringify(summary,null,2)); if(!result.ok)process.exitCode=1;
}
try {
  const step=process.argv[2];
  if(step==='init')init();else if(step==='build')build();else if(step==='prepare')prepare();else remote(step);
}catch(error){console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'RELEASE_RESULT_UNKNOWN_DETAILS_REDACTED_RECONCILE');process.exitCode=1;}
