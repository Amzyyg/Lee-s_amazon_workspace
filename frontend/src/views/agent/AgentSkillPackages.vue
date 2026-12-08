<script setup lang="ts">
// Skills (Skill-centric API §1): ONE list of folder packages → card → fixed directory tree → Markdown edit / preview.
// Save draft ≠ publish ≠ enable; every one is an explicit click. Nothing loads on mount, nothing is executed, there is no marketplace.
// Legacy text Skills and standalone methods live in the separate compatibility entrance (see AgentSkillMigration / Methods tab).
import { reconcileSwitch } from './agentPresentationSwitch'
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useId, watch } from 'vue'
import { configureSkill, exportSkill, fetchPackages, fetchSkillDraft, fetchTemplate, fetchTemplates, publishSkill, saveSkill } from '../../api/agentAssets'
import { ApiError } from '../../api/http'
import { parseFiles, parsePackageFiles } from '../../api/agentAssetParsers'
import type { Selection } from '../../types/agent'
import { SKILL_DIRECTORIES, type AssetCandidate, type PackageFiles, type SkillDraft, type SkillIssue, type SkillPackage, type SkillProvenance, type SkillWrite } from '../../types/agentAssets'
import { applyFileCandidate, downloadAsset } from './agentAssets'
import { applyImport, exportPackage, fileKind, localChecks, planImport, provenanceLabel, readFolderFiles, SKILL_ID, skillTemplate, treeRows as buildTree, type ImportPlan } from './agentSkillPackage'
import { assetError, assetText as a } from './agentAssetUi'
import AgentAssetAuthoring from './AgentAssetAuthoring.vue'
import AgentMarkdown from './AgentMarkdownView'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'
import { nt } from './agentNextText'
const props = defineProps<{ locked: boolean; selection: Selection | null; model: string; sessionId?: string; taskIds: string[]; metrics?: Array<{kind:string;id:string;calls:number}> }>()
const emit = defineEmits<{ busy: [value: boolean]; changed: []; openNav:[] }>()
const formId = useId()

/** The editor working copy. `schemaVersion` / `directories` follow the package; a NEW package is always schema 2 with the fixed directories. */
interface Working { id: string; title: string; source: string; files: Record<string, string>; schemaVersion: 1 | 2; directories: string[]; provenance: SkillProvenance | null }
const blank = (): Working => ({ id: '', title: '', source: 'manual', files: { 'SKILL.md': '' }, schemaVersion: 2, directories: [...SKILL_DIRECTORIES], provenance: { kind: 'manual' } })
const draft = reactive<Working>(blank())
const current = shallowRef<SkillDraft | null>(null), items = shallowRef<SkillPackage[] | null>(null), baseline = ref(JSON.stringify(blank()))
const busy = ref(false), aiBusy = ref(false), editing = ref(false), error = ref(''), notice = ref(''), query = ref(''), statusFilter = ref('')
const selectedPath = ref('SKILL.md'), mode = ref<'edit' | 'preview'>('edit'), pathInput = ref(''), detailOpen = ref(false), aiOpen = ref(false)
const dialog = ref<'new' | 'metadata' | 'history' | 'file' | 'io' | 'publish' | 'import' | 'delete' | null>(null)
const templates = shallowRef<Array<{ id: string; title: string }>>([]), templateId = ref('')
const include = ref<string[]>(['SKILL.md'])
const imports = ref<HTMLInputElement | null>(null), folder = ref<HTMLInputElement | null>(null), jsonInput = ref<HTMLInputElement | null>(null)
/** Release snapshot shown read-only in History; "copy into draft" is the only way it reaches the editor (never a silent rollback). */
const compareVersion = ref<number | null>(null), comparison = shallowRef<PackageFiles | null>(null), comparePath = ref('SKILL.md')
/** Import merge plan: conflicts replace an existing file ONLY when ticked; missing files are never deleted. */
const pendingImport = shallowRef<{ files: Record<string, string>; plan: ImportPlan; label: string } | null>(null), replacePaths = ref<string[]>([])
/** 409: the local draft is kept untouched; the newer server draft is shown for comparison and nothing is retried. */
const conflict = shallowRef<SkillDraft | null>(null), conflictOpen = ref(false)
/** Unsaved guard: the action waits for an explicit Save / Discard / Cancel. */
const leave = shallowRef<{ label: string; run: () => void | Promise<void> } | null>(null)
const newForm = reactive({ id: '', title: '', source: 'manual' })

