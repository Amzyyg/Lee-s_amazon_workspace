import { listDatasets, readDataset } from '../catalog.mjs';
import { createTaskJobs } from '../task-events.mjs';
import { buildPackageReport, sourceTime } from './report.mjs';
import { packageSourceFields } from './schema.mjs';
import { createPackageStore } from './store.mjs';

const packageAction = /^\/([a-z][a-z0-9_-]{0,63})\/(trial|enable|disable|rollback|run)$/;
const runAction = /^\/runs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/stop)?$/;
const postFields = new Map([
  ['trial', ['revision', 'version', 'inputs']],
  ['enable', ['revision', 'version', 'trialRunId', 'acceptAdded']],
  ['disable', ['revision']],
  ['rollback', ['revision', 'version', 'acceptAdded']],
  ['run', ['version', 'inputs']],
]);
const errors = {
  invalidRequest: '请求格式无效。', invalidManifest: '功能包声明无效，请检查字段和数据范围。',
  invalidInputs: '功能包输入无效，请检查字段和参数范围。', notFound: '接口不存在。',
  packagesUnavailable: '功能包存储不可用。', packagesConflict: '功能包已更新，请刷新后重试。',
  packageNotFound: '该功能包不存在。', packageVersionNotFound: '该功能包版本不存在。',
  packageVersionExists: '该版本已存在。', packagePermissionsRequired: '请确认功能包的数据读取权限。',
  packageTrialRequired: '请先完成该版本的有效试跑。', packageRollbackUnavailable: '该版本尚未启用过。',
  packageInactive: '该版本当前未启用。', packageRunNotFound: '该运行记录不存在。',
  serviceError: '功能包服务暂不可用。',
};
const failureMessages = {
  revoked: '登录已失效，请重新登录后再运行。',
  authUnavailable: '登录验证暂不可用。',
};

function exact(value, keys) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validRevision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validAction(body, action) {
  return exact(body, postFields.get(action)) &&
    (!Object.hasOwn(body, 'revision') || validRevision(body.revision)) &&
    (!Object.hasOwn(body, 'version') || Number.isSafeInteger(body.version) && body.version > 0) &&
    (!Object.hasOwn(body, 'acceptAdded') || body.acceptAdded === true) &&
    (!Object.hasOwn(body, 'trialRunId') || typeof body.trialRunId === 'string') &&
    (!Object.hasOwn(body, 'inputs') || body.inputs && typeof body.inputs === 'object' && !Array.isArray(body.inputs));
}

function availableSources(store) {
  const observed = new Map(store.sourceObservations().map(source => [source.id + '@' + source.version, source]));
  return listDatasets().map(({ id, version, title, description, grain, inputSchema, notAdditive, gaps }) => {
    const source = observed.get(id + '@' + version);
    const fields = packageSourceFields(id, version).map(({ id, meaning, unit, summable }) => ({
      id, meaning, ...(unit === undefined ? {} : { unit }), summable,
    }));
    return {
      id, version, title, description, grain, fields, inputSchema, notAdditive, gaps,
      asOf: source?.asOf ?? null, availability: source?.availability ?? 'unknown',
    };
  });
}

function stepEvidence(step, result) {
  const data = result.data;
  const scopedDate = step.dataset.id === 'sales' && step.dataset.version === 2 ? data.sourceCoverage?.asOf : null;
  return {
    id: step.id, state: data.completeness === 'unavailable' ? 'failed' : 'done',
    asOf: sourceTime(data.asOf) ?? sourceTime(scopedDate), fetchedAt: sourceTime(result.fetchedAt),
    truncated: data.truncated === true, error: data.completeness === 'unavailable' ? '来源数据不可用。' : null,
  };
}

function containsCredential(value, { secrets }) {
  const serialized = JSON.stringify(value);
  return secrets.some(secret => serialized.includes(JSON.stringify(secret).slice(1, -1)));
}

function requireCredentialFree(value, credentials) {
  if (containsCredential(value, credentials)) {
    throw Object.assign(new Error(errors.invalidInputs), { status: 400, code: 'invalidInputs' });
  }
}

