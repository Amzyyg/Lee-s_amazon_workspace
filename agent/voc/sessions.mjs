import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { markInterrupted, readSessionFile, writeSessionFile } from '../session-files.mjs';

function vocStep(id, title, condition = null, rule = null) {
  return { id, title, state: 'pending', paid: false, startedAt: null, elapsedMs: null, condition, rule,
    truncated: null, done: null, total: null, error: null };
}

function updateStep(step, patch, now) {
  const updated = { ...step, ...patch };
  if (patch.state === 'running') updated.startedAt ??= now.toISOString();
  if (updated.startedAt) updated.elapsedMs = now.getTime() - Date.parse(updated.startedAt);
  return updated;
}

export function createSessions(directory) {
  const root = resolve(directory);
  const pathFor = id => join(root, 'session-' + id + '.json');

  function get(id) {
    return readSessionFile(pathFor(id));
  }

  function save(current, change, events = 1) {
    const session = {
      ...current, ...change, report: null, cursor: current.cursor + events, updatedAt: new Date().toISOString(),
    };
    if (['stopped', 'interrupted', 'failed', 'reported'].includes(change.state)) {
      session.activePhase = null;
      session.queuePosition = null;
      session.steps = (session.steps ?? []).map(step => {
        if (step.state === 'pending') return { ...step, state: 'skipped' };
        if (step.state !== 'running') return step;
        if (change.state === 'interrupted') return { ...step, state: 'stopped' };
        const error = change.error ?? null;
        const state = error ? 'failed' : change.state === 'reported' ? 'done' : 'stopped';
        return updateStep(step, { state, error }, new Date());
      });
    }
    writeSessionFile(pathFor(session.id), session);
    return session;
  }

  function all() {
    if (!existsSync(root)) return [];
    return readdirSync(root).filter(file => /^session-[a-z0-9][a-z0-9_-]{0,63}\.json$/.test(file))
      .map(file => get(file.slice(8, -5)));
  }

  for (const session of all()) {
    markInterrupted(session, current => ['queued', 'running'].includes(current.state),
      current => save(current, { state: 'interrupted' }));
  }

  function list() {
    return all().map(({ id, state, request, scope, updatedAt }) => ({
      id, state, request, title: scope?.title || request.input, updatedAt,
    })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  function prepare(current, request, { scope, variants, coverage, textStatus }) {
    const state = !scope && variants.length > 1 ? 'clarifying'
      : scope && textStatus.new + textStatus.complete > 0 ? 'draft' : 'blocked';
    return save(current ?? { id: randomUUID(), revision: 0, cursor: 0 }, {
      state, revision: (current?.revision ?? 0) + 1, confirmedRevision: null, runId: null, runSettings: null,
      request, scope, variants, coverage, textStatus, progress: null, advice: {}, error: null,
      steps: [], activePhase: null, queuePosition: null, partial: null,
    });
  }

  function confirm(current, runSettings, queuePosition = null, counts = null) {
    const { market, from, to } = current.scope;
    const condition = `所选站点 ${market} · ${from} 至 ${to}`;
    const preparation = counts ? [{ ...vocStep('label', '文本打标', null, '本次仅使用已保存的分析结果生成部分报告。'),
      state: 'skipped', done: 0, total: counts.remaining }]
      : [vocStep('texts', '读取评论和退货留言', condition, '按游标读取本次范围内的文本。'),
        vocStep('label', '文本打标', null, '只处理未完成文本，每批最多 8 条。')];
    const change = {
      confirmedRevision: current.revision, runId: randomUUID(), runSettings, error: null, partial: null,
      textStatus: counts ? { new: counts.remaining, complete: counts.analyzed } : current.textStatus,
      progress: { total: counts?.remaining ?? current.textStatus.new, done: 0, failed: 0 },
      steps: [...preparation, vocStep('report', '读取报告数据', condition),
        vocStep('advice', '生成改进建议', null, '用已核实的负面提及生成建议。')],
    };
    return queuePosition === null ? start(current, change)
      : save(current, { ...change, state: 'queued', queuePosition, activePhase: null });
  }

  function start(current, change = current) {
    const first = change.steps.findIndex(step => step.state === 'pending');
    const readingTexts = change.steps[first].id === 'texts';
    const started = { state: 'running', done: readingTexts ? 0 : null };
    const steps = change.steps.map((step, index) => index === first ? updateStep(step, started, new Date()) : step);
    return save(current, { ...change, steps, state: 'running', queuePosition: null, activePhase: readingTexts ? 'texts' : 'label' });
  }

  function saveSteps(session, patches, activePhase = session.activePhase, change) {
    const now = new Date();
    const steps = session.steps.map(step => patches[step.id] ? updateStep(step, patches[step.id], now) : step);
    return save(session, { ...change, steps, activePhase });
  }

  return { get, list, prepare, confirm, save, saveSteps, start };
}
