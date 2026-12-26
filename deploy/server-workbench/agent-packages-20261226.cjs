'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const releaseDir = path.join(root, 'docs/release/agent-packages-20261226');
const receiptDir = path.join(root, 'tmp/agent-b3-20261226/receipts');
const helperPath = 'deploy/server-workbench/run.cjs';
const phases = [
  '01-preflight', '02-build-upload', '03-stage', '04-canary',
  '05-cutover', '06-verify', '07-revert', '08-disable-task-129',
];
const observePhase = '01-observe';
const correctedPhase = '01-preflight-corrected';
const uploadPhase = phases[1];
const reconcilePhase = '02-reconcile';
const absentUploadPhase = '02-upload-confirmed-absent';
const cutoverDiagnosisPhase = '05-diagnose';
const gatewayEvidencePhase = '05-gateway-evidence';
const hostCanaryPhase = '04-host-canary';
const gatewayCutoverPhase = '05-gateway-cutover';
const approvedUpload = {
  release: 'agent-packages-20261226-r1',
  source: '72690ba15e1cc90523e6375aa95ed184c70461ea',
  files: 279,
  bytes: 9440961,
  sha256: '6f8ea0a2bc055025d4d750f97e772fb28d6d89e15c29505f836b7ee959045ee3',
  manifestSha256: 'ba6e78a0ecb16d13f65fd9b80276d731526cc81d01ca881d039189964ee06ed4',
};
const uploadBootstrap = "import hashlib,sys\n" +
  "size=int(sys.argv[1])\n" +
  "if not 0 < size <= 65536: raise SystemExit(2)\n" +
  "code=sys.stdin.buffer.read(size)\n" +
  "if len(code)!=size or hashlib.sha256(code).hexdigest()!=sys.argv[2]: raise SystemExit(2)\n" +
  "exec(compile(code,'<approved-upload>','exec'))\n";
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const releasePattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const failurePattern = /^[A-Z][A-Z0-9_]{1,79}$/;
const sha = data => createHash('sha256').update(data).digest('hex');
const receiptFile = (name, suffix = '.json') => path.join(receiptDir, name + suffix);

function requireThat(condition, code) {
  if (!condition) throw new Error(code);
}

function source(name) {
  const file = path.join(releaseDir, name + '.txt');
  requireThat(fs.realpathSync(file) === file, 'STEP_PATH_CHANGED');
  const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  requireThat(!value.startsWith('\ufeff') && !value.includes('\0'), 'STEP_TEXT_INVALID');
  return value.replace(/\r\n/g, '\n');
}

function program(name) {
  const first = source(phases[0]);
  if (name === absentUploadPhase) return first + '\n' + source(reconcilePhase) + '\n' + source(uploadPhase);
  if (name === gatewayEvidencePhase) return first + '\n' + source(cutoverDiagnosisPhase) + '\n' + source(name);
  if (name === hostCanaryPhase) return first + '\n' + source(phases[3]) + '\n' + source(name);
  if (name === gatewayCutoverPhase) return first + '\n' + source(phases[4]) + '\n' + source(name);
  return name === phases[0] || name === correctedPhase ? first : first + '\n' + source(name);
}

function entryPoint(name) {
  if (name === observePhase) return 'phase_01_observe';
  if (name === reconcilePhase) return 'phase_02_reconcile';
  if (name === absentUploadPhase) return 'phase_02_upload_confirmed_absent';
  if (name === cutoverDiagnosisPhase) return 'phase_05_diagnose';
  if (name === gatewayEvidencePhase) return 'phase_05_gateway_evidence';
  if (name === hostCanaryPhase) return 'phase_04_host_canary';
  if (name === gatewayCutoverPhase) return 'phase_05_gateway_cutover';
  return 'phase_' + name.slice(0, 2);
}

