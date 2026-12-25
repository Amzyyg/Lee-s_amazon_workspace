import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import {
  buildPaidBarSummary,
  buildStepsSummary,
  canPerformSessionAction,
  formatReconnectNotice,
  formatStepDuration,
  formatStepProgress,
  formatStepTruncated,
  formatVocPartialNotice,
  hasPartialCompletion,
  mapStepVisual,
  settleFollowUpDispatch,
  shouldAcceptSessionUpdate,
  shouldDispatchNextFollowUp,
  shouldStepsBoxOpen,
  shouldWarnOnStop,
  useResearchRunControls,
  type AgentStep,
  type QueuedFollowUpItem,
  type ResearchRunControlsSession,
} from '../src/views/agent/console/consoleSteps'
import type { McpService } from '../src/views/agent/console/useAgentConsole'
import type { ResearchEstimate, ResearchPlan } from '../src/views/agent/research/useResearchAgent'
import { describeVocError, parseVocPartial, VocApiError } from '../src/views/agent/voc/useVocAgent'

function makeStep(overrides: Partial<AgentStep> = {}): AgentStep {
  return {
    id: 's1',
    title: '读取类目趋势',
    state: 'done',
    paid: false,
    startedAt: null,
    elapsedMs: 1200,
    condition: 'UK · 近 12 个月',
    rule: '仅读缓存',
    truncated: false,
    done: null,
    total: null,
    error: null,
    ...overrides,
  }
}

