// Analysis method authoring: pure helpers (no request, no DOM, no timers). The editable draft, the manual graph edits, the validation that mirrors the
// service's rules (the SERVICE stays the authority) and the before/after comparison all work on ONE shape - the contract's Candidate - so the flowchart,
// the mind map, the editor forms and the AI comparison can never disagree about nodes, parents or cross-links.
import type { MessageKey } from '../../i18n'
import type { AnalysisCatalogNode, AnalysisEdge, AnalysisGraphNode, LayoutSide, MethodAuthoringMessage, MethodCandidate } from '../../types/agent'

export const METHOD_LIMITS = {
  title: 100,
  description: 1000,
  instructions: 12000,
  nodes: 64,
  edges: 128,
  nodeId: 100,
  nodeTitle: 140,
  nodeQuestion: 2000,
  edgeLabel: 200,
  /** Serialized candidate size bound of the authoring request (128 KiB). */
  candidateBytes: 128 * 1024,
  authoringMessages: 12,
  authoringMessageChars: 6000,
  authoringTotalChars: 24000,
} as const

export interface MethodIssue {
  key: MessageKey
  params?: Record<string, string | number>
}

// ---------------------------------------------------------------- shape helpers

export const cloneCandidate = (c: MethodCandidate): MethodCandidate => ({
  title: c.title,
  description: c.description,
  instructions: c.instructions,
  // `layoutSide` is optional presentation metadata: carried through only when set, so a legacy node round-trips byte-for-byte.
  nodes: c.nodes.map((node) => ({ id: node.id, parentId: node.parentId, title: node.title, question: node.question, ...(node.layoutSide ? { layoutSide: node.layoutSide } : {}) })),
  edges: c.edges.map((edge) => ({ from: edge.from, to: edge.to, label: edge.label })),
})

/** The editable content of any saved definition / catalog entry / AI candidate (id, version, origin and timestamps are not part of it). */
export const candidateOf = (source: { title: string; description: string; instructions?: string; nodes: readonly AnalysisCatalogNode[]; edges: readonly AnalysisEdge[] }): MethodCandidate =>
  cloneCandidate({ title: source.title, description: source.description, instructions: source.instructions ?? '', nodes: [...source.nodes], edges: [...source.edges] })

/** A new method starts with one empty root node (the user names it); nothing is invented. */
export const blankCandidate = (): MethodCandidate => ({ title: '', description: '', instructions: '', nodes: [{ id: 'root', parentId: null, title: '', question: '' }], edges: [] })

/** The "before" side of a comparison for a method that does not exist yet. */
export const emptyCandidate = (): MethodCandidate => ({ title: '', description: '', instructions: '', nodes: [], edges: [] })

export const edgeKey = (edge: { from: string; to: string }): string => `${edge.from}>${edge.to}`

export function nextNodeId(nodes: readonly { id: string }[]): string {
  const used = new Set(nodes.map((node) => node.id))
  for (let i = nodes.length + 1; ; i += 1) if (!used.has(`n${i}`)) return `n${i}`
}

export function descendantsOf(nodes: readonly { id: string; parentId: string | null }[], id: string): Set<string> {
  const found = new Set<string>()
  const queue = [id]
  while (queue.length > 0) {
    const current = queue.pop()!
    for (const node of nodes) if (node.parentId === current && !found.has(node.id) && node.id !== id) { found.add(node.id); queue.push(node.id) }
  }
  return found
}

// ---------------------------------------------------------------- validation (mirrors the contract's limits; the service re-validates)

