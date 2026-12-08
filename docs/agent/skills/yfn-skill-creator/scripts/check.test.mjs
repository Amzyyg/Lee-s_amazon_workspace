// Offline structural/host-contract tests. No real model, browser, service or business calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT, readFiles, checkFiles } from './check.mjs';
import { initSource, readSource, validateSource, bundleSource } from '../../../../../agent/scripts/skill-workflow.mjs';
import { SKILL_SECTIONS, SKILL_DIRECTORIES } from '../../../../../agent/src/skill-packages.mjs';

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

test('business template headings match the authoritative host sections', () => {
  const template = original.get('templates/业务入口.md');
  assert.deepEqual([...template.matchAll(/^## (.+)$/gm)].map(m => m[1]), [...SKILL_SECTIONS]);
  assert.ok(!template.startsWith('---'));
});

test('real host roundtrip preserves template/SOP and draft review blocks candidate creation', () => {
  const temp = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'creator-check-'));
  const source = join(temp, 'source'), candidate = join(temp, 'candidate.json');
  const oldFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Network forbidden during creator acceptance'); };
  try {
    initSource(source, 'creator-offline-fixture', '创建器离线合成夹具');
    const generatedReview = JSON.parse(readFileSync(join(source, 'review.json'), 'utf8'));
    const templateReview = json(original, 'templates/review.json');
    assert.deepEqual(Object.keys(templateReview).sort(), Object.keys(generatedReview).sort());
    assert.deepEqual(templateReview.checks, generatedReview.checks);
    const sop = '# 合成原稿\r\n\r\n完整且真实零：记录零。\r\n缺失：报告缺口，不补零。\r\n口径冲突：停止比较。\r\n';
    const template = original.get('templates/业务入口.md') + '\n核对分支时阅读 [合成原稿](sops/original.md)。\n';
    writeFileSync(join(source, 'package', 'SKILL.md'), template);
    writeFileSync(join(source, 'package', 'sops', 'original.md'), sop);
    writeFileSync(join(source, 'review.json'), JSON.stringify(templateReview));
    const authoring = JSON.parse(readFileSync(join(source, 'authoring.json'), 'utf8'));
    authoring.methodAuthority = '包内sops/original.md，仅离线合成夹具';
    writeFileSync(join(source, 'authoring.json'), JSON.stringify(authoring));
    const result = validateSource(source);
    assert.equal(result.valid, true);
    assert.equal(result.businessQuality, 'not-evaluated');
    assert.deepEqual(result.checks, ['host-save', 'format', 'references', 'config', 'publish', 'export', 'reimport']);
    assert.equal(readSource(source).files['sops/original.md'], sop);
    assert.equal(readSource(source).files['SKILL.md'], template);
    for (const dir of SKILL_DIRECTORIES) assert.ok(existsSync(join(source, 'package', dir)));
    assert.throws(() => bundleSource(source, candidate), /WORKFLOW_REVIEW_REQUIRED/);
    assert.equal(existsSync(candidate), false);
    assert.deepEqual(JSON.parse(readFileSync(join(source, 'review.json'), 'utf8')), templateReview);
  } finally { globalThis.fetch = oldFetch; rmSync(temp, { recursive: true, force: true }); }
});
