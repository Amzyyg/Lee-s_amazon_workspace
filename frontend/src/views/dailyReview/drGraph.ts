// Pure linkage of the Daily Operating Review path map. The server evaluates every node; this module only
//  - merges the node sets of the ASIN reply and the lazily loaded advertising replies (campaign → target → search term)
//    into one graph without letting a deeper reply erase another branch,
//  - derives children / depth / lane order from the server's `parents` links,
//  - de-duplicates advisory actions by their key and keeps every node that reached them.
// No rule, threshold or business formula is evaluated here.
import { DR_LANES, type DrLane, type DrNode, type DrResponse, type DrTable } from '../../types/dailyReview'

export type DrBundleLevel = 'asin' | 'campaign' | 'target' | 'searchTerm'

/** One settled reply that belongs to the current scope. `key` is unique per request identity. */
export interface DrBundle {
  key: string
  level: DrBundleLevel
  response: DrResponse
}

export interface DrGraphNode {
  node: DrNode
  /** Bundle whose tables this node's `tableIds` refer to. */
  bundleKey: string
  depth: number
  children: string[]
  /** Parent ids this node names that are not (yet) in any loaded reply. */
  missingParents: string[]
}

export interface DrActionEntry {
  key: string
  label: string
  /** Every node (in graph order) that recommends this action. */
  origins: string[]
}

export interface DrGraph {
  nodes: DrGraphNode[]
  byId: Map<string, DrGraphNode>
  lanes: Record<DrLane, DrGraphNode[]>
  maxDepth: number
  edges: Array<{ from: string; to: string }>
  actions: DrActionEntry[]
}

const LEVEL_ORDER: Record<DrBundleLevel, number> = { asin: 0, campaign: 1, target: 2, searchTerm: 3 }

/**
 * Merge order: the ASIN reply first, then campaign, target and search-term replies in load order. A later reply replaces
 * a node of the same id (evaluated evidence replaces a pending placeholder), except that a `notLoaded` placeholder
 * never replaces a node that was already evaluated. Nodes with other ids are always kept.
 */
export function mergeBundles(bundles: readonly DrBundle[]): DrGraph {
  const ordered = bundles
    .map((bundle, index) => ({ bundle, index }))
    .sort((a, b) => LEVEL_ORDER[a.bundle.level] - LEVEL_ORDER[b.bundle.level] || a.index - b.index)
  const merged = new Map<string, { node: DrNode; bundleKey: string; order: number }>()
  let order = 0
  for (const { bundle } of ordered) {
    for (const node of bundle.response.nodes) {
      const existing = merged.get(node.id)
      if (existing && node.state === 'notLoaded' && existing.node.state !== 'notLoaded') continue
      merged.set(node.id, { node, bundleKey: bundle.key, order: existing?.order ?? order++ })
    }
  }
  const list = [...merged.values()].sort((a, b) => a.order - b.order)
  const ids = new Set(list.map((entry) => entry.node.id))
  const children = new Map<string, string[]>()
  const edges: Array<{ from: string; to: string }> = []
  for (const { node } of list) {
    for (const parent of node.parents) {
      if (!ids.has(parent) || parent === node.id) continue
      edges.push({ from: parent, to: node.id })
      const bucket = children.get(parent) ?? []
      if (!bucket.includes(node.id)) bucket.push(node.id)
      children.set(parent, bucket)
    }
  }
  const depthOf = new Map<string, number>()
  const byIdRaw = new Map(list.map((entry) => [entry.node.id, entry.node]))
  const visiting = new Set<string>()
  const depth = (id: string): number => {
    const known = depthOf.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) return 0 // a cycle is cut, never loops
    visiting.add(id)
    const node = byIdRaw.get(id)
    const parents = (node?.parents ?? []).filter((parent) => ids.has(parent) && parent !== id)
    const value = parents.length === 0 ? 0 : 1 + Math.max(...parents.map(depth))
    visiting.delete(id)
    depthOf.set(id, value)
    return value
  }
  const nodes: DrGraphNode[] = list.map(({ node, bundleKey }) => ({
    node,
    bundleKey,
    depth: depth(node.id),
    children: children.get(node.id) ?? [],
    missingParents: node.parents.filter((parent) => !ids.has(parent)),
  }))
  const byId = new Map(nodes.map((entry) => [entry.node.id, entry]))
  const lanes = Object.fromEntries(DR_LANES.map((lane) => [lane, [] as DrGraphNode[]])) as Record<DrLane, DrGraphNode[]>
  for (const entry of nodes) lanes[entry.node.lane].push(entry)
  for (const lane of DR_LANES) lanes[lane].sort((a, b) => a.depth - b.depth || nodes.indexOf(a) - nodes.indexOf(b))
  const maxDepth = nodes.reduce((max, entry) => Math.max(max, entry.depth), 0)
  return { nodes, byId, lanes, maxDepth, edges, actions: collectActions(nodes.map((entry) => entry.node)) }
}

