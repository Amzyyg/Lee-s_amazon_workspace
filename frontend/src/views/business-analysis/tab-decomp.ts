import type { BaSkuSitePeriodRow, BaTabId, BaTabResponseMap } from '../../api/businessAnalysis'
import type { BaPalette } from './baColors'
import { fmt } from './baFormat'
import DecompTab from './DecompTab.vue'
import type { BaActionItem } from './baUiTypes'
import type { BaNavParams, BaTabDefinition, BaViewState } from './tabRegistry'

export type DecompPartKey = 'ceased' | 'new' | 'fx' | 'price' | 'ad' | 'organic' | 'upo' | 'other'

export const DECOMP_PART_META: ReadonlyArray<{ key: DecompPartKey; label: string }> = [
  { key: 'ceased', label: '停售' },
  { key: 'new', label: '新品' },
  { key: 'fx', label: '汇率' },
  { key: 'price', label: '售价' },
  { key: 'ad', label: '广告单' },
  { key: 'organic', label: '自然单' },
  { key: 'upo', label: '每单件数' },
  { key: 'other', label: '其他' },
]

export const DECOMP_GROUP_LABELS: Record<string, string> = {
  star: '明星',
  cow: '老牛',
  potential: '潜力',
  dog: '瘦狗',
  new: '新品',
  ceased: '停售',
}

export type DecompParts = Record<DecompPartKey, number>

export interface DecompRow {
  sku: string
  site: string
  asins: string
  prev: number
  cur: number
  delta: number
  absDelta: number
  reason: string
  reasonKey: DecompPartKey
  reasonVal: number
  parts: DecompParts
}

export interface DecompSiteDriver {
  site: string
  prev: number
  cur: number
  delta: number
  parts: DecompParts
}

export interface DecompSummary {
  prev: number
  cur: number
  orders: [number, number]
  adOrders: [number, number]
  impressions: [number, number]
  parts: DecompParts
}

export interface DecompComputed {
  site: string
  params: Record<string, string>
  scopeLabel: string
  isDrilled: boolean
  isSkuDrill: boolean
  prev: number
  cur: number
  delta: number
  orders: [number, number]
  adOrders: [number, number]
  impressions: [number, number]
  clicks: [number, number]
  organicOrders: [number, number]
  parts: DecompParts
  siteDrivers: DecompSiteDriver[]
  rows: DecompRow[]
  top20: DecompRow[]
  totalRows: number
  summary: DecompSummary
}

function num(v: number | null | undefined): number {
  return v == null ? 0 : Number(v)
}

function emptyParts(): DecompParts {
  return { ceased: 0, new: 0, fx: 0, price: 0, ad: 0, organic: 0, upo: 0, other: 0 }
}

function rowGroup(r: BaSkuSitePeriodRow, marginLine: number): string | null {
  const cur = num(r.cur_sales)
  const prev = num(r.prev_sales)
  if (cur <= 0 && prev <= 0) return null
  if (prev <= 0) return 'new'
  if (cur <= 0) return 'ceased'
  const growth = cur / prev - 1
  const margin = num(r.cur_profit) / cur
  if (growth >= 0 && margin >= marginLine) return 'star'
  if (growth < 0 && margin >= marginLine) return 'cow'
  if (growth >= 0 && margin < marginLine) return 'potential'
  return 'dog'
}

export function partColor(key: DecompPartKey, palette: BaPalette): string {
  const idx = DECOMP_PART_META.findIndex((pm) => pm.key === key)
  return idx >= 0 ? (palette.series[idx % palette.series.length] ?? palette.neutral) : palette.neutral
}

export function reasonColor(label: string, palette: BaPalette): string {
  const idx = DECOMP_PART_META.findIndex((pm) => pm.label === label)
  return idx >= 0 ? (palette.series[idx % palette.series.length] ?? palette.neutral) : palette.neutral
}

