// Minimal typed message lookup (no new dependency). The parent localizes en.ts later
// by adding a locale table with the same keys; design does not change.
import type { en } from './en'
import { zhCN } from './zh-CN'
import type { enParity } from './en.parity'
import { zhCNParity } from './zh-CN.parity'
import type { enOperations } from './en.operations'
import type { enCompetitor } from './en.competitor'
import type { enSharedServices } from './en.sharedServices'
import type { enModels } from './en.models'
import type { enPromotions } from './en.promotions'
import type { enAnomalies } from './en.anomalies'
import type { enJev } from './en.jev'
import type { enDiagnostics } from './en.diagnostics'
import type { enGoals } from './en.goals'
import type { enAging } from './en.aging'
import type { enDailyReview } from './en.dailyReview'
import type { enFbaDistribution } from './en.fbaDistribution'
import type { enFbaWorkspace } from './fbaWorkspace'
import type { enDomesticWorkspace } from './domesticWorkspace'
import type { enOverviewWorkspace } from './overviewWorkspace'
import type { enSalesPersonnel } from './en.salesPersonnel'
import type { enAgent } from './en.agent'
import { zhCNAgent } from './zh-CN.agent'
import type { enAmazonMonitor } from './en.amazonMonitor'
import { type enAuth, zhCNAuth } from './auth'
import type { enTools } from './en.tools'
import type { enProducts } from './en.products'

export type MessageKey =
  | keyof typeof en
  | keyof typeof enParity
  | keyof typeof enOperations
  | keyof typeof enCompetitor
  | keyof typeof enSharedServices
  | keyof typeof enModels
  | keyof typeof enPromotions
  | keyof typeof enAnomalies
  | keyof typeof enJev
  | keyof typeof enDiagnostics
  | keyof typeof enGoals
  | keyof typeof enAging
  | keyof typeof enDailyReview
  | keyof typeof enFbaDistribution
  | keyof typeof enFbaWorkspace
  | keyof typeof enDomesticWorkspace
  | keyof typeof enOverviewWorkspace
  | keyof typeof enSalesPersonnel
  | keyof typeof enAgent
  | keyof typeof enAmazonMonitor
  | keyof typeof enAuth
  | keyof typeof enTools
  | keyof typeof enProducts
export type MessageParams = Record<string, string | number>

/** Shell/nav/route-title strings of lazy feature families, kept eager so nav, tabs and document titles resolve before any slice loads. */
const eagerRouteShell: Partial<Record<MessageKey, string>> = {
  'nav.group.operations': '运营仓',
  'nav.operations': '运营大盘',
  'ops.title': '运营大盘',
  'ops.projects.label': '项目',
  'ops.rail.loading': '正在读取项目…',
  'ops.rail.unreadable': '项目列表暂不可读',
  'nav.group.mcpServices': 'MCP服务',
  'nav.mcpCredentials': 'MCP密钥',
  'nav.mcpActivity': '运行与用量',
  'mcpsvc.credentials.title': '服务密钥',
  'mcpsvc.activity.title': '运行与用量',
  'models.title': 'API Key 管理',
  'promo.title': '促销日历',
  'nav.anomalies': '异常',
  'anomalies.title': '异常',
  'nav.businessDiagnostics': '经营诊断',
  'bd.title': '经营诊断',
  'bd.asin.tabTitle': 'ASIN 诊断',
  'nav.group.goals': '目标管理',
  'nav.performanceGoals': '业绩管理',
  'pg.title': '业绩管理',
  'nav.inventoryAging': '库存库龄分析',
  'nav.dailyReview': '每日经营复盘',
  'dr.title': '每日经营复盘',
  'sp.nav': '销售人员',
  'sp.title': '销售人员分配',
  'amz.nav': '云端监控看板',
  'nav.group.tools': '小工具',
  'tools.wordRepeater.title': '叠词生成器',
  'nav.products': '产品总览',
  'products.title': '产品总览',
}

const table: Partial<Record<MessageKey, string>> = {
  ...zhCN,
  ...zhCNParity,
  ...zhCNAgent,
  ...zhCNAuth,
  ...eagerRouteShell,
}

/**
 * Page-family slices loaded on demand instead of shipping with the first paint. The router awaits the slices of the
 * route it is about to enter (`beforeEach`, after the auth gate and before `beforeEnter` and component resolution), so a
 * page never renders before its own strings exist. Every slice keeps the English key type of its source table; the keys
 * that stay in the eager `table` above are shell/nav/titles, shared/cross-route parity, auth and Agent text.
 */
export type MessageFamily =
  | 'advertising' | 'sales' | 'inventory' | 'catalog' | 'platform' | 'collection'
  | 'parityAdvertising' | 'paritySales' | 'parityInventory' | 'parityOverview' | 'parityCollection'
  | 'operations' | 'competitor' | 'sharedServices' | 'models' | 'promotions'
  | 'anomalies' | 'jev' | 'diagnostics' | 'goals' | 'aging' | 'dailyReview'
  | 'fbaDistribution' | 'fbaWorkspace' | 'domesticWorkspace' | 'overviewWorkspace'
  | 'salesPersonnel' | 'amazonMonitor' | 'tools' | 'products'

type FamilyTable = Readonly<Record<string, string | undefined>>