export function validateCandidate(c: MethodCandidate): MethodIssue[] {
  const issues: MethodIssue[] = []
  const push = (key: MessageKey, params?: MethodIssue['params']): void => { issues.push({ key, params }) }
  if (c.title.trim() === '') push('agent.methods.issue.title')
  else if (c.title.length > METHOD_LIMITS.title) push('agent.methods.issue.titleLong', { max: METHOD_LIMITS.title })
  if (c.description.length > METHOD_LIMITS.description) push('agent.methods.issue.descriptionLong', { max: METHOD_LIMITS.description })
  if (c.instructions.length > METHOD_LIMITS.instructions) push('agent.methods.issue.instructionsLong', { max: METHOD_LIMITS.instructions })
  if (c.nodes.length < 1) push('agent.methods.issue.noNodes')
  if (c.nodes.length > METHOD_LIMITS.nodes) push('agent.methods.issue.tooManyNodes', { max: METHOD_LIMITS.nodes })
  const ids = new Set<string>()
  const duplicated = new Set<string>()
  for (const node of c.nodes) (ids.has(node.id) ? duplicated : ids).add(node.id)
  for (const id of duplicated) push('agent.methods.issue.duplicateId', { id })
  for (const node of c.nodes) {
    const name = node.title.trim() || node.id
    if (node.id.trim() === '' || node.id.length > METHOD_LIMITS.nodeId) push('agent.methods.issue.nodeId', { node: name })
    if (node.title.trim() === '') push('agent.methods.issue.nodeTitle', { node: name })
    else if (node.title.length > METHOD_LIMITS.nodeTitle) push('agent.methods.issue.nodeTitleLong', { node: name, max: METHOD_LIMITS.nodeTitle })
    if (node.question.trim() === '') push('agent.methods.issue.nodeQuestion', { node: name })
    else if (node.question.length > METHOD_LIMITS.nodeQuestion) push('agent.methods.issue.nodeQuestionLong', { node: name, max: METHOD_LIMITS.nodeQuestion })
    if (node.layoutSide !== undefined && (node.layoutSide as string) !== 'left' && (node.layoutSide as string) !== 'right') push('agent.methods.issue.layoutSide', { node: name })
    if (node.parentId !== null && node.parentId === node.id) push('agent.methods.issue.selfParent', { node: name })
    else if (node.parentId !== null && !ids.has(node.parentId)) push('agent.methods.issue.missingParent', { node: name })
  }
  const roots = c.nodes.filter((node) => node.parentId === null)
  if (c.nodes.length > 0 && roots.length !== 1) push('agent.methods.issue.rootCount', { n: roots.length })
  if (roots.length === 1) {
    const reached = new Set<string>([roots[0]!.id, ...descendantsOf(c.nodes, roots[0]!.id)])
    const lost = c.nodes.filter((node) => !reached.has(node.id)).length
    if (lost > 0) push('agent.methods.issue.disconnected', { n: lost })
  }
  if (c.edges.length > METHOD_LIMITS.edges) push('agent.methods.issue.tooManyEdges', { max: METHOD_LIMITS.edges })
  const branches = new Set(c.nodes.filter((node) => node.parentId !== null).map((node) => `${node.parentId}>${node.id}`))
  const seen = new Set<string>()
  for (const edge of c.edges) {
    const key = edgeKey(edge)
    if (!ids.has(edge.from) || !ids.has(edge.to)) push('agent.methods.issue.edgeEndpoint', { edge: key })
    else if (edge.from === edge.to) push('agent.methods.issue.edgeSelf', { edge: key })
    else if (seen.has(key)) push('agent.methods.issue.edgeDuplicate', { edge: key })
    else if (branches.has(key)) push('agent.methods.issue.edgeBranch', { edge: key })
    if (edge.label.length > METHOD_LIMITS.edgeLabel) push('agent.methods.issue.edgeLabelLong', { edge: key, max: METHOD_LIMITS.edgeLabel })
    seen.add(key)
  }
  if (new TextEncoder().encode(JSON.stringify(c)).length > METHOD_LIMITS.candidateBytes) push('agent.methods.issue.tooLarge')
  return issues
}

// ---------------------------------------------------------------- graph edits (immutable; a refusal is explicit, nothing is silently removed)

export type EditResult<R extends string> = { ok: true; candidate: MethodCandidate; id?: string } | { ok: false; reason: R }

export function addChildNode(c: MethodCandidate, parentId: string): EditResult<'limit' | 'missing'> {
  if (!c.nodes.some((node) => node.id === parentId)) return { ok: false, reason: 'missing' }
  if (c.nodes.length >= METHOD_LIMITS.nodes) return { ok: false, reason: 'limit' }
  const next = cloneCandidate(c)
  const id = nextNodeId(next.nodes)
  next.nodes.push({ id, parentId, title: '', question: '' })
  return { ok: true, candidate: next, id }
}

/** `layoutSide: null` clears the explicit side (the node then inherits / follows the balanced layout again). */
export function updateNode(c: MethodCandidate, id: string, patch: { title?: string; question?: string; layoutSide?: LayoutSide | null }): MethodCandidate {
  const next = cloneCandidate(c)
  const node = next.nodes.find((item) => item.id === id)
  if (node) {
    const { layoutSide, ...rest } = patch
    Object.assign(node, rest)
    if (layoutSide === null) delete node.layoutSide
    else if (layoutSide !== undefined) node.layoutSide = layoutSide
  }
  return next
}

