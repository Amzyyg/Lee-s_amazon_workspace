// Method workbench canvas: PURE, deterministic geometry for the flowchart and the three-column mind map (no request, no DOM, no timers).
// It belongs to the method editor only: the normal-chat analysis graph keeps its own `layoutGraph` untouched.
// - The SAME real nodes/edges feed every view, so nothing can be dropped or invented by a layout.
// - Mind map: root in the middle, a left and a right branch stack. `layoutSide` is presentation metadata only: absent = the legacy balanced split,
//   present = that node (and its descendants, until one overrides it) sits on that side. It never changes parentId, the graph or any permission.
// - Connector paths are computed from MEASURED rectangles (getBoundingClientRect of the real cards, in unscaled container coordinates) by the
//   component; the maths for them lives here so it can be verified offline.
import type { AnalysisCatalogNode } from '../../types/agent'

export type CanvasMode = 'framework' | 'flow' | 'mind'
export const CANVAS_MODES: readonly CanvasMode[] = ['framework', 'flow', 'mind']

export const CARD_W = 224
export const CARD_H = 56
export const ROOT_W = 176
export const ROOT_H = 48
export const GAP_X = 96
export const GAP_Y = 16
export const PAD = 40
export const MIND_MIN_W = 920
export const MIND_MIN_H = 520

type NodeShape = Pick<AnalysisCatalogNode, 'id' | 'parentId' | 'layoutSide'>
export type Side = -1 | 0 | 1

interface Tree {
  children: Map<string, string[]>
  roots: string[]
  explicit: Map<string, -1 | 1>
}

