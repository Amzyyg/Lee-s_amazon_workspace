'use strict';
// One explicit step, previously published nonsecret TXT, immutable local and remote receipts.
const fs = require('node:fs'), path = require('node:path');
const h = require('./run.cjs');
const p = require('./agent-ui-prepare.cjs');
const phases = { '01': 'preflight', '02': 'upload', '03': 'install', '04': 'activate', '05': 'verify', '05a': 'verify' };
function main() {
  const step = process.argv[2], phase = phases[step];
  if (!phase) throw Error('STEP_NOT_PREPARED');
  const commandName = step === '02' ? '02b-upload-stdin' : step === '05a' ? '05a-verify-host' : step + '-' + phase;
  const command = path.join(h.root, 'docs/release/server-workbench/agent-ui-20261113-' + commandName + '.txt');
  const receipt = path.join(p.batch, step + '-' + phase + '.json');
  if (fs.existsSync(receipt)) throw Error('RECEIPT_EXISTS_DO_NOT_REPLAY');
  const source = fs.readFileSync(command, 'utf8');
  let result;
  if (step === '02') {
    p.verifySources();
    const plan = JSON.parse(fs.readFileSync(path.join(p.batch, 'plan.json'), 'utf8'));
    const data = fs.readFileSync(path.join(p.batch, 'release.tar.gz'));
    if (data.length !== plan.archiveBytes || p.sha(data) !== plan.archiveSha256) throw Error('ARCHIVE_CHANGED');
    const bootstrap = "import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('" + data.toString('base64') + "')))\n";
    result = JSON.parse(h.python(bootstrap + source, 300000));
  } else result = JSON.parse(h.python(source, 600000));
  if (result.phase !== phase || (step === '01' && result.readOnly !== true)) throw Error('UNEXPECTED_RECEIPT_RECONCILE');
  fs.mkdirSync(p.batch, { recursive: true });
  fs.writeFileSync(receipt, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  const summary = { ...result, receipt: path.relative(h.root, receipt) };
  if (step === '01') { delete summary.publicFiles; delete summary.agentFiles; delete summary.agentPrivateFiles; }
  console.log(JSON.stringify(summary, null, 2));
  if (!result.ok) process.exitCode = 1;
}
if (require.main === module) {
  try { main(); }
  catch (error) {
    console.error(/^[A-Z0-9_]+$/.test(error.message) ? error.message : 'REMOTE_STEP_RESULT_UNKNOWN_RECONCILE_BEFORE_RETRY');
    process.exitCode = 1;
  }
}
