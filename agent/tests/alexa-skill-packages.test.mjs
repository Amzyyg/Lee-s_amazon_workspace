// Source-package and native asset-runtime acceptance only; no model/business/HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { readSource, validateSource, bundleSource } from '../scripts/skill-workflow.mjs';
import { SkillPackageStore, SKILL_DIRECTORIES } from '../src/skill-packages.mjs';
import { createAssetRuntime } from '../src/asset-tools.mjs';

const sources = fileURLToPath(new URL('../skill-sources/', import.meta.url));
const ids = ['alexa-question-top5', 'alexa-insight-report'];
const temp = t => { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'alexa-package-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const unpack = value => JSON.parse(value.content[0].text);
for (const id of ids) {
  test(`${id}: real host roundtrip, fixed folders and all resource links`, () => {
    const source = readSource(join(sources, id)), checked = validateSource(source.root);
    assert.equal(checked.valid, true); assert.equal(checked.runnable, true);
    assert.equal(checked.businessQuality, 'not-evaluated');
    assert.equal(source.config.access, 'none'); assert.deepEqual(source.config.collaborators, []);
    for (const dir of SKILL_DIRECTORIES) assert.ok(readdirSync(join(source.root, 'package')).includes(dir));
    assert.deepEqual(readdirSync(join(source.root, 'package', 'scripts')), []);
    assert.ok(!source.files['SKILL.md'].startsWith('---'));
    for (const [path, text] of Object.entries(source.files)) {
      assert.ok(!/\.(py|mjs|js|html|css)$/.test(path), 'runtime package contains text instructions only');
      for (const match of text.matchAll(/\[[^\]\n]*\]\(([^\s)]+)\)/g)) {
        const link = posix.normalize(posix.join(posix.dirname(path), match[1]));
        assert.ok(Object.hasOwn(source.files, link), `${path} -> ${link}`);
      }
    }
  });
  test(`${id}: native skill_use/read/result with dataAccess none and segmented resource preservation`, async t => {
    const dir = temp(t), source = readSource(join(sources, id)), packages = new SkillPackageStore(dir);
    let p = packages.save({ id, title: source.authoring.title, source: 'offline-fixture', schemaVersion: 2, directories: [...SKILL_DIRECTORIES], files: source.files });
    p = packages.publish(id, { version: p.version }); assert.equal(p.enabled, false);
    packages.configure(id, { version: p.version, enabled: true });
    const task = { objective: 'offline Alexa fixture', skills: [], loaded: [], results: [], candidates: [], runs: [] };
    const tasks = { get: () => task, update: (_id, fn) => fn(task), findings: (_tid, _record, _exec, value) => { assert.deepEqual(value, []); return []; } };
    const runtime = createAssetRuntime({ packages, tasks, taskId: 'fixture', record: { dataAccess: 'none', evidence: [], taskQuestion: 'Alexa' },
      options: { mode: 'auto', useGuides: true }, budget: { check() {}, resource() {} },
      model: { contextWindow: 65536, maxTokens: 4096 }, preferences: () => ({ skillsEnabled: true, knowledgeEnabled: false }) });
    assert.ok(!runtime.tools.some(x => /shell|python|workbench_query|file_write/.test(x.name)));
    const execute = async (name, args) => unpack(await runtime.tools.find(x => x.name === name).execute('offline', args));
    const active = await execute('skill_use', { id, version: 1 });
    assert.equal(active.dataAccess, 'none'); assert.equal(active.scope, null);
    for (const resource of active.resources) {
      let text = '', more = true;
      while (more) {
        const chunk = await execute('asset_read', { kind: 'skill', id, version: 1, resourceId: resource.id, offset: text.length, count: 257 });
        text += chunk.content; more = chunk.more;
      }
      assert.equal(text, source.files[resource.path]);
    }
    const args = { id, facts: '仅用户提供资料的观察。', hypotheses: '待验候选。', counterevidence: '', gaps: '无独立产品验证。', evidenceIds: [], findings: [] };
    const recorded = await execute('skill_result', args);
    assert.equal(recorded.saved, true); assert.equal(recorded.verified, false);
    await assert.rejects(execute('skill_result', { ...args, evidenceIds: ['M01'] }), e => e.code === 'invalidEvidence');
  });
}

test('shared handoff/runtime copies have one source and identical content', () => {
  const pair = ids.map(id => readSource(join(sources, id)));
  for (const path of ['references/handoff.md', 'references/runtime.md']) assert.equal(pair[0].files[path], pair[1].files[path]);
});

test('source delivery stays draft, with defined cases but no claimed model trials or approved bundle', t => {
  const dir = temp(t);
  for (const id of ids) {
    const root = join(sources, id), review = JSON.parse(readFileSync(join(root, 'review.json'), 'utf8'));
    assert.equal(review.status, 'draft'); assert.ok(Object.values(review.checks).every(v => v === false));
    assert.ok(review.cases.length >= 3); assert.deepEqual(review.trials, []);
    assert.throws(() => bundleSource(root, join(dir, `${id}.json`)), /WORKFLOW_REVIEW_REQUIRED/);
  }
});
