import type { BaAsinSite12mRow, BaMeta, BaTabId, BaTabResponseMap } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import ParetoTab from './ParetoTab.vue'
import type { BaActionItem } from './baUiTypes'
import type { BaNavParams, BaTabDefinition, BaViewState } from './tabRegistry'

export const PARETO_CAUSES = ['怎么都亏', '两者都要改', '只因广告', '只因退款', '任一改善即可'] as const
export type ParetoLossCause = (typeof PARETO_CAUSES)[number]
export type ParetoClass = 'A' | 'B' | 'C'
export type ParetoClearanceState = 'clearance' | 'incomplete' | null

export interface ParetoItem {
  asin: string
  site: string
  title: string
  manager: string
  sales: number
  units: number
  profit: number
  ad: number
  refund: number
  ad_sales: number
  monthProfits: [number | null, number | null, number | null]
  lastMonthProfit: number | null
  clearanceSites: string[]
  incompleteSites: string[]
  hiddenSites: string[]
  hiddenLoss: number
  siteRows: BaAsinSite12mRow[]
  cls: ParetoClass
  cumShare: number
  margin: number | null
  cause: ParetoLossCause | null
  action: string
  flagText: string
}

export interface ParetoSiteMixRow {
  site: string
  A: number
  B: number
  C: number
  total: number
  profit: number
}

export interface ParetoClassSummary {
  count: number
  sales: number
  profit: number
  loss: number
}

export interface ParetoMatrixBucket {
  count: number
  sales: number
  profit: number
}

export interface ParetoSummary {
  A: ParetoClassSummary
  B: ParetoClassSummary
  C: ParetoClassSummary
  clearance: number
  incomplete: number
  hiddenLoss: number
}

export interface ParetoComputed {
  site: string
  manager: string
  managers: string[]
  clearanceMonths: string[]
  monthKeys: readonly `p_${string}`[]
  items: ParetoItem[]
  siteMix: ParetoSiteMixRow[]
  totalSales: number
  totalProfit: number
  top3Share: number
  top10Share: number
  n50: number
  matrix: Record<ParetoClass, { pos: ParetoMatrixBucket; neg: ParetoMatrixBucket }>
  hiddenSiteCount: number
  hiddenAsinCount: number
  summary: ParetoSummary
}

export interface ParetoFilterPatch {
  cls?: ParetoClass | null
  prof?: 'pos' | 'neg' | null
  causes?: ParetoLossCause[]
  flag?: 'clearance' | 'hidden' | null
}

export function lossCause(profit: number, ad: number, refund: number): ParetoLossCause | null {
  if (profit >= 0) return null
  if (profit + ad + refund < 0) return '怎么都亏'
  const fixAd = profit + ad >= 0
  const fixRef = profit + refund >= 0
  if (fixAd && fixRef) return '任一改善即可'
  if (fixAd) return '只因广告'
  if (fixRef) return '只因退款'
  return '两者都要改'
}

export function clearanceMonthKeys(meta?: BaMeta): { months: string[]; keys: `p_${string}`[] } {
  const months = (meta?.windows?.clearance_months ?? []).slice(-3)
  const keys = months.map((ym) => `p_${ym.replace('-', '_')}` as `p_${string}`)
  return { months, keys }
}

export function formatMonthSpanShort(months: readonly string[]): string {
  if (months.length === 0) return '近3月'
  const first = months[0]!
  const last = months[months.length - 1]!
  const m0 = Number.parseInt(first.slice(5, 7), 10)
  const m1 = Number.parseInt(last.slice(5, 7), 10)
  if (Number.isNaN(m0) || Number.isNaN(m1)) return `${first}~${last}`
  return m0 === m1 ? `${m0}月` : `${m0}–${m1}月`
}

export function formatMonthSpanFull(months: readonly string[]): string {
  if (months.length === 0) return '近 3 个完整月'
  const first = months[0]!
  const last = months[months.length - 1]!
  const y0 = first.slice(0, 4)
  const y1 = last.slice(0, 4)
  const m0 = Number.parseInt(first.slice(5, 7), 10)
  const m1 = Number.parseInt(last.slice(5, 7), 10)
  if (Number.isNaN(m0) || Number.isNaN(m1)) return `${first} ~ ${last}`
  if (y0 === y1) return m0 === m1 ? `${y0} 年 ${m0} 月` : `${y0} 年 ${m0}–${m1} 月`
  return `${y0} 年 ${m0} 月–${y1} 年 ${m1} 月`
}

