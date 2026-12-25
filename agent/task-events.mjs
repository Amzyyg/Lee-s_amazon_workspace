export function createTaskJobs() {
  const jobs = new Map();

  function begin(key, reserve, watch, enqueue) {
    let release = reserve();
    if (!release && !enqueue) return null;
    const queued = !release;
    const controller = new AbortController();
    let clear;
    let cancelQueue;
    let settled = false;
    function unwatch() {
      const cleanup = clear;
      clear = undefined;
      cleanup?.();
    }
    function done() {
      if (settled) return;
      settled = true;
      if (jobs.get(key) === controller) jobs.delete(key);
      controller.signal.removeEventListener('abort', unwatch);
      try {
        unwatch();
      } finally {
        cancelQueue?.();
        release?.();
      }
    }
    try {
      clear = watch(status => controller.abort(status));
      if (controller.signal.aborted) unwatch();
      else controller.signal.addEventListener('abort', unwatch, { once: true });
      jobs.set(key, controller);
      function park({ start, move, cancel }) {
        function abort() {
          try {
            cancel(controller.signal.reason);
          } finally {
            done();
          }
        }
        const entry = enqueue(slot => {
          release = slot;
          controller.signal.removeEventListener('abort', abort);
          cancelQueue = undefined;
          start();
        }, move);
        cancelQueue = () => {
          controller.signal.removeEventListener('abort', abort);
          entry.cancel();
        };
        if (controller.signal.aborted) queueMicrotask(abort);
        else controller.signal.addEventListener('abort', abort, { once: true });
        return entry.position;
      }
      return { controller, done, queued, park };
    } catch (error) {
      done();
      throw error;
    }
  }

  function stop(key) {
    const controller = jobs.get(key);
    jobs.delete(key);
    controller?.abort('stopped');
  }

  return { begin, has: key => jobs.has(key), stop };
}

const idleLifetime = 5 * 60 * 1000;
const idleLimit = 128;
const frame = (id, event, payload) => 'id: ' + id + '\nevent: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n';

export function createEventFeeds() {
  const feeds = new Map();
  const idle = new Map();

  function feed(key) {
    if (!feeds.has(key)) feeds.set(key, { publishing: false, frames: [], listeners: new Set() });
    return feeds.get(key);
  }

  function cancelExpiry(key) {
    if (!idle.has(key)) return;
    clearTimeout(idle.get(key));
    idle.delete(key);
  }

  function drop(key) {
    cancelExpiry(key);
    feeds.delete(key);
  }

  function expireWhenIdle(key, current) {
    if (current.publishing || current.listeners.size || idle.has(key)) return;
    const timer = setTimeout(() => drop(key), idleLifetime);
    timer.unref?.();
    idle.set(key, timer);
    if (idle.size > idleLimit) drop(idle.keys().next().value);
  }

  function publish(key, id, event, payload, livePayload = payload) {
    const current = feed(key);
    cancelExpiry(key);
    current.publishing = true;
    current.frames.push({ id, event, payload });
    if (current.frames.length > 12) current.frames.shift();
    const data = frame(id, event, livePayload);
    for (const send of current.listeners) send(data, event === 'end');
  }

  function stream({ req, res, key, rawCursor, snapshot, live, watch, fail, authError, replayPayload }) {
    const raw = req.headers['last-event-id'] ?? rawCursor ?? '0';
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
      return fail(res, 400, 'invalidRequest');
    }
    const cursor = Number(raw);
    const current = feeds.get(key);
    if (current?.listeners.size >= 8) return fail(res, 429, 'streamLimit');
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    function send(data, end) {
      if (res.writableEnded || res.destroyed) return;
      res.write(data);
      if (end || res.writableLength > 512 * 1024) res.end();
    }
    const history = current?.frames;
    if (!cursor || !history?.length || cursor < history[0].id - 1 || cursor > snapshot.cursor ||
        history.at(-1).id !== snapshot.cursor) {
      send(frame(snapshot.cursor, 'reset', snapshot));
    } else {
      for (const { id, event, payload } of history) {
        if (id > cursor) send(frame(id, event, replayPayload ? replayPayload(payload, snapshot) : payload));
      }
    }
    if (!live || res.writableEnded || res.destroyed) {
      if (!res.writableEnded && !res.destroyed) res.end();
      return;
    }
    const active = feed(key);
    cancelExpiry(key);
    active.listeners.add(send);
    let clear;
    function close() {
      active.listeners.delete(send);
      clear?.();
      expireWhenIdle(key, active);
    }
    res.once('close', close);
    try {
      clear = watch(status => {
        send('event: end\ndata: ' + JSON.stringify(authError(status)) + '\n\n', true);
      }, () => send(': keep-alive\n\n'));
    } catch (error) {
      res.removeListener('close', close);
      close();
      throw error;
    }
    if (!active.listeners.has(send)) clear();
  }

  function retire(key) {
    const current = feeds.get(key);
    if (!current) return;
    current.publishing = false;
    expireWhenIdle(key, current);
  }

  return { publish, stream, retire };
}
