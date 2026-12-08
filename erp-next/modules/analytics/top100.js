// Top100 compare contracts (pure): identity, previous-day baseline candidates and rank movers.
// A rank that the source did not state stays unknown and never becomes a mover; 101 is arithmetic only.
import { addDays, isIsoDate } from './common.js'

export const OUTSIDE_RANK = 101
export const MOVER_LIMIT = 10

/** Snapshot provenance normalised across the list (`*AtCollection`) and detail (`configId/categoryNodeId`) shapes. */
export function snapshotMeta(snapshot) {
  return {
    snapshotId: snapshot?.snapshotId || '',
    businessDate: snapshot?.businessDate || '',
    configId: snapshot?.configId || snapshot?.categoryConfigId || '',
    label: snapshot?.categoryLabel || snapshot?.categoryLabelAtCollection || '',
    nodeId: snapshot?.categoryNodeId || snapshot?.categoryNodeIdAtCollection || '',
    path: snapshot?.categoryPath || snapshot?.categoryPathAtCollection || null,
    providerId: snapshot?.providerId || '',
    interfaceId: snapshot?.interfaceId || '',
    rankKind: snapshot?.rankKind || '',
    completeness: snapshot?.completeness || '',
    productCount: Number(snapshot?.productCount ?? 0),
    expectedCount: Number(snapshot?.expectedCount ?? 0),
    publishedAt: snapshot?.publishedAt || null,
    collectedAt: snapshot?.collectedAt || null,
  }
}

/** Identity a comparison may never cross (immutable provenance of the published snapshot). */
export function sameRankIdentity(candidate, current) {
  const a = snapshotMeta(candidate), b = snapshotMeta(current)
  return a.nodeId === b.nodeId && a.providerId === b.providerId && a.interfaceId === b.interfaceId && a.rankKind === b.rankKind
}

/** Top100 rank of a row: 1..100 stays, larger means outside (101), null/invalid means unknown (null). */
export function comparisonRank(rank) {
  if (rank === null || rank === undefined || !Number.isInteger(Number(rank)) || Number(rank) < 1) return null
  return Number(rank) <= 100 ? Number(rank) : OUTSIDE_RANK
}

/** Snapshot table order: minor-category rank with unknown last, then the stored position (never re-invented). */
export function sortByRank(products) {
  return [...(products || [])].sort((a, b) => {
    const left = comparisonRank(a.minorCategoryRank), right = comparisonRank(b.minorCategoryRank)
    if (left === null && right === null) return (a.position ?? 0) - (b.position ?? 0)
    if (left === null) return 1
    if (right === null) return -1
    return left - right || (a.position ?? 0) - (b.position ?? 0)
  })
}

function rowsByAsin(products) {
  const map = new Map()
  for (const product of sortByRank(products)) {
    const asin = product.asin
    if (!asin || map.has(asin)) continue
    map.set(asin, product)
  }
  return map
}

export function movementOf(product, priorByAsin) {
  const current = comparisonRank(product.minorCategoryRank)
  if (current === null) return { kind: 'unknown', reason: 'todayRank' }
  const prior = product.asin ? priorByAsin.get(product.asin) : undefined
  if (prior === undefined) return current === OUTSIDE_RANK ? { kind: 'unknown', reason: 'outsideToday' } : { kind: 'new', current }
  const priorRank = comparisonRank(prior.minorCategoryRank)
  if (priorRank === null) return { kind: 'unknown', reason: 'priorRank' }
  if (priorRank === OUTSIDE_RANK && current !== OUTSIDE_RANK) return { kind: 'new', current }
  const delta = priorRank - current
  if (delta > 0) return { kind: 'up', delta, prior: priorRank, current }
  if (delta < 0) return { kind: 'down', delta: -delta, prior: priorRank, current }
  return { kind: 'same', prior: priorRank, current }
}

/** Movement per ASIN of the shown rows; both snapshots are compared exactly as stored. */
export function movementIndex(today, prior) {
  const priorByAsin = rowsByAsin(prior)
  const index = new Map()
  for (const product of sortByRank(today)) {
    if (!product.asin || index.has(product.asin)) continue
    index.set(product.asin, movementOf(product, priorByAsin))
  }
  return index
}

/** One ranked entry per proven parent ASIN, so several children never take several Top10 places. */
function familyRanks(products) {
  const families = new Map()
  for (const product of sortByRank(products)) {
    const key = product.parentAsin && /^[A-Z0-9]{10}$/.test(product.parentAsin) ? product.parentAsin : product.asin
    if (!key) continue
    const held = families.get(key)
    if (!held || (comparisonRank(held.minorCategoryRank) === null && comparisonRank(product.minorCategoryRank) !== null)) families.set(key, product)
  }
  return families
}

const imageOf = (product) => (product?.imageUrl && String(product.imageUrl).trim()) || null

