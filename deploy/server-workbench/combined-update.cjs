'use strict';
// Combined application update: existing workbench web/API/Agent plus the two authorized collector Accept fixes.
// Local orchestration only: every remote step is one explicit command, and each stateful receipt is written once with an
// exclusive flag. Nothing here is executed automatically, and no secret, private file or supplier payload is read or
// written by this file.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const h = require('./run.cjs');

const BATCH = 'combined-release-20261109';
// Test seam for the offline stub harness only; the real commands never set it.
const out = path.resolve(process.env.YFN_COMBINED_OUT || path.join(h.root, 'tmp', BATCH));
const PUBLIC_ORIGIN = 'http://42.194.143.38:18080';
// Fresh server facts supplied before this implementation. A different host stops everything.
const EXPECTED_MACHINE = '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b';
// The release that is active before this batch. Only an explicit override that the parent has verified may change it.
const EXPECTED_CURRENT = process.env.YFN_COMBINED_EXPECTED_CURRENT || 'full-20261109T060450Z';
// Single, explicit build-freshness exemption: this file only wires the local Vite auth gate and contributes no bytes to
// `vite build`. It stays recorded in the source baseline; every other build input is still tested.
const BUILD_FRESHNESS_EXEMPT = new Set(['frontend/vite.config.ts']);
const COLLECTOR_FILES = ['keyword_monitoring.py', 'market_traffic.py'];
const RECEIPT_NAMES = ['01-preflight', '02-prepared', '03-uploaded', '04-installed', '05-collector',
  '06-activated', '07-verified', '08-public'];
const SOURCE_BASELINE = '00-source-baseline';
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const receiptFile = name => path.join(out, name + '.json');
const exists = name => fs.existsSync(receiptFile(name));

// Injected transport: a stub harness replaces these two functions instead of touching child_process.
const transport = {
  python: (source, timeout) => h.python(source, timeout),
  ssh: (input, command, timeout) => h.ssh(input, command, timeout)
};

