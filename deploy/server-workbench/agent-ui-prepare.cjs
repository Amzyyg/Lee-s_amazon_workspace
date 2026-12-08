'use strict';
// Public-only package preparation. No network, dependency installation or private output.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const zlib = require('node:zlib'), cp = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const batch = path.join(root, 'tmp/agent-ui-cloud-20261113');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(batch, name), 'utf8'));
function need(value, code) { if (!value) throw Error(code); }
function walk(folder) {
  const names = [];
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = folder + '/' + entry.name;
    need(!fs.lstatSync(path.join(root, name)).isSymbolicLink(), 'PUBLIC_LINK_NOT_ALLOWED');
    if (entry.isDirectory()) names.push(...walk(name));
    else { need(entry.isFile(), 'PUBLIC_FILE_TYPE_INVALID'); names.push(name); }
  }
  return names.sort();
}
function snapshot() {
  const files = ['frontend/src', 'frontend/public', 'agent/src'].flatMap(walk);
  for (const name of ['frontend/package.json', 'frontend/package-lock.json', 'frontend/vite.config.ts', 'frontend/index.html', 'frontend/tsconfig.json', 'frontend/tsconfig.app.json', 'frontend/tsconfig.node.json', 'agent/package.json', 'agent/package-lock.json']) if (fs.existsSync(path.join(root, name))) files.push(name);
  return files.sort().map(name => { const data = fs.readFileSync(path.join(root, name)); return { name, bytes: data.length, sha256: sha(data) }; });
}
function verifySources() {
  const baseline = read('build-source-baseline.json'), actual = snapshot(), built = read('build-verified.json');
  need(JSON.stringify(actual) === JSON.stringify(baseline), 'PRODUCTION_INPUTS_CHANGED_REBUILD_REQUIRED');
  need(sha(Buffer.from(JSON.stringify(actual))) === built.sourceFingerprint, 'BUILD_FINGERPRINT_MISMATCH');
  need(sha(fs.readFileSync(path.join(root, 'frontend/dist/index.html'))) === built.indexSha256, 'BUILT_INDEX_CHANGED');
  return built;
}
function collectSecrets(value, result) {
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' && item.length >= 8 && /secret|api.?key|password|token|internal.?key|private.?key/i.test(key)) result.add(item);
    else if (item && typeof item === 'object') collectSecrets(item, result);
  }
}
function tarFile(name, data) {
  need(Buffer.byteLength(name) < 100 && /^[A-Za-z0-9_./-]+$/.test(name) && !name.includes('..'), 'TAR_PATH_INVALID');
  const h = Buffer.alloc(512), put = (text, offset, size) => h.write(text, offset, size, 'ascii');
  put(name, 0, 100); put('0000644\0', 100, 8); put('0000000\0', 108, 8); put('0000000\0', 116, 8);
  put(data.length.toString(8).padStart(11, '0') + '\0', 124, 12); put('00000000000\0', 136, 12);
  h.fill(32, 148, 156); put('0', 156, 1); put('ustar\0', 257, 6); put('00', 263, 2);
  const sum = h.reduce((a, b) => a + b, 0); put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return Buffer.concat([h, data, Buffer.alloc((512 - data.length % 512) % 512)]);
}
function main() {
  need(!fs.existsSync(path.join(batch, 'prepared.json')), 'PACKAGE_ALREADY_PREPARED_DO_NOT_OVERWRITE');
  const built = verifySources(), pre = read('01-preflight.json');
  need(pre.ok && pre.readOnly && pre.machineFingerprint === '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b', 'PREFLIGHT_INVALID');
  need(sha(fs.readFileSync(path.join(root, 'agent/package-lock.json'))) === pre.agentLockSha256, 'LINUX_DEPENDENCY_LOCK_MISMATCH');
  const secrets = new Set();
  for (const name of ['private/agent/models.json', 'private/agent/runtime.json', 'private/new-server/ssh.local.json']) {
    if (fs.existsSync(path.join(root, name))) collectSecrets(JSON.parse(fs.readFileSync(path.join(root, name), 'utf8').replace(/^\uFEFF/, '')), secrets);
  }
  const files = {};
  for (const source of [...walk('frontend/dist'), ...walk('agent/src'), 'agent/package.json', 'agent/package-lock.json'].sort()) {
    const name = source.replace(/^frontend\/dist\//, 'frontend/');
    need(/^frontend\/(index\.html|mcp\/catalog\.json|assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))$/.test(name) || /^agent\/(src\/[A-Za-z0-9_-]+\.mjs|package(-lock)?\.json)$/.test(name), 'NONPUBLIC_PACKAGE_MEMBER');
    const data = fs.readFileSync(path.join(root, source));
    for (const secret of secrets) need(!data.includes(Buffer.from(secret)), 'LOCAL_SECRET_IN_PUBLIC_PACKAGE_DETAILS_REDACTED');
    need(!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(data.toString('utf8')), 'PRIVATE_KEY_IN_PUBLIC_PACKAGE');
    files[name] = { bytes: data.length, sha256: sha(data), source };
  }
  const releaseId = 'agent-ui-' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const manifest = { schema: 1, releaseId, scope: ['frontend', 'agent-public-runtime'], built, files: Object.fromEntries(Object.entries(files).map(([name, file]) => [name, { bytes: file.bytes, sha256: file.sha256 }])) };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const members = [...Object.entries(files).map(([name, f]) => tarFile(name, fs.readFileSync(path.join(root, f.source)))), tarFile('release-manifest.json', manifestBytes)];
  const archive = zlib.gzipSync(Buffer.concat([...members, Buffer.alloc(1024)]), { level: 9 });
  const archivePath = path.join(batch, 'release.tar.gz');
  fs.writeFileSync(archivePath, archive, { flag: 'wx' });
  const list = cp.spawnSync('tar.exe', ['-tzf', archivePath], { encoding: 'utf8', windowsHide: true });
  need(list.status === 0, 'INDEPENDENT_ARCHIVE_LIST_FAILED');
  const actual = list.stdout.trim().split(/\r?\n/).sort(), expected = [...Object.keys(files), 'release-manifest.json'].sort();
  need(JSON.stringify(actual) === JSON.stringify(expected), 'ARCHIVE_MEMBERS_MISMATCH');
  const scratch = path.join(process.env.PI_SCRATCH_DIR, 'agent-ui-package-verify'); fs.mkdirSync(scratch);
  const extracted = cp.spawnSync('tar.exe', ['-xzf', archivePath, '-C', scratch], { encoding: 'utf8', windowsHide: true });
  need(extracted.status === 0, 'INDEPENDENT_ARCHIVE_EXTRACT_FAILED');
  for (const [name, file] of Object.entries(manifest.files)) { const data = fs.readFileSync(path.join(scratch, name)); need(data.length === file.bytes && sha(data) === file.sha256, 'ARCHIVE_MEMBER_HASH_MISMATCH'); }
  need(sha(fs.readFileSync(path.join(scratch, 'release-manifest.json'))) === sha(manifestBytes), 'ARCHIVE_MANIFEST_MISMATCH');
  const plan = { schema: 1, releaseId, previous: pre.releasePath, machineFingerprint: pre.machineFingerprint, protectedConfigurationsSha256: pre.protectedConfigurationsSha256, agentPrivate: pre.agentPrivate, sessionCount: pre.sessionCount, modelMetadata: pre.modelMetadata, services: pre.services, containers: pre.containers, backendFiles: pre.publicFiles.backend, previousAgentFiles: pre.agentFiles, agentLockSha256: pre.agentLockSha256, archiveSha256: sha(archive), archiveBytes: archive.length, manifestSha256: sha(manifestBytes), manifest };
  fs.writeFileSync(path.join(batch, 'plan.json'), JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
  fs.writeFileSync(path.join(batch, 'manifest.json'), manifestBytes, { flag: 'wx' });
  const template = fs.readFileSync(path.join(__dirname, 'agent-ui-remote.py'), 'utf8');
  for (const [step, phase] of Object.entries({ '02': 'upload', '03': 'install', '04': 'activate', '05': 'verify' })) {
    const command = '# STEP ' + step + ' — ' + phase + '; execute ONLY this step from the project root.\n# node .\\deploy\\server-workbench\\agent-ui-step.cjs ' + step + '\n# Nonsecret public code and hash guards. No API/web/container restart, private upload or provider calls.\n' + template + '\nPLAN = json.loads(' + JSON.stringify(JSON.stringify(plan)) + ')\nmain(' + JSON.stringify(phase) + ', PLAN)\n';
    fs.writeFileSync(path.join(root, 'docs/release/server-workbench/agent-ui-20261113-' + step + '-' + phase + '.txt'), command, { flag: 'wx' });
  }
  const result = { ok: true, phase: 'prepared', releaseId, archiveBytes: archive.length, archiveSha256: sha(archive), publicFiles: Object.keys(files).length, frontendFiles: Object.keys(files).filter(n => n.startsWith('frontend/')).length, agentFiles: Object.keys(files).filter(n => n.startsWith('agent/')).length, sourceFiles: snapshot().length, privateFilesUploaded: 0, localSecretScanPassed: true, independentArchiveVerification: true, linuxDependencyLockCompatible: true };
  fs.writeFileSync(path.join(batch, 'prepared.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify(result, null, 2));
}
module.exports = { verifySources, sha, root, batch };
if (require.main === module) { try { main(); } catch (e) { console.error(/^[A-Z0-9_]+$/.test(e.message) ? e.message : 'LOCAL_PREPARATION_FAILED_DETAILS_REDACTED'); process.exitCode = 1; } }
