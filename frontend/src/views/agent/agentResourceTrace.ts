// Skill-centric API §3 resource trace presentation. Pure helpers (unit-testable): a `hint` is only "listed to the model", a `read`
// is only "a read tool returned this slice"; neither is shown as a citation. A record without a phase stays unknown.
import type { ResourceKind, ResourceTrace } from '../../types/agentWorkspace'

const KIND_TEXT: Record<ResourceKind, string> = {
  skill: 'Skill',
  card: '产品资料卡',
  memory: '长期约定',
  knowledge: '适用知识',
  document: '文档',
}

export const resourceKindText = (kind: ResourceKind): string => KIND_TEXT[kind] ?? kind

export function resourcePhaseText(phase: ResourceTrace['phase']): string {
  if (phase === 'hint') return '提示（未读取）'
  if (phase === 'read') return '已读取片段'
  return '阶段未记录'
}

/** "第 a–b 项 / 共 total" for a bounded slice; `more` says the host has more beyond this slice. Never invents a range. */
export function resourceRangeText(trace: Pick<ResourceTrace, 'offset' | 'count' | 'total' | 'more'>): string {
  const { offset, count, total, more } = trace
  const range = count > 0 ? `${offset + 1}–${offset + count}` : '0'
  return `${range} / ${total}${more ? ' · 还有更多' : ''}`
}

export interface ResourceSummary { hint: number; read: number; unknown: number }

export function summarizeResources(resources: readonly ResourceTrace[]): ResourceSummary {
  const summary: ResourceSummary = { hint: 0, read: 0, unknown: 0 }
  for (const item of resources) {
    if (item.phase === 'hint') summary.hint += 1
    else if (item.phase === 'read') summary.read += 1
    else summary.unknown += 1
  }
  return summary
}

/** Stable key for v-for: repeated reads of the same resource at different offsets are distinct rows. */
export const resourceKey = (item: ResourceTrace, index: number): string =>
  `${item.kind}:${item.id}:${item.version}:${item.phase ?? '?'}:${item.offset}:${index}`