export function compute(
  data: BaTabResponseMap['decomp'],
  state?: Partial<BaViewState>,
): DecompComputed {
  const site = state?.site || 'ALL'
  const params = state?.params || {}
  const marginLine = data.meta?.margin_line ?? 0.1
  const allRows = data.sku_site_periods || []

  let scoped: readonly BaSkuSitePeriodRow[]
  let scopeLabel = site === 'ALL' ? '全欧洲' : site
  const targetSite = params.site || (site !== 'ALL' ? site : '')

  if (params.sku && targetSite) {
    scoped = allRows.filter((r) => r.sku === params.sku && r.site === targetSite)
    scopeLabel = `${params.sku} · ${targetSite}`
  } else if (params.sku) {
    scoped = allRows.filter((r) => r.sku === params.sku)
    scopeLabel = `${params.sku} · 全欧洲`
  } else {
    scoped = site === 'ALL' ? allRows : allRows.filter((r) => r.site === site)
    if (params.group) {
      scoped = scoped.filter((r) => rowGroup(r, marginLine) === params.group)
      scopeLabel += ` · ${DECOMP_GROUP_LABELS[params.group] || params.group}`
    }
  }

  let prevTotal = 0
  let curTotal = 0
  let pOrders = 0
  let cOrders = 0
  let pAdOrders = 0
  let cAdOrders = 0
  let pImpr = 0
  let cImpr = 0
  let pClicks = 0
  let cClicks = 0
  const parts = emptyParts()
  const bySite = new Map<string, DecompSiteDriver>()
  const rows: DecompRow[] = []

  for (const r of scoped) {
    const prev = num(r.prev_sales)
    const cur = num(r.cur_sales)
    const po = num(r.prev_orders)
    const co = num(r.cur_orders)
    const pao = num(r.prev_ad_orders)
    const cao = num(r.cur_ad_orders)
    const pi = num(r.prev_impr)
    const ci = num(r.cur_impr)
    const pc = num(r.prev_clicks)
    const cc = num(r.cur_clicks)

    prevTotal += prev
    curTotal += cur
    pOrders += po
    cOrders += co
    pAdOrders += pao
    cAdOrders += cao
    pImpr += pi
    cImpr += ci
    pClicks += pc
    cClicks += cc

    const delta = cur - prev
    const rp = emptyParts()

    if (cur <= 0 && prev <= 0) {
      rp.other = delta
    } else if (cur <= 0) {
      rp.ceased = delta
    } else if (prev <= 0) {
      rp.new = delta
    } else {
      const prevLocal = num(r.prev_sales_local)
      const curLocal = num(r.cur_sales_local)
      const prevUnits = num(r.prev_units)
      const curUnits = num(r.cur_units)
      if (prevUnits > 0 && curUnits > 0 && po > 0 && co > 0 && prevLocal > 0 && curLocal > 0) {
        const r0 = prev / prevLocal
        const r1 = cur / curLocal
        const fx = curLocal * (r1 - r0)
        const p0 = prevLocal / prevUnits
        const p1 = curLocal / curUnits
        const upo0 = prevUnits / po
        const price = (p1 - p0) * curUnits * r0
        const ad = (cao - pao) * upo0 * p0 * r0
        const org = (co - cao - (po - pao)) * upo0 * p0 * r0
        const upo = cur - prev - fx - price - ad - org
        rp.fx = fx
        rp.price = price
        rp.ad = ad
        rp.organic = org
        rp.upo = upo
      } else {
        rp.other = delta
      }
    }

    let bestKey: DecompPartKey = 'other'
    let bestAbs = -1
    for (const pm of DECOMP_PART_META) {
      parts[pm.key] += rp[pm.key]
      if (Math.abs(rp[pm.key]) > bestAbs) {
        bestAbs = Math.abs(rp[pm.key])
        bestKey = pm.key
      }
    }
    const reason = DECOMP_PART_META.find((pm) => pm.key === bestKey)?.label ?? '其他'

    if (cur > 0 || prev > 0) {
      let sb = bySite.get(r.site)
      if (!sb) {
        sb = { site: r.site, prev: 0, cur: 0, delta: 0, parts: emptyParts() }
        bySite.set(r.site, sb)
      }
      sb.prev += prev
      sb.cur += cur
      sb.delta += delta
      for (const pm of DECOMP_PART_META) {
        sb.parts[pm.key] += rp[pm.key]
      }
      rows.push({
        sku: r.sku,
        site: r.site,
        asins: r.asins || '',
        prev,
        cur,
        delta,
        absDelta: Math.abs(delta),
        reason,
        reasonKey: bestKey,
        reasonVal: rp[bestKey],
        parts: rp,
      })
    }
  }

  rows.sort((a, b) => b.absDelta - a.absDelta)
  const siteDrivers = [...bySite.values()].sort((a, b) => b.cur - a.cur)

  return {
    site,
    params,
    scopeLabel,
    isDrilled: Boolean(params.sku || params.group),
    isSkuDrill: Boolean(params.sku && targetSite),
    prev: prevTotal,
    cur: curTotal,
    delta: curTotal - prevTotal,
    orders: [pOrders, cOrders],
    adOrders: [pAdOrders, cAdOrders],
    impressions: [pImpr, cImpr],
    clicks: [pClicks, cClicks],
    organicOrders: [pOrders - pAdOrders, cOrders - cAdOrders],
    parts,
    siteDrivers,
    rows,
    top20: rows.slice(0, 20),
    totalRows: rows.length,
    summary: {
      prev: Math.round(prevTotal),
      cur: Math.round(curTotal),
      orders: [Math.round(pOrders), Math.round(cOrders)],
      adOrders: [Math.round(pAdOrders), Math.round(cAdOrders)],
      impressions: [Math.round(pImpr), Math.round(cImpr)],
      parts: {
        ceased: Math.round(parts.ceased),
        new: Math.round(parts.new),
        fx: Math.round(parts.fx),
        price: Math.round(parts.price),
        ad: Math.round(parts.ad),
        organic: Math.round(parts.organic),
        upo: Math.round(parts.upo),
        other: Math.round(parts.other),
      },
    },
  }
}

