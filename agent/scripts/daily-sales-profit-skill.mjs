import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LibraryStore, libraryPrompt } from '../src/library.mjs';

const AGENT = fileURLToPath(new URL('../', import.meta.url));
const PROJECT = path.resolve(AGENT, '..');
export const SOURCE_PATH = path.join(PROJECT, 'tools/mermaid-canvas/data/昨日销量与利润/00-方法总览.mmd');
export const BUNDLE_DIR = path.join(AGENT, 'resources/daily-sales-profit');
export const SOURCE_ID = 'local-methodology:daily-sales-profit-complete';
const PRIVATE = path.join(PROJECT, 'private/agent');
const hash = value => createHash('sha256').update(value).digest('hex');
const canonicalLines = text => text.split(/\r?\n/).filter(line => line.trim().length).map(line => line.replace(/^[\t ]+/, ''));

const introduction = `# 昨日销量与利润｜完整SOP
按以下完整流程核查，不以摘要或旧版替代；覆盖01–10及全部分支，逐项标记已核验、缺数据、不适用或待确认，列出未覆盖项。
仅使用宿主已授权的只读经营工具，不扩权，不执行业务写入、采集或收费MCP。原文头部本地/云端约定仅指画布维护。
候选原因不是事实，未确认提议不自动执行；范围或数据不足须说明。以下仅移除排版缩进和空行，所有节点、条件、公式、连线与注释原文均保留。
`;

export function createBundle(raw = readFileSync(SOURCE_PATH)) {
  const source = raw.toString('utf8');
  assert.equal((source.match(/^flowchart TB$/gm) ?? []).length, 1, 'Source must be one flowchart TB; do not compact indentation-sensitive mind maps.');
  assert.ok(!source.includes('```'), 'Source must be raw Mermaid, not a Markdown code block.');
  const lines = canonicalLines(source);
  const mermaid = lines.join('\n');
  // Only whitespace outside each line's original content is removed. No labels, conditions,
  // comments, edge labels, IDs or explicit subgraph/end boundaries may be discarded.
  assert.deepEqual(canonicalLines(mermaid), lines);
  const content = `${introduction}\n\`\`\`mermaid\n${mermaid}\n\`\`\``;
  assert.ok(content.length <= 8000, `Full skill is ${content.length} characters, exceeds 8000; STOP rather than truncate or summarize.`);
  const nodes = lines.filter(line => /^[A-Z][A-Z0-9]*[\[{]"/.test(line)).length;
  const stages = lines.filter(line => /^subgraph S\d\d\[/.test(line)).length;
  let edges = 0;
  for (const line of lines) {
    if (/^[A-Z][A-Z0-9]*\s+(-->|-\.->)/.test(line)) edges += (line.replace(/\|[^|]*\|/g, '').match(/-->|-\.->/g) ?? []).length;
  }
  const payload = {
    title: '昨日销量与利润｜完整SOP',
    summary: `完整原文：${stages}阶段、${nodes}节点、${edges}连线；含业务涨跌、固定汇率、DE/UK库存、价格回溯、广告归因和数据缺口。不是摘要；仅显式选用时生效。`,
    content,
    source: `${SOURCE_ID}; 原始Mermaid SHA256=${hash(raw)}; 用户确认的本地方法文档`,
    scopeMode: 'workspace',
  };
  const manifest = {
    schemaVersion: 1,
    sourceId: SOURCE_ID,
    sourcePath: path.relative(PROJECT, SOURCE_PATH).replaceAll('\\', '/'),
    sourceSha256: hash(raw),
    originalCharacters: source.length,
    originalBytes: raw.length,
    compactMermaidCharacters: mermaid.length,
    contentCharacters: content.length,
    contentLimit: 8000,
    contentSha256: hash(content),
    compactMermaidSha256: hash(mermaid),
    preservedNonblankLines: lines.length,
    nodes, edges, stages,
    transformation: 'Remove leading spaces/tabs and blank lines only; preserve every original nonblank line including comments. Raw snapshot remains byte-for-byte identical.',
  };
  return { raw, source, mermaid, payload, manifest };
}

export function verifyBundle() {
  const bundle = createBundle();
  assert.deepEqual(readFileSync(path.join(BUNDLE_DIR, '原始流程.mmd')), bundle.raw, 'Original snapshot differs from source.');
  assert.equal(readFileSync(path.join(BUNDLE_DIR, 'SKILL.md'), 'utf8'), bundle.payload.content + '\n', 'Skill artifact differs from full generated text.');
  assert.deepEqual(JSON.parse(readFileSync(path.join(BUNDLE_DIR, 'manifest.json'), 'utf8')), bundle.manifest, 'Manifest is stale.');
  return bundle;
}

function build() {
  const bundle = createBundle();
  mkdirSync(BUNDLE_DIR, { recursive: true });
  writeFileSync(path.join(BUNDLE_DIR, '原始流程.mmd'), bundle.raw);
  writeFileSync(path.join(BUNDLE_DIR, 'SKILL.md'), bundle.payload.content + '\n', 'utf8');
  writeFileSync(path.join(BUNDLE_DIR, 'manifest.json'), JSON.stringify(bundle.manifest, null, 2) + '\n');
  verifyBundle();
  console.log(JSON.stringify({ ok: true, action: 'build', ...bundle.manifest }));
}

async function requireAgentStopped() {
  await new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: 5091 });
    socket.setTimeout(1500);
    socket.once('connect', () => { socket.destroy(); reject(new Error('Agent is running: use its authenticated management API/UI; no direct offline write performed.')); });
    socket.once('error', error => { socket.destroy(); error.code === 'ECONNREFUSED' ? resolve() : reject(new Error('Cannot establish local Agent state; no write performed.')); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error('Local Agent state check timed out; no write performed.')); });
  });
}

