import { computed, ref, watch } from 'vue'
import type { McpService } from './useAgentConsole'
import type { ResearchEstimate, ResearchPlan } from '../research/useResearchAgent'

export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'stopped'

export interface StepError {
  code: string
  message: string
}

export interface AgentStep {
  id: string
  title: string | null
  state: StepState
  paid: boolean
  startedAt: number | string | null
  elapsedMs: number | null
  condition: string | null
  rule: string | null
  truncated: boolean | null
  done: number | null
  total: number | null
  error: StepError | null
}

export interface StepWaiting {
  stepId: string
  message: string
  canRetry: boolean
}

export interface StepVisual {
  glyph: string
  label: string
  toneClass: 'is-done' | 'is-run' | 'is-wait' | 'is-err' | 'is-skip' | 'is-stop' | 'is-pend'
}

export interface PaidBarSummary {
  reusableText: string
  maxNewCalls: number
  monthUsageText: string
  servicesText: string
}

export interface ActionSnapshot {
  sessionId: string
  revision: number
  planId?: string | null
  planRevision?: number | null
}

export interface QueuedFollowUpItem {
  id: number
  text: string
  editing: boolean
  draft: string
}

export interface VocPartialCounts {
  analyzed: number
  remaining: number
  adviceAnalyzed?: number | null
}

const PROVIDER_NAMES: Record<string, string> = {
  sellersprite: '卖家精灵',
  xydc: '西柚',
}

export function mapStepVisual(step: Pick<AgentStep, 'id' | 'state'>, waiting: StepWaiting | null): StepVisual {
  if (waiting && waiting.stepId === step.id) {
    return { glyph: '!', label: '等待处理', toneClass: 'is-wait' }
  }
  switch (step.state) {
    case 'done':
      return { glyph: '✓', label: '已完成', toneClass: 'is-done' }
    case 'running':
      return { glyph: '', label: '进行中', toneClass: 'is-run' }
    case 'failed':
      return { glyph: '!', label: '失败', toneClass: 'is-err' }
    case 'skipped':
      return { glyph: '–', label: '已跳过', toneClass: 'is-skip' }
    case 'stopped':
      return { glyph: '■', label: '已停止', toneClass: 'is-stop' }
    default:
      return { glyph: '○', label: '待执行', toneClass: 'is-pend' }
  }
}

export function shouldStepsBoxOpen(
  sessionState: string | null | undefined,
  steps: readonly AgentStep[],
  waiting: StepWaiting | null,
): boolean {
  if (waiting) return true
  if (sessionState === 'running' || sessionState === 'queued' || sessionState === 'failed') return true
  if (sessionState === 'reported') return false
  return steps.some((s) => s.state === 'running' || s.state === 'failed')
}

export function buildStepsSummary(
  steps: readonly AgentStep[],
  sessionState: string | null | undefined,
  waiting: StepWaiting | null,
): string {
  const total = steps.length
  const doneCount = steps.filter((s) => s.state === 'done').length
  if (waiting) return `等待处理（已完成 ${doneCount} / ${total} 步）`
  if (sessionState === 'failed') return `执行失败（已完成 ${doneCount} / ${total} 步）`
  if (sessionState === 'stopped') return `已停止（已完成 ${doneCount} / ${total} 步）`
  if (sessionState === 'running') {
    const runningIdx = steps.findIndex((s) => s.state === 'running')
    return runningIdx >= 0
      ? `正在执行第 ${runningIdx + 1} / ${total} 步`
      : `运行中（已完成 ${doneCount} / ${total} 步）`
  }
  return `已完成 ${doneCount} / ${total} 步`
}

export function formatStepDuration(elapsedMs: number | null | undefined): string {
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0) return '未知'
  if (elapsedMs < 1000) return `${Math.round(elapsedMs)}ms`
  const sec = elapsedMs / 1000
  if (sec < 60) return `${sec.toFixed(1)}s`
  const mins = Math.floor(sec / 60)
  const rem = Math.round(sec % 60)
  return `${mins}m ${rem}s`
}

