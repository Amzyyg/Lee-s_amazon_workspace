import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, effectScope, h, nextTick, ref, shallowRef } from 'vue'
import ResearchPane from '../src/views/agent/console/ResearchPane.vue'
import ConsoleSteps from '../src/views/agent/console/ConsoleSteps.vue'
import ConsolePaidBar from '../src/views/agent/console/ConsolePaidBar.vue'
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
import {
  useResearchAgent,
  type ResearchEstimate,
  type ResearchPlan,
} from '../src/views/agent/research/useResearchAgent'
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

interface PaidNode {
  tag: string
  props: Record<string, unknown>
  children: PaidNode[]
  parent: PaidNode | null
  text: string
}

function mountPaid(props: Record<string, unknown>) {
  const make = (tag: string, text = ''): PaidNode => ({ tag, props: {}, children: [], parent: null, text })
  const renderer = createRenderer<PaidNode, PaidNode>({
    createElement: (tag) => make(tag),
    createText: (text) => make('#text', text),
    createComment: () => make('#comment'),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text },
    patchProp: (node, key, _old, value) => { node.props[key] = value },
    parentNode: (node) => node.parent,
    nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    insert: (node, parent, anchor) => {
      node.parent = parent
      const at = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
    },
    remove: (node) => {
      node.parent?.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = null
    },
  })
  const root = make('root')
  const app = renderer.createApp(ConsolePaidBar, props)
  app.mount(root)
  const all = (node: PaidNode): PaidNode[] => [node, ...node.children.flatMap(all)]
  const button = (cls: string) => () => all(root).find((n) => n.tag === 'button' && String(n.props.class).includes(cls))!
  return { confirm: button('pay-confirm'), decline: button('pay-deny'), unmount: () => app.unmount() }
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

describe('ConsolePaidBar click-only confirmation', () => {
  const snapshot = { sessionId: 's1', revision: 2, planId: 'p1', planRevision: 2 }
  const summary = { reusableText: '2 次', maxNewCalls: 4, monthUsageText: '未知', servicesText: '卖家精灵 4 次' }

  function mountBar(extra: Record<string, unknown> = {}) {
    const events: Array<[string, unknown]> = []
    const view = mountPaid({
      summary,
      snapshot,
      onConfirmPaid: (value: unknown) => events.push(['confirm', value]),
      onDeclinePaid: (value: unknown) => events.push(['decline', value]),
      ...extra,
    })
    return { events, ...view }
  }

  it('blocks Enter, Space and Esc including held-down repeats and never emits from keys', () => {
    const { events, confirm, unmount } = mountBar()
    for (const type of ['onKeydown', 'onKeyup']) {
      for (const key of ['Enter', ' ', 'Spacebar', 'Escape', 'Esc']) {
        for (const repeat of [false, true]) {
          let prevented = false
          let stopped = false
          ;(confirm().props[type] as (e: unknown) => void)({
            key,
            repeat,
            preventDefault: () => { prevented = true },
            stopPropagation: () => { stopped = true },
          })
          assert.deepEqual([prevented, stopped], [true, true], `${type} ${key}`)
        }
      }
    }
    let tabPrevented = false
    ;(confirm().props.onKeydown as (e: unknown) => void)({ key: 'Tab', preventDefault: () => { tabPrevented = true } })
    assert.equal(tabPrevented, false)
    assert.deepEqual(events, [])
    unmount()
  })

  it('passes the shown snapshot on click', () => {
    const { events, confirm, decline, unmount } = mountBar()
    ;(confirm().props.onClick as () => void)()
    ;(decline().props.onClick as () => void)()
    assert.deepEqual(events, [['confirm', snapshot], ['decline', snapshot]])
    unmount()
  })

  it('locks only confirmation while a scope field is unsaved', () => {
    const { events, confirm, decline, unmount } = mountBar({ editing: true })
    assert.equal(confirm().props.disabled, true)
    assert.equal(decline().props.disabled, false)
    ;(confirm().props.onClick as () => void)()
    assert.deepEqual(events, [])
    unmount()
  })

  it('locks both buttons while a request is pending', () => {
    const { events, confirm, decline, unmount } = mountBar({ disabled: true, confirming: true })
    assert.equal(confirm().props.disabled, true)
    assert.equal(decline().props.disabled, true)
    ;(confirm().props.onClick as () => void)()
    ;(decline().props.onClick as () => void)()
    assert.deepEqual(events, [])
    unmount()
  })

  it('exposes the decline explanation on the deny button title and aria-label for short viewports', () => {
    const a = mountBar({ hasUsableSnapshot: false })
    assert.ok(String(a.decline().props.title).includes('不查外部数据'))
    assert.ok(String(a.decline().props['aria-label']).includes('不查外部数据'))
    a.unmount()

    const b = mountBar({ hasUsableSnapshot: true })
    assert.ok(String(b.decline().props.title).includes('只用已有数据'))
    assert.ok(String(b.decline().props['aria-label']).includes('只用已有数据'))
    b.unmount()
  })
})

