// Top100 rank-movement checks (narrow, offline, SYNTHETIC data only): the 变化 column semantics, the rise/drop lists and
// the previous-business-day baseline contract (identity, completeness, pagination, determinism). No network, no DOM.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { t } from '../src/i18n'
import type { Top100Product, Top100Snapshot, Top100SnapshotDetail, Top100SnapshotPage } from '../src/types/operations'
import {
  OUTSIDE_RANK,
  baselineCandidates,
  comparisonRank,
  isComparable,
  moverDeltaText,
  moverEntry,
  moverImageUrl,
  moverRankText,
  rankMovers,
  rankMovementCell,
  rankMovementIndex,
  rankMovementOf,
  resolveRankBaseline,
  rowsByAsin,
} from '../src/views/operations/top100/top100Compare'
import { buildDisplayRows, groupFamilies, sortByMinorRank } from '../src/views/operations/top100/top100Format'

let seq = 0
const row = (asin: string | null, minorCategoryRank: number | null, overrides: Partial<Top100Product> = {}): Top100Product => {
  seq += 1
  return {
    position: seq,
    rank: null,
    majorCategoryRank: 100,
    minorCategoryRank,
    minorCategoryName: 'SYN minor',
    imageUrl: null,
    asin,
    asinUrl: null,
    brand: null,
    price: '1.00',
    currency: 'GBP',
    rating: '4.5',
    reviewCount: 1,
    listedAt: null,
    listingDays: null,
    fulfillment: null,
    hasAPlus: null,
    hasVideo: null,
    parentAsin: null,
    parentMonthlySales: null,
    childSales30d: null,
    ...overrides,
  }
}

const meta = (overrides: Partial<Top100Snapshot> = {}): Top100Snapshot => ({
  snapshotId: 'SYN-S-PREV',
  projectId: 'SYN-PA',
  siteCode: 'UK',
  businessDate: '2026-10-27',
  configId: 'SYN-C1',
  categoryLabel: 'SYN category',
  categoryNodeId: 'SYN-NODE',
  categoryPath: null,
  providerId: 'sellersprite',
  providerName: 'SYN provider',
  interfaceId: 'sellersprite:asin_list',
  rankKind: 'subCategoryBsrRank',
  expectedCount: 2,
  productCount: 2,
  pageCount: 1,
  collectedAt: '2026-10-27T09:01:00+08:00',
  publishedAt: '2026-10-27T09:02:00+08:00',
  runId: 'SYN-R1',
  completeness: 'complete',
  ...overrides,
})

const detailOf = (products: Top100Product[], overrides: Partial<Top100SnapshotDetail> = {}): Top100SnapshotDetail => ({
  ...meta({ productCount: products.length, expectedCount: products.length, ...overrides }),
  currency: 'GBP',
  products,
})

const pageOf = (snapshots: Top100Snapshot[], offset = 0, hasMore = false): Top100SnapshotPage => ({
  snapshots,
  limit: 20,
  offset,
  hasMore,
  businessDate: '2026-10-27',
  asOf: null,
})

/** Records every list offset asked for, so pagination is observable. */
function fakeDeps(pages: Top100SnapshotPage[], details: Record<string, Top100SnapshotDetail>) {
  const offsets: number[] = []
  const fetched: string[] = []
  return {
    offsets,
    fetched,
    deps: {
      list: async (offset: number): Promise<Top100SnapshotPage> => {
        offsets.push(offset)
        const page = pages.find((item) => item.offset === offset)
        if (!page) throw new Error(`SYN unexpected offset ${offset}`)
        return page
      },
      detail: async (snapshotId: string): Promise<Top100SnapshotDetail> => {
        fetched.push(snapshotId)
        const found = details[snapshotId]
        if (!found) throw new Error(`SYN unexpected snapshot ${snapshotId}`)
        return found
      },
    },
  }
}

const priorOf = (rows: Top100Product[]): ReadonlyMap<string, Top100Product> => rowsByAsin(sortByMinorRank(rows))

