import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
for (const directory of ['src', 'scripts', 'tests']) {
  for (const file of readdirSync(resolve(root, directory)).filter(name => name.endsWith('.mjs'))) {
    const result = spawnSync(process.execPath, ['--check', resolve(root, directory, file)], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
  }
}
const tests = readdirSync(resolve(root, 'tests')).filter(name => name.endsWith('.test.mjs')).map(name => resolve(root, 'tests', name));
const result = spawnSync(process.execPath, ['--test', ...tests], { cwd: root, stdio: 'inherit' });
process.exitCode = result.status || (result.error ? 1 : 0);