export function rowClearance(
  r: BaAsinSite12mRow,
  monthKeys: readonly `p_${string}`[],
): ParetoClearanceState {
  if (!(r.profit < 0 && r.profit + r.ad + r.refund < 0)) return null
  if (monthKeys.length < 3) return null
  const p0 = r[monthKeys[0]!]
  const p1 = r[monthKeys[1]!]
  const p2 = r[monthKeys[2]!]
  if (
    r.months_present_last3 === 3 &&
    p0 != null &&
    p1 != null &&
    p2 != null &&
    p0 < 0 &&
    p1 < 0 &&
    p2 < 0
  ) {
    return 'clearance'
  }
  if (
    r.months_present_last3 < 3 &&
    (p0 == null || p0 < 0) &&
    (p1 == null || p1 < 0) &&
    (p2 == null || p2 < 0)
  ) {
    return 'incomplete'
  }
  return null
}

function actionFor(cls: ParetoClass, profit: number, cause: ParetoLossCause | null): string {
  if (cls === 'A') return profit >= 0 ? '保主力，看能否加量' : '先修复（看原因）'
  if (profit >= 0) return '维持'
  if (cause === '只因广告') return '压广告'
  if (cause === '只因退款') return '查退款原因'
  if (cause === '任一改善即可') return '先改容易的一项'
  if (cause === '两者都要改') return '广告和退款一起改'
  return '观察，满足条件转清仓'
}

function computeSiteAbc(allSrc: readonly BaAsinSite12mRow[], manager: string): ParetoSiteMixRow[] {
  const src = manager ? allSrc.filter((r) => r.manager === manager) : allSrc
  const bySite = new Map<string, BaAsinSite12mRow[]>()
  for (const r of src) {
    const list = bySite.get(r.site)
    if (list) list.push(r)
    else bySite.set(r.site, [r])
  }
  const rows: ParetoSiteMixRow[] = []
  for (const [st, group] of bySite.entries()) {
    const arr = [...group].sort((a, b) => ((b.sales || 0) - (a.sales || 0)) || a.asin.localeCompare(b.asin))
    let tot = 0
    let prof = 0
    for (const item of arr) {
      tot += item.sales || 0
      prof += item.profit || 0
    }
    let run = 0
    let A = 0
    let B = 0
    let C = 0
    for (const item of arr) {
      const cb = tot > 0 ? run / tot : 1
      const sv = item.sales || 0
      if (cb < 0.8) A += sv
      else if (cb < 0.95) B += sv
      else C += sv
      run += sv
    }
    rows.push({ site: st, A, B, C, total: tot, profit: prof })
  }
  return rows.sort((a, b) => b.total - a.total)
}