async function importOffline() {
  if (!process.argv.includes('--confirm')) throw new Error('Import requires --confirm; build/verify never touches private storage.');
  const bundle = verifyBundle();
  await requireAgentStopped();
  const store = new LibraryStore(PRIVATE, 'skills');
  const before = store.read();
  const existing = store.latest(before).filter(item => item.source.startsWith(SOURCE_ID + ';'));
  assert.ok(existing.length <= 1, 'Multiple matching Skill IDs; manual reconciliation required.');
  let target = existing[0] ?? null;
  const exact = target && ['title', 'summary', 'content', 'source'].every(key => target[key] === bundle.payload[key]);
  if (target && !exact) throw new Error('An existing imported Skill has different content. Use an explicitly versioned edit; nothing overwritten.');
  if (target?.status === 'retired') throw new Error('This Skill was deliberately retired. No automatic reactivation.');
  let wrote = false;
  if (!target || target.status === 'draft') {
    if (existsSync(store.file)) {
      const backupDirectory = path.join(PRIVATE, 'import-backups');
      mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
      const backup = path.join(backupDirectory, `skills-before-daily-sop-${Date.now()}.json`);
      writeFileSync(backup, readFileSync(store.file), { flag: 'wx', mode: 0o600 });
    }
    if (!target) target = store.create(bundle.payload);
    target = store.mutate(target.id, { version: target.version }, 'activate');
    wrote = true;
  }
  const after = store.read();
  assert.deepEqual(after.entries.slice(0, before.entries.length), before.entries, 'Existing versions must remain unchanged.');
  const selected = new LibraryStore(PRIVATE, 'skills').select(null, [{ id: target.id, version: target.version }])[0];
  assert.equal(selected.content, bundle.payload.content, 'Persisted Skill must match full content.');
  const prompt = libraryPrompt('按完整SOP检查；本次仅校验文本。', [], [selected]);
  const encoded = prompt.split('\n').find(line => line.startsWith('{"memories":'));
  assert.equal(JSON.parse(encoded).skills[0].content, bundle.payload.content, 'Prompt composition changed or truncated the Skill.');
  const receipt = {
    ok: true, importedAt: new Date().toISOString(), action: wrote ? 'created-or-activated' : 'already-present',
    id: selected.id, version: selected.version, status: selected.status, scope: selected.scope,
    title: selected.title, contentCharacters: selected.content.length, contentSha256: hash(selected.content),
    sourceSha256: bundle.manifest.sourceSha256, nodes: bundle.manifest.nodes, edges: bundle.manifest.edges,
    previousStoredVersions: before.entries.length, preservedPreviousVersions: true,
    localAgentWasStopped: true, serviceStarted: false, realModelCalls: 0, businessQueries: 0,
  };
  writeFileSync(path.join(BUNDLE_DIR, 'import-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    if (process.argv[2] === 'build') build();
    else if (process.argv[2] === 'verify') console.log(JSON.stringify({ ok: true, action: 'verify', ...verifyBundle().manifest }));
    else if (process.argv[2] === 'import') await importOffline();
    else throw new Error('Usage: node scripts/daily-sales-profit-skill.mjs build | verify | import --confirm');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
