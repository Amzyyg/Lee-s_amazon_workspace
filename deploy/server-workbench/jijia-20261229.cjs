'use strict';

// Coordinator only. All remote phases require the approved transport checkout.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const releaseDir = path.join(root, 'docs/release/jijia-live-20261229');
const localDir = path.join(root, 'tmp/dec29-jijia-live');
const receiptDir = path.join(localDir, 'receipts');
const helperPath = 'deploy/server-workbench/run.cjs';
const phases = [
  '01-preflight', '02-upload', '03-stage', '04-canary',
  '05-cutover', '06-verify', '07-revert',
];
const publicPhase = '09-public';
const candidate = 'jijia-live-20261229-r1';
const rollbackTarget = 'console-a-20261229-r1';
const uploadBootstrap = "import hashlib,sys\n" +
  "size=int(sys.argv[1])\n" +
  "if not 0 < size <= 65536: raise SystemExit(2)\n" +
  "code=sys.stdin.buffer.read(size)\n" +
  "if len(code)!=size or hashlib.sha256(code).hexdigest()!=sys.argv[2]: raise SystemExit(2)\n" +
  "exec(compile(code,'<approved-upload>','exec'))\n";
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const releasePattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const failurePattern = /^[A-Z][A-Z0-9_]{1,95}$/;
const sourcePattern = /^[a-f0-9]{40}$/;
const sha = data => createHash('sha256').update(data).digest('hex');
const receiptFile = (name, suffix = '.json') => path.join(receiptDir, name + suffix);
const entryPoint = name => 'phase_' + name.slice(0, 2);

function requireThat(condition, code) {
  if (!condition) throw new Error(code);
}

function readPlain(file, maximum, code) {
  const info = fs.lstatSync(file);
  requireThat(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= maximum &&
    fs.realpathSync(file) === file, code);
  const bytes = fs.readFileSync(file);
  requireThat(bytes.length === info.size, code);
  return bytes;
}

function source(name) {
  const file = path.join(releaseDir, name + '.txt');
  const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(readPlain(file, 64 * 1024, 'STEP_PATH_CHANGED'));
  requireThat(!value.startsWith('\ufeff') && !value.includes('\0'), 'STEP_TEXT_INVALID');
  return value.replace(/\r\n/g, '\n');
}

function program(name) {
  if (name === publicPhase || name === phases[0]) return source(name);
  const shared = name === phases[1] || name === phases[2] ? [] : [phases[2]];
  if (name === phases[6]) shared.push(phases[4]);
  return [phases[0], ...shared, name].map(source).join('\n');
}