function check(name, code) {
  const entry = entryPoint(name);
  const validator = "import ast,sys\ns=sys.stdin.buffer.read().decode('utf-8')\ncompile(s,sys.argv[1],'exec')\ntree=ast.parse(s)\n" +
    "assert len([n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name==sys.argv[2]])==1\n" +
    "if sys.argv[2] in ('phase_04','phase_04_host_canary'):\n" +
    "    keys={'CANARY_CODE','HOST_PROOF','HOST_HOOK','HOST_CALL'}\n" +
    "    parts={n.targets[0].id:ast.literal_eval(n.value) for n in tree.body if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id in keys}\n" +
    "    compile(parts['CANARY_CODE'],'<canary-worker>','exec')\n" +
    "    if sys.argv[2]=='phase_04_host_canary':\n" +
    "        assert parts['CANARY_CODE'].count(parts['HOST_HOOK'])==1\n" +
    "        compile(parts['HOST_PROOF']+parts['CANARY_CODE'].replace(parts['HOST_HOOK'],parts['HOST_CALL']),'<host-proof-worker>','exec')\n" +
    "if len(sys.argv)>3: compile(sys.argv[3],'<upload-bootstrap>','exec')\n";
  const args = ['-I', '-B', '-c', validator, name + '.txt', entry];
  if (name === absentUploadPhase) args.push(uploadBootstrap);
  const result = spawnSync('python', args, {
    input: remoteProgram(name, code, {}), encoding: 'utf8',
    timeout: 10000, windowsHide: true,
  });
  requireThat(!result.error, 'PYTHON_SYNTAX_CHECK_UNAVAILABLE');
  requireThat(result.status === 0, 'STEP_SYNTAX_INVALID_' + name.slice(0, 2));
}

function readReceipt(name) {
  const file = receiptFile(name);
  requireThat(fs.existsSync(file), 'PREREQUISITE_RECEIPT_REQUIRED_' + name.slice(0, 2));
  requireThat(fs.realpathSync(file) === file, 'RECEIPT_PATH_CHANGED');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  requireThat(record.ok === true && record.phase === name &&
    isDigest(record.machineFingerprint), 'PREREQUISITE_RECEIPT_INVALID');
  return record;
}

function context(name) {
  const index = phases.indexOf(name);
  if (index === 0) return { baseline: null, previous: null, verified: null };
  const baseline = readReceipt(phases[0]);
  const preceding = index === 6 ? phases[4] : index === 7 ? phases[5] : phases[index - 1];
  const previous = readReceipt(preceding);
  requireThat(previous.machineFingerprint === baseline.machineFingerprint, 'PREREQUISITE_HOST_CHANGED');
  const verified = index === 7 ? previous : null;
  return { baseline, previous, verified };
}

const counters = [
  'freeReleaseBytes', 'freeStageBytes', 'availableMemoryBytes', 'releaseBytes',
  'taskId', 'taskActive', 'agentActive', 'agentConnections', 'brokerPid', 'files', 'bytes',
];
const flags = [
  'apiHealthy', 'gatewayHealthy', 'privateLinkVerified', 'brokerHealthy', 'settingsWritable',
  'taskDisabled', 'staged', 'canaryPassed', 'hostCanaryPassed', 'cutoverPassed', 'verified', 'restored',
];
const digests = [
  'machineFingerprint', 'manifestSha256', 'apiSha256', 'frontendSha256', 'businessSha256',
  'apiUnitSha256', 'businessUnitSha256', 'webUnitSha256', 'gatewaySha256', 'brokerUnitSha256', 'brokerRuntimeSha256',
  'taskCommandSha256', 'artifactSha256', 'hostSettingsSha256', 'hostPreviousManifestSha256',
];

function observation(result, sections = ['business', 'host', 'manifest', 'scheduler']) {
  const diagnostics = {};
  for (const section of sections) {
    const data = result[section];
    requireThat(data && typeof data === 'object' && !Array.isArray(data), 'OBSERVATION_RESULT_INVALID');
    diagnostics[section] = Object.fromEntries(Object.entries(data).filter(([key, value]) =>
      /^[a-z][A-Za-z0-9]{0,59}$/.test(key) && (typeof value === 'boolean' || isDigest(value) ||
        (Number.isSafeInteger(value) && value >= 0) || (typeof value === 'string' && failurePattern.test(value)))));
  }
  return diagnostics;
}

