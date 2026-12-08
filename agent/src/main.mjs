import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readJson } from './storage.mjs';
import { createAgentServer } from './server.mjs';

const directory = fileURLToPath(new URL('../../private/agent/', import.meta.url));
try {
  const runtime = readJson(join(directory, 'runtime.json'), null);
  if (!runtime || runtime.port !== 5091 || typeof runtime.internalKey !== 'string') throw new Error('RUNTIME_NOT_PREPARED');
  const { server, sessions, knowledgeBase, workflows } = createAgentServer({ directory, internalKey: runtime.internalKey, allowedOrigins: runtime.allowedOrigins, workflowPython: runtime.workflowPython });
  server.on('error', () => { console.error('AGENT_LISTEN_FAILED: check whether port 5091 is already in use.'); process.exitCode = 1; });
  server.listen(runtime.port, '127.0.0.1', () => console.log('YFN Agent M2 listening on 127.0.0.1:5091; read-only tools require an explicit per-conversation scope.'));
  const stop = () => {
    for (const controller of sessions.running.values()) controller.abort();
    for (const controller of sessions.importing.values()) controller.abort();
    void workflows.close();
    knowledgeBase.close();
    server.close();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch {
  console.error('AGENT_START_FAILED: run npm run prepare:local; private configuration details are not displayed.');
  process.exitCode = 1;
}
