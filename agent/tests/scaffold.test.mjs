import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const agentRoot = resolve(fileURLToPath(new URL('../', import.meta.url)));
const projectRoot = dirname(agentRoot);
const statusScript = join(agentRoot, 'scripts/status.mjs');
const progressFile = join(projectRoot, 'docs/agent/PROGRESS.md');

function invoke(script, cwd) {
  return spawnSync(process.execPath, [script], {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
}

test('the subproject is private and has its own matching lockfile', () => {
  const manifest = JSON.parse(readFileSync(join(agentRoot, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(agentRoot, 'package-lock.json'), 'utf8'));
  assert.equal(manifest.private, true);
  assert.equal(manifest.workspaces, undefined);
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[''].name, manifest.name);
  assert.deepEqual(lock.packages[''].engines, manifest.engines);
});

for (const [label, cwd] of [['agent directory', agentRoot], ['project directory', projectRoot]]) {
  test(`status reads the same progress source from the ${label}`, () => {
    const result = invoke(statusScript, cwd);
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const progress = readFileSync(progressFile, 'utf8');
    assert.equal(result.stdout, progress.endsWith('\n') ? progress : `${progress}\n`);
  });
}

test('missing progress is an explicit failure, not a fabricated ready state', (context) => {
  const scratch = process.env.PI_SCRATCH_DIR || tmpdir();
  const temporary = mkdtempSync(join(scratch, 'agent-scaffold-test-'));
  context.after(() => rmSync(temporary, { recursive: true, force: true }));
  const scriptDirectory = join(temporary, 'agent/scripts');
  mkdirSync(scriptDirectory, { recursive: true });
  const copiedScript = join(scriptDirectory, 'status.mjs');
  copyFileSync(statusScript, copiedScript);
  const result = invoke(copiedScript, temporary);
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'AGENT_PROGRESS_READ_FAILED: cannot read docs/agent/PROGRESS.md\n');
});