const familyLoaders: Record<MessageFamily, () => Promise<FamilyTable>> = {
  advertising: () => import('./zh-CN.base.advertising').then((module) => module.zhCNBaseAdvertising),
  sales: () => import('./zh-CN.base.sales').then((module) => module.zhCNBaseSales),
  inventory: () => import('./zh-CN.base.inventory').then((module) => module.zhCNBaseInventory),
  catalog: () => import('./zh-CN.base.catalog').then((module) => module.zhCNBaseCatalog),
  platform: () => import('./zh-CN.base.platform').then((module) => module.zhCNBasePlatform),
  collection: () => import('./zh-CN.base.collection').then((module) => module.zhCNBaseCollection),
  parityAdvertising: () => import('./zh-CN.parity.advertising').then((module) => module.zhCNParityAdvertising),
  paritySales: () => import('./zh-CN.parity.sales').then((module) => module.zhCNParitySales),
  parityInventory: () => import('./zh-CN.parity.inventory').then((module) => module.zhCNParityInventory),
  parityOverview: () => import('./zh-CN.parity.overview').then((module) => module.zhCNParityOverview),
  parityCollection: () => import('./zh-CN.parity.collection').then((module) => module.zhCNParityCollection),
  operations: () => import('./zh-CN.operations').then((module) => module.zhCNOperations),
  competitor: () => import('./zh-CN.competitor').then((module) => module.zhCNCompetitor),
  sharedServices: () => import('./zh-CN.sharedServices').then((module) => module.zhCNSharedServices),
  models: () => import('./zh-CN.models').then((module) => module.zhCNModels),
  promotions: () => import('./zh-CN.promotions').then((module) => module.zhCNPromotions),
  anomalies: () => import('./zh-CN.anomalies').then((module) => module.zhCNAnomalies),
  jev: () => import('./zh-CN.jev').then((module) => module.zhCNJev),
  diagnostics: () => import('./zh-CN.diagnostics').then((module) => module.zhCNDiagnostics),
  goals: () => import('./zh-CN.goals').then((module) => module.zhCNGoals),
  aging: () => import('./zh-CN.aging').then((module) => module.zhCNAging),
  dailyReview: () => import('./zh-CN.dailyReview').then((module) => module.zhCNDailyReview),
  fbaDistribution: () => import('./zh-CN.fbaDistribution').then((module) => module.zhCNFbaDistribution),
  fbaWorkspace: () => import('./fbaWorkspace').then((module) => module.zhCNFbaWorkspace),
  domesticWorkspace: () => import('./domesticWorkspace').then((module) => module.zhCNDomesticWorkspace),
  overviewWorkspace: () => import('./overviewWorkspace').then((module) => module.zhCNOverviewWorkspace),
  salesPersonnel: () => import('./zh-CN.salesPersonnel').then((module) => module.zhCNSalesPersonnel),
  amazonMonitor: () => import('./zh-CN.amazonMonitor').then((module) => module.zhCNAmazonMonitor),
  tools: () => import('./zh-CN.tools').then((module) => module.zhCNTools),
  products: () => import('./zh-CN.products').then((module) => module.zhCNProducts),
}

/** Spread order of the lazy slices: the same order the eager table used before the split, so a duplicate keeps its winner. */
const familyOrder: readonly MessageFamily[] = [
  'advertising', 'sales', 'inventory', 'catalog', 'platform', 'collection',
  'parityAdvertising', 'paritySales', 'parityInventory', 'parityOverview', 'parityCollection',
  'operations', 'competitor', 'sharedServices', 'models', 'promotions',
  'anomalies', 'jev', 'diagnostics', 'goals', 'aging', 'dailyReview',
  'fbaDistribution', 'fbaWorkspace', 'domesticWorkspace', 'overviewWorkspace',
  'salesPersonnel', 'amazonMonitor', 'tools', 'products',
]

const loadedFamilies = new Map<MessageFamily, FamilyTable>()
const pendingFamilies = new Map<MessageFamily, Promise<void>>()

/** Loads the given slices once and caches them; concurrent calls for one slice share a single import. */
export async function loadMessageFamilies(families: readonly MessageFamily[]): Promise<void> {
  await Promise.all(families.map(async (family) => {
    if (loadedFamilies.has(family)) return
    let pending = pendingFamilies.get(family)
    if (pending === undefined) {
      const request = familyLoaders[family]().then((loaded) => {
        loadedFamilies.set(family, loaded)
      }).finally(() => {
        pendingFamilies.delete(family)
      })
      pendingFamilies.set(family, request)
      pending = request
    }
    await pending
  }))
}

/** The slices already registered (tests assert shell labels before any of them load). */
export function loadedMessageFamilies(): readonly MessageFamily[] {
  return familyOrder.filter((family) => loadedFamilies.has(family))
}

function lazyMessage(key: MessageKey): string | undefined {
  for (let index = familyOrder.length - 1; index >= 0; index -= 1) {
    const slice = loadedFamilies.get(familyOrder[index]!)
    const value = slice?.[key]
    if (value !== undefined) return value
  }
  return undefined
}

export function t(key: MessageKey, params?: MessageParams): string {
  const template = (table[key] ?? lazyMessage(key)) as string
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}
