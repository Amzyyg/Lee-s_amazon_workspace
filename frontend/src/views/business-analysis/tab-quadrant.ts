import type { BaTabId, BaTabResponseMap } from '../../api/businessAnalysis'
import type { BaPalette, BaTone } from './baColors'
import { fmt } from './baFormat'
import QuadrantTab from './QuadrantTab.vue'
import type { BaActionItem } from './baUiTypes'
import type { BaNavParams, BaTabDefinition, BaViewState } from './tabRegistry'

export type QuadrantGroupId = 'star' | 'cow' | 'potential' | 'dog' | 'new' | 'ceased'

export interface QuadrantGroupMeta {
  id: QuadrantGroupId
  label: string
  statusWord: string
  tone?: BaTone
  action: string
}

export const QUADRANT_GROUPS: readonly QuadrantGroupMeta[] = [
  { id: 'star', label: '明星', statusWord: '高增高利', tone: 'pos', action: '加投入、保库存' },
  { id: 'cow', label: '老牛', statusWord: '稳利下滑', tone: 'info', action: '守利润、查自然流量' },
  { id: 'potential', label: '潜力', statusWord: '高增薄利', tone: 'warn', action: '把广告占比压到保本内' },
  { id: 'dog', label: '瘦狗', statusWord: '双降预警', tone: 'neg', action: '查价格和流量，不行转二八清仓判断' },
  { id: 'new', label: '新品', statusWord: '新品孵化', tone: 'info', action: '观察期只看趋势' },
  { id: 'ceased', label: '停售', statusWord: '已无销量', tone: undefined, action: '确认是断货、下架还是换编码' },
]

export const QUADRANT_GROUP_MAP: Record<QuadrantGroupId, QuadrantGroupMeta> = {
  star: QUADRANT_GROUPS[0]!,
  cow: QUADRANT_GROUPS[1]!,
  potential: QUADRANT_GROUPS[2]!,
  dog: QUADRANT_GROUPS[3]!,
  new: QUADRANT_GROUPS[4]!,
  ceased: QUADRANT_GROUPS[5]!,
}

export interface QuadrantItem {
  sku: string
  site: string
  currency: string
  asins: string
  first_sale: string | null
  group: QuadrantGroupId
  groupLabel: string
  cur_sales: number
  prev_sales: number
  delta: number
  cur_profit: number
  cur_ad: number
  growth: number | null
  relGrowth: number | null
  sortGrowth: number | null
  margin: number | null
  newStatus: string | null
  isRelisted: boolean
  priceChange: number | null
  adShare: number | null
  refundShare: number | null
  orgChange: number | null
  issue: string
  action: string
}

export interface QuadrantGroupBucket {
  count: number
  cur: number
  prev: number
}

export interface QuadrantComputed {
  site: string
  marginLine: number
  items: QuadrantItem[]
  siteBench: Record<string, number | null>
  profitSums: Record<QuadrantGroupId, number>
  summary: Record<QuadrantGroupId, QuadrantGroupBucket>
}

function num(v: number | null | undefined): number {
  return v == null ? 0 : Number(v)
}

export function groupColor(id: QuadrantGroupId, palette: BaPalette): string {
  if (id === 'star') return palette.pos
  if (id === 'cow') return palette.series[1]
  if (id === 'potential') return palette.warn
  if (id === 'dog') return palette.neg
  if (id === 'new') return palette.series[4]
  return palette.neutral
}

export function fmtRelBench(v: number | null | undefined): string {
  if (v == null || Number.isNaN(Number(v))) return '—'
  const pts = Number(v) * 100
  return `较同站${pts >= 0 ? '快 ' : '慢 '}${Math.abs(pts).toFixed(1)} 个百分点`
}

