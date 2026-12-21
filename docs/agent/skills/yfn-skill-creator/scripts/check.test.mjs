// Offline structural/host-contract tests. No real model, browser, service or business calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFiles, checkFiles } from './check.mjs';

const original = readFiles();
const modified = (path, text) => { const files = new Map(original); files.set(path, text); return files; };
const json = (files, path) => JSON.parse(files.get(path));

test('all creator resources are present and reachable; definitions are not model results', () => {
  const result = checkFiles(original);
  assert.deepEqual(result.issues, []);
  assert.equal(result.valid, true);
  assert.equal(result.fileCount, 19);
  assert.equal(result.caseDefinitions, 8);
  assert.equal(result.modelBehavior, 'not-evaluated');
});

test('missing referenced resource and broken relative link are rejected', () => {
  const files = new Map(original); files.delete('references/需求引导.md');
  const issues = checkFiles(files).issues;
  assert.ok(issues.some(s => s.startsWith('Missing file:')));
  assert.ok(issues.some(s => s.startsWith('Broken link:')));
});

test('orphaned resource and path escaping the project are rejected', () => {
  const files = modified('references/orphan.md', '# Not linked\n');
  files.set('SKILL.md', files.get('SKILL.md') + '\n[bad](../../../../../../outside.md)\n');
  const issues = checkFiles(files).issues;
  assert.ok(issues.some(s => s.startsWith('Unreachable resource:')));
  assert.ok(issues.some(s => s.startsWith('Escaping link:')));
});

test('incorrect creator identity is rejected', () => {
  const result = checkFiles(modified('SKILL.md', original.get('SKILL.md').replace('name: yfn-skill-creator', 'name: wrong-name')));
  assert.ok(result.issues.includes('Invalid creator frontmatter'));
});

test('template cannot silently approve content or invent trials', () => {
  for (const change of [r => { r.status = 'approved'; }, r => { r.trials.push({ result: 'pass' }); }, r => { r.checks.methodAuthority = true; }]) {
    const review = json(original, 'templates/review.json'); change(review);
    assert.ok(checkFiles(modified('templates/review.json', JSON.stringify(review))).issues.includes('Review template must stay unapproved and untested'));
  }
});

test('case definitions reject duplicates, empty expectations and invented result fields', () => {
  for (const change of [s => { s.cases[1].id = s.cases[0].id; }, s => { s.cases[0].expected = []; }, s => { s.cases[0].passed = true; }]) {
    const suite = json(original, 'evals/authoring-cases.json'); change(suite);
    assert.ok(checkFiles(modified('evals/authoring-cases.json', JSON.stringify(suite))).issues.some(s => s.startsWith('Invalid cases:')));
  }
});

