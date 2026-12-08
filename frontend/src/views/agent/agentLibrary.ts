// Library V1: manually maintained memories and text-only skills (docs/agent/LIBRARY-V1-CONTRACT.md). Pure helpers only: nothing here
// fetches or touches a model. A memory is either explicitly workspace-wide (scope null) or bound to the EXACT identity
// (sourceAccount, marketId, asin, displayCurrency) of an existing conversation's business scope; a skill is always workspace-wide.
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import {
  LIBRARY_LIMITS,
  LIBRARY_CONTENT_LIMITS,
  LIBRARY_MAX_SELECTED,
  type BusinessScope,
  type LibraryCollection,
  type LibraryEntry,
  type LibraryList,
  type LibraryRef,
  type LibraryScope,
  type LibraryScopeMode,
  type LibraryStatus,
  type LibraryWrite,
  type MemoryPurpose,
} from '../../types/agent'

/** `memory` / `skill` is the i18n family and the user-facing noun; the wire collection is the plural. */
export type LibraryFamily = 'memory' | 'skill'
export const libraryFamily = (collection: LibraryCollection): LibraryFamily => (collection === 'memories' ? 'memory' : 'skill')
export const libraryContentLimit = (collection: LibraryCollection): number => LIBRARY_CONTENT_LIMITS[collection]

/** The editable form. Every field is typed by the user; the scope choice for a NEW memory has no default (it must be chosen explicitly). */
export interface LibraryDraft {
  title: string
  summary: string
  content: string
  source: string
  scopeMode: LibraryScopeMode | ''
}

/** Memory-only form fields; '' = no date. A new memory starts as a preference without a validity window. */
export interface MemoryFields { purpose: MemoryPurpose; validFrom: string; validTo: string; keepActive: boolean }
export const emptyMemoryFields = (): MemoryFields => ({ purpose: 'preference', validFrom: '', validTo: '', keepActive: false })
/** Older records without the additive fields are a preference with no window (API §4 default), never a guessed goal. */
export const memoryFieldsOf = (entry: LibraryEntry): MemoryFields => ({ purpose: entry.purpose ?? 'preference', validFrom: entry.validFrom ?? '', validTo: entry.validTo ?? '', keepActive: false })

