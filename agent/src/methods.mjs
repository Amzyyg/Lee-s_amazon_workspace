import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AgentError, invalid } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';
import { analysisCatalog, builtinDefinition } from './analysis.mjs';

// Versioned, user-authored analysis methods. A method is content only: saving, reading or selecting one
// never adds tools, data permissions or business writes, and every saved version stays immutable.
const METHOD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_NODES = 64;
const MAX_EDGES = 128;
const MAX_TITLE = 100;
const MAX_DESCRIPTION = 1000;
const MAX_INSTRUCTIONS = 12000;
const MAX_NODE_ID = 100;
const MAX_NODE_TITLE = 140;
const MAX_QUESTION = 2000;
const MAX_LABEL = 200;
export const MAX_CANDIDATE_BYTES = 128 * 1024;
const CANDIDATE_KEYS = ['title', 'description', 'instructions', 'nodes', 'edges'];
// Optional per-node display metadata only: the left/right branch the frontend draws under the root.
// It never changes parentId, edges, permissions or execution order, and a node without it keeps the
// deterministic balanced layout. Old records and old callers stay valid and are never rewritten.
const LAYOUT_SIDES = Object.freeze(['left', 'right']);
const NODE_KEYS = Object.freeze(['id', 'parentId', 'title', 'question', 'layoutSide']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const exactKeys = (value, allowed) => object(value) && Object.keys(value).length === allowed.length && Object.keys(value).every(key => allowed.includes(key));
const version = value => Number.isSafeInteger(value) && value > 0;
const conflict = (code, message) => { throw new AgentError(409, code, message); };
const missing = () => { throw new AgentError(404, 'analysisMethodNotFound', '分析方法不存在。'); };
const identifier = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/**
 * Validate one Candidate exactly as submitted by a manual editor or an AI draft. Same rules for both
 * paths: one root, existing acyclic parents, every node connected to the root, real non-duplicate edges
 * and the explicit 128 KiB total bound. Returns a normalized copy; never mutates or saves anything.
 */
export function validateCandidate(value) {
  if (!exactKeys(value, CANDIDATE_KEYS)) invalid('分析方法草稿字段必须为 title、description、instructions、nodes、edges。');
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.trim().length > MAX_TITLE) invalid('方法标题需为1到100个字符。');
  if (typeof value.description !== 'string' || value.description.trim().length > MAX_DESCRIPTION) invalid('方法说明最多1000个字符。');
  if (typeof value.instructions !== 'string' || value.instructions.trim().length > MAX_INSTRUCTIONS) invalid('方法提示最多12000个字符。');
  if (!Array.isArray(value.nodes) || value.nodes.length < 1 || value.nodes.length > MAX_NODES) invalid('方法节点需为1到64个。');
  const ids = new Set();
  const nodes = value.nodes.map(input => {
    if (!keys(input, NODE_KEYS)) invalid('节点字段只允许 id、parentId、title、question 与可选的 layoutSide。');
    if (!identifier(input.id, MAX_NODE_ID)) invalid('节点ID无效。');
    if (ids.has(input.id)) invalid('节点ID不能重复。');
    ids.add(input.id);
    if (input.parentId !== null && !identifier(input.parentId, MAX_NODE_ID)) invalid('父节点ID无效。');
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > MAX_NODE_TITLE) invalid('节点标题需为1到140个字符。');
    if (typeof input.question !== 'string' || !input.question.trim() || input.question.trim().length > MAX_QUESTION) invalid('节点问题需为1到2000个字符。');
    // layoutSide is presentation metadata: strictly validated when present and copied unchanged, never
    // derived, never added to a node that did not have it.
    if (input.layoutSide !== undefined && !LAYOUT_SIDES.includes(input.layoutSide)) invalid('节点 layoutSide 只允许 left 或 right。');
    return {
      id: input.id, parentId: input.parentId, title: input.title.trim(), question: input.question.trim(),
      ...(input.layoutSide === undefined ? {} : { layoutSide: input.layoutSide }),
    };
  });
  const byId = new Map(nodes.map(item => [item.id, item]));
  const roots = nodes.filter(item => item.parentId === null);
  if (roots.length !== 1) invalid('分析方法必须恰好有一个根节点。');
  for (const item of nodes) {
    if (item.parentId !== null && !byId.has(item.parentId)) invalid('父节点不存在。');
    const seen = new Set([item.id]);
    let current = item;
    while (current.parentId !== null) {
      if (seen.has(current.parentId)) invalid('节点父子关系不能成环。');
      seen.add(current.parentId);
      current = byId.get(current.parentId);
      if (!current) invalid('父节点不存在。');
    }
    if (current.id !== roots[0].id) invalid('所有节点必须连接到根节点。');
  }
  if (!Array.isArray(value.edges) || value.edges.length > MAX_EDGES) invalid('跨链边最多128条。');
  const pairs = new Set();
  const edges = value.edges.map(input => {
    if (!exactKeys(input, ['from', 'to', 'label'])) invalid('跨链边字段只允许 from、to、label。');
    if (typeof input.from !== 'string' || !byId.has(input.from) || typeof input.to !== 'string' || !byId.has(input.to)) invalid('跨链边两端必须是本方法节点。');
    if (input.from === input.to) invalid('跨链边不能指向自身。');
    if (typeof input.label !== 'string' || input.label.length > MAX_LABEL) invalid('跨链边标签最多200个字符。');
    if (byId.get(input.to).parentId === input.from) invalid('跨链边不能重复父子关系。');
    // Cross edges are directed: reverse-direction feedback (a→b and b→a) is valid, only the same
    // ordered pair is a duplicate. Parent→child duplicates are rejected just above.
    const pair = `${input.from}\u0000${input.to}`;
    if (pairs.has(pair)) invalid('跨链边不能重复。');
    pairs.add(pair);
    return { from: input.from, to: input.to, label: input.label.trim() };
  });
  const candidate = { title: value.title.trim(), description: value.description.trim(), instructions: value.instructions.trim(), nodes, edges };
  if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') > MAX_CANDIDATE_BYTES) invalid('分析方法草稿总大小超过128KB。');
  return candidate;
}

