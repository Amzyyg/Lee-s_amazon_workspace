<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ConsoleMarkdown from './ConsoleMarkdown.vue'
import ConsolePaidBar from './ConsolePaidBar.vue'
import ConsoleStatusCard from './ConsoleStatusCard.vue'
import ConsoleSteps from './ConsoleSteps.vue'
import RunConfigPicker from './RunConfigPicker.vue'
import { buildResearchStatusCard } from './consoleSpaces'
import {
  buildPaidBarSummary,
  canPerformSessionAction,
  formatReconnectNotice,
  hasPartialCompletion,
  shouldWarnOnStop,
  useResearchRunControls,
  type ActionSnapshot,
} from './consoleSteps'
import {
  sharedConsoleMcps,
  THINKING_LABELS,
  type ConsoleModel,
  type EffectiveRun,
  type RunOverride,
} from './useAgentConsole'
import {
  resolveEvidenceDisplay,
  type ResearchCategoryDraft,
  type ResearchConfirmConsent,
  type ResearchDepth,
  type ResearchDraftPatch,
  type ResearchEntry,
  type ResearchMessage,
  type ResearchPlanService,
  type ResearchProductDraft,
  type ResearchQuestionOption,
  type ResearchSegment,
  type ResearchState,
  type useResearchAgent,
} from '../research/useResearchAgent'
import './consoleChat.css'

type ResearchAgentHandle = ReturnType<typeof useResearchAgent>
type EditableField =
  | 'market'
  | 'object'
  | 'node'
  | 'months'
  | 'topN'
  | 'keywords'
  | 'asins'
  | 'lengths'
  | 'exclusions'
  | 'supplementScope'

const props = withDefaults(
  defineProps<{
    entry: ResearchEntry
    agent: ResearchAgentHandle
    models: readonly ConsoleModel[]
    effectiveRun: (EffectiveRun & { isOverride?: boolean }) | null
    runOverride: RunOverride | null
    reportOpen: boolean
    active?: boolean
  }>(),
  {
    active: true,
  },
)

const emit = defineEmits<{
  (e: 'toggle-report'): void
  (e: 'update:run-override', value: RunOverride | null): void
  (e: 'clear-run-override'): void
  (e: 'go-settings', tab: 'agent' | 'global'): void
  (e: 'run-started'): void
}>()

const PROVIDER_LABELS: Record<string, string> = {
  sellersprite: '卖家精灵',
  xydc: '西柚',
}

const TOOL_LABELS: Record<string, string> = {
  category_search: '类目搜索',
  category_trend: '类目趋势报告',
  category_report_detail: '类目详情报告',
  category_demand_report: '类目需求报告',
  asin_list: '商品榜单查询',
  asin_detail: '商品详情查询',
  asin_review_list: '商品评论列表',
  keyword_batch_info: '关键词批量信息',
  keyword_trend: '关键词趋势',
  get_asin_orders_last_30_days: '近 30 天子体订单',
  get_keyword_info: '关键词信息查询',
  get_multi_asin_keyword_comparison: '多商品关键词对比',
}

function formatPlanSteps(svc: ResearchPlanService): string {
  const counts = new Map<string, number>()
  for (const st of svc.steps) {
    counts.set(st.tool, (counts.get(st.tool) ?? 0) + st.calls)
  }
  return Array.from(counts.entries())
    .map(([tool, calls]) => `${TOOL_LABELS[tool] ?? tool} ${calls} 次`)
    .join(' · ')
}

const DEPTH_OPTIONS: ReadonlyArray<{ value: ResearchDepth; label: string }> = [
  { value: 'basic', label: '基础' },
  { value: 'standard', label: '标准' },
  { value: 'advanced', label: '加强' },
]

const FIELD_META: Record<EditableField, { label: string; placeholder: string; hint?: string }> = {
  market: { label: '站点', placeholder: '输入站点代码，如 UK' },
  object: { label: '调研对象', placeholder: '输入要调研的类目或产品名称' },
  node: { label: '目标类目', placeholder: '输入类目路径或节点编号' },
  months: { label: '时间范围（月）', placeholder: '输入正整数月数' },
  topN: { label: '榜单范围（名）', placeholder: '输入正整数名次' },
  keywords: { label: '关键词', placeholder: '多个关键词用逗号或顿号分隔', hint: '多个项用逗号、顿号或换行分隔' },
  asins: { label: '参考 ASIN', placeholder: '多个 ASIN 用逗号或顿号分隔', hint: '多个项用逗号、顿号或换行分隔' },
  lengths: { label: '对比规格', placeholder: '多个规格用逗号或顿号分隔', hint: '多个项用逗号、顿号或换行分隔' },
  exclusions: { label: '排除项', placeholder: '多个排除词用逗号或顿号分隔', hint: '多个项用逗号、顿号或换行分隔' },
  supplementScope: { label: '补充范围', placeholder: '输入补充取样说明' },
}

const STATE_LABELS: Record<ResearchState, string> = {
  clarifying: '待补充',
  draft: '待确认',
  queued: '排队中',
  running: '运行中',
  reported: '已完成',
  blocked: '无可用数据',
  stopped: '已停止',
  interrupted: '已中断',
  failed: '执行失败',
}

const composerInput = ref('')
const composerEl = ref<HTMLTextAreaElement | null>(null)
const scrollEl = ref<HTMLElement | null>(null)
const scopeInputEl = ref<HTMLInputElement | null>(null)
const pickerWrapEl = ref<HTMLElement | null>(null)
const isComposing = ref(false)
const pickerOpen = ref(false)
const confirmEnterWarn = ref(false)
const editingField = ref<EditableField | null>(null)
const fieldInput = ref('')
const fieldError = ref('')

const isCategory = computed(() => props.entry === 'category')
const session = computed(() => props.agent.currentSession.value)
const sessionLoading = computed(() => props.agent.sessionLoading.value)
const pending = computed(() => props.agent.pending.value)
const sending = computed(() => props.agent.sending.value)
const stopping = computed(() => props.agent.stopping.value)
const isRunning = computed(() => props.agent.isRunning.value)
const isQueued = computed(() => props.agent.isQueued.value)
const isLive = computed(() => isRunning.value || isQueued.value)
const hasReport = computed(() => session.value?.report != null)
const confirmDisabled = computed(() => pending.value || isLive.value || sessionLoading.value)
const stopDisabled = computed(() => stopping.value || sessionLoading.value)
const stepActionDisabled = computed(() => props.agent.stepActionPending.value || sessionLoading.value)
const currentActionSnapshot = computed<ActionSnapshot | null>(() => {
  const s = session.value
  if (!s) return null
  return {
    sessionId: s.id,
    revision: s.revision,
    planId: s.plan?.planId ?? null,
    planRevision: s.plan?.revision ?? null,
  }
})