export function createPackageHandler({ settingsDirectory, packagesDirectory, localKey, fetchImpl, getChannels, configuredChannelKeys }) {
  const jobs = createTaskJobs();
  let storage;

  function credentialReader(cookie) {
    const secrets = new Set([cookie.slice('yfn_admin_session='.length), localKey, ...configuredChannelKeys].filter(Boolean));
    return () => {
      for (const { apiKey } of getChannels()) {
        if (apiKey) secrets.add(apiKey);
      }
      return { secrets: [...secrets] };
    };
  }

  function start(store, id, action, body, request, readCredentials) {
    const { cookie, reserve, enqueue, watch, verifyQueued } = request;
    const credentials = readCredentials();
    const saved = store.view().packages.find(pkg => pkg.id === id)?.versions.find(item => item.manifest.version === body.version);
    if (saved) requireCredentialFree(saved.manifest, credentials);
    const { run, manifest, steps } = store.admit(id, { ...body, mode: action }, credentials);
    function saveStatus(patch) {
      try {
        return store.updateRun(run.id, patch, credentials);
      } catch {
        return null;
      }
    }

    function cancel(reason) {
      return reason === 'stopped' ? saveStatus({ state: 'stopped', error: null }) :
        saveStatus({ state: 'failed', error: failureMessages[reason] ?? errors.serviceError });
    }

    let job;
    async function execute() {
      const { signal } = job.controller;
      try {
        if (job.queued) {
          const verified = await verifyQueued();
          if (verified !== 204) job.controller.abort(verified === 401 ? 'revoked' : 'authUnavailable');
        }
        signal.throwIfAborted();
        store.updateRun(run.id, { state: 'running' }, credentials);
        const observations = Object.create(null);
        for (const step of steps) {
          signal.throwIfAborted();
          requireCredentialFree(step.params, readCredentials());
          store.updateRun(run.id, { steps: [{ id: step.id, state: 'running' }] }, credentials);
          let result;
          try {
            result = await readDataset({ ...step.dataset, params: step.params }, { cookie, localKey, signal, fetchImpl });
          } catch (error) {
            if (error.message === 'Authentication required') job.controller.abort('revoked');
            signal.throwIfAborted();
          }
          signal.throwIfAborted();
          if (result) observations[step.id] = result;
          const patch = result ? stepEvidence(step, result) : { id: step.id, state: 'failed', error: '读取数据失败。' };
          store.updateRun(run.id, { steps: [patch] }, readCredentials());
        }
        const reportCredentials = readCredentials();
        requireCredentialFree(manifest, reportCredentials);
        store.updateRun(run.id, buildPackageReport(manifest, observations, reportCredentials), reportCredentials);
      } catch {
        cancel(signal.reason);
      } finally {
        job.done();
      }
    }

    function schedule() {
      void execute().catch(() => cancel());
    }

    try {
      job = jobs.begin(run.id, reserve, watch, enqueue);
      if (!job.queued) {
        schedule();
        return store.getRun(run.id);
      }
      const position = job.park({
        start: schedule,
        move: queuePosition => saveStatus({ queuePosition }),
        cancel,
      });
      return store.updateRun(run.id, { queuePosition: position }, credentials);
    } catch (error) {
      cancel();
      job?.done();
      throw error;
    }
  }

  return async function handlePackage(request) {
    const { path, req, res, json, readWriteBody, cookie } = request;
    const send = (status, data) => json(res, status, data);
    const fail = (status, code) => send(status, { error: { code, message: errors[code] } });
    const readCredentials = credentialReader(cookie);
    const sendStored = (status, data) => containsCredential(data, readCredentials())
      ? fail(500, 'serviceError') : send(status, data);
    const record = runAction.exec(path);
    const action = packageAction.exec(path);
    try {
      if (req.method === 'GET') {
        if (path !== '' && path !== '/sources' && path !== '/runs' && (!record || record[2])) {
          return fail(404, 'notFound');
        }
        const store = storage ??= createPackageStore({ settingsDirectory, packagesDirectory });
        if (path === '') return sendStored(200, store.view());
        if (path === '/sources') return send(200, { sources: availableSources(store) });
        if (path === '/runs') return sendStored(200, { runs: store.listRuns() });
        const run = store.getRun(record[1]);
        return run ? sendStored(200, { run }) : fail(404, 'packageRunNotFound');
      }

      if (req.method !== 'POST' || (!action && !record?.[2] && path !== '/validate' && path !== '/drafts')) {
        return fail(404, 'notFound');
      }
      const body = await readWriteBody();
      if (!body) return;
      if (path === '/validate' || path === '/drafts') {
        const fields = path === '/validate' ? ['manifest'] : ['revision', 'manifest'];
        if (!exact(body, fields) || (path === '/drafts' && !validRevision(body.revision))) {
          return fail(400, 'invalidRequest');
        }
        const credentials = readCredentials();
        requireCredentialFree(body.manifest, credentials);
        const store = storage ??= createPackageStore({ settingsDirectory, packagesDirectory });
        return sendStored(200, path === '/validate'
          ? store.preview(body.manifest, credentials) : store.saveDraft(body, credentials));
      }
      if (record?.[2]) {
        if (!exact(body, [])) return fail(400, 'invalidRequest');
        const store = storage ??= createPackageStore({ settingsDirectory, packagesDirectory });
        const run = store.updateRun(record[1], { state: 'stopped', error: null }, readCredentials());
        jobs.stop(run.id);
        return sendStored(200, { run });
      }
      const [, id, op] = action;
      if (!validAction(body, op)) return fail(400, 'invalidRequest');
      const store = storage ??= createPackageStore({ settingsDirectory, packagesDirectory });
      if (op === 'run' || op === 'trial') {
        requireCredentialFree(body.inputs, readCredentials());
        return sendStored(202, { run: start(store, id, op, body, request, readCredentials) });
      }
      return sendStored(200, store[op](id, body));
    } catch (error) {
      if (Object.hasOwn(errors, error.code) && Number.isInteger(error.status)) return fail(error.status, error.code);
      return fail(500, 'serviceError');
    }
  };
}
