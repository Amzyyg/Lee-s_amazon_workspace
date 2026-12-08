import type { AssetCandidate, AssetFrame, DelegateFrame, DelegateRun, ProductCardWrite } from '../../types/agentAssets'
import { parseFiles } from '../../api/agentAssetParsers'
export const emptyCard = (): ProductCardWrite => ({ title: '', body: '', tags: [], targetType: 'general', targetId: '', market: '', source: '', kind: 'fact', window: '' })
/** Editor copy: the additive API §3 fields are copied only when the stored card has them, so a legacy card keeps its exact shape. */
export const cardWrite = (card: ProductCardWrite): ProductCardWrite => ({
  title: card.title, body: card.body, tags: [...card.tags], targetType: card.targetType, targetId: card.targetId, market: card.market, source: card.source, kind: card.kind, window: card.window,
  ...(card.summary !== undefined ? { summary: card.summary } : {}), ...(card.validFrom !== undefined ? { validFrom: card.validFrom } : {}),
  ...(card.validTo !== undefined ? { validTo: card.validTo } : {}), ...(card.reviewAfter !== undefined ? { reviewAfter: card.reviewAfter } : {}),
})
/**
 * Wire body of an edited card. A blank summary is OMITTED (the host then keeps using the legacy prefix rather than an empty hint);
 * empty dates are sent as null (no validity / no review reminder). Nothing here invents a date or a summary.
 */
export function cardPayload(card: ProductCardWrite): ProductCardWrite {
  const { summary, validFrom, validTo, reviewAfter, ...rest } = cardWrite(card)
  const day = (value: string | null | undefined): string | null => (value && value.trim() ? value.trim() : null)
  return { ...rest, ...(summary && summary.trim() ? { summary: summary.trim() } : {}), validFrom: day(validFrom), validTo: day(validTo), reviewAfter: day(reviewAfter) }
}
/** Local, display-only check of the card form (the host stays authoritative). */
export function cardIssues(card: ProductCardWrite): string[] {
  const out: string[] = [], from = card.validFrom?.trim() || null, to = card.validTo?.trim() || null
  if ((card.summary ?? '').trim().length > 500) out.push('摘要最多 500 字符。')
  if ((from === null) !== (to === null)) out.push('有效期需要同时填写开始和结束日期，或都留空。')
  if (from && to && from > to) out.push('有效期开始日期不能晚于结束日期。')
  return out
}
export function applyFileCandidate(files: Record<string, string>, candidate: Extract<AssetCandidate, { kind: 'skill' }>): Record<string, string> {
  const next = { ...files, ...candidate.files }; for (const path of candidate.remove) delete next[path]
  const checked = parseFiles(next); if (!checked['SKILL.md']?.trim()) throw new Error('SKILL.md is required')
  return checked
}
/** A follow-up patch changes the working candidate, not the original saved draft; null keeps it intact. */
export function mergeAssetCandidate(previous: AssetCandidate | null, next: AssetCandidate | null): AssetCandidate | null {
  if (!next) return previous
  if (next.kind !== 'skill' || previous?.kind !== 'skill') return next
  const files = { ...previous.files, ...next.files }, remove = new Set([...previous.remove, ...next.remove])
  for (const path of next.remove) delete files[path]
  for (const path of Object.keys(next.files)) remove.delete(path)
  return { kind: 'skill', files, remove: [...remove] }
}
export interface AssetLiveState { taskId: string | null; activities: AssetFrame[]; children: Record<string, DelegateRun>; tools: Record<string, string> }
export const emptyAssetLive = (): AssetLiveState => ({ taskId: null, activities: [], children: {}, tools: {} })
export function applyAssetFrame(state: AssetLiveState, frame: AssetFrame | DelegateFrame): AssetLiveState {
  if (frame.type === 'asset') return { ...state, taskId: frame.taskId, activities: [...state.activities, frame] }
  if ('run' in frame) return { ...state, taskId: frame.taskId, children: { ...state.children, [frame.run.id]: frame.run } }
  const run = state.children[frame.runId]; if (!run) throw new Error('Child frame received before start')
  if (frame.phase === 'tool') return { ...state, tools: { ...state.tools, [frame.runId]: frame.state === 'start' ? frame.name : '' } }
  return { ...state, children: { ...state.children, [frame.runId]: { ...run, text: frame.phase === 'replace' ? frame.text : run.text + frame.text } } }
}
export function downloadAsset(name: string, content: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' })), a = document.createElement('a')
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 0)
}