export function formatStepTruncated(truncated: boolean | null | undefined): string {
  if (truncated === true) return '是（已截断）'
  if (truncated === false) return '否'
  return '未知'
}

export function formatStepProgress(done: number | null | undefined, total: number | null | undefined): string {
  if (typeof done !== 'number' || typeof total !== 'number' || !Number.isFinite(done) || !Number.isFinite(total)) {
    return ''
  }
  return `${done} / ${total}`
}

export function hasPartialCompletion(
  sessionState: string | null | undefined,
  opts: {
    gapsCount?: number
    failedItems?: number
    steps?: readonly AgentStep[]
    partial?: { analyzed: number; remaining: number } | null
  },
): boolean {
  if (sessionState !== 'reported') return false
  if (opts.partial != null) return true
  if ((opts.gapsCount ?? 0) > 0) return true
  if ((opts.failedItems ?? 0) > 0) return true
  return (opts.steps ?? []).some((s) => s.state === 'failed' || s.state === 'skipped')
}

export function shouldWarnOnStop(activePhase: string | null | undefined): boolean {
  return activePhase === 'collect'
}

export function buildPaidBarSummary(
  plan: ResearchPlan | null,
  estimate: ResearchEstimate | null,
  mcps: readonly McpService[],
): PaidBarSummary {
  const reusableText =
    typeof estimate?.reusable === 'number' && Number.isFinite(estimate.reusable)
      ? `${estimate.reusable} 次`
      : '未知'
  const services = plan?.services ?? []
  const maxNewCalls = services.reduce((sum, s) => sum + s.plannedCalls, 0)
  const servicesText =
    services.length > 0
      ? services
          .map((s) => `${PROVIDER_NAMES[s.providerId] ?? s.providerId} ${s.plannedCalls} 次（上限 ${s.maxBillableCalls} 次）`)
          .join(' · ')
      : '未知'
  const usageParts: string[] = []
  for (const svc of services) {
    const matched = mcps.find((m) => m.providerId === svc.providerId)
    if (!matched) continue
    const name = PROVIDER_NAMES[svc.providerId] ?? svc.providerId
    const uncertain = matched.usage.monthUncertain > 0 ? `（含 ${matched.usage.monthUncertain} 次结果不明）` : ''
    usageParts.push(`${name} ${matched.usage.monthCalls} 次${uncertain}`)
  }
  return {
    reusableText,
    maxNewCalls,
    monthUsageText: usageParts.length > 0 ? usageParts.join(' · ') : '未知',
    servicesText,
  }
}

export function formatReconnectNotice(opts: {
  attempt: number
  recovered: boolean
  disconnected: boolean
}): { visible: boolean; recovered: boolean; text: string } {
  if (opts.recovered) {
    return { visible: true, recovered: true, text: '连接已恢复，已同步最新进度，分析继续进行。' }
  }
  if (opts.attempt > 0 || opts.disconnected) {
    const n = opts.attempt > 0 ? opts.attempt : 1
    return {
      visible: true,
      recovered: false,
      text: `连接断开，正在重连（第 ${n} 次）… 分析仍在服务器上运行，不会丢失。`,
    }
  }
  return { visible: false, recovered: false, text: '' }
}

export function canPerformSessionAction(opts: {
  sessionLoading: boolean
  shown: ActionSnapshot | null
  expected?: ActionSnapshot | null
}): boolean {
  if (opts.sessionLoading) return false
  if (!opts.shown) return false
  if (opts.expected) {
    if (opts.shown.sessionId !== opts.expected.sessionId) return false
    if (opts.shown.revision !== opts.expected.revision) return false
    if (opts.expected.planId !== undefined && (opts.shown.planId ?? null) !== opts.expected.planId) {
      return false
    }
    if (
      opts.expected.planRevision !== undefined &&
      (opts.shown.planRevision ?? null) !== opts.expected.planRevision
    ) {
      return false
    }
  }
  return true
}