function receipt(name, result, ctx, sourceSha256) {
  requireThat(result && result.ok === true && isDigest(result.machineFingerprint),
    'STEP_RESULT_INVALID');
  requireThat(!ctx.baseline || result.machineFingerprint === ctx.baseline.machineFingerprint,
    'REMOTE_HOST_CHANGED');
  const clean = { ok: true, phase: name, observedAt: new Date().toISOString(), sourceSha256 };
  if (name === observePhase) {
    return { ...clean, machineFingerprint: result.machineFingerprint, diagnostics: observation(result.diagnostics) };
  }
  if (name === cutoverDiagnosisPhase || name === gatewayEvidencePhase) {
    const sections = name === cutoverDiagnosisPhase ? ['baseline', 'filesystem', 'gateway', 'journal', 'access'] :
      ['baseline', 'nginx', 'api', 'routing'];
    return { ...clean, machineFingerprint: result.machineFingerprint,
      diagnostics: observation(result.diagnostics, sections) };
  }
  for (const key of digests) if (isDigest(result[key])) clean[key] = result[key];
  for (const key of counters) {
    if (Number.isSafeInteger(result[key]) && result[key] >= 0) clean[key] = result[key];
  }
  for (const key of flags) if (typeof result[key] === 'boolean') clean[key] = result[key];
  for (const key of ['release', 'brokerRelease']) {
    if (typeof result[key] === 'string' && releasePattern.test(result[key])) clean[key] = result[key];
  }
  if (name === phases[0]) {
    requireThat(clean.release && clean.taskId === 129 && clean.taskActive === 0 && clean.taskDisabled === false &&
      clean.agentActive === 0 && clean.agentConnections === 0 && clean.taskCommandSha256 &&
      clean.brokerHealthy && clean.privateLinkVerified && clean.settingsWritable, 'PREFLIGHT_RESULT_INCOMPLETE');
  }
  if (name === phases[4]) {
    requireThat(clean.cutoverPassed === true && clean.release && clean.release !== ctx.baseline.release,
      'CUTOVER_RESULT_INCOMPLETE');
  }
  if (name === hostCanaryPhase) {
    requireThat(clean.hostCanaryPassed === true && clean.canaryPassed === true && clean.staged === true &&
      clean.release === ctx.previous.release && isDigest(clean.manifestSha256) &&
      clean.manifestSha256 !== ctx.previous.manifestSha256 &&
      clean.hostPreviousManifestSha256 === ctx.previous.manifestSha256 && isDigest(clean.hostSettingsSha256),
      'HOST_CANARY_RESULT_INCOMPLETE');
  }
  if (name === phases[5]) {
    requireThat(clean.verified === true && clean.release && clean.release === ctx.previous.release,
      'VERIFICATION_RESULT_INCOMPLETE');
  }
  if (name === phases[7]) {
    requireThat(clean.taskId === 129 && clean.taskDisabled === true && clean.taskActive === 0 &&
      clean.release === ctx.verified.release, 'TASK_DISABLE_RESULT_UNKNOWN');
  }
  return clean;
}