const {
  queuedFollowUps,
  stopConfirmOpen,
  paidDeclinedRevision,
  decisionLog,
  decisionPlanKey,
  currentPlanKey,
  enqueueFollowUp,
  startEditFollowUp,
  saveEditFollowUp,
  cancelEditFollowUp,
  removeFollowUp,
} = useResearchRunControls({
  entry: () => props.entry,
  session: () => session.value,
  sessionLoading: () => sessionLoading.value,
  pending: () => pending.value,
  dispatchSend,
  onSessionSwitch: (nextId) => {
    editingField.value = null
    fieldInput.value = ''
    fieldError.value = ''
    confirmEnterWarn.value = false
    pickerOpen.value = false
    if (!nextId && props.active) void nextTick(() => composerEl.value?.focus())
  },
  onRevisionChange: () => {
    editingField.value = null
    fieldInput.value = ''
    fieldError.value = ''
    confirmEnterWarn.value = false
  },
  onRestoreQueue: (joined) => {
    if (!composerInput.value.trim()) composerInput.value = joined
    else composerInput.value = `${composerInput.value}\n${joined}`
  },
})
const hasSteps = computed(() => (session.value?.steps.length ?? 0) > 0)
const isPartialReport = computed(() =>
  hasPartialCompletion(session.value?.state, {
    gapsCount: session.value?.gaps.length ?? 0,
    steps: session.value?.steps ?? [],
  }),
)
const reconnectNotice = computed(() =>
  formatReconnectNotice({
    attempt: props.agent.streamReconnectAttempt.value,
    recovered: props.agent.streamRecovered.value,
    disconnected: props.agent.streamDisconnected.value,
  }),
)
const waitingStepNotInList = computed(() => {
  const w = session.value?.waiting
  if (!w) return false
  return !(session.value?.steps ?? []).some((s) => s.id === w.stepId)
})
const isBlocked = computed(() => session.value?.state === 'blocked')
const isRetryableTerminal = computed(() => {
  const st = session.value?.state
  return st === 'stopped' || st === 'interrupted' || st === 'failed'
})
const categoryDraft = computed(() => session.value?.draft as ResearchCategoryDraft | undefined)
const productDraft = computed(() => session.value?.draft as ResearchProductDraft | undefined)
const hasGaps = computed(() => (session.value?.gaps.length ?? 0) > 0)
// Backend clears confirmedRevision to null on /edit and finishLookup, while runId stays set after any prior confirm.
const confirmationVoid = computed(
  () =>
    session.value != null &&
    (session.value.confirmedRevision !== null || Boolean(session.value.runId)) &&
    session.value.confirmedRevision !== session.value.revision,
)
const authorizedCap = computed(() => session.value?.estimate?.authorizedCap ?? 0)
const activePlan = computed(() => session.value?.plan ?? null)
const hasPlan = computed(() => Boolean(activePlan.value && activePlan.value.services.length > 0))
const planHasXydc = computed(
  () => activePlan.value?.services.some((s) => s.providerId === 'xydc') ?? false,
)
const hasUsableSnapshot = computed(
  () => !isBlocked.value && (session.value?.estimate?.reusable ?? 0) > 0,
)
const showConfirmCard = computed(() => {
  const st = session.value?.state
  return st === 'draft' || st === 'blocked' || st === 'stopped' || st === 'interrupted' || st === 'failed'
})
const showPaidBar = computed(
  () =>
    Boolean(
      session.value &&
        showConfirmCard.value &&
        hasPlan.value &&
        activePlan.value &&
        !isBlocked.value &&
        !isLive.value &&
        paidDeclinedRevision.value !== session.value.revision,
    ),
)
const paidBarSummary = computed(() =>
  buildPaidBarSummary(activePlan.value, session.value?.estimate ?? null, sharedConsoleMcps.value),
)

const displayedMessages = computed<ResearchMessage[]>(() => {
  const base = session.value?.messages ?? []
  const optimistic = props.agent.pendingUserMessage.value
  if (!optimistic) return base
  const optText = optimistic.segments[0] && 'text' in optimistic.segments[0] ? optimistic.segments[0].text : ''
  const last = base[base.length - 1]
  const lastText =
    last?.role === 'user' && last.segments[0] && 'text' in last.segments[0] ? last.segments[0].text : ''
  if (last?.role === 'user' && lastText === optText) return base
  return [...base, optimistic]
})

const canSendOrQueue = computed(() => {
  if (sessionLoading.value) return false
  if (composerInput.value.trim() === '') return false
  if (isLive.value) return Boolean(session.value)
  return !pending.value
})

const runSummaryText = computed(() => {
  const r = session.value?.run
  if (!r) return '未记录'
  const base = `${r.channel} / ${r.model}`
  return r.thinking ? `${base} · 思考:${THINKING_LABELS[r.thinking]}` : `${base} · 无思考档`
})

const hasRunOutcome = computed(() => {
  const st = session.value?.state
  return st === 'reported' || st === 'stopped' || st === 'interrupted' || st === 'failed'
})

const statusCardModel = computed(() => {
  const s = session.value
  if (!s) return null
  return buildResearchStatusCard({
    entryLabel: isCategory.value ? '① 类目市场调研' : '② 指定产品调研',
    state: s.state,
    hasPaidPlan: hasPlan.value,
    hasReport: hasReport.value,
    queuePosition: s.queuePosition ?? null,
    waiting: Boolean(s.waiting),
    partial: isPartialReport.value,
  })
})

// The status card is left out only while another element already shows the same stage. With a report it always stays,
// because it is the way into that report.
const statusCardRedundant = computed(() => {
  const s = session.value
  if (!s || hasReport.value) return false
  if (s.state === 'clarifying') return Boolean(s.question)
  if (s.state === 'draft') return showPaidBar.value
  if (s.state === 'queued') return true
  return s.state === 'running' && hasSteps.value
})

// "Scope changed" notice for the paid area, bound to the session and revision it was raised for.
const scopeNotice = ref<{ sessionId: string; revision: number } | null>(null)
const planStale = computed(() => props.agent.planStale?.value ?? false)
const paidNotice = computed(() => {
  if (planStale.value && !pending.value) {
    return '取数计划已变更且自动重算失败，请点击「重新计算次数」刷新后再确认'
  }
  const cur = session.value
  if (!cur || cur.confirmedRevision === cur.revision) return ''
  const n = scopeNotice.value
  const scoped = Boolean(n && n.sessionId === cur.id && n.revision === cur.revision)
  return confirmationVoid.value || scoped
    ? '调研范围已修改，次数已重新计算，请核对后重新确认'
    : ''
})

watch(
  () => {
    const cur = session.value
    return cur
      ? {
          id: cur.id,
          revision: cur.revision,
          confirmedRevision: cur.confirmedRevision,
          state: cur.state,
          draft: JSON.stringify(cur.draft),
        }
      : null
  },
  (next, prev) => {
    if (!next || !prev || next.id !== prev.id || next.confirmedRevision === next.revision) {
      scopeNotice.value = null
      return
    }
    if (next.revision === prev.revision) return
    const changed = next.draft !== prev.draft && prev.state !== 'clarifying'
    // A plain recalculation keeps an existing notice and moves it to the new revision.
    if (changed || scopeNotice.value?.revision === prev.revision) {
      scopeNotice.value = { sessionId: next.id, revision: next.revision }
    }
  },
)

// Clarification: pick first, submit with the button. A new question or session clears the pick.
const pickedOption = ref<number | null>(null)
watch(
  () => {
    const q = session.value?.question
    return q ? JSON.stringify([session.value?.id, q.kind, q.text, q.options.map((o) => o.value)]) : ''
  },
  () => {
    pickedOption.value = null
  },
)
const clarifySubmitLabel = computed(() => {
  const kind = session.value?.question?.kind
  return kind === 'market' ? '用这个站点' : kind === 'object' ? '用这个对象' : '用这个类目'
})

