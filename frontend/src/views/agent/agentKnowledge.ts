// M6: manually maintained operating goals/constraints (docs/agent/M6-KNOWLEDGE.md). Pure helpers only: nothing here fetches or touches
// a model. A record is bound to the EXACT identity (sourceAccount, marketId, asin, displayCurrency) of the conversation's business scope;
// endDate is not identity, it is the investigation cutoff against which the inclusive validity interval is judged (never today's date).
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import {
  KNOWLEDGE_LIMITS,
  KNOWLEDGE_MAX_SELECTED,
  type BusinessScope,
  type KnowledgeEntry,
  type KnowledgeKind,
  type KnowledgeList,
  type KnowledgeScope,
  type KnowledgeSelection,
  type KnowledgeWrite,
} from '../../types/agent'
import { isRealDate } from './agentModel'

export { KNOWLEDGE_MAX_SELECTED }

/** The editable form. Every field is typed by the user; only the kind has a (neutral) default and dates start empty. */
export interface KnowledgeDraft {
  kind: KnowledgeKind
  title: string
  content: string
  source: string
  validFrom: string
  validTo: string
}

export interface KnowledgeDraftIssue {
  key: MessageKey
  params?: Record<string, string | number>
}

export const emptyKnowledgeDraft = (): KnowledgeDraft => ({ kind: 'goal', title: '', content: '', source: '', validFrom: '', validTo: '' })

/** Editing copies the CURRENT version into the form; saving then writes the next version (a draft) against that exact version. */
export const draftFromEntry = (entry: KnowledgeEntry): KnowledgeDraft => ({
  kind: entry.kind,
  title: entry.title,
  content: entry.content,
  source: entry.source,
  validFrom: entry.validFrom,
  validTo: entry.validTo,
})

/** Builds the trimmed write body only from complete, in-limit, real-date input. The scope is never part of it (the host reads it from the session). */
export function validateKnowledgeDraft(draft: KnowledgeDraft): { write: KnowledgeWrite | null; issues: KnowledgeDraftIssue[] } {
  const issues: KnowledgeDraftIssue[] = []
  const title = draft.title.trim()
  const content = draft.content.trim()
  const source = draft.source.trim()
  if (title === '' || title.length > KNOWLEDGE_LIMITS.title) issues.push({ key: 'agent.knowledge.err.title', params: { max: KNOWLEDGE_LIMITS.title } })
  if (content === '' || content.length > KNOWLEDGE_LIMITS.content) issues.push({ key: 'agent.knowledge.err.content', params: { max: KNOWLEDGE_LIMITS.content } })
  if (source === '' || source.length > KNOWLEDGE_LIMITS.source) issues.push({ key: 'agent.knowledge.err.source', params: { max: KNOWLEDGE_LIMITS.source } })
  const fromOk = isRealDate(draft.validFrom)
  const toOk = isRealDate(draft.validTo)
  if (!fromOk) issues.push({ key: 'agent.knowledge.err.validFrom' })
  if (!toOk) issues.push({ key: 'agent.knowledge.err.validTo' })
  if (fromOk && toOk && draft.validFrom > draft.validTo) issues.push({ key: 'agent.knowledge.err.range' })
  if (issues.length > 0) return { write: null, issues }
  return { write: { kind: draft.kind, title, content, source, validFrom: draft.validFrom, validTo: draft.validTo }, issues }
}

// ---------------------------------------------------------------- identity / applicability

/** The knowledge identity of a business scope; null (ordinary conversation) means knowledge is NOT available at all. */
export const knowledgeScopeOf = (scope: BusinessScope | null): KnowledgeScope | null =>
  scope === null ? null : { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin, displayCurrency: scope.displayCurrency }

export const sameKnowledgeScope = (a: KnowledgeScope, b: KnowledgeScope): boolean =>
  a.sourceAccount === b.sourceAccount && a.marketId === b.marketId && a.asin === b.asin && a.displayCurrency === b.displayCurrency

/** Identity plus cutoff: a loaded list is valid only for exactly this key (the cutoff changes applicability). */
export const knowledgeContextKey = (scope: BusinessScope | null): string | null =>
  scope === null ? null : JSON.stringify([scope.sourceAccount, scope.marketId, scope.asin, scope.displayCurrency, scope.endDate])

/** Selectable iff confirmed and validFrom <= asOf <= validTo (inclusive, ISO dates compare lexically). `asOf` is the investigation cutoff. */
export const isKnowledgeSelectable = (entry: KnowledgeEntry, asOf: string): boolean =>
  entry.status === 'confirmed' && entry.validFrom <= asOf && asOf <= entry.validTo

export type KnowledgeAvailability = 'selectable' | 'draft' | 'retired' | 'notYetValid' | 'expired'