export function buildDecompActions(
  res: DecompComputed,
  go: (tab: BaTabId, params?: BaNavParams) => void,
): BaActionItem[] {
  const acts: BaActionItem[] = []
  const orgDn = res.rows.filter((r) => r.parts.organic < -1000).sort((a, b) => a.parts.organic - b.parts.organic)
  if (orgDn.length > 0) {
    const orgSum = orgDn.reduce((s, r) => s + r.parts.organic, 0)
    const first = orgDn[0]!
    acts.push({
      tone: 'neg',
      tag: '自然流量下滑 · 预警',
      money: fmt.wan(orgSum),
      title: `优先排查 ${orgDn.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 的自然排名与库存断档`,
      detail: `首项 ${first.sku}·${first.site} 仅自然单减少就拖累 ${fmt.cny(first.parts.organic)}。`,
      cta: '下钻首项',
      onAction: () => go('decomp', { sku: first.sku, site: first.site }),
    })
  }

  const prcDn = res.rows.filter((r) => r.parts.price < -1000).sort((a, b) => a.parts.price - b.parts.price)
  if (prcDn.length > 0) {
    const prcSum = prcDn.reduce((s, r) => s + r.parts.price, 0)
    const first = prcDn[0]!
    acts.push({
      tone: 'warn',
      tag: '降价失血 · 薄利预警',
      money: fmt.wan(prcSum),
      title: `复核 ${prcDn.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 的降价促销是否跌破保本售价`,
      detail: `首项 ${first.sku}·${first.site} 因单价下调少收 ${fmt.cny(first.parts.price)}，建议去盈亏平衡页测算涨价。`,
      cta: '去算调价',
      onAction: () => go('breakeven', { q: first.sku }),
    })
  }

  const csDn = res.rows.filter((r) => r.parts.ceased < -1000).sort((a, b) => a.parts.ceased - b.parts.ceased)
  if (csDn.length > 0) {
    const csSum = csDn.reduce((s, r) => s + r.parts.ceased, 0)
    const first = csDn[0]!
    acts.push({
      tone: 'neg',
      tag: '高基数停售',
      money: fmt.wan(csSum),
      title: `确认 ${csDn.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 停售是否有换编码新品承接`,
      detail: `首项去年同期销售 ${fmt.cny(first.prev)}，本期归零。`,
      cta: '看该单品',
      onAction: () => go('decomp', { sku: first.sku, site: first.site }),
    })
  }

  const adUp = res.rows.filter((r) => r.parts.ad > 1000).sort((a, b) => b.parts.ad - a.parts.ad)
  if (adUp.length > 0) {
    const adSum = adUp.reduce((s, r) => s + r.parts.ad, 0)
    const first = adUp[0]!
    acts.push({
      tone: 'pos',
      tag: '广告放量 · 核对利润',
      money: fmt.signedWan(adSum),
      title: `核对 ${adUp.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 的广告增量是否在保本广告占总销售（TACoS）内`,
      detail: `首项 ${first.sku}·${first.site} 靠广告单拉动 ${fmt.signedCny(first.parts.ad)}。`,
      cta: '核对保本',
      onAction: () => go('breakeven', { q: first.sku }),
    })
  }

  const newUp = res.rows.filter((r) => r.parts.new > 1000).sort((a, b) => b.parts.new - a.parts.new)
  if (newUp.length > 0) {
    const newSum = newUp.reduce((s, r) => s + r.parts.new, 0)
    const first = newUp[0]!
    acts.push({
      tone: 'pos',
      tag: '新品拉动 · 健康',
      money: fmt.signedWan(newSum),
      title: `跟进 ${newUp.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 等新品的库存衔接与自然单留存`,
      detail: `头号新品 ${first.sku}·${first.site} 本期贡献 ${fmt.cny(first.cur)}。`,
      cta: '看四象限',
      onAction: () => go('quadrant', { group: 'new' }),
    })
  }

  return acts.slice(0, 5)
}

const decompTab: BaTabDefinition<'decomp', DecompComputed> = {
  id: 'decomp',
  title: '销量变化拆解',
  compute,
  component: DecompTab,
}

export default decompTab