export function shouldDispatchNextFollowUp(opts: {
  queue: readonly QueuedFollowUpItem[]
  queueSessionId: string | null
  currentSessionId: string | null
  sessionState: string | null | undefined
  hasReport: boolean
  dispatching: boolean
  sessionLoading: boolean
  pending?: boolean
}): QueuedFollowUpItem | null {
  if (opts.dispatching || opts.sessionLoading || opts.pending) return null
  if (opts.queue.length === 0 || !opts.queueSessionId) return null
  if (opts.currentSessionId !== opts.queueSessionId) return null
  if (opts.sessionState !== 'reported' || !opts.hasReport) return null
  const head = opts.queue[0]
  if (!head || head.editing || head.text.trim() === '') return null
  return head
}

export function settleFollowUpDispatch(
  queue: readonly QueuedFollowUpItem[],
  dispatchedId: number,
  accepted: boolean,
): QueuedFollowUpItem[] {
  if (!accepted) return [...queue]
  return queue.filter((item) => item.id !== dispatchedId)
}

export function shouldAcceptSessionUpdate(
  current: { id: string; revision: number; cursor: number } | null,
  incoming: { id: string; revision: number; cursor: number },
): boolean {
  if (!current || current.id !== incoming.id) return true
  if (incoming.revision < current.revision) return false
  if (incoming.cursor < current.cursor) return false
  return true
}

export function formatVocPartialNotice(partial: VocPartialCounts | null | undefined): string {
  if (!partial) return ''
  const base = `部分报告：已分析 ${partial.analyzed} 条，未分析 ${partial.remaining} 条，结论可能不全。`
  const adviceAnalyzed =
    typeof partial.adviceAnalyzed === 'number' && Number.isFinite(partial.adviceAnalyzed)
      ? partial.adviceAnalyzed
      : partial.analyzed
  if (adviceAnalyzed !== partial.analyzed) {
    return `${base}改进建议基于生成时的 ${adviceAnalyzed} 条，尚未更新。`
  }
  return base
}

export interface ResearchRunControlsSession {
  id: string
  revision: number
  state: string
  activePhase: string | null
  plan: { planId: string; revision: number; services: readonly unknown[] } | null
  report: unknown
}

