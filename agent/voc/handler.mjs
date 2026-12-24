import { createSessions } from './sessions.mjs';
import { adviseThemes, labelBatch } from './label.mjs';

const route = /^\/api\/agent\/v2\/voc\/sessions(?:\/([a-z0-9][a-z0-9_-]{0,63})(?:\/(edit|confirm|stop|events))?)?(?:\?cursor=(\d+))?$/;
const messages = {
  invalidRequest: '请求格式无效。', notFound: '未找到分析会话。', staleRevision: '分析范围已更新，请确认新范围。',
  running: '当前会话正在分析。', blocked: '没有可分析的文本。', vocUnavailable: '分析服务暂不可用。',
  turnLimit: '当前正在处理的请求已达上限。', streamLimit: '会话的连接数已达上限。',
  loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
  analysisFailed: '文本分析失败。', storageFailed: '分析保存结果未确认，已停止本次分析。',
};

function respond(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function fail(res, status, code, message = messages[code]) {
  return respond(res, status, { error: { code, message } });
}

function frame(event, session) {
  return 'id: ' + session.cursor + '\nevent: ' + event + '\ndata: ' + JSON.stringify(session) + '\n\n';
}

export function createVocHandler({ directory, api, complete, modelName }) {
  const sessions = createSessions(directory);
  const jobs = new Map();
  const feeds = new Map();

  function feed(id) {
    if (!feeds.has(id)) feeds.set(id, { events: [], listeners: new Set() });
    return feeds.get(id);
  }

  function publish(session, event, report = null) {
    const current = feed(session.id);
    current.events.push({ session, event });
    if (current.events.length > 12) current.events.shift();
    for (const send of current.listeners) send(frame(event, { ...session, report }), event === 'end');
  }

  function finish(session, change, report) {
    const saved = sessions.save(session, change, 2);
    publish({ ...saved, cursor: saved.cursor - 1 }, 'state', report);
    publish(saved, 'end', report);
    return saved;
  }

  function stream(req, res, session, raw, watch) {
    const cursor = req.headers['last-event-id'] ?? raw ?? '0';
    if (typeof cursor !== 'string' || !/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) {
      return fail(res, 400, 'invalidRequest');
    }
    const current = feed(session.id);
    if (current.listeners.size >= 8) return fail(res, 429, 'streamLimit');
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = (data, end) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(data);
      if (end || res.writableLength > 512 * 1024) res.end();
    };
    const first = current.events[0]?.session.cursor ?? session.cursor + 1;
    if (Number(cursor) === 0 || Number(cursor) < first - 1 || Number(cursor) > session.cursor) {
      send(frame('reset', session));
    } else {
      for (const item of current.events) {
        if (item.session.cursor <= Number(cursor)) continue;
        const report = item.session.state === 'reported' && item.session.runId === session.runId ? session.report : null;
        send(frame(item.event, { ...item.session, report }));
      }
    }
    if (session.state !== 'running' || res.writableEnded || res.destroyed) {
      if (!res.writableEnded && !res.destroyed) res.end();
      return;
    }
    current.listeners.add(send);
    const clear = watch(status => {
      const code = status === 'revoked' ? 'loginRequired' : 'authUnavailable';
      send('event: end\ndata: ' + JSON.stringify({ error: { code, message: messages[code] } }) + '\n\n', true);
    }, () => send(': keep-alive\n\n'));
    res.once('close', () => {
      clear();
      current.listeners.delete(send);
    });
  }

  async function view(session, cookie) {
    if (session.state !== 'reported') return session;
    const report = await api('report', { scope: session.scope }, { cookie, signal: new AbortController().signal });
    return { ...session, report };
  }

  return async function handle({ req, res, body, watch, reserve, redact, hasModel, cookie }) {
    const match = route.exec(req.url);
    if (!match) return fail(res, 404, 'notFound');
    const [, id, action, cursor] = match;
    if (cursor && action !== 'events') return fail(res, 404, 'notFound');
    const session = id ? sessions.get(id) : null;
    if (id && !session) return fail(res, 404, 'notFound');
    try {
      if (req.method === 'GET') {
        if (!id) return respond(res, 200, { sessions: sessions.list() });
        if (!action) return respond(res, 200, await view(session, cookie));
        if (action !== 'events') return fail(res, 404, 'notFound');
        const snapshot = session.state === 'reported' ? await view(session, cookie) : session;
        return stream(req, res, snapshot, cursor, watch);
      }
      if (req.method !== 'POST' || (id && !['edit', 'confirm', 'stop'].includes(action))) {
        return fail(res, 404, 'notFound');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'invalidRequest');
      if (action === 'stop') {
        if (Object.keys(body).length) return fail(res, 400, 'invalidRequest');
        if (session.state !== 'running') return respond(res, 200, await view(session, cookie));
        const stopped = finish(session, { state: 'stopped' });
        jobs.get(id).abort('stopped');
        jobs.delete(id);
        return respond(res, 200, stopped);
      }
      if (id && !Number.isSafeInteger(body.revision)) return fail(res, 400, 'invalidRequest');
      if (id && body.revision !== session.revision) return fail(res, 409, 'staleRevision');
      if (action === 'confirm') {
        if (Object.keys(body).length !== 1) return fail(res, 400, 'invalidRequest');
        const retry = session.state === 'reported' &&
          (session.progress.failed > 0 || session.error?.code === 'adviceFailed');
        if (session.state === 'running' || (session.state === 'reported' && !retry)) {
          return respond(res, 200, await view(session, cookie));
        }
        if (session.state === 'clarifying') return fail(res, 400, 'invalidRequest');
        if (session.state === 'blocked') return fail(res, 422, 'blocked');
        if (!hasModel) return fail(res, 503, 'vocUnavailable');
        const release = reserve();
        if (!release) return fail(res, 429, 'turnLimit');
        const controller = new AbortController();
        const clear = watch(status => controller.abort(status));
        let running;
        try {
          running = sessions.confirm(session);
        } catch (error) {
          clear();
          release();
          throw error;
        }
        jobs.set(id, controller);
        publish(running, 'state');
        void run(running, cookie, controller.signal).finally(() => {
          clear();
          if (jobs.get(id) === controller) jobs.delete(id);
          release();
        });
        return respond(res, 202, running);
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
      return respond(res, id ? 200 : 201, saved);
    } catch (error) {
      if (error.code && error.reason) return fail(res, error.status ?? 400, error.code, redact(error.reason));
      return fail(res, 503, 'vocUnavailable');
    }
  };

  async function run(session, cookie, signal) {
    const { id, scope, runId } = session;
    const options = { cookie, signal };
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
          batch = await labelBatch({ items, tags, complete, signal });
        } catch {
          progress.failed += items.length;
        }
        if (!active()) return;
        if (batch) {
          progress.failed += batch.failed.length;
          if (batch.results.length) {
            code = 'storageFailed';
            const stored = await api('analyses', { scope, model: modelName, items: batch.results }, options);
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
        advice = await adviseThemes({ themes, complete, signal });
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
