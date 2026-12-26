import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bindInputs, validateManifest } from './schema.mjs';
import { isDailyCurrentSnapshot, reportHasEvidence, safeReport, safeText, sourceTime } from './report.mjs';

const examples = ['inventory-aging', 'order-time'].map(name =>
  validateManifest(JSON.parse(readFileSync(new URL('./examples/' + name + '.json', import.meta.url), 'utf8'))));
const recentLimit = 20;
const pendingStates = new Set(['queued', 'running']);
const terminalStates = new Set(['done', 'partial', 'failed', 'stopped', 'interrupted']);
const validStepStates = new Set(['pending', 'running', 'done', 'failed', 'skipped', 'stopped']);
const availability = new Set(['unknown', 'observed', 'delayed', 'unavailable']);

function failure(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function fileStat(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function requireDirectory(directory) {
  const stat = fileStat(directory);
  if (stat && !stat.isDirectory()) failure(503, 'packagesUnavailable', '功能包目录不可用。');
}

function readIndex(directory, path) {
  const empty = { revision: 0, packages: [], runs: [], sources: [] };
  if (!directory) return empty;
  requireDirectory(directory);
  const stat = fileStat(path);
  if (!stat) return empty;
  if (!stat.isFile()) failure(503, 'packagesUnavailable', '功能包记录不可用。');
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeIndex(directory, path, index) {
  if (!directory) failure(503, 'packagesUnavailable', '功能包存储未配置。');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  requireDirectory(directory);
  const temporary = join(directory, randomUUID() + '.tmp');
  const file = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(file, JSON.stringify(index));
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
}

function datasetKey({ id, version }) {
  return id + '@' + version;
}

function grants(manifest) {
  const inputs = new Map(manifest.inputs.map(({ id, type, min, max, options, default: initial }) =>
    [id, { type, min, max, options: options?.slice().sort(), default: initial }]));
  return [...new Set(manifest.steps.map(step => {
    const scope = Object.fromEntries(Object.entries(step.params).map(([name, value]) => {
      if (value && typeof value === 'object' && Object.hasOwn(value, 'input')) {
        return [name, { binding: inputs.get(value.input) }];
      }
      return [name, value];
    }));
    return datasetKey(step.dataset) + ' ' + JSON.stringify(step.fields.slice().sort()) + ' ' + JSON.stringify(ordered(scope));
  }))].sort();
}

function publicVersion(record, pkg, index) {
  const active = pkg?.versions.find(version => version.manifest.version === pkg.activeVersion);
  const before = new Set(active?.permissions ?? []);
  const after = new Set(record.permissions);
  const datasets = new Set(record.manifest.steps.map(step => datasetKey(step.dataset)));
  return {
    manifest: record.manifest, createdAt: record.createdAt, trialRunId: record.trialRunId,
    enabledBefore: record.enabledBefore, permissions: record.permissions,
    added: record.permissions.filter(grant => !before.has(grant)),
    removed: [...before].filter(grant => !after.has(grant)),
    delayed: index.sources.filter(source => source.availability === 'delayed' &&
      datasets.has(datasetKey(source))).map(datasetKey),
  };
}

function findVersion(index, id, version) {
  const pkg = index.packages.find(candidate => candidate.id === id);
  const target = pkg?.versions.find(record => record.manifest.version === version);
  if (!target) failure(404, 'packageVersionNotFound', '该功能包版本不存在。');
  return { pkg, target };
}

function requireRevision(index, revision) {
  if (revision !== index.revision) failure(409, 'packagesConflict', '功能包已更新，请刷新后重试。');
}

function summary({ id, packageId, version, mode, title, state, updatedAt }) {
  return { id, packageId, version, mode, title, state, updatedAt };
}

function trimRuns(index) {
  const latestTrials = new Set(index.packages.flatMap(pkg => pkg.versions.map(version => version.latestTrialId)));
  const recent = { run: 0, trial: 0 };
  const kept = [];
  for (const run of index.runs) {
    if (pendingStates.has(run.state) || latestTrials.has(run.id) || recent[run.mode]++ < recentLimit) kept.push(run);
  }
  index.runs = kept;
}

function interrupt(run, now) {
  run.state = 'interrupted';
  run.updatedAt = now;
  run.queuePosition = null;
  run.error = '服务重启，运行已中断。';
  for (const step of run.steps) {
    if (step.state === 'running') step.state = 'stopped';
    if (step.state === 'pending') step.state = 'skipped';
  }
}

function safeStrings(values, secrets) {
  return Array.isArray(values) ? values.slice(0, 24).map(value => safeText(value, secrets)).filter(Boolean) : [];
}

function assertCredentialFree(value, secrets) {
  const serialized = JSON.stringify(value);
  if (secrets.some(secret => secret && serialized.includes(secret))) {
    failure(400, 'invalidInputs', '功能包声明和输入不能包含登录凭据。');
  }
}

function queueNumber(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function mergeSources(index, manifest, sources) {
  const allowed = new Set(manifest.steps.map(step => datasetKey(step.dataset)));
  for (const { id, version, asOf, availability: state } of sources ?? []) {
    const key = datasetKey({ id, version });
    if (!allowed.has(key) || !availability.has(state)) continue;
    const prior = index.sources.find(source => datasetKey(source) === key);
    const date = sourceTime(asOf);
    if (prior) {
      if (date && (isDailyCurrentSnapshot(prior) || !prior.asOf || Date.parse(date) >= Date.parse(prior.asOf))) {
        prior.asOf = date;
      }
      prior.availability = state;
    } else {
      index.sources.push({ id, version, asOf: date, availability: state });
    }
  }
}

/**
 * One service process owns the configured directory. Stores use synchronous
 * read/modify/rename transactions so revision checks and writes cannot
 * interleave with other handlers in that process.
 */
export function createPackageStore({ settingsDirectory, packagesDirectory } = {}) {
  const directory = typeof packagesDirectory === 'string' && packagesDirectory.trim()
    ? resolve(packagesDirectory)
    : typeof settingsDirectory === 'string' && settingsDirectory.trim() ? resolve(settingsDirectory, 'packages') : null;
  const path = directory && join(directory, 'index.json');
  const read = () => readIndex(directory, path);
  const write = index => writeIndex(directory, path, index);
  function mutable() {
    if (!directory) failure(503, 'packagesUnavailable', '功能包存储未配置。');
    return read();
  }
  const initial = read();
  const interrupted = initial.runs.filter(run => pendingStates.has(run.state));
  if (interrupted.length) {
    const now = new Date().toISOString();
    interrupted.forEach(run => interrupt(run, now));
    trimRuns(initial);
    write(initial);
  }

  function viewOf(index) {
    return {
      revision: index.revision, writable: directory !== null,
      management: directory ? 'login' : 'unavailable',
      packages: index.packages.map(pkg => ({
        id: pkg.id, title: pkg.title, activeVersion: pkg.activeVersion,
        versions: pkg.versions.map(version => publicVersion(version, pkg, index)),
      })),
      examples: structuredClone(examples),
    };
  }

  function preview(manifest, { secrets = [] } = {}) {
    validateManifest(manifest);
    assertCredentialFree(manifest, secrets);
    const index = read();
    const pkg = index.packages.find(candidate => candidate.id === manifest.id);
    const version = { manifest, createdAt: new Date().toISOString(), trialRunId: null,
      enabledBefore: false, permissions: grants(manifest) };
    return { revision: index.revision, version: publicVersion(version, pkg, index) };
  }

  function saveDraft({ revision, manifest }, { secrets = [] } = {}) {
    validateManifest(manifest);
    assertCredentialFree(manifest, secrets);
    const index = mutable();
    requireRevision(index, revision);
    let pkg = index.packages.find(candidate => candidate.id === manifest.id);
    if (pkg?.versions.some(version => version.manifest.version === manifest.version)) {
      failure(409, 'packageVersionExists', '该版本已存在。');
    }
    if (!pkg) {
      pkg = { id: manifest.id, title: manifest.title, activeVersion: null, versions: [] };
      index.packages.push(pkg);
    }
    pkg.versions.unshift({ manifest, createdAt: new Date().toISOString(), permissions: grants(manifest),
      trialRunId: null, latestTrialId: null, enabledBefore: false });
    index.revision++;
    write(index);
    return viewOf(index);
  }

  function changeActive(id, operation, { revision, version, trialRunId, acceptAdded }) {
    const index = mutable();
    requireRevision(index, revision);
    if (operation === 'disable') {
      const pkg = index.packages.find(candidate => candidate.id === id);
      if (!pkg) failure(404, 'packageNotFound', '该功能包不存在。');
      pkg.activeVersion = null;
    } else {
      const { pkg, target } = findVersion(index, id, version);
      if (acceptAdded !== true) failure(400, 'packagePermissionsRequired', '请确认功能包的数据读取权限。');
      if (operation === 'enable' && (!target.trialRunId || target.trialRunId !== trialRunId)) {
        failure(409, 'packageTrialRequired', '请先完成该版本的有效试跑。');
      }
      if (operation === 'rollback' && !target.enabledBefore) {
        failure(409, 'packageRollbackUnavailable', '该版本尚未启用过。');
      }
      pkg.activeVersion = version;
      pkg.title = target.manifest.title;
      target.enabledBefore = true;
    }
    index.revision++;
    write(index);
    return viewOf(index);
  }

  function admit(id, { mode, version, inputs, revision, queuePosition = null }, { secrets = [] } = {}) {
    if (mode !== 'trial' && mode !== 'run') failure(400, 'invalidInputs', '运行类型无效。');
    const index = mutable();
    const trial = mode === 'trial';
    if (trial) requireRevision(index, revision);
    const { pkg, target } = findVersion(index, id, version);
    if (!trial && pkg.activeVersion !== version) failure(409, 'packageInactive', '该版本当前未启用。');
    const manifest = target.manifest;
    const bound = bindInputs(manifest, inputs);
    assertCredentialFree(bound.inputs, secrets);
    const run = {
      id: randomUUID(), packageId: id, version, mode, title: manifest.title, state: 'queued',
      updatedAt: new Date().toISOString(), queuePosition: queueNumber(queuePosition),
      inputs: bound.inputs, gaps: [], error: null, report: null,
      steps: bound.steps.map(step => ({
        id: step.id, title: step.title, dataset: step.dataset, state: 'pending',
        condition: safeText(JSON.stringify(step.params), secrets) ?? '按已确认范围读取',
        rule: '按已登记的数据集版本读取所选字段',
        truncated: false, asOf: null, fetchedAt: null, error: null,
      })),
    };
    if (trial) {
      target.latestTrialId = run.id;
      target.trialRunId = null;
      index.revision++;
    }
    index.runs.unshift(run);
    trimRuns(index);
    write(index);
    return { run, manifest, steps: bound.steps };
  }

  function updateRun(id, patch, { secrets = [] } = {}) {
    const index = mutable();
    const run = index.runs.find(candidate => candidate.id === id);
    if (!run) failure(404, 'packageRunNotFound', '该运行记录不存在。');
    if (terminalStates.has(run.state)) return run;
    const { target } = findVersion(index, run.packageId, run.version);
    const manifest = target.manifest;
    if (terminalStates.has(patch.state) || (pendingStates.has(patch.state) && run.state === 'queued')) {
      run.state = patch.state;
    }
    if (Object.hasOwn(patch, 'queuePosition') && run.state === 'queued') {
      run.queuePosition = queueNumber(patch.queuePosition);
    }
    if (run.state !== 'queued') run.queuePosition = null;
    if (patch.steps) {
      for (const step of run.steps) {
        const change = patch.steps.find(candidate => candidate.id === step.id);
        if (!change) continue;
        if (validStepStates.has(change.state)) step.state = change.state;
        if (Object.hasOwn(change, 'truncated')) step.truncated = change.truncated === true;
        if (Object.hasOwn(change, 'asOf')) step.asOf = sourceTime(change.asOf);
        if (Object.hasOwn(change, 'fetchedAt')) step.fetchedAt = sourceTime(change.fetchedAt);
        if (Object.hasOwn(change, 'error')) step.error = safeText(change.error, secrets);
      }
    }
    if (patch.gaps) run.gaps = safeStrings(patch.gaps, secrets);
    if (Object.hasOwn(patch, 'error')) run.error = safeText(patch.error, secrets);
    if (Object.hasOwn(patch, 'report')) run.report = safeReport(patch.report, manifest, secrets);
    mergeSources(index, manifest, patch.sources);
    if (run.state === 'done' || run.state === 'partial') {
      const servesEvidence = reportHasEvidence(manifest, run.report) && run.steps.some(step => step.state === 'done');
      if (!servesEvidence) {
        run.state = 'failed';
        run.error = '没有可用于报告的实际数据。';
      } else if (run.mode === 'trial' && target.latestTrialId === run.id &&
          run.steps.every(step => step.state === 'done')) {
        target.trialRunId = run.id;
        index.revision++;
      }
    }
    if (terminalStates.has(run.state)) {
      for (const step of run.steps) {
        if (step.state === 'pending') step.state = 'skipped';
        if (step.state === 'running') step.state = run.state === 'stopped' ? 'stopped' : 'failed';
      }
    }
    run.updatedAt = new Date().toISOString();
    trimRuns(index);
    write(index);
    return run;
  }

  return {
    view: () => viewOf(read()), preview, saveDraft, admit, updateRun,
    enable: (id, body) => changeActive(id, 'enable', body),
    disable: (id, body) => changeActive(id, 'disable', body),
    rollback: (id, body) => changeActive(id, 'rollback', body),
    getRun: id => read().runs.find(run => run.id === id) ?? null,
    listRuns: () => read().runs.filter(run => run.mode === 'run').slice(0, recentLimit).map(summary),
    sourceObservations: () => read().sources,
  };
}
