// Read-only structural checks, not a model evaluator. No network or private-store access.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { resolve, relative, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PROJECT = fileURLToPath(new URL('../../../../../', import.meta.url));
const portable = p => p.replaceAll('\\', '/');
const inside = p => p !== '..' && !p.startsWith('../') && !isAbsolute(p);
const required = ['SKILL.md', 'SOURCES.md',
  ...['需求引导', '独立判断与方法设计', '编写与资源组织', 'YFN包适配', '验证与迭代', '交付衔接'].map(n => `references/${n}.md`),
  ...['需求确认单', '方法方案', '输出样例', '业务入口'].map(n => `templates/${n}.md`), 'templates/review.json',
  ...['已有经验', '不完整方案', '分歧与改版'].map(n => `examples/${n}.md`), 'evals/authoring-cases.json',
  'scripts/check.mjs', 'scripts/check.test.mjs'];
const checkKeys = ['methodAuthority', 'inputsAndOutput', 'counterexamples', 'triggerScope', 'permissions', 'sourcesAndPrivacy'];
const equalKeys = (value, keys) => value && !Array.isArray(value) && typeof value === 'object' && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
const texts = value => Array.isArray(value) && value.length > 0 && value.every(s => typeof s === 'string' && s.trim());

export function readFiles(root = ROOT) {
  const files = new Map();
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Symbolic link rejected: ${full}`);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const bytes = readFileSync(full), text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (!Buffer.from(text).equals(bytes)) throw new Error(`Noncanonical UTF-8: ${full}`);
        files.set(portable(relative(root, full)), text);
      } else throw new Error(`Nonregular file: ${full}`);
    }
  }
  visit(root); return files;
}

export function checkFiles(files, root = ROOT, project = PROJECT) {
  const issues = [], edges = new Map();
  for (const name of required) if (!files.has(name)) issues.push(`Missing file: ${name}`);
  const entry = files.get('SKILL.md') || '';
  if (!/^---\r?\nname: yfn-skill-creator\r?\ndescription: [^\r\n]+\r?\n---(?:\r?\n)/.test(entry)) issues.push('Invalid creator frontmatter');
  for (const section of ['When to Use', 'Procedure', 'Pitfalls', 'Verification']) if (!entry.includes(`## ${section}\n`)) issues.push(`Missing section: ${section}`);
  function link(from, target, base = dirname(resolve(root, from))) {
    if (target.startsWith('#') || /^https?:\/\//.test(target)) return;
    const clean = target.split('#')[0];
    if (/^[a-z]+:/i.test(clean) || isAbsolute(clean)) { issues.push(`Nonrelative link: ${from} -> ${target}`); return; }
    const absolute = resolve(base, clean), inProject = portable(relative(project, absolute));
    if (!inside(inProject)) { issues.push(`Escaping link: ${from} -> ${target}`); return; }
    const name = portable(relative(root, absolute));
    if (inside(name)) {
      if (!files.has(name)) issues.push(`Broken link: ${from} -> ${target}`);
      if (!edges.has(from)) edges.set(from, []);
      edges.get(from).push(name);
    } else if (!existsSync(absolute) || !statSync(absolute).isFile()) issues.push(`Missing project reference: ${from} -> ${target}`);
  }
  for (const [name, text] of files) {
    if (!inside(name) || text.startsWith('\uFEFF') || !text.trim()) issues.push(`Invalid file: ${name}`);
    if (name.endsWith('.md')) {
      const prose = text.replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*(?:\n|$)/gm, '');
      for (const match of prose.matchAll(/\[[^\]\n]*\]\(([^\s)]+)\)/g)) link(name, match[1]);
    }
  }
  let caseCount = 0;
  try {
    const review = JSON.parse(files.get('templates/review.json'));
    if (!equalKeys(review, ['status', 'checks', 'cases', 'knownLimits', 'trials']) || review.status !== 'draft' || !equalKeys(review.checks, checkKeys) || Object.values(review.checks).some(v => v !== false) || !Array.isArray(review.cases) || review.cases.length || !texts(review.knownLimits) || !Array.isArray(review.trials) || review.trials.length) issues.push('Review template must stay unapproved and untested');
  } catch { issues.push('Invalid review JSON'); }
  try {
    const suite = JSON.parse(files.get('evals/authoring-cases.json'));
    if (!equalKeys(suite, ['schemaVersion', 'skill', 'kind', 'cases']) || suite.schemaVersion !== 1 || suite.skill !== 'yfn-skill-creator' || suite.kind !== 'case-definitions-not-results' || !Array.isArray(suite.cases) || !suite.cases.length) throw new Error('Invalid case definition envelope');
    const ids = new Set(); caseCount = suite.cases.length;
    for (const c of suite.cases) {
      if (!equalKeys(c, ['id', 'mode', 'input', 'expected', 'mustNot', 'references']) || !/^[a-z0-9-]+$/.test(c.id || '') || ids.has(c.id) || !['discussion', 'local-authoring', 'revision'].includes(c.mode) || typeof c.input !== 'string' || !c.input.trim() || !texts(c.expected) || !texts(c.mustNot) || !texts(c.references)) throw new Error('Invalid or duplicate case definition');
      ids.add(c.id);
      for (const ref of c.references) link('evals/authoring-cases.json', ref, root);
    }
  } catch (error) { issues.push(`Invalid cases: ${error.message}`); }
  const visited = new Set();
  function walk(name) { if (visited.has(name)) return; visited.add(name); for (const next of edges.get(name) || []) walk(next); }
  walk('SKILL.md');
  for (const name of files.keys()) if (/\.(md|json)$/.test(name) && !visited.has(name)) issues.push(`Unreachable resource: ${name}`);
  return { valid: issues.length === 0, fileCount: files.size, caseDefinitions: caseCount, modelBehavior: 'not-evaluated', issues };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkFiles(readFiles());
    console.log(JSON.stringify(result, null, 2));
    if (!result.valid) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
