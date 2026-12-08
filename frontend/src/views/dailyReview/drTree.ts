// Pure parent-aware layout of the Daily Operating Review path map. The server's `parents` links form a DAG; the map draws a
// forest (one tree set per lane) so every parent visibly groups its own branches. Layout choice only, no business rule:
//  - the PRIMARY parent of a node is its deepest parent in the SAME lane (ties: first listed); a node without a same-lane
//    parent starts a tree of its lane;
//  - every other loaded parent (another lane, or a second same-lane parent) is kept as a disclosed secondary link
//    (`extraParents`); no node is duplicated, hidden or filtered, whatever its state;
//  - a link that would close a cycle is demoted to a secondary link.
import { DR_LANES, type DrLane } from '../../types/dailyReview'
import type { DrGraph, DrGraphNode } from './drGraph'

export interface DrTreeNode {
  entry: DrGraphNode
  children: DrTreeNode[]
  /** Loaded parents that are NOT the layout parent (other lane or second same-lane parent), in server order. */
  extraParents: string[]
}

export interface DrForest {
  lanes: Record<DrLane, DrTreeNode[]>
  /** Layout (pre-order) sequence of every node: lane by lane, parents before their children. */
  order: string[]
  /** Layout parent of every node (null = tree root). */
  parentOf: Map<string, string | null>
  byId: Map<string, DrTreeNode>
}

export function buildForest(graph: DrGraph): DrForest {
  const parentOf = new Map<string, string | null>()
  const extra = new Map<string, string[]>()
  const reachesSelf = (start: string, target: string): boolean => {
    // Walking up the already chosen layout parents from `start`: does it meet `target`?
    const seen = new Set<string>()
    let current: string | null | undefined = start
    while (current !== null && current !== undefined && !seen.has(current)) {
      if (current === target) return true
      seen.add(current)
      current = parentOf.get(current)
    }
    return false
  }
  for (const entry of graph.nodes) {
    const id = entry.node.id
    const loaded = entry.node.parents.filter((parent, index, all) => parent !== id && graph.byId.has(parent) && all.indexOf(parent) === index)
    let primary: string | null = null
    let primaryDepth = -1
    for (const parent of loaded) {
      const candidate = graph.byId.get(parent)!
      if (candidate.node.lane !== entry.node.lane || candidate.depth <= primaryDepth) continue
      primary = parent
      primaryDepth = candidate.depth
    }
    if (primary !== null && reachesSelf(primary, id)) primary = null
    parentOf.set(id, primary)
    extra.set(id, loaded.filter((parent) => parent !== primary))
  }
  const byId = new Map<string, DrTreeNode>()
  for (const entry of graph.nodes) byId.set(entry.node.id, { entry, children: [], extraParents: extra.get(entry.node.id) ?? [] })
  const lanes = Object.fromEntries(DR_LANES.map((lane) => [lane, [] as DrTreeNode[]])) as Record<DrLane, DrTreeNode[]>
  for (const entry of graph.nodes) {
    const node = byId.get(entry.node.id)!
    const parent = parentOf.get(entry.node.id)
    if (parent) byId.get(parent)!.children.push(node)
    else lanes[entry.node.lane].push(node)
  }
  const order: string[] = []
  const walk = (node: DrTreeNode): void => {
    order.push(node.entry.node.id)
    node.children.forEach(walk)
  }
  for (const lane of DR_LANES) lanes[lane].forEach(walk)
  return { lanes, order, parentOf, byId }
}

/** Keyboard neighbour in the tree: left = layout parent, right = first child, up/down = previous/next node in layout order. */
export function treeNeighbour(forest: DrForest, id: string, direction: 'left' | 'right' | 'up' | 'down'): string | null {
  const node = forest.byId.get(id)
  if (!node) return null
  if (direction === 'left') return forest.parentOf.get(id) ?? null
  if (direction === 'right') return node.children[0]?.entry.node.id ?? null
  const index = forest.order.indexOf(id)
  return forest.order[index + (direction === 'up' ? -1 : 1)] ?? null
}
