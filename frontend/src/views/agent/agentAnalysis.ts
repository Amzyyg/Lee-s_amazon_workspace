// Analysis methods: pure display helpers (docs/agent/ANALYSIS-METHODS-CONTRACT.md). No request, no DOM, no method content.
// The BACKEND owns the catalog and every branch/edge; this file only (a) hides the reserved streaming block, (b) derives counts and a
// deterministic layout from whatever nodes/edges it is given, and (c) turns a catalog method into an all-unexamined PREVIEW shape.
// The same layout input drives both views, so flowchart and mind map can never disagree about nodes, links, status or evidence.
import type { MessageKey } from '../../i18n'
import { ANALYSIS_NODE_STATUSES, type AnalysisEdge, type AnalysisGraphNode, type AnalysisMethod, type AnalysisNodeStatus, type Message } from '../../types/agent'
import { ANALYSIS_FENCE_LANG, RESERVED_FENCE_LANGS, stripReservedBlocks } from './agentAdvice'

export { ANALYSIS_FENCE_LANG }

// ---------------------------------------------------------------- streaming: hide the reserved agent-analysis block

/** The streaming text without any `agent-analysis` block (an unfinished tail and a half-typed opener included). Display only. */
export function stripAnalysisBlock(source: string): { text: string; hidden: boolean } {
  const result = stripReservedBlocks(source, [ANALYSIS_FENCE_LANG])
  return result.hidden.size === 0 ? { text: source, hidden: false } : { text: result.text, hidden: true }
}

/** True while the streaming reply contains (or is typing) the reserved analysis block: drives the "organizing" notice. */
export const analysisBlockHidden = (source: string): boolean => stripReservedBlocks(source, RESERVED_FENCE_LANGS).hidden.has(ANALYSIS_FENCE_LANG)

// ---------------------------------------------------------------- status presentation

export const statusKey = (status: AnalysisNodeStatus): MessageKey => `agent.analysis.status.${status}` as MessageKey

/** Shape + text carry the status as well, so it never depends on colour alone. */
export const STATUS_GLYPH: Record<AnalysisNodeStatus, string> = {
  unexamined: '○',
  observed: '●',
  hypothesis: '◐',
  counterevidence: '⊘',
  missing: '△',
  notApplicable: '—',
}

/** Every status is present (zero included). These are plain tallies of recorded statuses: never a progress or completeness figure. */
export function statusCounts(nodes: readonly { status: AnalysisNodeStatus }[]): Record<AnalysisNodeStatus, number> {
  const counts = Object.fromEntries(ANALYSIS_NODE_STATUSES.map((status) => [status, 0])) as Record<AnalysisNodeStatus, number>
  for (const node of nodes) counts[node.status] += 1
  return counts
}

// ---------------------------------------------------------------- preview + message state

/** A catalog method as an ALL-UNEXAMINED node list (blueprint preview). Nothing is invented: ids, parents, titles and questions are the backend's. */
export function previewNodes(method: AnalysisMethod): AnalysisGraphNode[] {
  return method.nodes.map((node) => ({ ...node, status: 'unexamined' as const, summary: '', evidenceIds: [] }))
}

/**
 * An assistant reply that follows a user message sent WITH a method but carries neither graph nor issue: say so explicitly instead of
 * showing nothing. (A graph, or a host issue, has its own explicit display.)
 */
export function analysisNotice(messages: readonly Message[], index: number): 'noGraph' | null {
  const message = messages[index]
  if (!message || message.role !== 'assistant' || message.analysisGraph || message.analysisIssue) return null
  const previous = messages[index - 1]
  return previous && previous.role === 'user' && previous.analysisMethod ? 'noGraph' : null
}

export interface NodeLinks {
  parent: string | null
  children: string[]
  outgoing: { id: string; label: string }[]
  incoming: { id: string; label: string }[]
}