function buildTree(nodes: readonly NodeShape[]): Tree {
  const known = new Set(nodes.map((node) => node.id))
  const children = new Map<string, string[]>()
  const roots: string[] = []
  const explicit = new Map<string, -1 | 1>()
  for (const node of nodes) {
    if (node.layoutSide === 'left') explicit.set(node.id, -1)
    else if (node.layoutSide === 'right') explicit.set(node.id, 1)
    if (node.parentId !== null && node.parentId !== node.id && known.has(node.parentId)) {
      const list = children.get(node.parentId)
      if (list) list.push(node.id)
      else children.set(node.parentId, [node.id])
    } else roots.push(node.id)
  }
  return { children, roots, explicit }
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

/** Index k such that the first k children go right and the rest left, balancing leaf rows (a tie prefers the right). The legacy mind-map split. */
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

/**
 * The resolved side of every node (-1 left, 1 right, 0 root). A root child without `layoutSide` follows the legacy balanced split (so a method without
 * any side renders exactly as before); an explicit side wins; descendants inherit their parent's side until one sets its own. Unreached nodes
 * (only possible for unvalidated input) get side 1: nothing is ever dropped.
 */
export function resolveSides(nodes: readonly NodeShape[]): Map<string, Side> {
  const tree = buildTree(nodes)
  const sides = new Map<string, Side>()
  const memo = new Map<string, number>()
  const assign = (id: string, side: -1 | 1): void => {
    sides.set(id, side)
    for (const kid of tree.children.get(id) ?? []) if (!sides.has(kid)) assign(kid, tree.explicit.get(kid) ?? side)
  }
  for (const root of tree.roots) {
    if (sides.has(root)) continue
    sides.set(root, 0)
    const kids = (tree.children.get(root) ?? []).filter((kid) => !sides.has(kid))
    const split = splitIndex(kids.map((kid) => leafCount(tree, kid, memo)))
    kids.forEach((kid, index) => {
      if (!sides.has(kid)) assign(kid, tree.explicit.get(kid) ?? (index < split ? 1 : -1))
    })
  }
  for (const node of nodes) if (!sides.has(node.id)) sides.set(node.id, 1)
  return sides
}

export interface CanvasBox {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Column relative to the root column (negative = left of the root; flowchart columns are never negative). */
  col: number
  side: Side
  /** Outline number such as `2.1` (mind map: `L1`, `R2.1`); '' for the root. */
  label: string
  isRoot: boolean
}

export interface CanvasLayout {
  mode: 'flow' | 'mind'
  width: number
  height: number
  boxes: CanvasBox[]
}

interface Cell {
  col: number
  row: number
  side: Side
  label: string
}

function place(tree: Tree, id: string, col: number, step: 1 | -1, row: number, label: string, side: Side, accept: (kid: string) => boolean, out: Map<string, Cell>, placed: Set<string>): number {
  placed.add(id)
  out.set(id, { col, row, side, label })
  const kids = (tree.children.get(id) ?? []).filter((kid) => !placed.has(kid) && accept(kid))
  if (kids.length === 0) return 1
  let used = 0
  const done: string[] = []
  for (const kid of kids) {
    if (placed.has(kid)) continue
    used += place(tree, kid, col + step, step, row + used, `${label}.${done.length + 1}`, side, accept, out, placed)
    done.push(kid)
  }
  if (done.length === 0) return 1
  out.get(id)!.row = (out.get(done[0]!)!.row + out.get(done[done.length - 1]!)!.row) / 2
  return used
}

const round = (value: number): number => Math.round(value * 10) / 10

/** Deterministic placement of ONE node set: the flowchart (root left, depth columns to the right) or the three-column mind map. */
export function layoutCanvas(nodes: readonly NodeShape[], mode: 'flow' | 'mind'): CanvasLayout {
  const tree = buildTree(nodes)
  const sides = mode === 'mind' ? resolveSides(nodes) : new Map<string, Side>()
  const cells = new Map<string, Cell>()
  const placed = new Set<string>()
  let rows = 0

  const layoutRoot = (root: string): void => {
    placed.add(root)
    if (mode === 'flow') {
      const local = new Map<string, Cell>()
      let used = 0
      const tops = tree.children.get(root) ?? []
      const start = rows
      const order: string[] = []
      tops.forEach((kid, index) => {
        if (placed.has(kid)) return
        used += place(tree, kid, 1, 1, start + used, String(index + 1), 1, () => true, local, placed)
        order.push(kid)
      })
      for (const [id, cell] of local) cells.set(id, cell)
      const first = order.length > 0 ? local.get(order[0]!)!.row : start
      const last = order.length > 0 ? local.get(order[order.length - 1]!)!.row : start
      cells.set(root, { col: 0, row: (first + last) / 2, side: 0, label: '' })
      rows += Math.max(used, 1)
      return
    }
    // Mind map: every root child starts a branch on its resolved side; a deeper node that changes side starts a branch on the new side too.
    const tops: Record<'1' | '-1', string[]> = { '1': [], '-1': [] }
    const seen = new Set<string>([root])
    const collect = (id: string): void => {
      for (const kid of tree.children.get(id) ?? []) {
        if (seen.has(kid) || placed.has(kid)) continue
        seen.add(kid)
        const side = sides.get(kid) ?? 1
        if (id === root || sides.get(id) !== side) tops[side === 1 ? '1' : '-1'].push(kid)
        collect(kid)
      }
    }
    collect(root)
    const locals: Array<{ side: -1 | 1; map: Map<string, Cell>; used: number }> = []
    for (const side of [1, -1] as const) {
      const map = new Map<string, Cell>()
      let used = 0
      tops[side === 1 ? '1' : '-1'].forEach((top, index) => {
        used += place(tree, top, side, side, used, `${side === 1 ? 'R' : 'L'}${index + 1}`, side, (kid) => (sides.get(kid) ?? 1) === side, map, placed)
      })
      locals.push({ side, map, used })
    }
    const block = Math.max(...locals.map((item) => item.used), 1)
    for (const item of locals) {
      const shift = rows + (block - item.used) / 2
      for (const [id, cell] of item.map) cells.set(id, { ...cell, row: cell.row + shift })
    }
    cells.set(root, { col: 0, row: rows + (block - 1) / 2, side: 0, label: '' })
    rows += block
  }

  for (const root of tree.roots) if (!placed.has(root)) layoutRoot(root)
  // Nodes no root reaches (a parent cycle in unvalidated input) still get a place of their own: no node is ever dropped.
  for (const node of nodes) if (!placed.has(node.id)) layoutRoot(node.id)

  let minCol = 0
  let maxCol = 0
  let maxRow = 0
  for (const cell of cells.values()) {
    minCol = Math.min(minCol, cell.col)
    maxCol = Math.max(maxCol, cell.col)
    maxRow = Math.max(maxRow, cell.row)
  }
  const columns = maxCol - minCol + 1
  const contentW = columns * CARD_W + (columns - 1) * GAP_X
  const contentH = maxRow * (CARD_H + GAP_Y) + CARD_H
  const width = mode === 'mind' ? Math.max(MIND_MIN_W, contentW + PAD * 2) : contentW + PAD * 2
  const height = Math.max(mode === 'mind' ? MIND_MIN_H : 320, contentH + PAD * 2)
  const offX = mode === 'mind' ? (width - contentW) / 2 : PAD
  const offY = (height - contentH) / 2
  const boxes: CanvasBox[] = nodes.map((node) => {
    const cell = cells.get(node.id)!
    const isRoot = cell.label === '' && cell.col === 0 && cell.side === 0
    const w = isRoot ? ROOT_W : CARD_W
    const h = isRoot ? ROOT_H : CARD_H
    return {
      id: node.id,
      x: round(offX + (cell.col - minCol) * (CARD_W + GAP_X) + (CARD_W - w) / 2),
      y: round(offY + cell.row * (CARD_H + GAP_Y) + (CARD_H - h) / 2),
      w,
      h,
      col: cell.col,
      side: cell.side,
      label: cell.label,
      isRoot,
    }
  })
  return { mode, width: round(width), height: round(height), boxes }
}

// ---------------------------------------------------------------- connectors (measured rectangles -> cubic Bezier paths)

/** A card rectangle in UNSCALED container coordinates (getBoundingClientRect relative to the container, divided by the zoom). */
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const r1 = (value: number): number => Math.round(value * 10) / 10
const cx = (rect: Rect): number => (rect.left + rect.right) / 2
const cy = (rect: Rect): number => (rect.top + rect.bottom) / 2

/** Parent -> child cubic curve between the facing edges (right edge to left edge for a child to the right, mirrored for the left). */
export function branchPath(parent: Rect, child: Rect): string {
  const y1 = cy(parent)
  const y2 = cy(child)
  let x1: number
  let x2: number
  let c1x: number
  let c2x: number
  if (cx(child) >= cx(parent) + 1 || cx(child) <= cx(parent) - 1) {
    const dir = cx(child) > cx(parent) ? 1 : -1
    x1 = dir > 0 ? parent.right : parent.left
    x2 = dir > 0 ? child.left : child.right
    const reach = Math.min(65, Math.max(24, Math.abs(x2 - x1) / 2))
    c1x = x1 + dir * reach
    c2x = x2 - dir * reach
  } else {
    // Same column (not produced by the tree layouts): leave and enter on the outer side so the curve never runs through the cards.
    x1 = parent.right
    x2 = child.right
    c1x = x1 + 60
    c2x = x2 + 60
  }
  return `M${r1(x1)} ${r1(y1)}C${r1(c1x)} ${r1(y1)} ${r1(c2x)} ${r1(y2)} ${r1(x2)} ${r1(y2)}`
}

export interface CrossPath {
  d: string
  /** Label anchor (cubic midpoint). */
  lx: number
  ly: number
}

/** Directed cross-link curve; between two cards of one column it bulges to the outer side (`outward` 1 right / -1 left). */
export function crossPath(from: Rect, to: Rect, outward: 1 | -1): CrossPath {
  const fy = cy(from)
  const ty = cy(to)
  let p0x: number
  let p3x: number
  let c1x: number
  let c2x: number
  if (Math.abs(cx(from) - cx(to)) < 1) {
    const edge = outward > 0 ? Math.max(from.right, to.right) : Math.min(from.left, to.left)
    const bulge = 56 + Math.min(64, Math.abs(ty - fy) / 4)
    p0x = edge
    p3x = edge
    c1x = edge + outward * bulge
    c2x = edge + outward * bulge
  } else {
    const dir = cx(to) > cx(from) ? 1 : -1
    p0x = dir > 0 ? from.right : from.left
    p3x = dir > 0 ? to.left : to.right
    const reach = Math.max(40, Math.abs(p3x - p0x) / 2)
    c1x = p0x + dir * reach
    c2x = p3x - dir * reach
  }
  return {
    d: `M${r1(p0x)} ${r1(fy)}C${r1(c1x)} ${r1(fy)} ${r1(c2x)} ${r1(ty)} ${r1(p3x)} ${r1(ty)}`,
    lx: r1((p0x + 3 * c1x + 3 * c2x + p3x) / 8),
    ly: r1((fy + 3 * fy + 3 * ty + ty) / 8),
  }
}

/** Approximate pill width of a link label (CJK glyphs are wider). */
export const labelWidth = (label: string): number => Math.min(180, 16 + [...label].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 12 : 7), 0))

/** Display name of a node: its title, or its id while the title is still empty. */
export const nodeName = (node: { id: string; title: string }): string => node.title.trim() || node.id
