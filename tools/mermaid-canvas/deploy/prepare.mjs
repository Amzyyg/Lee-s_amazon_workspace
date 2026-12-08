import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { passwordHash, validateCloudConfig } from '../auth.mjs';

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = path.resolve(TOOL, '../..');
const PRIVATE = path.join(PROJECT, 'private/mermaid-canvas');
const scratch = process.env.PI_SCRATCH_DIR;
if (!scratch) throw new Error('PI_SCRATCH_DIR is required.');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const origin = 'http://42.194.143.38:47831';
await fs.mkdir(PRIVATE, { recursive: true, mode: 0o700 });
const accessPath = path.join(PRIVATE, 'cloud-access.json');
let access;
try { access = JSON.parse(await fs.readFile(accessPath, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  access = { url: origin, viewerUsername: 'viewer', viewerPassword: randomBytes(18).toString('base64url'), apiKey: randomBytes(32).toString('hex'), warning: 'HTTP is not encrypted. Keep this file private. Website login is read-only; apiKey grants writes.' };
  await fs.writeFile(accessPath, JSON.stringify(access, null, 2), { flag: 'wx', mode: 0o600 });
}
if (access.url !== origin || access.viewerUsername !== 'viewer' || typeof access.viewerPassword !== 'string' || access.viewerPassword.length < 20 || !/^[a-f0-9]{64}$/.test(access.apiKey)) throw new Error('Existing local access configuration does not match this deployment.');
const configPath = path.join(PRIVATE, 'cloud-config.json');
let config;
try { config = JSON.parse(await fs.readFile(configPath, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const salt = randomBytes(16).toString('hex');
  config = { mode: 'cloud-readonly', publicOrigin: origin, allowInsecureHttp: true, listenHost: '0.0.0.0', viewer: { username: access.viewerUsername, salt, passwordHash: await passwordHash(access.viewerPassword, salt) }, apiKeyHash: hash(access.apiKey) };
  await fs.writeFile(configPath, JSON.stringify(config, null, 2), { flag: 'wx', mode: 0o600 });
}
validateCloudConfig(config);
if (config.publicOrigin !== origin || config.apiKeyHash !== hash(access.apiKey) || config.viewer.passwordHash !== await passwordHash(access.viewerPassword, config.viewer.salt)) throw new Error('Credential hash mismatch; no automatic rotation.');

const releaseId = `canvas-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
const stage = await fs.mkdtemp(path.join(scratch, 'mermaid-release-'));
const manifest = [];
async function copy(source, relative) {
  const stat = await fs.lstat(source);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Not a regular release file: ${relative}`);
  const bytes = await fs.readFile(source);
  if (bytes.includes(Buffer.from(access.apiKey)) || bytes.includes(Buffer.from(access.viewerPassword))) throw new Error(`Credential present in public release file: ${relative}`);
  const target = path.join(stage, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, bytes);
  manifest.push({ path: relative.replaceAll('\\', '/'), bytes: bytes.length, sha256: hash(bytes) });
}
async function walk(directory, suffixes, prefix) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Release source contains a symbolic link.');
    const source = path.join(directory, entry.name), relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await walk(source, suffixes, relative);
    else if (suffixes.includes(path.extname(entry.name))) await copy(source, relative);
  }
}
for (const file of ['server.mjs', 'auth.mjs', 'package.json', 'package-lock.json', 'deploy/mermaid-canvas.service']) await copy(path.join(TOOL, file), file);
for (const file of ['index.html', 'app.js', 'styles.css', 'login.html', 'login.js']) await copy(path.join(TOOL, 'public', file), `public/${file}`);
await walk(path.join(TOOL, 'node_modules/mermaid/dist'), ['.mjs', '.js', '.css', '.woff', '.woff2'], 'node_modules/mermaid/dist');
await copy(path.join(TOOL, 'node_modules/mermaid/LICENSE'), 'node_modules/mermaid/LICENSE');
await copy(path.join(TOOL, 'node_modules/mermaid/package.json'), 'node_modules/mermaid/package.json');
await walk(path.join(TOOL, 'data'), ['.mmd'], 'seed-data');
// Cloud-only welcome text; local editing instructions and local data remain untouched.
const welcome = manifest.findIndex(item => item.path === 'seed-data/开始使用.mmd');
if (welcome >= 0) manifest.splice(welcome, 1);
await copy(path.join(TOOL, 'deploy/cloud-welcome.mmd'), 'seed-data/开始使用.mmd');
manifest.sort((a, b) => a.path.localeCompare(b.path));
const summary = { releaseId, files: manifest };
await fs.writeFile(path.join(stage, 'release-manifest.json'), JSON.stringify(summary, null, 2));
const archive = path.join(scratch, `${releaseId}.tar.gz`);
const packed = spawnSync('tar.exe', ['-czf', archive, '-C', stage, '.'], { encoding: 'utf8', windowsHide: true });
if (packed.status !== 0) throw new Error('Archive creation failed.');
const listing = spawnSync('tar.exe', ['-tzf', archive], { windowsHide: true });
if (listing.status !== 0) throw new Error('Archive listing failed.');
const allowed = new Set([...manifest.map(item => item.path), 'release-manifest.json']);
let listingVerified = false;
for (const encoding of ['utf-8', 'gb18030']) {
  try {
    const names = new TextDecoder(encoding, { fatal: true }).decode(listing.stdout).split(/\r?\n/).filter(Boolean).map(name => name.replace(/^\.\//, '')).filter(name => name && !name.endsWith('/'));
    if (names.length === allowed.size && new Set(names).size === allowed.size && names.every(name => allowed.has(name) && !/(^|\/)private\//i.test(name))) { listingVerified = true; break; }
  } catch { /* Native Windows tar may print its listing in the local code page. */ }
}
if (!listingVerified) throw new Error('Actual archive listing does not exactly match the public whitelist.');
const bytes = await fs.readFile(archive);
const receipt = { releaseId, archive, archiveBytes: bytes.length, sha256: hash(bytes), stage, fileCount: manifest.length + 1, configPath, accessPath, configSha256: hash(await fs.readFile(configPath)), publicOrigin: origin };
await fs.writeFile(path.join(scratch, 'mermaid-cloud-build.json'), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify({ releaseId, fileCount: receipt.fileCount, archiveBytes: bytes.length, sha256: receipt.sha256, secretsExcluded: true, credentialsStoredInPrivate: true }));
