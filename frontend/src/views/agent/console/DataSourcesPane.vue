<script setup lang="ts">
import { computed, ref } from 'vue'
import type { InternalCapability, JijiaState } from './internalData'
import type { PackageDataSource, SourceAvailability, SourceFieldSpec } from './packageTypes'

type SourceTimeKind = 'period' | 'current' | 'retention'
type SourceFilterTab = 'all' | SourceTimeKind

interface SourceCatalogCopy {
  zhTitle: string
  group: string
  timeKind: SourceTimeKind
  zhSummary: string
  zhScopeNote: string
  zhLimitNote: string
}

const SOURCE_COPY: Record<string, SourceCatalogCopy> = {
  'shops@1': {
    zhTitle: '店铺清单',
    group: '经营与销售',
    timeKind: 'current',
    zhSummary: '当前已发布的店铺、来源账号与站点对应名单。',
    zhScopeNote: '仅当前状态，不支持按历史日期回看。',
    zhLimitNote: '店铺数量反映当前名单，不与其他周期数据相加。',
  },
  'overview@1': {
    zhTitle: '经营总览',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '按币种汇总一段时间的销量、销售额与净利润，并附当前库存概览。',
    zhScopeNote: '销售数据单次最多查 31 天；库存部分仅反映当前最新状态。',
    zhLimitNote: '利润率与当前库存不可相加；跨币种金额不能直接合并。',
  },
  'sales@1': {
    zhTitle: '商品销售（基础版）',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '按店铺、站点、商品与币种统计指定周期的销量、销售额、广告花费与利润。',
    zhScopeNote: '按业务日期查询，单次最多 31 天。',
    zhLimitNote: '比率与均价不可直接相加；明细汇总须限定同一来源账号和币种。',
  },
  'sales@2': {
    zhTitle: '商品销售（完整版）',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '支持更长周期的商品销售明细与同比/环比对比，并附日期覆盖说明。',
    zhScopeNote: '按业务日期查询，单次最多 366 天，支持同期对比。',
    zhLimitNote: '对比变化、比率与均价不可直接相加；不同来源账号或币种须分开汇总。',
  },
  'diagnostics@1': {
    zhTitle: '店铺经营诊断',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '汇总单个店铺的问题分类与高风险商品列表，用于快速定位异常。',
    zhScopeNote: '按近 30 天内业务表现与当前区域库存综合评估。',
    zhLimitNote: '问题分类之间可能重叠，风险评分与当前库存不可直接相加。',
  },
  'asin_diagnostics@1': {
    zhTitle: '单品经营诊断',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '聚焦单个商品近 7/14/30 天表现、利润变化、当前区域库存与库龄。',
    zhScopeNote: '按固定近 7/14/30 天窗口与当前库存生成。',
    zhLimitNote: '多个时间窗口相互重叠，均价、比率与当前库存不可相加。',
  },
  'order_time@1': {
    zhTitle: '出单时段分布',
    group: '经营与销售',
    timeKind: 'period',
    zhSummary: '按站点当地时间统计星期与小时维度的订单和销量分布，支持多周对比。',
    zhScopeNote: '按周查询支持 4、8、12 周，也可按月或按年查看。',
    zhLimitNote: '汇总视图、分站点视图与星期/小时视图相互重叠，仅可在单一分组内相加。',
  },
  'ads@1': {
    zhTitle: '广告总览',
    group: '广告',
    timeKind: 'period',
    zhSummary: '按币种汇总指定周期内的广告曝光、点击、花费、广告订单与销售额。',
    zhScopeNote: '按业务日期查询，单次最多 31 天。',
    zhLimitNote: '点击率、转化率、ACOS、日预算与活动数不可直接相加。',
  },
  'ads_campaigns@1': {
    zhTitle: '广告活动列表',
    group: '广告',
    timeKind: 'period',
    zhSummary: '按广告活动、站点、类型与来源账号查看周期表现、同期对比及预算使用率。',
    zhScopeNote: '按业务日期查询，单次最多 366 天，支持同期对比。',
    zhLimitNote: '活动行指标与预算使用率不可直接相加；跨币种金额须分开看。',
  },
  'ads_campaign_detail@1': {
    zhTitle: '广告活动明细',
    group: '广告',
    timeKind: 'period',
    zhSummary: '查看单个广告活动的趋势及商品、关键词、搜索词、广告位等细分明细。',
    zhScopeNote: '按业务日期查询，单次最多 366 天。',
    zhLimitNote: '不同细分页签及近 7/14/30 天窗口相互重叠，明细行不可直接相加。',
  },
  'domestic_inventory@1': {
    zhTitle: '国内库存（当前）',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '按仓库查看当前国内可用、在途、预留、不良及采购计划数量。',
    zhScopeNote: '仅当前最新状态，不支持按历史日期查询。',
    zhLimitNote: '库存结余与计划、下单、采购数量可能重叠，不可直接相加。',
  },
  'domestic_inventory_skus@1': {
    zhTitle: '国内库存按 SKU（当前）',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '按 SKU 合并展示当前国内总库存，并可展开核对各仓库分布。',
    zhScopeNote: '仅当前最新状态，不支持按历史日期查询。',
    zhLimitNote: 'SKU 汇总已包含各仓明细；存在单位冲突或缺失时汇总记为未知。',
  },
  'fba_current@1': {
    zhTitle: 'FBA 库存（当前）',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '查看当前 FBA 可售、在途、预留、转运、处理中及不可售库存。',
    zhScopeNote: '仅当前最新状态，不支持按历史日期查询。',
    zhLimitNote: '不同状态的库存结余可能存在重叠，不可直接相加。',
  },
  'inventory_aging@1': {
    zhTitle: 'FBA 库龄分布（当前）',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '按店铺与区域查看当前 FBA 各库龄段数量、货值及超 90/180 天占比。',
    zhScopeNote: '仅当前最新状态，不支持按历史日期查询。',
    zhLimitNote: '库龄分段与品类分布反映同一批库存，超 90 天与超 180 天相互包含。',
  },
  'inventory_evidence@1': {
    zhTitle: '库存单据依据',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '按账号与 SKU 查看已观测到的采购单与发货单据明细行。',
    zhScopeNote: '仅当前已观测单据状态，不代表已确认的未完结订单历史。',
    zhLimitNote: '不同单据阶段相互重叠，且单据行未标明统一单位，不可直接相加。',
  },
  'inventory_reconciliation@1': {
    zhTitle: '库存与单据对账',
    group: '库存与头程',
    timeKind: 'current',
    zhSummary: '对比当前库存账面与已观测采购/发货单据差异，标注缺口与多出部分。',
    zhScopeNote: '仅当前最新对账结果，不支持按历史日期回看。',
    zhLimitNote: '账面结余、单据数量与差额不可直接相加；不同单位分开展示。',
  },
  'fba_transit@1': {
    zhTitle: 'FBA 头程时效（基础版）',
    group: '库存与头程',
    timeKind: 'period',
    zhSummary: '按区域与运输方式统计近 30/60 天已签收货件的平均头程天数。',
    zhScopeNote: '按签收日期查看近 30 天或近 60 天已观测货件。',
    zhLimitNote: '近 30 天与近 60 天窗口相互重叠，平均天数不可直接相加。',
  },
  'fba_transit@2': {
    zhTitle: 'FBA 头程时效（完整版）',
    group: '库存与头程',
    timeKind: 'period',
    zhSummary: '按签收日查看货件明细、剔除原因与近 30/60 天平均头程天数。',
    zhScopeNote: '按签收日期查询，支持 30/60 天窗口与明细翻页。',
    zhLimitNote: '近 30 天与近 60 天窗口相互重叠，平均天数不可直接相加。',
  },
  'fba_daily_ledger@1': {
    zhTitle: 'FBA 每日库存台账',
    group: '库存与头程',
    timeKind: 'period',
    zhSummary: '按日期查看 FBA 仓库、商品与可售状态的每日库存台账记录。',
    zhScopeNote: '按台账日期查询，单次最多 366 天（截至昨日）。',
    zhLimitNote: '每日结余跨天重复记录同一库存，不可把多天库存直接相加。',
  },
  'fba_movements@1': {
    zhTitle: 'FBA 库存变动流水',
    group: '库存与头程',
    timeKind: 'period',
    zhSummary: '按日期查看 FBA 入库、出库、盘点、调整等单笔库存变动记录。',
    zhScopeNote: '按变动日期查询，单次最多 366 天（截至昨日）。',
    zhLimitNote: '流水未标注统一计量单位，不同事件与对账数量不可随意相加。',
  },
  'promotion_calendar@1': {
    zhTitle: '促销活动日历',
    group: '促销与售后',
    timeKind: 'period',
    zhSummary: '按月份或近期滚动窗口查看各店铺和商品的促销排期、状态与折扣。',
    zhScopeNote: '按单个月份或昨日起未来 28 天查看，单次最多 31 天。',
    zhLimitNote: '同一活动可能出现在多个商品分组中，不同折扣形式与币种不可相加。',
  },
  'after_sales_returns@1': {
    zhTitle: '售后退货明细',
    group: '促销与售后',
    timeKind: 'period',
    zhSummary: '按退货日期查看顾客退货原因、商品状态、退货数量与买家留言。',
    zhScopeNote: '按退货日期查询，单次最多 366 天（截至今日）。',
    zhLimitNote: '退货行缺少统一来源账号与计量单位标识，不建议跨行直接相加。',
  },
  'after_sales_reviews@1': {
    zhTitle: '售后商品评论',
    group: '促销与售后',
    timeKind: 'period',
    zhSummary: '按评论日期查看商品星级、标题、正文及是否带图或视频。',
    zhScopeNote: '按评论日期查询，单次最多 366 天（截至今日）。',
    zhLimitNote: '星级评分不可相加，有用票数跨行统计口径未统一。',
  },
  'after_sales_buyer_voice@1': {
    zhTitle: '买家之声（当前）',
    group: '促销与售后',
    timeKind: 'current',
    zhSummary: '查看各商品当前负面体验率、健康度与主要退货原因分布。',
    zhScopeNote: '仅当前最新状态，不接受日期范围查询。',
    zhLimitNote: '体验率、当前计数与退货原因分布可能重叠，不可直接相加。',
  },
  'domestic_inventory_daily@1': {
    zhTitle: '国内库存每日留存',
    group: '每日留存',
    timeKind: 'retention',
    zhSummary: '按每日留存快照回看国内各仓的历史库存、在途与采购计划变化。',
    zhScopeNote: '每日留存历史，单次最多查 31 天（截至今日）。',
    zhLimitNote: '不同日期的库存结余不可跨天相加；比较时须确保计量单位一致。',
  },
  'fba_inventory_age_daily@1': {
    zhTitle: 'FBA 库存与库龄每日留存',
    group: '每日留存',
    timeKind: 'retention',
    zhSummary: '按每日留存快照回看 FBA 各状态库存及 0–30 至 180 天以上库龄变化。',
    zhScopeNote: '每日留存历史，单次最多查 31 天（截至今日）。',
    zhLimitNote: '各状态库存与库龄分段不可跨天相加；比较时须确保计量单位一致。',
  },
  'buyer_voice_daily@1': {
    zhTitle: '买家之声每日留存',
    group: '每日留存',
    timeKind: 'retention',
    zhSummary: '按每日留存快照回看商品健康度、负面体验率及主要退货原因演变。',
    zhScopeNote: '每日留存历史，单次最多查 31 天（截至今日）。',
    zhLimitNote: '每日快照计数与比率不可跨天相加，来源统计窗口在各天间可能重叠。',
  },
}