const disabled = computed(() => props.locked || busy.value || aiBusy.value)
const dirty = computed(() => editing.value && JSON.stringify(draft) !== baseline.value)
const paths = computed(() => Object.keys(draft.files).sort())
const filtered = computed(() => (items.value ?? []).filter(x => [x.title, x.id, x.config.description].join(' ').toLowerCase().includes(query.value.toLowerCase()) && (!statusFilter.value || (statusFilter.value === 'enabled' ? x.enabled : statusFilter.value === 'disabled' ? !x.enabled : statusFilter.value === 'unpublished' ? x.hasUnpublishedChanges === true : !x.publishedVersion))))
const savedFiles = computed<Record<string, string>>(() => (JSON.parse(baseline.value) as Working).files)
const fileMark = (path: string): '' | 'added' | 'modified' => !(path in savedFiles.value) ? 'added' : savedFiles.value[path] !== draft.files[path] ? 'modified' : ''
const treeRows = computed(() => buildTree(draft.files, draft.schemaVersion, draft.directories))
const kind = computed(() => fileKind(selectedPath.value))
const fileText = computed({ get: () => draft.files[selectedPath.value] ?? '', set: (value: string) => { if (selectedPath.value in draft.files) draft.files[selectedPath.value] = value } })
/** Authoritative host diagnostics of the SAVED draft, and a local advisory preview of the CURRENT text (shown only while unsaved). */
const hostIssues = computed<SkillIssue[] | null>(() => current.value?.validation?.issues ?? null)
const liveIssues = computed<SkillIssue[]>(() => dirty.value || !current.value ? localChecks(draft.files, draft.schemaVersion) : [])
const publishBlocked = computed(() => !current.value || dirty.value || current.value.validation?.valid === false)
const aiFiles = computed(() => Object.fromEntries(include.value.filter(path => path in draft.files).map(path => [path, draft.files[path]!])))
const compareRows = computed(() => { const snap = comparison.value?.files; if (!snap) return []; return [...new Set([...Object.keys(snap), ...paths.value])].sort().map(path => ({ path, state: !(path in snap) ? 'draftOnly' : !(path in draft.files) ? 'releaseOnly' : snap[path] === draft.files[path] ? 'same' : 'changed' })) })
const conflictRows = computed(() => { const server = conflict.value?.files; if (!server) return []; return [...new Set([...Object.keys(server), ...paths.value])].sort().map(path => ({ path, state: !(path in server) ? '仅本地' : !(path in draft.files) ? '仅服务器' : server[path] === draft.files[path] ? '相同' : '不同' })) })
const initials = (id: string): string => id.split('-').slice(0, 2).map(part => part[0] ?? '').join('').toUpperCase()
const unpublishedText = (item: SkillPackage): string => item.hasUnpublishedChanges === null ? '未发布修改：未记录' : item.hasUnpublishedChanges ? '有未发布修改' : '与发布版本一致'
const metricCalls = (id: string): string => { const found = props.metrics?.find(metric => metric.kind === 'package' && metric.id === id); return found ? String(found.calls) : '—' }
const publishedRunnable = (item: SkillPackage): boolean => item.publishedConfig === undefined ? item.config.runnable : item.publishedConfig?.runnable === true

let controller: AbortController | null = null
watch([busy, aiBusy], () => emit('busy', busy.value || aiBusy.value))
async function work(fn: (signal: AbortSignal) => Promise<void>): Promise<boolean> {
  if (disabled.value) return false
  const c = new AbortController(); controller = c; busy.value = true; error.value = ''; notice.value = ''
  try { await fn(c.signal); return !c.signal.aborted } catch (e) { if (!c.signal.aborted) error.value = describe(e); return false } finally { if (controller === c) { busy.value = false; controller = null } }
}
function describe(e: unknown): string {
  if (e instanceof ApiError && e.status === 409) return '服务器上的草稿或版本已变化，本地修改已保留，未覆盖也未重试。' + (e.detail ? ` ${e.detail}` : '')
  if (e instanceof ApiError && (e.code === 'invalidSkillFormat' || e.code === 'assetReferenceMissing')) return `发布被拒绝：${e.detail ?? e.message}`
  return e instanceof ApiError && e.detail ? `${assetError(e)} ${e.detail}` : assetError(e)
}
/** Every action that would replace the working copy goes through this guard. */
function guard(label: string, run: () => void | Promise<void>): void { if (dirty.value) leave.value = { label, run }; else void run() }
async function leaveSave(): Promise<void> { const next = leave.value; if (!next) return; if (await save()) { leave.value = null; await next.run() } }
async function leaveDiscard(): Promise<void> { const next = leave.value; leave.value = null; if (next) await next.run() }

