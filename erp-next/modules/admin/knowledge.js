// Manually maintained 经营目标与约束 (knowledge) helpers of the Agent page. Pure functions only: nothing here fetches,
// touches a model or a tool, or selects anything automatically. A record belongs to the EXACT identity
// (sourceAccount, marketId, asin, displayCurrency) of the conversation's business scope; endDate is not identity but the
// investigation cutoff the inclusive validity interval is judged against (never today's date).
import { HttpError } from './api.js'

export const knowledgeKinds = ['goal', 'constraint']
export const knowledgeStatuses = ['draft', 'confirmed', 'retired']
export const knowledgeMaxSelected = 5
export const knowledgeLimits = { title: 100, content: 2000, source: 300 }
export const knowledgeKindLabels = { goal: '目标', constraint: '约束' }
export const knowledgeStatusLabels = { draft: '草稿', confirmed: '已确认', retired: '已退役' }
export const knowledgeAvailabilityLabels = {
  selectable: '截止日适用',
  draft: '不可选：需先确认',
  retired: '不可选：已退役',
  notYetValid: '不可选：有效期晚于截止日',
  expired: '不可选：有效期早于截止日',
}

export const emptyKnowledgeDraft = () => ({ kind: 'goal', title: '', content: '', source: '', validFrom: '', validTo: '' })
/** Editing copies the CURRENT version into the form; saving then writes the next version against that exact version. */
export const draftFromEntry = (entry) => ({
  kind: entry.kind, title: entry.title, content: entry.content, source: entry.source, validFrom: entry.validFrom, validTo: entry.validTo,
})

export function isRealDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Builds the trimmed write body only from complete, in-limit, real-date input; the scope is never part of it. */
export function validateKnowledgeDraft(draft) {
  const issues = []
  const title = draft.title.trim()
  const content = draft.content.trim()
  const source = draft.source.trim()
  if (!knowledgeKinds.includes(draft.kind)) issues.push('知识类型只能是目标或约束。')
  if (title === '' || title.length > knowledgeLimits.title) issues.push(`标题需为 1–${knowledgeLimits.title} 个字符。`)
  if (content === '' || content.length > knowledgeLimits.content) issues.push(`内容需为 1–${knowledgeLimits.content} 个字符。`)
  if (source === '' || source.length > knowledgeLimits.source) issues.push(`来源说明需为 1–${knowledgeLimits.source} 个字符。`)
  const fromOk = isRealDate(draft.validFrom)
  const toOk = isRealDate(draft.validTo)
  if (!fromOk) issues.push('请输入真实有效的起始日期。')
  if (!toOk) issues.push('请输入真实有效的结束日期。')
  if (fromOk && toOk && draft.validFrom > draft.validTo) issues.push('起始日不能晚于结束日。')
  if (issues.length > 0) return { write: null, issues }
  return { write: { kind: draft.kind, title, content, source, validFrom: draft.validFrom, validTo: draft.validTo }, issues }
}

// ---------------------------------------------------------------- identity / applicability

/** The knowledge identity of a business scope; null (ordinary conversation) means knowledge is not available at all. */
export const knowledgeScopeOf = (scope) => scope === null || scope === undefined ? null
  : { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin, displayCurrency: scope.displayCurrency }
export const sameKnowledgeScope = (a, b) => a.sourceAccount === b.sourceAccount && a.marketId === b.marketId && a.asin === b.asin && a.displayCurrency === b.displayCurrency
/** Identity plus cutoff: a loaded list is valid only for exactly this key. */
export const knowledgeContextKey = (scope) => scope === null || scope === undefined ? null
  : JSON.stringify([scope.sourceAccount, scope.marketId, scope.asin, scope.displayCurrency, scope.endDate])
/** Selectable iff confirmed and validFrom <= asOf <= validTo (inclusive; ISO dates compare lexically). */
export const isKnowledgeSelectable = (entry, asOf) => entry.status === 'confirmed' && entry.validFrom <= asOf && asOf <= entry.validTo

export function knowledgeAvailability(entry, asOf) {
  if (entry.status === 'draft') return 'draft'
  if (entry.status === 'retired') return 'retired'
  if (asOf < entry.validFrom) return 'notYetValid'
  if (asOf > entry.validTo) return 'expired'
  return 'selectable'
}

/** Every item must belong to the exact bound identity and the cutoff must equal the scope's endDate; else a protocol error. */
export function knowledgeListMatchesScope(list, scope) {
  const identity = knowledgeScopeOf(scope)
  if (identity === null) return false
  return list.asOf === scope.endDate && list.items.every((item) => sameKnowledgeScope(item.scope, identity))
}
export const entryMatchesScope = (entry, scope) => knowledgeScopeOf(scope) !== null && sameKnowledgeScope(entry.scope, knowledgeScopeOf(scope))

// ---------------------------------------------------------------- list / selection maintenance

/** Replaces the matching entry (same id) in place or appends it; never reorders or merges anything else. */
export function upsertKnowledgeEntry(list, entry) {
  const items = list.items.slice()
  const index = items.findIndex((item) => item.id === entry.id)
  if (index >= 0) items[index] = entry
  else items.push(entry)
  return { asOf: list.asOf, items }
}