/** Re-parenting never creates a cycle and never turns a branch into a second root; the root keeps no parent. */
export function setNodeParent(c: MethodCandidate, id: string, parentId: string): EditResult<'missing' | 'root' | 'self' | 'cycle'> {
  const node = c.nodes.find((item) => item.id === id)
  if (!node || !c.nodes.some((item) => item.id === parentId)) return { ok: false, reason: 'missing' }
  if (node.parentId === null) return { ok: false, reason: 'root' }
  if (parentId === id) return { ok: false, reason: 'self' }
  if (descendantsOf(c.nodes, id).has(parentId)) return { ok: false, reason: 'cycle' }
  const next = cloneCandidate(c)
  next.nodes.find((item) => item.id === id)!.parentId = parentId
  return { ok: true, candidate: next }
}

/** Only a leaf without cross-links can be removed: descendants and links are never deleted silently. */
export function removeNode(c: MethodCandidate, id: string): EditResult<'last' | 'hasChildren' | 'hasEdges' | 'missing'> {
  if (!c.nodes.some((node) => node.id === id)) return { ok: false, reason: 'missing' }
  if (c.nodes.length <= 1) return { ok: false, reason: 'last' }
  if (c.nodes.some((node) => node.parentId === id)) return { ok: false, reason: 'hasChildren' }
  if (c.edges.some((edge) => edge.from === id || edge.to === id)) return { ok: false, reason: 'hasEdges' }
  const next = cloneCandidate(c)
  next.nodes = next.nodes.filter((node) => node.id !== id)
  return { ok: true, candidate: next }
}

export function addEdge(c: MethodCandidate, from: string, to: string, label: string): EditResult<'missing' | 'self' | 'duplicate' | 'branch' | 'limit'> {
  if (!c.nodes.some((node) => node.id === from) || !c.nodes.some((node) => node.id === to)) return { ok: false, reason: 'missing' }
  if (from === to) return { ok: false, reason: 'self' }
  if (c.edges.some((edge) => edge.from === from && edge.to === to)) return { ok: false, reason: 'duplicate' }
  if (c.nodes.some((node) => node.id === to && node.parentId === from)) return { ok: false, reason: 'branch' }
  if (c.edges.length >= METHOD_LIMITS.edges) return { ok: false, reason: 'limit' }
  const next = cloneCandidate(c)
  next.edges.push({ from, to, label })
  return { ok: true, candidate: next }
}

export function updateEdgeLabel(c: MethodCandidate, from: string, to: string, label: string): MethodCandidate {
  const next = cloneCandidate(c)
  const edge = next.edges.find((item) => item.from === from && item.to === to)
  if (edge) edge.label = label
  return next
}

export function removeEdge(c: MethodCandidate, from: string, to: string): MethodCandidate {
  const next = cloneCandidate(c)
  next.edges = next.edges.filter((edge) => !(edge.from === from && edge.to === to))
  return next
}

// ---------------------------------------------------------------- before / after comparison

export interface LineChange {
  kind: 'same' | 'add' | 'del'
  text: string
}
export interface FieldChange {
  field: 'title' | 'description' | 'instructions'
  before: string
  after: string
  lines: LineChange[]
}
export interface NodeChange {
  id: string
  before: AnalysisCatalogNode
  after: AnalysisCatalogNode
  fields: Array<'title' | 'question' | 'parent' | 'side'>
}
export interface EdgeChange {
  key: string
  before: AnalysisEdge
  after: AnalysisEdge
}
export interface MethodDiff {
  fields: FieldChange[]
  nodes: { added: AnalysisCatalogNode[]; removed: AnalysisCatalogNode[]; changed: NodeChange[] }
  edges: { added: AnalysisEdge[]; removed: AnalysisEdge[]; changed: EdgeChange[] }
  /** Number of differing items (changed fields + added/removed/changed nodes and edges). */
  count: number
  identical: boolean
}

/** Line-level comparison (LCS). A very large pair falls back to "all removed, all added" instead of an expensive table. */
export function diffLines(before: string, after: string): LineChange[] {
  const a = before === '' ? [] : before.split('\n')
  const b = after === '' ? [] : after.split('\n')
  if (a.length * b.length > 250_000) return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))]
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const out: LineChange[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i]! }); i += 1; j += 1 }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) { out.push({ kind: 'del', text: a[i]! }); i += 1 }
    else { out.push({ kind: 'add', text: b[j]! }); j += 1 }
  }
  for (; i < a.length; i += 1) out.push({ kind: 'del', text: a[i]! })
  for (; j < b.length; j += 1) out.push({ kind: 'add', text: b[j]! })
  return out
}

