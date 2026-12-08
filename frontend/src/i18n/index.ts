// Minimal typed message lookup (no new dependency). The parent localizes en.ts later
// by adding a locale table with the same keys; design does not change.
import { en } from './en'
import { zhCN } from './zh-CN'
import { enParity } from './en.parity'
import { zhCNParity } from './zh-CN.parity'
import { enOperations } from './en.operations'
import { zhCNOperations } from './zh-CN.operations'
import { enCompetitor } from './en.competitor'
import { zhCNCompetitor } from './zh-CN.competitor'
import { enSharedServices } from './en.sharedServices'
import { zhCNSharedServices } from './zh-CN.sharedServices'
import { enModels } from './en.models'
import { zhCNModels } from './zh-CN.models'
import { enPromotions } from './en.promotions'
import { zhCNPromotions } from './zh-CN.promotions'
import { enAnomalies } from './en.anomalies'
import { zhCNAnomalies } from './zh-CN.anomalies'
import { enJev } from './en.jev'
import { zhCNJev } from './zh-CN.jev'
import { enDiagnostics } from './en.diagnostics'
import { zhCNDiagnostics } from './zh-CN.diagnostics'
import { enGoals } from './en.goals'
import { zhCNGoals } from './zh-CN.goals'
import { enAging } from './en.aging'
import { zhCNAging } from './zh-CN.aging'
import { enDailyReview } from './en.dailyReview'
import { zhCNDailyReview } from './zh-CN.dailyReview'
import { enFbaDistribution } from './en.fbaDistribution'
import { zhCNFbaDistribution } from './zh-CN.fbaDistribution'
import { enFbaWorkspace, zhCNFbaWorkspace } from './fbaWorkspace'
import { enDomesticWorkspace, zhCNDomesticWorkspace } from './domesticWorkspace'
import { enOverviewWorkspace, zhCNOverviewWorkspace } from './overviewWorkspace'
import { enSalesPersonnel } from './en.salesPersonnel'
import { zhCNSalesPersonnel } from './zh-CN.salesPersonnel'
import { enAgent } from './en.agent'
import { zhCNAgent } from './zh-CN.agent'
import { enAmazonMonitor } from './en.amazonMonitor'
import { zhCNAmazonMonitor } from './zh-CN.amazonMonitor'
import { enAuth, zhCNAuth } from './auth'
import { enTools } from './en.tools'
import { zhCNTools } from './zh-CN.tools'
import { enProducts } from './en.products'
import { zhCNProducts } from './zh-CN.products'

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

const table: Record<MessageKey, string> = {
  ...zhCN,
  ...zhCNParity,
  ...zhCNOperations,
  ...zhCNCompetitor,
  ...zhCNSharedServices,
  ...zhCNModels,
  ...zhCNPromotions,
  ...zhCNAnomalies,
  ...zhCNJev,
  ...zhCNDiagnostics,
  ...zhCNGoals,
  ...zhCNAging,
  ...zhCNDailyReview,
  ...zhCNFbaDistribution,
  ...zhCNFbaWorkspace,
  ...zhCNDomesticWorkspace,
  ...zhCNOverviewWorkspace,
  ...zhCNSalesPersonnel,
  ...zhCNAgent,
  ...zhCNAmazonMonitor,
  ...zhCNAuth,
  ...zhCNTools,
  ...zhCNProducts,
}

export function t(key: MessageKey, params?: MessageParams): string {
  const template = table[key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}