function submitClarify(): void {
  const idx = pickedOption.value
  const opt = idx === null ? undefined : session.value?.question?.options[idx]
  if (opt) handleClarifyOption(opt)
}

const showToBottom = ref(false)

function distanceFromBottom(): number {
  const el = scrollEl.value
  if (!el) return 0
  const d = el.scrollHeight - el.scrollTop - el.clientHeight
  return Number.isFinite(d) ? d : 0
}

function updateToBottom(): void {
  showToBottom.value = distanceFromBottom() > 120
}

function scrollChatToBottom(): void {
  void nextTick(() => {
    const el = scrollEl.value
    if (el) el.scrollTop = el.scrollHeight
    showToBottom.value = false
  })
}

// Follow new content only while the reader is already near the bottom, or right after their own send.
watch(
  [() => displayedMessages.value.length, () => sending.value] as const,
  () => {
    if (distanceFromBottom() <= 120 || props.agent.pendingUserMessage.value) scrollChatToBottom()
    else void nextTick(updateToBottom)
  },
)
watch(
  () => session.value?.id ?? null,
  () => scrollChatToBottom(),
)
watch(
  [() => props.agent.liveDelta.value, () => session.value?.cursor, () => props.active] as const,
  () => void nextTick(updateToBottom),
)

function onDocumentClick(e: MouseEvent): void {
  if (!props.active || !pickerOpen.value) return
  const target = e.target as Node | null
  if (pickerWrapEl.value && target && !pickerWrapEl.value.contains(target)) {
    pickerOpen.value = false
  }
}

function onDocumentKeydown(e: KeyboardEvent): void {
  if (!props.active) return
  if (e.key === 'Escape') {
    if (pickerOpen.value) {
      pickerOpen.value = false
      e.preventDefault()
      e.stopPropagation()
      void nextTick(() => {
        const trigger = pickerWrapEl.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
        trigger?.focus()
      })
    } else if (editingField.value) {
      cancelFieldEditor()
      e.preventDefault()
      e.stopPropagation()
    }
  }
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})

function displayText(value: string | null | undefined, emptyLabel = '未知'): string {
  return value && value.trim() !== '' ? value.trim() : emptyLabel
}

function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string') return '未知'
  const t = iso.trim()
  if (!t) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return t
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function displayList(items: readonly (string | number)[] | undefined, emptyLabel = '未知'): string {
  if (!Array.isArray(items) || items.length === 0) return emptyLabel
  const cleaned = items.map((s) => String(s).trim()).filter(Boolean)
  return cleaned.length > 0 ? cleaned.join('、') : emptyLabel
}

