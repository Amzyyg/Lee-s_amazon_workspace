// M4 display helpers for read-only advertising advice (docs/agent/M4-CONTRACT.md). Pure: no request, no DOM, no acceptance logic.
// The browser NEVER parses or accepts the model's reserved `agent-advice` block: the host decides, and only the done/GET
// `message.advice` is authoritative. The only thing done here with that block is hiding it from the STREAMING Markdown view.
import type { MessageKey } from '../../i18n'
import type { AdviceIdentity, AdviceKind, AdviceLabels, AdviceLevel } from '../../types/agent'

export const ADVICE_FENCE_LANG = 'agent-advice'
/** Analysis methods: the second reserved language. Streaming text hides it exactly like the advice block (see agentAnalysis.ts). */
export const ANALYSIS_FENCE_LANG = 'agent-analysis'
/** Every reserved host-metadata fence that must never be shown while a reply is still streaming. */
export const RESERVED_FENCE_LANGS: readonly string[] = [ADVICE_FENCE_LANG, ANALYSIS_FENCE_LANG]

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/

interface OpenFence {
  char: string
  length: number
  /** The reserved language this fence opens, or null for an ordinary code fence. */
  reserved: string | null
}

function openFence(line: string, langs: readonly string[]): OpenFence | null {
  const m = FENCE.exec(line)
  if (!m) return null
  const marker = m[1]!
  const info = (m[2] ?? '').trim()
  if (marker[0] === '`' && info.includes('`')) return null // inline code such as ```a```, not a fence
  const first = info.split(/\s+/)[0] ?? ''
  return { char: marker[0]!, length: marker.length, reserved: langs.includes(first) ? first : null }
}

function closesFence(line: string, fence: OpenFence): boolean {
  const m = new RegExp(`^ {0,3}(${fence.char === '`' ? '`' : '~'}{${fence.length},})[ \\t]*$`).exec(line)
  return m !== null
}

/** A last, still-arriving fence line such as "```agent-adv": a non-empty strict prefix of a reserved language. Returns every language it may become. */
function partialOpeners(line: string, langs: readonly string[]): string[] {
  const m = FENCE.exec(line)
  if (!m) return []
  const info = (m[2] ?? '').trim()
  if (info.length === 0) return []
  return langs.filter((lang) => info.length < lang.length && lang.startsWith(info))
}

/**
 * Removes every fenced block of the given reserved languages (including an unfinished tail and a half-typed opener on the last line)
 * from STREAMING reply text and reports WHICH languages were hidden. Ordinary text and ordinary code blocks are kept untouched; a
 * reserved example INSIDE another fence is ordinary code and stays. Display only: the final message is never passed through this.
 */
export function stripReservedBlocks(source: string, langs: readonly string[]): { text: string; hidden: ReadonlySet<string> } {
  const hidden = new Set<string>()
  if (!source.includes('`') && !source.includes('~')) return { text: source, hidden }
  const lines = source.split('\n')
  const kept: string[] = []
  let fence: OpenFence | null = null
  lines.forEach((line, index) => {
    if (fence) {
      if (closesFence(line, fence)) {
        const wasReserved = fence.reserved !== null
        fence = null
        if (wasReserved) return
        kept.push(line)
        return
      }
      if (fence.reserved === null) kept.push(line)
      return
    }
    if (index === lines.length - 1) {
      const partial = partialOpeners(line, langs)
      if (partial.length > 0) {
        for (const lang of partial) hidden.add(lang)
        return
      }
    }
    const opened = openFence(line, langs)
    if (opened) {
      fence = opened
      if (opened.reserved !== null) hidden.add(opened.reserved)
      else kept.push(line)
      return
    }
    kept.push(line)
  })
  if (hidden.size === 0) return { text: source, hidden }
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, ''), hidden }
}

/**
 * Streaming display text: removes the reserved `agent-advice` AND `agent-analysis` blocks. `hidden` is true when an ADVICE block was
 * hidden (it drives the "organizing advice" notice); the analysis notice is derived in agentAnalysis.ts from the same core.
 */
export function stripAdviceBlock(source: string): { text: string; hidden: boolean } {
  const result = stripReservedBlocks(source, RESERVED_FENCE_LANGS)
  if (result.hidden.size === 0) return { text: source, hidden: false }
  return { text: result.text, hidden: result.hidden.has(ADVICE_FENCE_LANG) }
}

// ---------------------------------------------------------------- card presentation

export const adviceKindKey = (kind: AdviceKind): MessageKey => `agent.advice.kind.${kind}` as MessageKey
export const adviceLevelKey = (level: AdviceLevel): MessageKey => `agent.advice.level.${level}` as MessageKey

/** Real object labels from the host-copied evidence labels, outermost first. Never derived from the model block. */
export function adviceObjectLabels(labels: AdviceLabels, identity: Pick<AdviceIdentity, 'level' | 'searchTerm'>): string[] {
  const out: string[] = []
  const push = (value: string | null): void => {
    if (value !== null && value.trim() !== '') out.push(value)
  }
  push(labels.campaignName)
  if (identity.level !== 'campaign') push(labels.adGroupName)
  if (identity.level === 'target' || identity.level === 'searchTerm') {
    const target = labels.targetText
    out.push(...(target !== null && target.trim() !== '' ? [labels.matchType ? `${target} (${labels.matchType})` : target] : []))
  }
  if (identity.level === 'searchTerm') push(labels.searchTerm ?? identity.searchTerm)
  return out
}

export interface IdentityRow {
  key: MessageKey
  value: string | null
}

/** Every identity field, in a stable order. null = not provided (shown as such, never as 0 or empty). */
export function adviceIdentityRows(identity: AdviceIdentity): IdentityRow[] {
  return [
    { key: 'agent.advice.f.level', value: identity.level },
    { key: 'agent.advice.f.key', value: identity.key },
    { key: 'agent.advice.f.adType', value: identity.adType },
    { key: 'agent.advice.f.account', value: identity.sourceAccount },
    { key: 'agent.advice.f.market', value: identity.marketId },
    { key: 'agent.advice.f.campaignId', value: identity.campaignId },
    { key: 'agent.advice.f.adGroupId', value: identity.adGroupId },
    { key: 'agent.advice.f.targetFamily', value: identity.targetFamily },
    { key: 'agent.advice.f.targetId', value: identity.targetId },
    { key: 'agent.advice.f.keywordId', value: identity.keywordId },
    { key: 'agent.advice.f.searchTerm', value: identity.searchTerm },
    { key: 'agent.advice.f.normalizedSearchTerm', value: identity.normalizedSearchTerm },
    { key: 'agent.advice.f.reportKind', value: identity.reportKind },
    { key: 'agent.advice.f.currency', value: identity.currency },
  ]
}

export function formatAdviceTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}