export function useResearchRunControls(opts: {
  entry: () => string
  session: () => ResearchRunControlsSession | null
  sessionLoading: () => boolean
  pending: () => boolean
  dispatchSend: (text: string) => Promise<boolean>
  onSessionSwitch?: (nextId: string | null) => void
  onRevisionChange?: () => void
  onRestoreQueue?: (joined: string) => void
}) {
  const queuedFollowUps = ref<QueuedFollowUpItem[]>([])
  const queuedSessionId = ref<string | null>(null)
  const dispatchingFollowUp = ref(false)
  let nextFollowUpId = 1
  const stopConfirmOpen = ref(false)
  const paidDeclinedRevision = ref<number | null>(null)
  const decisionLog = ref('')
  const decisionPlanKey = ref<string | null>(null)

  const hasReport = computed(() => opts.session()?.report != null)
  const currentPlanKey = computed<string | null>(() => {
    const p = opts.session()?.plan
    return p && p.services.length > 0 ? `${p.planId}:${p.revision}` : null
  })

  function restoreQueueToInput(): void {
    if (queuedFollowUps.value.length === 0) return
    const joined = queuedFollowUps.value.map((q) => q.text).join('\n')
    queuedFollowUps.value = []
    queuedSessionId.value = null
    opts.onRestoreQueue?.(joined)
  }

  watch(
    [() => opts.entry(), () => opts.session()?.id ?? null] as const,
    ([nextEntry, nextId], [prevEntry, prevId]) => {
      if (nextEntry === prevEntry && nextId === prevId) return
      stopConfirmOpen.value = false
      paidDeclinedRevision.value = null
      decisionLog.value = ''
      decisionPlanKey.value = null
      if (queuedFollowUps.value.length > 0) {
        restoreQueueToInput()
      }
      opts.onSessionSwitch?.(nextId)
    },
  )

  watch(
    () => opts.session()?.revision,
    () => {
      paidDeclinedRevision.value = null
      opts.onRevisionChange?.()
    },
  )

  watch(currentPlanKey, (nextKey) => {
    if (nextKey && decisionLog.value && nextKey !== decisionPlanKey.value) {
      decisionLog.value = ''
      decisionPlanKey.value = null
    }
  })

  watch(
    [() => opts.session()?.state ?? null, () => opts.session()?.activePhase ?? null] as const,
    ([st, phase]) => {
      if (st !== 'running' || phase !== 'collect') stopConfirmOpen.value = false
    },
  )

  async function tryDrainFollowUps(): Promise<void> {
    const head = shouldDispatchNextFollowUp({
      queue: queuedFollowUps.value,
      queueSessionId: queuedSessionId.value,
      currentSessionId: opts.session()?.id ?? null,
      sessionState: opts.session()?.state,
      hasReport: hasReport.value,
      dispatching: dispatchingFollowUp.value,
      sessionLoading: opts.sessionLoading(),
      pending: opts.pending(),
    })
    if (!head) return
    dispatchingFollowUp.value = true
    let ok = false
    try {
      ok = await opts.dispatchSend(head.text)
      queuedFollowUps.value = settleFollowUpDispatch(queuedFollowUps.value, head.id, ok)
      if (queuedFollowUps.value.length === 0) queuedSessionId.value = null
    } finally {
      dispatchingFollowUp.value = false
    }
    if (
      ok &&
      !opts.pending() &&
      opts.session()?.state === 'reported' &&
      hasReport.value &&
      queuedFollowUps.value.length > 0
    ) {
      void tryDrainFollowUps()
    }
  }

  watch(
    [
      () => opts.session()?.id ?? null,
      () => opts.session()?.state ?? null,
      () => hasReport.value,
      () => opts.sessionLoading(),
      () => opts.pending(),
    ] as const,
    ([id]) => {
      if (queuedFollowUps.value.length === 0 || !queuedSessionId.value) return
      if (id !== queuedSessionId.value) {
        restoreQueueToInput()
        return
      }
      void tryDrainFollowUps()
    },
  )

  function enqueueFollowUp(text: string): void {
    const id = opts.session()?.id
    if (!id) return
    queuedFollowUps.value = [
      ...queuedFollowUps.value,
      { id: nextFollowUpId++, text, editing: false, draft: text },
    ]
    queuedSessionId.value = id
  }

  function startEditFollowUp(id: number): void {
    queuedFollowUps.value = queuedFollowUps.value.map((q) =>
      q.id === id ? { ...q, editing: true, draft: q.text } : q,
    )
  }

  function saveEditFollowUp(id: number): void {
    queuedFollowUps.value = queuedFollowUps.value.map((q) => {
      if (q.id !== id) return q
      const nextText = q.draft.trim()
      return nextText ? { ...q, text: nextText, editing: false } : { ...q, editing: false, draft: q.text }
    })
    void tryDrainFollowUps()
  }

  function cancelEditFollowUp(id: number): void {
    queuedFollowUps.value = queuedFollowUps.value.map((q) =>
      q.id === id ? { ...q, editing: false, draft: q.text } : q,
    )
    void tryDrainFollowUps()
  }

  function removeFollowUp(id: number): void {
    queuedFollowUps.value = queuedFollowUps.value.filter((q) => q.id !== id)
    if (queuedFollowUps.value.length === 0) queuedSessionId.value = null
    else void tryDrainFollowUps()
  }

  return {
    queuedFollowUps,
    queuedSessionId,
    dispatchingFollowUp,
    stopConfirmOpen,
    paidDeclinedRevision,
    decisionLog,
    decisionPlanKey,
    currentPlanKey,
    tryDrainFollowUps,
    restoreQueueToInput,
    enqueueFollowUp,
    startEditFollowUp,
    saveEditFollowUp,
    cancelEditFollowUp,
    removeFollowUp,
  }
}
