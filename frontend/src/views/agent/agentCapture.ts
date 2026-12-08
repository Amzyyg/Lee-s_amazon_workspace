// User-invoked "save as Skill / card / memory" from selected chat messages (Skill-centric API §5). Pure helpers only: nothing here
// fetches, generates or saves. Selection is explicit and bounded (max 6 messages of ONE session); excerpts are bounded copies the
// user reviews in the editor before ONE confirmed draft save. Never publishes, enables or learns anything.
import type { LibraryWrite, Message } from '../../types/agent'
import type { ProductCardWrite, SkillWrite } from '../../types/agentAssets'
import type { DraftPayload } from '../../api/agentAssets'
import { emptyCard } from './agentAssets'
import { SKILL_ID, skillTemplate } from './agentSkillPackage'
import { SKILL_DIRECTORIES } from '../../types/agentAssets'

export const CAPTURE_MAX = 6
export const CAPTURE_EXCERPT_CHARS = 1200
export type CaptureTarget = 'skill' | 'card' | 'memory'
export const CAPTURE_EXCERPT_PATH = 'references/conversation-excerpt.md'

/** Adds/removes one message id; refuses (limited) beyond CAPTURE_MAX without dropping earlier choices. Order = selection order. */
export function toggleCapture(selected: readonly string[], id: string): { selected: string[]; limited: boolean } {
  if (selected.includes(id)) return { selected: selected.filter((item) => item !== id), limited: false }
  if (selected.length >= CAPTURE_MAX) return { selected: [...selected], limited: true }
  return { selected: [...selected, id], limited: false }
}

/** Selected messages in TRANSCRIPT order (not click order); ids that are not in this transcript are ignored. */
export function capturedMessages(messages: readonly Message[], ids: readonly string[]): Message[] {
  const wanted = new Set(ids)
  return messages.filter((message) => wanted.has(message.id))
}

/** Bounded Markdown excerpt of the chosen messages: each text cut to `limit` characters with a visible truncation marker. */
export function captureExcerpt(messages: readonly Pick<Message, 'role' | 'text'>[], limit = CAPTURE_EXCERPT_CHARS): string {
  return messages.map((message) => {
    const text = message.text.trim()
    const cut = text.length > limit ? `${text.slice(0, limit)}…（已截断，原文 ${text.length} 字）` : text
    return `**${message.role === 'user' ? '用户' : '助手'}：**\n\n${cut || '（无文本）'}`
  }).join('\n\n---\n\n')
}

export interface CaptureSkillForm { id: string; title: string; source: string; files: Record<string, string> }
export interface CaptureMemoryForm { title: string; summary: string; content: string; source: string; purpose: 'preference' | 'goal'; validFrom: string; validTo: string; scopeMode: 'workspace' | 'business' }

/** Schema 2 template plus the excerpt as a reference file (the user moves what is useful into SKILL.md; nothing is auto-written there). */
export function captureSkillForm(title: string, excerpt: string): CaptureSkillForm {
  return { id: '', title, source: '对话沉淀', files: { ...skillTemplate(title), [CAPTURE_EXCERPT_PATH]: `# 对话摘录\n\n${excerpt}\n` } }
}
export function captureCardForm(title: string, excerpt: string): ProductCardWrite {
  return { ...emptyCard(), title, body: excerpt, source: '对话沉淀' }
}
export function captureMemoryForm(title: string, excerpt: string): CaptureMemoryForm {
  return { title, summary: '', content: excerpt.slice(0, 8000), source: '对话沉淀', purpose: 'preference', validFrom: '', validTo: '', scopeMode: 'workspace' }
}

/** Local checks only (the host stays authoritative). */
export function captureIssues(target: CaptureTarget, form: CaptureSkillForm | ProductCardWrite | CaptureMemoryForm): string[] {
  const out: string[] = []
  if (target === 'skill') {
    const skill = form as CaptureSkillForm
    if (!SKILL_ID.test(skill.id)) out.push('Skill ID 只能用小写字母、数字和连字符（1–80 位，以字母或数字开头）。')
    if (!skill.title.trim()) out.push('请填写 Skill 名称。')
    if (!skill.source.trim()) out.push('请填写来源。')
    if (!(skill.files['SKILL.md'] ?? '').trim()) out.push('SKILL.md 不能为空。')
  } else if (target === 'card') {
    const card = form as ProductCardWrite
    if (!card.title.trim()) out.push('请填写卡片标题。')
    if (!card.body.trim()) out.push('请填写卡片正文。')
    if (!card.source.trim()) out.push('请填写来源。')
    if (card.targetType !== 'general' && !card.targetId.trim()) out.push('非通用卡片需要填写对象 ID。')
  } else {
    const memory = form as CaptureMemoryForm
    if (!memory.title.trim()) out.push('请填写记忆标题。')
    if (!memory.content.trim()) out.push('请填写记忆内容。')
    if (memory.content.trim().length > 8000) out.push('记忆内容最多 8000 字。')
    if (!memory.source.trim()) out.push('请填写来源。')
    const from = memory.validFrom.trim(), to = memory.validTo.trim()
    if ((from === '') !== (to === '')) out.push('有效期需要同时填写开始和结束日期，或都留空。')
    else if (from && from > to) out.push('有效期开始日期不能晚于结束日期。')
    if (memory.purpose === 'goal' && (!from || !to)) out.push('目标类长期记忆必须填写有效期。')
  }
  return out
}

/** The exact /assets/drafts payload of a reviewed form. Skill: schema 2 + fixed directories + `conversation` provenance. */
export function capturePayload(target: CaptureTarget, form: CaptureSkillForm | ProductCardWrite | CaptureMemoryForm, origin: { sessionId: string; messageIds: string[]; taskIds: string[]; modelId?: string }, cardPayload: (card: ProductCardWrite) => ProductCardWrite): DraftPayload {
  if (target === 'skill') {
    const skill = form as CaptureSkillForm
    const payload: SkillWrite & { schemaVersion: 2 } = {
      id: skill.id, title: skill.title.trim(), source: skill.source.trim(), files: { ...skill.files }, schemaVersion: 2, directories: [...SKILL_DIRECTORIES],
      provenance: { kind: 'conversation', sessionId: origin.sessionId, messageIds: [...origin.messageIds], ...(origin.taskIds.length ? { taskIds: [...origin.taskIds] } : {}), ...(origin.modelId ? { modelId: origin.modelId } : {}) },
    }
    return { target, payload }
  }
  if (target === 'card') return { target, payload: cardPayload(form as ProductCardWrite) }
  const memory = form as CaptureMemoryForm
  const from = memory.validFrom.trim(), to = memory.validTo.trim()
  const write: LibraryWrite = { title: memory.title.trim(), summary: memory.summary.trim(), content: memory.content.trim(), source: memory.source.trim(), purpose: memory.purpose, validFrom: from || null, validTo: to || null }
  return { target: 'memory', payload: { ...write, scopeMode: memory.scopeMode, ...(memory.scopeMode === 'business' ? { sessionId: origin.sessionId } : {}) } }
}