function remoteProgram(name, code, ctx) {
  const state = Buffer.from(JSON.stringify(ctx)).toString('base64');
  const readOnly = name === reconcilePhase || name === cutoverDiagnosisPhase || name === gatewayEvidencePhase ?
    'import sys\nsys.dont_write_bytecode=True\n' : '';
  const start = readOnly + "import base64, hashlib, json, sys\nfrom pathlib import Path\n" +
    "class StepError(Exception):\n    pass\n" +
    "def require_that(condition, code):\n    if not condition:\n        raise StepError(code)\n";
  const end = "\ntry:\n" +
    "    ctx = json.loads(base64.b64decode('" + state + "'))\n" +
    "    host = hashlib.sha256(Path('/etc/machine-id').read_bytes()).hexdigest()\n" +
    "    require_that(ctx['baseline'] is None or host == ctx['baseline']['machineFingerprint'], 'REMOTE_HOST_CHANGED')\n" +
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

function options(args) {
  const parsed = { transportRoot: root, payload: null, reviewedObservation: null, reviewedAbsence: null,
    reviewedHostCanary: null };
  while (args.length) {
    const key = args.shift();
    const value = args.shift();
    if (key === '--reviewed-observation') {
      requireThat(isDigest(value) && parsed.reviewedObservation === null, 'OBSERVATION_REVIEW_DIGEST_INVALID');
      parsed.reviewedObservation = value;
    } else if (key === '--reviewed-absence') {
      requireThat(isDigest(value) && parsed.reviewedAbsence === null, 'ABSENCE_REVIEW_DIGEST_INVALID');
      parsed.reviewedAbsence = value;
    } else if (key === '--reviewed-host-canary') {
      requireThat(isDigest(value) && parsed.reviewedHostCanary === null, 'HOST_CANARY_REVIEW_DIGEST_INVALID');
      parsed.reviewedHostCanary = value;
    } else {
      requireThat(value && (key === '--transport-root' || key === '--payload'), 'STEP_ARGUMENT_INVALID');
      parsed[key === '--transport-root' ? 'transportRoot' : 'payload'] = path.resolve(value);
    }
  }
  return parsed;
}

function recoveryContext(name, reviewedObservation) {
  const original = receiptFile(phases[0], '.attempt.json');
  requireThat(fs.existsSync(original) && fs.realpathSync(original) === original &&
    !fs.existsSync(receiptFile(phases[0])), 'FAILED_PREFLIGHT_ATTEMPT_REQUIRED');
  const attempt = JSON.parse(fs.readFileSync(original, 'utf8'));
  requireThat(attempt.phase === phases[0] && isDigest(attempt.sourceSha256), 'FAILED_PREFLIGHT_ATTEMPT_INVALID');
  if (name === observePhase) return { baseline: null, previous: null, verified: null };
  const observed = readReceipt(observePhase);
  requireThat(sha(fs.readFileSync(receiptFile(observePhase))) === reviewedObservation,
    'OBSERVATION_REVIEW_DIGEST_CHANGED');
  return { baseline: { machineFingerprint: observed.machineFingerprint }, previous: null, verified: null };
}

function uploadRecovery(name, artifact, data, reviewedAbsence) {
  const phase03 = phases[2];
  for (const file of [receiptFile(uploadPhase), receiptFile(phase03), receiptFile(phase03, '.attempt.json')]) {
    requireThat(!fs.lstatSync(file, { throwIfNoEntry: false }), 'UPLOAD_RECONCILE_LOCAL_STATE_CHANGED');
  }
  const attempt = receiptFile(uploadPhase, '.attempt.json');
  requireThat(fs.lstatSync(attempt, { throwIfNoEntry: false })?.isFile() &&
    fs.realpathSync(attempt) === attempt, 'UPLOAD_ORIGINAL_ATTEMPT_PATH_CHANGED');
  const attemptBytes = fs.readFileSync(attempt);
  const original = JSON.parse(attemptBytes);
  requireThat(original.phase === uploadPhase && original.sourceSha256 === sha(program(uploadPhase)),
    'UPLOAD_ORIGINAL_ATTEMPT_CHANGED');
  const dir = path.dirname(receiptDir);
  const archive = path.join(dir, 'payload.tar.gz');
  const manifest = path.join(dir, 'payload-manifest.json');
  requireThat(fs.realpathSync(archive) === archive && fs.realpathSync(manifest) === manifest &&
    fs.lstatSync(archive).isFile() && fs.lstatSync(manifest).isFile() && (!artifact || artifact === archive),
    'UPLOAD_APPROVED_PAYLOAD_PATH_CHANGED');
  const approvedBytes = data || fs.readFileSync(archive);
  requireThat(approvedBytes.length === approvedUpload.bytes && sha(approvedBytes) === approvedUpload.sha256 &&
    sha(fs.readFileSync(manifest)) === approvedUpload.manifestSha256, 'UPLOAD_APPROVED_PAYLOAD_CHANGED');
  const ctx = context(uploadPhase);
  const audit = {
    originalUploadAttemptSha256: sha(attemptBytes),
    preflightReceiptSha256: sha(fs.readFileSync(receiptFile(phases[0]))),
    approvedArchiveSha256: approvedUpload.sha256,
  };
  ctx.approvedUpload = approvedUpload;
  if (name === absentUploadPhase) {
    const observed = readReceipt(reconcilePhase);
    requireThat(observed.uploadStatus === 'ABSENT' && observed.release === approvedUpload.release &&
      observed.machineFingerprint === ctx.baseline.machineFingerprint &&
      observed.originalUploadAttemptSha256 === audit.originalUploadAttemptSha256 &&
      observed.preflightReceiptSha256 === audit.preflightReceiptSha256 &&
      observed.approvedArchiveSha256 === audit.approvedArchiveSha256 &&
      sha(fs.readFileSync(receiptFile(reconcilePhase))) === reviewedAbsence, 'UPLOAD_REVIEWED_ABSENCE_CHANGED');
    audit.reviewedAbsence = reviewedAbsence;
  }
  return { ctx, audit, originalSourceSha256: original.sourceSha256 };
}

function uploadRecoveryReceipt(name, result, recovery, sourceSha256) {
  const status = name === reconcilePhase ? result.uploadStatus : 'COMPLETE';
  requireThat((status === 'ABSENT' || status === 'COMPLETE') && result.release === approvedUpload.release,
    'UPLOAD_RECONCILE_RESULT_INVALID');
  if (status === 'COMPLETE') {
    requireThat(result.artifactSha256 === approvedUpload.sha256 && result.manifestSha256 === approvedUpload.manifestSha256 &&
      result.bytes === approvedUpload.bytes && result.files === approvedUpload.files, 'UPLOAD_RECONCILE_BYTES_CHANGED');
  }
  const phase = status === 'COMPLETE' ? uploadPhase : reconcilePhase;
  const clean = receipt(phase, result, recovery.ctx, phase === uploadPhase ? recovery.originalSourceSha256 : sourceSha256);
  return { ...clean, ...recovery.audit, uploadStatus: status, recoveryPhase: name, recoverySourceSha256: sourceSha256 };
}

function cutoverDiagnosisContext() {
  const cutover = phases[4];
  const attempt = receiptFile(cutover, '.attempt.json');
  requireThat(fs.lstatSync(attempt, { throwIfNoEntry: false })?.isFile() && fs.realpathSync(attempt) === attempt &&
    !fs.lstatSync(receiptFile(cutover), { throwIfNoEntry: false }), 'FAILED_CUTOVER_ATTEMPT_REQUIRED');
  const attemptBytes = fs.readFileSync(attempt);
  const original = JSON.parse(attemptBytes);
  const started = Date.parse(original.startedAt);
  requireThat(original.phase === cutover && original.sourceSha256 === sha(program(cutover)) &&
    Number.isFinite(started) && new Date(started).toISOString() === original.startedAt,
    'FAILED_CUTOVER_ATTEMPT_INVALID');
  const ctx = context(cutover);
  requireThat(ctx.previous.canaryPassed === true && ctx.previous.staged === true &&
    isDigest(ctx.previous.manifestSha256), 'DIAGNOSIS_CANARY_RECEIPT_REQUIRED');
  ctx.attemptWindow = {
    since: Math.floor(started / 1000) - 5,
    until: Math.ceil((started + 11760) / 1000) + 5,
    originalAttemptSha256: sha(attemptBytes),
  };
  return ctx;
}

function hostCorrectionContext(name, reviewedHostCanary) {
  const ctx = cutoverDiagnosisContext();
  const observed = readReceipt(cutoverDiagnosisPhase);
  const evidence = readReceipt(gatewayEvidencePhase);
  const attempt = ctx.attemptWindow.originalAttemptSha256;
  requireThat([observed, evidence].every(record => record.machineFingerprint === ctx.baseline.machineFingerprint &&
    record.originalAttemptSha256 === attempt && record.diagnostics?.baseline?.priorRestored === true) &&
    evidence.diagnostics.baseline.canaryUnchanged === true && evidence.diagnostics.baseline.gatewayDigestMatches === true &&
    evidence.diagnostics.nginx.authUnexpected400 === 24 && evidence.diagnostics.nginx.errorEntries === 24 &&
    evidence.diagnostics.nginx.classifiedUpstreamErrors === 24 && evidence.diagnostics.nginx.tailLimited === 0 &&
    evidence.diagnostics.routing.authProxyMatches5080 === true && evidence.diagnostics.routing.agentUsesAuthSubrequest === true &&
    ['refused', 'reset', 'prematureClose', 'invalidHeader', 'bigHeader', 'missingUpstream', 'readFailure', 'timeout']
      .every(key => !evidence.diagnostics.nginx[key]) &&
    ctx.previous.sourceSha256 === sha(program(phases[3])), 'HOST_GATEWAY_EVIDENCE_CHANGED');
  const settings = path.join(root, 'backend/appsettings.json');
  const payloadManifest = path.join(path.dirname(receiptDir), 'payload-manifest.json');
  requireThat(fs.realpathSync(settings) === settings && fs.realpathSync(payloadManifest) === payloadManifest &&
    fs.lstatSync(settings).isFile() && fs.lstatSync(payloadManifest).isFile(), 'HOST_SETTINGS_SOURCE_PATH_CHANGED');
  const sourceBytes = fs.readFileSync(settings);
  const manifestBytes = fs.readFileSync(payloadManifest);
  const sourceDigest = sha(sourceBytes);
  requireThat(sha(manifestBytes) === approvedUpload.manifestSha256 &&
    sourceDigest === '9dde3d69a76dde48d09492afd88665c37174c32aad9bb18a405aef19b500a4cf',
  'HOST_SETTINGS_SOURCE_CHANGED');
  const file = JSON.parse(manifestBytes).files['backend/appsettings.json'];
  requireThat(file.sha256 === sourceDigest && file.bytes === sourceBytes.length, 'HOST_SETTINGS_PAYLOAD_CHANGED');
  ctx.approvedHostSettings = sourceBytes.toString('base64');
  ctx.approvedHostPayloadManifestSha256 = approvedUpload.manifestSha256;
  ctx.gatewayEvidenceSha256 = sha(fs.readFileSync(receiptFile(gatewayEvidencePhase)));
  if (name === gatewayCutoverPhase) {
    const adjusted = readReceipt(hostCanaryPhase);
    requireThat(adjusted.machineFingerprint === ctx.baseline.machineFingerprint &&
      adjusted.originalAttemptSha256 === attempt && adjusted.gatewayEvidenceSha256 === ctx.gatewayEvidenceSha256 &&
      adjusted.hostCanaryPassed === true && adjusted.canaryPassed === true && adjusted.staged === true &&
      adjusted.hostPreviousManifestSha256 === ctx.previous.manifestSha256 &&
      sha(fs.readFileSync(receiptFile(hostCanaryPhase))) === reviewedHostCanary, 'HOST_CANARY_REVIEW_CHANGED');
    ctx.originalCanary = ctx.previous;
    ctx.previous = adjusted;
  }
  return ctx;
}

function run(name, args) {
  const recovery = name === observePhase || name === correctedPhase;
  const recoveringUpload = name === reconcilePhase || name === absentUploadPhase;
  const diagnosingCutover = name === cutoverDiagnosisPhase || name === gatewayEvidencePhase;
  const correctingHost = name === hostCanaryPhase || name === gatewayCutoverPhase;
  requireThat(phases.includes(name) || recovery || recoveringUpload || diagnosingCutover || correctingHost, 'STEP_UNKNOWN');
  const { transportRoot, payload, reviewedObservation, reviewedAbsence, reviewedHostCanary } = options(args);
  requireThat(Boolean(payload) === (name === uploadPhase || name === absentUploadPhase), 'PAYLOAD_STEP_INVALID');
  requireThat(Boolean(reviewedObservation) === (name === correctedPhase), 'OBSERVATION_REVIEW_REQUIRED');
  requireThat(Boolean(reviewedAbsence) === (name === absentUploadPhase), 'ABSENCE_REVIEW_REQUIRED');
  requireThat(Boolean(reviewedHostCanary) === (name === gatewayCutoverPhase), 'HOST_CANARY_REVIEW_REQUIRED');
  const code = program(name);
  check(name, code);
  const transport = existingTransport(transportRoot);
  const temp = path.dirname(receiptDir);
  const artifact = payload && fs.realpathSync(payload);
  requireThat(!artifact || (artifact.startsWith(temp + path.sep) &&
    fs.lstatSync(artifact).isFile()), 'PAYLOAD_PATH_INVALID');
  const data = artifact && fs.readFileSync(artifact);
  requireThat(data === null || data.length > 0, 'PAYLOAD_EMPTY');
  const sourceSha256 = sha(code);
  const receiptPhase = name === correctedPhase ? phases[0] : name === absentUploadPhase ? uploadPhase :
    name === gatewayCutoverPhase ? phases[4] : name;

  fs.mkdirSync(receiptDir, { recursive: true, mode: 0o700 });
  requireThat(fs.realpathSync(receiptDir) === receiptDir, 'RECEIPT_DIRECTORY_CHANGED');
  const lock = receiptFile('release', '.lock');
  const lease = fs.openSync(lock, 'wx', 0o600);
  try {
    requireThat(!fs.existsSync(receiptFile(receiptPhase)) && !fs.existsSync(receiptFile(name, '.attempt.json')),
      'STEP_ALREADY_ATTEMPTED_RECONCILE_FIRST');
    requireThat(!fs.existsSync(receiptFile(phases[6], '.attempt.json')), 'REVERT_ALREADY_ATTEMPTED');
    const uploadState = recoveringUpload ? uploadRecovery(name, artifact, data, reviewedAbsence) : null;
    const ctx = correctingHost ? hostCorrectionContext(name, reviewedHostCanary) : diagnosingCutover ? cutoverDiagnosisContext() :
      uploadState ? uploadState.ctx : recovery ? recoveryContext(name, reviewedObservation) : context(name);
    if (name === gatewayEvidencePhase) {
      const observed = readReceipt(cutoverDiagnosisPhase);
      requireThat(observed.machineFingerprint === ctx.baseline.machineFingerprint &&
        observed.originalAttemptSha256 === ctx.attemptWindow.originalAttemptSha256 &&
        observed.diagnostics?.baseline?.priorRestored === true, 'GATEWAY_EVIDENCE_DIAGNOSIS_REQUIRED');
    }
    if (data) ctx.upload = { bytes: data.length, sha256: sha(data) };
    const body = remoteProgram(name, code, ctx);
    const prefix = name === absentUploadPhase ? Buffer.from(body, 'utf8') : null;
    requireThat(!prefix || prefix.length <= 65536, 'UPLOAD_SCRIPT_PREFIX_TOO_LARGE');
    fs.writeFileSync(receiptFile(name, '.attempt.json'), JSON.stringify({
      phase: name, startedAt: new Date().toISOString(), sourceSha256,
      ...(reviewedObservation ? { reviewedObservation } : {}),
      ...(ctx.attemptWindow ? { originalAttemptSha256: ctx.attemptWindow.originalAttemptSha256 } : {}),
      ...(correctingHost ? { gatewayEvidenceSha256: ctx.gatewayEvidenceSha256 } : {}),
      ...(reviewedHostCanary ? { reviewedHostCanary } : {}),
      ...uploadState?.audit,
    }) + '\n', { flag: 'wx', mode: 0o600, flush: recoveringUpload || diagnosingCutover || correctingHost });

    let response;
    try {
      if (prefix) {
        const quoted = "'" + uploadBootstrap.replaceAll("'", "'\\''") + "'";
        response = transport.ssh(Buffer.concat([prefix, data]), ['sudo', '-n', 'python3', '-I', '-B', '-c', quoted,
          String(prefix.length), sha(prefix), approvedUpload.release + ':02-upload-confirmed-absent'], 180000);
      } else if (data) {
        const quoted = "'" + body.replaceAll("'", "'\\''") + "'";
        response = transport.ssh(data, ['sudo', '-n', 'python3', '-c', quoted], 180000);
      } else {
        response = transport.python(body, name === hostCanaryPhase ? 240000 : 180000);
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
      requireThat(false, typeof result.error === 'string' && failurePattern.test(result.error)
        ? result.error : 'REMOTE_STEP_FAILED_DETAILS_REDACTED');
    }
    const clean = uploadState ? uploadRecoveryReceipt(name, result, uploadState, sourceSha256) :
      receipt(receiptPhase, result, ctx, sourceSha256);
    if (reviewedObservation) clean.reviewedObservation = reviewedObservation;
    if (ctx.attemptWindow) clean.originalAttemptSha256 = ctx.attemptWindow.originalAttemptSha256;
    if (correctingHost) clean.gatewayEvidenceSha256 = ctx.gatewayEvidenceSha256;
    if (reviewedHostCanary) clean.reviewedHostCanary = reviewedHostCanary;
    const record = JSON.stringify(clean) + '\n';
    fs.writeFileSync(receiptFile(clean.phase), record, {
      flag: 'wx', mode: 0o600, flush: recoveringUpload || diagnosingCutover || correctingHost,
    });
    process.stdout.write(record);
    if (name === observePhase) console.log('observationSha256=' + sha(record));
    if (name === reconcilePhase && clean.uploadStatus === 'ABSENT') console.log('absenceSha256=' + sha(record));
    if (name === hostCanaryPhase) console.log('hostCanarySha256=' + sha(record));
  } finally {
    fs.closeSync(lease);
    fs.unlinkSync(lock);
  }
}

try {
  const [name, ...args] = process.argv.slice(2);
  if (name === '--check' && args.length === 0) {
    for (const phase of [phases[0], observePhase, uploadPhase, reconcilePhase, absentUploadPhase,
      ...phases.slice(2, 5), cutoverDiagnosisPhase, gatewayEvidencePhase, hostCanaryPhase, gatewayCutoverPhase,
      ...phases.slice(5)]) {
      if (phase === absentUploadPhase && !fs.existsSync(path.join(releaseDir, reconcilePhase + '.txt'))) continue;
      if (phase !== phases[0] && phase !== absentUploadPhase && !fs.existsSync(path.join(releaseDir, phase + '.txt'))) continue;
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