/** Every connection of one node, in input order (accessible text alternative to the drawn lines). */
export function nodeLinks(nodes: readonly { id: string; parentId: string | null }[], edges: readonly AnalysisEdge[], id: string): NodeLinks {
  const self = nodes.find((node) => node.id === id)
  return {
    parent: self?.parentId ?? null,
    children: nodes.filter((node) => node.parentId === id).map((node) => node.id),
    outgoing: edges.filter((edge) => edge.from === id).map((edge) => ({ id: edge.to, label: edge.label })),
    incoming: edges.filter((edge) => edge.to === id).map((edge) => ({ id: edge.from, label: edge.label })),
  }
}

// ---------------------------------------------------------------- deterministic layout (flowchart | mind map)

export type GraphMode = 'flow' | 'mind'

export const NODE_W = 176
export const NODE_H = 60
const GAP_X = 76
const ROW_GAP = 14
const PAD = 36
const BULGE = 30

export interface LayoutBox {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Distance from the root column (0 = root). */
  depth: number
  /** -1 left of the root, 1 right of it, 0 the root itself (mind map only); always 1 in the flowchart. */
  side: -1 | 0 | 1
}

export interface LayoutLink {
  /** `${from}>${to}` */
  key: string
  from: string
  to: string
  /** branch = parent → child; cross = an additional dependency edge of the method. */
  kind: 'branch' | 'cross'
  label: string
  d: string
  arrow: boolean
  /** Label anchor (centre) and approximate pill width. */
  lx: number
  ly: number
  lw: number
}

export interface GraphLayout {
  mode: GraphMode
  width: number
  height: number
  boxes: LayoutBox[]
  links: LayoutLink[]
}

interface Placement {
  depth: number
  row: number
  side: -1 | 0 | 1
}

interface Tree {
  children: Map<string, string[]>
  roots: string[]
}

const round = (value: number): number => Math.round(value * 10) / 10

function buildTree(nodes: readonly { id: string; parentId: string | null }[]): Tree {
  const known = new Set(nodes.map((node) => node.id))
  const children = new Map<string, string[]>()
  const roots: string[] = []
  for (const node of nodes) {
    if (node.parentId !== null && node.parentId !== node.id && known.has(node.parentId)) {
      const list = children.get(node.parentId)
      if (list) list.push(node.id)
      else children.set(node.parentId, [node.id])
    } else roots.push(node.id)
  }
  return { children, roots }
}

function leafCount(tree: Tree, id: string, memo: Map<string, number>, guard = new Set<string>()): number {
  const known = memo.get(id)
  if (known !== undefined) return known
  if (guard.has(id)) return 1
  guard.add(id)
  const kids = tree.children.get(id) ?? []
  const total = kids.length === 0 ? 1 : kids.reduce((sum, kid) => sum + leafCount(tree, kid, memo, guard), 0)
  memo.set(id, total)
  return total
}

/** Tidy-tree placement: leaves take consecutive rows, a parent sits centred on its children. Returns the rows used. */
function placeSubtree(tree: Tree, id: string, depth: number, row: number, step: 1 | -1, side: -1 | 0 | 1, out: Map<string, Placement>): number {
  out.set(id, { depth, row, side })
  const kids = (tree.children.get(id) ?? []).filter((kid) => !out.has(kid))
  if (kids.length === 0) return 1
  let used = 0
  const placed: string[] = []
  for (const kid of kids) {
    if (out.has(kid)) continue
    used += placeSubtree(tree, kid, depth + step, row + used, step, side, out)
    placed.push(kid)
  }
  if (placed.length === 0) return 1
  out.set(id, { depth, row: (out.get(placed[0]!)!.row + out.get(placed[placed.length - 1]!)!.row) / 2, side })
  return used
}

/** Index k such that the first k children go right and the rest left, balancing leaf rows. A tie prefers the right side. */
function splitIndex(weights: readonly number[]): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let best = 0
  let bestGap = Number.POSITIVE_INFINITY
  let prefix = 0
  for (let k = 0; k <= weights.length; k += 1) {
    const gap = Math.abs(2 * prefix - total)
    if (gap <= bestGap) {
      best = k
      bestGap = gap
    }
    prefix += weights[k] ?? 0
  }
  return best
}