/** Top10 rises and falls of parent identities against the previous day's stored rows. */
export function rankMovers(today, prior) {
  const todayByFamily = familyRanks(today), priorByFamily = familyRanks(prior)
  const rises = [], falls = []
  for (const asin of new Set([...priorByFamily.keys(), ...todayByFamily.keys()])) {
    const todayRow = todayByFamily.get(asin), priorRow = priorByFamily.get(asin)
    const current = todayRow ? comparisonRank(todayRow.minorCategoryRank) : OUTSIDE_RANK
    const priorRank = priorRow ? comparisonRank(priorRow.minorCategoryRank) : OUTSIDE_RANK
    if (current === null || priorRank === null) continue
    const delta = priorRank - current
    if (delta === 0) continue
    const mover = {
      asin, prior: priorRank, current, delta, direction: delta > 0 ? 'up' : 'down',
      imageUrl: imageOf(todayRow) || imageOf(priorRow),
      brand: (todayRow?.brand || '').trim() || (priorRow?.brand || '').trim() || null,
    }
    if (delta > 0) rises.push(mover)
    else falls.push(mover)
  }
  const order = (rise) => (a, b) => (rise ? b.delta - a.delta : a.delta - b.delta) ||
    (a.current ?? OUTSIDE_RANK) - (b.current ?? OUTSIDE_RANK) ||
    (a.prior ?? OUTSIDE_RANK) - (b.prior ?? OUTSIDE_RANK) ||
    (a.asin < b.asin ? -1 : a.asin > b.asin ? 1 : 0)
  return { rises: rises.sort(order(true)).slice(0, MOVER_LIMIT), falls: falls.sort(order(false)).slice(0, MOVER_LIMIT) }
}

/** `new` = entered the list; `out` = left it; otherwise null. */
export function moverEntry(mover) {
  if (mover.prior === OUTSIDE_RANK && mover.current !== OUTSIDE_RANK && mover.current !== null) return 'new'
  if (mover.current === OUTSIDE_RANK && mover.prior !== null && mover.prior !== OUTSIDE_RANK) return 'out'
  return null
}

/** A real 1..100, otherwise the explicit "not ranked" wording instead of a fake 101. */
export function moverRankText(rank, side) {
  if (rank === null || rank === undefined) return '未知'
  if (rank === OUTSIDE_RANK) return side === 'prior' ? '未进' : '未在榜单'
  return String(rank)
}

export function moverDeltaText(mover) {
  return `${mover.delta > 0 ? '↑' : '↓'}${Math.abs(mover.delta)}`
}

/** Cell text of the 变化 column; a dash of "unchanged" is never allowed to mean "not compared". */
export function movementCell(movement, note, hasAsin) {
  if (!hasAsin) return { kind: 'unknown', text: '未知', label: '该行没有 ASIN，无法对比' }
  if (note) return { kind: 'pending', text: '待比较', label: note }
  if (!movement) return { kind: 'pending', text: '待比较', label: '正在读取前一业务日快照' }
  if (movement.kind === 'up') return { kind: 'up', text: `↑${movement.delta}`, label: `前一日 #${moverRankText(movement.prior, 'prior')} → 当日 #${moverRankText(movement.current, 'current')}` }
  if (movement.kind === 'down') return { kind: 'down', text: `↓${movement.delta}`, label: `前一日 #${moverRankText(movement.prior, 'prior')} → 当日 #${moverRankText(movement.current, 'current')}` }
  if (movement.kind === 'same') return { kind: 'same', text: '—', label: movement.prior === OUTSIDE_RANK ? '两日均未在榜单' : `排名不变 #${moverRankText(movement.current, 'current')}` }
  if (movement.kind === 'new') return { kind: 'new', text: '新增', label: `前一日未在榜单，当日 #${moverRankText(movement.current, 'current')}` }
  const label = movement.reason === 'todayRank' ? '当日排名未知' : movement.reason === 'priorRank' ? '前一日排名未知' : '当日未在榜单'
  return { kind: 'unknown', text: '未知', label }
}

/** Complete snapshots of exactly the previous business day with the same identity, latest published first. */
export function baselineCandidates(snapshots, current, businessDate) {
  const published = (snapshot) => {
    const value = snapshot?.publishedAt ? Date.parse(snapshot.publishedAt) : NaN
    return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY
  }
  return (snapshots || [])
    .filter(snapshot => snapshot.businessDate === businessDate && snapshot.completeness === 'complete' && sameRankIdentity(snapshot, current))
    .sort((a, b) => published(b) - published(a) || (a.snapshotId < b.snapshotId ? -1 : a.snapshotId > b.snapshotId ? 1 : 0))
}

/** A comparison needs a complete detail whose rows match its own metadata. */
export function isComparable(detail) {
  return detail?.completeness === 'complete' && Array.isArray(detail.products) && detail.products.length === Number(detail.productCount)
}

export const previousBusinessDay = businessDate => (isIsoDate(businessDate) ? addDays(businessDate, -1) : '')