const TIME_KIND_LABELS: Record<SourceTimeKind, string> = {
  period: '按日期区间',
  current: '仅当前状态',
  retention: '每日留存',
}

const UNIT_LABELS: Record<string, string> = {
  count: '数量',
  money: '金额',
  ratio: '比率',
  days: '天数',
  'by-row unit': '按行单位',
  rating: '星级',
  'percentage points': '百分点',
  'reported percent': '来源占比',
}

const GROUP_ORDER = ['经营与销售', '广告', '库存与头程', '促销与售后', '每日留存', '其他来源']

const props = withDefaults(
  defineProps<{
    sources: readonly PackageDataSource[]
    loading?: boolean
    error?: string
    jijiaState?: JijiaState | null
    jijiaCapabilities?: readonly InternalCapability[]
    jijiaPreview?: boolean
  }>(),
  {
    loading: false,
    error: '',
    jijiaState: null,
    jijiaCapabilities: () => [],
    jijiaPreview: false,
  },
)

const emit = defineEmits<{
  (e: 'refresh'): void
  (e: 'close'): void
  (e: 'open-internal-data'): void
}>()

const jijiaStateText = computed(() => {
  if (props.jijiaState === 'ready') return '已就绪'
  if (props.jijiaState === 'pendingApproval') return '待服务端核准工具'
  if (props.jijiaState === 'unconfigured') return '未配置'
  if (props.jijiaState === 'unavailable') return '暂不可用'
  return '尚未读取'
})