function placeFlow(tree: Tree): { placements: Map<string, Placement>; rows: number } {
  const placements = new Map<string, Placement>()
  let rows = 0
  for (const root of tree.roots) if (!placements.has(root)) rows += placeSubtree(tree, root, 0, rows, 1, 1, placements)
  return { placements, rows }
}

function placeMind(tree: Tree): { placements: Map<string, Placement>; rows: number } {
  const placements = new Map<string, Placement>()
  const memo = new Map<string, number>()
  let rows = 0
  for (const root of tree.roots) {
    if (placements.has(root)) continue
    placements.set(root, { depth: 0, row: 0, side: 0 })
    const kids = (tree.children.get(root) ?? []).filter((kid) => !placements.has(kid))
    const split = splitIndex(kids.map((kid) => leafCount(tree, kid, memo)))
    const right = kids.slice(0, split)
    const left = kids.slice(split)
    const rowsOf = (list: string[]): number => list.reduce((sum, kid) => sum + leafCount(tree, kid, memo), 0)
    const block = Math.max(rowsOf(right), rowsOf(left), 1)
    for (const [list, step] of [[right, 1], [left, -1]] as const) {
      let cursor = rows + (block - rowsOf([...list])) / 2
      for (const kid of list) if (!placements.has(kid)) cursor += placeSubtree(tree, kid, step, cursor, step, step, placements)
    }
    placements.set(root, { depth: 0, row: rows + (block - 1) / 2, side: 0 })
    rows += block
  }
  return { placements, rows }
}

const labelWidth = (label: string): number => Math.min(180, 16 + [...label].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 12 : 7), 0))

interface Anchor {
  x: number
  y: number
}

function cubicMid(p0: Anchor, c1: Anchor, c2: Anchor, p3: Anchor): Anchor {
  return { x: (p0.x + 3 * c1.x + 3 * c2.x + p3.x) / 8, y: (p0.y + 3 * c1.y + 3 * c2.y + p3.y) / 8 }
}

function crossLink(from: LayoutBox, to: LayoutBox): Pick<LayoutLink, 'd' | 'lx' | 'ly'> {
  const fy = from.y + from.h / 2
  const ty = to.y + to.h / 2
  const fcx = from.x + from.w / 2
  const tcx = to.x + to.w / 2
  let p0: Anchor
  let p3: Anchor
  let c1: Anchor
  let c2: Anchor
  if (Math.abs(fcx - tcx) < 1) {
    // Same column: leave and enter on the outer side with a bulge, so the curve never runs through the nodes in between.
    const dir = from.side < 0 ? -1 : 1
    const edgeX = dir > 0 ? from.x + from.w : from.x
    p0 = { x: edgeX, y: fy }
    p3 = { x: edgeX, y: ty }
    c1 = { x: edgeX + dir * BULGE * 1.6, y: fy }
    c2 = { x: edgeX + dir * BULGE * 1.6, y: ty }
  } else if (tcx > fcx) {
    p0 = { x: from.x + from.w, y: fy }
    p3 = { x: to.x, y: ty }
    const dx = Math.max(BULGE, (p3.x - p0.x) / 2)
    c1 = { x: p0.x + dx, y: fy }
    c2 = { x: p3.x - dx, y: ty }
  } else {
    p0 = { x: from.x, y: fy }
    p3 = { x: to.x + to.w, y: ty }
    const dx = Math.max(BULGE, (p0.x - p3.x) / 2)
    c1 = { x: p0.x - dx, y: fy }
    c2 = { x: p3.x + dx, y: ty }
  }
  const mid = cubicMid(p0, c1, c2, p3)
  return {
    d: `M${round(p0.x)} ${round(p0.y)}C${round(c1.x)} ${round(c1.y)} ${round(c2.x)} ${round(c2.y)} ${round(p3.x)} ${round(p3.y)}`,
    lx: round(mid.x),
    ly: round(mid.y),
  }
}

