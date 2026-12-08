import { readFile } from 'node:fs/promises';

// Read the single progress source; never inspect private settings or call services.
const progressUrl = new URL('../../docs/agent/PROGRESS.md', import.meta.url);

try {
  const progress = await readFile(progressUrl, 'utf8');
  process.stdout.write(progress.endsWith('\n') ? progress : `${progress}\n`);
} catch {
  process.stderr.write('AGENT_PROGRESS_READ_FAILED: cannot read docs/agent/PROGRESS.md\n');
  process.exitCode = 1;
}