describe('top100 movement: 变化 column', () => {
  it('shows ⬆️n when the small-category rank improved, ⬇️n when it dropped, and "-" only when unchanged', () => {
    const up = rankMovementOf(row('B0SYNUP0001', 40), priorOf([row('B0SYNUP0001', 80)]))
    assert.deepEqual(up, { kind: 'up', delta: 40, prior: 80, current: 40 })
    assert.equal(rankMovementCell(up, null, true).text, '⬆️40')

    const down = rankMovementOf(row('B0SYNDOWN01', 90), priorOf([row('B0SYNDOWN01', 20)]))
    assert.deepEqual(down, { kind: 'down', delta: 70, prior: 20, current: 90 })
    assert.equal(rankMovementCell(down, null, true).text, '⬇️70')

    const same = rankMovementOf(row('B0SYNSAME01', 20), priorOf([row('B0SYNSAME01', 20)]))
    assert.deepEqual(same, { kind: 'same', prior: 20, current: 20 })
    assert.equal(rankMovementCell(same, null, true).text, '-')

    // Parent monthly sales are absent in V2 snapshots; movement still comes from the subcategory BSR rank.
    const noParentSales = rankMovementOf(
      row('B0SYNNOP001', 40, { parentMonthlySales: null, childSales30d: null }),
      priorOf([row('B0SYNNOP001', 80, { parentMonthlySales: null, childSales30d: null })]),
    )
    assert.deepEqual(noParentSales, { kind: 'up', delta: 40, prior: 80, current: 40 })
  })

  it('marks an ASIN absent from yesterday as 新增 (the arithmetic 101 is never displayed as a rank)', () => {
    const movement = rankMovementOf(row('B0SYNNEW001', 80), priorOf([row('B0SYNOLD001', 5)]))
    assert.deepEqual(movement, { kind: 'new', current: 80 })
    assert.equal(rankMovementCell(movement, null, true).text, '新增')

    const { rises } = rankMovers([row('B0SYNNEW001', 80)], [row('B0SYNOLD001', 5)])
    assert.equal(rises.length, 1)
    assert.deepEqual([rises[0].asin, rises[0].prior, rises[0].current, rises[0].delta], ['B0SYNNEW001', OUTSIDE_RANK, 80, 21])
    assert.equal(rises[0].delta, 21, 'absent yesterday = place 101 for arithmetic only')
    assert.equal(moverRankText(rises[0].prior, 'prior'), '未进')
    assert.equal(moverRankText(rises[0].current, 'current'), '80')
  })

  it('reports yesterday 20 -> not in today as ⬇️81 and never shows a real 101', () => {
    const { falls } = rankMovers([row('B0SYNKEPT01', 1)], [row('B0SYNGONE01', 20), row('B0SYNKEPT01', 1)])
    assert.deepEqual([falls.length, falls[0].asin, falls[0].delta, falls[0].direction], [1, 'B0SYNGONE01', -81, 'down'])
    assert.equal(moverRankText(falls[0].current, 'current'), '未在榜单')
    assert.equal(moverRankText(falls[0].prior, 'prior'), '20')
  })

  it('treats a rank above 100 as outside and null / non-positive / non-integer as unknown (not absent, not 101)', () => {
    assert.equal(comparisonRank(100), 100)
    assert.equal(comparisonRank(101), OUTSIDE_RANK)
    assert.equal(comparisonRank(150), OUTSIDE_RANK)
    for (const bad of [null, 0, -3, 2.5, Number.NaN]) assert.equal(comparisonRank(bad), null)

    // Today 150 (outside) with yesterday 90 is a real drop of 11 and still shows ⬇️11 in the column.
    const dropped = rankMovementOf(row('B0SYNOUT001', 150), priorOf([row('B0SYNOUT001', 90)]))
    assert.deepEqual(dropped, { kind: 'down', delta: 11, prior: 90, current: OUTSIDE_RANK })
    assert.equal(rankMovementCell(dropped, null, true).text, '⬇️11')
    // Yesterday 150 (outside the list) with today 90: yesterday's list did not contain that ASIN, so the 变化 column shows
    // 新增 exactly like an absent ASIN, while the rise list still counts place 101 -> 90 as ⬆️11.
    const entered = rankMovementOf(row('B0SYNOUT002', 90), priorOf([row('B0SYNOUT002', 150)]))
    assert.deepEqual(entered, { kind: 'new', current: 90 })
    const enteredCell = rankMovementCell(entered, null, true)
    assert.deepEqual([enteredCell.kind, enteredCell.text], ['new', '新增'])
    const { rises: enteredRises } = rankMovers([row('B0SYNOUT002', 90)], [row('B0SYNOUT002', 150)])
    assert.equal(enteredRises.length, 1)
    assert.deepEqual([enteredRises[0].prior, enteredRises[0].current, enteredRises[0].delta], [OUTSIDE_RANK, 90, 11])
    assert.equal(moverDeltaText(enteredRises[0]), '⬆️11')
    // Both outside: no rank movement, but never a fake 1..100 number either.
    assert.deepEqual(rankMovementOf(row('B0SYNOUT003', 150), priorOf([row('B0SYNOUT003', 160)])), { kind: 'same', prior: OUTSIDE_RANK, current: OUTSIDE_RANK })
    // Unknown today / unknown yesterday stay unknown.
    assert.deepEqual(rankMovementOf(row('B0SYNUNK001', null), priorOf([row('B0SYNUNK001', 20)])), { kind: 'unknown', reason: 'todayRank' })
    assert.deepEqual(rankMovementOf(row('B0SYNUNK002', 20), priorOf([row('B0SYNUNK002', null)])), { kind: 'unknown', reason: 'priorRank' })
    // Absent yesterday AND outside today is not a new entry.
    assert.deepEqual(rankMovementOf(row('B0SYNUNK003', 150), new Map()), { kind: 'unknown', reason: 'outsideToday' })

    const unknown = rankMovementCell(rankMovementOf(row('B0SYNUNK004', 0), priorOf([row('B0SYNUNK004', 20)])), null, true)
    assert.deepEqual([unknown.kind, unknown.text], ['unknown', '未知'])
    assert.notEqual(unknown.text, '-', 'unknown must not look like "unchanged"')
  })

  it('keeps "unchanged" and "not compared" visibly distinct, and a row without ASIN is unknown', () => {
    const unchanged = rankMovementCell({ kind: 'same', prior: 5, current: 5 }, null, true)
    const loading = rankMovementCell(undefined, null, true)
    const noBaseline = rankMovementCell(undefined, '暂无昨日完整榜单/无法比较', true)
    const noAsin = rankMovementCell({ kind: 'same', prior: 5, current: 5 }, null, false)
    assert.equal(unchanged.text, '-')
    assert.notEqual(loading.kind, 'same')
    assert.equal(loading.text, '待对比')
    assert.equal(noBaseline.text, '待对比')
    assert.equal(noBaseline.label, '暂无昨日完整榜单/无法比较')
    assert.deepEqual([noAsin.kind, noAsin.text], ['unknown', '未知'])
  })

  it('matches by ASIN only: a repeated ASIN uses the first row in table order, and each variant keeps its own change', () => {
    const priorRows = [row('B0SYNDUP001', 50), row('B0SYNDUP001', 7)]
    const prior = priorOf(priorRows)
    assert.equal(prior.get('B0SYNDUP001')?.minorCategoryRank, 7, 'table order keeps the better rank first')

    // Two variants of ONE parent at the same rank fold into one family; the representative and the child each show their
    // own ASIN's movement (the family never gets an invented change).
    const today = sortByMinorRank([
      row('B0SYNVAR001', 3, { parentAsin: 'B0PARENT01', position: 1 }),
      row('B0SYNVAR002', 3, { parentAsin: 'B0PARENT01', position: 2 }),
    ])
    const priorVariants = [row('B0SYNVAR001', 9, { parentAsin: 'B0PARENT01' }), row('B0SYNVAR002', 30, { parentAsin: 'B0PARENT01' })]
    const index = rankMovementIndex(today, priorVariants)
    assert.deepEqual(index.get('B0SYNVAR001'), { kind: 'up', delta: 6, prior: 9, current: 3 })
    assert.deepEqual(index.get('B0SYNVAR002'), { kind: 'up', delta: 27, prior: 30, current: 3 })

    const families = groupFamilies(today)
    const collapsed = buildDisplayRows(families, new Set())
    assert.equal(collapsed.length, 1)
    assert.ok(collapsed[0].kind === 'collapsed')
    assert.equal(collapsed[0].product.asin, 'B0SYNVAR001')
    const expanded = buildDisplayRows(families, new Set([collapsed[0].family.key]))
    const shown = expanded.flatMap((item) => (item.kind === 'child' ? [item.product.asin] : []))
    assert.deepEqual(shown, ['B0SYNVAR001', 'B0SYNVAR002'])
  })
})