function setWorking(value: Working, saved: SkillDraft | null, asBaseline: boolean): void {
  Object.assign(draft, { ...value, files: { ...value.files }, directories: [...value.directories] })
  if (asBaseline) baseline.value = JSON.stringify(draft)
  current.value = saved; editing.value = true; detailOpen.value = true; conflict.value = null
  selectedPath.value = 'SKILL.md'; include.value = ['SKILL.md']; mode.value = 'edit'; comparison.value = null; compareVersion.value = null
}
const fromDraft = (value: SkillDraft): Working => ({ id: value.id, title: value.title, source: value.source, files: value.files, schemaVersion: value.schemaVersion, directories: value.schemaVersion === 2 ? [...SKILL_DIRECTORIES] : value.directories, provenance: value.provenance ?? null })
async function load(): Promise<void> { await work(async signal => { const rows = await fetchPackages(signal); if (!signal.aborted) items.value = rows }) }
/** Opens a package (latest saved draft, SKILL.md by default). Also used by the guide library to jump to a resource. */
async function select(key: string, resourcePath?: string): Promise<void> {
  if (disabled.value) return
  guard('打开另一个 Skill', async () => { await work(async signal => { const value = await fetchSkillDraft(key, signal); if (signal.aborted) return; setWorking(fromDraft(value), value, true); if (resourcePath && resourcePath in value.files) selectedPath.value = resourcePath }) })
}
function backToList(): void { guard('返回 Skills 列表', () => { detailOpen.value = false }) }
function openNew(): void { guard('新建 Skill', () => { Object.assign(newForm, { id: '', title: '', source: 'manual' }); error.value = ''; dialog.value = 'new' }) }
function createNew(): void {
  if (!SKILL_ID.test(newForm.id) || !newForm.title.trim() || !newForm.source.trim()) { error.value = '请填写有效的 ID（小写字母、数字、连字符）、名称与来源。'; return }
  if (items.value?.some(item => item.id === newForm.id)) { error.value = '该 ID 已存在，请打开已有 Skill。'; return }
  const value = { ...blank(), id: newForm.id, title: newForm.title.trim(), source: newForm.source.trim(), files: skillTemplate(newForm.title) }
  setWorking({ ...value, files: { 'SKILL.md': '' } }, null, true) // baseline = empty package, so the template shows as unsaved
  draft.files = { ...value.files }; dialog.value = null; notice.value = '已按规范模板创建本地草稿，尚未保存。'
}
function received(value: SkillDraft, message: string): void {
  items.value = [...(items.value ?? []).filter(x => x.id !== value.id), value].sort((x, y) => x.title.localeCompare(y.title))
  const path = selectedPath.value
  setWorking(fromDraft(value), value, true); if (path in value.files) selectedPath.value = path
  notice.value = message; emit('changed')
}
/** Saves the WHOLE package as the next draft. Never publishes, never changes the published version or the enabled state. */
async function save(): Promise<boolean> {
  const old = current.value
  let files: Record<string, string>
  try { files = parseFiles(draft.files) } catch (e) { error.value = assetError(e); return false }
  if (!old && (!SKILL_ID.test(draft.id) || !draft.title.trim() || !draft.source.trim())) { dialog.value = 'metadata'; error.value = '请填写有效的 ID、名称与来源。'; return false }
  const body: SkillWrite = { ...(old ? { version: old.version } : { id: draft.id }), title: draft.title.trim(), source: draft.source.trim(), files,
    ...(draft.schemaVersion === 2 ? { schemaVersion: 2 as const, directories: [...SKILL_DIRECTORIES] } : {}), ...(!old && draft.provenance ? { provenance: draft.provenance } : {}) }
  let conflictSeen = false
  const ok = await work(async signal => {
    try { const value = await saveSkill(old?.id ?? null, body, signal); if (!signal.aborted) received(value, '草稿已保存，尚未发布。当前发布版本与启用状态未改变。') }
    catch (e) { if (e instanceof ApiError && e.status === 409 && old) conflictSeen = true; throw e }
  })
  if (conflictSeen) conflictOpen.value = true
  return ok
}
async function loadConflict(): Promise<void> { const old = current.value; if (!old) return; const keep = error.value; await work(async signal => { const value = await fetchSkillDraft(old.id, signal); if (!signal.aborted) conflict.value = value }); if (!error.value) error.value = keep; conflictOpen.value = true }
/** Explicit: keep every local edit but base the next save on the newer server draft (that save then replaces the newer draft). */
function rebaseOnServer(): void { const server = conflict.value; if (!server) return; current.value = server; baseline.value = JSON.stringify(fromDraft(server)); conflict.value = null; conflictOpen.value = false; error.value = ''; notice.value = '已改以服务器最新草稿为基准；本地修改仍未保存，请检查后再次保存。' }
function discardForServer(): void { const server = conflict.value; if (!server) return; setWorking(fromDraft(server), server, true); conflictOpen.value = false; error.value = ''; notice.value = '已放弃本地修改并载入服务器最新草稿。' }
async function release(): Promise<void> {
  const old = current.value; if (!old || publishBlocked.value) return
  const ok = await work(async signal => { const meta = await publishSkill(old.id, old.version, signal); if (!signal.aborted) received({ ...meta, files: { ...draft.files } }, `已发布 v${meta.publishedVersion ?? '—'}。${meta.enabled ? '启用状态保持：后续未固定版本的调用使用新版本。' : '尚未启用：发布不会自动启用。'}`) })
  if (ok) dialog.value = null
}
/** Header switch of the opened package (same explicit configure call as the card switch; keeps `auto` untouched). */
async function configureCurrent(enabled: boolean): Promise<void> { const item = current.value; if (item) await configureItem(item, enabled) }
async function configureItem(item: SkillPackage, enabled: boolean): Promise<void> {
  if (dirty.value && current.value?.id === item.id) { error.value = '请先保存或放弃未保存修改，再更改启用状态。'; return }
  await work(async signal => { const meta = await configureSkill(item.id, item.version, enabled, item.auto, signal); if (signal.aborted) return; items.value = (items.value ?? []).map(value => value.id === meta.id ? meta : value); if (current.value?.id === meta.id) { current.value = { ...meta, files: { ...current.value.files } } } emit('changed') })
}
function selectFile(path: string): void { selectedPath.value = path; if (fileKind(path) !== 'markdown') mode.value = 'edit' }
function openFileDialog(dir = ''): void { pathInput.value = dir ? dir + '/' : ''; dialog.value = 'file' }
function fileAction(action: 'add' | 'rename'): void {
  if (disabled.value) return
  try {
    const next = { ...draft.files }, path = pathInput.value.trim()
    parseFiles({ [path]: '' })
    if (path in next) throw new Error('该路径已存在。')
    if (action === 'rename') { if (selectedPath.value === 'SKILL.md') throw new Error('SKILL.md 不能重命名。'); next[path] = next[selectedPath.value] ?? ''; delete next[selectedPath.value] } else next[path] = ''
    draft.files = parseFiles(next); selectedPath.value = path; pathInput.value = ''; dialog.value = null
  } catch (e) { error.value = assetError(e) }
}
function deleteFile(): void { if (selectedPath.value === 'SKILL.md') return; const next = { ...draft.files }; delete next[selectedPath.value]; draft.files = next; selectedPath.value = 'SKILL.md'; dialog.value = null }
/** Explicit schema migration of a legacy package: only the format version changes here; files are never moved or rewritten. */
function migrateToSchema2(): void { draft.schemaVersion = 2; draft.directories = [...SKILL_DIRECTORIES]; notice.value = '已在本地切换为格式版本 2。文件未移动；按诊断手动整理后再保存草稿。' }

