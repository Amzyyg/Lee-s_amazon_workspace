import type { EvidenceRef, Message } from '../../types/agent'

/** Only references actually linked to this reply and present in the current session are shown. */
export function replyEvidence(message: Message, references: readonly EvidenceRef[]): EvidenceRef[] {
  const ids = new Set(message.basis?.evidenceIds ?? [])
  for (const node of message.analysisGraph?.nodes ?? []) for (const id of node.evidenceIds) ids.add(id)
  for (const reference of references) if (message.text.includes(reference.id)) ids.add(reference.id)
  return references.filter(reference => ids.has(reference.id))
}

/** Collapse only an identifiable leading technical parenthesis; retain it for explicit inspection. */
export function replyPresentation(text: string, references: readonly EvidenceRef[]): { body: string; technical: string | null } {
  const match = /^(\s*(?:#{1,6}\s*)?(?:\*\*)?已核实事实(?:\*\*)?\s*)[（(]([^（）()\n]{1,2000})[）)]/.exec(text)
  if (!match || !references.some(reference => match[2]!.includes(reference.id))) return { body: text, technical: null }
  return { body: match[1]! + text.slice(match[0].length), technical: match[2]! }
}