describe('top100 movers: 上升排名 / 跌落榜', () => {
  it('sorts rises by gain and drops by loss, breaks ties deterministically and keeps at most 10 each', () => {
    const today: Top100Product[] = []
    const prior: Top100Product[] = []
    for (let i = 0; i < 12; i += 1) {
      today.push(row(`B0SYNRISE${String(i).padStart(2, '0')}`, 10))
      prior.push(row(`B0SYNRISE${String(i).padStart(2, '0')}`, 10 + 30 + i))
    }
    const { rises } = rankMovers(today, prior)
    assert.equal(rises.length, 10, 'at most 10 rises')
    assert.deepEqual(rises.map((mover) => mover.delta), [41, 40, 39, 38, 37, 36, 35, 34, 33, 32])
    assert.ok(rises.every((mover) => mover.direction === 'up' && mover.delta > 0))

    // Equal gains: the smaller current rank wins, then the prior rank, then the ASIN.
    const ties = rankMovers(
      [row('B0SYNTIE002', 40), row('B0SYNTIE001', 40), row('B0SYNTCUR01', 20), row('B0SYNTCUR02', 30)],
      [row('B0SYNTIE002', 60), row('B0SYNTIE001', 60), row('B0SYNTCUR01', 40), row('B0SYNTCUR02', 50)],
    ).rises
    assert.deepEqual(ties.map((mover) => mover.asin), ['B0SYNTCUR01', 'B0SYNTCUR02', 'B0SYNTIE001', 'B0SYNTIE002'])

    // Drops are ordered by loss descending: an ASIN that vanished from today (place 101 in the arithmetic) first.
    const falls = rankMovers([row('B0SYNKEEP01', 1)], [row('B0SYNKEEP01', 1), row('B0SYNDROP01', 2), row('B0SYNDROP02', 30)]).falls
    assert.deepEqual(falls.map((mover) => [mover.asin, mover.delta]), [['B0SYNDROP01', -99], ['B0SYNDROP02', -71]])
    assert.equal(moverRankText(falls[0].current, 'current'), '未在榜单', 'the arithmetic 101 is never displayed as a rank')
  })

  it('never turns an unknown rank into a mover', () => {
    const { rises, falls } = rankMovers([row('B0SYNUNK101', null), row('B0SYNUNK102', 5)], [row('B0SYNUNK101', 9), row('B0SYNUNK102', null)])
    assert.deepEqual([rises.length, falls.length], [0, 0])
  })
})