/** Why an entry can or cannot be sent now; used for the visible state tag. */
export function knowledgeAvailability(entry: KnowledgeEntry, asOf: string): KnowledgeAvailability {
  if (entry.status === 'draft') return 'draft'
  if (entry.status === 'retired') return 'retired'
  if (asOf < entry.validFrom) return 'notYetValid'
  if (asOf > entry.validTo) return 'expired'
  return 'selectable'
}

/** Every item must belong to the exact bound identity and the cutoff must equal the scope's endDate; anything else is a protocol error. */
export function knowledgeListMatchesScope(list: KnowledgeList, scope: BusinessScope): boolean {
  const identity = knowledgeScopeOf(scope)!
  return list.asOf === scope.endDate && list.items.every((item) => sameKnowledgeScope(item.scope, identity))
}

export function entryMatchesScope(entry: KnowledgeEntry, scope: BusinessScope): boolean {
  return sameKnowledgeScope(entry.scope, knowledgeScopeOf(scope)!)
}

export interface KnowledgeFilter {
  query: string
  kind: KnowledgeKind | ''
  status: KnowledgeEntry['status'] | ''
}

export const emptyKnowledgeFilter = (): KnowledgeFilter => ({ query: '', kind: '', status: '' })

/** Local filtering of an already loaded list (no request): text over title/content/source, plus type and status. */
export function filterKnowledgeItems(items: readonly KnowledgeEntry[], filter: KnowledgeFilter): KnowledgeEntry[] {
  const needle = filter.query.trim().toLowerCase()
  return items.filter((item) => {
    if (filter.kind !== '' && item.kind !== filter.kind) return false
    if (filter.status !== '' && item.status !== filter.status) return false
    return needle === '' || [item.title, item.content, item.source].some((field) => field.toLowerCase().includes(needle))
  })
}

// ---------------------------------------------------------------- list / selection maintenance

/** Replaces the matching entry (same id) in place or appends a new one; never reorders or merges anything else. */
export function upsertKnowledgeEntry(list: KnowledgeList, entry: KnowledgeEntry): KnowledgeList {
  const index = list.items.findIndex((item) => item.id === entry.id)
  const items = list.items.slice()
  if (index >= 0) items[index] = entry
  else items.push(entry)
  return { asOf: list.asOf, items }
}

/** Check/uncheck one entry. Only a selectable entry can be added; a sixth selection is refused (`limited`), never replaces an existing one. */
export function toggleKnowledgeSelection(
  selected: readonly KnowledgeSelection[],
  entry: KnowledgeEntry,
  list: KnowledgeList,
): { selected: KnowledgeSelection[]; limited: boolean } {
  if (selected.some((item) => item.id === entry.id)) return { selected: selected.filter((item) => item.id !== entry.id), limited: false }
  const current = list.items.find((item) => item.id === entry.id)
  if (!current || current.version !== entry.version || !isKnowledgeSelectable(current, list.asOf)) return { selected: selected.slice(), limited: false }
  if (selected.length >= KNOWLEDGE_MAX_SELECTED) return { selected: selected.slice(), limited: true }
  return { selected: [...selected, { id: entry.id, version: entry.version }], limited: false }
}

/** Keeps only selections that still name the exact latest version AND are still selectable; nothing is ever added or refreshed. */
export function pruneKnowledgeSelection(selected: readonly KnowledgeSelection[], list: KnowledgeList | null): KnowledgeSelection[] {
  if (list === null) return []
  return selected.filter((ref) => {
    const entry = list.items.find((item) => item.id === ref.id)
    return entry !== undefined && entry.version === ref.version && isKnowledgeSelectable(entry, list.asOf)
  })
}

/** Refs for the next message: unique, at most KNOWLEDGE_MAX_SELECTED, only exact latest selectable versions of the loaded list. */
export function knowledgeRefsToSend(selected: readonly KnowledgeSelection[], list: KnowledgeList | null): KnowledgeSelection[] {
  const seen = new Set<string>()
  const out: KnowledgeSelection[] = []
  for (const ref of pruneKnowledgeSelection(selected, list)) {
    if (seen.has(ref.id)) continue
    seen.add(ref.id)
    out.push({ id: ref.id, version: ref.version })
  }
  return out.slice(0, KNOWLEDGE_MAX_SELECTED)
}

/** The full records behind the refs (for the pending bubble); order follows the refs. */
export function entriesForRefs(refs: readonly KnowledgeSelection[], list: KnowledgeList | null): KnowledgeEntry[] {
  if (list === null) return []
  const out: KnowledgeEntry[] = []
  for (const ref of refs) {
    const entry = list.items.find((item) => item.id === ref.id && item.version === ref.version)
    if (entry) out.push(entry)
  }
  return out
}

