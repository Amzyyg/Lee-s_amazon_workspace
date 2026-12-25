import { randomUUID } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { markInterrupted, readSessionFile, writeSessionFile } from '../session-files.mjs';
import { resolveMessageEvidence } from './narrative.mjs';

const processRunOwner = randomUUID();
const emptyEstimate = { total: null, reusable: null, estimatedNewCalls: null, authorizedCap: 0 };

function closeSteps(session, state, error = null, endedAt = Date.now()) {
  session.activePhase = null;
  session.queuePosition = null;
  session.waiting = null;
  session.steps = (session.steps ?? []).map(step => {
    if (step.state === 'pending') return { ...step, state: 'skipped' };
    if (step.state !== 'running') return step;
    const elapsedMs = endedAt === null ? step.elapsedMs : endedAt - Date.parse(step.startedAt);
    return { ...step, state, elapsedMs, error };
  });
}

export function createSessions(directory) {
  const root = resolve(directory);

  function entryDirectory(entry) {
    if (entry !== 'category' && entry !== 'product') throw new TypeError('Invalid research entry');
    return join(root, entry);
  }

  function pathFor(entry, sessionId) {
    if (typeof sessionId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(sessionId)) {
      throw new TypeError('Invalid research session id');
    }
    return join(entryDirectory(entry), `session-${sessionId}.json`);
  }

  function read(path) {
    const state = readSessionFile(path);
    if (state === null) return null;
    if (state.state === undefined) {
      state.id = state.sessionId;
      state.title = '';
      state.state = state.run?.status === 'completed' ? 'reported' : state.run?.status ?? 'draft';
      state.confirmedRevision = state.confirmation?.revision ?? null;
      state.runId = state.run?.id ?? null;
      state.question = null;
      state.estimate = { ...emptyEstimate };
      state.gaps = [];
      state.cursor ??= 0;
      state.error = null;
      state.updatedAt ??= statSync(path).mtime.toISOString();
      if (state.confirmation) state.confirmation.useExistingOnly = false;
    }
    markInterrupted(state, current => ['running', 'queued'].includes(current.run?.status) &&
      current.run.owner !== processRunOwner, current => {
      current.run.status = 'interrupted';
      current.state = 'interrupted';
      closeSteps(current, 'stopped', null, null);
      write(path, current);
    });
    if (state.report?.evidence) {
      for (const message of state.messages) {
        if (message.role === 'assistant' && !message.evidence && message.segments) {
          const evidence = resolveMessageEvidence(message.segments, state.report.evidence);
          if (evidence) message.evidence = evidence;
        }
      }
    }
    return state;
  }

  function write(path, state) {
    state.updatedAt = new Date().toISOString();
    writeSessionFile(path, state);
  }

  function get(entry, sessionId) {
    return read(pathFor(entry, sessionId));
  }

  function list(entry) {
    const directory = entryDirectory(entry);
    let files;
    try {
      files = readdirSync(directory);
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    return files.filter(file => /^session-[a-z0-9][a-z0-9_-]{0,63}\.json$/.test(file))
      .map(file => read(join(directory, file))).filter(Boolean)
      .map(({ id, sessionId, title, state, updatedAt }) => ({ id: id ?? sessionId, title, state, updatedAt }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  function create(entry, sessionId, draft) {
    const path = pathFor(entry, sessionId);
    if (read(path) !== null) throw new Error('Research session already exists');
    const state = {
      id: sessionId, entry, sessionId, title: '', state: 'draft', draft, revision: 1,
      confirmation: null, confirmedRevision: null, run: null, runId: null,
      question: null, estimate: { ...emptyEstimate },
      gaps: [], evidence: null, report: null, messages: [], cursor: 0, error: null,
      steps: [], activePhase: null, queuePosition: null, waiting: null,
    };
    write(path, state);
    return state;
  }

  // Keep the entire read and atomic replacement synchronous so requests cannot
  // interleave their revisions or create separate runs for one confirmation.
  function update(entry, sessionId, change) {
    const path = pathFor(entry, sessionId);
    const state = read(path);
    if (state === null) throw new Error('Research session does not exist');
    const changed = change(state);
    if (changed !== false) write(path, state);
    return state;
  }

  function advanceCursor(entry, sessionId) {
    const path = pathFor(entry, sessionId);
    const state = readSessionFile(path);
    if (state === null) throw new Error('Research session does not exist');
    if (state.state === undefined) state.updatedAt ??= statSync(path).mtime.toISOString();
    state.cursor = (state.cursor ?? 0) + 1;
    writeSessionFile(path, state);
    return state.cursor;
  }

  function requireRevision(state, revision) {
    if (state.revision !== revision) throw stateError('staleRevision', 'Stale research revision');
  }

  function edit(entry, sessionId, revision, patch) {
    return update(entry, sessionId, state => {
      requireRevision(state, revision);
      if (state.state === 'running') state.run.status = 'stopped';
      if (state.question?.kind === 'node' && state.run?.lookup?.choices.some(option => option.value === patch.node?.id)) {
        state.resolvedNode = patch.node.id;
      } else if (Object.hasOwn(patch, 'node') || Object.hasOwn(patch, 'market')) delete state.resolvedNode;
      state.draft = { ...state.draft, ...patch };
      if (entry === 'product' && state.draft.node && !patch.node &&
          ['market', 'object', 'keywords', 'asins'].some(key => Object.hasOwn(patch, key))) delete state.draft.node;
      if (!state.draft.node) delete state.resolvedNode;
      delete state.plan;
      state.steps = [];
      state.activePhase = null;
      state.revision += 1;
      state.confirmation = null;
      state.confirmedRevision = null;
      state.state = 'draft';
      state.question = null;
      state.error = null;
    });
  }

  function stateError(code, message) {
    return Object.assign(new Error(message), { code });
  }

  function setPreparation(entry, sessionId, revision, { state, title, question, estimate, gaps, error, plan }) {
    if (!['clarifying', 'draft', 'blocked'].includes(state)) throw new TypeError('Invalid research preparation state');
    return update(entry, sessionId, current => {
      requireRevision(current, revision);
      if (current.state === 'running') throw stateError('running', 'Research run is active');
      current.state = state;
      current.title = title ?? current.title;
      current.question = state === 'clarifying' ? question : null;
      current.estimate = { ...current.estimate, ...estimate, authorizedCap: plan ? estimate.authorizedCap : 0 };
      if (plan) current.plan = plan;
      else delete current.plan;
      current.gaps = gaps ?? current.gaps;
      current.error = error ?? null;
    });
  }

  function confirm(entry, sessionId, revision, useExistingOnly = false, selection, consent, existing, steps = [], queuePosition = null) {
    const state = update(entry, sessionId, current => {
      requireRevision(current, revision);
      if (current.confirmation !== null && ['queued', 'running', 'reported'].includes(current.state)) return false;
      if (existing) {
        current.gaps = existing.gaps;
        current.estimate = { ...existing.estimate, authorizedCap: 0 };
      }
      if (current.gaps.length && useExistingOnly !== true && !consent) {
        const error = stateError('snapshotGap', 'Confirmation requires using existing evidence only');
        error.gaps = current.gaps;
        throw error;
      }
      const state = queuePosition === null ? 'running' : 'queued';
      current.run = { id: randomUUID(), revision, status: state, owner: processRunOwner, draft: current.draft };
      current.runSettings = selection;
      current.confirmation = { revision, runId: current.run.id, useExistingOnly: useExistingOnly === true };
      if (consent) {
        current.run.plan = current.plan;
        current.confirmation.consent = consent;
      }
      delete current.plan;
      current.confirmedRevision = revision;
      current.runId = current.run.id;
      current.state = state;
      current.queuePosition = queuePosition;
      current.waiting = null;
      current.steps = steps;
      current.activePhase = null;
      current.question = null;
      current.error = null;
      current.evidence = null;
      current.report = null;
      delete current.reportGeneratedAt;
    });
    return state.run;
  }

  function moveQueued(entry, sessionId, position) {
    return update(entry, sessionId, state => {
      if (state.state !== 'queued') return false;
      state.queuePosition = position;
      if (position === null) state.state = state.run.status = 'running';
    });
  }

  function setWaiting(entry, sessionId, waiting) {
    return update(entry, sessionId, state => {
      state.waiting = waiting;
    });
  }

  function updateStep(entry, sessionId, runId, id, patch, phase) {
    return update(entry, sessionId, state => {
      if (state.runId !== runId || state.state !== 'running') return false;
      let step = state.steps.find(item => item.id === id);
      if (!step) {
        step = { id };
        state.steps.push(step);
      }
      Object.assign(step, patch);
      if (phase) state.activePhase = phase;
      if (patch.state === 'running') step.startedAt ??= new Date().toISOString();
      if (step.startedAt) step.elapsedMs = Date.now() - Date.parse(step.startedAt);
    });
  }

  function recordData(entry, sessionId, runId, snapshot, usable, gaps) {
    return update(entry, sessionId, state => {
      if (state.runId !== runId || state.state !== 'running') return false;
      state.fetched = { revision: state.revision, runId, snapshot, usable };
      state.gaps = gaps;
    });
  }

  function finishLookup(entry, sessionId, runId, { choices, categoryId }) {
    return update(entry, sessionId, state => {
      if (state.runId !== runId || state.state !== 'running') return false;
      state.run.status = 'completed';
      closeSteps(state, 'done');
      state.run.lookup = { choices, categoryId };
      state.revision += 1;
      state.confirmedRevision = null;
      state.confirmation = null;
      state.estimate = { ...emptyEstimate };
      state.gaps = [];
      if (choices.length) {
        state.state = 'clarifying';
        state.question = { kind: 'node', text: '找到多个类目，请选择要调研的类目。', options: choices };
      } else {
        state.state = 'draft';
        state.draft.node = { id: categoryId.replaceAll(':', '_'), path: state.draft.object ?? categoryId };
        state.resolvedNode = state.draft.node.id;
      }
    });
  }

  function finishRun(entry, sessionId, runId, { status, evidence, report, error = null }) {
    return update(entry, sessionId, state => {
      if (state.run?.id === runId && state.run.status === 'stopped') return false;
      if (state.run?.id !== runId || !['queued', 'running'].includes(state.run.status)) throw new Error('Research run is inactive');
      const stateName = status === 'completed' ? 'reported' : status;
      if (!['reported', 'blocked', 'failed'].includes(stateName)) throw new TypeError('Invalid research finish state');
      state.run.status = status;
      state.state = stateName;
      state.evidence = evidence;
      state.report = report;
      if (report) state.reportGeneratedAt ??= new Date().toISOString();
      state.error = error;
      closeSteps(state, error ? 'failed' : 'skipped', error);
    });
  }

  function stop(entry, sessionId) {
    return update(entry, sessionId, state => {
      if (!['queued', 'running'].includes(state.state)) return false;
      state.run.status = 'stopped';
      state.state = 'stopped';
      closeSteps(state, 'stopped');
    });
  }

  function appendMessage(entry, sessionId, message, selection) {
    return update(entry, sessionId, state => {
      state.messages.push(message);
      if (selection !== undefined) state.runSettings = selection;
    });
  }

  function recordValidation(entry, sessionId, validation) {
    return update(entry, sessionId, state => {
      state.validation ??= [];
      state.validation.push(validation);
    });
  }

  return { create, get, list, edit, setPreparation, confirm, recordData, finishLookup,
    stop, finishRun, appendMessage, recordValidation, advanceCursor, updateStep, moveQueued, setWaiting };
}
