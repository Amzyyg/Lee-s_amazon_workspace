// Local Windows preview only: SSH -> new database server, read-only API, Vite. No remote mutation.
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const receipt = path.join(root, 'private/local-runtime.json');
const configFile = path.join(root, 'private/backend.local.json');
const msys = p => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase());
const started = [];
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function listening(port) {
  return new Promise(resolve => {
    const s = net.createConnection({ host: '127.0.0.1', port });
    s.setTimeout(400);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => { s.destroy(); resolve(false); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
  });
}
function launch(name, executable, args, cwd, env) {
  const log = fs.openSync(path.join(root, 'private', name + '.runtime.log'), 'a');
  const child = spawn(executable, args, { cwd, env, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  child.on('error', () => {});
  started.push({ name, child });
  return child;
}
async function waitPort(child, port) {
  for (let n = 0; n < 60; n++) {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) throw Error('PROCESS_EXITED');
    if (await listening(port)) return;
    await delay(250);
  }
  throw Error('START_TIMEOUT');
}
async function main() {
  const prepare = process.argv[2] === 'prepare';
  const backendOnly = process.argv[2] === 'backend';
  const existing = backendOnly ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null;
  if (backendOnly && (existing.processes.length !== 1 || existing.processes[0].name !== 'local-web')) throw Error('BACKEND_NOT_STOPPED');
  if (!prepare && !backendOnly && fs.existsSync(receipt)) throw Error('RUNTIME_RECEIPT_EXISTS');
  if (!fs.existsSync(configFile)) {
    const db = JSON.parse(fs.readFileSync(path.join(root, 'private/postgres.local.json'), 'utf8'));
    if (!/^[a-z0-9_]+$/.test(db.database) || db.reader_user !== 'yfn_reader' || !/^[a-f0-9]{64}$/.test(db.reader_password)) throw Error('INVALID_READER_CONFIG');
    const connection = 'Host=127.0.0.1;Port=15433;Database=' + db.database + ';Username=' + db.reader_user +
      ';Password=' + db.reader_password + ';Maximum Pool Size=5;Timeout=10;Command Timeout=20;Application Name=YfnLocalPreview';
    fs.writeFileSync(configFile, JSON.stringify({ ConnectionStrings: { Workbench: connection },
      LocalPreview: { Key: crypto.randomBytes(32).toString('hex') } }, null, 2) + '\n', { flag: 'wx' });
  }
  if (prepare) { console.log('Local private reader configuration prepared; values withheld.'); return; }
  const collectionTarget = JSON.parse(fs.readFileSync(configFile, 'utf8')).Collection?.Target;
  const collectionForward = collectionTarget?.Enabled === true;
  if (collectionForward && collectionTarget.BaseUri !== 'http://127.0.0.1:15701/') throw Error('COLLECTION_FORWARD_MISMATCH');
  if (collectionForward && await listening(15701)) throw Error('PORT_IN_USE_15701');
  for (const port of (backendOnly ? [15433, 5080] : [15433, 5080, 5174])) if (await listening(port)) throw Error('PORT_IN_USE_' + port);
  const c = JSON.parse(fs.readFileSync(path.join(root, 'private/new-server/ssh.local.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (typeof c.password !== 'string' || !c.password || !/^[A-Za-z0-9][A-Za-z0-9.:-]*$/.test(c.host) || !Number.isInteger(c.port)) throw Error('INVALID_SSH_CONFIG');
  const knownHosts = path.join(root, 'private/new-server/known_hosts');
  if (!fs.existsSync(knownHosts)) throw Error('PINNED_HOST_KEY_MISSING');
  const tunnel = launch('local-db-tunnel', 'C:/Program Files/Git/usr/bin/ssh.exe', [
    '-N', '-T', '-F', '/dev/null', '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + msys(knownHosts),
    '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'HostKeyAlgorithms=ssh-ed25519', '-o', 'KexAlgorithms=curve25519-sha256',
    '-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'NumberOfPasswordPrompts=1', '-o', 'ConnectTimeout=10', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=2',
    '-L', '127.0.0.1:15433:127.0.0.1:5432',
    ...(collectionForward ? ['-L', '127.0.0.1:15701:127.0.0.1:15700'] : []),
    '-p', String(c.port), '-l', c.username, c.host,
  ], root, { ...process.env, SSH_ASKPASS_REQUIRE: 'force', SSH_ASKPASS: msys(path.join(__dirname, 'ssh-askpass.sh')), DISPLAY: 'yfn-local' });
  await waitPort(tunnel, 15433);
  if (collectionForward) await waitPort(tunnel, 15701);
  const backend = launch('local-api', path.join(root, 'private/tools/dotnet/dotnet.exe'),
    [path.join(root, 'backend/bin/Debug/net10.0/Yfn.Workbench.Api.dll'), '--urls', 'http://127.0.0.1:5080'],
    path.join(root, 'backend'), { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_CLI_TELEMETRY_OPTOUT: '1',
      DOTNET_CLI_HOME: path.join(root, 'private/tools/dotnet-home') });
  await waitPort(backend, 5080);
  if (!backendOnly) {
    const frontend = launch('local-web', process.execPath, [path.join(root, 'frontend/node_modules/vite/bin/vite.js')],
      path.join(root, 'frontend'), process.env);
    await waitPort(frontend, 5174);
  }
  const processes = [...(existing?.processes || []), ...started.map(({name,child}) => ({name,pid:child.pid}))];
  fs.writeFileSync(receipt, JSON.stringify({ startedAt: new Date().toISOString(), databaseTarget: 'new-server', processes }, null, 2) + '\n', {flag:backendOnly?'w':'wx'});
  for (const {child} of started) child.unref();
  console.log(JSON.stringify({ frontend: 'http://127.0.0.1:5174/shops', backend: 'http://127.0.0.1:5080', processes, remoteChanged:false }));
}
main().catch(error => {
  for (const {child} of started) if (child.exitCode === null && child.pid) child.kill();
  console.error(JSON.stringify({ok:false,error:/^[A-Z0-9_]+$/.test(error.message)?error.message:error.name,detailsWithheld:true}));
  process.exitCode=1;
});