function displayCount(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value} 次` : '未知'
}

function displayScalar(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '未知'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '未知'
  const t = value.trim()
  return t === '' ? '未知' : t
}

function hasListItems(items: readonly (string | number)[] | undefined): boolean {
  return Array.isArray(items) && items.some((s) => String(s).trim() !== '')
}

function hasTextValue(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function selectDepth(depth: ResearchDepth): void {
  if (confirmDisabled.value || session.value?.draft.depth === depth) return
  void props.agent.editDraft({ depth })
}

function openFieldEditor(field: EditableField): void {
  if (confirmDisabled.value || !session.value) return
  editingField.value = field
  fieldError.value = ''
  const d = session.value.draft
  if (field === 'market') fieldInput.value = d.market ?? ''
  else if (field === 'object') fieldInput.value = d.object ?? ''
  else if (field === 'node') fieldInput.value = categoryDraft.value?.node?.path || categoryDraft.value?.node?.id || ''
  else if (field === 'months') fieldInput.value = categoryDraft.value?.months != null ? String(categoryDraft.value.months) : ''
  else if (field === 'topN') fieldInput.value = categoryDraft.value?.topN != null ? String(categoryDraft.value.topN) : ''
  else if (field === 'keywords') fieldInput.value = (productDraft.value?.keywords ?? []).join('、')
  else if (field === 'asins') fieldInput.value = (productDraft.value?.asins ?? []).join('、')
  else if (field === 'lengths') fieldInput.value = (productDraft.value?.lengths ?? []).join('、')
  else if (field === 'exclusions') fieldInput.value = (productDraft.value?.exclusions ?? []).join('、')
  else if (field === 'supplementScope') fieldInput.value = productDraft.value?.supplementScope ?? ''
  void nextTick(() => scopeInputEl.value?.focus())
}

function cancelFieldEditor(): void {
  editingField.value = null
  fieldInput.value = ''
  fieldError.value = ''
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[,，、\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function commitFieldEditor(): void {
  const field = editingField.value
  if (!field || confirmDisabled.value) return
  const trimmed = fieldInput.value.trim()
  fieldError.value = ''
  let patch: ResearchDraftPatch | null = null
  if (field === 'market') {
    patch = isCategory.value ? { market: trimmed || null, node: null } : { market: trimmed || null }
  } else if (field === 'object') {
    patch = isCategory.value ? { object: trimmed || null, node: null } : { object: trimmed || null }
  } else if (field === 'node') {
    patch = { object: trimmed || null, node: null }
  } else if (field === 'months' || field === 'topN') {
    if (trimmed === '') patch = field === 'months' ? { months: null } : { topN: null }
    else if (/^\d+$/.test(trimmed) && Number(trimmed) > 0) {
      patch = field === 'months' ? { months: Number(trimmed) } : { topN: Number(trimmed) }
    } else {
      fieldError.value = field === 'months' ? '请输入正整数月数' : '请输入正整数名次'
      return
    }
  } else if (field === 'keywords') patch = { keywords: splitTokens(trimmed) }
  else if (field === 'asins') patch = { asins: splitTokens(trimmed) }
  else if (field === 'lengths') patch = { lengths: splitTokens(trimmed) }
  else if (field === 'exclusions') patch = { exclusions: splitTokens(trimmed) }
  else if (field === 'supplementScope') patch = { supplementScope: trimmed || null }

  if (patch) void props.agent.editDraft(patch)
  cancelFieldEditor()
}

function handleClarifyOption(opt: ResearchQuestionOption): void {
  const q = session.value?.question
  if (!q || pending.value || isRunning.value) return
  let patch: ResearchDraftPatch
  if (q.kind === 'market') patch = isCategory.value ? { market: opt.value, node: null } : { market: opt.value }
  else if (q.kind === 'node') patch = { node: { id: opt.value, path: opt.path || opt.label } }
  else patch = isCategory.value ? { object: opt.value, node: null } : { object: opt.value }
  void props.agent.editDraft(patch)
}

function onConfirmEnterBlocked(): void {
  confirmEnterWarn.value = true
}

async function handleConfirmRun(): Promise<void> {
  const expected = currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    isBlocked.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const res = await props.agent.confirmRun(
    hasGaps.value,
    props.runOverride ?? undefined,
    undefined,
    expected ?? undefined,
  )
  if (res?.state === 'running' || res?.state === 'queued') {
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleConfirmExistingOnlyRun(expectedArg?: ActionSnapshot | null): Promise<void> {
  const expected = expectedArg ?? currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    isBlocked.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const res = await props.agent.confirmRun(
    true,
    props.runOverride ?? undefined,
    undefined,
    expected ?? undefined,
  )
  if (res?.state === 'running' || res?.state === 'queued') {
    scopeNotice.value = null
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleConfirmPaidRun(expectedArg?: ActionSnapshot | null): Promise<void> {
  const plan = activePlan.value
  const expected = expectedArg ?? currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    planStale.value ||
    editingField.value !== null ||
    !plan ||
    plan.services.length === 0 ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const summary = paidBarSummary.value
  const planKey = `${plan.planId}:${plan.revision}`
  const consent: ResearchConfirmConsent = {
    planId: plan.planId,
    services: plan.services.map((s) => ({
      providerId: s.providerId,
      plannedCalls: s.plannedCalls,
    })),
  }
  const res = await props.agent.confirmRun(
    false,
    props.runOverride ?? undefined,
    consent,
    expected ?? undefined,
  )
  if (res?.state === 'running' || res?.state === 'queued') {
    scopeNotice.value = null
    decisionPlanKey.value = planKey
    decisionLog.value = `付费确认记录：已确认查询（可复用 ${summary.reusableText}，最多新增 ${summary.maxNewCalls} 次）。`
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleDeclinePaidRun(expectedArg?: ActionSnapshot | null): Promise<void> {
  const expected = expectedArg ?? currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  decisionPlanKey.value = currentPlanKey.value
  if (hasUsableSnapshot.value) {
    decisionLog.value = '付费确认记录：你选择不查外部数据，本次仅用已有数据生成报告。'
    await handleConfirmExistingOnlyRun(expected)
    return
  }
  paidDeclinedRevision.value = session.value?.revision ?? null
  decisionLog.value = '付费确认记录：你选择不查外部数据，未发起外部付费调用。'
}

function requestStop(): void {
  const expected = currentActionSnapshot.value
  if (
    stopDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  if (isRunning.value && shouldWarnOnStop(session.value?.activePhase)) {
    stopConfirmOpen.value = true
    return
  }
  void props.agent.stopRun(expected ?? undefined)
}

function confirmStopNow(): void {
  const expected = currentActionSnapshot.value
  if (
    stopDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  stopConfirmOpen.value = false
  void props.agent.stopRun(expected ?? undefined)
}

function handleStepAction(payload: { stepId: string; action: 'retry' | 'skip' }): void {
  const expected = currentActionSnapshot.value
  if (
    stepActionDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  void props.agent.stepAction(payload.stepId, payload.action, expected ?? undefined)
}

async function handleRestartAfterStop(): Promise<void> {
  const expected = currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  paidDeclinedRevision.value = null
  await props.agent.editDraft({}, expected ?? undefined)
}

async function handleRecalculatePlan(): Promise<void> {
  const expected = currentActionSnapshot.value
  if (
    confirmDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  confirmEnterWarn.value = false
  paidDeclinedRevision.value = null
  await props.agent.editDraft({}, expected ?? undefined)
}

async function dispatchSend(text: string): Promise<boolean> {
  const overrideToUse = props.runOverride ?? undefined
  const res = await props.agent.sendMessage(text, overrideToUse)
  if (res) {
    if (overrideToUse) emit('clear-run-override')
    if (res.state === 'running' || res.state === 'queued') emit('run-started')
    return true
  }
  return false
}

async function handleSendOrQueue(): Promise<void> {
  if (!canSendOrQueue.value) return
  const text = composerInput.value.trim()
  pickerOpen.value = false
  if (isLive.value) {
    if (!session.value) return
    enqueueFollowUp(text)
    composerInput.value = ''
    return
  }
  const ok = await dispatchSend(text)
  if (ok) composerInput.value = ''
}

function onComposerKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposing.value && e.keyCode !== 229) {
    e.preventDefault()
    void handleSendOrQueue()
  }
}

function renderSegmentText(seg: ResearchSegment, msg: ResearchMessage): string {
  if (!seg || typeof seg !== 'object') return '未知'
  if ('text' in seg && typeof seg.text === 'string') return seg.text
  if ('evidenceId' in seg && typeof seg.evidenceId === 'string') {
    if (msg.evidence && Object.prototype.hasOwnProperty.call(msg.evidence, seg.evidenceId)) {
      return resolveEvidenceDisplay(msg.evidence, seg.evidenceId).text
    }
    return resolveEvidenceDisplay(session.value?.report?.evidence, seg.evidenceId).text
  }
  return '未知'
}
</script>

<template>
  <div ref="scrollEl" class="conv-scroll rp-scroll" data-console-chat @scroll.passive="updateToBottom">
    <div class="conv-stream rp-stream">
      <div v-if="agent.sessionLoading.value" class="cchat-note cchat-note-info" role="status">
        <span>正在加载调研会话…</span>
      </div>
      <div v-if="agent.sessionError.value" class="cchat-note cchat-note-err" role="alert">
        <span>{{ agent.sessionError.value }}</span>
      </div>
      <div
        v-if="reconnectNotice.visible && (isLive || agent.streamDisconnected.value)"
        class="cchat-note rp-note-row"
        :class="reconnectNotice.recovered ? 'cchat-note-info' : 'cchat-note-warn'"
        role="status"
        aria-live="polite"
      >
        <span>{{ reconnectNotice.text }}</span>
        <button
          v-if="agent.streamDisconnected.value"
          type="button"
          class="cchat-btn cchat-btn-ghost"
          @click="agent.reconnectStream"
        >
          重新连接
        </button>
      </div>

      <!-- 1. Transcript Messages -->
      <template v-for="msg in displayedMessages" :key="msg.id">
        <div v-if="msg.role === 'user'" class="rp-bubble">
          <template v-for="(seg, sIdx) in msg.segments" :key="sIdx">
            <span v-if="seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string'">{{ seg.text }}</span>
            <span v-else class="num">{{ renderSegmentText(seg, msg) }}</span>
          </template>
        </div>
        <div v-else class="rp-answer">
          <span class="rp-avatar" aria-hidden="true">Y</span>
          <ConsoleMarkdown
            class="rp-answer-body"
            :segments="msg.segments"
            :evidence="msg.evidence"
            :fallback-evidence="session?.report?.evidence"
            copyable
          />
        </div>
      </template>

      <!-- 3. Clarification Options: pick, then submit -->
      <section
        v-if="session?.state === 'clarifying' && session.question"
        class="cchat-card rp-clarify"
        role="region"
        aria-label="需要补充确认"
      >
        <div class="cchat-card-h">
          <div class="rp-card-titles">
            <div class="rp-card-title">{{ session.question.text }}</div>
            <div class="rp-card-sub"><span class="cchat-tag cchat-tag-wait">等你选择</span><span>待补充范围</span></div>
          </div>
        </div>
        <div class="cchat-card-b rp-opts">
          <button
            v-for="(opt, idx) in session.question.options"
            :key="`${opt.value}-${idx}`"
            type="button"
            class="rp-opt"
            :class="{ 'is-on': pickedOption === idx }"
            :aria-pressed="pickedOption === idx ? 'true' : 'false'"
            :disabled="pending || isRunning"
            @click="pickedOption = idx"
          >
            <span class="rp-opt-num" aria-hidden="true">{{ idx + 1 }}</span>
            <span class="rp-opt-text">
              <strong>{{ opt.label }}</strong>
              <span v-if="opt.path && opt.path !== opt.label" class="rp-muted">{{ opt.path }}</span>
            </span>
          </button>
        </div>
        <div class="cchat-card-f">
          <span class="rp-muted rp-grow">选一项后继续</span>
          <button
            type="button"
            class="cchat-btn cchat-btn-pri rp-clarify-submit"
            :disabled="pickedOption === null || pending || isRunning"
            @click="submitClarify"
          >
            {{ clarifySubmitLabel }}
          </button>
        </div>
      </section>

      <!-- 4. Confirmation Sheet -->
      <section
        v-if="session && showConfirmCard"
        class="cchat-card rp-scope"
        role="region"
        :aria-label="isCategory ? '类目调研范围确认' : '指定产品调研范围确认'"
      >
        <div v-if="confirmationVoid" class="cchat-note cchat-note-warn rp-void" role="status">
          <span>调研范围已修改，之前的确认已失效，请重新确认后再开始。</span>
        </div>

        <div class="cchat-card-b">
          <div class="rp-sec-hd">
            <span class="rp-card-title">调研范围</span>
            <span class="cchat-tag" :class="{ 'cchat-tag-wait': confirmationVoid }">
              {{ confirmationVoid ? '已修改 · 请重新确认' : '点击可改' }}
            </span>
          </div>

          <div class="rp-kvs">
            <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('market')">
              <span class="rp-k">站点</span><span class="rp-v">{{ displayText(session.draft.market) }}</span>
            </button>
            <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('object')">
              <span class="rp-k">对象</span><span class="rp-v">{{ displayText(session.draft.object) }}</span>
            </button>

            <template v-if="isCategory && categoryDraft">
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('node')">
                <span class="rp-k">类目</span><span class="rp-v">{{ displayText(categoryDraft.node?.path || categoryDraft.node?.id) }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('months')">
                <span class="rp-k">时间</span><span class="rp-v">{{ categoryDraft.months != null ? `${categoryDraft.months} 个月` : '未知' }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('topN')">
                <span class="rp-k">榜单</span><span class="rp-v">{{ categoryDraft.topN != null ? `前 ${categoryDraft.topN} 名` : '未知' }}</span>
              </button>
            </template>

            <template v-else-if="productDraft">
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('keywords')">
                <span class="rp-k">关键词</span><span class="rp-v">{{ displayList(productDraft.keywords, hasListItems(productDraft.keywords) ? '未知' : '未填') }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('asins')">
                <span class="rp-k">参考 ASIN</span><span class="rp-v">{{ displayList(productDraft.asins, hasListItems(productDraft.asins) ? '未知' : '未填') }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('lengths')">
                <span class="rp-k">对比规格</span><span class="rp-v">{{ displayList(productDraft.lengths) }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('exclusions')">
                <span class="rp-k">排除项</span><span class="rp-v">{{ displayList(productDraft.exclusions) }}</span>
              </button>
              <button type="button" class="rp-kv" :disabled="confirmDisabled" @click="openFieldEditor('supplementScope')">
                <span class="rp-k">补充范围</span><span class="rp-v">{{ displayText(productDraft.supplementScope, hasTextValue(productDraft.supplementScope) ? '未知' : '未填') }}</span>
              </button>
            </template>
          </div>

          <div class="rp-depth" role="group" aria-label="调研深度">
            <span class="rp-k">调研深度</span>
            <span class="rp-seg">
              <button
                v-for="opt in DEPTH_OPTIONS"
                :key="opt.value"
                type="button"
                :class="{ 'is-on': session.draft.depth === opt.value }"
                :aria-pressed="session.draft.depth === opt.value ? 'true' : 'false'"
                :disabled="confirmDisabled"
                @click="selectDepth(opt.value)"
              >
                {{ opt.label }}
              </button>
            </span>
            <span v-if="!session.draft.depth" class="rp-muted">当前深度：未知</span>
          </div>

          <form v-if="editingField" class="rp-field-editor" @submit.prevent="commitFieldEditor">
            <label class="rp-muted" :for="`ac-rp-field-${editingField}`">修改{{ FIELD_META[editingField].label }}</label>
            <div class="rp-editor-row">
              <input
                :id="`ac-rp-field-${editingField}`"
                ref="scopeInputEl"
                v-model="fieldInput"
                type="text"
                class="cchat-input rp-grow"
                :placeholder="FIELD_META[editingField].placeholder"
                :disabled="confirmDisabled"
                @input="fieldError = ''"
                @keydown.esc.prevent.stop="cancelFieldEditor"
              />
              <button type="submit" class="cchat-btn cchat-btn-pri" :disabled="confirmDisabled">确定</button>
              <button type="button" class="cchat-btn" :disabled="confirmDisabled" @click="cancelFieldEditor">取消</button>
            </div>
            <div v-if="fieldError" class="rp-field-err" role="alert">{{ fieldError }}</div>
            <span v-if="FIELD_META[editingField].hint" class="rp-muted">{{ FIELD_META[editingField].hint }}</span>
          </form>
        </div>

        <div class="cchat-card-b rp-divided">
          <div class="rp-sec-hd">
            <span class="rp-sec-title">{{ hasPlan ? '预计新增外部查询与缺口' : '已有数据与缺口' }}</span>
            <span class="rp-muted num">缺口 {{ session.gaps.length }} 项</span>
            <button
              type="button"
              class="cchat-btn cchat-btn-ghost rp-recalc"
              :disabled="confirmDisabled"
              @click="handleRecalculatePlan"
            >
              重新计算次数
            </button>
          </div>

          <div v-if="hasPlan && activePlan" class="rp-quota">
            <div v-for="svc in activePlan.services" :key="svc.providerId" class="rp-qbox">
              <strong>{{ PROVIDER_LABELS[svc.providerId] ?? svc.providerId }}</strong>
              <span class="num">预计 <strong>{{ svc.plannedCalls }}</strong> 次 / 单次上限 {{ svc.maxBillableCalls }} 次</span>
              <span v-if="svc.steps.length > 0" class="rp-muted">{{ formatPlanSteps(svc) }}</span>
            </div>
            <div v-if="!planHasXydc" class="rp-qbox">
              <strong>西柚</strong>
              <span class="rp-muted">暂不参与调研取数</span>
            </div>
          </div>

          <div v-else class="rp-muted rp-counts">
            <span>已有可用数据：<strong class="num">{{ displayCount(session.estimate?.reusable) }}</strong></span>
            <span>预计新增查询：<strong class="num">{{ displayCount(session.estimate?.estimatedNewCalls) }}</strong></span>
            <span>当前调用上限：<strong class="num">{{ authorizedCap }} 次</strong></span>
          </div>

          <div v-if="!hasGaps && !hasPlan" class="rp-muted">已有数据已覆盖当前范围，无需新增外部调用。</div>
          <div v-for="(gap, idx) in session.gaps" :key="`${gap.evidenceSet}-${idx}`" class="rp-gap">
            <span>{{ displayText(gap.label || gap.evidenceSet) }}（{{ gap.reason }}）</span>
            <span class="num rp-gap-n">需求 {{ displayScalar(gap.requested) }} / 已有 {{ displayScalar(gap.available) }}</span>
          </div>
        </div>

        <div v-if="!showPaidBar && session.state !== 'stopped'" class="rp-next">
          <div v-if="confirmEnterWarn" class="cchat-note cchat-note-warn" role="status">
            <span>为防误触，回车键和空格键不会确认生成，请直接点击下方按钮确认。</span>
          </div>

          <div v-if="hasPlan" class="rp-confirm-row">
            <span class="rp-muted">已暂不查询外部付费数据，可修改上方范围或重新打开付费确认。</span>
            <button
              type="button"
              class="cchat-btn cchat-btn-ghost"
              :disabled="confirmDisabled"
              @click="paidDeclinedRevision = null"
            >
              重新查看付费确认
            </button>
          </div>

          <div v-else class="rp-confirm-row">
            <span class="rp-muted">
              {{
                isBlocked
                  ? '当前范围暂无可用已有数据，请先修改上方范围或配置 MCP 数据服务后点击「重新计算次数」。'
                  : hasGaps
                    ? '存在数据缺口，可仅使用已有数据生成报告。'
                    : '已有数据已覆盖当前范围，确认后开始生成报告。'
              }}
            </span>
            <button
              v-if="!isBlocked"
              type="button"
              class="cchat-btn cchat-btn-pri"
              :disabled="confirmDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmRun"
            >
              {{
                isRetryableTerminal
                  ? '重新生成报告'
                  : hasGaps
                    ? '仅用已有数据生成报告'
                    : '确认并开始生成报告'
              }}
            </button>
          </div>
        </div>
      </section>

      <!-- 5. Sending / Queued / Running Status & Steps -->
      <div v-if="sending" class="rp-statusline" role="status" aria-live="polite">
        <span class="cchat-dot cchat-dot-need" aria-hidden="true"></span>
        <span>正在理解你的需求…</span>
      </div>

      <div v-if="session?.state === 'queued'" class="cchat-note cchat-note-warn rp-note-row" role="status" aria-live="polite">
        <strong>当前同时运行已满，已进入排队</strong>
        <span>
          本次调研排在第 <strong class="num">{{ session.queuePosition ?? '未知' }}</strong> 位，前序任务结束后会自动开始，无需重复提交。
        </span>
        <button type="button" class="cchat-btn cchat-btn-ghost" :disabled="stopDisabled" @click="requestStop">
          {{ stopping ? '正在取消…' : '取消排队' }}
        </button>
      </div>

      <ConsoleSteps
        v-if="session && hasSteps"
        :steps="session.steps"
        :session-state="session.state"
        :waiting="session.waiting"
        :action-pending="stepActionDisabled"
        @step-action="handleStepAction"
      />

      <div v-if="waitingStepNotInList && session?.waiting" class="cchat-note cchat-note-err rp-note-row" role="alert">
        <strong>读取失败，等待处理</strong>
        <span>{{ session.waiting.message }}</span>
        <button
          v-if="session.waiting.canRetry"
          type="button"
          class="cchat-btn cchat-btn-pri"
          :disabled="stepActionDisabled"
          @click="handleStepAction({ stepId: session.waiting.stepId, action: 'retry' })"
        >
          重试
        </button>
        <button
          type="button"
          class="cchat-btn cchat-btn-ghost"
          :disabled="stepActionDisabled"
          @click="handleStepAction({ stepId: session.waiting.stepId, action: 'skip' })"
        >
          跳过
        </button>
      </div>

      <div v-if="decisionLog" class="rp-decision-log" role="status">{{ decisionLog }}</div>

      <div v-if="session?.state === 'running' && !hasSteps" role="status" aria-live="polite">
        <details class="rp-fold" :open="Boolean(agent.liveDelta.value)">
          <summary>
            {{ agent.streamDisconnected.value ? '流式连接已中断，可点击重新连接' : '正在生成调研报告…' }}
          </summary>
          <div class="rp-fold-body">
            <div class="rp-fold-row">
              <span>当前状态</span>
              <span>{{ STATE_LABELS[session.state] }}</span>
            </div>
            <ConsoleMarkdown
              v-if="agent.liveDelta.value"
              :segments="[{ text: agent.liveDelta.value }]"
              :fallback-evidence="session.report?.evidence"
              streaming
            />
            <span v-else>正在等待服务返回实时输出…</span>
          </div>
        </details>
      </div>

      <div v-if="session?.state === 'running'" class="rp-statusline" role="status" aria-live="polite">
        <span class="cchat-dot cchat-dot-need" aria-hidden="true"></span>
        <span>{{ session.waiting ? '步骤读取失败，等待你选择重试或跳过…' : '正在生成调研报告…' }}</span>
        <button
          v-if="agent.streamDisconnected.value"
          type="button"
          class="cchat-btn cchat-btn-ghost"
          @click="agent.reconnectStream"
        >
          重新连接
        </button>
      </div>

      <!-- 6. Terminal Banners & Run Provenance -->
      <div v-if="session?.state === 'blocked'" class="cchat-note cchat-note-warn" role="status">
        <span>
          {{ session.error?.message || '当前范围暂无可用已有数据，无法生成报告，请在上方修改调研范围后再试。' }}
        </span>
      </div>
      <div v-if="session?.state === 'stopped'" class="cchat-note cchat-note-info rp-note-row" role="status">
        <span>已停止本次调研，已保留当前范围与已读数据。</span>
        <button
          v-if="session.canContinueWithReadData"
          type="button"
          class="cchat-btn cchat-btn-ghost"
          :disabled="confirmDisabled"
          @click="handleConfirmExistingOnlyRun()"
        >
          用已读数据继续
        </button>
        <button
          type="button"
          class="cchat-btn cchat-btn-ghost"
          :disabled="confirmDisabled"
          @click="handleRestartAfterStop"
        >
          重新开始
        </button>
      </div>
      <div v-if="session?.state === 'interrupted'" class="cchat-note cchat-note-warn" role="status">
        <span>调研过程中断，已保留当前范围，你可以修改范围或点击「重新生成报告」。</span>
      </div>
      <div v-if="session?.state === 'failed'" class="cchat-note cchat-note-err" role="alert">
        <span>{{ session.error?.message || '本次调研执行失败，你可以修改范围或点击「重新生成报告」。' }}</span>
      </div>
      <div v-if="isPartialReport" class="cchat-note cchat-note-warn" role="status">
        <span>报告部分完成：有未取到或已跳过的数据项，相关指标已在报告中标为“未知”。</span>
      </div>

      <details v-if="session && hasRunOutcome && !hasSteps" class="rp-fold">
        <summary>状态：{{ STATE_LABELS[session.state] }} · 本次使用：{{ runSummaryText }}</summary>
        <div class="rp-fold-body">
          <div class="rp-fold-row">
            <span>会话状态</span>
            <span>{{ STATE_LABELS[session.state] }}</span>
          </div>
          <div class="rp-fold-row">
            <span>模型与思考档</span>
            <span>{{ runSummaryText }}</span>
          </div>
        </div>
      </details>

      <!-- 7. Persistent Status Card (Opens Right Artifact Pane On Demand) -->
      <div v-if="statusCardModel && !statusCardRedundant" class="rp-report">
        <div v-if="hasReport && confirmationVoid" class="cchat-note cchat-note-warn" role="status">
          <span>调研范围已修改，当前报告对应修改前的范围，如需最新结果请重新确认生成。</span>
        </div>
        <ConsoleStatusCard
          class="is-chat"
          data-console-chat
          :model="statusCardModel"
          :report-open="reportOpen"
          open-button-text="打开报告 →"
          @open-report="emit('toggle-report')"
        >
          <div v-if="hasReport && session?.report" class="ac-status-meta">
            <span>{{ session.report.title || '调研报告' }}</span>
            <span>观测时间：{{ formatLocalDateTime(session.report.observedAt) }} · 含一页纸与完整报告</span>
          </div>
        </ConsoleStatusCard>
      </div>
    </div>
  </div>

  <!-- 8. Pinned Paid Bar + Stop Confirm + Queued Follow-Up Strip + Composer -->
  <div class="composer-wrap rp-dock" :class="{ 'has-paid': showPaidBar }" data-console-chat>
    <button v-if="showToBottom" type="button" class="rp-to-bottom" aria-label="回到底部" @click="scrollChatToBottom">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
    </button>

    <div v-if="agent.actionError.value" class="cchat-note cchat-note-err rp-dock-item rp-composer-err" role="alert">
      <span>{{ agent.actionError.value }}</span>
    </div>

    <ConsolePaidBar
      v-if="showPaidBar"
      :summary="paidBarSummary"
      :disabled="confirmDisabled"
      :confirm-locked="planStale"
      :has-usable-snapshot="hasUsableSnapshot"
      :snapshot="currentActionSnapshot"
      :editing="editingField !== null"
      :confirming="agent.confirming.value"
      :notice="paidNotice"
      @confirm-paid="handleConfirmPaidRun"
      @decline-paid="handleDeclinePaidRun"
    />

    <div v-if="stopConfirmOpen && isRunning" class="cchat-note cchat-note-err rp-dock-item rp-note-row" role="alert">
      <span class="rp-grow">正在执行付费查询：停止后，已发出的请求可能已计费并计入本月次数。</span>
      <button type="button" class="cchat-btn cchat-btn-deny" :disabled="stopDisabled" @click="confirmStopNow">
        确认停止
      </button>
      <button type="button" class="cchat-btn cchat-btn-ghost" @click="stopConfirmOpen = false">继续等待</button>
    </div>

    <div v-if="queuedFollowUps.length > 0" class="rp-queue rp-dock-item" role="status" aria-label="已排队的追问">
      <div class="rp-muted">已排队 {{ queuedFollowUps.length }} 条 · 本轮完成后按顺序发送</div>
      <div v-for="q in queuedFollowUps" :key="q.id" class="rp-queue-item">
        <template v-if="q.editing">
          <input
            v-model="q.draft"
            type="text"
            class="cchat-input rp-grow"
            aria-label="编辑排队追问"
            @keydown.enter.prevent="saveEditFollowUp(q.id)"
            @keydown.esc.prevent.stop="cancelEditFollowUp(q.id)"
          />
          <button type="button" class="cchat-btn cchat-btn-pri" @click="saveEditFollowUp(q.id)">保存</button>
          <button type="button" class="cchat-btn" @click="cancelEditFollowUp(q.id)">放弃修改</button>
        </template>
        <template v-else>
          <span class="rp-queue-text" :title="q.text">{{ q.text }}</span>
          <button type="button" class="cchat-btn" @click="startEditFollowUp(q.id)">修改</button>
          <button type="button" class="cchat-btn cchat-btn-deny" @click="removeFollowUp(q.id)">取消</button>
        </template>
      </div>
    </div>

    <div class="rp-cmp" :class="{ 'is-compact': showPaidBar }">
      <textarea
        ref="composerEl"
        v-model="composerInput"
        class="rp-ta"
        :rows="showPaidBar ? 1 : 2"
        :placeholder="
          showPaidBar
            ? '可继续输入修改范围（发送不会确认付费）'
            : isLive
              ? '运行中可继续发追问，将自动排在后面…'
              : hasReport
                ? '输入追问或修改调研范围'
                : '输入英国站调研需求或修改意见'
        "
        aria-label="输入调研需求或追问"
        @compositionstart="isComposing = true"
        @compositionend="isComposing = false"
        @keydown="onComposerKeydown"
      ></textarea>

      <div class="rp-cmp-row">
        <span v-if="!showPaidBar" class="rp-selected">已选：<b>{{ isCategory ? '类目市场调研' : '指定产品调研' }}</b></span>
        <div ref="pickerWrapEl" class="rp-picker">
          <RunConfigPicker
            :models="models"
            :effective="effectiveRun"
            :override="runOverride"
            :open="pickerOpen"
            :disabled="pending"
            @update:open="pickerOpen = $event"
            @update:override="emit('update:run-override', $event)"
            @clear-override="emit('clear-run-override')"
            @go-settings="pickerOpen = false; emit('go-settings', $event)"
          />
        </div>

        <button
          v-if="(isRunning || sending) && !showPaidBar"
          type="button"
          class="rp-round rp-stop"
          :aria-label="stopping ? '停止中' : '停止'"
          :title="stopping ? '停止中…' : '停止'"
          :disabled="stopDisabled"
          @click="requestStop"
        >
          <span class="rp-square" aria-hidden="true"></span>
        </button>
        <button
          type="button"
          class="rp-round rp-send"
          :aria-label="isLive ? '排队发送' : sending ? '发送中' : '发送'"
          :title="isLive ? '排队发送' : sending ? '发送中…' : '发送'"
          :disabled="!canSendOrQueue"
          @click="handleSendOrQueue"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </div>
    </div>
    <div v-if="!showPaidBar" class="rp-tray">Enter 发送 · Shift+Enter 换行</div>
  </div>
</template>

<style scoped>
.conv-scroll.rp-scroll { min-height: 0; padding: 8px 20px 16px; background: var(--chat-panel); }
.conv-stream.rp-stream { max-width: 880px; gap: 10px; font-size: 14px; }
.rp-muted { font-size: 13px; color: var(--chat-muted); }
.rp-grow { flex: 1 1 160px; min-width: 0; }
.rp-bubble {
  align-self: flex-end; max-width: min(84%, 680px); margin-top: 4px; padding: 10px 16px; line-height: 1.65;
  border-radius: 16px 6px 16px 16px; background: var(--chat-bubble); color: var(--chat-bubble-ink);
  white-space: pre-wrap; word-break: break-word;
}
.rp-answer { display: flex; align-items: flex-start; gap: 12px; }
.rp-avatar {
  flex: none; width: 24px; height: 24px; margin-top: 2px; border-radius: 7px; display: grid; place-items: center;
  font-size: 12px; font-weight: 700; background: var(--chat-stop); color: var(--chat-stop-ink);
}
.rp-answer-body { flex: 1 1 auto; min-width: 0; }

.cchat-card.rp-clarify, .cchat-card.rp-scope { flex: none; }
.rp-card-titles { min-width: 0; }
.rp-card-title { font-size: 15px; font-weight: 600; line-height: 1.45; }
.rp-card-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; font-size: 13px; color: var(--chat-muted); }
.rp-opts { display: flex; flex-direction: column; gap: 2px; }
.rp-opt {
  display: flex; align-items: flex-start; gap: 12px; width: 100%; min-height: 48px; padding: 7px 10px;
  border: 0; border-radius: 8px; background: transparent; color: var(--chat-ink); text-align: left; cursor: pointer;
}
.rp-opt:hover:not(:disabled) { background: var(--chat-sel); }
.rp-opt.is-on { background: var(--chat-pri); color: var(--chat-pri-ink); }
.rp-opt:disabled { opacity: 0.55; cursor: not-allowed; }
.rp-opt-num {
  flex: none; width: 20px; height: 20px; margin-top: 2px; border-radius: 50%; display: grid; place-items: center;
  font-size: 12px; font-weight: 600; background: var(--chat-num); color: var(--chat-num-ink);
}
.rp-opt.is-on .rp-opt-num { background: var(--chat-pri-ink); color: var(--chat-pri); }
.rp-opt.is-on .rp-muted { color: var(--chat-pri-ink); }
.rp-opt-text { display: flex; flex-direction: column; min-width: 0; }

.rp-void { margin: 8px 14px 0; }
.rp-sec-hd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 4px; }
.rp-sec-title { flex: 1 1 auto; font-size: 13px; font-weight: 600; }
.rp-kvs { display: flex; flex-direction: column; }
.rp-kv {
  display: flex; align-items: flex-start; gap: 12px; width: calc(100% + 16px); margin: 0 -8px; padding: 4px 8px;
  border: 0; border-radius: 8px; background: transparent; color: var(--chat-ink); font-size: 13px; text-align: left; cursor: pointer;
}
.rp-kv:hover:not(:disabled) { background: var(--chat-sel); }
.rp-kv:disabled { opacity: 0.55; cursor: not-allowed; }
.rp-k { flex: none; width: 76px; font-size: 13px; color: var(--chat-muted); }
.rp-v { flex: 1 1 auto; min-width: 0; word-break: break-word; }
.rp-depth { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding-top: 4px; }
.rp-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--chat-sel); }
.rp-seg button {
  height: 26px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent;
  color: var(--chat-ink2); font-size: 13px; cursor: pointer;
}
.rp-seg button.is-on { background: var(--chat-tab); color: var(--chat-ink); font-weight: 500; box-shadow: 0 0 0 1px var(--chat-line); }
.rp-seg button:disabled { cursor: not-allowed; opacity: 0.6; }
.rp-field-editor { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; }
.rp-editor-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.rp-field-err { font-size: 12px; color: var(--chat-deny); }
.rp-divided { border-top: 1px solid var(--chat-line); }
.rp-quota { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.rp-qbox { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 8px 10px; border: 1px solid var(--chat-line); border-radius: 8px; font-size: 13px; }
.rp-counts { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.rp-gap { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding-top: 4px; font-size: 13px; }
.rp-gap-n { color: var(--chat-wait-ink); }
.rp-next { display: flex; flex-direction: column; gap: 8px; padding: 8px 14px; border-top: 1px solid var(--chat-line); }
.rp-confirm-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }

.rp-note-row { flex-wrap: wrap; align-items: center; }
.rp-statusline { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-left: 4px; font-size: 13px; color: var(--chat-muted); }
.rp-decision-log { padding: 4px 10px; border-left: 2px solid var(--chat-line2); font-size: 12px; color: var(--chat-muted); }
.rp-fold { font-size: 13px; color: var(--chat-ink2); border: 1px solid var(--chat-line); border-radius: 12px; background: var(--chat-tray); }
.rp-fold summary { padding: 8px 12px; cursor: pointer; }
.rp-fold-body { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-top: 1px solid var(--chat-line); }
.rp-fold-row { display: flex; justify-content: space-between; gap: 12px; }
.rp-report { display: flex; flex-direction: column; gap: 8px; }

.composer-wrap.rp-dock { position: relative; padding: 0 20px 10px; background: var(--chat-panel); }
.rp-dock-item { max-width: 880px; margin: 0 auto 8px; }
.rp-composer-err { max-height: 72px; overflow-y: auto; }
.rp-to-bottom {
  position: absolute; left: 50%; top: -44px; z-index: 5; width: 36px; height: 36px; transform: translateX(-50%);
  display: grid; place-items: center; border: 1px solid var(--chat-line2); border-radius: 50%; cursor: pointer;
  background: var(--chat-card); color: var(--chat-ink2); box-shadow: var(--chat-shadow-cmp);
}
.rp-dock svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.rp-queue {
  display: flex; flex-direction: column; gap: 4px; max-height: 112px; overflow-y: auto; padding: 6px 8px 6px 12px;
  border: 1px solid var(--chat-line); border-radius: 12px; background: var(--chat-card); font-size: 13px;
}
.rp-queue-item { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.rp-queue-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-cmp {
  max-width: 880px; margin: 0 auto; display: flex; flex-direction: column;
  border: 1px solid var(--chat-line2); border-radius: 16px; background: var(--chat-input); box-shadow: var(--chat-shadow-cmp);
}
.rp-cmp:focus-within { border-color: var(--chat-accent); box-shadow: var(--chat-shadow-cmp), 0 0 0 3px var(--chat-accent-soft); }
.rp-ta {
  width: 100%; min-height: 40px; max-height: 180px; padding: 10px 14px 4px; border: 0; outline: none; resize: none;
  background: transparent; color: var(--chat-ink); font: inherit; font-size: 14px; line-height: 1.6;
}
.rp-ta::placeholder { color: var(--chat-ph); }
.rp-cmp-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; padding: 4px 8px 6px 14px; }
.rp-selected { margin-right: auto; font-size: 13px; color: var(--chat-ink2); }
.rp-selected b { font-weight: 500; color: var(--chat-ink); }
.rp-picker { min-width: 0; max-width: 100%; }
.rp-picker :deep(.composer-popover) { left: auto; right: 0; }
.rp-cmp.is-compact { flex-direction: row; flex-wrap: wrap; align-items: center; }
.rp-cmp.is-compact .rp-ta { flex: 1 1 220px; width: auto; min-height: 36px; max-height: 72px; padding-bottom: 6px; padding-top: 7px; }
.rp-cmp.is-compact .rp-cmp-row { margin-left: auto; padding: 2px 8px; }
.rp-round { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 50%; background: var(--chat-stop); color: var(--chat-stop-ink); cursor: pointer; }
.rp-round:disabled { background: var(--chat-sel); color: var(--chat-ph); cursor: not-allowed; }
.rp-square { width: 10px; height: 10px; border-radius: 2px; background: currentColor; }
.rp-tray { max-width: 880px; margin: 0 auto; padding: 4px 14px 0; font-size: 12px; color: var(--chat-muted); }

@media (max-width: 760px) {
  .conv-scroll.rp-scroll { padding: 8px 14px 20px; }
  .composer-wrap.rp-dock { padding: 0 10px 8px; }
  .rp-bubble { max-width: 90%; }
  .rp-answer { gap: 10px; }
  .rp-kv, .rp-fold summary { min-height: 36px; align-items: center; }
  .rp-k { width: 64px; }
  .rp-seg button { height: 36px; }
  .rp-quota { grid-template-columns: minmax(0, 1fr); }
  .rp-round { width: 36px; height: 36px; }
  .rp-picker :deep(.composer-popover) { width: min(300px, calc(100vw - 96px)); }
  .rp-tray { display: none; }
}

@media (max-height: 600px) and (max-width: 760px) {
  .composer-wrap.rp-dock.has-paid .rp-composer-err {
    margin-bottom: 4px;
    padding: 4px 8px;
    font-size: 12px;
    line-height: 1.35;
    max-height: 48px;
  }
}

@media (max-height: 460px) {
  .composer-wrap.rp-dock.has-paid { padding: 0 8px 4px; }
  .composer-wrap.rp-dock.has-paid .rp-composer-err {
    margin-bottom: 3px;
    padding: 2px 8px;
    font-size: 12px;
    line-height: 1.3;
    max-height: 36px;
  }
  .composer-wrap.rp-dock.has-paid .rp-cmp,
  .composer-wrap.rp-dock.has-paid .rp-tray { display: none; }
}
</style>