/** After a create/update/confirm/retire the id's earlier selection is stale (new version): drop it, never auto-select the new one. */
export const dropSelectionFor = (selected: readonly KnowledgeSelection[], id: string): KnowledgeSelection[] => selected.filter((item) => item.id !== id)

// ---------------------------------------------------------------- display

/** "Kind · title · v3": the label of a record or snapshot. Text only. */
export const knowledgeLabel = (entry: Pick<KnowledgeEntry, 'kind' | 'title' | 'version'>): string => `${t(knowledgeKindKey(entry.kind))} · ${entry.title} · v${entry.version}`

export const knowledgeKindKey = (kind: KnowledgeKind): MessageKey => `agent.knowledge.kind.${kind}` as MessageKey
export const knowledgeStatusKey = (status: KnowledgeEntry['status']): MessageKey => `agent.knowledge.status.${status}` as MessageKey
export const knowledgeAvailabilityKey = (state: KnowledgeAvailability): MessageKey => `agent.knowledge.avail.${state}` as MessageKey

// ---------------------------------------------------------------- errors

const CODE_KEYS: Record<string, MessageKey> = {
  knowledgeScopeRequired: 'agent.knowledge.err.scopeRequired',
  sessionBusy: 'agent.knowledge.err.sessionBusy',
  knowledgeVersionConflict: 'agent.knowledge.err.versionConflict',
  knowledgeConflict: 'agent.knowledge.err.overlap',
  knowledgeNotFound: 'agent.knowledge.err.notFound',
  knowledgeSelectionInvalid: 'agent.knowledge.err.selectionInvalid',
}

const codeOf = (caught: ApiError): string => caught.code ?? caught.reason ?? ''

/**
 * Failure text inside the knowledge area. `reload` = the user should explicitly reload the list (stale version, conflict, missing
 * record or an UNKNOWN outcome). Nothing is retried automatically. For a mutation, a timeout/network/shape/5xx failure may have
 * written on the server, so it is reported as unconfirmed rather than as a plain failure.
 */
export function describeKnowledgeError(caught: unknown, fallback: MessageKey, mutation = false): { message: string; reload: boolean } {
  if (!(caught instanceof ApiError)) return { message: t(fallback), reload: mutation }
  const unknown = mutation && (caught.kind === 'timeout' || caught.kind === 'network' || caught.kind === 'invalid' || (caught.status !== null && caught.status >= 500))
  if (unknown) return { message: t('agent.knowledge.err.unknownOutcome'), reload: true }
  if (caught.kind === 'unavailable') return { message: caught.detail ? `${t('agent.knowledge.err.unavailable')} ${caught.detail}` : t('agent.knowledge.err.unavailable'), reload: false }
  if (caught.kind === 'timeout') return { message: t('agent.error.timeout'), reload: false }
  if (caught.kind === 'network') return { message: t('agent.error.network'), reload: false }
  if (caught.kind === 'invalid') return { message: t('agent.error.invalid'), reload: false }
  if (caught.kind === 'aborted') return { message: t('agent.error.aborted'), reload: false }
  const key = CODE_KEYS[codeOf(caught)]
  if (key) return { message: t(key), reload: caught.status === 409 || caught.status === 404 }
  if (caught.status === 409) return { message: caught.detail ? `${t('agent.knowledge.err.conflictGeneric')} ${caught.detail}` : t('agent.knowledge.err.conflictGeneric'), reload: true }
  if (caught.status === 404) return { message: t('agent.knowledge.err.notFound'), reload: true }
  if (caught.status === 400) return { message: caught.detail ? `${t('agent.knowledge.err.invalidInput')} ${caught.detail}` : t('agent.knowledge.err.invalidInput'), reload: false }
  return { message: caught.detail ? `${t(fallback)} ${caught.detail}` : t(fallback), reload: false }
}

/**
 * Message-send rejections that come from the selected knowledge (nothing was started). Returns null for every other error so the
 * existing send-error text is unchanged. A stale/inapplicable selection is rejected by the host, never dropped or refreshed.
 */
export function describeKnowledgeSendError(caught: unknown): string | null {
  if (!(caught instanceof ApiError) || caught.kind !== 'http') return null
  const code = codeOf(caught)
  if (code === 'knowledgeSelectionInvalid' || code === 'knowledgeScopeRequired' || code === 'knowledgeNotFound') return t(CODE_KEYS[code]!)
  return null
}

export const isKnowledgeSelectionRejected = (caught: unknown): boolean =>
  caught instanceof ApiError && caught.kind === 'http' && ['knowledgeSelectionInvalid', 'knowledgeScopeRequired', 'knowledgeNotFound'].includes(codeOf(caught))
