import type { enAgent } from './en.agent'

export const zhCNAgent: Record<keyof typeof enAgent, string> = {
  'agent.nav.chat': '经营 Agent',
  'agent.chat.title': '经营 Agent',
  'agent.nav.console': 'Agent 经营台',
  'agent.console.title': 'Agent 经营台',
  'agent.nav.categoryResearch': '类目市场调研',
  'agent.categoryResearch.title': '类目市场调研',
  'agent.nav.productResearch': '指定产品调研',
  'agent.productResearch.title': '指定产品调研',
  'agent.nav.vocAnalysis': '运营分析 · VOC',
  'agent.vocAnalysis.title': 'VOC 分析',
}