/**
 * Lazy, per-method JSON store under the Agent private data directory. Reads never create files; the
 * four built-in v1 definitions stay virtual until an explicit confirmed save. Each write replaces one
 * file atomically with the new current definition plus its complete immutable history.
 */
export class MethodStore {
  constructor(directory) { this.directory = join(directory, 'analysis-methods'); }
  file(id) {
    if (typeof id !== 'string' || !METHOD_ID.test(id)) invalid('分析方法ID无效。');
    return join(this.directory, `${id}.json`);
  }
  stored(id) {
    const data = readJson(this.file(id), null);
    if (data === null) return null;
    if (!object(data) || data.schemaVersion !== 1 || !Array.isArray(data.versions)
      || data.versions.some(item => !object(item) || item.id !== id || !version(item.version))) throw new AgentError(503, 'storageReadFailed', '分析方法文件无法读取；未以空数据覆盖。');
    return data;
  }
  /** All versions oldest first, with the built-in v1 baseline synthesized when it was never saved. */
  find(id) {
    if (typeof id !== 'string' || !METHOD_ID.test(id)) return null;
    const baseline = builtinDefinition(id);
    const saved = this.stored(id)?.versions ?? [];
    if (!baseline && !saved.length) return null;
    return { versions: baseline ? [baseline, ...saved] : saved };
  }
  current(id) {
    const found = this.find(id);
    if (!found) missing();
    return structuredClone(found.versions.at(-1));
  }
  history(id) {
    const found = this.find(id);
    if (!found) missing();
    return { versions: found.versions.slice().reverse().map(item => structuredClone(item)) };
  }
  list() {
    const methods = analysisCatalog().methods.map(item => this.current(item.id));
    if (existsSync(this.directory)) {
      const saved = readdirSync(this.directory).filter(name => name.endsWith('.json') && METHOD_ID.test(name.slice(0, -5))).map(name => name.slice(0, -5)).sort();
      for (const id of saved) {
        if (builtinDefinition(id)) continue;
        const current = this.find(id)?.versions.at(-1);
        if (current) methods.push(current);
      }
    }
    return {
      methods: methods.map(({ id, version: number, title, description, nodes, edges }) => ({
        id, version: number, title, description,
        nodes: nodes.map(item => ({ ...item })),
        edges: edges.map(item => ({ ...item })),
      })),
    };
  }
  create(input) {
    if (!object(input) || Object.keys(input).some(key => !['confirmed', 'candidate'].includes(key)) || input.confirmed !== true) invalid('请明确确认保存新的分析方法。');
    const candidate = validateCandidate(input.candidate);
    const definition = { id: `method-${randomUUID()}`, version: 1, origin: 'custom', updatedAt: new Date().toISOString(), ...candidate };
    writeJson(this.file(definition.id), { schemaVersion: 1, origin: definition.origin, versions: [definition] });
    return structuredClone(definition);
  }
  update(id, input) {
    const file = this.file(id);
    if (!object(input) || Object.keys(input).some(key => !['confirmed', 'baseVersion', 'candidate'].includes(key)) || input.confirmed !== true || !version(input.baseVersion)) invalid('保存方法需明确确认并提交当前版本和有效草稿。');
    const candidate = validateCandidate(input.candidate);
    const found = this.find(id);
    if (!found) missing();
    const current = found.versions.at(-1);
    if (current.version !== input.baseVersion) conflict('staleRevision', '分析方法已被修改，请重新加载当前版本后再保存；本次未写入。');
    const next = { id: current.id, version: current.version + 1, origin: current.origin, updatedAt: new Date().toISOString(), ...candidate };
    // The baseline v1 of an edited built-in is never written, so its content keeps a single source.
    const baseline = builtinDefinition(id);
    const saved = baseline ? found.versions.slice(1) : found.versions;
    writeJson(file, { schemaVersion: 1, origin: next.origin, versions: [...saved, next] });
    return structuredClone(next);
  }
}
