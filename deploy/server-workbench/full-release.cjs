'use strict';
// Full workbench + Agent + carried application configuration release.
// Local orchestration only: every remote step is an explicit command. Public receipts and staging stay under
// tmp/full-release-20261109; carried application configuration is staged and archived under private/ only, and receipts
// there record names, counts and hashes but never values. Secrets never enter command arguments, receipts or logs.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process');
const h = require('./run.cjs');

const out = path.join(h.root, 'tmp', 'full-release-20261109');
// Carried application configuration must never live under tmp/: staging and the transported private archive stay in
// private/. Only names, counts and hashes of those files are written to tmp receipts.
const privateOut = path.join(h.root, 'private', 'deployment', 'full-release-20261109');
const PUBLIC_ORIGIN = 'http://42.194.143.38:18080';
// Single, explicit build-freshness exemption: frontend/vite.config.ts wires the local Vite dev/preview auth gate only and
// contributes no bytes to `vite build`. It stays recorded in source-baseline; every other build input is still tested.
const BUILD_FRESHNESS_EXEMPT = new Set(['frontend/vite.config.ts']);
// Fresh server facts supplied before this implementation. A different host or current release stops the release.
const EXPECTED_MACHINE = '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b';
const EXPECTED_CURRENT = 'fix-20261105T152135Z';
const SESSION_FILE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/i;
const AGENT_FILES = ['models.json', 'knowledge.json', 'memories.json', 'skills.json', 'roles.json', 'mcp-connections.json', 'settings.json'];

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const receiptFile = name => path.join(out, name + '.json');
const exists = name => fs.existsSync(receiptFile(name));
function read(name) {
  const file = receiptFile(name);
  if (!fs.existsSync(file)) throw new Error('RECEIPT_MISSING_' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function save(name, value, { replace = false } = {}) {
  fs.mkdirSync(out, { recursive: true });
  const file = receiptFile(name);
  if (fs.existsSync(file) && !replace) throw new Error('RECEIPT_ALREADY_EXISTS');
  const result = { observedAt: new Date().toISOString(), ...value };
  fs.writeFileSync(file, JSON.stringify(result, null, 2), { flag: replace ? 'w' : 'wx' });
  console.log(JSON.stringify(result));
  return result;
}
function writeExclusive(name, value) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2), { flag: 'wx' });
}
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error('LOCAL_LINK_NOT_ALLOWED');
    if (entry.isDirectory()) return walk(full).map(name => entry.name + '/' + name);
    if (entry.isFile()) return [entry.name];
    throw new Error('UNEXPECTED_LOCAL_ENTRY');
  });
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function recordFiles(names) {
  return names.sort().map(name => {
    const file = path.join(h.root, name);
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error('SOURCE_FILE_MISSING');
    return { name, bytes: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
  });
}
function assertSources(baseline) {
  for (const file of baseline) {
    const stat = fs.statSync(path.join(h.root, file.name));
    if (stat.size !== file.bytes || stat.mtimeMs !== file.mtimeMs || stat.ctimeMs !== file.ctimeMs) throw new Error('SOURCE_CHANGED_AFTER_PREPARE');
  }
}
function remote(mode, payload, timeout = 180000) {
  let source = fs.readFileSync(path.join(__dirname, 'full-release.py'), 'utf8');
  if (!source.includes('__FULL_RELEASE_PAYLOAD__')) throw new Error('REMOTE_PAYLOAD_PLACEHOLDER_MISSING');
  source = source.replace('__FULL_RELEASE_PAYLOAD__', () => JSON.stringify(JSON.stringify({ mode, ...payload })));
  return JSON.parse(h.python(source, timeout));
}

function prepare(apiArg, distArg) {
  const pre = read('01-preflight');
  if (!pre.ok || pre.machineFingerprint !== EXPECTED_MACHINE || pre.releaseId !== EXPECTED_CURRENT || pre.publicUrl !== PUBLIC_ORIGIN) throw new Error('PREFLIGHT_BASELINE_MISMATCH');
  if (!apiArg || !distArg) throw new Error('API_BUILD_AND_FRONTEND_DIST_REQUIRED');
  const api = path.resolve(apiArg), dist = path.resolve(distArg), agent = path.join(h.root, 'agent'), deploy = path.join(__dirname);
  for (const file of ['Yfn.Workbench.Api.dll', 'Yfn.Workbench.Api.deps.json', 'Yfn.Workbench.Api.runtimeconfig.json']) {
    if (!fs.existsSync(path.join(api, file))) throw new Error('API_BUILD_FILE_MISSING');
  }
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('FRONTEND_BUILD_FILE_MISSING');
  const built = fs.statSync(path.join(api, 'Yfn.Workbench.Api.dll')).mtimeMs;
  const webBuilt = fs.statSync(path.join(dist, 'index.html')).mtimeMs;
  const backendSources = ['Program.cs', 'Yfn.Workbench.Api.csproj', 'packages.lock.json', ...['Modules', 'Infrastructure'].flatMap(folder => walk(path.join(h.root, 'backend', folder)).filter(name => name.endsWith('.cs')).map(name => folder + '/' + name))].filter(name => fs.existsSync(path.join(h.root, 'backend', name)));
  const webSources = [...['src', 'public'].flatMap(folder => walk(path.join(h.root, 'frontend', folder)).map(name => folder + '/' + name)), 'package.json', 'package-lock.json', 'vite.config.ts', 'index.html', 'tsconfig.json'].filter(name => fs.existsSync(path.join(h.root, 'frontend', name)));
  const agentSources = [...walk(path.join(agent, 'src')).filter(name => name.endsWith('.mjs')).map(name => 'src/' + name), 'package.json', 'package-lock.json', '.npmrc'];
  const webFreshness = webSources.filter(name => !BUILD_FRESHNESS_EXEMPT.has('frontend/' + name));
  if (backendSources.some(name => fs.statSync(path.join(h.root, 'backend', name)).mtimeMs > built)) throw new Error('API_BUILD_OLDER_THAN_SOURCE');
  if (webFreshness.some(name => fs.statSync(path.join(h.root, 'frontend', name)).mtimeMs > webBuilt)) throw new Error('FRONTEND_BUILD_OLDER_THAN_SOURCE');
  const baseline = recordFiles([
    ...backendSources.map(name => 'backend/' + name),
    ...webSources.map(name => 'frontend/' + name),
    ...agentSources.map(name => 'agent/' + name),
    'deploy/server-workbench/nginx-full.conf',
    'deploy/server-workbench/yfn-workbench-agent.service'
  ]);
  writeExclusive('source-baseline.json', baseline);
  assertSources(baseline);

  const deps = readJson(path.join(api, 'Yfn.Workbench.Api.deps.json'));
  const runtime = Object.values(deps.targets[deps.runtimeTarget.name]).flatMap(item => Object.keys(item.runtime || {})).filter(name => name.endsWith('.dll')).map(name => path.basename(name));
  const backend = [...new Set(['Yfn.Workbench.Api.dll', 'Yfn.Workbench.Api.deps.json', 'Yfn.Workbench.Api.runtimeconfig.json', ...runtime])].sort();
  const frontend = walk(dist).sort();
  if (frontend.some(name => name !== 'mcp/catalog.json' && !/^([A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(html|js|css|svg|png|jpg|jpeg|ico|woff2?)$/.test(name))) throw new Error('UNEXPECTED_FRONTEND_ARTIFACT');
  if (!agentSources.includes('src/main.mjs') || !agentSources.includes('src/server.mjs')) throw new Error('AGENT_ENTRY_MISSING');
  const releaseId = 'full-' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const stage = path.join(out, 'stage');
  if (fs.existsSync(stage)) throw new Error('FULL_RELEASE_STAGE_ALREADY_EXISTS');
  const artifacts = [
    ...backend.map(name => ({ folder: 'backend', source: api, name })),
    ...frontend.map(name => ({ folder: 'frontend', source: dist, name })),
    ...agentSources.map(name => ({ folder: 'agent', source: agent, name })),
    ...['nginx-full.conf', 'yfn-workbench-agent.service'].map(name => ({ folder: 'deploy', source: deploy, name }))
  ];
  const files = [];
  for (const artifact of artifacts) {
    const target = path.join(stage, artifact.folder, artifact.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(artifact.source, artifact.name), target);
    files.push({ name: artifact.folder + '/' + artifact.name, bytes: fs.statSync(target).size, sha256: hash(fs.readFileSync(target)) });
  }
  fs.writeFileSync(path.join(stage, 'release-manifest.json'), JSON.stringify({ releaseId, files }, null, 2));
  const publicArchive = path.join(out, 'release.tar.gz');
  const tar = cp.spawnSync('tar.exe', ['-czf', publicArchive, '-C', stage, '.'], { encoding: 'utf8' });
  if (tar.status !== 0) throw new Error('FULL_RELEASE_ARCHIVE_FAILED');

  const privateRoot = path.join(h.root, 'private');
  const adminFile = path.join(privateRoot, 'admin-login.json');
  const agentPrivate = path.join(privateRoot, 'agent');
  if (!fs.existsSync(adminFile) || !fs.statSync(adminFile).isFile()) throw new Error('LOCAL_ADMIN_LOGIN_MISSING');
  if (!fs.existsSync(agentPrivate) || !fs.statSync(agentPrivate).isDirectory()) throw new Error('LOCAL_AGENT_PRIVATE_MISSING');
  const admin = readJson(adminFile);
  for (const field of ['version', 'algorithm', 'iterations', 'username', 'salt', 'hash']) if (admin[field] === undefined) throw new Error('ADMIN_LOGIN_FILE_INVALID');
  const runtimeSource = readJson(path.join(agentPrivate, 'runtime.json'));
  if (!runtimeSource || runtimeSource.port !== 5091 || typeof runtimeSource.internalKey !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(runtimeSource.internalKey)) throw new Error('AGENT_RUNTIME_INVALID');
  const adaptedRuntime = { ...runtimeSource, allowedOrigins: [PUBLIC_ORIGIN] };
  const privateStage = path.join(privateOut, 'stage');
  const privateArchive = path.join(privateOut, 'private-config.tar.gz');
  fs.mkdirSync(privateOut, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(privateOut, 0o700); } catch {}
  if (fs.existsSync(privateStage)) throw new Error('FULL_RELEASE_PRIVATE_STAGE_ALREADY_EXISTS');
  if (fs.existsSync(privateArchive)) throw new Error('FULL_RELEASE_PRIVATE_ARCHIVE_ALREADY_EXISTS');
  const agentModels = path.join(agentPrivate, 'models.json');
  if (!fs.existsSync(agentModels) || !fs.statSync(agentModels).isFile()) throw new Error('AGENT_MODELS_REQUIRED');
  const parsedPrivate = { runtime: adaptedRuntime };
  const runtimeText = JSON.stringify(adaptedRuntime, null, 2) + '\n';
  let privateFiles;
  try {
    fs.mkdirSync(path.join(privateStage, 'agent', 'sessions'), { recursive: true, mode: 0o700 });
    const writePrivate = (relative, data) => {
      const target = path.join(privateStage, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.writeFileSync(target, data, { mode: 0o600 });
    };
    writePrivate('admin-login.json', fs.readFileSync(adminFile));
    writePrivate('agent/runtime.json', runtimeText);
    for (const name of AGENT_FILES) {
      const file = path.join(agentPrivate, name);
      if (!fs.existsSync(file)) continue;
      if (!fs.statSync(file).isFile()) throw new Error('AGENT_PRIVATE_FILE_INVALID');
      const data = fs.readFileSync(file);
      parsedPrivate[name] = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
      writePrivate('agent/' + name, data);
    }
    const sessions = path.join(agentPrivate, 'sessions');
    if (fs.existsSync(sessions)) {
      for (const name of fs.readdirSync(sessions)) {
        if (!SESSION_FILE.test(name)) continue;
        const file = path.join(sessions, name);
        if (!fs.statSync(file).isFile()) throw new Error('AGENT_SESSION_FILE_INVALID');
        const data = fs.readFileSync(file);
        JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
        writePrivate('agent/sessions/' + name, data);
      }
    }
    privateFiles = walk(privateStage).sort().map(name => {
      const data = fs.readFileSync(path.join(privateStage, name));
      return { name, bytes: data.length, sha256: hash(data) };
    });
    fs.writeFileSync(path.join(privateStage, 'full-release-private-manifest.json'), JSON.stringify({ releaseId, files: privateFiles }, null, 2));
    const privateTar = cp.spawnSync('tar.exe', ['-czf', privateArchive, '-C', privateStage, '.'], { encoding: 'utf8' });
    if (privateTar.status !== 0) throw new Error('FULL_RELEASE_PRIVATE_ARCHIVE_FAILED');
    try { fs.chmodSync(privateArchive, 0o600); } catch {}
  } finally {
    // The staging tree only ever exists under private/; it is removed on success and on any preparation error.
    // The transported private archive is retained in private/ until the parent confirms the release and deletes it.
    fs.rmSync(privateStage, { recursive: true, force: true });
  }

  const secretValues = new Set();
  const collect = value => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (/^(apiKey|secret|token|password|internalKey)$/i.test(key) && typeof item === 'string' && item.length >= 8) secretValues.add(item);
      collect(item);
    }
  };
  collect(parsedPrivate);
  for (const key of ['salt', 'hash']) if (typeof admin[key] === 'string' && admin[key].length >= 8) secretValues.add(admin[key]);
  for (const name of walk(stage)) {
    const data = fs.readFileSync(path.join(stage, name));
    for (const secret of secretValues) {
      if (data.includes(Buffer.from(secret))) {
        console.error('SECRET_FOUND_IN_PUBLIC_ARTIFACT_PATH ' + name);
        throw new Error('SECRET_FOUND_IN_PUBLIC_ARTIFACT');
      }
    }
  }

  save('02-prepared', {
    ok: true,
    releaseId,
    previousRelease: pre.releaseId,
    machineFingerprint: pre.machineFingerprint,
    publicArchiveSha256: hash(fs.readFileSync(publicArchive)),
    publicArchiveBytes: fs.statSync(publicArchive).size,
    privateArchiveSha256: hash(fs.readFileSync(privateArchive)),
    privateArchiveBytes: fs.statSync(privateArchive).size,
    privateArchiveMode: '0600',
    privateArchiveLocation: 'private/deployment/full-release-20261109/private-config.tar.gz',
    privateStagingRemoved: !fs.existsSync(privateStage),
    artifactCount: files.length,
    privateFileCount: privateFiles.length,
    privateEntries: privateFiles.map(file => file.name),
    indexSha256: hash(fs.readFileSync(path.join(stage, 'frontend/index.html'))),
    apiSha256: hash(fs.readFileSync(path.join(stage, 'backend/Yfn.Workbench.Api.dll'))),
    agentLockSha256: hash(fs.readFileSync(path.join(stage, 'agent/package-lock.json'))),
    runtimeSourceSha256: hash(fs.readFileSync(path.join(agentPrivate, 'runtime.json'))),
    runtimeSha256: hash(Buffer.from(runtimeText)),
    adminLoginSha256: hash(fs.readFileSync(adminFile)),
    allowedOrigins: [PUBLIC_ORIGIN],
    buildFreshness: { tested: webFreshness.length, exempted: ['frontend/vite.config.ts'], reason: 'vite.config.ts only wires the local Vite auth gate and contributes no vite build output; it stays in source-baseline' },
    secretScan: { scannedFiles: files.length, found: 0 },
    reusedBuild: true
  });
}

function uploadArchive(data, digestValue, machineFingerprint, releaseId, fileName) {
  const dest = '/opt/yfn-workbench/incoming/' + fileName;
  const source = `import sys,hashlib,pathlib,os,json\nassert hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==${JSON.stringify(machineFingerprint)}\nb=sys.stdin.buffer.read()\nassert hashlib.sha256(b).hexdigest()==${JSON.stringify(digestValue)}\np=pathlib.Path(${JSON.stringify(dest)})\nif p.exists():\n    assert hashlib.sha256(p.read_bytes()).hexdigest()==${JSON.stringify(digestValue)},'EXISTING_INCOMING_DIFFERS'\n    os.chmod(p,0o600)\n    print(json.dumps({'ok':True,'reused':True,'bytes':len(b)}))\nelse:\n    fd=os.open(str(p),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)\n    with os.fdopen(fd,'wb') as f:f.write(b)\n    os.chmod(p,0o600)\n    print(json.dumps({'ok':True,'reused':False,'bytes':len(b)}))`;
  const quoted = "'" + source.replace(/'/g, "'\\''") + "'";
  const ack = JSON.parse(h.ssh(data, ['sudo', '-n', 'python3', '-c', quoted], 300000));
  if (!ack.ok) throw new Error('UPLOAD_NOT_CONFIRMED');
  return { ...ack, releaseId, fileName };
}

function upload() {
  const prepared = read('02-prepared'), baseline = read('01-preflight');
  if (!prepared.ok) throw new Error('PREPARED_RECEIPT_INVALID');
  assertSources(read('source-baseline'));
  const publicData = fs.readFileSync(path.join(out, 'release.tar.gz'));
  if (hash(publicData) !== prepared.publicArchiveSha256) throw new Error('PUBLIC_ARCHIVE_CHANGED');
  const publicAck = uploadArchive(publicData, prepared.publicArchiveSha256, baseline.machineFingerprint, prepared.releaseId, prepared.releaseId + '.tar.gz');
  if (exists('03-upload-public')) {
    const prior = read('03-upload-public');
    if (prior.releaseId !== prepared.releaseId || prior.archiveSha256 !== prepared.publicArchiveSha256) throw new Error('PUBLIC_UPLOAD_RECEIPT_MISMATCH');
    console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'upload-public', remote: publicAck }));
  } else {
    save('03-upload-public', { ok: true, phase: 'upload-public', archiveSha256: prepared.publicArchiveSha256, bytes: publicData.length, remote: publicAck, serverMode: '0600' });
  }
  const privatePath = path.join(privateOut, 'private-config.tar.gz');
  if (!fs.existsSync(privatePath)) throw new Error('PRIVATE_ARCHIVE_MISSING');
  const privateData = fs.readFileSync(privatePath);
  if (hash(privateData) !== prepared.privateArchiveSha256) throw new Error('PRIVATE_ARCHIVE_CHANGED');
  const privateAck = uploadArchive(privateData, prepared.privateArchiveSha256, baseline.machineFingerprint, prepared.releaseId, prepared.releaseId + '-private.tar.gz');
  if (exists('04-upload-private')) {
    const prior = read('04-upload-private');
    if (prior.releaseId !== prepared.releaseId || prior.archiveSha256 !== prepared.privateArchiveSha256) throw new Error('PRIVATE_UPLOAD_RECEIPT_MISMATCH');
    console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'upload-private', remote: privateAck }));
  } else {
    save('04-upload-private', { ok: true, phase: 'upload-private', archiveSha256: prepared.privateArchiveSha256, bytes: privateData.length, remote: privateAck, serverMode: '0600', neverPublic: true, sourceLocation: 'private/deployment/full-release-20261109/private-config.tar.gz', retainedForReupload: true });
  }
}

