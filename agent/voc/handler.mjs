import { createEventFeeds, createTaskJobs } from '../task-events.mjs';
import { sendReportExport } from '../report-document.mjs';
import { createSessions } from './sessions.mjs';
import { adviseThemes, labelBatch } from './label.mjs';
import { buildVocDocument } from './document.mjs';

const route = /^\/api\/agent\/v2\/voc\/sessions(?:\/([a-z0-9][a-z0-9_-]{0,63})(?:\/(edit|confirm|stop|events|export\/(md|html)))?)?(?:\?cursor=(\d+))?$/;
const messages = {
  invalidRequest: '请求格式无效。', notFound: '未找到分析会话。', staleRevision: '分析范围已更新，请确认新范围。',
  running: '当前会话正在分析。', blocked: '没有可分析的文本。', vocUnavailable: '分析服务暂不可用。',
  turnLimit: '当前正在处理的请求已达上限。', streamLimit: '会话的连接数已达上限。',
  loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
  modelUnavailable: '所选模型暂不可用。',
  reportNotReady: '分析报告尚未生成。',
  partialUnavailable: '部分报告需要同时有已分析与未分析的文本，并能确认两者的数量。',
  analysisFailed: '文本分析失败。', storageFailed: '分析保存结果未确认，已停止本次分析。',
};

