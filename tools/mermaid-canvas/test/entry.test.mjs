import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

test('CLI starts through a current directory symlink without changing its data root', async t => {
  const tool = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const temporary = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'canvas-entry-test-'));
  const current = path.join(temporary, 'current');
  await fs.symlink(tool, current, process.platform === 'win32' ? 'junction' : 'dir');
  const child = spawn(process.execPath, [path.join(current, 'server.mjs')], { env: { ...process.env, MERMAID_CANVAS_PORT: '0', MERMAID_CANVAS_CONFIG: '', MERMAID_CANVAS_DATA: path.join(temporary, 'data') }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (child.exitCode === null) await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
    await fs.rm(temporary, { recursive: true, force: true });
  });
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Symlink CLI startup timeout')), 8000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`CLI exited before listening: ${code}`)); });
    child.stdout.on('data', data => {
      output += data;
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });
  const health = await fetch(`${origin}/api/health`).then(r => r.json());
  assert.equal(health.status, 'ok');
  assert.equal(health.mode, 'local');
  assert.equal((await fs.stat(path.join(temporary, 'data'))).isDirectory(), true);
});