const jijiaStateCls = computed(() => {
  if (props.jijiaState === 'ready') return 'chip chip-brand'
  if (props.jijiaState === 'pendingApproval' || props.jijiaState === 'unconfigured') return 'chip chip-warn'
  if (props.jijiaState === 'unavailable') return 'chip chip-danger'
  return 'chip'
})

interface SourceViewItem {
  key: string
  source: PackageDataSource
  zhTitle: string
  versionLabel: string
  group: string
  timeKind: SourceTimeKind
  timeKindLabel: string
  summary: string
  scopeNote: string
  limitNote: string
  statusText: string
  statusClass: string
  statusHint: string
  latestDateText: string
  needsAttention: boolean
  searchText: string
}

const searchQuery = ref('')
const activeTab = ref<SourceFilterTab>('all')
const attentionOnly = ref(false)
const expandedKeys = ref<Record<string, boolean>>({})
const showAllFieldsKeys = ref<Record<string, boolean>>({})

const FIELD_PREVIEW_LIMIT = 12

function sourceKey(s: Pick<PackageDataSource, 'id' | 'version'>): string {
  return `${s.id}@${s.version}`
}

function inferTimeKind(s: PackageDataSource): SourceTimeKind {
  if (s.id.endsWith('_daily')) return 'retention'
  const text = `${s.description} ${s.grain}`.toLowerCase()
  if (text.includes('current') || text.includes('snapshot')) return 'current'
  return 'period'
}