// ---------------------------------------------------------------- import / export / templates
function pick(input: HTMLInputElement | null): void { dialog.value = null; input?.click() }
async function importFiles(event: Event, isJson = false): Promise<void> {
  const input = event.target as HTMLInputElement, selected = Array.from(input.files ?? []); input.value = ''
  if (!selected.length || disabled.value) return
  let value: PackageFiles
  try {
    if (isJson) {
      if (selected.length !== 1 || selected[0]!.size > 3_000_000) throw new Error('请选择一个不超过 3MB 的文件清单包。')
      value = parsePackageFiles(JSON.parse(await selected[0]!.text()) as unknown)
    } else value = { id: '', title: '', source: 'development-import', files: await readFolderFiles(selected), schemaVersion: 2, directories: [...SKILL_DIRECTORIES], provenance: { kind: 'development' } }
    if (!value.files['SKILL.md']?.trim() && !(editing.value && detailOpen.value)) throw new Error('导入的文件包需要非空 SKILL.md。')
  } catch (e) { error.value = assetError(e); return }
  if (editing.value && detailOpen.value) {
    // Into the OPEN package: a visible merge plan; nothing is applied until confirmed.
    pendingImport.value = { files: value.files, plan: planImport(draft.files, value.files, draft.schemaVersion), label: isJson ? '文件清单包' : '目录 / 文件' }
    replacePaths.value = []; dialog.value = 'import'; return
  }
  guard('导入为新 Skill 草稿', () => {
    const id = SKILL_ID.test(value.id) && !items.value?.some(item => item.id === value.id) ? value.id : ''
    setWorking({ id, title: value.title, source: value.source || 'development-import', files: { 'SKILL.md': '' }, schemaVersion: 2, directories: [...SKILL_DIRECTORIES], provenance: value.provenance ?? { kind: 'development' } }, null, true)
    draft.files = { ...value.files }
    notice.value = `已导入 ${Object.keys(value.files).length} 个文件为本地草稿，相对路径原样保留，尚未保存。${id ? '' : '请在“包信息”中填写 ID。'}`
  })
}
function confirmImport(): void {
  const pending = pendingImport.value; if (!pending) return
  try { draft.files = applyImport(draft.files, pending.files, replacePaths.value); notice.value = `已合并：新增 ${pending.plan.added.length}，替换 ${replacePaths.value.length}；未删除任何文件。尚未保存。`; pendingImport.value = null; dialog.value = null } catch (e) { error.value = assetError(e) }
}
function exportDraft(): void { downloadAsset((draft.id || 'skill') + '.skill.json', JSON.stringify(exportPackage(draft), null, 2)) }
async function loadTemplates(): Promise<void> { await work(async signal => { const rows = await fetchTemplates(signal); if (!signal.aborted) { templates.value = rows; templateId.value = rows[0]?.id ?? '' } }) }
async function useTemplate(): Promise<void> {
  if (!templateId.value) return
  guard('载入样板', async () => { await work(async signal => { const value = await fetchTemplate(templateId.value, signal); if (signal.aborted) return; setWorking({ ...blank(), title: value.title, source: 'builtin-template', files: { 'SKILL.md': '' } }, null, true); draft.files = { ...value.files }; dialog.value = null; notice.value = '样板已填入本地草稿（未保存）。样板可能使用旧目录，诊断会列出需整理的路径。' }) })
}

// ---------------------------------------------------------------- history (read-only; copy into draft is explicit)
async function compare(): Promise<void> { const old = current.value; if (!old || !compareVersion.value) return; await work(async signal => { const value = await exportSkill(old.id, compareVersion.value, signal); if (!signal.aborted) { comparison.value = value; comparePath.value = 'SKILL.md' in value.files ? 'SKILL.md' : Object.keys(value.files)[0] ?? '' } }) }
function copyReleaseToDraft(): void { const snap = comparison.value; if (!snap) return; draft.files = { ...snap.files }; dialog.value = null; selectedPath.value = 'SKILL.md'; notice.value = `已把 v${compareVersion.value} 的内容复制到本地草稿；当前发布版本未改变，保存后成为新草稿。` }