const DAY = /^\d{4}-\d{2}-\d{2}$/
const realDay = (value: string): boolean => {
  if (!DAY.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/**
 * Additive memory write fields: only what differs from `base` (the edited record, or the new-memory defaults), so unchanged
 * records keep their exact legacy write body and the host merges the rest. A goal needs a full window; from <= to.
 * `keepActive` is sent only when explicitly ticked.
 */
export function memoryWriteExtras(draft: MemoryFields, base: MemoryFields): { extras: Pick<LibraryWrite, 'purpose' | 'validFrom' | 'validTo' | 'keepActive'>; issues: string[] } {
  const issues: string[] = []
  const from = draft.validFrom.trim(), to = draft.validTo.trim()
  if ((from !== '' && !realDay(from)) || (to !== '' && !realDay(to))) issues.push('有效期日期必须是真实的 YYYY-MM-DD。')
  else if ((from === '') !== (to === '')) issues.push('有效期需要同时填写开始和结束日期，或都留空。')
  else if (from !== '' && from > to) issues.push('有效期开始日期不能晚于结束日期。')
  if (draft.purpose === 'goal' && (from === '' || to === '')) issues.push('目标类长期记忆必须填写有效期。')
  const extras: Pick<LibraryWrite, 'purpose' | 'validFrom' | 'validTo' | 'keepActive'> = {}
  if (draft.purpose !== base.purpose) extras.purpose = draft.purpose
  if (from !== base.validFrom || to !== base.validTo) { extras.validFrom = from || null; extras.validTo = to || null }
  if (draft.keepActive) extras.keepActive = true
  return { extras, issues }
}

export interface LibraryDraftIssue {
  key: MessageKey
  params?: Record<string, string | number>
}

export const emptyLibraryDraft = (): LibraryDraft => ({ title: '', summary: '', content: '', source: '', scopeMode: '' })

/** Editing copies the CURRENT revision into the form; saving then writes the next revision (a draft) against that exact version. */
export const draftFromLibraryEntry = (entry: LibraryEntry): LibraryDraft => ({
  title: entry.title,
  summary: entry.summary,
  content: entry.content,
  source: entry.source,
  scopeMode: entry.scope === null ? 'workspace' : 'business',
})

export const isLibraryDraftDirty = (draft: LibraryDraft): boolean =>
  draft.title !== '' || draft.summary !== '' || draft.content !== '' || draft.source !== '' || draft.scopeMode !== ''

/** Builds the trimmed write body only from in-limit input. The scope is never part of it (scope is immutable and chosen at creation). */
export function validateLibraryDraft(draft: LibraryDraft, collection: LibraryCollection = 'memories'): { write: LibraryWrite | null; issues: LibraryDraftIssue[] } {
  const issues: LibraryDraftIssue[] = []
  const title = draft.title.trim()
  const summary = draft.summary.trim()
  const content = draft.content.trim()
  const source = draft.source.trim()
  if (title === '' || title.length > LIBRARY_LIMITS.title) issues.push({ key: 'agent.library.err.title', params: { max: LIBRARY_LIMITS.title } })
  if (summary.length > LIBRARY_LIMITS.summary) issues.push({ key: 'agent.library.err.summary', params: { max: LIBRARY_LIMITS.summary } })
  const contentLimit = libraryContentLimit(collection)
  if (content === '' || content.length > contentLimit) issues.push({ key: 'agent.library.err.content', params: { max: contentLimit } })
  if (source === '' || source.length > LIBRARY_LIMITS.source) issues.push({ key: 'agent.library.err.source', params: { max: LIBRARY_LIMITS.source } })
  if (issues.length > 0) return { write: null, issues }
  return { write: { title, summary, content, source }, issues }
}

// ---------------------------------------------------------------- identity / compatibility

/** The memory identity of a business scope; null (ordinary conversation, or no conversation yet) means only workspace-wide entries apply. */
export const libraryScopeOf = (scope: BusinessScope | null): LibraryScope | null =>
  scope === null ? null : { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin, displayCurrency: scope.displayCurrency }

export const sameLibraryScope = (a: LibraryScope | null, b: LibraryScope | null): boolean =>
  a === null || b === null
    ? a === b
    : a.sourceAccount === b.sourceAccount && a.marketId === b.marketId && a.asin === b.asin && a.displayCurrency === b.displayCurrency

/** Plain-text identity, e.g. "acct · DE · B012345678 · EUR". */
export const libraryScopeText = (scope: LibraryScope): string => `${scope.sourceAccount} · ${scope.marketId} · ${scope.asin} · ${scope.displayCurrency}`

/** Active AND compatible with the conversation's scope: a workspace entry always; a business entry only for the exact same identity. */
export const isLibrarySelectable = (entry: LibraryEntry, current: BusinessScope | null): boolean =>
  entry.status === 'active' && (entry.scope === null || sameLibraryScope(entry.scope, libraryScopeOf(current)))

export type LibraryAvailability = 'selectable' | 'draft' | 'retired' | 'otherScope'

/** Why an entry can or cannot be sent in the current conversation; used for the visible state tag. */
export function libraryAvailability(entry: LibraryEntry, current: BusinessScope | null): LibraryAvailability {
  if (entry.status === 'draft') return 'draft'
  if (entry.status === 'retired') return 'retired'
  return isLibrarySelectable(entry, current) ? 'selectable' : 'otherScope'
}

// ---------------------------------------------------------------- list / filter / selection maintenance

/** Replaces the matching entry (same id) in place or appends a new one; never reorders or merges anything else. */
export function upsertLibraryEntry(list: LibraryList, entry: LibraryEntry): LibraryList {
  const index = list.items.findIndex((item) => item.id === entry.id)
  const items = list.items.slice()
  if (index >= 0) items[index] = entry
  else items.push(entry)
  return { items }
}

export interface LibraryFilter {
  query: string
  status: LibraryStatus | ''
  /** Memories only: '' = all, 'workspace' = scope null, 'business' = any business identity. */
  scopeMode: LibraryScopeMode | ''
}

export const emptyLibraryFilter = (): LibraryFilter => ({ query: '', status: '', scopeMode: '' })

/** Local filtering of an already loaded list (no request): text over title/summary/content/source, plus status and scope kind. */
export function filterLibraryItems(items: readonly LibraryEntry[], filter: LibraryFilter): LibraryEntry[] {
  const needle = filter.query.trim().toLowerCase()
  return items.filter((item) => {
    if (filter.status !== '' && item.status !== filter.status) return false
    if (filter.scopeMode === 'workspace' && item.scope !== null) return false
    if (filter.scopeMode === 'business' && item.scope === null) return false
    if (needle === '') return true
    return [item.title, item.summary, item.content, item.source].some((field) => field.toLowerCase().includes(needle))
  })
}

/**
 * Check/uncheck one entry. Only an active, scope-compatible latest revision can be added; a selection beyond the collection maximum is
 * refused (`limited`), never replaces an existing one.
 */
export function toggleLibrarySelection(
  selected: readonly LibraryRef[],
  entry: LibraryEntry,
  list: LibraryList,
  current: BusinessScope | null,
  max: number,
): { selected: LibraryRef[]; limited: boolean } {
  if (selected.some((item) => item.id === entry.id)) return { selected: selected.filter((item) => item.id !== entry.id), limited: false }
  const latest = list.items.find((item) => item.id === entry.id)
  if (!latest || latest.version !== entry.version || !isLibrarySelectable(latest, current)) return { selected: selected.slice(), limited: false }
  if (selected.length >= max) return { selected: selected.slice(), limited: true }
  return { selected: [...selected, { id: entry.id, version: entry.version }], limited: false }
}

/** Keeps only selections that still name the exact latest revision AND are still selectable; nothing is ever added or refreshed. */
export function pruneLibrarySelection(selected: readonly LibraryRef[], list: LibraryList | null, current: BusinessScope | null): LibraryRef[] {
  if (list === null) return []
  return selected.filter((ref) => {
    const entry = list.items.find((item) => item.id === ref.id)
    return entry !== undefined && entry.version === ref.version && isLibrarySelectable(entry, current)
  })
}

/**
 * Refs for the next message: the selection as it stands, de-duplicated. Nothing is dropped or replaced here: a stale selection is
 * sent as is and rejected by the host (409), never silently substituted.
 */
export function libraryRefsToSend(selected: readonly LibraryRef[]): LibraryRef[] {
  const seen = new Set<string>()
  const out: LibraryRef[] = []
  for (const ref of selected) {
    if (seen.has(ref.id)) continue
    seen.add(ref.id)
    out.push({ id: ref.id, version: ref.version })
  }
  return out
}

/** The full records behind the refs (for the pending bubble); order follows the refs. */
export function entriesForLibraryRefs(refs: readonly LibraryRef[], list: LibraryList | null): LibraryEntry[] {
  if (list === null) return []
  const out: LibraryEntry[] = []
  for (const ref of refs) {
    const entry = list.items.find((item) => item.id === ref.id && item.version === ref.version)
    if (entry) out.push(entry)
  }
  return out
}

/** After create/edit/activate/retire the id's earlier selection is stale (new revision): drop it, never auto-select the new one. */
export const dropLibrarySelectionFor = (selected: readonly LibraryRef[], id: string): LibraryRef[] => selected.filter((item) => item.id !== id)

export const libraryMaxSelected = (collection: LibraryCollection): number => LIBRARY_MAX_SELECTED[collection]

// ---------------------------------------------------------------- display

/** "Title · v3": the label of a record or snapshot. Text only. */
export const libraryLabel = (entry: Pick<LibraryEntry, 'title' | 'version'>): string => `${entry.title} · v${entry.version}`

export const libraryStatusKey = (family: LibraryFamily, status: LibraryStatus): MessageKey => `agent.${family}.status.${status}` as MessageKey
export const libraryAvailabilityKey = (state: LibraryAvailability): MessageKey => `agent.library.avail.${state}` as MessageKey

// ---------------------------------------------------------------- errors

const CODE_KEYS: Record<string, MessageKey> = {
  invalidInput: 'agent.library.err.invalidInput',
  libraryNotFound: 'agent.library.err.notFound',
  sessionBusy: 'agent.library.err.sessionBusy',
  libraryVersionConflict: 'agent.library.err.versionConflict',
  libraryStateConflict: 'agent.library.err.stateConflict',
  libraryLimit: 'agent.library.err.limit',
  libraryScopeRequired: 'agent.library.err.scopeRequired',
  librarySelectionInvalid: 'agent.library.err.selectionInvalid',
}

const codeOf = (caught: ApiError): string => caught.code ?? caught.reason ?? ''

/**
 * Failure text inside the library areas. `reload` = the user should explicitly reload the list (stale version, conflict, missing
 * record or an UNKNOWN outcome). Nothing is retried automatically. For a mutation, a timeout/network/shape/5xx failure may have
 * written on the server, so it is reported as unconfirmed rather than as a plain failure.
 */
export function describeLibraryError(caught: unknown, fallback: MessageKey, mutation = false): { message: string; reload: boolean } {
  if (!(caught instanceof ApiError)) return { message: t(fallback), reload: mutation }
  const unknown = mutation && (caught.kind === 'timeout' || caught.kind === 'network' || caught.kind === 'invalid' || (caught.status !== null && caught.status >= 500))
  if (unknown) return { message: t('agent.library.err.unknownOutcome'), reload: true }
  if (caught.kind === 'unavailable') return { message: caught.detail ? `${t('agent.library.err.unavailable')} ${caught.detail}` : t('agent.library.err.unavailable'), reload: false }
  if (caught.kind === 'timeout') return { message: t('agent.error.timeout'), reload: false }
  if (caught.kind === 'network') return { message: t('agent.error.network'), reload: false }
  if (caught.kind === 'invalid') return { message: t('agent.error.invalid'), reload: false }
  if (caught.kind === 'aborted') return { message: t('agent.error.aborted'), reload: false }
  const key = CODE_KEYS[codeOf(caught)]
  if (key) return { message: t(key), reload: caught.status === 409 || caught.status === 404 }
  if (caught.status === 409) return { message: caught.detail ? `${t('agent.library.err.conflictGeneric')} ${caught.detail}` : t('agent.library.err.conflictGeneric'), reload: true }
  if (caught.status === 404) return { message: t('agent.library.err.notFound'), reload: true }
  if (caught.status === 400) return { message: caught.detail ? `${t('agent.library.err.invalidInput')} ${caught.detail}` : t('agent.library.err.invalidInput'), reload: false }
  return { message: caught.detail ? `${t(fallback)} ${caught.detail}` : t(fallback), reload: false }
}

const SEND_CODES = ['librarySelectionInvalid', 'libraryNotFound']

/**
 * Message-send rejections that come from the selected memories/skills (nothing was started). Returns null for every other error so the
 * existing send-error text is unchanged. A stale/inactive/wrong-scope selection is rejected by the host, never dropped or refreshed.
 */
export function describeLibrarySendError(caught: unknown): string | null {
  if (!(caught instanceof ApiError) || caught.kind !== 'http') return null
  const code = codeOf(caught)
  return SEND_CODES.includes(code) ? t(CODE_KEYS[code]!) : null
}

export const isLibrarySelectionRejected = (caught: unknown): boolean => caught instanceof ApiError && caught.kind === 'http' && SEND_CODES.includes(codeOf(caught))