describe('top100 baseline: previous business day contract', () => {
  const current = detailOf([row('B0SYNTODAY1', 40)], { snapshotId: 'SYN-S-NOW', businessDate: '2026-10-28', productCount: 1, expectedCount: 1 })

  it('accepts only COMPLETE snapshots of exactly the previous day with the same category/source/interface/rank kind', () => {
    const earlierDay = meta({ snapshotId: 'SYN-S-OLD', businessDate: '2026-10-25' })
    const partial = meta({ snapshotId: 'SYN-S-PART', completeness: 'partial' })
    const otherNode = meta({ snapshotId: 'SYN-S-NODE', categoryNodeId: 'SYN-NODE2' })
    const otherProvider = meta({ snapshotId: 'SYN-S-PROV', providerId: 'sorftime-legacy' })
    const otherInterface = meta({ snapshotId: 'SYN-S-IFACE', interfaceId: 'sorftime-legacy:category_products' })
    const historicalInterface = meta({ snapshotId: 'SYN-S-HIST', interfaceId: 'sellersprite:product_research' })
    const otherRankKind = meta({ snapshotId: 'SYN-S-RANK', rankKind: 'bestSellers' })
    const good = meta({ snapshotId: 'SYN-S-GOOD' })
    const ordered = baselineCandidates([earlierDay, partial, otherNode, otherProvider, otherInterface, historicalInterface, otherRankKind, good], current, '2026-10-27')
    assert.deepEqual(ordered.map((item) => item.snapshotId), ['SYN-S-GOOD'])
  })

  it('picks the latest published candidate and breaks a publishedAt tie by snapshotId', () => {
    const older = meta({ snapshotId: 'SYN-S-A', publishedAt: '2026-10-27T09:00:00+08:00' })
    const newer = meta({ snapshotId: 'SYN-S-B', publishedAt: '2026-10-27T11:00:00+08:00' })
    const twin = meta({ snapshotId: 'SYN-S-C', publishedAt: '2026-10-27T11:00:00+08:00' })
    const unknownTime = meta({ snapshotId: 'SYN-S-D', publishedAt: null })
    assert.deepEqual(
      baselineCandidates([older, newer, twin, unknownTime], current, '2026-10-27').map((item) => item.snapshotId),
      ['SYN-S-B', 'SYN-S-C', 'SYN-S-A', 'SYN-S-D'],
    )
  })

  it('pages through the whole previous day so an incomplete/non-matching first candidate cannot fake "no baseline"', async () => {
    const firstPage = pageOf(
      [meta({ snapshotId: 'SYN-S-PART', completeness: 'partial' }), meta({ snapshotId: 'SYN-S-NODE', categoryNodeId: 'SYN-NODE9' })],
      0,
      true,
    )
    const secondPage = pageOf([meta({ snapshotId: 'SYN-S-GOOD' })], 2, false)
    const good = detailOf([row('B0SYNPREV01', 80)], { snapshotId: 'SYN-S-GOOD', productCount: 1, expectedCount: 1 })
    const fake = fakeDeps([firstPage, secondPage], { 'SYN-S-GOOD': good })
    const result = await resolveRankBaseline(current, fake.deps, new AbortController().signal)
    assert.deepEqual(fake.offsets, [0, 2], 'every page of that day is read; offsets follow the returned page size')
    assert.equal(result.state, 'ready')
    assert.ok(result.state === 'ready' && result.snapshot.snapshotId === 'SYN-S-GOOD')
    assert.deepEqual(fake.fetched, ['SYN-S-GOOD'], 'only the chosen baseline detail is fetched')
  })

  it('skips a candidate whose detail disagrees with its metadata and falls back to the next complete one', async () => {
    const inconsistent = detailOf([row('B0SYNPREV01', 80)], { snapshotId: 'SYN-S-BAD', productCount: 3, expectedCount: 1 })
    const good = detailOf([row('B0SYNPREV02', 90)], { snapshotId: 'SYN-S-GOOD2', productCount: 1, expectedCount: 1 })
    const fake = fakeDeps(
      [pageOf([meta({ snapshotId: 'SYN-S-BAD', publishedAt: '2026-10-27T12:00:00+08:00' }), meta({ snapshotId: 'SYN-S-GOOD2' })])],
      { 'SYN-S-BAD': inconsistent, 'SYN-S-GOOD2': good },
    )
    const result = await resolveRankBaseline(current, fake.deps, new AbortController().signal)
    assert.ok(result.state === 'ready' && result.snapshot.snapshotId === 'SYN-S-GOOD2')
    assert.deepEqual(fake.fetched, ['SYN-S-BAD', 'SYN-S-GOOD2'])
  })

  it('reports "missing" only when the whole day really holds no complete matching snapshot', async () => {
    const fake = fakeDeps([pageOf([meta({ snapshotId: 'SYN-S-PART', completeness: 'partial' })])], {})
    assert.deepEqual(await resolveRankBaseline(current, fake.deps, new AbortController().signal), { state: 'missing' })

    const empty = fakeDeps([pageOf([])], {})
    assert.deepEqual(await resolveRankBaseline(current, empty.deps, new AbortController().signal), { state: 'missing' })
    assert.deepEqual(empty.offsets, [0])
  })

  it('throws on a read failure instead of reporting "no baseline"', async () => {
    const failing = {
      list: async (): Promise<Top100SnapshotPage> => {
        throw new Error('SYN read failed')
      },
      detail: async (): Promise<Top100SnapshotDetail> => {
        throw new Error('SYN must not be called')
      },
    }
    await assert.rejects(() => resolveRankBaseline(current, failing, new AbortController().signal), /SYN read failed/)
  })

  it('compares only complete, row-consistent snapshots on both sides', () => {
    assert.equal(isComparable(detailOf([row('B0SYNOK0001', 1)])), true)
    assert.equal(isComparable(detailOf([row('B0SYNOK0001', 1)], { completeness: 'partial' })), false)
    assert.equal(isComparable(detailOf([row('B0SYNOK0001', 1)], { productCount: 2 })), false, 'detail rows must match metadata')
  })

  it('has the movement labels in both locale tables (no undefined placeholder)', () => {
    assert.equal(t('ops.t100.movement.up', { n: '40' }), '⬆️40')
    assert.equal(t('ops.t100.movement.down', { n: '81' }), '⬇️81')
    assert.equal(t('ops.t100.movement.new'), '新增')
    assert.equal(t('ops.t100.movers.priorOut'), '未进')
    assert.equal(t('ops.t100.movers.currentOut'), '未在榜单')
    assert.equal(t('ops.t100.compare.noBaseline'), '暂无昨日完整榜单/无法比较')
    assert.equal(t('ops.t100.col.change'), '变化')
  })
})