function read(name) {
  const file = receiptFile(name);
  if (!fs.existsSync(file)) throw new Error('RECEIPT_MISSING_' + name.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase());
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function save(name, value, { replace = false } = {}) {
  if (!RECEIPT_NAMES.includes(name) && name !== SOURCE_BASELINE && !name.endsWith('-error')) throw new Error('RECEIPT_NAME_NOT_ALLOWED');
  fs.mkdirSync(out, { recursive: true });
  const file = receiptFile(name);
  if (fs.existsSync(file) && !replace) throw new Error('RECEIPT_ALREADY_EXISTS_' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
  const result = { observedAt: new Date().toISOString(), ...value };
  fs.writeFileSync(file, JSON.stringify(result, null, 2), { flag: replace ? 'w' : 'wx' });
  console.log(JSON.stringify(result));
  return result;
}
function writeExclusiveFile(name, text) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name), text, { flag: 'wx' });
}
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (fs.lstatSync(full).isSymbolicLink()) throw new Error('LOCAL_LINK_NOT_ALLOWED');
    if (entry.isDirectory()) return walk(full).map(name => entry.name + '/' + name);
    if (entry.isFile()) return [entry.name];
    throw new Error('UNEXPECTED_LOCAL_ENTRY');
  });
}
function recordFiles(names) {
  return [...new Set(names)].sort().map(name => {
    const file = path.join(h.root, name);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error('SOURCE_FILE_MISSING_' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
    const stat = fs.statSync(file);
    return { name, bytes: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
  });
}
function assertSources(baseline) {
  for (const file of baseline) {
    const stat = fs.statSync(path.join(h.root, file.name));
    if (stat.size !== file.bytes || stat.mtimeMs !== file.mtimeMs || stat.ctimeMs !== file.ctimeMs) throw new Error('SOURCE_CHANGED_AFTER_PREPARE');
  }
}
function remote(mode, payload, timeout = 300000) {
  let source = fs.readFileSync(path.join(__dirname, 'combined-update.py'), 'utf8');
  if (!source.includes('__COMBINED_PAYLOAD__')) throw new Error('REMOTE_PAYLOAD_PLACEHOLDER_MISSING');
  // The callback keeps Node from interpreting `$&`, `$1` and friends in the JSON text.
  source = source.replace('__COMBINED_PAYLOAD__', () => JSON.stringify(JSON.stringify({ mode, ...payload })));
  return JSON.parse(transport.python(source, timeout));
}

function preflight() {
  if (exists('01-preflight')) throw new Error('BASELINE_ALREADY_EXISTS');
  const result = remote('preflight', { machineFingerprint: EXPECTED_MACHINE, expectedCurrent: EXPECTED_CURRENT }, 240000);
  if (!result.ok) throw new Error('PREFLIGHT_NOT_CONFIRMED');
  if (result.machineFingerprint !== EXPECTED_MACHINE) throw new Error('PREFLIGHT_HOST_MISMATCH');
  if (result.releaseId !== EXPECTED_CURRENT) throw new Error('PREFLIGHT_CURRENT_RELEASE_MISMATCH');
  if (result.privateLink !== '/opt/yfn-workbench/shared/private/api') throw new Error('PREFLIGHT_PRIVATE_LINK_MISMATCH');
  save('01-preflight', result);
}

function prepare(apiArg) {
  const pre = read('01-preflight');
  if (!pre.ok) throw new Error('PREFLIGHT_RECEIPT_INVALID');
  if (pre.machineFingerprint !== EXPECTED_MACHINE || pre.releaseId !== EXPECTED_CURRENT) throw new Error('PREFLIGHT_BASELINE_MISMATCH');
  if (!apiArg) throw new Error('API_BUILD_PATH_REQUIRED');
  if (exists('02-prepared')) throw new Error('PREPARE_ALREADY_RECORDED');
  const api = path.resolve(apiArg);
  const dist = path.join(h.root, 'frontend/dist');
  const agent = path.join(h.root, 'agent');
  const collectors = path.join(h.root, 'collectors');
  for (const name of ['Yfn.Workbench.Api.dll', 'Yfn.Workbench.Api.deps.json', 'Yfn.Workbench.Api.runtimeconfig.json']) {
    if (!fs.existsSync(path.join(api, name))) throw new Error('API_BUILD_FILE_MISSING_' + name.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase());
  }
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('FRONTEND_BUILD_FILE_MISSING');
  for (const name of COLLECTOR_FILES) {
    if (!fs.existsSync(path.join(collectors, name))) throw new Error('COLLECTOR_SOURCE_MISSING_' + name.replace(/\W+/g, '_').toUpperCase());
  }
  const built = fs.statSync(path.join(api, 'Yfn.Workbench.Api.dll')).mtimeMs;
  const webBuilt = fs.statSync(path.join(dist, 'index.html')).mtimeMs;
  const backendSources = ['Program.cs', 'Yfn.Workbench.Api.csproj', 'packages.lock.json',
    ...['Modules', 'Infrastructure'].flatMap(folder => walk(path.join(h.root, 'backend', folder))
      .filter(name => name.endsWith('.cs')).map(name => folder + '/' + name))]
    .filter(name => fs.existsSync(path.join(h.root, 'backend', name)));
  const webSources = [...['src', 'public'].flatMap(folder => walk(path.join(h.root, 'frontend', folder))
    .map(name => folder + '/' + name)), 'package.json', 'package-lock.json', 'vite.config.ts', 'index.html', 'tsconfig.json']
    .filter(name => fs.existsSync(path.join(h.root, 'frontend', name)));
  const agentSources = [...walk(path.join(agent, 'src')).filter(name => name.endsWith('.mjs')).map(name => 'src/' + name),
    'package.json', 'package-lock.json', '.npmrc'].filter(name => fs.existsSync(path.join(agent, name)));
  const collectorSources = COLLECTOR_FILES.map(name => 'collectors/' + name);
  const webFreshness = webSources.filter(name => !BUILD_FRESHNESS_EXEMPT.has('frontend/' + name));
  if (backendSources.some(name => fs.statSync(path.join(h.root, 'backend', name)).mtimeMs > built)) throw new Error('API_BUILD_OLDER_THAN_SOURCE');
  if (webFreshness.some(name => fs.statSync(path.join(h.root, 'frontend', name)).mtimeMs > webBuilt)) throw new Error('FRONTEND_BUILD_OLDER_THAN_SOURCE');
  const baseline = recordFiles([
    ...backendSources.map(name => 'backend/' + name),
    ...webSources.map(name => 'frontend/' + name),
    ...agentSources.map(name => 'agent/' + name),
    ...collectorSources
  ]);
  writeExclusiveFile(SOURCE_BASELINE + '.json', JSON.stringify(baseline, null, 2));

  const deps = JSON.parse(fs.readFileSync(path.join(api, 'Yfn.Workbench.Api.deps.json'), 'utf8'));
  const runtime = Object.values(deps.targets[deps.runtimeTarget.name])
    .flatMap(item => Object.keys(item.runtime || {})).filter(name => name.endsWith('.dll')).map(name => path.basename(name));
  const backend = [...new Set(['Yfn.Workbench.Api.dll', 'Yfn.Workbench.Api.deps.json', 'Yfn.Workbench.Api.runtimeconfig.json', ...runtime])].sort();
  const unexpected = fs.readdirSync(api).filter(name => !backend.includes(name) && !/\.pdb$/i.test(name));
  if (unexpected.length) throw new Error('UNEXPECTED_API_ARTIFACT_' + unexpected[0].replace(/[^A-Za-z0-9]+/g, '_').toUpperCase());
  for (const name of backend) if (!fs.existsSync(path.join(api, name))) throw new Error('API_DEPENDENCY_FILE_MISSING_' + name.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase());
  const frontend = walk(dist).sort();
  if (frontend.some(name => name !== 'mcp/catalog.json' && !/^([A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(html|js|css|svg|png|jpg|jpeg|ico|woff2?)$/.test(name))) throw new Error('UNEXPECTED_FRONTEND_ARTIFACT');
  if (!agentSources.includes('src/main.mjs') || !agentSources.includes('src/server.mjs') || !agentSources.includes('src/settings.mjs')) throw new Error('AGENT_ENTRY_MISSING');

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const releaseId = 'combined-' + stamp;
  const suffix = crypto.randomBytes(4).toString('hex');
  const stage = path.join(out, 'stage');
  if (fs.existsSync(stage)) throw new Error('UPDATE_STAGE_ALREADY_EXISTS');
  const artifacts = [
    ...backend.map(name => ({ folder: 'backend', source: api, name })),
    ...frontend.map(name => ({ folder: 'frontend', source: dist, name })),
    ...agentSources.map(name => ({ folder: 'agent', source: agent, name }))
  ];
  const files = [];
  for (const artifact of artifacts) {
    const target = path.join(stage, artifact.folder, artifact.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(artifact.source, artifact.name), target);
    const data = fs.readFileSync(target);
    files.push({ name: artifact.folder + '/' + artifact.name, bytes: data.length, sha256: hash(data) });
  }
  fs.writeFileSync(path.join(stage, 'release-manifest.json'), JSON.stringify({ releaseId, files }, null, 2));
  assertSources(baseline);
  const archive = path.join(out, 'release.tar.gz');
  if (fs.existsSync(archive)) throw new Error('UPDATE_ARCHIVE_ALREADY_EXISTS');
  const tar = cp.spawnSync('tar.exe', ['-czf', archive, '-C', stage, '.'], { encoding: 'utf8' });
  if (tar.status !== 0) throw new Error('UPDATE_ARCHIVE_FAILED');
  const collectorDir = path.join(out, 'collector-candidates');
  if (fs.existsSync(collectorDir)) throw new Error('COLLECTOR_CANDIDATES_ALREADY_STAGED');
  fs.mkdirSync(collectorDir, { recursive: true });
  const candidates = {};
  for (const name of COLLECTOR_FILES) {
    const data = fs.readFileSync(path.join(collectors, name));
    fs.writeFileSync(path.join(collectorDir, name), data);
    candidates[name] = { sha256: hash(data), bytes: data.length };
  }
  fs.writeFileSync(path.join(collectorDir, 'collector-manifest.json'), JSON.stringify({ files: candidates }, null, 2));
  assertSources(baseline);
  const agentFiles = {};
  for (const entry of files) if (entry.name.startsWith('agent/')) agentFiles[entry.name.slice('agent/'.length)] = entry.sha256;
  save('02-prepared', {
    ok: true,
    releaseId,
    previousRelease: pre.releaseId,
    machineFingerprint: pre.machineFingerprint,
    archiveSha256: hash(fs.readFileSync(archive)),
    archiveBytes: fs.statSync(archive).size,
    artifactCount: files.length,
    backendFileCount: backend.length,
    frontendFileCount: frontend.length,
    agentFileCount: agentSources.length,
    manifestSha256: hash(fs.readFileSync(path.join(stage, 'release-manifest.json'))),
    indexSha256: hash(fs.readFileSync(path.join(stage, 'frontend/index.html'))),
    apiSha256: hash(fs.readFileSync(path.join(stage, 'backend/Yfn.Workbench.Api.dll'))),
    agentLockSha256: hash(fs.readFileSync(path.join(stage, 'agent/package-lock.json'))),
    agentFiles,
    activeAgentLockSha256: pre.agent.lockSha256,
    collectorCandidates: Object.fromEntries(Object.entries(candidates).map(([name, entry]) => [name, entry.sha256])),
    collectorCandidateBytes: Object.fromEntries(Object.entries(candidates).map(([name, entry]) => [name, entry.bytes])),
    backupName: 'backup-combined-accept-' + stamp + '-' + suffix,
    collectorSuffix: suffix,
    buildFreshness: {
      tested: webFreshness.length,
      exempted: [...BUILD_FRESHNESS_EXEMPT],
      reason: 'vite.config.ts only wires the local Vite auth gate and contributes no vite build output; it stays in the source baseline'
    },
    privateFilesIncluded: 0,
    reusedBuild: true
  });
}

function upload() {
  const prepared = read('02-prepared');
  if (!prepared.ok) throw new Error('PREPARED_RECEIPT_INVALID');
  if (!read('01-preflight').ok) throw new Error('PREFLIGHT_RECEIPT_INVALID');
  if (exists('03-uploaded')) {
    const prior = read('03-uploaded');
    if (prior.releaseId !== prepared.releaseId || prior.archiveSha256 !== prepared.archiveSha256) throw new Error('UPLOAD_RECEIPT_MISMATCH');
    console.log(JSON.stringify({ ok: true, reusedReceipt: true, phase: 'upload', releaseId: prior.releaseId }));
    return;
  }
  const baseline = read(SOURCE_BASELINE);
  assertSources(baseline);
  const data = fs.readFileSync(path.join(out, 'release.tar.gz'));
  if (hash(data) !== prepared.archiveSha256) throw new Error('UPDATE_ARCHIVE_CHANGED');
  const dest = '/opt/yfn-workbench/incoming/' + prepared.releaseId + '.tar.gz';
  const source = `import sys,hashlib,pathlib,os,json
assert hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==${JSON.stringify(prepared.machineFingerprint)}
b=sys.stdin.buffer.read()
assert hashlib.sha256(b).hexdigest()==${JSON.stringify(prepared.archiveSha256)}
p=pathlib.Path(${JSON.stringify(dest)})
if p.exists():
    assert hashlib.sha256(p.read_bytes()).hexdigest()==${JSON.stringify(prepared.archiveSha256)},'EXISTING_UPLOAD_DIFFERS'
    os.chmod(p,0o600)
    print(json.dumps({'ok':True,'reused':True,'bytes':len(b)}))
else:
    fd=os.open(str(p),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'wb') as f:f.write(b)
    os.chmod(p,0o600)
    print(json.dumps({'ok':True,'reused':False,'bytes':len(b)}))`;
  const quoted = "'" + source.replace(/'/g, "'\\''") + "'";
  const ack = JSON.parse(transport.ssh(data, ['sudo', '-n', 'python3', '-c', quoted], 300000));
  if (!ack.ok || ack.bytes !== data.length) throw new Error('UPLOAD_NOT_CONFIRMED');
  save('03-uploaded', {
    ok: true, releaseId: prepared.releaseId, archiveSha256: prepared.archiveSha256, bytes: data.length,
    remote: { reused: Boolean(ack.reused), serverMode: '0600', path: dest },
    installed: false
  });
}

function install() {
  const prepared = read('02-prepared');
  const baseline = read('01-preflight');
  const uploaded = read('03-uploaded');
  if (uploaded.releaseId !== prepared.releaseId || uploaded.archiveSha256 !== prepared.archiveSha256) throw new Error('UPLOAD_RECEIPT_MISMATCH');
  if (exists('04-installed')) throw new Error('INSTALL_ALREADY_RECORDED');
  const result = remote('install', { prepared, baseline }, 900000);
  if (!result.ok) throw new Error('INSTALL_NOT_CONFIRMED');
  if (result.releaseId !== prepared.releaseId) throw new Error('INSTALLED_RELEASE_MISMATCH');
  save('04-installed', result);
}

function collector() {
  const prepared = read('02-prepared');
  const baseline = read('01-preflight');
  if (!read('04-installed').ok) throw new Error('INSTALLED_RECEIPT_REQUIRED');
  if (exists('05-collector')) throw new Error('COLLECTOR_ALREADY_RECORDED');
  if (exists('05-collector-error')) throw new Error('COLLECTOR_ERROR_ALREADY_RECORDED');
  const candidates = {};
  for (const name of COLLECTOR_FILES) {
    const data = fs.readFileSync(path.join(out, 'collector-candidates', name));
    if (hash(data) !== prepared.collectorCandidates[name]) throw new Error('COLLECTOR_CANDIDATE_CHANGED');
    candidates[name] = { sha256: prepared.collectorCandidates[name], bytes: data.length, base64: data.toString('base64') };
  }
  const result = remote('collector', {
    prepared, baseline, candidates,
    suffix: prepared.collectorSuffix,
    backup: prepared.backupName
  }, 300000);
  if (result.ok !== true) {
    const rejected = (result.rejected || []).map(item => ({
      name: item.name, beforeSha256: item.beforeSha256,
      changed: (item.changed || []).slice(0, 12)
    }));
    save('05-collector-error', { ok: false, code: result.code || 'COLLECTOR_REJECTED', rejected });
    process.exitCode = 1;
    return;
  }
  if (result.after && Object.keys(result.after).length !== COLLECTOR_FILES.length) throw new Error('COLLECTOR_RESULT_INCOMPLETE');
  save('05-collector', result);
}

function activate() {
  const prepared = read('02-prepared');
  const baseline = read('01-preflight');
  const installed = read('04-installed');
  const collected = read('05-collector');
  if (!installed.ok) throw new Error('INSTALLED_RECEIPT_REQUIRED');
  if (!collected.ok) throw new Error('COLLECTOR_RECEIPT_REQUIRED');
  if (exists('06-activated')) throw new Error('ACTIVATE_ALREADY_RECORDED');
  const result = remote('activate', { prepared, baseline, collector: { files: collected.after } }, 420000);
  save('06-activated', result);
  if (!result.ok) process.exitCode = 1;
}

function verify() {
  const prepared = read('02-prepared');
  const baseline = read('01-preflight');
  const collected = read('05-collector');
  if (!read('06-activated').ok) throw new Error('ACTIVATED_RECEIPT_REQUIRED');
  if (exists('07-verified')) throw new Error('VERIFY_ALREADY_RECORDED');
  const result = remote('verify', { prepared, baseline, collector: { files: collected.after } }, 420000);
  if (result.responses) {
    writeExclusiveFile('07-responses.json', JSON.stringify(result.responses, null, 2));
    delete result.responses;
  }
  save('07-verified', result);
  if (!result.ok) process.exitCode = 1;
}

async function publicCheck() {
  if (!read('06-activated').ok) throw new Error('ACTIVATED_RECEIPT_REQUIRED');
  const checks = [];
  // The gateway requires the session cookie for every /api route, so an anonymous health probe is 401 like the rest.
  // The genuine health answer is read directly from the loopback API by the verify step.
  for (const [name, route, wanted] of [['index', '/', 200], ['login', '/login', 200],
    ['api-anonymous', '/api/sales/options', 401], ['api-health-anonymous', '/api/health', 401],
    ['auth-session', '/api/auth/session', 200], ['agent-anonymous', '/api/agent/health', 401]]) {
    let status = 0;
    let error = null;
    try {
      const response = await fetch(PUBLIC_ORIGIN + route, { signal: AbortSignal.timeout(12000), redirect: 'manual' });
      status = response.status;
      await response.body?.cancel();
    } catch {
      error = 'PUBLIC_REQUEST_FAILED_OR_TIMED_OUT';
    }
    checks.push({ name, route, status, wanted, ok: status === wanted, error });
  }
  save('08-public', { ok: checks.every(check => check.ok), checks, origin: PUBLIC_ORIGIN, credentialsSent: false, tls: false, publicUserLoginTested: false }, { replace: exists('08-public') });
  if (!checks.every(check => check.ok)) process.exitCode = 1;
}

async function main(argv = process.argv) {
  const step = argv[2];
  if (step === 'preflight') { preflight(); return; }
  if (step === 'prepare') { prepare(argv[3]); return; }
  if (step === 'upload') { upload(); return; }
  if (step === 'install') { install(); return; }
  if (step === 'collector') { collector(); return; }
  if (step === 'activate') { activate(); return; }
  if (step === 'verify') { verify(); return; }
  if (step === 'public') { await publicCheck(); return; }
  throw new Error('UNKNOWN_COMBINED_STEP');
}

if (require.main === module) {
  main().catch(error => {
    console.error(/^[A-Z0-9_]+$/.test(error.message) ? error.message : 'COMBINED_UPDATE_FAILED_DETAILS_REDACTED_CHECK_STATE_BEFORE_RETRY');
    process.exitCode = 1;
  });
}

module.exports = { main, transport, out, EXPECTED_MACHINE, EXPECTED_CURRENT, BATCH };
