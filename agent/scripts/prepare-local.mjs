import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJson } from '../src/storage.mjs';

const directory = fileURLToPath(new URL('../../private/agent/', import.meta.url));
const file = fileURLToPath(new URL('../../private/agent/runtime.json', import.meta.url));
try {
  const existing = readJson(file, null);
  if (existing) {
    if (existing.port !== 5091 || typeof existing.internalKey !== 'string' || existing.internalKey.length < 32) throw new Error('INVALID_RUNTIME');
    console.log('Agent local runtime already prepared; existing key preserved.');
  } else {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(file, `${JSON.stringify({ port: 5091, internalKey: randomBytes(32).toString('hex') }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    console.log('Agent local runtime prepared in private/agent; no model credentials copied or generated.');
  }
} catch {
  console.error('AGENT_PREPARE_FAILED: check private/agent runtime configuration; no secrets displayed.');
  process.exitCode = 1;
}
