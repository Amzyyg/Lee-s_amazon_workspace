import { arr, bool, int, nullable, oneOf, rec, str, strArr, ValidationError } from './validate'
import { parseBusinessScope, parseLibraryEntry, parseSelection, parseUsageTotals } from './agent'
import type { LibraryRef } from '../types/agent'
import { PROVENANCE_KINDS, TASK_STATUSES, type AssetAuthoringResult, type AssetFrame, type AssetRead, type AssetTask, type AssetTaskSummary, type CardPreview, type CardSummary, type DelegateFrame, type DelegateRun, type DraftSaveResult, type DraftTarget, type GuideChoice, type GuideRef, type PackageConfig, type PackageFiles, type ProductBinding, type ProductCard, type ProductCardWrite, type RoleAgentConfig, type SkillDraft, type SkillPackage, type SkillPin, type SkillProvenance, type SkillResult, type SkillValidation, type TaskContext, type TaskFeedback } from '../types/agentAssets'
import { parseAdviceRecord, parseAdviceReview, parseFinding, parseResultSnapshot } from './agentFoundation'
export function positive(raw: unknown, path: string): number { const n = int(raw, path); if (n < 1) throw new ValidationError(path, 'positive integer'); return n }
const nonnegative = (raw: unknown, path: string): number => { const n = int(raw, path); if (n < 0) throw new ValidationError(path, 'nonnegative integer'); return n }
export function parseAssetRef(raw: unknown, path = 'ref'): LibraryRef { const r = rec(raw, path); return { id: str(r.id, path + '.id'), version: positive(r.version, path + '.version') } }
export function parseGuide(raw: unknown, path = 'guide'): GuideRef {
  const r = rec(raw, path), kind = oneOf(r.kind, path + '.kind', ['method', 'resource'] as const)
  return { ...parseAssetRef(r, path), kind, ...(kind === 'resource' ? { resourceId: str(r.resourceId, path + '.resourceId') } : {}) }
}
export function parseGuideChoice(raw: unknown, path = 'guide'): GuideChoice { const r = rec(raw, path); return { ...parseGuide(r, path), title: str(r.title, path + '.title'), ...(r.path === undefined ? {} : { path: str(r.path, path + '.path') }) } }
export function parseRoleAgent(raw: unknown, path = 'agent'): RoleAgentConfig {
  const r = rec(raw, path), maxDelegations = nonnegative(r.maxDelegations, path + '.maxDelegations')
  if (maxDelegations > 3) throw new ValidationError(path, 'at most 3 delegations')
  return { mode: oneOf(r.mode, path + '.mode', ['agent'] as const), selection: nullable(r.selection, path + '.selection', parseSelection), skills: arr(r.skills, path + '.skills', parseAssetRef), guides: arr(r.guides, path + '.guides', parseGuide), delegates: strArr(r.delegates, path + '.delegates'), maxDelegations, dataMode: oneOf(r.dataMode, path + '.dataMode', ['evidence', 'inherit'] as const) }
}
const isoDay = (raw: unknown, path: string): string => {
  const text = str(raw, path)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) || new Date(text).toISOString().slice(0, 10) !== text) throw new ValidationError(path, 'YYYY-MM-DD')
  return text
}
const dayOrNull = (raw: unknown, path: string): string | null => (raw === null ? null : isoDay(raw, path))
export function parseCardWrite(raw: unknown, path = 'card'): ProductCardWrite {
  const r = rec(raw, path)
  const card: ProductCardWrite = { title: str(r.title, path + '.title'), body: str(r.body, path + '.body'), tags: strArr(r.tags, path + '.tags'), targetType: oneOf(r.targetType, path + '.targetType', ['general', 'category', 'series', 'product'] as const), targetId: str(r.targetId, path + '.targetId'), market: str(r.market, path + '.market'), source: str(r.source, path + '.source'), kind: oneOf(r.kind, path + '.kind', ['fact', 'pattern'] as const), window: str(r.window, path + '.window') }
  // API §3 additive fields: attached only when present (a legacy card keeps its exact shape and is shown as "no explicit summary").
  if (r.summary !== undefined) { card.summary = str(r.summary, path + '.summary'); if (card.summary.length > 500) throw new ValidationError(path + '.summary', 'at most 500 characters') }
  if (r.validFrom !== undefined) card.validFrom = dayOrNull(r.validFrom, path + '.validFrom')
  if (r.validTo !== undefined) card.validTo = dayOrNull(r.validTo, path + '.validTo')
  if (r.reviewAfter !== undefined) card.reviewAfter = dayOrNull(r.reviewAfter, path + '.reviewAfter')
  const from = card.validFrom ?? null, to = card.validTo ?? null
  if ((from === null) !== (to === null) || (from !== null && to !== null && from > to)) throw new ValidationError(path + '.validTo', 'both ends with validFrom <= validTo, or neither')
  return card
}
export function parseCard(raw: unknown, path = 'card'): ProductCard { const r = rec(raw, path); return { ...parseCardWrite(r, path), ...parseAssetRef(r, path), status: oneOf(r.status, path + '.status', ['draft', 'active', 'retired'] as const), createdAt: str(r.createdAt, path + '.createdAt'), updatedAt: str(r.updatedAt, path + '.updatedAt'), editedBy: str(r.editedBy, path + '.editedBy') } }
/** Card hint summary (cards/preview). Fields missing from an older host stay unknown (`null` / []), never invented. */
export function parseCardSummary(raw: unknown, path = 'card'): CardSummary {
  const r = rec(raw, path), opt = (key: string): string | null => (r[key] === undefined || r[key] === null ? null : isoDay(r[key], `${path}.${key}`))
  return {
    ...parseAssetRef(r, path), title: str(r.title, path + '.title'), summary: str(r.summary, path + '.summary'),
    summarySource: r.summarySource === undefined ? null : oneOf(r.summarySource, path + '.summarySource', ['explicit', 'legacy-prefix'] as const),
    targetType: oneOf(r.targetType, path + '.targetType', ['general', 'category', 'series', 'product'] as const), targetId: str(r.targetId, path + '.targetId'), market: str(r.market, path + '.market'),
    kind: oneOf(r.kind, path + '.kind', ['fact', 'pattern'] as const), tags: strArr(r.tags, path + '.tags'), source: str(r.source, path + '.source'),
    validFrom: opt('validFrom'), validTo: opt('validTo'), reviewAfter: opt('reviewAfter'), reviewDue: r.reviewDue === undefined ? null : bool(r.reviewDue, path + '.reviewDue'),
    matchedProducts: r.matchedProducts === undefined ? [] : strArr(r.matchedProducts, path + '.matchedProducts'),
  }
}
export function parseCardPreview(raw: unknown): CardPreview {
  const r = rec(raw, 'preview'), items = arr(r.items, 'preview.items', parseCardSummary), total = nonnegative(r.total, 'preview.total')
  if (total < items.length) throw new ValidationError('preview.total', 'total >= returned items')
  const products = arr(r.products, 'preview.products', parseBusinessScope)
  if (products.length > 5) throw new ValidationError('preview.products', 'at most 5 trusted products')
  return { items, total, products }
}
export function parseBinding(raw: unknown, path = 'binding'): ProductBinding { const r = rec(raw, path), i = rec(r.identity, path + '.identity'); return { identity: { sourceAccount: str(i.sourceAccount, path + '.sourceAccount'), marketId: str(i.marketId, path + '.marketId'), asin: str(i.asin, path + '.asin') }, category: str(r.category, path + '.category'), series: str(r.series, path + '.series'), product: str(r.product, path + '.product'), source: str(r.source, path + '.source'), updatedAt: str(r.updatedAt, path + '.updatedAt') } }
export function parseFiles(raw: unknown, path = 'files'): Record<string, string> {
  const r = rec(raw, path), files: Record<string, string> = {}; let size = 0
  if (Object.keys(r).length > 100) throw new ValidationError(path, 'at most 100 files')
  for (const [key, value] of Object.entries(r)) {
    if (!key.split('/').every(part => /^[a-zA-Z0-9_\-\u4e00-\u9fff][a-zA-Z0-9_.\-\u4e00-\u9fff]*$/.test(part) && part !== '.' && part !== '..') || !/\.(md|mmd|txt|json|csv|py|js|mjs)$/.test(key)) throw new ValidationError(path, 'safe relative text resource path')
    const text = str(value, path + '.' + key), bytes = new TextEncoder().encode(text).length; size += bytes
    if (bytes > 300000 || text.includes('\0')) throw new ValidationError(path, 'bounded text file')
    files[key] = text
  }
  if (size > 1500000) throw new ValidationError(path, 'at most 1.5MB')
  return files
}
function parseConfig(raw: unknown, path: string): PackageConfig { const r = rec(raw, path); return { description: str(r.description, path + '.description'), triggers: strArr(r.triggers, path + '.triggers'), access: oneOf(r.access, path + '.access', ['none', 'business'] as const), collaborators: strArr(r.collaborators, path + '.collaborators'), guides: arr(r.guides, path + '.guides', parseGuide), runnable: bool(r.runnable, path + '.runnable') } }
const schemaOf = (raw: unknown, path: string): 1 | 2 => (raw === undefined ? 1 : raw === 1 || raw === 2 ? raw : (() => { throw new ValidationError(path, 'schema 1 or 2') })())
export function parseValidation(raw: unknown, path = 'validation'): SkillValidation {
  const r = rec(raw, path), issues = arr(r.issues, path + '.issues', (v, p) => { const x = rec(v, p); return { code: str(x.code, p + '.code'), path: str(x.path, p + '.path'), message: str(x.message, p + '.message') } })
  const valid = bool(r.valid, path + '.valid')
  if (valid && issues.length) throw new ValidationError(path, 'a valid result carries no issues')
  return { valid, issues }
}
export function parseProvenance(raw: unknown, path = 'provenance'): SkillProvenance {
  const r = rec(raw, path), out: SkillProvenance = { kind: oneOf(r.kind, path + '.kind', PROVENANCE_KINDS) }
  if (r.sessionId !== undefined) out.sessionId = str(r.sessionId, path + '.sessionId')
  if (r.messageIds !== undefined) out.messageIds = strArr(r.messageIds, path + '.messageIds')
  if (r.taskIds !== undefined) out.taskIds = strArr(r.taskIds, path + '.taskIds')
  if (r.modelId !== undefined) out.modelId = str(r.modelId, path + '.modelId')
  return out
}
function parseDirectories(raw: unknown, schemaVersion: 1 | 2, path: string): string[] {
  if (raw === undefined) return []
  const dirs = strArr(raw, path)
  if (dirs.some(name => !/^[a-zA-Z0-9_\-\u4e00-\u9fff][a-zA-Z0-9_.\-\u4e00-\u9fff]*$/.test(name)) || new Set(dirs).size !== dirs.length) throw new ValidationError(path, 'unique safe top-level directory names')
  if (schemaVersion === 2 && !['references', 'sops', 'diagrams', 'scripts'].every(name => dirs.includes(name))) throw new ValidationError(path, 'the four fixed schema 2 directories')
  return dirs
}
export function parsePackage(raw: unknown, path = 'skill'): SkillPackage {
  const r = rec(raw, path), schemaVersion = schemaOf(r.schemaVersion, path + '.schemaVersion')
  const item: SkillPackage = { ...parseAssetRef(r, path), title: str(r.title, path + '.title'), draftVersion: positive(r.draftVersion, path + '.draftVersion'), draftPaths: strArr(r.draftPaths, path + '.draftPaths'), publishedVersion: nullable(r.publishedVersion, path + '.publishedVersion', positive), enabled: bool(r.enabled, path + '.enabled'), auto: bool(r.auto, path + '.auto'), releases: arr(r.releases, path + '.releases', (v, p) => { const x = rec(v, p); return { version: positive(x.version, p + '.version'), createdAt: str(x.createdAt, p + '.createdAt') } }), source: str(r.source, path + '.source'), config: parseConfig(r.config, path + '.config'), updatedAt: str(r.updatedAt, path + '.updatedAt'),
    // API §1 additive fields; an older host omits them: schema 1, no fixed directories, unknown unpublished state, no diagnostics.
    schemaVersion, directories: parseDirectories(r.directories, schemaVersion, path + '.directories'),
    hasUnpublishedChanges: r.hasUnpublishedChanges === undefined ? null : bool(r.hasUnpublishedChanges, path + '.hasUnpublishedChanges'),
    validation: r.validation === undefined ? null : parseValidation(r.validation, path + '.validation') }
  if (r.publishedConfig !== undefined) item.publishedConfig = nullable(r.publishedConfig, path + '.publishedConfig', parseConfig)
  if (r.provenance !== undefined) item.provenance = nullable(r.provenance, path + '.provenance', parseProvenance)
  if (r.legacyOrigin !== undefined && r.legacyOrigin !== null) item.legacyOrigin = parseAssetRef(r.legacyOrigin, path + '.legacyOrigin')
  return item
}
export function parseSkillDraft(raw: unknown, path = 'skill'): SkillDraft { const r = rec(raw, path); return { ...parsePackage(r, path), files: parseFiles(r.files, path + '.files') } }
export function parsePackageFiles(raw: unknown, path = 'package'): PackageFiles {
  const r = rec(raw, path), schemaVersion = schemaOf(r.schemaVersion, path + '.schemaVersion')
  return { id: str(r.id, path + '.id'), title: str(r.title, path + '.title'), source: str(r.source, path + '.source'), files: parseFiles(r.files, path + '.files'), schemaVersion, directories: parseDirectories(r.directories, schemaVersion, path + '.directories'), provenance: r.provenance === undefined ? null : nullable(r.provenance, path + '.provenance', parseProvenance) }
}
/** API §2 TaskContext. At most five exact products; the status set is the stored task lifecycle. */
export function parseTaskContext(raw: unknown, path = 'task'): TaskContext {
  const r = rec(raw, path), products = arr(r.products, path + '.products', parseBusinessScope)
  if (products.length > 5) throw new ValidationError(path + '.products', 'at most 5 products')
  return { id: str(r.id, path + '.id'), objective: str(r.objective, path + '.objective'), status: oneOf(r.status, path + '.status', TASK_STATUSES), skillRef: nullable(r.skillRef, path + '.skillRef', parseAssetRef), products, updatedAt: str(r.updatedAt, path + '.updatedAt'), ...parseTaskFoundation(r, path) }
}
export const parseTaskContextEnvelope = (raw: unknown): TaskContext | null => nullable(rec(raw, 'taskContext').task, 'taskContext.task', parseTaskContext)
/** API §5 draft save: the host states it saved a draft and published / enabled nothing in this call. */
export function parseDraftSave(raw: unknown, expected: DraftTarget): DraftSaveResult {
  const r = rec(raw, 'draft'), target = oneOf(r.target, 'draft.target', ['skill', 'card', 'memory'] as const)
  if (target !== expected || r.saved !== true || r.published !== false || r.enabled !== false) throw new ValidationError('draft', `saved ${expected} draft, not published or enabled`)
  if (target === 'skill') return { target, saved: true, published: false, enabled: false, resource: parseSkillDraft(r.resource, 'draft.resource') }
  if (target === 'card') {
    const resource = parseCard(r.resource, 'draft.resource')
    if (resource.status !== 'draft') throw new ValidationError('draft.resource.status', 'draft')
    return { target, saved: true, published: false, enabled: false, resource }
  }
  const resource = parseLibraryEntry(r.resource, 'memories', 'draft.resource')
  if (resource.status !== 'draft') throw new ValidationError('draft.resource.status', 'draft')
  return { target, saved: true, published: false, enabled: false, resource }
}
export function parseSkillPin(raw: unknown, path = 'pin'): SkillPin { const r = rec(raw, path); return { ...parseAssetRef(r, path), title: str(r.title, path + '.title'), parentId: nullable(r.parentId, path + '.parentId', str), question: str(r.question, path + '.question'), evidenceIds: strArr(r.evidenceIds, path + '.evidenceIds'), producer: str(r.producer, path + '.producer'), createdAt: str(r.createdAt, path + '.createdAt') } }
function parseReadHeader(raw: unknown, path: string): Omit<AssetRead, 'content' | 'total' | 'loadedAt'> { const r = rec(raw, path); return { ...parseAssetRef(r, path), kind: oneOf(r.kind, path + '.kind', ['skill', 'card', 'method'] as const), resourceId: str(r.resourceId, path + '.resourceId'), offset: nonnegative(r.offset, path + '.offset'), count: nonnegative(r.count, path + '.count'), more: bool(r.more, path + '.more'), producer: str(r.producer, path + '.producer') } }
function parseRead(raw: unknown, path: string): AssetRead { const r = rec(raw, path); return { ...parseReadHeader(r, path), content: str(r.content, path + '.content'), total: nonnegative(r.total, path + '.total'), loadedAt: str(r.loadedAt, path + '.loadedAt') } }
export function parseSkillResult(raw: unknown, path = 'result'): SkillResult {
  const r = rec(raw, path); if (r.verified !== false) throw new ValidationError(path, 'unverified result')
  return { ...parseAssetRef(r, path), producer: str(r.producer, path + '.producer'), facts: str(r.facts, path + '.facts'), hypotheses: str(r.hypotheses, path + '.hypotheses'), counterevidence: str(r.counterevidence, path + '.counterevidence'), gaps: str(r.gaps, path + '.gaps'), evidenceIds: strArr(r.evidenceIds, path + '.evidenceIds'), citedAssets: strArr(r.citedAssets, path + '.citedAssets'), createdAt: str(r.createdAt, path + '.createdAt'), verified: false, ...(r.runId === undefined ? {} : { runId: nullable(r.runId, path + '.runId', str) }), ...(r.findings === undefined ? {} : { findings: arr(r.findings, path + '.findings', parseFinding) }) }
}
export function parseDelegateRun(raw: unknown, path = 'run'): DelegateRun {
  const r = rec(raw, path)
  return { id: str(r.id, path + '.id'), roleId: str(r.roleId, path + '.roleId'), roleVersion: positive(r.roleVersion, path + '.roleVersion'), roleTitle: str(r.roleTitle, path + '.roleTitle'), selection: parseSelection(r.selection, path + '.selection'), task: str(r.task, path + '.task'), evidenceIds: strArr(r.evidenceIds, path + '.evidenceIds'), ...(r.producedEvidenceIds === undefined ? {} : { producedEvidenceIds: strArr(r.producedEvidenceIds, path + '.producedEvidenceIds') }), status: oneOf(r.status, path + '.status', ['running', 'complete', 'incomplete', 'interrupted'] as const), text: str(r.text, path + '.text'), usage: nullable(r.usage, path + '.usage', parseUsageTotals), error: r.error == null ? null : (() => { const e = rec(r.error, path + '.error'); return { code: str(e.code, path + '.error.code'), message: str(e.message, path + '.error.message') } })(), createdAt: str(r.createdAt, path + '.createdAt'), ...(r.completedAt === undefined ? {} : { completedAt: str(r.completedAt, path + '.completedAt') }) }
}
export function parseAssetFrame(raw: unknown): AssetFrame | DelegateFrame {
  const r = rec(raw, 'frame'), type = oneOf(r.type, 'frame.type', ['asset', 'delegate'] as const), taskId = str(r.taskId, 'frame.taskId')
  if (type === 'asset') {
    const phase = oneOf(r.phase, 'frame.phase', ['use', 'read', 'result'] as const)
    if (phase === 'use') return { type, phase, taskId, asset: parseSkillPin(r.asset) }
    if (phase === 'read') return { type, phase, taskId, asset: parseReadHeader(r.asset, 'frame.asset') }
    return { type, phase, taskId, asset: parseSkillResult(r.asset) }
  }
  const phase = oneOf(r.phase, 'frame.phase', ['start', 'delta', 'replace', 'tool', 'done'] as const)
  if (phase === 'start' || phase === 'done') return { type, phase, taskId, run: parseDelegateRun(r.run) }
  const runId = str(r.runId, 'frame.runId')
  if (phase === 'tool') return { type, phase, taskId, runId, name: str(r.name, 'frame.name'), state: oneOf(r.state, 'frame.state', ['start', 'end'] as const) }
  return { type, phase, taskId, runId, text: str(r.text, 'frame.text') }
}
function parseTaskFoundation(r: Record<string, unknown>, path: string) {
  return { ...(r.lifecycle === undefined ? {} : { lifecycle: oneOf(r.lifecycle, path + '.lifecycle', ['open', 'closed'] as const) }), ...(r.revision === undefined ? {} : { revision: nonnegative(r.revision, path + '.revision') }), ...(r.latestRunId === undefined ? {} : { latestRunId: nullable(r.latestRunId, path + '.latestRunId', str) }), ...(r.latestResultRevision === undefined ? {} : { latestResultRevision: nullable(r.latestResultRevision, path + '.latestResultRevision', positive) }), ...(r.unresolvedQuestions === undefined ? {} : { unresolvedQuestions: strArr(r.unresolvedQuestions, path + '.unresolvedQuestions') }) }
}
export function parseTaskSummary(raw: unknown, path = 'task'): AssetTaskSummary {
  const r = rec(raw, path), out: AssetTaskSummary = { id: str(r.id, path + '.id'), sessionId: str(r.sessionId, path + '.sessionId'), objective: str(r.objective, path + '.objective'), scope: nullable(r.scope, path + '.scope', parseBusinessScope), dataAccess: oneOf(r.dataAccess, path + '.dataAccess', ['none', 'asin', 'workspace'] as const), status: oneOf(r.status, path + '.status', ['inProgress', 'reviewable', 'incomplete', 'interrupted', 'closed'] as const), skills: arr(r.skills, path + '.skills', parseSkillPin), createdAt: str(r.createdAt, path + '.createdAt'), updatedAt: str(r.updatedAt, path + '.updatedAt') }
  if (r.selection !== undefined) out.selection = parseSelection(r.selection)
  if (r.role !== undefined) out.role = nullable(r.role, path + '.role', parseAssetRef)
  if (r.evidenceIds !== undefined) out.evidenceIds = strArr(r.evidenceIds, path + '.evidenceIds')
  if (r.candidates !== undefined) out.candidates = arr(r.candidates, path + '.candidates', (v, p) => { const x = rec(v, p); return { ...parseAssetRef(x, p), kind: oneOf(x.kind, p + '.kind', ['card', 'skill'] as const), producer: str(x.producer, p + '.producer'), providedAt: str(x.providedAt, p + '.providedAt') } })
  if (r.mainUsage !== undefined) out.mainUsage = nullable(r.mainUsage, path + '.mainUsage', parseUsageTotals)
  if (r.budget !== undefined) out.budget = rec(r.budget, path + '.budget')
  Object.assign(out, parseTaskFoundation(r, path))
  if (r.latestResult !== undefined) { const x = rec(r.latestResult, path + '.latestResult'); out.latestResult = { text: str(x.text, path + '.text'), status: str(x.status, path + '.status'), createdAt: str(x.createdAt, path + '.createdAt') } }
  return out
}
export function parseTask(raw: unknown, path = 'task'): AssetTask {
  const r = rec(raw, path)
  return { ...parseTaskSummary(r, path), runs: arr(r.runs, path + '.runs', (v, p) => { const x = rec(v, p); return { producer: str(x.producer, p + '.producer'), supplied: arr(x.supplied, p + '.supplied', parseAssetRef), createdAt: str(x.createdAt, p + '.createdAt') } }), loaded: arr(r.loaded, path + '.loaded', parseRead), results: arr(r.results, path + '.results', parseSkillResult), delegations: arr(r.delegations, path + '.delegations', parseDelegateRun), feedback: arr(r.feedback, path + '.feedback', (v, p): TaskFeedback => { const x = rec(v, p); return { id: str(x.id, p + '.id'), kind: oneOf(x.kind, p + '.kind', ['helpful', 'correction', 'accepted', 'rejected', 'outcome', 'close'] as const), note: str(x.note, p + '.note'), action: str(x.action, p + '.action'), outcome: str(x.outcome, p + '.outcome'), confounders: str(x.confounders, p + '.confounders'), citedRefs: strArr(x.citedRefs, p + '.citedRefs'), createdAt: str(x.createdAt, p + '.createdAt'), ...(x.resultRevision === undefined ? {} : { resultRevision: positive(x.resultRevision, p + '.resultRevision') }), ...(x.adviceId === undefined ? {} : { adviceId: str(x.adviceId, p + '.adviceId') }) } }), ...(r.resultSnapshots === undefined ? {} : { resultSnapshots: arr(r.resultSnapshots, path + '.resultSnapshots', parseResultSnapshot) }), ...(r.adviceRecords === undefined ? {} : { adviceRecords: arr(r.adviceRecords, path + '.adviceRecords', parseAdviceRecord) }), ...(r.adviceReviews === undefined ? {} : { adviceReviews: arr(r.adviceReviews, path + '.adviceReviews', parseAdviceReview) }) }
}
export function parseAssetAuthoring(raw: unknown): AssetAuthoringResult {
  const r = rec(raw, 'authoring'), reply = str(r.reply, 'reply')
  if (r.candidate === null) return { reply, candidate: null }
  const c = rec(r.candidate, 'candidate'), kind = oneOf(c.kind, 'candidate.kind', ['card', 'skill'] as const)
  if (JSON.stringify(c).length > 32000) throw new ValidationError('candidate', 'bounded candidate')
  if (kind === 'card') return { reply, candidate: { kind, card: parseCardWrite(c.card) } }
  const files = parseFiles(c.files), remove = strArr(c.remove, 'candidate.remove')
  if (remove.includes('SKILL.md') || remove.some(path => path in files)) throw new ValidationError('candidate.remove', 'nonconflicting removal, never entry')
  parseFiles(Object.fromEntries(remove.map(path => [path, ''])))
  return { reply, candidate: { kind, files, remove } }
}
