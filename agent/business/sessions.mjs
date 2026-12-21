import { randomUUID } from 'node:crypto';

export function createSessions() {
  const sessions = new Map();

  function create() {
    if (sessions.size >= 32) {
      const oldest = Array.from(sessions.values()).find(item => !item.turn);
      sessions.delete(oldest.id);
    }
    const createdAt = Date.now();
    const session = {
      title: '', createdAt, updatedAt: createdAt, tools: [], toolBytes: 0,
      id: randomUUID(), messages: [], status: 'idle', partial: '', turn: null,
      cursor: 0, events: [], bytes: 0, subscribers: new Set()
    };
    sessions.set(session.id, session);
    return session;
  }

  function summary({ id, status, cursor, title, createdAt, updatedAt }) {
    return { id, status, cursor, title, createdAt, updatedAt };
  }

  function snapshot(session) {
    return { ...summary(session), messages: session.messages, partial: session.partial, tools: session.tools };
  }

  function frame(cursor, event, data) {
    return `id: ${cursor}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  }

  function publish(session, event, data) {
    session.updatedAt = Date.now();
    if (event === 'tool') session.toolBytes = Buffer.byteLength(JSON.stringify(session.tools));
    const value = frame(++session.cursor, event, data);
    session.events.push(value);
    session.bytes += Buffer.byteLength(value);
    while (session.events.length > 512 || session.bytes + session.toolBytes > 256 * 1024) {
      session.bytes -= Buffer.byteLength(session.events.shift());
    }
    for (const send of session.subscribers) send(value, event === 'end');
  }

  function subscribe(session, cursor, send) {
    const offset = session.events.length + cursor - session.cursor;
    if (offset < 0 || cursor > session.cursor) {
      send(frame(session.cursor, 'reset', snapshot(session)));
    } else {
      for (const value of session.events.slice(offset)) send(value);
    }
    if (session.turn) session.subscribers.add(send);
    return () => session.subscribers.delete(send);
  }

  function start(session, { content, channel, model }, controller, run) {
    sessions.delete(session.id);
    sessions.set(session.id, session);
    if (!session.cursor) {
      const title = content.replace(/https?:\/\/\S+|<[^>]*>/gi, ' ')
        .replace(/[\p{Cc}\p{Cf}\s<>]+/gu, ' ').trim();
      session.title = Array.from(title).slice(0, 40).join('');
    }
    // Tool evidence and replay share the 256 KiB budget.
    for (const message of session.messages.slice(0, -22)) {
      if (message.role === 'assistant') session.bytes -= Buffer.byteLength(JSON.stringify(message.tools));
    }
    session.messages = session.messages.slice(-22);
    const messages = [];
    for (let i = 0; i < session.messages.length; i += 2) {
      const user = session.messages[i], assistant = session.messages[i + 1];
      if (assistant.status === 'done') {
        messages.push({ role: 'user', content: user.content }, { role: 'assistant', content: assistant.content });
      }
    }
    messages.push({ role: 'user', content });
    const user = { role: 'user', content, channel, model, timestamp: Date.now() };
    session.messages.push(user);
    session.partial = '';
    session.status = 'running';
    session.turn = controller;
    publish(session, 'start', user);
    const { signal } = controller;

    function finish(status, text) {
      session.status = status;
      session.turn = null;
      const timestamp = Date.now();
      const elapsedMs = timestamp - user.timestamp;
      const tools = session.tools;
      if (tools.at(-1)?.status === 'start') {
        Object.assign(tools.at(-1), { status, timestamp });
        publish(session, 'tool', tools.at(-1));
      }
      session.bytes += Buffer.byteLength(JSON.stringify(tools));
      session.toolBytes = 0;
      session.messages.push({ role: 'assistant', content: text, channel, model, timestamp, elapsedMs, status, tools });
      session.tools = [];
      if (status === 'done') session.partial = '';
      publish(session, 'end', { status, text, channel, model, timestamp, elapsedMs });
      session.subscribers.clear();
    }

    signal.addEventListener('abort', () => finish(signal.reason, session.partial), { once: true });
    const job = run({
      messages,
      signal,
      onDelta(text) {
        if (signal.aborted) return;
        if (session.partial.length + text.length > 32768) {
          controller.abort('outputLimit');
          return;
        }
        session.partial += text;
        publish(session, 'delta', { text });
      },
      onTool({ name, status, query, result, truncated }) {
        if (signal.aborted) return;
        const tool = { name, status, timestamp: Date.now(), query, result, truncated };
        if (status === 'start') {
          if (session.tools.length >= 8) return;
          session.tools.push(tool);
        } else {
          if (session.tools.at(-1)?.status !== 'start') return;
          // Leave replay space even with eight calls on all twelve turns.
          if (Buffer.byteLength(JSON.stringify(tool)) > 2400) {
            tool.truncated = true;
            tool.result = { ...result, truncated: true };
            for (const key of ['rows', 'shops', 'risks', 'totals', 'summary']) {
              if (!Array.isArray(tool.result[key])) continue;
              tool.result[key] = tool.result[key].slice(0, 3);
              if (Buffer.byteLength(JSON.stringify(tool)) <= 2400) break;
              tool.result[key] = [];
            }
            if (Buffer.byteLength(JSON.stringify(tool)) > 2400) tool.result = { truncated: true, missingEvidence: true };
          }
          session.tools[session.tools.length - 1] = tool;
        }
        publish(session, 'tool', tool);
      }
    });
    return job.then(({ text }) => {
      if (signal.aborted) return;
      if (text.length > 32768) controller.abort('outputLimit');
      else finish('done', text);
    }).catch(() => {
      if (!signal.aborted) finish('failed', session.partial);
    });
  }

  return {
    create, snapshot, subscribe, start,
    get: id => sessions.get(id),
    list: () => Array.from(sessions.values(), summary).reverse()
  };
}
