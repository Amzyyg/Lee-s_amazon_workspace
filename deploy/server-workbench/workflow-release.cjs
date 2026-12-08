'use strict';
// Explicit workflow increment; --agent-only ships report repair without unpublished frontend work.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process'), zlib = require('node:zlib');
const h = require('./run.cjs'), root = h.root;
const phases = { '01': 'preflight', '02': 'upload', '03': 'install', '04': 'activate', '05': 'verify' };
const changed = ['main.mjs','server.mjs','workflow-store.mjs','workflow-model.mjs','workflow-executor.mjs','workflows.mjs'].map(n => 'agent/src/' + n);
const reportChanged = ['workflow-model.mjs','workflow-json.mjs','workflow-executor.mjs','workflows.mjs','pi-runtime.mjs'].map(n => 'agent/src/' + n);
const reportFiles = new Set([...reportChanged, 'agent/resources/workflows/alexa-v1/host.py', ...['alexa-question-top5','alexa-insight-report'].flatMap(id => ['SKILL.md','references/runtime.md','references/structured-output.md'].map(n => `agent/skill-sources/${id}/package/${n}`))]);
const retiredReportFiles = { 'agent/src/workflow-review.mjs': '9077aca743251f512f7ee0a64dcccba34143b29357b318f83e6f2e70caa84a3e' };
const twoStageModules = ['server','sessions','skill-packages','workflows','workflow-model','pi-runtime'].map(n=>'agent/src/'+n+'.mjs');
const twoStageMethods = ['alexa-insight-report','alexa-question-top5'].flatMap(id=>['SKILL.md','references/runtime.md','references/structured-output.md'].map(n=>`agent/skill-sources/${id}/package/${n}`));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const need = (ok, code) => { if (!ok) throw Error(code); };
function paths(id) { need(/^workflow-\d{8}T\d{6}Z$/.test(id), 'INVALID_BATCH'); return { batch: path.join(root, 'tmp', id), docs: path.join(root, 'docs/release/server-workbench', id) }; }
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
function source() { return fs.readFileSync(path.join(__dirname, 'agent-ui-remote.py'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'workflow-release-remote.py'), 'utf8'); }
function txt(id, step) {
  const {agentOnly,twoStage} = read(path.join(paths(id).batch,'batch.json'));
  if (twoStage) return `# ${id} / ${step} ${phases[step]} — execute only this step from project root.\nnode .\\deploy\\server-workbench\\workflow-release.cjs run ${id} ${step}\nTarget: existing strict-SSH-identity workbench host.\nScope: six approved Agent modules, two Alexa methods, workflow UI follow/fold only; retain cloud frontend for all other routes, skip local business/UI edits. No paid or business calls in release phases.\n${({ '01':'Read-only preflight, current release, idle state, public bytes and protected/private digests.', '02':'Transfer verified public-only archive to new incoming directory over SSH stdin; no restart.', '03':'Install independent candidate, copy unchanged cloud files and dependencies. No switch.', '04':'Double idle check. Stop and restart only Agent across atomic current switch; code rollback only on startup failure.', '05':'Read-only runtime, visible Skill detail/list, selected formal-Host frontend files and protected access verification.'})[step]}\nRemote source SHA256: ${sha(Buffer.from(source()))}\n`;
  return `# ${id} / ${step} ${phases[step]} — execute only this step from the project root.\nnode .\\deploy\\server-workbench\\workflow-release.cjs run ${id} ${step}\n\nTarget: saved strict SSH identity ubuntu@42.194.143.38:22; /opt/yfn-workbench.\nScope: ${agentOnly ? 'report-repair Agent modules and public method/script changes only; retain the current cloud frontend byte-for-byte. No local frontend build/upload.' : 'current frontend including word-repeater, workflow Agent modules and pinned public resources.'}\nPreserve business API/Web/data containers, shared private configuration and all formal Skill data.\n${step === '01' || step === '05' ? 'Read-only process/file/runtime/necessary GET verification; no business or provider call.' : step === '02' ? 'Upload public archive to a new incoming directory only; base64 in SSH stdin, never argv; no switch or restart.' : step === '03' ? 'Install a new independent candidate; reuse existing Linux dependencies without installation; no switch or restart.' : 'Fresh idle gate, switch current and restart only Agent; code-only rollback on startup failure, never private data rollback.'}\nRemote source SHA256: ${sha(Buffer.from(source()))}\nNo model/Embedding/collector calls, no database migration, no private upload. ${agentOnly ? 'Strict private byte preservation; no retention migration exception.' : 'Retention-enabled startup may add only the recorded 72h metadata; other private bytes stay unchanged.'}\n`;
}
function stage(id, step) { const p = paths(id); fs.writeFileSync(path.join(p.docs, `${step}-${phases[step]}.txt`), txt(id, step), { flag: 'wx' }); }
function walk(folder) {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = folder + '/' + e.name, info = fs.lstatSync(path.join(root, name)); need(!info.isSymbolicLink(), 'PUBLIC_LINK_NOT_ALLOWED');
    if (e.isDirectory()) out.push(...walk(name)); else { need(e.isFile(), 'FILE_TYPE_INVALID'); out.push(name); }
  }
  return out.sort();
}
function productionMetadata() {
  const names = ['frontend/src','frontend/public','frontend/server'].flatMap(walk);
  for (const e of fs.readdirSync(path.join(root, 'frontend'), { withFileTypes: true })) if (e.isFile() && /^(package(?:-lock)?\.json|tsconfig.*\.json|vite\.config\.[cm]?ts|index\.html|\.npmrc)$/.test(e.name)) names.push('frontend/' + e.name);
  return names.sort().map(name => { const s = fs.statSync(path.join(root, name)); return { name, bytes: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs }; });
}
function secrets(value, out) {
  if (!value || typeof value !== 'object') return;
  for (const [key, v] of Object.entries(value)) if (typeof v === 'string' && v.length >= 8 && /secret|api.?key|password|token|internal.?key|private.?key/i.test(key)) out.add(v); else if (v && typeof v === 'object') secrets(v, out);
}
function tar(name, data) {
  need(Buffer.byteLength(name) < 100 && /^[A-Za-z0-9_./-]+$/.test(name) && !name.includes('..'), 'TAR_PATH_INVALID');
  const b = Buffer.alloc(512), put = (s, i, n) => b.write(s, i, n, 'ascii');
  put(name,0,100); put('0000644\0',100,8); put('0000000\0',108,8); put('0000000\0',116,8); put(data.length.toString(8).padStart(11,'0')+'\0',124,12); put('00000000000\0',136,12); b.fill(32,148,156); put('0',156,1); put('ustar\0',257,6); put('00',263,2); put(b.reduce((a,x)=>a+x,0).toString(8).padStart(6,'0')+'\0 ',148,8);
  return Buffer.concat([b,data,Buffer.alloc((512-data.length%512)%512)]);
}
function init(agentOnly = false, twoStage = false) {
  const id = 'workflow-' + new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z'), p = paths(id);
  need(!fs.existsSync(p.batch) && !fs.existsSync(p.docs), 'BATCH_EXISTS'); fs.mkdirSync(p.batch,{recursive:true}); fs.mkdirSync(p.docs,{recursive:true});
  save(path.join(p.batch,'batch.json'), { releaseId:id, agentOnly, twoStage, scope:twoStage?['workflow-two-editable-skills','workflow-follow-fold-only']:agentOnly?['workflow-report-repair-agent-only']:['frontend-including-word-repeater','workflow-agent-increment'], createdAt:new Date().toISOString() }); stage(id,'01');
  console.log(JSON.stringify({ok:true,releaseId:id,commandFile:path.relative(root,path.join(p.docs,'01-preflight.txt')),remoteExecuted:false}));
}
function prepare(id) {
  const p = paths(id), pre = read(path.join(p.batch,'01-preflight.json')), batch = read(path.join(p.batch,'batch.json')), agentOnly = batch.agentOnly === true, twoStage = batch.twoStage === true, allowedChanges = twoStage ? twoStageModules : agentOnly ? reportChanged : changed;
  need(pre.ok && pre.readOnly && !fs.existsSync(path.join(p.batch,'plan.json')), 'PREFLIGHT_OR_BATCH_INVALID');
  need(pre.agentLockSha256 === sha(fs.readFileSync(path.join(root,'agent/package-lock.json'))), 'DEPENDENCY_LOCK_MISMATCH');
  const removedPublic = {};
  if (agentOnly) for (const [name, digest] of Object.entries(retiredReportFiles)) if (Object.hasOwn(pre.previousAgentFiles,name)) {
    need(!fs.existsSync(path.join(root,name)) && pre.previousAgentFiles[name] === digest && pre.publicFiles[name]?.sha256 === digest, 'RETIRED_REPORT_SOURCE_CHANGED');
    removedPublic[name] = pre.publicFiles[name];
  }
  for (const [name, digest] of Object.entries(pre.previousAgentFiles)) if (!allowedChanges.includes(name) && !Object.hasOwn(removedPublic,name)) need(fs.existsSync(path.join(root,name)) && sha(fs.readFileSync(path.join(root,name))) === digest, 'UNCHANGED_AGENT_DEPENDENCY_SOURCE_DIFFERS');
  const production = agentOnly || twoStage ? [] : productionMetadata();
  if (!agentOnly && !twoStage) { const builtAt = fs.statSync(path.join(root,'frontend/dist/index.html')).mtimeMs; need(production.every(s => s.mtimeMs <= builtAt && s.ctimeMs <= builtAt), 'FRONTEND_CHANGED_AFTER_BUILD'); }
  const workflowUI = twoStage ? require('./workflow-ui-overlay.cjs').create(root,p.batch,id,pre) : null;
  const names = twoStage ? [...workflowUI.files,...allowedChanges,...twoStageMethods].sort() : [...(agentOnly ? [] : walk('frontend/dist')), ...allowedChanges, ...walk('agent/resources/workflows/alexa-v1').filter(name => !/\/__pycache__\/[^/]+\.pyc$/.test(name)), ...['alexa-question-top5','alexa-insight-report'].flatMap(id => walk('agent/skill-sources/'+id+'/package'))].sort();
  const knownSecrets = new Set();
  for (const name of ['private/agent/models.json','private/agent/runtime.json','private/backend.local.json','private/new-server/ssh.local.json']) if (fs.existsSync(path.join(root,name))) secrets(read(path.join(root,name)),knownSecrets);
  const files = {}, contents = {};
  for (const input of names) {
    const name = input.replace(/^frontend\/dist\//,'frontend/');
    need(/^frontend\/(index\.html|mcp\/catalog\.json|assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))$/.test(name) || allowedChanges.includes(name) || /^agent\/resources\/workflows\/alexa-v1\/(host|question_stats|insight|matrices|comparison)\.py$/.test(name) || name === 'agent/resources/workflows/alexa-v1/report.css' || /^agent\/skill-sources\/alexa-(question-top5|insight-report)\/package\/(SKILL\.md|skill\.json|(?:references|sops)\/[a-z0-9-]+\.md)$/.test(name), 'NOT_PUBLIC_ALLOWLIST_MEMBER');
    const data = fs.readFileSync(twoStage && input.startsWith('frontend/') ? path.join(p.batch,'ui-overlay',input) : path.join(root,input));
    for (const value of knownSecrets) need(!data.includes(Buffer.from(value)), 'LOCAL_SECRET_IN_UPLOAD_REDACTED');
    need(!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(data.toString('utf8')), 'PRIVATE_KEY_IN_UPLOAD');
    const entry = {bytes:data.length,sha256:sha(data)};
    if ((agentOnly || twoStage) && pre.publicFiles[name]?.bytes === entry.bytes && pre.publicFiles[name]?.sha256 === entry.sha256) continue;
    if (agentOnly) need(reportFiles.has(name), 'UNRELATED_RESOURCE_CHANGE_OUTSIDE_REPORT_REPAIR');
    files[name] = entry; contents[name] = data;
  }
  if (agentOnly) need(Object.keys(files).length > 0 && Object.keys(files).every(n => n.startsWith('agent/')), 'AGENT_ONLY_PACKAGE_INVALID');
  else if(twoStage) need(workflowUI.verify.slice(0,3).every(n=>Object.hasOwn(files,n)),'FOLLOW_FOLD_ROUTE_MISSING');
  else need(Object.keys(files).some(n => /AgentWorkflowView-.*\.js$/.test(n)) && Object.keys(files).some(n => /WordRepeaterView-.*\.js$/.test(n)), 'FRONTEND_FEATURE_CHUNKS_MISSING');
  const manifest = {schema:1,releaseId:id,scope:read(path.join(p.batch,'batch.json')).scope,files,...(Object.keys(removedPublic).length ? {removedPublic} : {})};
  const mb = Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  const archive = zlib.gzipSync(Buffer.concat([...Object.entries(contents).map(([n,d])=>tar(n,d)),tar('release-manifest.json',mb),Buffer.alloc(1024)]),{level:9});
  const archiveFile = path.join(p.batch,'release.tar.gz'); fs.writeFileSync(archiveFile,archive,{flag:'wx'});
  const listing = cp.spawnSync('tar.exe',['-tzf',archiveFile],{encoding:'utf8',windowsHide:true});
  need(listing.status === 0 && JSON.stringify(listing.stdout.trim().split(/\r?\n/).sort()) === JSON.stringify([...Object.keys(files),'release-manifest.json'].sort()), 'ARCHIVE_MEMBERS_MISMATCH');
  const extracted = path.join(process.env.PI_SCRATCH_DIR,id+'-archive'); fs.mkdirSync(extracted);
  need(cp.spawnSync('tar.exe',['-xzf',archiveFile,'-C',extracted],{windowsHide:true}).status === 0, 'ARCHIVE_EXTRACT_FAILED');
  for (const [name, expected] of Object.entries(files)) { const data = fs.readFileSync(path.join(extracted,name)); need(data.length === expected.bytes && sha(data) === expected.sha256, 'ARCHIVE_CONTENT_MISMATCH'); }
  const preservedPublic = Object.fromEntries(Object.entries(pre.publicFiles).filter(([n]) => (agentOnly || twoStage || !n.startsWith('frontend/')) && n !== 'release-manifest.json' && !Object.hasOwn(files,n) && !Object.hasOwn(removedPublic,n)));
  const { publicFiles, ...baseline } = pre;
  const migrationFile = path.join(p.batch,'retention-baseline.json');
  if (!agentOnly && !twoStage && fs.existsSync(migrationFile)) {
    const migration = read(migrationFile);
    need(JSON.stringify(migration.privateSummary) === JSON.stringify(pre.agentPrivate), 'RETENTION_BASELINE_MISMATCH');
    baseline.retentionMigration = migration;
  }
  const plan = {...baseline,agentOnly,twoStage,workflowUI,releaseId:id,archiveBytes:archive.length,archiveSha256:sha(archive),manifestBytes:mb.length,manifestSha256:sha(mb),manifest,preservedPublic,removedPublic};
  save(path.join(p.batch,'plan.json'),plan); save(path.join(p.batch,'source-metadata.json'),production); fs.writeFileSync(path.join(p.batch,'manifest.json'),mb,{flag:'wx'});
  for (const step of ['02','03','04','05']) stage(id,step);
  console.log(JSON.stringify({ok:true,phase:'prepared',releaseId:id,archiveBytes:archive.length,archiveSha256:sha(archive),frontendFiles:Object.keys(files).filter(n=>n.startsWith('frontend/')).length,agentFiles:Object.keys(files).filter(n=>n.startsWith('agent/')).length,privateFilesUploaded:0,independentArchiveVerified:true,linuxDependencyLockMatched:true,existingBuildReused:!agentOnly,cloudFrontendPreserved:agentOnly,changedFiles:Object.keys(files),removedPublicFiles:Object.keys(removedPublic)}));
}
function run(id,step) {
  need(phases[step], 'UNKNOWN_STEP'); const p = paths(id), name = step+'-'+phases[step]+'.json';
  need(!fs.existsSync(path.join(p.batch,name)), 'RECEIPT_EXISTS_DO_NOT_REPLAY');
  const commandFile = path.join(p.docs,step+'-'+phases[step]+'.txt'); need(fs.readFileSync(commandFile,'utf8') === txt(id,step), 'COMMAND_SOURCE_CHANGED_RESTAGE_REQUIRED');
  const plan = step === '01' ? {releaseId:id} : read(path.join(p.batch,'plan.json'));
  let script = source() + '\nmain(' + JSON.stringify(phases[step]) + ',json.loads(' + JSON.stringify(JSON.stringify(plan)) + '))\n';
  if (step === '02') {
    if (!plan.agentOnly && !plan.twoStage) need(JSON.stringify(productionMetadata()) === JSON.stringify(read(path.join(p.batch,'source-metadata.json'))), 'PRODUCTION_SOURCE_CHANGED_AFTER_PACKAGE');
    if(plan.twoStage) for(const [n,h] of Object.entries(plan.workflowUI.inputs)) need(sha(fs.readFileSync(path.join(root,n)))===h,'WORKFLOW_SOURCE_CHANGED_AFTER_PACKAGE');
    for (const [name, expected] of Object.entries(plan.manifest.files)) { const input = plan.twoStage && name.startsWith('frontend/') ? path.join(p.batch,'ui-overlay',name) : path.join(root,name.replace(/^frontend\//,'frontend/dist/')); need(sha(fs.readFileSync(input)) === expected.sha256, 'PUBLIC_ARTIFACT_CHANGED'); }
    const data = fs.readFileSync(path.join(p.batch,'release.tar.gz')); need(data.length === plan.archiveBytes && sha(data) === plan.archiveSha256, 'ARCHIVE_CHANGED');
    script = "import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('"+data.toString('base64')+"')))\n"+script;
  }
  const result = JSON.parse(h.python(script,600000)); need(result.phase === phases[step], 'UNEXPECTED_RECEIPT_RECONCILE'); save(path.join(p.batch,name),result);
  const {publicFiles,previousAgentFiles,backendFiles,protectedConfigurationsSha256,...summary} = result; console.log(JSON.stringify(summary,null,2)); if(!result.ok) process.exitCode=1;
}
try { const [op,id,step] = process.argv.slice(2); if(op==='init') { need(id === undefined || ['--agent-only','--two-stage'].includes(id), 'UNKNOWN_INIT_MODE'); init(id === '--agent-only',id==='--two-stage'); } else if(op==='prepare') prepare(id); else if(op==='run') run(id,step); else throw Error('UNKNOWN_OPERATION'); }
catch(e) { console.error(/^[A-Z0-9_]+$/.test(e.message) ? e.message : 'RELEASE_RESULT_UNKNOWN_DETAILS_REDACTED_RECONCILE_BEFORE_RETRY'); process.exitCode=1; }