export function compute(
  data: BaTabResponseMap['pareto'],
  state?: Partial<BaViewState>,
): ParetoComputed {
  const site = state?.site || 'ALL'
  let manager = state?.params?.manager || ''
  const src = data.asin_site_12m || []
  const { months: clearanceMonths, keys: monthKeys } = clearanceMonthKeys(data.meta)
  const siteRows = site === 'ALL' ? src : src.filter((r) => r.site === site)

  const mgrSet = new Set<string>()
  for (const row of siteRows) {
    if (row.manager) mgrSet.add(row.manager)
  }
  const managers = [...mgrSet].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  if (manager && !mgrSet.has(manager)) manager = ''
  const filtered = manager ? siteRows.filter((r) => r.manager === manager) : siteRows

  let clearanceRows = 0
  let incompleteRows = 0
  const items: ParetoItem[] = []

  if (site === 'ALL') {
    const byAsin = new Map<string, ParetoItem>()
    for (const r of filtered) {
      let g = byAsin.get(r.asin)
      if (!g) {
        g = {
          asin: r.asin,
          site: 'ALL',
          title: r.title || '',
          manager: r.manager || '',
          sales: 0,
          units: 0,
          profit: 0,
          ad: 0,
          refund: 0,
          ad_sales: 0,
          monthProfits: [null, null, null],
          lastMonthProfit: null,
          clearanceSites: [],
          incompleteSites: [],
          hiddenSites: [],
          hiddenLoss: 0,
          siteRows: [],
          cls: 'C',
          cumShare: 0,
          margin: null,
          cause: null,
          action: '',
          flagText: '',
        }
        byAsin.set(r.asin, g)
      }
      g.sales += r.sales || 0
      g.units += r.units || 0
      g.profit += r.profit || 0
      g.ad += r.ad || 0
      g.refund += r.refund || 0
      g.ad_sales += r.ad_sales || 0
      if (!g.title && r.title) g.title = r.title
      if (!g.manager && r.manager) g.manager = r.manager
      for (let mIdx = 0; mIdx < 3; mIdx += 1) {
        const mk = monthKeys[mIdx]
        const mv = mk ? r[mk] : null
        if (mv != null) g.monthProfits[mIdx] = (g.monthProfits[mIdx] ?? 0) + mv
      }
      g.lastMonthProfit = g.monthProfits[2]
      const cs = rowClearance(r, monthKeys)
      if (cs === 'clearance') {
        g.clearanceSites.push(r.site)
        clearanceRows += 1
      } else if (cs === 'incomplete') {
        g.incompleteSites.push(r.site)
        incompleteRows += 1
      }
      g.siteRows.push(r)
    }
    for (const val of byAsin.values()) items.push(val)
  } else {
    for (const row of filtered) {
      const st = rowClearance(row, monthKeys)
      if (st === 'clearance') clearanceRows += 1
      else if (st === 'incomplete') incompleteRows += 1
      const mp: [number | null, number | null, number | null] = [
        monthKeys[0] ? (row[monthKeys[0]] ?? null) : null,
        monthKeys[1] ? (row[monthKeys[1]] ?? null) : null,
        monthKeys[2] ? (row[monthKeys[2]] ?? null) : null,
      ]
      items.push({
        asin: row.asin,
        site: row.site,
        title: row.title || '',
        manager: row.manager || '',
        sales: row.sales || 0,
        units: row.units || 0,
        profit: row.profit || 0,
        ad: row.ad || 0,
        refund: row.refund || 0,
        ad_sales: row.ad_sales || 0,
        monthProfits: mp,
        lastMonthProfit: mp[2],
        clearanceSites: st === 'clearance' ? [row.site] : [],
        incompleteSites: st === 'incomplete' ? [row.site] : [],
        hiddenSites: [],
        hiddenLoss: 0,
        siteRows: [row],
        cls: 'C',
        cumShare: 0,
        margin: null,
        cause: null,
        action: '',
        flagText: '',
      })
    }
  }

  items.sort((a, b) => (b.sales - a.sales) || a.asin.localeCompare(b.asin))

  let totalSales = 0
  let totalProfit = 0
  let hiddenLoss = 0
  let hiddenSiteCount = 0
  let hiddenAsinCount = 0
  for (const it of items) {
    totalSales += it.sales
    totalProfit += it.profit
  }

  const summary: ParetoSummary = {
    A: { count: 0, sales: 0, profit: 0, loss: 0 },
    B: { count: 0, sales: 0, profit: 0, loss: 0 },
    C: { count: 0, sales: 0, profit: 0, loss: 0 },
    clearance: clearanceRows,
    incomplete: incompleteRows,
    hiddenLoss: 0,
  }
  const matrix: Record<ParetoClass, { pos: ParetoMatrixBucket; neg: ParetoMatrixBucket }> = {
    A: { pos: { count: 0, sales: 0, profit: 0 }, neg: { count: 0, sales: 0, profit: 0 } },
    B: { pos: { count: 0, sales: 0, profit: 0 }, neg: { count: 0, sales: 0, profit: 0 } },
    C: { pos: { count: 0, sales: 0, profit: 0 }, neg: { count: 0, sales: 0, profit: 0 } },
  }

  let running = 0
  let n50 = 0
  for (let idx = 0; idx < items.length; idx += 1) {
    const it = items[idx]!
    const cumBefore = totalSales > 0 ? running / totalSales : 1
    it.cls = cumBefore < 0.8 ? 'A' : cumBefore < 0.95 ? 'B' : 'C'
    running += it.sales
    it.cumShare = totalSales > 0 ? running / totalSales : 0
    if (!n50 && it.cumShare >= 0.5) n50 = idx + 1
    it.margin = it.sales > 0 ? it.profit / it.sales : null
    it.cause = lossCause(it.profit, it.ad, it.refund)
    it.action = actionFor(it.cls, it.profit, it.cause)
    if (site === 'ALL' && it.profit > 0) {
      for (const sr of it.siteRows) {
        if ((sr.sales || 0) >= 5000 && (sr.profit || 0) < 0) {
          it.hiddenSites.push(sr.site)
          it.hiddenLoss += sr.profit
          hiddenLoss += sr.profit
          hiddenSiteCount += 1
        }
      }
      if (it.hiddenSites.length > 0) hiddenAsinCount += 1
    }
    const fp: string[] = []
    if (it.clearanceSites.length > 0) fp.push(`清仓候选:${it.clearanceSites.join('/')}`)
    if (it.incompleteSites.length > 0) fp.push(`数据不全:${it.incompleteSites.join('/')}`)
    if (it.hiddenSites.length > 0) fp.push(`整体赚此站亏:${it.hiddenSites.join('/')}`)
    it.flagText = fp.join(' ')

    const bkt = summary[it.cls]
    bkt.count += 1
    bkt.sales += it.sales
    bkt.profit += it.profit
    if (it.profit < 0) bkt.loss += 1
    const mb = matrix[it.cls][it.profit >= 0 ? 'pos' : 'neg']
    mb.count += 1
    mb.sales += it.sales
    mb.profit += it.profit
  }
  summary.hiddenLoss = Math.round(hiddenLoss)

  let top3Sales = 0
  let top10Sales = 0
  for (let t = 0; t < items.length && t < 10; t += 1) {
    if (t < 3) top3Sales += items[t]!.sales
    top10Sales += items[t]!.sales
  }

  const siteMix: ParetoSiteMixRow[] =
    site === 'ALL'
      ? (() => {
          const byS = new Map<string, ParetoSiteMixRow>()
          for (const it of items) {
            for (const sr of it.siteRows) {
              let b = byS.get(sr.site)
              if (!b) {
                b = { site: sr.site, A: 0, B: 0, C: 0, total: 0, profit: 0 }
                byS.set(sr.site, b)
              }
              const sv = sr.sales || 0
              b[it.cls] += sv
              b.total += sv
              b.profit += sr.profit || 0
            }
          }
          return [...byS.values()].sort((a, b) => b.total - a.total)
        })()
      : computeSiteAbc(src, manager)

  return {
    site,
    manager,
    managers,
    clearanceMonths,
    monthKeys,
    items,
    siteMix,
    totalSales,
    totalProfit,
    top3Share: totalSales > 0 ? top3Sales / totalSales : 0,
    top10Share: totalSales > 0 ? top10Sales / totalSales : 0,
    n50,
    matrix,
    hiddenSiteCount,
    hiddenAsinCount,
    summary,
  }
}