function availabilityMeta(
  availability: SourceAvailability,
  asOf: string | null,
): { text: string; cls: string; hint: string; attention: boolean } {
  if (availability === 'observed') {
    return {
      text: '✓ 已有记录',
      cls: 'chip',
      hint: asOf ? `最近一次观测到的数据日期为 ${asOf}` : '已观测到可用记录，最近日期暂未标注',
      attention: false,
    }
  }
  if (availability === 'delayed') {
    return {
      text: '数据延迟',
      cls: 'chip chip-warn',
      hint: asOf ? `最近一次观测日期为 ${asOf}，当前有延迟` : '最近观测显示数据有延迟，最新日期未知',
      attention: true,
    }
  }
  if (availability === 'unavailable') {
    return {
      text: '暂不可用',
      cls: 'chip chip-danger',
      hint: '当前暂未就绪或暂不可读，不影响使用其他已就绪的数据来源',
      attention: true,
    }
  }
  return {
    text: '尚未核对',
    cls: 'chip',
    hint: '尚未保存过实际读取记录，最新日期显示为未知（不会用当前时间代替）',
    attention: false,
  }
}

function formatUnit(unit?: string): string {
  if (!unit) return '文本 / 标识'
  return UNIT_LABELS[unit] ?? unit
}

const FIELD_ZH_NAMES: Record<string, string> = {
  units: '销量',
  orders: '订单数',
  organicOrders: '自然订单数',
  adOrders: '广告订单数',
  impressions: '广告曝光量',
  clicks: '广告点击量',
  refunds: '退款数',
  returns: '退货数',
  sales: '销售额',
  actualSales: '实际销售额',
  netProfit: '净利润',
  adSpend: '广告花费',
  cost: '广告花费',
  adSales: '广告销售额',
  refundAmount: '退款金额',
  netMargin: '净利率',
  ctr: '点击率',
  cvr: '转化率',
  acos: 'ACOS',
  acoas: '广告占总销比',
  roiOrRoas: '广告回报率',
  cpc: '单次点击成本',
  cpa: '单次出单成本',
  dailyBudget: '日预算',
  available: '可售库存',
  availableQuantity: '可用库存',
  inbound: '在途库存',
  inboundQuantity: '在途库存',
  reserved: '预留库存',
  reservedQuantity: '预留库存',
  onHand: '在库结余',
  unsellable: '不可售库存',
  defectiveQuantity: '不良品库存',
  inventoryQuantity: '库存结余',
  sellableDays: '可售天数',
  over90Ratio: '超 90 天库龄占比',
  over180Ratio: '超 180 天库龄占比',
  over90Quantity: '超 90 天库存数',
  over180Quantity: '超 180 天库存数',
  over90SkuCount: '超 90 天 SKU 数',
  over180SkuCount: '超 180 天 SKU 数',
  age030: '0–30 天库龄',
  age3160: '31–60 天库龄',
  age6190: '61–90 天库龄',
  age91180: '91–180 天库龄',
  ageOver180: '180 天以上库龄',
  ncxCount: '负面体验数',
  ncxRate: '负面体验率',
  orderCount: '订单数',
  transitDays: '头程天数',
  averageDays: '平均头程天数',
  star: '评论星级',
  starFinal: '最终星级',
  quantity: '数量',
  discount: '折扣力度',
  activityCount: '活动数',
  shopCount: '店铺数',
  coveredDays: '已覆盖天数',
  expectedDays: '预期天数',
  presentDays: '有数据天数',
  rowCount: '记录行数',
  total: '总条数',
  count: '总条数',
  page: '页码',
  pageSize: '每页条数',
}

