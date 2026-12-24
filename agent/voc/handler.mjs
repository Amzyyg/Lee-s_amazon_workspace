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
  return { ...session, run: runSettings ?? null };
}

export function createVocHandler({ directory, api, complete, resolveRun }) {
  const sessions = createSessions(directory);
  const jobs = createTaskJobs();
  const feeds = createEventFeeds();

  function publish(session, event, report = null) {
    const snapshot = publicSession(session);
    feeds.publish(session.id, session.cursor, event, snapshot, { ...snapshot, report });
  }

  function finish(session, change, report) {
    const saved = sessions.save(session, change, 2);
    publish({ ...saved, cursor: saved.cursor - 1 }, 'state', report);
    publish(saved, 'end', report);
    return saved;
  }

  async function view(session, cookie) {
    if (session.state !== 'reported') return session;
    const report = await api('report', { scope: session.scope }, { cookie, signal: new AbortController().signal });
    return { ...session, report };
  }

  return async function handle({ req, res, body, watch, reserve, redact, cookie }) {
    const match = route.exec(req.url);
    if (!match) return fail(res, 404, 'notFound');
    const [, id, action, format, cursor] = match;
    if (cursor && action !== 'events') return fail(res, 404, 'notFound');
    const session = id ? sessions.get(id) : null;
    if (id && !session) return fail(res, 404, 'notFound');
    try {
      if (req.method === 'GET') {
        if (!id) return respond(res, 200, { sessions: sessions.list() });
        if (!action) return respond(res, 200, publicSession(await view(session, cookie)));
        if (format) {
          if (session.state !== 'reported') return fail(res, 409, 'reportNotReady');
          const { report, advice } = await view(session, cookie);
          return sendReportExport(res, format, buildVocDocument({ report, advice, exportedAt: new Date() }));
        }
        if (action !== 'events') return fail(res, 404, 'notFound');
        let snapshot = session;
        while (snapshot.state === 'reported') {
          const reported = await view(snapshot, cookie);
          const current = sessions.get(id);
          if (current.cursor === reported.cursor) {
            snapshot = reported;
            break;
          }
          snapshot = current;
        }
        return feeds.stream({
          req, res, key: id, rawCursor: cursor, snapshot: publicSession(snapshot), live: jobs.has(id), watch, fail,
          authError(status) {
            const code = status === 'revoked' ? 'loginRequired' : 'authUnavailable';
            return { error: { code, message: messages[code] } };
          },
          replayPayload(saved, current) {
            const report = saved.state === 'reported' && saved.runId === current.runId ? current.report : null;
            return { ...saved, report };
          },
        });
      }
      if (req.method !== 'POST' || (id && !['edit', 'confirm', 'stop'].includes(action))) {
        return fail(res, 404, 'notFound');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'invalidRequest');
      if (action === 'stop') {
        if (Object.keys(body).length) return fail(res, 400, 'invalidRequest');
        if (session.state !== 'running') return respond(res, 200, publicSession(await view(session, cookie)));
        const stopped = finish(session, { state: 'stopped' });
        jobs.stop(id);
        feeds.retire(id);
        return respond(res, 200, publicSession(stopped));
      }
      if (id && !Number.isSafeInteger(body.revision)) return fail(res, 400, 'invalidRequest');
      if (id && body.revision !== session.revision) return fail(res, 409, 'staleRevision');
      if (action === 'confirm') {
        if (Object.keys(body).some(key => key !== 'revision' && key !== 'run')) return fail(res, 400, 'invalidRequest');
        const retry = session.state === 'reported' &&
          (session.progress.failed > 0 || session.error?.code === 'adviceFailed');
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
        const job = jobs.begin(id, reserve, watch);
        if (!job) return fail(res, 429, 'turnLimit');
        let running;
        try {
          running = sessions.confirm(session, selection);
          publish(running, 'state');
        } catch (error) {
          job.done();
          feeds.retire(id);
          throw error;
        }
        void run(running, cookie, selection, job.controller.signal).finally(() => {
          job.done();
          if (!jobs.has(id)) feeds.retire(id);
        });
        return respond(res, 202, publicSession(running));
      }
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

  async function run(session, cookie, selection, signal) {
    const { id, scope, runId } = session;
    const options = { cookie, signal };
    const completeForRun = input => complete({ ...input, selection });
    function active() {
      signal.throwIfAborted();
      const current = sessions.get(id);
      return current.runId === runId && current.state === 'running';
    }
    let code = 'analysisFailed';
    try {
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
      } while (cursor != null);

      const progress = { total: pending.length, done: 0, failed: 0 };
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
              return finish(session, { state: 'failed', error: { code, message: messages[code] } });
            }
            code = 'analysisFailed';
            progress.done += batch.results.length;
          }
        }
        session = sessions.save(session, {
          progress: { ...progress },
          textStatus: { new: pending.length - progress.done, complete: completed + progress.done },
        });
        publish(session, 'state');
      }

      const report = await api('report', { scope }, options);
      if (!active()) return;
      const textStatus = { new: progress.failed, complete: completed + progress.done };
      if (!textStatus.complete && !report.items.some(item => item.analysis)) {
        return finish(session, { state: 'failed', progress, textStatus, error: { code, message: messages[code] } });
      }
      const themes = themeInputs(report);
      let advice;
      try {
        advice = await adviseThemes({ themes, complete: completeForRun, signal });
      } catch {
        if (!active()) return;
        const error = { code: 'adviceFailed', message: '改进建议没有生成，可重新生成。' };
        return finish(session, { state: 'reported', advice: {}, progress, textStatus, error }, report);
      }
      if (!active()) return;
      finish(session, { state: 'reported', advice, progress, textStatus }, report);
    } catch {
      const current = sessions.get(id);
      if (current.runId !== runId || current.state !== 'running') return;
      if (signal.reason === 'revoked') code = 'loginRequired';
      if (signal.reason === 'authUnavailable') code = 'authUnavailable';
      finish(current, { state: 'failed', error: { code, message: messages[code] } });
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