function apply(candidate: AssetCandidate): void {
  if (candidate.kind !== 'skill' || disabled.value) return
  try { draft.files = applyFileCandidate(draft.files, candidate); if (!current.value) draft.provenance = { kind: 'web-ai' }; if (!(selectedPath.value in draft.files)) selectedPath.value = 'SKILL.md'; aiOpen.value = false; notice.value = 'AI 候选已应用到本地草稿（未保存、未发布）。' } catch (e) { error.value = assetError(e) }
}
defineExpose({openResource:select})
onBeforeUnmount(() => { controller?.abort(); emit('busy', false) })
</script>
<template>
  <section class="view asset" data-agent="skill-packages">
    <header class="topbar">
      <button type="button" class="icon-btn only-narrow" aria-label="打开导航" @click="emit('openNav')"><AgentNextIcon name="menu"/></button>
      <button v-if="detailOpen && editing" type="button" class="btn ghost sm" aria-label="返回 Skills 列表" data-agent="skill-back" @click="backToList"><AgentNextIcon name="left" class="sm"/><span class="hide-sm">Skills</span></button>
      <div class="tb-title"><h1>{{ detailOpen && editing ? draft.title || draft.id || '新 Skill' : 'Skills' }}</h1>
        <span class="tb-sub" data-agent="skill-state"><template v-if="detailOpen && editing"><code>{{ current?.id || draft.id || '未保存文件包' }}</code> · 正在编辑草稿{{ current ? ` r${current.draftVersion}` : '' }} · 当前发布 {{ current?.publishedVersion ? `v${current.publishedVersion}` : '无' }} · {{ current ? (current.enabled ? '已启用' : '未启用') : '尚未保存' }}<template v-if="current"> · {{ unpublishedText(current) }}</template><template v-if="dirty"> · <b>未保存</b></template></template><template v-else>{{ items ? `已启用 ${items.filter(item=>item.enabled).length} / 总数 ${items.length}` : '文件包未加载' }} · 启用是持久可用状态，Agent 按任务自动选择</template></span></div>
      <div class="tb-actions">
        <template v-if="detailOpen && editing">
          <label v-if="current" class="switch-lbl"><span class="hide-sm">{{ current.enabled ? '已启用' : '未启用' }}</span><span class="switch"><input type="checkbox" role="switch" :aria-label="`启用 ${current.title}`" :checked="current.enabled" :disabled="disabled || dirty || (!current.enabled && (!current.publishedVersion || !publishedRunnable(current)))" @change="reconcileSwitch($event,()=>current?.enabled ?? false,configureCurrent)"/><span class="tr"/></span></label>
          <button type="button" class="btn sm" :disabled="disabled || !dirty" data-agent="skill-save" @click="save">保存草稿</button>
          <button type="button" class="btn primary sm" data-agent="skill-publish" :disabled="disabled || publishBlocked" :title="dirty ? '请先保存草稿' : current?.validation?.valid===false ? '请先修正格式诊断' : ''" @click="dialog='publish'">检查并发布</button>
          <button type="button" class="btn sm" :disabled="!current" @click="dialog='history'"><AgentNextIcon name="history" class="sm"/><span class="hide-sm">历史 {{ current?.releases.length ?? 0 }}</span></button>
          <details class="top-menu"><summary class="icon-btn" aria-label="更多操作"><AgentNextIcon name="more"/></summary><div class="top-menu-body"><button type="button" class="btn ghost sm" @click="dialog='metadata'">包信息</button><button type="button" class="btn ghost sm" :disabled="disabled" @click="dialog='io'">导入 / 导出</button><button type="button" class="btn ghost sm" data-agent="skill-ai-toggle" :disabled="disabled" @click="aiOpen=true"><AgentNextIcon name="spark" class="sm"/>AI 辅助</button></div></details>
        </template>
        <template v-else><button type="button" class="btn sm" :disabled="disabled" :aria-busy="busy" @click="load">{{ a('load') }}</button><button v-if="editing" type="button" class="btn ghost sm" @click="detailOpen=true">返回编辑<span v-if="dirty"> · 未保存</span></button><button type="button" class="btn sm" :disabled="disabled" @click="dialog='io'">导入</button><button type="button" class="btn primary sm" data-agent="skill-new" :disabled="disabled" @click="openNew"><AgentNextIcon name="plus" class="sm"/>新建 Skill</button></template>
      </div>
    </header>
    <div v-if="error || notice" class="workspace-notices"><div v-if="error" class="err-box" role="alert" data-agent="skill-error"><span>{{ error }}</span><button v-if="current && error.includes('已变化')" type="button" class="btn xs" @click="loadConflict">查看服务器版本</button></div><p v-if="notice" class="notice-text" role="status">{{ notice }}</p></div>
    <div v-show="!detailOpen || !editing" class="asset-scroll"><div class="asset-inner">
      <slot name="summary"/>
      <div class="toolbar"><label class="search"><AgentNextIcon name="search" class="sm"/><input v-model="query" type="search" :placeholder="a('search')" :aria-label="a('search')"/></label><select v-model="statusFilter" class="select toolbar-select" aria-label="Skill 状态"><option value="">全部状态</option><option value="enabled">已启用</option><option value="disabled">未启用</option><option value="unpublished">有未发布修改</option><option value="never">从未发布</option></select><span class="grow"/><span class="fine">{{ filtered.length }} / {{ items?.length ?? '—' }}</span></div>
      <div v-if="!items" class="empty"><b>{{ a('notLoaded') }}</b><p>{{ a('notLoadedHint') }}</p><button type="button" class="btn sm" :disabled="disabled" @click="load">{{ a('load') }}</button></div>
      <div v-else class="grid-cards" data-agent="skill-cards"><article v-for="item in filtered" :key="item.id" class="a-card" :class="{off:!item.enabled}" :aria-label="item.title" data-agent="skill-card">
        <div class="a-top"><span class="a-ico" aria-hidden="true">{{ initials(item.id) }}</span><div class="a-ttl"><b>{{ item.title }}</b><code>{{ item.id }}</code></div><label class="switch"><input type="checkbox" role="switch" :aria-label="`启用 ${item.title}`" :checked="item.enabled" :disabled="disabled || (dirty && current?.id===item.id) || (!item.enabled && (!item.publishedVersion || !publishedRunnable(item)))" @change="reconcileSwitch($event,()=>items?.find(value=>value.id===item.id)?.enabled ?? false,value=>configureItem(item,value))"/><span class="tr"/></label></div>
        <div class="a-desc">{{ item.config.description || '未填写说明' }}</div>
        <div class="a-tags"><span class="tag" :class="item.publishedVersion ? '' : 'warn'">{{ item.publishedVersion ? `已发布 v${item.publishedVersion}` : '未发布' }}</span><span class="tag" :class="item.enabled ? 'ok' : ''">{{ item.enabled ? '已启用' : '未启用' }}</span><span class="tag" :class="item.hasUnpublishedChanges ? 'warn' : ''" data-agent="skill-unpublished">{{ unpublishedText(item) }}</span><span v-if="item.schemaVersion===1" class="tag" title="旧格式：原资源路径保留，未自动移动">旧格式 v1</span><span v-if="!item.config.runnable" class="tag bad">{{ a('runnableNo') }}</span></div>
        <div class="perm-line">资源按需读取；scripts 不读取、不执行；不授予数据或写入权限</div>
        <div class="a-foot"><span>本月记录调用 <b class="mono">{{ metricCalls(item.id) }}</b></span><span class="sp"/><button type="button" class="btn sm" :disabled="disabled" @click="select(item.id)"><AgentNextIcon name="folder" class="sm"/>打开</button></div>
      </article></div><p v-if="items && !filtered.length" class="empty">{{ items.length ? a('noResults') : '还没有 Skill。可新建、导入开发协作产出的文件包，或在网页 AI 辅助中整理候选。' }}</p>
    </div></div>

    <div v-if="editing" v-show="detailOpen" class="pkg pkg-2" data-agent="skill-editor">
      <nav class="pkg-tree" :aria-label="a('files')">
        <div class="tree-h"><b>文件</b><button type="button" class="icon-btn" aria-label="新建文件" :disabled="disabled" @click="openFileDialog()"><AgentNextIcon name="plus" class="sm"/></button></div>
        <p v-if="draft.schemaVersion===1" class="fine" data-agent="skill-legacy">旧格式 v1：原路径原样保留、未自动移动。<button type="button" class="link-btn" :disabled="disabled" @click="migrateToSchema2">明确迁移为格式 v2…</button></p>
        <div data-agent="skill-tree"><template v-for="row in treeRows" :key="row.key">
          <div v-if="row.dir" class="tree-dir" :style="row.depth ? {paddingLeft:`${6+row.depth*14}px`} : undefined" :data-empty="row.empty ? 'true' : undefined"><AgentNextIcon name="folder" class="sm"/>{{ row.name }}/<span v-if="row.empty" class="fine">空，可添加</span><span v-if="row.legacy && row.depth===0" class="tag" title="不在固定目录中">非固定目录</span><button v-if="row.depth===0 && row.fixed" type="button" class="link-btn" :aria-label="`在 ${row.name} 中新建文件`" :disabled="disabled" @click="openFileDialog(row.path)">＋</button></div>
          <button v-else type="button" class="tree-file" :class="{sel:selectedPath===row.path}" :aria-current="selectedPath===row.path ? 'true' : undefined" :title="row.path" :style="row.depth ? {paddingLeft:`${8+row.depth*14}px`} : undefined" @click="selectFile(row.path)"><AgentNextIcon name="file" class="sm"/><span>{{ row.name }}</span><i v-if="fileMark(row.path)" class="d" :title="a('unsavedBadge')"/></button>
        </template></div>
        <div class="tree-h"><button type="button" class="btn xs" :disabled="disabled || selectedPath==='SKILL.md'" @click="pathInput=selectedPath;dialog='file'">{{ a('rename') }}</button><button type="button" class="btn xs danger" :disabled="disabled || selectedPath==='SKILL.md'" @click="dialog='delete'">{{ a('delete') }}</button></div>
        <section class="pkg-meta" data-agent="skill-diagnostics" aria-label="格式诊断">
          <b>格式诊断</b>
          <template v-if="hostIssues!==null"><p v-if="!hostIssues.length" class="fine">已保存草稿：宿主检查通过。</p><ul v-else class="issue-list"><li v-for="(issue,index) in hostIssues" :key="`h${index}`"><button type="button" class="link-btn" @click="issue.path in draft.files && selectFile(issue.path)"><code>{{ issue.path }}</code></button> {{ issue.message }}</li></ul></template>
          <p v-else-if="current" class="fine">宿主未返回诊断（旧接口）。</p>
          <template v-if="liveIssues.length"><p class="fine">未保存内容（本地预检，不阻止保存草稿）：</p><ul class="issue-list"><li v-for="(issue,index) in liveIssues" :key="`l${index}`"><button type="button" class="link-btn" @click="issue.path in draft.files && selectFile(issue.path)"><code>{{ issue.path }}</code></button> {{ issue.message }}</li></ul></template>
          <p class="fine">{{ nt('skillDiscoveryNote') }}</p>
        </section>
      </nav>
      <section class="pkg-pane" aria-label="文件内容">
        <div class="pane-h"><span class="fn">{{ selectedPath }}</span><span v-if="fileMark(selectedPath)" class="dirty-dot" data-agent="skill-dirty" :title="a('unsavedBadge')"/><span class="sp"/>
          <div v-if="kind==='markdown'" class="seg" role="group" aria-label="编辑或预览"><button type="button" :aria-pressed="mode==='edit'" @click="mode='edit'">编辑</button><button type="button" :aria-pressed="mode==='preview'" data-agent="skill-preview-toggle" @click="mode='preview'">预览</button></div>
          <button type="button" class="btn xs" @click="downloadAsset(selectedPath.split('/').at(-1) ?? 'resource.txt',fileText,'text/plain')">{{ a('exportText') }}</button></div>
        <p v-if="kind==='script'" class="banner" data-agent="skill-script-note">scripts/ 与代码文件仅作人工查看、编辑与导出：模型不读取、不执行，也不因此获得任何权限。</p>
        <p v-else-if="kind==='mermaid'" class="banner info">MMD 显示原文：供人审核与模型理解方法分支，不是执行流程，也不在此渲染。</p>
        <p v-else-if="kind==='config'" class="banner info">skill.json 是 description / triggers / access / collaborators / guides / requiresExecution 的唯一机器配置；access 是声明，不是权限。</p>
        <div v-if="kind==='markdown' && mode==='preview'" class="preview" data-agent="skill-preview"><AgentMarkdown document-style :source="fileText"/></div>
        <textarea v-else v-model="fileText" class="editor" spellcheck="false" :aria-label="selectedPath" :disabled="disabled"/>
      </section>
    </div>

    <AgentAssetDialog :open="dialog!==null" :title="dialog==='new' ? '新建 Skill（本地草稿）' : dialog==='metadata' ? '包信息' : dialog==='history' ? '发布历史（只读）' : dialog==='file' ? '文件路径' : dialog==='publish' ? '检查并发布' : dialog==='import' ? '导入合并确认' : dialog==='delete' ? '删除文件' : '导入 / 导出 / 样板'" :wide="dialog==='history' || dialog==='import'" :busy="disabled" @close="dialog=null">
      <p v-if="error && dialog" class="error-text" role="alert">{{ error }}</p>
      <form v-if="dialog==='new'" :id="`${formId}-new`" data-agent="skill-new-form" @submit.prevent="createNew"><fieldset class="form-fields" :disabled="disabled">
        <AgentFormField v-slot="{id}" :label="a('title')"><input :id="id" v-model="newForm.title" class="input" maxlength="100" required/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="a('id')"><input :id="id" v-model="newForm.id" class="input" pattern="[a-z0-9][a-z0-9-]{0,79}" maxlength="80" required/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="a('source')"><input :id="id" v-model="newForm.source" class="input" maxlength="500" required/></AgentFormField>
        <p class="fine">使用规范模板：一级标题 + 能力目标、适用与不适用场景、所需输入与前置条件、执行方法、资源导航、输出要求、限制与缺数处理；固定目录 references / sops / diagrams / scripts 可为空。只建本地草稿，保存、发布、启用分别进行。</p>
      </fieldset></form>
      <form v-else-if="dialog==='metadata'" :id="formId" @submit.prevent="dialog=null"><fieldset class="form-fields" :disabled="disabled">
        <AgentFormField v-slot="{id}" :label="a('title')"><input :id="id" v-model="draft.title" class="input" maxlength="100" required/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="a('id')"><input :id="id" v-model="draft.id" class="input" :disabled="!!current" pattern="[a-z0-9][a-z0-9-]{0,79}" maxlength="80" required/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="a('source')"><input :id="id" v-model="draft.source" class="input" maxlength="500" required/></AgentFormField>
        <section data-agent="skill-release"><div class="kv"><span>格式版本</span><b>v{{ draft.schemaVersion }}</b></div><div class="kv"><span>草稿修订</span><b>{{ current ? `r${current.draftVersion}` : '未保存' }}</b></div><div class="kv"><span>当前发布</span><b>{{ current?.publishedVersion ? `v${current.publishedVersion}` : '无' }}</b></div><div class="kv"><span>创作来源</span><b>{{ provenanceLabel((current?.provenance ?? draft.provenance)?.kind) }}</b></div><div v-if="current?.legacyOrigin" class="kv"><span>转换自旧文字 Skill</span><b class="mono">{{ current.legacyOrigin.id }} @ v{{ current.legacyOrigin.version }}</b></div>
          <template v-if="current"><div class="kv"><span>{{ a('description') }}</span><span>{{ current.config.description || '—' }}</span></div><div class="kv"><span>{{ a('triggers') }}</span><span>{{ current.config.triggers.join('、') || '—' }}</span></div><div class="kv"><span>{{ a('access') }}</span><span>{{ current.config.access }}</span></div><div class="kv"><span>{{ a('collaborators') }}</span><span>{{ current.config.collaborators.join('、') || '—' }}</span></div><p v-if="!current.config.runnable" class="banner">{{ a('runnableNo') }}</p></template>
          <p class="fine">配置以已保存草稿的 skill.json 为准；修改 skill.json 文件后保存草稿即可。</p></section>
      </fieldset></form>
      <section v-else-if="dialog==='history'" data-agent="skill-releases"><div class="toolbar"><select v-model="compareVersion" class="select toolbar-select" :aria-label="a('compareWith')"><option :value="null">选择发布版本…</option><option v-for="row in current?.releases ?? []" :key="row.version" :value="row.version">v{{ row.version }} · {{ row.createdAt }}</option></select><button type="button" class="btn sm" :disabled="disabled || !compareVersion" @click="compare">查看</button></div><p v-if="!current?.releases.length" class="empty">还没有发布版本。</p>
        <template v-if="comparison"><p class="fine">v{{ compareVersion }} · 格式 v{{ comparison.schemaVersion }}（只读）。复制到草稿不会改变当前发布版本。</p><div class="tbl-card"><table class="tbl"><thead><tr><th>文件</th><th>与当前编辑内容</th></tr></thead><tbody><tr v-for="row in compareRows" :key="row.path"><td><button type="button" class="link-btn" :disabled="!(row.path in comparison.files)" @click="comparePath=row.path">{{ row.path }}</button></td><td>{{ row.state==='same' ? '相同' : row.state==='changed' ? '不同' : row.state==='draftOnly' ? '仅草稿' : '仅发布版本' }}</td></tr></tbody></table></div><pre class="raw-text">{{ comparison.files[comparePath] ?? '—' }}</pre><div class="actions"><button type="button" class="btn sm" @click="downloadAsset(`${current?.id}-v${compareVersion}.skill.json`,JSON.stringify(comparison,null,2))">{{ a('export') }}</button><button type="button" class="btn sm" data-agent="skill-copy-release" :disabled="disabled" @click="copyReleaseToDraft">复制为草稿内容</button></div></template></section>
      <section v-else-if="dialog==='file'"><AgentFormField v-slot="{id}" :label="a('path')"><input :id="id" v-model="pathInput" class="input" placeholder="references/说明.md" :disabled="disabled"/></AgentFormField><p class="fine">{{ draft.schemaVersion===2 ? '格式 v2：除 SKILL.md / skill.json 外，请放在 references / sops / diagrams / scripts 下。' : '旧格式：路径保留原样。' }} 只接受安全的相对文本路径。</p><div class="actions"><button type="button" class="btn sm" :disabled="disabled || !pathInput.trim()" @click="fileAction('add')">{{ a('add') }}</button><button type="button" class="btn sm" :disabled="disabled || selectedPath==='SKILL.md' || !pathInput.trim()" @click="fileAction('rename')">把 {{ selectedPath }} 重命名为此路径</button></div></section>
      <section v-else-if="dialog==='delete'"><p>从本地草稿删除 <code>{{ selectedPath }}</code>？保存草稿后才写入；已发布版本不受影响。</p><div class="actions"><button type="button" class="btn danger sm" :disabled="disabled" @click="deleteFile">确认删除</button></div></section>
      <section v-else-if="dialog==='publish'" data-agent="skill-publish-confirm"><p>把已保存草稿 r{{ current?.draftVersion }} 发布为新的不可变版本。</p><ul class="fine"><li>{{ current?.enabled ? '当前已启用：启用状态保持，后续未固定版本的调用使用新版本。' : '当前未启用：发布不会自动启用，需要另行开启。' }}</li><li>已固定版本的任务、角色挂载和历史记录保持原版本，不被替换。</li><li>发布前宿主会再次检查格式与资源引用；失败时不会发布。</li></ul><div class="actions"><button type="button" class="btn primary sm" :disabled="disabled || publishBlocked" @click="release">确认发布</button></div></section>
      <section v-else-if="dialog==='import' && pendingImport" data-agent="skill-import-plan"><p class="fine">来自{{ pendingImport.label }}：相对路径原样保留，不扁平化；导入不会删除当前草稿中的任何文件，也不会保存或发布。</p>
        <div class="kv"><span>新增</span><b>{{ pendingImport.plan.added.length }}</b></div><div class="kv"><span>内容相同</span><b>{{ pendingImport.plan.unchanged.length }}</b></div><div class="kv"><span>同名不同内容</span><b>{{ pendingImport.plan.conflicts.length }}</b></div><div class="kv"><span>导入中没有、将保留</span><b>{{ pendingImport.plan.kept.length }}</b></div>
        <fieldset v-if="pendingImport.plan.conflicts.length" class="form-fields"><legend>勾选要用导入内容替换的同名文件（未勾选的保留当前内容）</legend><label v-for="path in pendingImport.plan.conflicts" :key="path" class="check-row"><input v-model="replacePaths" type="checkbox" :value="path"/><code>{{ path }}</code></label></fieldset>
        <p v-if="pendingImport.plan.outside.length" class="banner">以下路径不在固定目录中，会原样导入并在诊断中列出：{{ pendingImport.plan.outside.join('、') }}</p>
        <div class="actions"><button type="button" class="btn primary sm" data-agent="skill-import-confirm" @click="confirmImport">合并到本地草稿</button><button type="button" class="btn sm" @click="pendingImport=null;dialog=null">取消</button></div></section>
      <section v-else-if="dialog==='io'" data-agent="skill-start"><div class="actions" data-agent="skill-io"><button type="button" class="btn sm" :disabled="disabled" @click="pick(folder)">导入目录（开发协作产出）</button><button type="button" class="btn sm" :disabled="disabled" @click="pick(imports)">导入文本文件</button><button type="button" class="btn sm" :disabled="disabled" @click="pick(jsonInput)">{{ a('importJson') }}</button><button type="button" class="btn sm" :disabled="!editing" @click="exportDraft">{{ a('export') }}</button></div><p class="fine">{{ editing && detailOpen ? '导入到当前打开的包时会先显示合并计划。' : '导入会创建新的本地草稿。' }} 不执行、不安装任何内容；最多 100 文件 / 1.5MB，入口最多 60000 字符。</p><details class="advanced" data-agent="skill-templates"><summary>{{ a('templates') }}</summary><div class="advanced-body"><p class="fine">{{ a('templateHint') }}</p><div class="actions"><button type="button" class="btn sm" :disabled="disabled" @click="loadTemplates">{{ a('load') }}</button><select v-model="templateId" class="select" :aria-label="a('templates')" :disabled="!templates.length"><option v-for="item in templates" :key="item.id" :value="item.id">{{ item.title }}</option></select><button type="button" class="btn sm" :disabled="disabled || !templateId" @click="useTemplate">{{ a('useTemplate') }}</button></div></div></details></section>
      <template #footer><span v-if="dialog==='metadata'" class="fine">{{ dirty ? a('stateUnsaved') : a('stateClean') }}</span><span class="spacer"/><button type="button" class="btn" :disabled="disabled" @click="dialog=null">关闭</button><button v-if="dialog==='new'" type="submit" :form="`${formId}-new`" class="btn primary" :disabled="disabled">创建本地草稿</button></template>
    </AgentAssetDialog>

    <AgentAssetDialog :open="leave!==null" title="有未保存的修改" :busy="disabled" @close="leave=null">
      <p data-agent="skill-leave">「{{ leave?.label }}」会离开当前编辑内容。是否先保存草稿？</p>
      <template #footer><button type="button" class="btn" data-agent="skill-leave-cancel" @click="leave=null">取消</button><span class="spacer"/><button type="button" class="btn danger" data-agent="skill-leave-discard" :disabled="disabled" @click="leaveDiscard">放弃修改</button><button type="button" class="btn primary" data-agent="skill-leave-save" :disabled="disabled" @click="leaveSave">保存草稿并继续</button></template>
    </AgentAssetDialog>

    <AgentAssetDialog :open="conflictOpen" title="草稿版本冲突" wide :busy="disabled" @close="conflictOpen=false">
      <div data-agent="skill-conflict"><p>服务器上的草稿已被其他操作更新。你的本地修改仍保留在编辑器中，没有覆盖，也没有自动重试。</p>
        <p v-if="!conflict" class="actions"><button type="button" class="btn sm" :disabled="disabled" @click="loadConflict">读取服务器最新草稿</button></p>
        <template v-else><p class="fine">服务器草稿 r{{ conflict.draftVersion }} · 更新于 {{ conflict.updatedAt }}</p><div class="tbl-card"><table class="tbl"><thead><tr><th>文件</th><th>本地 vs 服务器</th></tr></thead><tbody><tr v-for="row in conflictRows" :key="row.path"><td><code>{{ row.path }}</code></td><td>{{ row.state }}</td></tr></tbody></table></div>
          <div class="actions"><button type="button" class="btn sm" @click="rebaseOnServer">保留我的修改，以服务器最新为基准（需再次保存）</button><button type="button" class="btn danger sm" @click="discardForServer">放弃本地修改，载入服务器版本</button></div></template></div>
      <template #footer><button type="button" class="btn" @click="conflictOpen=false">关闭（继续编辑本地内容）</button></template>
    </AgentAssetDialog>

    <AgentAssetDialog :open="aiOpen" title="AI 辅助（候选不保存、不发布）" wide :busy="aiBusy" @close="aiOpen=false"><div data-agent="skill-ai"><details class="advanced" open><summary>{{ a('aiFiles') }} · {{ include.length }} / {{ paths.length }}</summary><div class="advanced-body"><label v-for="path in paths" :key="path" class="check-row"><input v-model="include" type="checkbox" :value="path" :disabled="disabled"/><code>{{ path }}</code></label></div></details><AgentAssetAuthoring v-if="editing" target="skill" :identity="`${sessionId}:${current?.id ?? draft.id}`" :current="draft.files" :context="aiFiles" :selection="selection" :model="model" :session-id="sessionId" :task-ids="taskIds" :locked="locked || busy" @busy="aiBusy=$event" @apply="apply"/></div></AgentAssetDialog>
    <input ref="folder" type="file" webkitdirectory multiple hidden @change="importFiles($event)"/><input ref="imports" type="file" multiple accept=".md,.mmd,.json,.txt,.csv,.py,.js,.mjs" hidden @change="importFiles($event)"/><input ref="jsonInput" type="file" accept=".json" hidden @change="importFiles($event,true)"/>
  </section>
</template>