function formatFieldLabel(field: SourceFieldSpec): string {
  const leaf = field.id
    .replace(/\[\]/g, '')
    .replace(/\.value$/, '')
    .split('.')
    .pop() ?? field.id
  if (FIELD_ZH_NAMES[leaf]) return FIELD_ZH_NAMES[leaf]
  return leaf.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
}

function formatFieldNote(field: SourceFieldSpec): string {
  const unitText = formatUnit(field.unit)
  const scope = field.id.includes('totals')
    ? '汇总层'
    : field.id.includes('coverage')
      ? '日期覆盖'
      : field.id.includes('comparison')
        ? '周期对比'
        : '明细指标'
  return `${scope} · ${unitText}`
}

const viewItems = computed<SourceViewItem[]>(() =>
  props.sources.map((source) => {
    const key = sourceKey(source)
    const copy = SOURCE_COPY[key]
    const timeKind = copy?.timeKind ?? inferTimeKind(source)
    const zhTitle = copy?.zhTitle ?? source.title
    const group = copy?.group ?? (timeKind === 'retention' ? '每日留存' : '其他来源')
    const summary = copy?.zhSummary ?? (source.description || '用于功能包按固定口径读取业务数据。')
    const scopeNote =
      copy?.zhScopeNote ??
      (timeKind === 'current'
        ? '仅当前最新状态，不支持按历史日期查询。'
        : timeKind === 'retention'
          ? '每日留存历史，按留存日期范围读取。'
          : '按业务日期区间读取。')
    const limitNote = copy?.zhLimitNote ?? (source.notAdditive || '请遵循各指标单位与口径，不跨币种或跨单位相加。')
    const status = availabilityMeta(source.availability, source.asOf)
    const latestDateText = source.asOf ? source.asOf : '未知'
    const fieldTerms = source.fields
      .slice(0, 32)
      .map((f) => `${formatFieldLabel(f)} ${formatUnit(f.unit)} ${f.id}`)
      .join(' ')
    return {
      key,
      source,
      zhTitle,
      versionLabel: `第 ${source.version} 版`,
      group,
      timeKind,
      timeKindLabel: TIME_KIND_LABELS[timeKind],
      summary,
      scopeNote,
      limitNote,
      statusText: status.text,
      statusClass: status.cls,
      statusHint: status.hint,
      latestDateText,
      needsAttention: status.attention,
      searchText: `${zhTitle} ${group} ${summary} ${scopeNote} ${source.id} ${source.title} ${fieldTerms}`.toLowerCase(),
    }
  }),
)