function respond(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function fail(res, status, code, message = messages[code]) {
  return respond(res, status, { error: { code, message } });
}

function publicSession({ runSettings, ...session }) {
  return { ...session, run: runSettings ?? null, steps: session.steps ?? [], activePhase: session.activePhase ?? null,
    queuePosition: session.queuePosition ?? null, canReportPartial: session.canReportPartial ?? false,
    partial: session.partial ?? null };
}

function partialCandidate(session) {
  return ['stopped', 'interrupted', 'failed'].includes(session.state) && session.confirmedRevision === session.revision;
}

function reportCounts(report) {
  if (!Array.isArray(report?.items)) return null;
  let analyzed = 0;
  for (const item of report.items) {
    if (item?.status === 'complete' && item.analysis && typeof item.analysis === 'object' && !Array.isArray(item.analysis)) {
      analyzed++;
    } else if (item?.status !== 'new' || item.analysis !== null) return null;
  }
  return { analyzed, remaining: report.items.length - analyzed };
}

function partialCounts(report) {
  const counts = reportCounts(report);
  return counts && counts.analyzed > 0 && counts.remaining > 0 ? counts : null;
}

export function createVocHandler({ directory, api, complete, resolveRun }) {
  const sessions = createSessions(directory);
  const jobs = createTaskJobs();
  const feeds = createEventFeeds();

  function publish(session, event, report = null) {
    const snapshot = publicSession(session);
    feeds.publish(session.id, session.cursor, event, snapshot, { ...snapshot, report });
  }

  async function finish(session, change, report, cookie, release) {
    const saved = sessions.save(session, change, 2);
    release?.();
    const checkPartial = partialCandidate(saved) && !['loginRequired', 'authUnavailable'].includes(change.error?.code);
    const snapshot = checkPartial ? await view(saved, cookie) : saved;
    if (sessions.get(saved.id).cursor === saved.cursor) {
      publish({ ...snapshot, cursor: snapshot.cursor - 1 }, 'state', report);
      publish(snapshot, 'end', report);
    }
    return snapshot;
  }

  async function readPartialReport(session, cookie) {
    try {
      const report = await api('report', { scope: session.scope }, { cookie, signal: new AbortController().signal });
      const counts = partialCounts(report);
      return counts && { report, counts };
    } catch {
      return null;
    }
  }

  async function view(session, cookie) {
    if (partialCandidate(session)) {
      // A run cancelled in the queue has only the inventory verified when its scope was prepared or confirmed.
      if (session.steps?.length && session.steps.every(step => step.startedAt === null)) {
        return { ...session, canReportPartial: session.textStatus?.new > 0 && session.textStatus?.complete > 0 };
      }
      return { ...session, canReportPartial: Boolean(await readPartialReport(session, cookie)) };
    }
    if (session.state !== 'reported') return session;
    const report = await api('report', { scope: session.scope }, { cookie, signal: new AbortController().signal });
    if (!session.partial) return { ...session, report };
    const counts = reportCounts(report);
    if (!counts) throw Object.assign(new Error(), { status: 409, code: 'partialUnavailable', reason: messages.partialUnavailable });
    const { adviceAnalyzed = session.partial.analyzed } = session.partial;
    return { ...session, report, partial: { ...counts, adviceAnalyzed } };
  }

  async function viewLatest(session, cookie) {
    let current = session;
    while (current.state === 'reported' || partialCandidate(current)) {
      const snapshot = await view(current, cookie);
      current = sessions.get(current.id);
      if (current.cursor === snapshot.cursor) return snapshot;
    }
    return current;
  }

  return async function handle({ req, res, body, watch, reserve, enqueue, verifyQueued, redact, cookie }) {
    const match = route.exec(req.url);
    if (!match) return fail(res, 404, 'notFound');
    const [, id, action, format, cursor] = match;
    if (cursor && action !== 'events') return fail(res, 404, 'notFound');
    const session = id ? sessions.get(id) : null;
    if (id && !session) return fail(res, 404, 'notFound');
    try {
      if (req.method === 'GET') {
        if (!id) return respond(res, 200, { sessions: sessions.list() });
        if (!action) return respond(res, 200, publicSession(await viewLatest(session, cookie)));
        if (format) {
          if (session.state !== 'reported') return fail(res, 409, 'reportNotReady');
          const { report, advice, partial } = await view(session, cookie);
          return sendReportExport(res, format, buildVocDocument({ report, advice, partial, exportedAt: new Date() }));
        }
        if (action !== 'events') return fail(res, 404, 'notFound');
        const snapshot = await viewLatest(session, cookie);
        return feeds.stream({
          req, res, key: id, rawCursor: cursor, snapshot: publicSession(snapshot), live: jobs.has(id), watch, fail,
          authError(status) {
            const code = status === 'revoked' ? 'loginRequired' : 'authUnavailable';
            return { error: { code, message: messages[code] } };
          },
          replayPayload(saved, current) {
            if (saved.state === 'reported' && saved.runId === current.runId && current.report) {
              return { ...saved, report: current.report, partial: current.partial ?? null };
            }
            return { ...saved, report: null, partial: null };
          },
        });
      }
      if (req.method !== 'POST' || (id && !['edit', 'confirm', 'stop'].includes(action))) {
        return fail(res, 404, 'notFound');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'invalidRequest');
      if (action === 'stop') {
        if (Object.keys(body).length) return fail(res, 400, 'invalidRequest');
        if (!['queued', 'running'].includes(session.state)) return respond(res, 200, publicSession(await viewLatest(session, cookie)));
        const stopping = finish(session, { state: 'stopped' }, null, cookie);
        jobs.stop(id);
        const stopped = await stopping;
        if (!jobs.has(id)) feeds.retire(id);
        return respond(res, 200, publicSession(stopped));
      }
      if (id && !Number.isSafeInteger(body.revision)) return fail(res, 400, 'invalidRequest');
      if (id && body.revision !== session.revision) return fail(res, 409, 'staleRevision');
      if (action === 'confirm') {
        if (Object.keys(body).some(key => !['revision', 'run', 'useExistingOnly'].includes(key)) ||
            (Object.hasOwn(body, 'useExistingOnly') && body.useExistingOnly !== true)) return fail(res, 400, 'invalidRequest');
        const useExistingOnly = body.useExistingOnly === true;
        let source;
        if (useExistingOnly) {
          if (!partialCandidate(session)) return fail(res, 409, 'partialUnavailable');
          source = await readPartialReport(session, cookie);
          if (!source || sessions.get(id).cursor !== session.cursor) return fail(res, 409, 'partialUnavailable');
        }
        const retry = session.state === 'reported' &&
          (session.partial || session.progress.failed > 0 || session.error?.code === 'adviceFailed');
        if (session.state === 'queued') return respond(res, 202, publicSession(session));
        if (session.state === 'running' || (session.state === 'reported' && !retry)) {
          return respond(res, 200, publicSession(await view(session, cookie)));
        }
        if (session.state === 'clarifying') return fail(res, 400, 'invalidRequest');
        if (session.state === 'blocked') return fail(res, 422, 'blocked');
        let selection;
        try {
          selection = resolveRun('voc', body.run);
        } catch (error) {
          if (error.code === 'modelUnavailable' || error.code === 'invalidRequest') return fail(res, error.status, error.code);
          throw error;
        }
        const job = jobs.begin(id, reserve, watch, enqueue);
        if (!job) return fail(res, 429, 'turnLimit');
        function done() {
          job.done();
          if (!jobs.has(id)) feeds.retire(id);
        }
        function failRun(current, code) {
          return finish(current, { state: 'failed', error: { code, message: messages[code] } }, null, cookie);
        }
        async function startQueued() {
          const signal = job.controller.signal;
          try {
            const started = sessions.start(sessions.get(id));
            publish(started, 'state');
            const status = await verifyQueued();
            signal.throwIfAborted();
            if (status !== 204) return await failRun(started, status === 401 ? 'loginRequired' : 'authUnavailable');
            await run(started, cookie, selection, signal, job.done, useExistingOnly);
          } catch {
            const current = sessions.get(id);
            if (current.runId === running.runId && ['queued', 'running'].includes(current.state)) {
              await failRun(current, signal.reason === 'revoked' ? 'loginRequired'
                : signal.reason === 'authUnavailable' ? 'authUnavailable' : 'vocUnavailable');
            }
          } finally {
            done();
          }
        }
        let running;
        try {
          const position = job.queued ? job.park({
            start: () => void startQueued(),
            move: next => publish(sessions.save(sessions.get(id), { queuePosition: next }), 'state'),
            cancel(reason) {
              if (reason !== 'stopped') {
                void failRun(sessions.get(id), reason === 'revoked' ? 'loginRequired' : 'authUnavailable').finally(() => {
                  if (!jobs.has(id)) feeds.retire(id);
                });
              }
            },
          }) : null;
          running = sessions.confirm(session, selection, position, source?.counts);
          publish(running, 'state');
        } catch (error) {
          done();
          throw error;
        }
        if (!job.queued) void run(running, cookie, selection, job.controller.signal, job.done, useExistingOnly, source?.report).finally(done);
        return respond(res, 202, publicSession(running));
      }
      if (session?.state === 'queued') return fail(res, 429, 'turnLimit');
      if (session?.state === 'running') return fail(res, 409, 'running');
      const fields = ['input', 'market', 'from', 'to'];
      if (id) fields.push('revision');
      if (Object.keys(body).some(key => !fields.includes(key)) ||
          ![body.input, body.market].every(value => typeof value === 'string' && value.trim()) ||
          [body.from, body.to].some(value => value != null && typeof value !== 'string')) {
        return fail(res, 400, 'invalidRequest');
      }
      const request = {
        input: redact(body.input.trim()), market: body.market.trim(), from: body.from ?? null, to: body.to ?? null,
      };
      const preview = await api('preview', request, { cookie, signal: new AbortController().signal });
      const current = id ? sessions.get(id) : null;
      if (id && current.revision !== body.revision) return fail(res, 409, 'staleRevision');
      if (current?.state === 'queued') return fail(res, 429, 'turnLimit');
      if (current?.state === 'running') return fail(res, 409, 'running');
      const saved = sessions.prepare(current, request, preview);
      publish(saved, 'state');
      feeds.retire(saved.id);
      return respond(res, id ? 200 : 201, publicSession(saved));
    } catch (error) {
      if (error.code && error.reason) return fail(res, error.status ?? 400, error.code, redact(error.reason));
      return fail(res, 503, 'vocUnavailable');
    }
  };

  async function run(session, cookie, selection, signal, release, useExistingOnly, existingReport) {
    const { id, scope, runId } = session;
    const options = { cookie, signal };
    const completeForRun = input => complete({ ...input, selection });
    function active() {
      signal.throwIfAborted();
      const current = sessions.get(id);
      return current.runId === runId && current.state === 'running';
    }
    function recordSteps(patches, phase, change) {
      session = sessions.saveSteps(session, patches, phase, change);
      publish(session, 'state');
    }
    async function finishReport(report, progress, textStatus, partial = null) {
      const themes = themeInputs(report);
      recordSteps({ report: { state: 'done' },
        advice: { state: 'running', condition: `${themes.length} 个待改进主题` },
        ...(partial ? { label: { total: partial.remaining } } : {}) }, 'advice');
      let advice;
      try {
        advice = await adviseThemes({ themes, complete: completeForRun, signal });
      } catch {
        if (!active()) return;
        const error = { code: 'adviceFailed', message: '改进建议没有生成，可重新生成。' };
        return finish(session, { state: 'reported', advice: {}, progress, textStatus, error, partial }, report, cookie);
      }
      if (!active()) return;
      return finish(session, { state: 'reported', advice, progress, textStatus, partial }, report, cookie);
    }
    let code = 'analysisFailed';
    try {
      if (useExistingOnly) {
        code = 'partialUnavailable';
        const report = existingReport ?? await api('report', { scope }, options);
        if (!active()) return;
        const partial = partialCounts(report);
        if (!partial) return await finish(session, { state: 'failed', error: { code, message: messages[code] } }, null, cookie, release);
        code = 'analysisFailed';
        const textStatus = { new: partial.remaining, complete: partial.analyzed };
        const progress = { total: partial.remaining, done: 0, failed: 0 };
        return await finishReport(report, progress, textStatus, { ...partial, adviceAnalyzed: partial.analyzed });
      }
      const pending = [];
      let completed = 0;
      let cursor;
      do {
        const page = await api('texts', { scope, cursor }, options);
        if (!active()) return;
        for (const item of page.items) {
          if (item.status === 'new') pending.push(item);
          else completed++;
        }
        cursor = page.nextCursor;
        if (cursor != null) recordSteps({ texts: { done: pending.length + completed } });
      } while (cursor != null);

      const progress = { total: pending.length, done: 0, failed: 0 };
      const read = pending.length + completed;
      recordSteps({ texts: { state: 'done', done: read, total: read, truncated: false },
        label: { state: pending.length ? 'running' : 'skipped', done: 0, total: pending.length } }, 'label');
      for (let i = 0; i < pending.length; i += 8) {
        const items = pending.slice(i, i + 8);
        let batch;
        try {
          const { tags } = await api('tags', {}, options);
          if (!active()) return;
          batch = await labelBatch({ items, tags, complete: completeForRun, signal });
        } catch {
          progress.failed += items.length;
        }
        if (!active()) return;
        if (batch) {
          progress.failed += batch.failed.length;
          if (batch.results.length) {
            code = 'storageFailed';
            const stored = await api('analyses', { scope, model: selection.model, items: batch.results }, options);
            if (!active()) return;
            const confirmed = stored.stored.concat(stored.alreadyComplete);
            if (confirmed.length !== batch.results.length || !batch.results.every(({ itemRef }) =>
              confirmed.some(ref => ref.source === itemRef.source && ref.sourceKey === itemRef.sourceKey &&
                ref.textHash === itemRef.textHash))) {
              return await finish(session, { state: 'failed', error: { code, message: messages[code] } }, null, cookie, release);
            }
            code = 'analysisFailed';
            progress.done += batch.results.length;
          }
        }
        recordSteps({ label: { done: progress.done } }, 'label', {
          progress: { ...progress },
          textStatus: { new: pending.length - progress.done, complete: completed + progress.done },
        });
      }

      const labelError = progress.failed ? { code, message: `${progress.failed} 条文本分析失败。` } : null;
      recordSteps({ label: { state: labelError ? 'failed' : pending.length ? 'done' : 'skipped', error: labelError },
        report: { state: 'running' } }, 'label');
      const report = await api('report', { scope }, options);
      if (!active()) return;
      const textStatus = { new: progress.failed, complete: completed + progress.done };
      if (!textStatus.complete && !report.items.some(item => item.analysis)) {
        return await finish(session, { state: 'failed', progress, textStatus, error: { code, message: messages[code] } }, null, cookie, release);
      }
      return await finishReport(report, progress, textStatus);
    } catch {
      const current = sessions.get(id);
      if (current.runId !== runId || current.state !== 'running') return;
      if (signal.reason === 'revoked') code = 'loginRequired';
      if (signal.reason === 'authUnavailable') code = 'authUnavailable';
      await finish(current, { state: 'failed', error: { code, message: messages[code] } }, null, cookie, release);
    }
  }
}

function themeInputs({ europe, selected, tags, items }) {
  const names = new Map(tags.map(tag => [tag.id, tag.name]));
  const quotesByTheme = new Map();
  for (const { analysis } of items) {
    if (!analysis) continue;
    for (const mention of analysis.mentions) {
      if (mention.needsReview || mention.polarity !== 'negative') continue;
      if (!quotesByTheme.has(mention.themeId)) quotesByTheme.set(mention.themeId, []);
      quotesByTheme.get(mention.themeId).push(mention.quote);
    }
  }
  return (europe ?? selected).fixFirst.map(({ themeId, pairs }) => ({
    themeId, name: names.get(themeId),
    pairs: pairs.map(({ partId, issueId }) => ({ part: names.get(partId), issue: names.get(issueId) })),
    quotes: quotesByTheme.get(themeId),
  }));
}