function branchLink(mode: GraphMode, parent: LayoutBox, child: LayoutBox): Pick<LayoutLink, 'd' | 'lx' | 'ly'> {
  const leftward = mode === 'mind' && child.side < 0
  const x1 = leftward ? parent.x : parent.x + parent.w
  const x2 = leftward ? child.x + child.w : child.x
  const y1 = parent.y + parent.h / 2
  const y2 = child.y + child.h / 2
  const mx = (x1 + x2) / 2
  const d = mode === 'flow' ? `M${round(x1)} ${round(y1)}H${round(mx)}V${round(y2)}H${round(x2)}` : `M${round(x1)} ${round(y1)}C${round(mx)} ${round(y1)} ${round(mx)} ${round(y2)} ${round(x2)} ${round(y2)}`
  return { d, lx: round(mx), ly: round((y1 + y2) / 2) }
}

/**
 * Deterministic layout of ONE node/edge set in either view. The node boxes and the link set (parent links + the method's edges) are
 * the same for both modes; only the geometry differs. Unknown edge endpoints are skipped, never invented.
 */
export function layoutGraph(nodes: readonly { id: string; parentId: string | null }[], edges: readonly AnalysisEdge[], mode: GraphMode): GraphLayout {
  const tree = buildTree(nodes)
  const { placements, rows } = mode === 'flow' ? placeFlow(tree) : placeMind(tree)
  // Nodes that no root reaches (only possible for unvalidated input) still get a row of their own: no node is ever dropped.
  let extra = rows
  for (const node of nodes) {
    if (!placements.has(node.id)) {
      placements.set(node.id, { depth: 0, row: extra, side: mode === 'flow' ? 1 : 0 })
      extra += 1
    }
  }
  let minDepth = 0
  let maxDepth = 0
  for (const place of placements.values()) {
    minDepth = Math.min(minDepth, place.depth)
    maxDepth = Math.max(maxDepth, place.depth)
  }
  const columns = maxDepth - minDepth + 1
  const boxes: LayoutBox[] = nodes.map((node) => {
    const place = placements.get(node.id)!
    return {
      id: node.id,
      x: round(PAD + (place.depth - minDepth) * (NODE_W + GAP_X)),
      y: round(PAD + place.row * (NODE_H + ROW_GAP)),
      w: NODE_W,
      h: NODE_H,
      depth: Math.abs(place.depth),
      side: place.side,
    }
  })
  const byId = new Map(boxes.map((box) => [box.id, box]))
  const labels = new Map(edges.map((edge) => [`${edge.from}>${edge.to}`, edge.label]))
  const links: LayoutLink[] = []
  const branchKeys = new Set<string>()
  for (const node of nodes) {
    const parent = node.parentId === null ? undefined : byId.get(node.parentId)
    const child = byId.get(node.id)
    if (!parent || !child || parent === child) continue
    const key = `${parent.id}>${child.id}`
    const label = labels.get(key) ?? ''
    branchKeys.add(key)
    const path = branchLink(mode, parent, child)
    links.push({ key, from: parent.id, to: child.id, kind: 'branch', label, arrow: mode === 'flow', lw: labelWidth(label), ...path })
  }
  for (const edge of edges) {
    const key = `${edge.from}>${edge.to}`
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    if (branchKeys.has(key) || !from || !to || from === to) continue
    links.push({ key, from: edge.from, to: edge.to, kind: 'cross', label: edge.label, arrow: true, lw: labelWidth(edge.label), ...crossLink(from, to) })
  }
  const totalRows = Math.max(extra, 1)
  return {
    mode,
    width: round(PAD * 2 + columns * NODE_W + (columns - 1) * GAP_X),
    height: round(PAD * 2 + totalRows * NODE_H + (totalRows - 1) * ROW_GAP),
    boxes,
    links,
  }
}
