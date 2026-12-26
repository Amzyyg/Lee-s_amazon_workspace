import type { enAgent } from './en.agent'

export const zhCNAgent: Record<keyof typeof enAgent, string> = {
  'agent.nav.console': 'Agent 经营台',
  'agent.console.title': 'Agent 经营台',
  'agent.nav.categoryResearch': '类目市场调研',
  'agent.categoryResearch.title': '类目市场调研',
  'agent.nav.productResearch': '指定产品调研',
  'agent.productResearch.title': '指定产品调研',
  'agent.nav.vocAnalysis': '运营分析 · VOC',
  'agent.vocAnalysis.title': 'VOC 分析',
  'agent.space.ops': '运营空间',
  'agent.space.selection': '产品开发 · 选品空间',
  'agent.space.reserved': '综合复盘 / 财务采购',
  'agent.space.reservedTag': '二期预留',
  'agent.artifact.open': '打开报告',
  'agent.artifact.close': '收起',
  'agent.artifact.expand': '一键放大',
  'agent.artifact.restore': '还原窄栏',
}
