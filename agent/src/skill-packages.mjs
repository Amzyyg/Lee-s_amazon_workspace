import { mkdirSync, writeFileSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, dirname, extname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readJson, writeJson } from './storage.mjs';
import { shape, text, positive, strings, guideRefs, versionCheck, fail, now, object } from './asset-common.mjs';
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const TYPES = new Set(['.md', '.mmd', '.txt', '.json', '.csv', '.py', '.js', '.mjs']);
export const SKILL_DIRECTORIES = Object.freeze(['references', 'sops', 'diagrams', 'scripts']);
export const SKILL_SECTIONS = Object.freeze(['能力目标', '适用与不适用场景', '所需输入与前置条件', '执行方法', '资源导航', '输出要求', '限制与缺数处理']);
export function skillTemplate(title, procedure = '请填写执行方法。', resource = '') {
  const content = { 能力目标: `使用${title}辅助调查。`, 适用与不适用场景: '仅在任务适用且用户已授权的数据范围内使用。', 所需输入与前置条件: '先核对用户目标、对象、时间与已有授权；缺少关键信息时澄清。', 执行方法: procedure, 资源导航: resource || '当前仅使用本入口；按实际需要添加资源，不声称读取空目录。', 输出要求: '区分事实、假设、反证、缺口与建议，引用实际证据。', 限制与缺数处理: '不执行脚本或业务操作，不扩权；缺失不补零，资料与方法不证明结论正确。' };
  return '# ' + title + '\n\n' + SKILL_SECTIONS.map(name => '## ' + name + '\n\n' + content[name]).join('\n\n') + '\n';
}
export function resourcePath(value) {
  if (typeof value !== 'string' || value.length > 180 || !value.split('/').every(part => /^[a-zA-Z0-9_\-\u4e00-\u9fff][a-zA-Z0-9_.\-\u4e00-\u9fff]*$/.test(part) && part !== '.' && part !== '..') || !TYPES.has(extname(value))) fail('invalidInput', '资源路径或类型不允许。', 400);
  return value;
}
export function validateFiles(files) {
  if (!object(files) || Object.keys(files).length > 100 || !Object.hasOwn(files, 'SKILL.md')) fail('invalidInput', '需要SKILL.md，最多100个文本文件。', 400);
  let size = 0;
  for (const [path, content] of Object.entries(files)) { resourcePath(path); if (typeof content !== 'string' || content.includes('\0') || Buffer.byteLength(content) > 300000) fail('invalidInput', '仅允许有界文本文件，每文件最多300KB。', 400); size += Buffer.byteLength(content); }
  if (size > 1500000 || !files['SKILL.md'].trim() || files['SKILL.md'].length > 60000) fail('invalidInput', '资源总量最多1.5MB，入口最多60000字符。', 400);
  const folded = Object.keys(files).map(path => path.toLowerCase()); if (new Set(folded).size !== folded.length) fail('invalidInput', '不允许仅大小写不同的重复路径。', 400);
  return files;
}
export function validateSkillFormat(files, schemaVersion = 1) {
  const issues = [], add = (code, path, message) => issues.push({ code, path, message });
  if (schemaVersion === 2) {
    for (const path of Object.keys(files)) if (!['SKILL.md', 'skill.json'].includes(path) && !SKILL_DIRECTORIES.includes(path.split('/')[0])) add('skillDirectory', path, '请放入固定资源目录；旧资料需明确映射，不自动移动。');
    let fence = null; const headings = []; let title = false;
    for (const line of files['SKILL.md'].split(/\r?\n/)) {
      const f = /^\s*(`{3,}|~{3,})/.exec(line);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      if (fence) continue;
      if (/^#\s+\S/.test(line)) title = true;
      const h = /^##\s+(.+?)\s*$/.exec(line); if (h) headings.push(h[1]);
    }
    if (!title) add('skillTitle', 'SKILL.md', '入口需要一级标题。');
    for (const name of SKILL_SECTIONS) if (headings.filter(value => value === name).length !== 1) add('skillSection', 'SKILL.md', '需要且只能有一个章节：' + name);
  }
  try { validateReferences(files); } catch (error) { add(error.code, 'SKILL.md', error.message); }
  return { valid: !issues.length, issues };
}
export function packageConfig(files, id) {
  let raw = {};
  if (files['skill.json']) { try { raw = JSON.parse(files['skill.json']); } catch { fail('invalidInput', 'skill.json不是JSON对象。', 400); } }
  shape(raw, ['description', 'triggers', 'access', 'collaborators', 'guides', 'requiresExecution']);
  if (raw.access !== undefined && !['none', 'business'].includes(raw.access)) fail('invalidInput', 'Skill访问要求无效。', 400);
  if (raw.requiresExecution !== undefined && typeof raw.requiresExecution !== 'boolean') fail('invalidInput', '执行声明无效。', 400);
  const collaborators = strings(raw.collaborators, 10); if (collaborators.includes(id) || collaborators.some(value => !ID.test(value))) fail('invalidInput', '协作Skill身份无效。', 400);
  return { description: text(raw.description ?? files['SKILL.md'].split('\n').find(line => line.trim() && !line.startsWith('#')) ?? id, 500), triggers: strings(raw.triggers, 20), access: raw.access ?? 'none', collaborators, guides: guideRefs(raw.guides), runnable: raw.requiresExecution !== true };
}
export function validateReferences(files) {
  for (const [path, content] of Object.entries(files)) {
    if (!path.endsWith('.md')) continue;
    for (const match of content.matchAll(/\[[^\]\n]*\]\(([^\s)]+)(?:\s+"[^\"]*")?\)/g)) {
      const target = match[1]; if (target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      let decoded; try { decoded = decodeURIComponent(target.split('#')[0]); } catch { fail('invalidInput', '资源引用编码无效。', 400); }
      const resolved = posix.normalize(posix.join(posix.dirname(path), decoded));
      if (resolved.startsWith('../') || resolved.startsWith('/') || !Object.hasOwn(files, resolved)) fail('assetReferenceMissing', `资源引用不存在：${path} → ${target}`, 400);
    }
  }
}
function provenance(value) {
  if (value == null) return null;
  shape(value, ['kind', 'sessionId', 'messageIds', 'taskIds', 'modelId']);
  if (!['manual', 'development', 'web-ai', 'conversation', 'legacy'].includes(value.kind)) fail('invalidInput', '创作入口无效。', 400);
  return { kind: value.kind, ...(value.sessionId ? { sessionId: text(value.sessionId, 160) } : {}), ...(value.modelId ? { modelId: text(value.modelId, 160) } : {}), messageIds: strings(value.messageIds, 6), taskIds: strings(value.taskIds, 5) };
}
const fingerprint = files => createHash('sha256').update(JSON.stringify(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
export class SkillPackageStore {
  constructor(directory, builtins = fileURLToPath(new URL('../resources/skills/', import.meta.url)), defaults = new Map()) { this.root = join(directory, 'skill-library'); this.file = join(this.root, 'registry.json'); this.builtins = builtins; this.defaults = defaults; }
  read() { const data = readJson(this.file, { schemaVersion: 1, items: [] }); if (data?.schemaVersion !== 1 || !Array.isArray(data.items)) fail('storageReadFailed', 'Skill目录无法读取，未覆盖。', 503); return data; }
  raw(id) { if (!ID.test(id)) fail('assetNotFound', 'Skill不存在。', 404); const item = this.read().items.find(row => row.id === id) ?? this.defaults.get(id)?.meta; if (!item) fail('assetNotFound', 'Skill不存在。', 404); return item; }
  decorate(item, files) {
    const schemaVersion = item.schemaVersion ?? 1, directories = schemaVersion === 2 ? [...SKILL_DIRECTORIES] : [...new Set(item.draftPaths.filter(path => path.includes('/')).map(path => path.split('/')[0]))];
    const published = item.publishedVersion ? this.release(item.id, item.publishedVersion) : null;
    const publishedHash = published ? published.filesHash ?? fingerprint(this.export(item.id, item.publishedVersion).files) : null;
    return { ...item, schemaVersion, directories, publishedConfig: published?.config ?? null, provenance: item.provenance ?? null, hasUnpublishedChanges: !published || publishedHash !== fingerprint(files) || published.title !== item.title, validation: validateSkillFormat(files, schemaVersion) };
  }
  list() { const keys = new Set([...this.read().items.map(item => item.id), ...this.defaults.keys()]); return { items: [...keys].map(id => { const { files, ...meta } = this.draft(id); return meta; }) }; }
  current(id) { return this.raw(id); }
  safeRead(root, path) { resourcePath(path); let cursor = root; if (lstatSync(root).isSymbolicLink()) fail('assetPathRejected', '不允许符号链接。'); for (const part of path.split('/')) { cursor = join(cursor, part); if (lstatSync(cursor).isSymbolicLink()) fail('assetPathRejected', '不允许符号链接。'); } return readFileSync(cursor, 'utf8'); }
  writeFiles(root, files, directories = []) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    for (const directory of directories) mkdirSync(join(root, directory), { recursive: true, mode: 0o700 });
    for (const [path, content] of Object.entries(files)) { const file = join(root, resourcePath(path)); mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); writeFileSync(file, content, { flag: 'wx', mode: 0o600 }); }
  }
  draft(id) { const item = this.raw(id), base = this.defaults.get(id), root = join(this.root, 'drafts', id, String(item.draftVersion)); const files = base && item === base.meta ? { ...base.files } : Object.fromEntries(item.draftPaths.map(path => [path, this.safeRead(root, path)])); return { ...this.decorate(item, files), files }; }
  save(input, id = null) {
    shape(input, ['id', 'title', 'files', 'version', 'source', 'schemaVersion', 'directories', 'provenance', 'legacyOrigin']);
    const data = this.read(), key = id ?? text(input.id, 80); if (!ID.test(key)) fail('invalidInput', 'Skill ID须为小写字母、数字和连字符。', 400);
    const stored = data.items.find(row => row.id === key), base = this.defaults.get(key), old = stored ?? base?.meta;
    if (id && !old) fail('assetNotFound', 'Skill不存在。', 404); if (!id && old) fail('assetVersionConflict', '此Skill ID已存在。'); if (old) versionCheck(old.version, input.version);
    if (!stored && data.items.length >= 200) fail('assetLimit', '目录Skill最多200项。');
    const title = text(input.title, 100), source = text(input.source ?? 'manual', 500), schemaVersion = input.schemaVersion ?? old?.schemaVersion ?? 1;
    if (![1, 2].includes(schemaVersion)) fail('invalidInput', 'Skill格式版本无效。', 400);
    if (input.directories !== undefined && (schemaVersion !== 2 || !Array.isArray(input.directories) || input.directories.length !== 4 || !SKILL_DIRECTORIES.every(name => input.directories.includes(name)))) fail('invalidInput', '需要四个固定目录。', 400);
    const directories = schemaVersion === 2 ? [...SKILL_DIRECTORIES] : [];
    const files = validateFiles(input.files), config = packageConfig(files, key), draftVersion = (old?.draftVersion ?? 0) + 1;
    const origin = input.legacyOrigin ? { id: text(input.legacyOrigin.id, 160), version: positive(input.legacyOrigin.version) } : old?.legacyOrigin, acceptedProvenance = provenance(input.provenance ?? old?.provenance);
    this.writeFiles(join(this.root, 'drafts', key, String(draftVersion)), files, directories);
    const entry = { id: key, title, version: (old?.version ?? 0) + 1, draftVersion, draftPaths: Object.keys(files), schemaVersion, directories, provenance: acceptedProvenance, ...(origin ? { legacyOrigin: origin } : {}), publishedVersion: old?.publishedVersion ?? null, enabled: old?.enabled ?? false, auto: old?.auto ?? false, releases: old?.releases ?? [], source, config, updatedAt: now() };
    data.items = [...data.items.filter(row => row.id !== key), entry]; writeJson(this.file, data); return this.draft(key);
  }
  publish(id, input) {
    shape(input, ['version']); const data = this.read(), old = this.raw(id); versionCheck(old.version, input.version); const draft = this.draft(id), releaseVersion = (old.releases.at(-1)?.version ?? 0) + 1;
    validateReferences(draft.files);
    if (draft.schemaVersion === 2 && !draft.validation.valid) fail('invalidSkillFormat', '入口格式或目录不完整：' + draft.validation.issues.map(item => item.message).join('；'), 400);
    const fromDefault = old === this.defaults.get(id)?.meta;
    if (fromDefault) {
      if (data.items.length >= 200) fail('assetLimit', '目录Skill最多200项。');
      // Explicit human publication of an unedited bundled draft: freeze its draft as well as its release.
      this.writeFiles(join(this.root, 'drafts', id, String(old.draftVersion)), draft.files, draft.directories);
    }
    const config = packageConfig(draft.files, id), root = join(this.root, 'releases', id, String(releaseVersion)); this.writeFiles(root, draft.files, draft.directories);
    const release = { id, version: releaseVersion, title: old.title, config, source: old.source, schemaVersion: draft.schemaVersion, directories: draft.directories, provenance: draft.provenance, filesHash: fingerprint(draft.files), createdAt: now(), resources: old.draftPaths.map((path, index) => ({ id: `r${index + 1}`, path, characters: draft.files[path].length })) };
    writeJson(join(root, '.publication.json'), release);
    const entry = { ...old, version: old.version + 1, publishedVersion: releaseVersion, releases: [...old.releases, { version: releaseVersion, createdAt: release.createdAt }], updatedAt: now() };
    data.items = fromDefault ? [...data.items, entry] : data.items.map(row => row.id === id ? entry : row); writeJson(this.file, data); const { files, ...meta } = this.draft(id); return meta;
  }
  configure(id, input) {
    shape(input, ['version', 'enabled', 'auto']); if (typeof input.enabled !== 'boolean' || input.auto !== undefined && typeof input.auto !== 'boolean') fail('invalidInput', '需要明确启用状态。', 400);
    const data = this.read(), old = this.raw(id); versionCheck(old.version, input.version);
    if (input.enabled && (!old.publishedVersion || !this.release(id, old.publishedVersion).config.runnable)) fail('skillNotRunnable', '尚未发布或需要不受支持的脚本执行。');
    if (old === this.defaults.get(id)?.meta) fail('skillNotRunnable', '工作流默认方法未发布到普通对话；请先保存、发布，再设置普通对话启用状态。');
    const entry = { ...old, enabled: input.enabled, auto: input.auto ?? old.auto, version: old.version + 1, updatedAt: now() }; data.items = data.items.map(row => row.id === id ? entry : row); writeJson(this.file, data); const { files, ...meta } = this.draft(id); return meta;
  }
  release(id, version) { const item = this.raw(id); positive(version); if (!item.releases.some(row => row.version === version)) fail('assetNotFound', '发布版本不存在。', 404); return readJson(join(this.root, 'releases', id, String(version), '.publication.json'), null) ?? fail('assetNotFound', '发布清单不存在。', 404); }
  export(id, version = null) { if (!version) return this.draft(id); const release = this.release(id, version), root = join(this.root, 'releases', id, String(version)); return { ...release, schemaVersion: release.schemaVersion ?? 1, directories: release.directories ?? [], provenance: release.provenance ?? null, files: Object.fromEntries(release.resources.map(resource => [resource.path, this.safeRead(root, resource.path)])) }; }
  resource(id, version, resourceId) { const release = this.release(id, version), resource = release.resources.find(row => row.id === resourceId); if (!resource) fail('assetNotFound', '资源不存在。', 404); return { ...resource, content: this.safeRead(join(this.root, 'releases', id, String(version)), resource.path) }; }
  catalog(auto = true, allowed = null) { return this.read().items.filter(item => item.enabled && (!auto || item.auto) && (!allowed || allowed.some(ref => ref.id === item.id))).map(item => { const release = this.release(item.id, allowed?.find(ref => ref.id === item.id)?.version ?? item.publishedVersion); return { id: release.id, version: release.version, title: release.title, ...release.config }; }); }
  templates() { try { return { items: readdirSync(this.builtins).filter(id => ID.test(id) && lstatSync(join(this.builtins, id)).isDirectory() && !lstatSync(join(this.builtins, id)).isSymbolicLink()).map(id => ({ id, title: id })) }; } catch (error) { if (error.code === 'ENOENT') return { items: [] }; throw error; } }
  template(id) { if (!this.templates().items.some(row => row.id === id)) fail('assetNotFound', '样板不存在。', 404); const root = join(this.builtins, id), files = {}; const walk = (dir, prefix = '') => { for (const entry of readdirSync(dir, { withFileTypes: true })) { if (entry.isSymbolicLink()) fail('assetPathRejected', '样板不允许链接。'); const path = prefix + entry.name; if (entry.isDirectory()) walk(join(dir, entry.name), path + '/'); else files[path] = this.safeRead(root, path); } }; walk(root); return { id, title: id, source: 'builtin-template', files }; }
}

// Only these two public method folders are mounted in the workspace editor; GET never seeds a private registry.
export const WORKFLOW_SKILLS = Object.freeze({ select: 'alexa-question-top5', report: 'alexa-insight-report' });
const sharedPaths = ['SKILL.md', 'skill.json', 'references/runtime.md', 'references/structured-output.md', 'references/handoff.md'];
const defaultPaths = { select: [...sharedPaths, 'sops/question-selection.md', 'references/core-questions.md'], report: [...sharedPaths, 'sops/insight.md', 'references/matrices.md', 'references/report.md'] };
let bundled;
function workflowDefaults() {
  if (bundled) return bundled;
  const root = fileURLToPath(new URL('../skill-sources/', import.meta.url));
  const result = new Map();
  for (const [step, id] of Object.entries(WORKFLOW_SKILLS)) {
    const folder = join(root, id, 'package');
    const files = Object.fromEntries(defaultPaths[step].map(p => [p, readFileSync(join(folder, p), 'utf8')]));
    const hash = fingerprint(files), title = files['SKILL.md'].split(/\r?\n/, 1)[0].replace(/^#\s+/, '');
    // A client editing a still-virtual draft from an older code release cannot overwrite a newer bundled base.
    const meta = { id, title, version: 2 ** 48 + parseInt(hash.slice(0, 12), 16), draftVersion: 1, draftPaths: Object.keys(files), schemaVersion: 2, publishedVersion: null, enabled: false, auto: false, releases: [], source: 'Alexa 调研工作流默认方法；编辑后保存、发布并首次启用，新任务使用发布版。', config: packageConfig(files, id), updatedAt: new Date(Math.max(...defaultPaths[step].map(p => lstatSync(join(folder, p)).mtimeMs))).toISOString() };
    result.set(id, { meta, files, hash });
  }
  bundled = result; return bundled;
}
export function workspaceSkillStore(directory) { return new SkillPackageStore(directory, undefined, workflowDefaults()); }
export function boundWorkflowSkill(step, packages) {
  const id = WORKFLOW_SKILLS[step], base = workflowDefaults().get(id), registered = packages?.current(id);
  if (registered?.publishedVersion && !registered.enabled) fail('workflowInvalidInput', `工作区中的 ${registered.title} 已发布但未启用。请在 Skills 打开启用开关，工作流不会绕过停用状态。`, 409);
  const released = registered?.publishedVersion ? packages.export(id, registered.publishedVersion) : null;
  const files = released?.files ?? base.files, config = released?.config ?? base.meta.config;
  if (!config.runnable || config.access !== 'none' || config.collaborators.length || config.guides.length) fail('workflowInvalidInput', '这个 Skill 的发布版需要额外权限或外部指南，不能用于只读上传资料的工作流；请在 Skills 中修改后重新发布。', 422);
  const paths = ['SKILL.md', ...Object.keys(files).filter(p => /^(?:sops|references|diagrams)\/.+\.(?:md|txt|mmd|json|csv)$/i.test(p)).sort()];
  return { ref: { id, version: released?.version ?? 1, source: released ? 'skill-library' : 'workflow-built-in', hash: released?.filesHash ?? (released ? fingerprint(files) : base.hash) }, text: paths.map(p => `\n## ${id}/${p}\n${files[p]}`).join('\n') };
}