describe('top100 movers: product images and family ranking', () => {
  it('takes the image from the current row, falls back to the previous row (dropped products) and never invents one', () => {
    const today = [row('B0SYNIMG0001', 10, { imageUrl: 'https://img.example/now.jpg' }), row('B0SYNIMG0002', 5, { imageUrl: '   ' }), row('B0SYNIMG0003', 20)]
    const prior = [
      row('B0SYNIMG0001', 30, { imageUrl: 'https://img.example/old.jpg' }),
      row('B0SYNIMG0002', 25, { imageUrl: 'https://img.example/prior2.jpg' }),
      row('B0SYNIMG0003', 40),
      row('B0SYNGONE001', 12, { imageUrl: 'https://img.example/gone.jpg' }),
      row('B0SYNGONE002', 15),
    ]
    const { rises, falls } = rankMovers(today, prior)
    const byAsin = new Map([...rises, ...falls].map((mover) => [mover.asin, mover]))
    assert.equal(byAsin.get('B0SYNIMG0001')?.imageUrl, 'https://img.example/now.jpg', 'current snapshot row wins')
    assert.equal(byAsin.get('B0SYNIMG0002')?.imageUrl, 'https://img.example/prior2.jpg', 'blank current image falls back to the prior row')
    assert.equal(byAsin.get('B0SYNIMG0003')?.imageUrl, null, 'no image anywhere stays null')
    assert.equal(byAsin.get('B0SYNGONE001')?.imageUrl, 'https://img.example/gone.jpg', 'a dropped product uses its prior-day image')
    assert.equal(byAsin.get('B0SYNGONE001')?.current, OUTSIDE_RANK)
    assert.equal(byAsin.get('B0SYNGONE002')?.imageUrl, null)
    assert.equal(moverImageUrl(undefined, undefined), null)
  })

  it('tags entering / leaving families without printing arithmetic rank 101', () => {
    const { rises, falls } = rankMovers(
      [row('B0SYNSCALE01', 50), row('B0SYNSCALE02', 90), row('B0SYNSCALE03', 3)],
      [row('B0SYNSCALE01', 60), row('B0SYNSCALE02', 40), row('B0SYNGONE003', 20)],
    )
    assert.deepEqual(rises.map((mover) => [mover.asin, mover.delta]), [['B0SYNSCALE03', 98], ['B0SYNSCALE01', 10]])
    assert.deepEqual(falls.map((mover) => [mover.asin, mover.delta]), [['B0SYNGONE003', -81], ['B0SYNSCALE02', -50]])
    assert.deepEqual([moverEntry(rises[0]), moverEntry(rises[1]), moverEntry(falls[0]), moverEntry(falls[1])], ['new', null, 'out', null])
    assert.equal(moverRankText(rises[0].prior, 'prior'), '未进')
    assert.equal(moverRankText(falls[0].current, 'current'), '未在榜单')
  })
  it('five children of one parent take one Top10 place, using the best real rank on each day', () => {
    const family = 'B0PARENT01'
    const today = Array.from({ length: 5 }, (_, i) => row(`B0CHILD0${i}`, 10 + i, { parentAsin: family, brand: 'Current brand' }))
    const prior = Array.from({ length: 5 }, (_, i) => row(`B0CHILD0${i}`, 60 + i, { parentAsin: family, brand: 'Prior brand' }))
    const { rises, falls } = rankMovers(today, prior)
    assert.deepEqual(rises.map((entry) => [entry.asin, entry.prior, entry.current, entry.delta, entry.brand]), [[family, 60, 10, 50, 'Current brand']])
    assert.equal(falls.length, 0)
    const dropped = rankMovers([], prior).falls
    assert.deepEqual(dropped.map((entry) => [entry.asin, entry.prior, entry.current]), [[family, 60, OUTSIDE_RANK]])
    const unknown = rankMovers([row('B0CHILD00', null, { parentAsin: family })], prior)
    assert.equal(unknown.rises.length + unknown.falls.length, 0, 'an unknown current family rank is not a drop')
    const noParent = rankMovers([row('B0NOFAM001', 10)], [row('B0NOFAM001', 30)])
    assert.equal(noParent.rises[0].asin, 'B0NOFAM001')
  })
})

it('movers use the real current brand, fall back to the prior brand, and keep missing brands null', () => {
  const current = [row('A', 2, { brand: 'Current brand' }), row('B', 3), row('C', 4)]
  const prior = [row('A', 20, { brand: 'Old brand' }), row('B', 30, { brand: 'Prior brand' }), row('C', 40)]
  const brands = new Map(rankMovers(current, prior).rises.map(mover => [mover.asin, mover.brand]))
  assert.equal(brands.get('A'), 'Current brand')
  assert.equal(brands.get('B'), 'Prior brand')
  assert.equal(brands.get('C'), null)
})