const tabCounts = computed(() => {
  const counts = { all: viewItems.value.length, period: 0, current: 0, retention: 0 }
  for (const item of viewItems.value) counts[item.timeKind] += 1
  return counts
})

const attentionCount = computed(() => viewItems.value.filter((i) => i.needsAttention).length)

const retentionAllMissing = computed(() => {
  const ret = viewItems.value.filter((i) => i.timeKind === 'retention')
  return ret.length === 0 || ret.every((i) => i.source.availability === 'unknown' || i.source.availability === 'unavailable')
})

const filteredItems = computed<SourceViewItem[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return viewItems.value.filter((item) => {
    if (activeTab.value !== 'all' && item.timeKind !== activeTab.value) return false
    if (attentionOnly.value && !item.needsAttention) return false
    if (q && !item.searchText.includes(q)) return false
    return true
  })
})

const groupedSources = computed<Array<{ group: string; items: SourceViewItem[] }>>(() => {
  const map = new Map<string, SourceViewItem[]>()
  for (const item of filteredItems.value) {
    const list = map.get(item.group) ?? []
    list.push(item)
    map.set(item.group, list)
  }
  const ordered: Array<{ group: string; items: SourceViewItem[] }> = []
  for (const name of GROUP_ORDER) {
    const list = map.get(name)
    if (list && list.length > 0) ordered.push({ group: name, items: list })
  }
  for (const [name, list] of map.entries()) {
    if (!GROUP_ORDER.includes(name) && list.length > 0) ordered.push({ group: name, items: list })
  }
  return ordered
})

function isExpanded(key: string): boolean {
  return Boolean(expandedKeys.value[key])
}

function toggleExpanded(key: string): void {
  expandedKeys.value = { ...expandedKeys.value, [key]: !expandedKeys.value[key] }
}

function visibleFields(item: SourceViewItem): readonly SourceFieldSpec[] {
  if (showAllFieldsKeys.value[item.key]) return item.source.fields
  return item.source.fields.slice(0, FIELD_PREVIEW_LIMIT)
}

function toggleShowAllFields(key: string): void {
  showAllFieldsKeys.value = { ...showAllFieldsKeys.value, [key]: !showAllFieldsKeys.value[key] }
}
</script>