export function compute(
  data: BaTabResponseMap['quadrant'],
  state?: Partial<BaViewState>,
): QuadrantComputed {
  const site = state?.site || 'ALL'
  const marginLine = data.meta?.margin_line ?? 0.1
  const prevStart = data.meta?.windows?.prev?.[0] ?? ''
  const last3Start = data.meta?.windows?.last3?.[0] ?? ''
  const allRows = data.sku_site_periods || []

  const siteBenchTotals: Record<string, { last3: number; prev3: number }> = {}
  for (const ar of allRows) {
    let sb = siteBenchTotals[ar.site]
    if (!sb) {
      sb = { last3: 0, prev3: 0 }
      siteBenchTotals[ar.site] = sb
    }
    sb.last3 += num(ar.last3_sales)
    sb.prev3 += num(ar.prev3_sales)
  }
  const siteBench: Record<string, number | null> = {}
  for (const [st, b] of Object.entries(siteBenchTotals)) {
    siteBench[st] = b.prev3 > 0 ? b.last3 / b.prev3 - 1 : null
  }

  const filtered = site === 'ALL' ? allRows : allRows.filter((r) => r.site === site)
  const summary: Record<QuadrantGroupId, QuadrantGroupBucket> = {
    star: { count: 0, cur: 0, prev: 0 },
    cow: { count: 0, cur: 0, prev: 0 },
    potential: { count: 0, cur: 0, prev: 0 },
    dog: { count: 0, cur: 0, prev: 0 },
    new: { count: 0, cur: 0, prev: 0 },
    ceased: { count: 0, cur: 0, prev: 0 },
  }
  const profitSums: Record<QuadrantGroupId, number> = {
    star: 0,
    cow: 0,
    potential: 0,
    dog: 0,
    new: 0,
    ceased: 0,
  }

  const items: QuadrantItem[] = []
  for (const r of filtered) {
    const cur = num(r.cur_sales)
    const prev = num(r.prev_sales)
    if (cur <= 0 && prev <= 0) continue

    const curProfit = num(r.cur_profit)
    const curLocal = num(r.cur_sales_local)
    const prevLocal = num(r.prev_sales_local)
    const curUnits = num(r.cur_units)
    const prevUnits = num(r.prev_units)
    const curOrders = num(r.cur_orders)
    const prevOrders = num(r.prev_orders)
    const curAdOrders = num(r.cur_ad_orders)
    const prevAdOrders = num(r.prev_ad_orders)
    const curAd = num(r.cur_ad)
    const curRefund = num(r.cur_refund)
    const last3 = num(r.last3_sales)
    const prev3 = num(r.prev3_sales)

    let group: QuadrantGroupId
    let growth: number | null = null
    const margin: number | null = cur > 0 ? curProfit / cur : null
    let relGrowth: number | null = null
    let newStatus: string | null = null
    let isRelisted = false

    if (prev <= 0) {
      group = 'new'
      isRelisted = Boolean(r.first_sale && prevStart && r.first_sale < prevStart)
      const isObserving = !r.first_sale || Boolean(last3Start && r.first_sale >= last3Start) || prev3 <= 0
      if (isObserving) {
        newStatus = isRelisted ? '老品重上·观察期' : '观察期'
      } else {
        const bench = siteBench[r.site]
        relGrowth = bench != null ? last3 / prev3 - 1 - bench : null
        newStatus = isRelisted ? '老品重新上架' : null
      }
    } else if (cur <= 0) {
      group = 'ceased'
      growth = -1
    } else {
      growth = cur / prev - 1
      const m = margin ?? 0
      if (growth >= 0 && m >= marginLine) group = 'star'
      else if (growth < 0 && m >= marginLine) group = 'cow'
      else if (growth >= 0 && m < marginLine) group = 'potential'
      else group = 'dog'
    }

    const priceChange =
      curUnits > 0 && prevUnits > 0 && prevLocal > 0 && curLocal > 0
        ? curLocal / curUnits / (prevLocal / prevUnits) - 1
        : null
    const adShare = cur > 0 ? curAd / cur : null
    const refundShare = cur > 0 ? curRefund / cur : null
    const curOrg = curOrders - curAdOrders
    const prevOrg = prevOrders - prevAdOrders
    const orgChange = prevOrg > 0 ? curOrg / prevOrg - 1 : null

    let issue = '—'
    if (adShare != null && adShare >= 0.15) issue = '广告占比高'
    else if (refundShare != null && refundShare >= 0.1) issue = '退款高'
    else if (priceChange != null && priceChange <= -0.1) issue = '降价'
    else if (orgChange != null && orgChange <= -0.3) issue = '自然单下滑'

    summary[group].count += 1
    summary[group].cur += cur
    summary[group].prev += prev
    profitSums[group] += curProfit

    items.push({
      sku: r.sku,
      site: r.site,
      currency: r.currency,
      asins: r.asins || '',
      first_sale: r.first_sale,
      group,
      groupLabel: QUADRANT_GROUP_MAP[group].label,
      cur_sales: cur,
      prev_sales: prev,
      delta: cur - prev,
      cur_profit: curProfit,
      cur_ad: curAd,
      growth,
      relGrowth,
      sortGrowth: group === 'new' ? relGrowth : growth,
      margin,
      newStatus,
      isRelisted,
      priceChange,
      adShare,
      refundShare,
      orgChange,
      issue,
      action: QUADRANT_GROUP_MAP[group].action,
    })
  }

  return {
    site,
    marginLine,
    items,
    siteBench,
    profitSums,
    summary,
  }
}