async function publicCheck() {
  const checks = [];
  for (const [name, route, wanted] of [['index', '/', 200], ['login', '/login', 200], ['api-anonymous', '/api/sales/options', 401], ['agent-anonymous', '/api/agent/health', 401]]) {
    let status = 0, error = null;
    try {
      const response = await fetch(PUBLIC_ORIGIN + route, { signal: AbortSignal.timeout(12000), redirect: 'manual' });
      status = response.status;
      await response.body?.cancel();
    } catch { error = 'PUBLIC_REQUEST_FAILED_OR_TIMED_OUT'; }
    checks.push({ name, route, status, wanted, ok: status === wanted, error });
  }
  save('08-public', { ok: checks.every(check => check.ok), checks, origin: PUBLIC_ORIGIN, credentialsSent: false, tls: false, publicUserLoginTested: false }, { replace: true });
  if (!checks.every(check => check.ok)) process.exitCode = 1;
}

async function main() {
  const step = process.argv[2];
  if (step === 'preflight') {
    if (exists('01-preflight')) throw new Error('BASELINE_ALREADY_EXISTS');
    const result = remote('preflight', { machineFingerprint: EXPECTED_MACHINE, expectedCurrent: EXPECTED_CURRENT, publicUrl: PUBLIC_ORIGIN }, 180000);
    if (!result.ok || result.machineFingerprint !== EXPECTED_MACHINE || result.releaseId !== EXPECTED_CURRENT || result.privateLink !== '/opt/yfn-workbench/shared/private/api') throw new Error('PREFLIGHT_IDENTITY_MISMATCH');
    save('01-preflight', result);
    return;
  }
  if (step === 'prepare') { prepare(process.argv[3], process.argv[4]); return; }
  if (step === 'upload') { upload(); return; }
  if (step === 'configure') {
    if (!exists('03-upload-public') || !exists('04-upload-private')) throw new Error('UPLOAD_RECEIPTS_REQUIRED');
    if (exists('05-configured') && read('05-configured').ok) { console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'configure' })); return; }
    const result = remote('configure', { prepared: read('02-prepared'), baseline: read('01-preflight'), publicOrigin: PUBLIC_ORIGIN }, 600000);
    save('05-configured', result, { replace: exists('05-configured') });
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (step === 'activate') {
    if (!read('05-configured').ok) throw new Error('CONFIGURED_RECEIPT_REQUIRED');
    const prior = exists('06-activated') ? read('06-activated') : null;
    if (prior?.ok) { console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'activate' })); return; }
    const result = remote('activate', { prepared: read('02-prepared'), baseline: read('01-preflight'), configured: read('05-configured') }, 300000);
    save('06-activated', result, { replace: Boolean(prior) });
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (step === 'verify') {
    if (!read('06-activated').ok) throw new Error('ACTIVATED_RECEIPT_REQUIRED');
    const prior = exists('07-verified') ? read('07-verified') : null;
    if (prior?.ok) { console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'verify' })); return; }
    const result = remote('verify', { prepared: read('02-prepared'), baseline: read('01-preflight'), configured: read('05-configured') }, 300000);
    save('07-verified', result, { replace: Boolean(prior) });
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (step === 'public') { await publicCheck(); return; }
  throw new Error('UNKNOWN_FULL_RELEASE_STEP');
}

main().catch(error => {
  // Only the private staging tree is disposable; the transported private archive is retained until the parent cleans it.
  try { fs.rmSync(path.join(privateOut, 'stage'), { recursive: true, force: true }); } catch {}
  // A leftover tmp/private-stage from an earlier build of this script would hold carried private configuration.
  try { fs.rmSync(path.join(out, 'private-stage'), { recursive: true, force: true }); } catch {}
  console.error(/^[A-Z0-9_]+$/.test(error.message) ? error.message : 'FULL_RELEASE_FAILED_DETAILS_REDACTED_CHECK_STATE_BEFORE_RETRY');
  process.exitCode = 1;
});