<template>
  <section class="settings-stage ds-stage" aria-label="数据来源说明">
    <div class="ds-box">
      <div class="sec-hd">
        <div class="sec-hd-left">
          <h2 class="sec-title">数据来源</h2>
          <p class="ds-sub">
            共 {{ tabCounts.all }} 个可用数据版本。仅展示已观测到的最新日期，未核对的来源保持“未知”，不会以当前时间代替。
          </p>
        </div>
        <div class="ctl-grp">
          <button
            type="button"
            class="btn"
            :disabled="loading"
            @click="emit('refresh')"
          >
            {{ loading ? '刷新中…' : '刷新目录' }}
          </button>
          <button type="button" class="btn btn-ghost" @click="emit('close')">返回</button>
        </div>
      </div>

      <div v-if="error" class="inline-banner is-err" role="alert">
        <span>{{ error }}</span>
        <div class="ctl-grp">
          <button type="button" class="btn btn-sm" :disabled="loading" @click="emit('refresh')">重试</button>
        </div>
      </div>

      <section class="ds-jijia-card" aria-label="积加自有只读数据源">
        <div class="ds-jijia-hd">
          <div class="ds-title-line">
            <strong class="ds-name">积加 ERP MCP（自有只读）</strong>
            <span :class="jijiaStateCls">{{ jijiaStateText }}</span>
            <span v-if="jijiaPreview" class="chip chip-warn">模拟数据</span>
            <span class="tag">自有免费 · 全 ERP 共 60 次/分</span>
          </div>
          <button type="button" class="btn btn-sm" @click="emit('open-internal-data')">
            打开内部数据查询
          </button>
        </div>
        <p class="ds-summary">
          请由管理员在经营台服务端通过 jijia 配置项统一配置积加只读账号（不在系统 MCP 密钥页配置），管理员共用仅授权必要只读的积加账号；可单查或与内部库一起对照（两边分开展示，不会自动带内部库数据外发）。部分工具不控数据权限且同令牌权限相同，不接三方付费与写操作。
        </p>
        <div v-if="jijiaCapabilities.length > 0" class="ds-jijia-caps">
          <span class="ds-meta-lbl">已核准只读工具（{{ jijiaCapabilities.length }}）：</span>
          <span v-for="cap in jijiaCapabilities" :key="cap.id" class="tag">
            {{ cap.label }}（{{ cap.id }}）
          </span>
        </div>
      </section>

      <div class="ds-toolbar">
        <div class="seg" role="tablist" aria-label="按时间类型筛选数据来源">
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="activeTab === 'all' ? 'true' : 'false'"
            @click="activeTab = 'all'"
          >
            全部 ({{ tabCounts.all }})
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="activeTab === 'period' ? 'true' : 'false'"
            @click="activeTab = 'period'"
          >
            按日期区间 ({{ tabCounts.period }})
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="activeTab === 'current' ? 'true' : 'false'"
            @click="activeTab = 'current'"
          >
            仅当前状态 ({{ tabCounts.current }})
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="activeTab === 'retention' ? 'true' : 'false'"
            @click="activeTab = 'retention'"
          >
            每日留存 ({{ tabCounts.retention }})
          </button>
        </div>

        <div class="ds-search-row">
          <input
            v-model="searchQuery"
            type="search"
            class="field-input ds-search"
            placeholder="搜索数据名称、说明或指标…"
            aria-label="搜索数据来源"
          />
          <label class="chk">
            <input v-model="attentionOnly" type="checkbox" />
            <span>仅看需关注 ({{ attentionCount }})</span>
          </label>
        </div>
      </div>

      <div
        v-if="retentionAllMissing && tabCounts.all > 0 && (activeTab === 'all' || activeTab === 'retention')"
        class="inline-banner is-info"
        role="status"
      >
        <span>
          每日留存类数据目前尚未就绪或尚未核对；这不影响正常使用“按日期区间”和“仅当前状态”的数据来源。仅当前状态的来源不提供历史回看。
        </span>
      </div>

      <div v-if="loading && viewItems.length === 0" class="ds-empty" role="status">
        正在加载数据来源目录…
      </div>
      <div v-else-if="viewItems.length === 0" class="ds-empty" role="status">
        暂无可展示的数据来源。
      </div>
      <div v-else-if="groupedSources.length === 0" class="ds-empty" role="status">
        没有匹配当前筛选条件的数据来源。
      </div>

      <div v-else class="ds-groups">
        <section v-for="section in groupedSources" :key="section.group" class="ds-group">
          <header class="ds-group-hd">
            <h3>{{ section.group }}</h3>
            <span class="ds-group-cnt num">{{ section.items.length }} 项</span>
          </header>

          <div class="ds-list">
            <article
              v-for="item in section.items"
              :key="item.key"
              class="ds-card"
              :class="{ 'is-open': isExpanded(item.key), 'is-warn': item.needsAttention }"
            >
              <button
                type="button"
                class="ds-row"
                :aria-expanded="isExpanded(item.key) ? 'true' : 'false'"
                @click="toggleExpanded(item.key)"
              >
                <div class="ds-row-main">
                  <div class="ds-title-line">
                    <strong class="ds-name">{{ item.zhTitle }}</strong>
                    <span class="tag">{{ item.versionLabel }}</span>
                    <span class="chip" :class="item.timeKind === 'retention' ? 'chip-brand' : ''">
                      {{ item.timeKindLabel }}
                    </span>
                  </div>
                  <p class="ds-summary">{{ item.summary }}</p>
                </div>

                <div class="ds-row-meta">
                  <span class="ds-date num" :title="item.statusHint">
                    最新日期：{{ item.latestDateText }}
                  </span>
                  <span :class="item.statusClass">{{ item.statusText }}</span>
                  <span class="ds-chev" aria-hidden="true">{{ isExpanded(item.key) ? '▾' : '▸' }}</span>
                </div>
              </button>

              <div v-if="isExpanded(item.key)" class="ds-detail">
                <div class="ds-meta-grid">
                  <div class="ds-meta-cell">
                    <span class="ds-meta-lbl">时间范围说明</span>
                    <span class="ds-meta-val">{{ item.scopeNote }}</span>
                  </div>
                  <div class="ds-meta-cell">
                    <span class="ds-meta-lbl">观测状态</span>
                    <span class="ds-meta-val">{{ item.statusHint }}</span>
                  </div>
                </div>

                <div class="ds-limit-box">
                  <strong>汇总与口径限制：</strong>
                  <span>{{ item.limitNote }}</span>
                </div>

                <div v-if="item.source.fields.length > 0" class="ds-fields-sec">
                  <div class="ds-fields-hd">
                    <span>可用指标与字段（共 {{ item.source.fields.length }} 项）</span>
                    <button
                      v-if="item.source.fields.length > FIELD_PREVIEW_LIMIT"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      @click="toggleShowAllFields(item.key)"
                    >
                      {{ showAllFieldsKeys[item.key] ? '收起部分字段' : `展开全部 ${item.source.fields.length} 项` }}
                    </button>
                  </div>

                  <div class="ds-table-wrap">
                    <table class="ds-table">
                      <thead>
                        <tr>
                          <th scope="col">指标项</th>
                          <th scope="col">层级与口径</th>
                          <th scope="col">单位</th>
                          <th scope="col">汇总规则</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="field in visibleFields(item)" :key="field.id">
                          <td class="ds-field-name">{{ formatFieldLabel(field) }}</td>
                          <td>{{ formatFieldNote(field) }}</td>
                          <td>{{ formatUnit(field.unit) }}</td>
                          <td>
                            <span class="tag" :class="field.summable ? 'tag-brand' : ''">
                              {{ field.summable ? '同口径可汇总' : '不可直接相加' }}
                            </span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ds-box {
  max-width: 960px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ds-sub {
  margin: 2px 0 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.ds-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.ds-search-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  flex: 1 1 260px;
  justify-content: flex-end;
}

.ds-search {
  width: min(280px, 100%);
}

.ds-empty {
  padding: 28px 16px;
  text-align: center;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-base);
}

