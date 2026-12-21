import { createInterface } from 'node:readline';
import { tools, callTool } from './data.mjs';

// The host supplies YFN_ADMIN_COOKIE (one full cookie pair) and YFN_LOCAL_KEY.
// Neither the initialization message nor tool arguments can set credentials.
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const pending = new Map();
let ready = false;

function write(id, payload) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n');
}

async function receive(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return write(null, { error: { code: -32700, message: 'Parse error' } });
  }
  const { id, method, params } = message ?? {};
  if (message?.jsonrpc !== '2.0' || typeof method !== 'string' ||
      (id !== undefined && !Number.isSafeInteger(id) && typeof id !== 'string')) {
    return write(null, { error: { code: -32600, message: 'Invalid request' } });
  }
  if (id === undefined) {
    if (method === 'notifications/cancelled') pending.get(params?.requestId)?.abort();
    return;
  }
  if (method === 'initialize') {
    ready = true;
    return write(id, { result: {
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'yfn-business', version: '1.0.0' },
    } });
  }
  if (method === 'ping') return write(id, { result: {} });
  if (!ready) return write(id, { error: { code: -32002, message: 'Initialize first' } });
  if (method === 'tools/list') return write(id, { result: { tools } });
  if (method !== 'tools/call') return write(id, { error: { code: -32601, message: 'Method not found' } });
  if (!tools.some(t => t.name === params?.name) || pending.has(id)) {
    return write(id, { error: { code: -32602, message: 'Invalid parameters' } });
  }

  const controller = new AbortController();
  pending.set(id, controller);
  try {
    const value = await callTool(params.name, params.arguments === undefined ? {} : params.arguments, {
      cookie: process.env.YFN_ADMIN_COOKIE, localKey: process.env.YFN_LOCAL_KEY, signal: controller.signal,
    });
    write(id, { result: { content: [{ type: 'text', text: JSON.stringify(value) }] } });
  } catch {
    if (!controller.signal.aborted) {
      write(id, { result: { isError: true, content: [{ type: 'text', text: 'Business tool request failed' }] } });
    }
  } finally {
    pending.delete(id);
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', line => {
  if (line.length > 16384) write(null, { error: { code: -32600, message: 'Request too large' } });
  else void receive(line);
});