function mountTree(component: unknown, props: Record<string, unknown>) {
  const make = (tag: string, text = ''): PaidNode & Record<string, unknown> => ({
    tag, props: {}, children: [], parent: null, text, addEventListener: () => {}, removeEventListener: () => {},
  })
  const renderer = createRenderer<PaidNode, PaidNode>({
    createElement: (tag) => make(tag),
    createText: (text) => make('#text', text),
    createComment: () => make('#comment'),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text },
    patchProp: (node, key, _old, value) => { node.props[key] = value },
    parentNode: (node) => node.parent,
    nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    insert: (node, parent, anchor) => {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const at = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
    },
    remove: (node) => {
      node.parent?.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = null
    },
  })
  const root = make('root')
  const app = renderer.createApp(component as Parameters<typeof renderer.createApp>[0], props)
  app.mount(root)
  const all = (node: PaidNode): PaidNode[] => [node, ...node.children.flatMap(all)]
  return { nodes: () => all(root), unmount: () => app.unmount() }
}

describe('ConsoleSteps duration', () => {
  it('leaves running and pending steps blank but keeps "未知" for a finished step without data', () => {
    const view = mountTree(ConsoleSteps, {
      sessionState: 'running',
      steps: [
        makeStep({ id: 'a', state: 'done', elapsedMs: null }),
        makeStep({ id: 'b', state: 'running', elapsedMs: null }),
        makeStep({ id: 'c', state: 'pending', elapsedMs: null }),
      ],
    })
    const times = view.nodes().filter((n) => String(n.props.class).includes('cs-tm')).map((n) => n.text)
    assert.deepEqual(times, ['未知', '', ''])
    view.unmount()
  })
})

describe('ResearchPane status card visibility', () => {
  const plan = { planId: 'p1', revision: 1, services: [{ providerId: 'sellersprite', plannedCalls: 1, maxBillableCalls: 1, steps: [] }] }

  function hasCard(overrides: Record<string, unknown>): boolean {
    const session = {
      id: 's1', entry: 'category', title: 't', state: 'draft', revision: 1, confirmedRevision: null,
      draft: { market: 'UK', object: 'x' }, question: null, estimate: null, plan: null, gaps: [], steps: [],
      waiting: null, report: null, messages: [], run: null, error: null, ...overrides,
    }
    const state = session.state
    const agent = {
      currentSession: shallowRef(session),
      sessionLoading: ref(false), pending: ref(false), sending: ref(false), stopping: ref(false),
      isRunning: ref(state === 'running'), isQueued: ref(state === 'queued'),
      stepActionPending: ref(false), confirming: ref(false), pendingUserMessage: ref(null),
      streamReconnectAttempt: ref(0), streamRecovered: ref(false), streamDisconnected: ref(false),
      liveDelta: ref(''), sessionError: ref(''), actionError: ref(''),
    }
    const view = mountTree(ResearchPane, {
      entry: 'category', agent, models: [], effectiveRun: null, runOverride: null, reportOpen: false,
    })
    const found = view.nodes().some((n) => String(n.props.class).includes('rp-report'))
    view.unmount()
    return found
  }

  it('hides only the card that repeats another visible element', () => {
    const holder = globalThis as unknown as { document: unknown }
    const previous = holder.document
    holder.document = { addEventListener: () => {}, removeEventListener: () => {} }
    try {
      const question = { kind: 'node', text: 'q', options: [] }
      assert.equal(hasCard({ state: 'clarifying', question }), false)
      assert.equal(hasCard({ state: 'clarifying' }), true)
      assert.equal(hasCard({ plan }), false)
      assert.equal(hasCard({}), true)
      assert.equal(hasCard({ state: 'queued' }), false)
      assert.equal(hasCard({ state: 'running', steps: [makeStep({ state: 'running' })] }), false)
      assert.equal(hasCard({ state: 'running' }), true)
      for (const state of ['reported', 'stopped', 'interrupted', 'failed', 'blocked']) {
        assert.equal(hasCard({ state, plan }), true, state)
      }
      assert.equal(hasCard({ plan, report: { title: 'r', observedAt: null, evidence: {} } }), true)
    } finally {
      holder.document = previous
    }
  })
})