/** Actions de-duplicated by key; the first label is kept and every recommending node is listed once. */
export function collectActions(nodes: readonly DrNode[]): DrActionEntry[] {
  const byKey = new Map<string, DrActionEntry>()
  for (const node of nodes) {
    if (node.action === null) continue
    const entry = byKey.get(node.action.key)
    if (entry) {
      if (!entry.origins.includes(node.id)) entry.origins.push(node.id)
    } else {
      byKey.set(node.action.key, { key: node.action.key, label: node.action.label, origins: [node.id] })
    }
  }
  return [...byKey.values()]
}

/** The node itself, its ancestors and its descendants (the highlighted reasoning path). */
export function relatedIds(graph: DrGraph, id: string): Set<string> {
  const out = new Set<string>()
  if (!graph.byId.has(id)) return out
  out.add(id)
  const up = [id]
  while (up.length > 0) {
    const current = graph.byId.get(up.pop()!)
    for (const parent of current?.node.parents ?? []) {
      if (graph.byId.has(parent) && !out.has(parent)) {
        out.add(parent)
        up.push(parent)
      }
    }
  }
  const down = [id]
  const seenDown = new Set<string>([id])
  while (down.length > 0) {
    const current = graph.byId.get(down.pop()!)
    for (const child of current?.children ?? []) {
      if (!seenDown.has(child)) {
        seenDown.add(child)
        out.add(child)
        down.push(child)
      }
    }
  }
  return out
}

/** The tables a node refers to, resolved in the reply that produced the node; missing ids are reported. */
export function tablesOf(bundles: readonly DrBundle[], entry: DrGraphNode): { tables: DrTable[]; missing: string[] } {
  const bundle = bundles.find((candidate) => candidate.key === entry.bundleKey)
  const tables: DrTable[] = []
  const missing: string[] = []
  for (const id of entry.node.tableIds) {
    const table = bundle?.response.tables.find((candidate) => candidate.id === id)
    if (table) tables.push(table)
    else missing.push(id)
  }
  return { tables, missing }
}

/** Keyboard neighbour: left/right inside a lane, up/down to the nearest-depth node of the adjacent lane. */
export function neighbour(graph: DrGraph, id: string, direction: 'left' | 'right' | 'up' | 'down'): string | null {
  const entry = graph.byId.get(id)
  if (!entry) return null
  const laneIndex = DR_LANES.indexOf(entry.node.lane)
  const lane = graph.lanes[entry.node.lane]
  const index = lane.indexOf(entry)
  if (direction === 'left') return lane[index - 1]?.node.id ?? null
  if (direction === 'right') return lane[index + 1]?.node.id ?? null
  const step = direction === 'up' ? -1 : 1
  for (let next = laneIndex + step; next >= 0 && next < DR_LANES.length; next += step) {
    const candidates = graph.lanes[DR_LANES[next]!]
    if (candidates.length === 0) continue
    let best = candidates[0]!
    for (const candidate of candidates) if (Math.abs(candidate.depth - entry.depth) < Math.abs(best.depth - entry.depth)) best = candidate
    return best.node.id
  }
  return null
}