.ds-groups {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ds-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ds-group-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--yfn-border);
}

.ds-group-hd h3 {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.ds-group-cnt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.ds-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ds-card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  overflow: hidden;
}

.ds-card.is-warn {
  border-color: var(--yfn-warning-border);
}

.ds-row {
  width: 100%;
  padding: 10px 12px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  transition: background-color var(--yfn-dur-fast) var(--yfn-ease);
}

.ds-row:hover {
  background: var(--yfn-table-row-hover);
}

.ds-row-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ds-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ds-name {
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.ds-summary {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
  line-height: 1.45;
}

.ds-row-meta {
  flex: none;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.ds-date {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.ds-chev {
  color: var(--yfn-text-muted);
  font-size: 11px;
}

.ds-detail {
  padding: 10px 12px 12px;
  border-top: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-panel);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ds-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.ds-meta-cell {
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ds-meta-lbl {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
}

.ds-meta-val {
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-primary);
}

.ds-limit-box {
  padding: 8px 10px;
  border-radius: var(--yfn-radius-sm);
  border-left: 3px solid var(--yfn-warning-600);
  background: var(--yfn-warning-50);
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-primary);
}

.ds-fields-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ds-fields-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.ds-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--yfn-table-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-table-row-bg);
}

.ds-table {
  width: 100%;
  min-width: 480px;
  border-collapse: collapse;
  font-size: var(--yfn-fs-xs);
}

.ds-table th,
.ds-table td {
  padding: 6px 9px;
  border-bottom: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  color: var(--yfn-text-body);
}

.ds-table th {
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

.ds-table tbody tr:last-child td {
  border-bottom: 0;
}

.ds-table tbody tr:hover td {
  background: var(--yfn-table-row-hover);
}

.ds-field-name {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.ds-jijia-card {
  padding: 10px 12px;
  border: 1px solid var(--yfn-whatif-100);
  border-left: 3px solid var(--yfn-whatif-600);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ds-jijia-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.ds-jijia-caps {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

@media (max-width: 720px) {
  .ds-meta-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .ds-row {
    flex-direction: column;
  }
  .ds-row-meta {
    justify-content: flex-start;
  }
}
</style>
