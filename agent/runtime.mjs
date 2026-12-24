const verifyUrl = 'http://127.0.0.1:5080/api/auth/verify';

function sessionCookie(header = '') {
  if (header.length > 8192) return;
  const pairs = header.split(';').map(part => part.trim())
    .filter(part => part.startsWith('yfn_admin_session='));
  if (pairs.length === 1 && /^yfn_admin_session=[a-f0-9]{64}$/i.test(pairs[0])) return pairs[0];
}

export function createAgentRuntime(config, { listModels, runTurn, fetchImpl = fetch }) {
  const { localKey, channels, origin } = config;
  const models = listModels(channels).map(({ channel, model, ready }) => {
    const source = channels.find(item => item.id === channel);
    const api = ['openai-completions', 'openai-responses', 'anthropic-messages'].includes(source.api)
      ? source.api : undefined;
    const reasoning = source.models.find(item => item.id === model)?.reasoning;
    return { channel, model, ready, api, reasoning };
  });
  const readyModel = models.find(item => item.ready);
  let active = 0;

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
    if (active >= 2) return null;
    active++;
    return () => { active--; };
  }

  function secretsFor(cookie) {
    return [cookie.slice('yfn_admin_session='.length), localKey, ...channels.map(item => item.apiKey)];
  }

  function redact(cookie, text) {
    let value = text.replace(/(?:yfn_admin_session=|x-yfn-local-key\s*:\s*|bearer\s+)[^\s;]+/gi, '…');
    for (const secret of secretsFor(cookie)) value = value.replaceAll(secret, '…');
    return value;
  }

  function complete({ systemPrompt, input, maxTokens }, signal) {
    return runTurn({
      channels, channel: readyModel.channel, model: readyModel.model, systemPrompt, maxTokens,
      messages: [{ role: 'user', content: input }], signal, tools: [], onDelta() {}, onTool() {},
      callTool() { throw new Error('Agent tools are disabled'); },
    });
  }

  return { models, hasModel: Boolean(readyModel), authenticate, acceptsOrigin, verify, watch, reserve, secretsFor, redact, complete };
}