describe('ResearchPane reconfirm notice and short-viewport paid dock', () => {
  const plan1 = { planId: 'p1', revision: 1, services: [{ providerId: 'sellersprite', plannedCalls: 1, maxBillableCalls: 1, steps: [] }] }
  const plan2 = { planId: 'p2', revision: 3, services: [{ providerId: 'sellersprite', plannedCalls: 2, maxBillableCalls: 2, steps: [] }] }

  function makeSession(overrides: Record<string, unknown> = {}) {
    return {
      id: 's1', entry: 'category', title: 't', state: 'draft', revision: 1, confirmedRevision: null, runId: null,
      draft: { market: 'US', object: 'test', node: null }, question: null, estimate: null, plan: plan1, gaps: [], steps: [],
      waiting: null, report: null, messages: [], run: null, error: null, ...overrides,
    }
  }

  function mountResearch(initial: Record<string, unknown>) {
    const currentSession = shallowRef(initial)
    const isRunning = ref(initial.state === 'running')
    const isQueued = ref(initial.state === 'queued')
    const agent = {
      currentSession,
      sessionLoading: ref(false), pending: ref(false), sending: ref(false), stopping: ref(false),
      isRunning, isQueued,
      stepActionPending: ref(false), confirming: ref(false), pendingUserMessage: ref(null),
      streamReconnectAttempt: ref(0), streamRecovered: ref(false), streamDisconnected: ref(false),
      liveDelta: ref(''), sessionError: ref(''), actionError: ref(''),
    }
    const view = mountTree(ResearchPane, {
      entry: 'category', agent, models: [], effectiveRun: null, runOverride: null, reportOpen: false,
    })
    const noteText = () => {
      const node = view.nodes().find((n) => String(n.props.class).includes('pay-note'))
      return node ? node.text || node.children.map((c) => c.text).join('') : ''
    }
    const hasPaidDock = () =>
      view.nodes().some((n) => String(n.props.class).includes('rp-dock') && String(n.props.class).includes('has-paid'))
    const setSession = async (next: Record<string, unknown>) => {
      isRunning.value = next.state === 'running'
      isQueued.value = next.state === 'queued'
      currentSession.value = next
      await nextTick()
    }
    return { noteText, hasPaidDock, setSession, unmount: view.unmount }
  }

  function mountLiveResearch() {
    const holder = globalThis as unknown as { document: unknown }
    const previous = holder.document
    holder.document = { addEventListener: () => {}, removeEventListener: () => {} }
    let agent!: ReturnType<typeof useResearchAgent>
    const view = mountTree({
      setup() {
        agent = useResearchAgent('category')
        return () => h(ResearchPane, {
          entry: 'category', agent, models: [], effectiveRun: null, runOverride: null, reportOpen: false,
        })
      },
    }, {})
    return {
      agent,
      button: (cls: string) => view.nodes().find((n) => n.tag === 'button' && String(n.props.class).includes(cls))!,
      notice: () => view.nodes().find((n) => String(n.props.class).includes('pay-note'))?.text,
      unmount() {
        try {
          view.unmount()
        } finally {
          holder.document = previous
        }
      },
    }
  }

  const recalculateMessage = '取数计划已变更，已重新计算，请重新确认'
  const consent = { planId: plan1.planId, services: [{ providerId: 'sellersprite', plannedCalls: 1 }] }

  it('preserves the recalculation error and blocks the stale paid plan until retry succeeds', async (t) => {
    const refreshed = makeSession({ revision: 3, plan: plan2 })
    const failure = '调研服务暂时无法重新计算'
    const responses = [
      Response.json(makeSession()),
      Response.json({ code: 'planChanged', message: recalculateMessage }, { status: 409 }),
      Response.json({ message: failure }, { status: 503 }),
      Response.json(refreshed),
      Response.json(refreshed),
    ]
    const request = t.mock.method(globalThis, 'fetch', async () => responses.shift()!)
    const view = mountLiveResearch()
    try {
      await view.agent.openSession('s1')
      await nextTick()
      assert.equal(view.button('pay-confirm').props.disabled, false)

      await view.agent.confirmRun(false, undefined, consent)
      await nextTick()
      assert.equal(view.agent.actionError.value, failure)
      assert.equal(view.agent.planStale.value, true)
      assert.equal(view.button('pay-confirm').props.disabled, true)
      assert.match(view.notice() ?? '', /自动重算失败.*重新计算次数/)
      assert.equal(view.button('rp-recalc').props.disabled, false)

      assert.equal(await view.agent.confirmRun(false, undefined, consent), null)
      assert.equal(request.mock.callCount(), 3)
      assert.equal(view.agent.actionError.value, failure)

      await (view.button('rp-recalc').props.onClick as () => Promise<void>)()
      await nextTick()
      assert.equal(view.agent.actionError.value, '')
      assert.equal(view.agent.planStale.value, false)
      assert.equal(view.button('pay-confirm').props.disabled, false)
      assert.equal(view.notice(), undefined)
      const nextConsent = { planId: plan2.planId, services: [{ providerId: 'sellersprite', plannedCalls: 2 }] }
      assert.equal((await view.agent.confirmRun(false, undefined, nextConsent))?.plan?.planId, plan2.planId)
      assert.equal(request.mock.callCount(), 5)
    } finally {
      view.unmount()
    }
  })

  it('shows the reconfirm message when automatic recalculation succeeds', async (t) => {
    const responses = [
      Response.json(makeSession()),
      Response.json({ code: 'planChanged', message: recalculateMessage }, { status: 409 }),
      Response.json(makeSession({ revision: 3, plan: plan2 })),
    ]
    const request = t.mock.method(globalThis, 'fetch', async () => responses.shift()!)
    const view = mountLiveResearch()
    try {
      await view.agent.openSession('s1')
      await view.agent.confirmRun(false, undefined, consent)
      await nextTick()
      assert.equal(view.agent.currentSession.value?.plan?.planId, plan2.planId)
      assert.equal(view.agent.actionError.value, recalculateMessage)
      assert.equal(view.agent.planStale.value, false)
      assert.equal(view.button('pay-confirm').props.disabled, false)
      assert.equal(request.mock.callCount(), 3)
    } finally {
      view.unmount()
    }
  })

  const planChangedResponse = () => Response.json(
    { code: 'planChanged', message: recalculateMessage }, { status: 409 },
  )
  const staleRevisionResponse = () => Response.json({ code: 'staleRevision' }, { status: 409 })

  it('locks paid confirmation while allowing the no-query button to use existing data', async (t) => {
    const initial = makeSession({ estimate: { reusable: 2 } })
    const responses = [
      Response.json(initial),
      planChangedResponse(),
      Response.json({ message: '重算失败' }, { status: 503 }),
      Response.json(initial),
    ]
    const request = t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, _init?: RequestInit) =>
      responses.shift()!,
    )
    const view = mountLiveResearch()
    try {
      await view.agent.openSession('s1')
      await view.agent.confirmRun(false, undefined, consent)
      await nextTick()
      assert.equal(view.agent.planStale.value, true)
      assert.equal(view.button('pay-confirm').props.disabled, true)
      assert.equal(view.button('pay-deny').props.disabled, false)
      const confirmPaid = view.button('pay-confirm').props.onClick as () => void
      confirmPaid()
      assert.equal(request.mock.callCount(), 3)

      const decline = view.button('pay-deny').props.onClick as () => void
      decline()
      assert.equal(request.mock.callCount(), 4)
      const [url, init] = request.mock.calls[3]!.arguments
      assert.match(String(url), /\/s1\/confirm$/)
      assert.deepEqual(JSON.parse(String(init?.body)), { revision: 1, useExistingOnly: true })
    } finally {
      view.unmount()
    }
  })

  for (const refreshSucceeds of [true, false]) {
    it(`handles a stale-revision recalculation when the forced refresh ${refreshSucceeds ? 'succeeds' : 'fails'}`, async (t) => {
      const failure = '无法刷新当前调研会话'
      const responses = [
        Response.json(makeSession()),
        planChangedResponse(),
        staleRevisionResponse(),
        refreshSucceeds
          ? Response.json(makeSession({ revision: 3, plan: plan2 }))
          : Response.json({ message: failure }, { status: 503 }),
      ]
      const request = t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, _init?: RequestInit) =>
        responses.shift()!,
      )
      const view = mountLiveResearch()
      try {
        await view.agent.openSession('s1')
        await view.agent.confirmRun(false, undefined, consent)
        await nextTick()
        assert.equal(request.mock.callCount(), 4)
        const [url, init] = request.mock.calls[3]!.arguments
        assert.match(String(url), /\/s1$/)
        assert.equal(init?.method, 'GET')
        assert.equal(view.agent.currentSession.value?.plan?.planId, refreshSucceeds ? plan2.planId : plan1.planId)
        assert.equal(view.agent.planStale.value, !refreshSucceeds)
        assert.equal(view.button('pay-confirm').props.disabled, !refreshSucceeds)
        assert.equal(view.agent.actionError.value, '')
        assert.equal(view.agent.sessionError.value, refreshSucceeds ? '' : failure)
      } finally {
        view.unmount()
      }
    })
  }

  for (const stage of ['edit', 'refresh']) {
    it(`leaves the new session untouched when switching during a stale plan ${stage}`, async (t) => {
      let markInFlight!: () => void
      const inFlight = new Promise<void>((resolve) => { markInFlight = resolve })
      let resolveOldRequest!: (response: Response) => void
      const oldRequest = new Promise<Response>((resolve) => { resolveOldRequest = resolve })
      const replies = [
        () => Response.json(makeSession()),
        planChangedResponse,
        ...(stage === 'refresh' ? [staleRevisionResponse] : []),
        () => {
          markInFlight()
          return oldRequest
        },
        () => Response.json(makeSession({ id: 's2' })),
      ]
      const request = t.mock.method(globalThis, 'fetch', async () => replies.shift()!())
      const view = mountLiveResearch()
      try {
        await view.agent.openSession('s1')
        const confirm = view.agent.confirmRun(false, undefined, consent)
        await inFlight
        assert.equal(view.agent.planStale.value, true)
        await view.agent.openSession('s2')
        resolveOldRequest(Response.json({ message: '旧会话请求失败' }, { status: 503 }))
        await confirm
        await nextTick()
        assert.equal(request.mock.callCount(), stage === 'refresh' ? 5 : 4)
        assert.equal(view.agent.currentSession.value?.id, 's2')
        assert.equal(view.agent.actionError.value, '')
        assert.equal(view.agent.sessionError.value, '')
        assert.equal(view.agent.planStale.value, false)
        assert.equal(view.button('pay-confirm').props.disabled, false)
      } finally {
        view.unmount()
      }
    })
  }

  it('shows reconfirm notice after confirmed -> clarifying -> category picked -> new plan, across reload, and clears on confirm', async () => {
    const holder = globalThis as unknown as { document: unknown }
    const previous = holder.document
    holder.document = { addEventListener: () => {}, removeEventListener: () => {} }
    try {
      const view = mountResearch(makeSession())
      assert.equal(view.hasPaidDock(), true)
      assert.equal(view.noteText(), '')

      // 1. Confirmed rev 1 -> running
      await view.setSession(makeSession({ state: 'running', revision: 1, confirmedRevision: 1, runId: 'run-1', plan: null }))
      assert.equal(view.hasPaidDock(), false)

      // 2. Discovery pauses in clarifying (backend clears confirmedRevision, keeps runId)
      await view.setSession(makeSession({
        state: 'clarifying', revision: 2, confirmedRevision: null, runId: 'run-1', plan: null,
        question: { kind: 'node', text: '请选择类目', options: [{ value: '12:56', label: 'second', path: 'second' }] },
      }))
      assert.equal(view.hasPaidDock(), false)

      // 3. Category picked -> /edit -> new plan on rev 3
      const rev3 = makeSession({
        state: 'draft', revision: 3, confirmedRevision: null, runId: 'run-1', plan: plan2,
        draft: { market: 'US', object: 'test', node: { id: '12:56', path: 'second' } },
      })
      await view.setSession(rev3)
      assert.equal(view.hasPaidDock(), true)
      assert.ok(view.noteText().includes('重新确认'))
      view.unmount()

      // 4. Reload / switch away and back -> notice still shown
      const reloaded = mountResearch(rev3)
      assert.ok(reloaded.noteText().includes('重新确认'))

      // 5. Confirmed rev 3 -> notice disappears
      await reloaded.setSession(makeSession({
        ...rev3, state: 'running', confirmedRevision: 3, runId: 'run-2', plan: null,
      }))
      assert.equal(reloaded.noteText(), '')
      reloaded.unmount()

      // 6. Never confirmed -> first-time clarifying answered -> no reconfirm notice
      const fresh = mountResearch(makeSession({
        state: 'clarifying', revision: 1, confirmedRevision: null, runId: null, plan: null,
        question: { kind: 'market', text: '请选择站点', options: [{ value: 'UK', label: '英国站' }] },
      }))
      await fresh.setSession(makeSession({
        state: 'draft', revision: 2, confirmedRevision: null, runId: null, plan: plan1,
        draft: { market: 'UK', object: 'test', node: null },
      }))
      assert.equal(fresh.noteText(), '')
      fresh.unmount()
    } finally {
      holder.document = previous
    }
  })
})
