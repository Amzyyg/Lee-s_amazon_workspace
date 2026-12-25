const verifyUrl = 'http://127.0.0.1:5080/api/auth/verify';
const limit = 2;
export { thinkingLevels } from './channel-store.mjs';
import { thinkingLevels } from './channel-store.mjs';

export const modelProtocols = ['openai-completions', 'openai-responses', 'anthropic-messages'];

function sessionCookie(header = '') {
  if (header.length > 8192) return;
  const pairs = header.split(';').map(part => part.trim())
    .filter(part => part.startsWith('yfn_admin_session='));
  if (pairs.length === 1 && /^yfn_admin_session=[a-f0-9]{64}$/i.test(pairs[0])) return pairs[0];
}

export function createAgentRuntime(config, { listModels, runTurn, fetchImpl = fetch, getChannels = () => config.channels }) {
  const { localKey, origin } = config;
  const captured = new WeakMap();

  function describeModels(channels) {
    return listModels(channels).map(({ channel, model, ready }) => {
      const source = channels.find(item => item.id === channel);
      const api = modelProtocols.includes(source.api) ? source.api : undefined;
      const configuredModel = source.models.find(item => item.id === model);
      const reasoning = configuredModel?.reasoning;
      const thinking = reasoning === true
        ? thinkingLevels.filter(level => (configuredModel.thinking ?? ['low']).includes(level))
        : [];
      const enabled = source.enabled !== false && configuredModel.enabled !== false;
      return enabled ? { channel, model, ready, api, reasoning, thinking } : null;
    }).filter(Boolean);
  }

  function bindSelection(selection, channels) {
    captured.set(selection, channels);
    return selection;
  }
  let active = 0;
  const queue = [];

  async function verify(cookie) {
    try {
      const response = await fetchImpl(verifyUrl, {
        headers: { Cookie: cookie, 'X-Yfn-Local-Key': localKey },
        redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      if (response.status === 204) return 204;
      await response.body?.cancel();
      if (response.status === 401) return 401;
    } catch {
      return 503;
    }
    return 503;
  }

  async function authenticate(req) {
    const cookie = sessionCookie(req.headers.cookie);
    return { cookie, status: cookie ? await verify(cookie) : 401 };
  }

  function acceptsOrigin(req) {
    const site = req.headers['sec-fetch-site'];
    return req.headers.origin === origin && (!site || site === 'same-origin');
  }

  function watch(cookie, cancel, heartbeat) {
    let closed = false;
    const timer = setInterval(async () => {
      const status = await verify(cookie);
      if (closed) return;
      if (status !== 204) cancel(status === 401 ? 'revoked' : 'authUnavailable');
      else heartbeat?.();
    }, 10000);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }

  function reserve() {
    if (active >= limit) return null;
    active++;
    return () => {
      active--;
      if (!queue.length) return;
      const next = queue.shift();
      const release = reserve();
      try {
        publishPositions(0);
      } finally {
        next.start(release);
      }
    };
  }

  function publishPositions(first) {
    for (let index = first; index < queue.length; index++) queue[index].move(index + 1);
  }

  function enqueue(start, move) {
    const item = { start, move };
    const position = queue.push(item);
    return {
      position,
      cancel() {
        const index = queue.indexOf(item);
        if (index < 0) return;
        queue.splice(index, 1);
        publishPositions(index);
      },
    };
  }

  function secretsFor(cookie, channels = getChannels()) {
    return [cookie.slice('yfn_admin_session='.length), localKey, ...channels.map(item => item.apiKey)].filter(Boolean);
  }

  function redact(cookie, text, channels) {
    let value = text.replace(/(?:yfn_admin_session=|x-yfn-local-key\s*:\s*|bearer\s+)[^\s;]+/gi, '…');
    for (const secret of secretsFor(cookie, channels)) value = value.replaceAll(secret, '…');
    return value;
  }

  async function complete({ systemPrompt, input, maxTokens, selection }, signal) {
    const { channel, model, thinking } = selection;
    const channels = captured.get(selection) ?? getChannels();
    const { text } = await runTurn({
      channels, channel, model, thinking, systemPrompt, maxTokens,
      messages: [{ role: 'user', content: input }], signal, tools: [], onDelta() {}, onTool() {},
      callTool() { throw new Error('Agent tools are disabled'); },
    });
    let safeText = text;
    const keys = new Set([...channels, ...getChannels()].map(item => item.apiKey).filter(Boolean));
    for (const key of [...keys].sort((a, b) => b.length - a.length)) safeText = safeText.replaceAll(key, '…');
    return { text: safeText };
  }

  return {
    get models() { return describeModels(getChannels()); },
    get running() { return { active, limit, queued: queue.length }; },
    describeModels, bindSelection,
    authenticate, acceptsOrigin, verify, watch, reserve, enqueue, redact, complete,
  };
}