function check(name, code) {
  const validator = "import ast,sys\ns=sys.stdin.buffer.read().decode('utf-8')\ncompile(s,sys.argv[1],'exec')\n" +
    "tree=ast.parse(s)\n" +
    "kind=sys.argv[2]\n" +
    "if kind!='public': assert len([n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name==kind])==1\n" +
    "if kind=='phase_04':\n" +
    "    workers=[n for n in tree.body if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='CANARY_CODE']\n" +
    "    assert len(workers)==1\n" +
    "    worker=ast.literal_eval(workers[0].value)\n" +
    "    compile(worker,'<canary-worker>','exec')\n" +
    "    probes=[n for n in ast.parse(worker).body if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='ISOLATION_PROBE']\n" +
    "    assert len(probes)==1\n" +
    "    compile(ast.literal_eval(probes[0].value),'<canary-isolation-probe>','exec')\n" +
    "if len(sys.argv)>3: compile(sys.argv[3],'<upload-bootstrap>','exec')\n";
  const isPublic = name === publicPhase;
  const args = ['-I', '-B', '-c', validator, name + '.txt', isPublic ? 'public' : entryPoint(name)];
  if (name === phases[1]) args.push(uploadBootstrap);
  const result = spawnSync('python', args, {
    input: isPublic ? code : remoteProgram(name, code, {}),
    encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  requireThat(!result.error, 'PYTHON_SYNTAX_CHECK_UNAVAILABLE');
  requireThat(result.status === 0, 'STEP_SYNTAX_INVALID_' + name.slice(0, 2));
}

function remoteProgram(name, code, ctx) {
  const state = Buffer.from(JSON.stringify(ctx)).toString('base64');
  const start = "import base64, hashlib, json, sys\nfrom pathlib import Path\nsys.dont_write_bytecode=True\n" +
    "class StepError(Exception):\n    pass\n" +
    "def require_that(condition, code):\n    if not condition:\n        raise StepError(code)\n";
  const end = "\ntry:\n" +
    "    ctx = json.loads(base64.b64decode('" + state + "'))\n" +
    "    host = hashlib.sha256(Path('/etc/machine-id').read_bytes()).hexdigest()\n" +
    "    require_that(host == BASELINE['machineFingerprint'], 'REMOTE_HOST_CHANGED')\n" +
    "    if ctx['baseline'] is not None:\n" +
    "        require_that(all(ctx['baseline'].get(key) == value for key, value in BASELINE.items()), 'PINNED_BASELINE_CHANGED')\n" +
    "    result = " + entryPoint(name) + "(ctx)\n" +
    "    print(json.dumps(dict(result, ok=True, machineFingerprint=host)))\n" +
    "except StepError as exc:\n    print(json.dumps(dict(ok=False, error=str(exc))))\n" +
    "except Exception:\n    print(json.dumps(dict(ok=False, error='REMOTE_STEP_FAILED_DETAILS_REDACTED')))\n";
  return start + code + '\n' + end;
}

function existingTransport(transportRoot) {
  const approvedRoot = fs.realpathSync(transportRoot);
  const helper = path.join(approvedRoot, helperPath);
  const pinnedHelpers = [
    [helperPath, 'd9d575b1db67f3813f9889cd7f2edd1bda8809f28d0149a1f45a2cc58e3eb17e'],
    ['deploy/server-workbench/ssh-askpass.sh', '2f68174ac2dbbc28217a4efece29f9cd885c1b97f600f0025a065b0a1a9f37d7'],
  ];
  const lfBytes = file => Buffer.from(fs.readFileSync(file, 'latin1').replace(/\r\n/g, '\n'), 'latin1');
  for (const [file, digest] of pinnedHelpers) {
    const candidate = path.join(approvedRoot, file);
    const checkout = path.join(root, file);
    requireThat(fs.realpathSync(candidate) === candidate && fs.realpathSync(checkout) === checkout,
      'TRANSPORT_HELPER_CHANGED');
    const approved = lfBytes(candidate);
    requireThat(sha(approved) === digest && approved.equals(lfBytes(checkout)), 'TRANSPORT_HELPER_CHANGED');
  }
  return require(helper);
}

function options(name, args) {
  const parsed = {};
  while (args.length) {
    const key = args.shift();
    if (key === '--resume-revert') {
      requireThat(name === phases[6] && !parsed[key], 'STEP_ARGUMENT_INVALID');
      parsed[key] = true;
      continue;
    }
    const value = args.shift();
    requireThat(value && (key === '--transport-root' || key === '--authorize-revert' || key === '--payload') &&
      !Object.hasOwn(parsed, key), 'STEP_ARGUMENT_INVALID');
    parsed[key] = value;
  }
  requireThat(parsed['--transport-root'], 'TRANSPORT_ROOT_REQUIRED');
  requireThat(name === phases[6] ? parsed['--authorize-revert'] === rollbackTarget :
    !parsed['--authorize-revert'], 'REVERT_AUTHORIZATION_REQUIRED');
  requireThat(!parsed['--payload'] ||
    name === phases[1] && path.resolve(parsed['--payload']) === path.join(localDir, 'payload.tar.gz'),
    'PAYLOAD_PATH_INVALID');
  return { transportRoot: path.resolve(parsed['--transport-root']), resumeRevert: Boolean(parsed['--resume-revert']) };
}

function readAttempt(name, file) {
  const attempt = JSON.parse(readPlain(file, 65536, 'ATTEMPT_PATH_CHANGED'));
  requireThat(attempt.phase === name && attempt.sourceSha256 === sha(program(name)), 'PREREQUISITE_ATTEMPT_INVALID');
  return attempt;
}

function readReceipt(name) {
  const record = JSON.parse(readPlain(receiptFile(name), 65536, 'RECEIPT_PATH_CHANGED'));
  const attempt = readAttempt(name, receiptFile(name, '.attempt.json'));
  requireThat(record.ok === true && record.phase === name &&
    isDigest(record.machineFingerprint) && record.sourceSha256 === attempt.sourceSha256, 'PREREQUISITE_RECEIPT_INVALID');
  return record;
}

function context(name) {
  const index = phases.indexOf(name);
  if (index === 0) return { baseline: null, previous: null };
  const receipts = phases.slice(0, index === 6 ? 4 : index).map(readReceipt);
  const baseline = receipts[0];
  requireThat(receipts.every(item => item.machineFingerprint === baseline.machineFingerprint),
    'PREREQUISITE_HOST_CHANGED');
  if (index === 6) {
    const canary = receipts.at(-1);
    if (exists(receiptFile(phases[4]))) {
      const cutover = readReceipt(phases[4]);
      requireThat(cutover.cutoverPassed === true &&
        ['machineFingerprint', 'release', 'manifestSha256', 'businessUnitSha256', 'artifactSha256']
          .every(key => cutover[key] === canary[key]), 'REVERT_CUTOVER_RECEIPT_CHANGED');
    } else {
      readAttempt(phases[4], receiptFile(phases[4], '.attempt.json'));
    }
  }
  return { baseline, previous: receipts.at(-1) };
}

const counters = [
  'freeReleaseBytes', 'freeStageBytes', 'availableMemoryBytes', 'releaseBytes',
  'agentActive', 'agentConnections', 'brokerPid', 'files', 'bytes',
];
const flags = [
  'apiHealthy', 'gatewayHealthy', 'privateLinkVerified', 'brokerHealthy', 'settingsWritable',
  'staged', 'canaryPassed', 'authHostPassed', 'internalDataPassed', 'jijiaUnconfigured',
  'cutoverPassed', 'verified', 'restored', 'tasksInterrupted', 'jijiaSettingsPassed',
];
const digests = [
  'machineFingerprint', 'manifestSha256', 'apiSha256', 'frontendSha256', 'businessSha256',
  'apiUnitSha256', 'businessUnitSha256', 'webUnitSha256', 'gatewaySha256', 'brokerUnitSha256',
  'brokerRuntimeSha256', 'hostSettingsSha256', 'artifactSha256',
];

function receipt(name, result, ctx, sourceSha256) {
  requireThat(result?.ok === true && isDigest(result.machineFingerprint) &&
    (!ctx.baseline || result.machineFingerprint === ctx.baseline.machineFingerprint), 'STEP_RESULT_INVALID');
  const clean = { ok: true, phase: name, observedAt: new Date().toISOString(), sourceSha256 };
  for (const key of digests) if (isDigest(result[key])) clean[key] = result[key];
  for (const key of counters) {
    if (Number.isSafeInteger(result[key]) && result[key] >= 0) clean[key] = result[key];
  }
  for (const key of flags) if (typeof result[key] === 'boolean') clean[key] = result[key];
  for (const key of ['release', 'brokerRelease']) {
    if (typeof result[key] === 'string' && releasePattern.test(result[key])) clean[key] = result[key];
  }
  const index = phases.indexOf(name);
  requireThat(clean.release === (index === 0 || index === 6 ? rollbackTarget : candidate) &&
    isDigest(clean.manifestSha256), 'RELEASE_RESULT_INCOMPLETE');
  if (index === 0) {
    requireThat(digests.filter(key => key !== 'artifactSha256').every(key => isDigest(clean[key])) &&
      clean.brokerRelease && clean.brokerPid > 0 && clean.agentActive === 0 && clean.agentConnections === 0 &&
      flags.slice(0, 5).every(key => clean[key] === true), 'PREFLIGHT_RESULT_INCOMPLETE');
  } else if (index === 1) {
    requireThat(clean.artifactSha256 === ctx.upload.sha256 && clean.manifestSha256 === ctx.upload.manifestSha256 &&
      clean.bytes === ctx.upload.bytes && clean.files === ctx.upload.files, 'UPLOAD_RESULT_INCOMPLETE');
  } else if (index === 6) {
    requireThat(clean.restored === true && clean.manifestSha256 === ctx.baseline.manifestSha256 &&
      clean.businessUnitSha256 === ctx.baseline.businessUnitSha256 && clean.brokerPid === ctx.baseline.brokerPid &&
      flags.slice(0, 5).every(key => clean[key] === true) && typeof clean.tasksInterrupted === 'boolean' &&
      result.recoveryCode === (clean.tasksInterrupted ? 'REVERT_RESTORED_TASKS_INTERRUPTED' : 'REVERT_RESTORED'),
      'REVERT_RESULT_INCOMPLETE');
    clean.recoveryCode = result.recoveryCode;
  } else {
    requireThat(clean.artifactSha256 === ctx.previous.artifactSha256 && clean.privateLinkVerified === true &&
      clean.brokerRuntimeSha256 === ctx.baseline.brokerRuntimeSha256 && isDigest(clean.businessUnitSha256),
      'RELEASE_IDENTITY_RESULT_INCOMPLETE');
    if (index >= 3) {
      requireThat(clean.manifestSha256 === ctx.previous.manifestSha256 &&
        clean.businessUnitSha256 === ctx.previous.businessUnitSha256, 'RELEASE_RESULT_CHANGED');
    }
    const required = [
      ['staged'],
      ['staged', 'canaryPassed', 'authHostPassed', 'internalDataPassed', 'jijiaUnconfigured', 'jijiaSettingsPassed', 'apiHealthy'],
      ['cutoverPassed', ...flags.slice(0, 5)],
      ['verified', ...flags.slice(0, 5)],
    ][index - 2];
    requireThat(required.every(key => clean[key] === true), 'RELEASE_PHASE_RESULT_INCOMPLETE');
    if (index === 3) {
      const restricted = ['backendLocal', 'adminLogin', 'agentModels', 'webApiKey', 'agentRuntimeConfig',
        'brokerSocket', 'brokerRuntimeCredential', 'brokerConfig'];
      const units = ['gatewayConfig', 'apiServiceUnit', 'businessServiceUnit', 'webServiceUnit', 'brokerServiceUnit'];
      const access = result.canaryConfigAccess;
      requireThat(access && restricted.every(key => access[key] === false) &&
        units.every(key => typeof access[key] === 'boolean'), 'CANARY_CONFIG_ACCESS_RESULT_INVALID');
      clean.canaryConfigAccess = Object.fromEntries([...restricted, ...units].map(key => [key, access[key]]));
    }
  }
  return clean;
}

function readUpload() {
  const archive = readPlain(path.join(localDir, 'payload.tar.gz'), 540000000, 'PAYLOAD_PATH_INVALID');
  const manifest = readPlain(path.join(localDir, 'payload-manifest.json'), 20000000, 'PAYLOAD_MANIFEST_PATH_INVALID');
  const data = JSON.parse(manifest);
  requireThat(data.release === candidate && sourcePattern.test(data.source) &&
    data.files && typeof data.files === 'object' && !Array.isArray(data.files), 'PAYLOAD_MANIFEST_INVALID');
  const files = Object.keys(data.files).length;
  requireThat(files > 0 && files <= 5000, 'PAYLOAD_FILE_COUNT_INVALID');
  const upload = { bytes: archive.length, sha256: sha(archive), manifestSha256: sha(manifest), source: data.source, files };
  return { archive, upload };
}

function exists(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
}

function attemptFiles(name, number) {
  const suffix = number === 1 ? '' : '.' + number;
  return {
    attempt: receiptFile(name, '.attempt' + suffix + '.json'),
    outcome: receiptFile(name, '.outcome' + suffix + '.json'),
  };
}

function nextAttempt(name, resumeRevert) {
  requireThat(!exists(receiptFile(name)), 'STEP_ALREADY_ATTEMPTED');
  if (name !== phases[6]) {
    requireThat(!exists(attemptFiles(name, 1).attempt), 'STEP_ALREADY_ATTEMPTED');
    requireThat(!exists(attemptFiles(phases[6], 1).attempt), 'REVERT_ALREADY_ATTEMPTED');
    return { ...attemptFiles(name, 1), number: 1 };
  }
  let number = 1;
  let prior;
  while (exists(attemptFiles(name, number).attempt)) {
    prior = attemptFiles(name, number);
    readAttempt(name, prior.attempt);
    number += 1;
  }
  if (prior) {
    const outcome = exists(prior.outcome)
      ? JSON.parse(readPlain(prior.outcome, 65536, 'REVERT_OUTCOME_PATH_CHANGED')) : {};
    const unchanged = outcome.ok === false && typeof outcome.error === 'string' &&
      failurePattern.test(outcome.error) && outcome.error.startsWith('REVERT_UNCHANGED_');
    requireThat(unchanged || resumeRevert, 'REVERT_RESUME_AUTHORIZATION_REQUIRED');
  }
  return { ...attemptFiles(name, number), number };
}

function run(name, args) {
  requireThat(phases.includes(name), 'STEP_UNKNOWN');
  const { transportRoot, resumeRevert } = options(name, args);
  const code = program(name);
  check(name, code);
  const transport = existingTransport(transportRoot);
  const sourceSha256 = sha(code);
  const data = name === phases[1] ? readUpload() : null;

  fs.mkdirSync(receiptDir, { recursive: true, mode: 0o700 });
  requireThat(fs.realpathSync(receiptDir) === receiptDir, 'RECEIPT_DIRECTORY_CHANGED');
  const lock = receiptFile('release', '.lock');
  const lease = fs.openSync(lock, 'wx', 0o600);
  try {
    const { attempt, outcome, number } = nextAttempt(name, resumeRevert);
    const ctx = context(name);
    if (name === phases[6]) ctx.revertResume = resumeRevert && number > 1;
    if (data) ctx.upload = data.upload;
    const body = remoteProgram(name, code, ctx);
    const prefix = data ? Buffer.from(body, 'utf8') : null;
    requireThat(!prefix || prefix.length <= 65536, 'UPLOAD_SCRIPT_PREFIX_TOO_LARGE');
    fs.writeFileSync(attempt, JSON.stringify({
      phase: name, startedAt: new Date().toISOString(), sourceSha256,
      ...(data ? { upload: data.upload } : {}),
      ...(name === phases[6] ? { authorizedRevertTarget: rollbackTarget, attemptNumber: number, resumeRevert } : {}),
    }) + '\n', { flag: 'wx', mode: 0o600, flush: true });

    let response;
    try {
      if (prefix) {
        const quoted = "'" + uploadBootstrap.replaceAll("'", "'\\''") + "'";
        response = transport.ssh(Buffer.concat([prefix, data.archive]), ['sudo', '-n', 'python3', '-I', '-B', '-c', quoted,
          String(prefix.length), sha(prefix), candidate + ':02-upload'], 180000);
      } else {
        response = transport.python(body, name === phases[4] || name === phases[6] ? 300000 : 180000);
      }
    } catch (error) {
      throw new Error(error.message === 'SSH_TIMEOUT_RESULT_UNKNOWN'
        ? 'SSH_TIMEOUT_RESULT_UNKNOWN' : 'TRANSPORT_RESULT_UNKNOWN_RECONCILE_FIRST');
    }
    let result;
    try {
      result = JSON.parse(response);
    } catch {
      throw new Error('REMOTE_RESULT_UNKNOWN_RECONCILE_FIRST');
    }
    if (result?.ok === false) {
      const error = typeof result.error === 'string' && failurePattern.test(result.error)
        ? result.error : 'REMOTE_STEP_FAILED_DETAILS_REDACTED';
      if (name === phases[6]) {
        fs.writeFileSync(outcome, JSON.stringify({ ok: false, error }) + '\n',
          { flag: 'wx', mode: 0o600, flush: true });
      }
      throw new Error(error);
    }
    const clean = receipt(name, result, ctx, sourceSha256);
    if (name === phases[6]) clean.attemptNumber = number;
    const record = JSON.stringify(clean) + '\n';
    fs.writeFileSync(receiptFile(name), record, { flag: 'wx', mode: 0o600, flush: true });
    process.stdout.write(record);
  } finally {
    fs.closeSync(lease);
    fs.unlinkSync(lock);
  }
}

try {
  const [name, ...args] = process.argv.slice(2);
  if (name === '--check' && args.length === 0) {
    for (const phase of [...phases, publicPhase]) {
      check(phase, program(phase));
      console.log(phase + ': syntax OK');
    }
  } else {
    run(name, args);
  }
} catch (error) {
  const code = typeof error.message === 'string' && failurePattern.test(error.message)
    ? error.message : 'STEP_FAILED_DETAILS_REDACTED';
  console.error(code);
  process.exitCode = 1;
}