export function diffCandidates(before: MethodCandidate, after: MethodCandidate): MethodDiff {
  const fields: FieldChange[] = []
  for (const field of ['title', 'description', 'instructions'] as const) {
    if (before[field] !== after[field]) fields.push({ field, before: before[field], after: after[field], lines: diffLines(before[field], after[field]) })
  }
  const beforeNodes = new Map(before.nodes.map((node) => [node.id, node]))
  const afterNodes = new Map(after.nodes.map((node) => [node.id, node]))
  const changed: NodeChange[] = []
  for (const node of after.nodes) {
    const old = beforeNodes.get(node.id)
    if (!old) continue
    const changes: NodeChange['fields'] = []
    if (old.title !== node.title) changes.push('title')
    if (old.question !== node.question) changes.push('question')
    if (old.parentId !== node.parentId) changes.push('parent')
    if ((old.layoutSide ?? null) !== (node.layoutSide ?? null)) changes.push('side')
    if (changes.length > 0) changed.push({ id: node.id, before: old, after: node, fields: changes })
  }
  const beforeEdges = new Map(before.edges.map((edge) => [edgeKey(edge), edge]))
  const afterEdges = new Map(after.edges.map((edge) => [edgeKey(edge), edge]))
  const edgeChanged: EdgeChange[] = []
  for (const edge of after.edges) {
    const old = beforeEdges.get(edgeKey(edge))
    if (old && old.label !== edge.label) edgeChanged.push({ key: edgeKey(edge), before: old, after: edge })
  }
  const nodes = {
    added: after.nodes.filter((node) => !beforeNodes.has(node.id)),
    removed: before.nodes.filter((node) => !afterNodes.has(node.id)),
    changed,
  }
  const edges = {
    added: after.edges.filter((edge) => !beforeEdges.has(edgeKey(edge))),
    removed: before.edges.filter((edge) => !afterEdges.has(edgeKey(edge))),
    changed: edgeChanged,
  }
  const count = fields.length + nodes.added.length + nodes.removed.length + nodes.changed.length + edges.added.length + edges.removed.length + edges.changed.length
  return { fields, nodes, edges, count, identical: count === 0 }
}

// ---------------------------------------------------------------- authoring conversation bounds (alternating user/assistant, user first and last)

/** Null when `messages` fits the contract: at most 12, each <= 6000 characters, in total <= 24000. */
export function authoringLimitIssue(messages: readonly MethodAuthoringMessage[]): MessageKey | null {
  if (messages.length > METHOD_LIMITS.authoringMessages) return 'agent.methods.ai.tooManyMessages'
  if (messages.some((message) => message.content.length > METHOD_LIMITS.authoringMessageChars)) return 'agent.methods.ai.messageTooLong'
  if (messages.reduce((sum, message) => sum + message.content.length, 0) > METHOD_LIMITS.authoringTotalChars) return 'agent.methods.ai.conversationTooLong'
  return null
}

// ---------------------------------------------------------------- graph preview input (the SAME nodes feed the flowchart and the mind map)

/** Draft / proposal / historical nodes as an all-unexamined blueprint for the existing diagram component. Nothing is invented. */
export const blueprintNodes = (nodes: readonly AnalysisCatalogNode[]): AnalysisGraphNode[] => nodes.map((node) => ({ ...node, status: 'unexamined' as const, summary: '', evidenceIds: [] }))

/** Nodes in tree order with their depth (an unreachable node still appears, at depth 0, so nothing is hidden from the outline). */
export function outlineOf(nodes: readonly { id: string; parentId: string | null }[]): Array<{ id: string; depth: number }> {
  const out: Array<{ id: string; depth: number }> = []
  const seen = new Set<string>()
  const visit = (id: string, depth: number): void => {
    if (seen.has(id)) return
    seen.add(id)
    out.push({ id, depth })
    for (const node of nodes) if (node.parentId === id) visit(node.id, depth + 1)
  }
  for (const node of nodes) if (node.parentId === null || !nodes.some((other) => other.id === node.parentId)) visit(node.id, 0)
  for (const node of nodes) visit(node.id, 0)
  return out
}