export function buildQuadrantActions(
  res: QuadrantComputed,
  onFilterGroup: (gid: QuadrantGroupId) => void,
  go: (tab: BaTabId, params?: BaNavParams) => void,
): BaActionItem[] {
  const acts: BaActionItem[] = []
  const potAd = res.items
    .filter((it) => it.group === 'potential' && it.issue === '广告占比高')
    .sort((a, b) => b.cur_ad - a.cur_ad)
  if (potAd.length > 0) {
    const adSum = potAd.reduce((s, x) => s + x.cur_ad, 0)
    const names = potAd.slice(0, 3).map((x) => `${x.sku}·${x.site}`).join('、')
    acts.push({
      tone: 'warn',
      tag: '潜力控费 · 薄利',
      money: `广告费 ${fmt.wan(adSum)}`,
      title: `把 ${names} 等 ${potAd.length} 个高增薄利品的广告占比压回保本线内`,
      detail: '这类商品销量同比上涨但广告占比 ≥15%，吃掉了增量利润；优先进入盈亏平衡页核对保本广告占总销售（TACoS）。',
      cta: '筛潜力品',
      onAction: () => onFilterGroup('potential'),
    })
  }

  const dogs = res.items.filter((it) => it.group === 'dog').sort((a, b) => a.cur_profit - b.cur_profit)
  if (dogs.length > 0) {
    const dogDrop = dogs.reduce((s, x) => s + (x.cur_sales - x.prev_sales), 0)
    const dogNames = dogs.slice(0, 3).map((x) => `${x.sku}·${x.site}`).join('、')
    const first = dogs[0]!
    acts.push({
      tone: 'neg',
      tag: '瘦狗止血 · 亏损预警',
      money: `同比 ${fmt.wan(dogDrop)}`,
      title: `排查 ${dogNames} 等 ${dogs.length} 个双降瘦狗品的价格与流量，止不住转二八清仓`,
      detail: `首项 ${first.sku}·${first.site} 本期净利 ${fmt.cny(first.cur_profit)}（主要问题：${first.issue}）。`,
      cta: '看拆解',
      onAction: () => go('decomp', { group: 'dog' }),
    })
  }

  const cows = res.items.filter((it) => it.group === 'cow').sort((a, b) => a.delta - b.delta)
  if (cows.length > 0) {
    const cowDrop = cows.reduce((s, x) => s + x.delta, 0)
    const cowNames = cows.slice(0, 3).map((x) => `${x.sku}·${x.site}`).join('、')
    const linePct = fmt.pct(res.marginLine, 0)
    acts.push({
      tone: 'warn',
      tag: '老牛护盘 · 流量预警',
      money: `少卖 ${fmt.wan(Math.abs(cowDrop))}`,
      title: `修复 ${cowNames} 等 ${cows.length} 个高利润老牛品的自然流量下滑`,
      detail: `老牛组整体仍保持 ≥${linePct} 利润率（共赚 ${fmt.wan(res.profitSums.cow)}），稳住自然排名即可守住现金流。`,
      cta: '看拆解',
      onAction: () => go('decomp', { group: 'cow' }),
    })
  }

  const stars = res.items.filter((it) => it.group === 'star').sort((a, b) => b.cur_profit - a.cur_profit)
  if (stars.length > 0) {
    const starSales = res.summary.star.cur
    const starNames = stars.slice(0, 3).map((x) => `${x.sku}·${x.site}`).join('、')
    acts.push({
      tone: 'pos',
      tag: '明星加量 · 健康',
      money: `贡献 ${fmt.wan(starSales)}`,
      title: `保障 ${starNames} 等 ${stars.length} 个明星主力不断货并适度放量`,
      detail: `明星组贡献净利 ${fmt.wan(res.profitSums.star)}，重点衔接季节规律页确认旺季补货截止日。`,
      cta: '筛明星品',
      onAction: () => onFilterGroup('star'),
    })
  }

  const ceased = res.items.filter((it) => it.group === 'ceased').sort((a, b) => b.prev_sales - a.prev_sales)
  if (ceased.length > 0) {
    const ceasedNames = ceased.slice(0, 3).map((x) => `${x.sku}·${x.site}`).join('、')
    const top3Prev = ceased.slice(0, 3).reduce((s, x) => s + x.prev_sales, 0)
    acts.push({
      tone: 'info',
      tag: '停售核查',
      money: `去年基数 ${fmt.wan(res.summary.ceased.prev)}`,
      title: `核实 ${ceasedNames} 等高基数停售 SKU 是断货、主动下架还是换编码`,
      detail: `前三大停售项去年同期销售额合计 ${fmt.wan(top3Prev)}。`,
      cta: '筛停售品',
      onAction: () => onFilterGroup('ceased'),
    })
  }
  return acts.slice(0, 5)
}

const quadrantTab: BaTabDefinition<'quadrant', QuadrantComputed> = {
  id: 'quadrant',
  title: '增长四象限',
  compute,
  component: QuadrantTab,
}

export default quadrantTab