/** Check/uncheck one entry. Only a selectable entry can be added; a sixth selection is refused, never swaps out another. */
export function toggleKnowledgeSelection(selected, entry, list) {
  if (selected.some((item) => item.id === entry.id)) return { selected: selected.filter((item) => item.id !== entry.id), limited: false }
  const current = list.items.find((item) => item.id === entry.id)
  if (!current || current.version !== entry.version || !isKnowledgeSelectable(current, list.asOf)) return { selected: selected.slice(), limited: false }
  if (selected.length >= knowledgeMaxSelected) return { selected: selected.slice(), limited: true }
  return { selected: [...selected, { id: entry.id, version: entry.version }], limited: false }
}

/** Keeps only selections naming the exact latest version AND still selectable; nothing is added or refreshed. */
export function pruneKnowledgeSelection(selected, list) {
  if (list === null) return []
  return selected.filter((ref) => {
    const entry = list.items.find((item) => item.id === ref.id)
    return entry !== undefined && entry.version === ref.version && isKnowledgeSelectable(entry, list.asOf)
  })
}

/** Refs for the next message: unique, at most 5, only exact latest selectable versions of the loaded list. */
export function knowledgeRefsToSend(selected, list) {
  const seen = new Set()
  const out = []
  for (const ref of pruneKnowledgeSelection(selected, list)) {
    if (seen.has(ref.id)) continue
    seen.add(ref.id)
    out.push({ id: ref.id, version: ref.version })
  }
  return out.slice(0, knowledgeMaxSelected)
}

/** The full records behind the refs (pending bubble); order follows the refs. */
export function entriesForRefs(refs, list) {
  if (list === null) return []
  const out = []
  for (const ref of refs) {
    const entry = list.items.find((item) => item.id === ref.id && item.version === ref.version)
    if (entry) out.push(entry)
  }
  return out
}

/** After a create/edit/confirm/retire the id's earlier selection is stale (new version): drop it, never auto-select. */
export const dropSelectionFor = (selected, id) => selected.filter((item) => item.id !== id)

export const knowledgeLabel = (entry) => `${knowledgeKindLabels[entry.kind] || entry.kind} · ${entry.title} · v${entry.version}`

// ---------------------------------------------------------------- errors

const codeMessages = {
  knowledgeScopeRequired: '经营目标与约束需要已绑定业务范围的会话。请先在新会话中绑定业务范围。',
  sessionBusy: '会话正在运行或导入中，请等待结束后重新加载再试。',
  knowledgeVersionConflict: '条目已变化（版本过期），未覆盖任何内容。请重新加载列表，如仍需要再重新操作。',
  knowledgeConflict: '同一范围内已有同类型、标题完全相同且日期重叠的已确认条目。请修改日期或标题，或先退役另一条。仅检测完全相同的标题，不会对措辞不同的条目做语义冲突判断。',
  knowledgeStateConflict: '条目状态已变化（只有草稿可确认、已退役不再退役），请重新加载列表。',
  knowledgeLimit: '知识库最多保存 200 条知识，本次未新增。',
  knowledgeNotFound: '此范围内找不到该条目，请重新加载列表。',
  knowledgeSelectionInvalid: '发送被拒绝，未开始：所选条目已被修改、已退役、未确认或在截止日不适用。请重新加载列表后再选择。',
}

/**
 * Failure text inside the knowledge area. `reload` = the user should explicitly reload the list (stale version, conflict,
 * missing record or an UNKNOWN outcome); nothing is retried automatically. A mutation that failed without a readable
 * response (timeout / network / unparseable / 5xx) may have been written, so it is reported as unconfirmed.
 */
export function describeKnowledgeError(caught, fallback, mutation = false) {
  const http = caught instanceof HttpError
  if (mutation && (!http || caught.timedOut || caught.status === null || caught.status >= 500)) {
    return { message: '结果未确认（请求失败或被中断，服务端可能已保存）。请重新加载列表核对；不会自动重试。', reload: true }
  }
  if (!http) return { message: caught instanceof Error && caught.message ? caught.message : fallback, reload: mutation }
  if (caught.timedOut) return { message: '请求超时：结果未知，请重新加载列表核对。', reload: true }
  if (caught.aborted) return { message: '请求已取消。', reload: false }
  if (caught.status === null) return { message: `网络错误：${caught.message}`, reload: true }
  const code = caught.code || caught.reason
  if (code && codeMessages[code]) return { message: codeMessages[code], reload: caught.status === 409 || caught.status === 404 }
  if (caught.status === 409) return { message: caught.detail ? `请求与当前状态冲突：${caught.detail}` : '请求与当前状态冲突，请重新加载列表。', reload: true }
  if (caught.status === 404) return { message: codeMessages.knowledgeNotFound, reload: true }
  if (caught.status === 400) return { message: caught.detail ? `服务拒绝了该输入：${caught.detail}` : '服务拒绝了该输入。', reload: false }
  return { message: caught.detail ? `${fallback}：${caught.detail}` : fallback, reload: false }
}

/** Send rejections that come from the selected knowledge (nothing was started); null for every other error. */
export function describeKnowledgeSendError(caught) {
  if (!(caught instanceof HttpError)) return null
  const code = caught.code || caught.reason
  if (code === 'knowledgeSelectionInvalid' || code === 'knowledgeScopeRequired' || code === 'knowledgeNotFound' || code === 'knowledgeVersionConflict') {
    return codeMessages[code]
  }
  return null
}