describe('consoleSteps mapping logic', () => {
  it('maps step visual shape and text for every state plus waiting override', () => {
    assert.deepEqual(mapStepVisual(makeStep({ state: 'done' }), null), {
      glyph: '✓',
      label: '已完成',
      toneClass: 'is-done',
    })
    assert.deepEqual(mapStepVisual(makeStep({ state: 'running' }), null), {
      glyph: '',
      label: '进行中',
      toneClass: 'is-run',
    })
    assert.deepEqual(mapStepVisual(makeStep({ state: 'failed' }), null), {
      glyph: '!',
      label: '失败',
      toneClass: 'is-err',
    })
    assert.deepEqual(mapStepVisual(makeStep({ state: 'skipped' }), null), {
      glyph: '–',
      label: '已跳过',
      toneClass: 'is-skip',
    })
    assert.deepEqual(mapStepVisual(makeStep({ state: 'stopped' }), null), {
      glyph: '■',
      label: '已停止',
      toneClass: 'is-stop',
    })
    assert.deepEqual(mapStepVisual(makeStep({ state: 'pending' }), null), {
      glyph: '○',
      label: '待执行',
      toneClass: 'is-pend',
    })
    assert.deepEqual(
      mapStepVisual(makeStep({ id: 's2', state: 'running' }), {
        stepId: 's2',
        message: 'timeout',
        canRetry: true,
      }),
      { glyph: '!', label: '等待处理', toneClass: 'is-wait' },
    )
  })

  it('auto-opens steps while running, waiting, queued or failed and folds when reported', () => {
    const doneSteps = [makeStep({ id: 's1', state: 'done' })]
    assert.equal(shouldStepsBoxOpen('running', doneSteps, null), true)
    assert.equal(shouldStepsBoxOpen('queued', doneSteps, null), true)
    assert.equal(shouldStepsBoxOpen('failed', doneSteps, null), true)
    assert.equal(
      shouldStepsBoxOpen('reported', doneSteps, { stepId: 's1', message: 'err', canRetry: false }),
      true,
    )
    assert.equal(shouldStepsBoxOpen('reported', doneSteps, null), false)
  })

  it('builds step summaries and formats duration, truncation and progress', () => {
    const steps = [makeStep({ id: 's1', state: 'done' }), makeStep({ id: 's2', state: 'running' })]
    assert.equal(buildStepsSummary(steps, 'running', null), '正在执行第 2 / 2 步')
    assert.equal(
      buildStepsSummary(steps, 'running', { stepId: 's2', message: 'fail', canRetry: true }),
      '等待处理（已完成 1 / 2 步）',
    )
    assert.equal(buildStepsSummary(steps, 'reported', null), '已完成 1 / 2 步')
    assert.equal(formatStepDuration(450), '450ms')
    assert.equal(formatStepDuration(2350), '2.4s')
    assert.equal(formatStepDuration(125000), '2m 5s')
    assert.equal(formatStepDuration(null), '未知')
    assert.equal(formatStepTruncated(true), '是（已截断）')
    assert.equal(formatStepTruncated(false), '否')
    assert.equal(formatStepTruncated(null), '未知')
    assert.equal(formatStepProgress(12, 30), '12 / 30')
    assert.equal(formatStepProgress(null, 30), '')
  })

  it('detects partial completion and stop-during-collect warning', () => {
    assert.equal(hasPartialCompletion('reported', { gapsCount: 1 }), true)
    assert.equal(hasPartialCompletion('reported', { failedItems: 2 }), true)
    assert.equal(
      hasPartialCompletion('reported', { steps: [makeStep({ state: 'skipped' })] }),
      true,
    )
    assert.equal(hasPartialCompletion('reported', { steps: [makeStep({ state: 'done' })] }), false)
    assert.equal(hasPartialCompletion('reported', { partial: { analyzed: 12, remaining: 8 } }), true)
    assert.equal(hasPartialCompletion('reported', { partial: null }), false)
    assert.equal(hasPartialCompletion('stopped', { partial: { analyzed: 12, remaining: 8 } }), false)
    assert.equal(hasPartialCompletion('running', { gapsCount: 3 }), false)
    assert.equal(shouldWarnOnStop('collect'), true)
    assert.equal(shouldWarnOnStop('model'), false)
    assert.equal(shouldWarnOnStop(null), false)
  })

  it('parses VOC partial counts safely and maps partialUnavailable errors to Chinese', () => {
    assert.deepEqual(parseVocPartial({ analyzed: 18, remaining: 7 }), {
      analyzed: 18,
      remaining: 7,
      adviceAnalyzed: 18,
    })
    assert.deepEqual(parseVocPartial({ analyzed: 0, remaining: 3 }), {
      analyzed: 0,
      remaining: 3,
      adviceAnalyzed: 0,
    })
    assert.deepEqual(parseVocPartial({ analyzed: 24, remaining: 0, adviceAnalyzed: 18 }), {
      analyzed: 24,
      remaining: 0,
      adviceAnalyzed: 18,
    })
    assert.equal(parseVocPartial(undefined), null)
    assert.equal(parseVocPartial(null), null)
    assert.equal(parseVocPartial({ analyzed: 10 }), null)
    assert.equal(parseVocPartial({ analyzed: -1, remaining: 5 }), null)
    assert.equal(parseVocPartial({ analyzed: Number.NaN, remaining: 2 }), null)
    const msg = describeVocError(new VocApiError('conflict', 409, 'partialUnavailable'))
    assert.ok(msg.includes('刷新'))
  })

  it('builds paid bar summary with reused count, max new calls and monthly usage', () => {
    const plan: ResearchPlan = {
      planId: 'p1',
      revision: 2,
      services: [
        {
          providerId: 'sellersprite',
          policyRevision: 1,
          steps: [{ tool: 'category_trend', calls: 4 }],
          plannedCalls: 4,
          maxBillableCalls: 10,
          unit: 'request',
          estimatedUnits: 4,
        },
      ],
    }
    const estimate: ResearchEstimate = {
      total: 6,
      reusable: 2,
      estimatedNewCalls: 4,
      authorizedCap: 10,
    }
    const mcps: McpService[] = [
      {
        providerId: 'sellersprite',
        revision: 1,
        enabled: true,
        agents: ['category'],
        tools: [],
        availableTools: [],
        maxBillableCalls: 10,
        keyState: 'verified',
        lastProbe: null,
        usage: { monthCalls: 38, monthUncertain: 1 },
      },
    ]
    const summary = buildPaidBarSummary(plan, estimate, mcps)
    assert.equal(summary.reusableText, '2 次')
    assert.equal(summary.maxNewCalls, 4)
    assert.equal(summary.monthUsageText, '卖家精灵 38 次（含 1 次结果不明）')
    assert.equal(buildPaidBarSummary(plan, null, []).monthUsageText, '未知')
  })

  it('formats reconnecting and recovered notices', () => {
    assert.equal(
      formatReconnectNotice({ attempt: 0, recovered: false, disconnected: false }).visible,
      false,
    )
    const reconn = formatReconnectNotice({ attempt: 2, recovered: false, disconnected: true })
    assert.equal(reconn.visible, true)
    assert.equal(reconn.recovered, false)
    assert.ok(reconn.text.includes('第 2 次'))
    const rec = formatReconnectNotice({ attempt: 2, recovered: true, disconnected: false })
    assert.equal(rec.visible, true)
    assert.equal(rec.recovered, true)
  })

  it('guards session actions during session switch and on snapshot mismatch', () => {
    const shown = { sessionId: 's1', revision: 3, planId: 'p1', planRevision: 2 }
    assert.equal(canPerformSessionAction({ sessionLoading: true, shown, expected: shown }), false)
    assert.equal(canPerformSessionAction({ sessionLoading: false, shown: null, expected: shown }), false)
    assert.equal(canPerformSessionAction({ sessionLoading: false, shown, expected: shown }), true)
    assert.equal(
      canPerformSessionAction({ sessionLoading: false, shown, expected: { ...shown, sessionId: 's2' } }),
      false,
    )
    assert.equal(
      canPerformSessionAction({ sessionLoading: false, shown, expected: { ...shown, revision: 2 } }),
      false,
    )
    assert.equal(
      canPerformSessionAction({ sessionLoading: false, shown, expected: { ...shown, planId: 'p2' } }),
      false,
    )
    assert.equal(
      canPerformSessionAction({ sessionLoading: false, shown, expected: { ...shown, planRevision: 1 } }),
      false,
    )
  })

  it('dispatches queued follow-ups in order and keeps items on failure', () => {
    const q: QueuedFollowUpItem[] = [
      { id: 1, text: 'first', editing: false, draft: 'first' },
      { id: 2, text: 'second', editing: false, draft: 'second' },
    ]
    const head = shouldDispatchNextFollowUp({
      queue: q,
      queueSessionId: 's1',
      currentSessionId: 's1',
      sessionState: 'reported',
      hasReport: true,
      dispatching: false,
      sessionLoading: false,
    })
    assert.equal(head?.id, 1)
    assert.equal(
      shouldDispatchNextFollowUp({
        queue: q,
        queueSessionId: 's1',
        currentSessionId: 's1',
        sessionState: 'reported',
        hasReport: true,
        dispatching: true,
        sessionLoading: false,
      }),
      null,
    )
    assert.equal(
      shouldDispatchNextFollowUp({
        queue: [{ ...q[0]!, editing: true }, q[1]!],
        queueSessionId: 's1',
        currentSessionId: 's1',
        sessionState: 'reported',
        hasReport: true,
        dispatching: false,
        sessionLoading: false,
      }),
      null,
    )
    assert.deepEqual(
      settleFollowUpDispatch(q, 1, false).map((item) => item.id),
      [1, 2],
    )
    assert.deepEqual(
      settleFollowUpDispatch(q, 1, true).map((item) => item.id),
      [2],
    )
  })

  it('rejects session updates with a lower revision or lower cursor for the same session', () => {
    const cur = { id: 's1', revision: 4, cursor: 12 }
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's1', revision: 4, cursor: 11 }), false)
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's1', revision: 5, cursor: 11 }), false)
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's1', revision: 3, cursor: 13 }), false)
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's1', revision: 4, cursor: 12 }), true)
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's1', revision: 4, cursor: 13 }), true)
    assert.equal(shouldAcceptSessionUpdate(cur, { id: 's2', revision: 1, cursor: 0 }), true)
  })

  it('formats VOC partial notice with optional stale-advice line', () => {
    assert.equal(formatVocPartialNotice(null), '')
    assert.equal(
      formatVocPartialNotice({ analyzed: 20, remaining: 5 }),
      '部分报告：已分析 20 条，未分析 5 条，结论可能不全。',
    )
    assert.equal(
      formatVocPartialNotice({ analyzed: 20, remaining: 5, adviceAnalyzed: 20 }),
      '部分报告：已分析 20 条，未分析 5 条，结论可能不全。',
    )
    assert.equal(
      formatVocPartialNotice({ analyzed: 30, remaining: 0, adviceAnalyzed: 20 }),
      '部分报告：已分析 30 条，未分析 0 条，结论可能不全。改进建议基于生成时的 20 条，尚未更新。',
    )
  })

  it('keeps decision line and open stop warning across reactive session replacements with same id', async () => {
    const scope = effectScope()
    const entry = ref('category')
    const session = shallowRef<ResearchRunControlsSession | null>({
      id: 's1',
      revision: 2,
      state: 'running',
      activePhase: 'collect',
      plan: null,
      report: null,
    })
    const loading = ref(false)
    const pending = ref(false)
    let controls!: ReturnType<typeof useResearchRunControls>
    scope.run(() => {
      controls = useResearchRunControls({
        entry: () => entry.value,
        session: () => session.value,
        sessionLoading: () => loading.value,
        pending: () => pending.value,
        dispatchSend: async () => true,
      })
    })
    controls.decisionLog.value = '付费确认记录：已确认查询'
    controls.decisionPlanKey.value = 'p1:1'
    controls.stopConfirmOpen.value = true

    // Replace session with a new object for the same id (simulating SSE progress update)
    session.value = {
      id: 's1',
      revision: 2,
      state: 'running',
      activePhase: 'collect',
      plan: null,
      report: null,
    }
    await nextTick()
    assert.equal(controls.decisionLog.value, '付费确认记录：已确认查询')
    assert.equal(controls.stopConfirmOpen.value, true)

    // Leaving collect clears stop warning, decision line still survives
    session.value = {
      id: 's1',
      revision: 2,
      state: 'running',
      activePhase: 'model',
      plan: null,
      report: null,
    }
    await nextTick()
    assert.equal(controls.stopConfirmOpen.value, false)
    assert.equal(controls.decisionLog.value, '付费确认记录：已确认查询')

    // Switching to another session id clears decision line
    session.value = {
      id: 's2',
      revision: 1,
      state: 'draft',
      activePhase: null,
      plan: null,
      report: null,
    }
    await nextTick()
    assert.equal(controls.decisionLog.value, '')
    scope.stop()
  })

  it('drains queued follow-ups after pending clears without stranding or double-sending', async () => {
    const scope = effectScope()
    const entry = ref('category')
    const session = shallowRef<ResearchRunControlsSession | null>({
      id: 's1',
      revision: 2,
      state: 'running',
      activePhase: 'model',
      plan: null,
      report: null,
    })
    const loading = ref(false)
    const pending = ref(true)
    const sent: string[] = []
    let controls!: ReturnType<typeof useResearchRunControls>
    scope.run(() => {
      controls = useResearchRunControls({
        entry: () => entry.value,
        session: () => session.value,
        sessionLoading: () => loading.value,
        pending: () => pending.value,
        dispatchSend: async (text) => {
          if (pending.value) return false
          pending.value = true
          sent.push(text)
          await Promise.resolve()
          pending.value = false
          return true
        },
      })
    })

    controls.enqueueFollowUp('follow-up 1')
    controls.enqueueFollowUp('follow-up 2')

    // Final stream event arrives while a step action or request is still pending
    session.value = {
      id: 's1',
      revision: 2,
      state: 'reported',
      activePhase: null,
      plan: null,
      report: { title: 'r1' },
    }
    await nextTick()
    assert.deepEqual(sent, [])
    assert.equal(controls.queuedFollowUps.value.length, 2)

    // Pending clears -> both follow-ups drain in order, each sent exactly once
    pending.value = false
    await nextTick()
    await new Promise((r) => setTimeout(r, 10))
    assert.deepEqual(sent, ['follow-up 1', 'follow-up 2'])
    assert.equal(controls.queuedFollowUps.value.length, 0)
    scope.stop()
  })
})
