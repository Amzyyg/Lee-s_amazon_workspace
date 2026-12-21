'use strict';
// Hozelock PO tool: server steps. Reuses the saved-host SSH transport of deploy/server-workbench/run.cjs.
// Steps: probe (local TCP check, no SSH), preflight (read-only), apt (python3.12-venv),
// install (pack locally, upload, install + start service), verify (external HTTP + service status).
const fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const http = require('node:http'), cp = require('node:child_process');
const { root, python } = require('../server-workbench/run.cjs');
const receiptDir = path.join(root, 'tmp/hozelock-po-20261215/server');
const HOST = '42.194.143.38', PORT = 6985;
const LOCAL_PY = path.join(root, 'tools/hozelock-po/backend/.venv/Scripts/python.exe');

function save(name, value) {
  fs.mkdirSync(receiptDir, { recursive: true });
  const out = { observedAt: new Date().toISOString(), ...value };
  fs.writeFileSync(path.join(receiptDir, name + '.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

function probe(port) {
  return new Promise(resolve => {
    const s = net.connect({ host: HOST, port, timeout: 6000 });
    s.on('connect', () => { s.destroy(); resolve('open'); });
    s.on('timeout', () => { s.destroy(); resolve('timeout (security group or firewall drops)'); });
    s.on('error', e => resolve(e.code === 'ECONNREFUSED' ? 'refused (reachable, nothing listening)' : e.code));
  });
}

function get(urlPath) {
  return new Promise(resolve => {
    const req = http.get({ host: HOST, port: PORT, path: urlPath, timeout: 8000 }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: body.slice(0, 4000) }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ error: 'timeout' }); });
    req.on('error', e => resolve({ error: e.code || 'error' }));
  });
}

function pack() {
  const r = cp.spawnSync(LOCAL_PY, ['-X', 'utf8', path.join(__dirname, 'pack.py')],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000, windowsHide: true });
  if (r.status !== 0) {
    const code = String(r.stderr || '').trim().split('\n').pop();
    throw Error(/^[A-Z][A-Z0-9_]{1,60}$/.test(code) ? code : 'PACK_FAILED');
  }
  return JSON.parse(r.stdout);
}

async function main() {
  const step = process.argv[2];
  if (step === 'probe') { save('01-probe', { port6985: await probe(PORT) }); return; }
  if (step === 'preflight') {
    save('02-preflight', JSON.parse(python(fs.readFileSync(path.join(__dirname, 'preflight.py'), 'utf8'), 120000)));
    return;
  }
  if (step === 'apt') {
    save('03-apt', JSON.parse(python(fs.readFileSync(path.join(__dirname, 'apt-venv.py'), 'utf8'), 960000)));
    return;
  }
  if (step === 'install') {
    const p = pack();
    const payload = Buffer.from(JSON.stringify({ package: p.package, sha256: p.sha256, manifest: p.manifest, env: p.env })).toString('base64');
    const source = fs.readFileSync(path.join(__dirname, 'remote-install.py'), 'utf8').replace('__PAYLOAD_B64__', payload);
    const result = JSON.parse(python(source, 1200000));
    save('04-install', { package: { files: p.manifest.length, bytes: p.bytes, sha256: p.sha256, manifest: p.manifest }, result });
    return;
  }
  if (step === 'verify') {
    const status = JSON.parse(python([
      'import json, subprocess',
      "q = lambda *a: subprocess.run(list(a), capture_output=True, text=True).stdout.strip()",
      "print(json.dumps({'active': q('systemctl', 'is-active', 'hozelock-po'), 'enabled': q('systemctl', 'is-enabled', 'hozelock-po'),",
      "  'show': q('systemctl', 'show', '-p', 'NRestarts', '-p', 'MemoryCurrent', '-p', 'MemoryMax', '-p', 'ActiveEnterTimestamp', 'hozelock-po')}))",
    ].join('\n'), 60000));
    const session = await get('/api/session'), index = await get('/');
    save('05-verify', {
      port6985: await probe(PORT),
      externalSession: { status: session.status, error: session.error, body: (session.body || '').slice(0, 200) },
      externalIndex: { status: index.status, error: index.error, hasApp: (index.body || '').includes('id="app"') },
      server: status,
    });
    return;
  }
  throw Error('UNKNOWN_STEP');
}
main().catch(e => { console.error(/^[A-Z0-9_]+$/.test(e.message) ? e.message : 'DEPLOY_FAILED_DETAILS_REDACTED'); process.exitCode = 1; });