export function buildParetoActions(
  res: ParetoComputed,
  onFilter: (patch: ParetoFilterPatch) => void,
  go: (tab: BaTabId, params?: BaNavParams) => void,
): BaActionItem[] {
  const acts: BaActionItem[] = []
  const aLoss = res.items.filter((x) => x.cls === 'A' && x.profit < 0).sort((a, b) => a.profit - b.profit)
  if (aLoss.length > 0) {
    const sumAL = aLoss.reduce((s, x) => s + x.profit, 0)
    const sumAAd = aLoss.reduce((s, x) => s + x.ad, 0)
    const first = aLoss[0]!
    acts.push({
      tone: 'neg',
      tag: 'A类止血 · 亏损',
      money: `净亏 ${fmt.wan(sumAL)}`,
      title: `优先修复 ${aLoss.slice(0, 3).map((x) => x.asin).join('、')} 等 ${aLoss.length} 个亏损主力 A 品`,
      detail: `这批主力合计广告费 ${fmt.wan(sumAAd)}，首项 ${first.asin} 净亏 ${fmt.cny(first.profit)}（${first.cause || '亏损'}）。`,
      cta: '去算保本',
      onAction: () => go('breakeven', { q: first.asin }),
    })
  }

  const clrItems = res.items.filter((x) => x.clearanceSites.length > 0).sort((a, b) => a.profit - b.profit)
  if (clrItems.length > 0) {
    let clrLoss = 0
    const clrPairs: Array<{ label: string; p: number }> = []
    for (const it of res.items) {
      for (const sr of it.siteRows) {
        if (rowClearance(sr, res.monthKeys) === 'clearance') {
          clrLoss += sr.profit || 0
          clrPairs.push({ label: `${sr.asin}·${sr.site}`, p: sr.profit || 0 })
        }
      }
    }
    clrPairs.sort((a, b) => a.p - b.p)
    const fullSpan = formatMonthSpanFull(res.clearanceMonths)
    acts.push({
      tone: 'neg',
      tag: '清仓止损 · 连亏3月',
      money: `涉及 ${fmt.wan(clrLoss)}`,
      title: `将 ${clrPairs.slice(0, 3).map((x) => x.label).join('、')} 等 ${res.summary.clearance} 条清仓候选转入出清计划`,
      detail: `加回全部广告与退款仍亏，且 ${fullSpan}连续 3 个月净利为负。`,
      cta: '筛清仓品',
      onAction: () => onFilter({ flag: 'clearance' }),
    })
  }

  if (res.site === 'ALL' && res.summary.hiddenLoss < 0) {
    const hid = res.items.filter((x) => x.hiddenSites.length > 0).sort((a, b) => a.hiddenLoss - b.hiddenLoss)
    acts.push({
      tone: 'warn',
      tag: '单站止血 · 整体赚此站亏',
      money: `暗亏 ${fmt.wan(res.summary.hiddenLoss)}`,
      title: `单独压降 ${hid.slice(0, 3).map((x) => `${x.asin}(${x.hiddenSites.join('/')})`).join('、')} 的亏损站点投入`,
      detail: `全欧汇总盈利掩盖了 ${res.hiddenAsinCount} 个 ASIN 在 ${res.hiddenSiteCount} 个站点的失血（单站销 ≥¥5,000）。`,
      cta: '筛暗亏站',
      onAction: () => onFilter({ flag: 'hidden' }),
    })
  }

  const adFix = res.items
    .filter((x) => x.profit < 0 && (x.cause === '只因广告' || x.cause === '任一改善即可'))
    .sort((a, b) => a.profit - b.profit)
  if (adFix.length > 0) {
    const adLoss = adFix.reduce((s, x) => s + x.profit, 0)
    const adSpend = adFix.reduce((s, x) => s + x.ad, 0)
    acts.push({
      tone: 'warn',
      tag: '压广告可救',
      money: `广告 ${fmt.wan(adSpend)}`,
      title: `收紧 ${adFix.slice(0, 3).map((x) => x.asin).join('、')} 等 ${adFix.length} 个广告致亏品的投放上限`,
      detail: `这批商品合计净亏 ${fmt.wan(adLoss)}；加回广告费为理论改善上限（未扣除减投带来的订单损失），需逐步压降无效广告测试保本点。`,
      cta: '筛广告致亏',
      onAction: () => onFilter({ causes: ['只因广告', '任一改善即可'], cls: null, prof: 'neg' }),
    })
  }

  const refFix = res.items
    .filter((x) => x.profit < 0 && (x.cause === '只因退款' || x.cause === '两者都要改'))
    .sort((a, b) => b.refund - a.refund)
  if (refFix.length > 0) {
    const refAmt = refFix.reduce((s, x) => s + x.refund, 0)
    const first = refFix[0]!
    acts.push({
      tone: 'warn',
      tag: '高退货治理',
      money: `退款 ${fmt.wan(refAmt)}`,
      title: `核查 ${refFix.slice(0, 3).map((x) => x.asin).join('、')} 等 ${refFix.length} 个高退款亏损品的质量与描述`,
      detail: `首项 ${first.asin} 近 12 月退款高达 ${fmt.cny(first.refund)}。`,
      cta: '筛退款问题',
      onAction: () => onFilter({ causes: ['只因退款', '两者都要改'], cls: null, prof: 'neg' }),
    })
  }

  if (acts.length < 5) {
    const aWin = res.items.filter((x) => x.cls === 'A' && x.profit > 0).sort((a, b) => b.profit - a.profit)
    if (aWin.length > 0) {
      const winP = aWin.reduce((s, x) => s + x.profit, 0)
      const first = aWin[0]!
      acts.push({
        tone: 'pos',
        tag: '保主力 · 健康',
        money: `净利 ${fmt.wan(winP)}`,
        title: `严防 ${aWin.slice(0, 3).map((x) => x.asin).join('、')} 等 ${aWin.length} 个盈利 A 类王牌断货`,
        detail: `头名 ${first.asin} 单品贡献净利 ${fmt.wan(first.profit)}（利润率 ${fmt.pct(first.margin)}）。`,
        cta: '筛盈利A品',
        onAction: () => onFilter({ cls: 'A', prof: 'pos' }),
      })
    }
  }
  return acts.slice(0, 5)
}

const paretoTab: BaTabDefinition<'pareto', ParetoComputed> = {
  id: 'pareto',
  title: '二八分析',
  compute,
  component: ParetoTab,
}

export default paretoTab
