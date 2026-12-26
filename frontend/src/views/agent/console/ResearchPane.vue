<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
const confirmationVoid = computed(
  () =>
    session.value != null &&
    session.value.confirmedRevision !== null &&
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

function scrollChatToBottom(): void {
  void nextTick(() => {
    const el = scrollEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(
  [() => displayedMessages.value.length, () => sending.value] as const,
  () => scrollChatToBottom(),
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
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleConfirmPaidRun(expectedArg?: ActionSnapshot | null): Promise<void> {
  const plan = activePlan.value
  const expected = expectedArg ?? currentActionSnapshot.value
  if (
    confirmDisabled.value ||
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

interface MessageLine {
  isBullet: boolean
  segments: ResearchSegment[]
}

function isColonLabel(seg: ResearchSegment | undefined): seg is { text: string } {
  return !!seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string' && /[:：]\s*$/.test(seg.text)
}

function isEvidenceSeg(seg: ResearchSegment | undefined): seg is { evidenceId: string } {
  return !!seg && typeof seg === 'object' && 'evidenceId' in seg && typeof seg.evidenceId === 'string'
}

function splitMessageLines(segments: readonly ResearchSegment[]): MessageLine[] {
  if (!Array.isArray(segments) || segments.length === 0) return []
  const rawLines: ResearchSegment[][] = [[]]
  for (const seg of segments) {
    if (seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string') {
      const parts = seg.text.split(/\r?\n/)
      parts.forEach((part: string, idx: number) => {
        if (idx > 0) rawLines.push([])
        if (part !== '') rawLines[rawLines.length - 1]!.push({ text: part })
      })
    } else {
      rawLines[rawLines.length - 1]!.push(seg)
    }
  }
  const result: MessageLine[] = []
  for (const line of rawLines) {
    const cleaned = line.filter(
      (s) => !(s && 'text' in s && typeof s.text === 'string' && s.text.trim() === '' && line.length === 1),
    )
    if (cleaned.length === 0) continue
    let buf: ResearchSegment[] = []
    const flushBuf = (): void => {
      const nonEmpty = buf.filter(
        (s) => !(s && 'text' in s && typeof s.text === 'string' && s.text.trim() === '' && buf.length === 1),
      )
      if (nonEmpty.length === 0) {
        buf = []
        return
      }
      let isBullet = false
      const first = nonEmpty[0]
      if (first && 'text' in first && typeof first.text === 'string') {
        const m = /^\s*(?:[-•*]|\d+[.、)])\s+(.*)$/.exec(first.text)
        if (m) {
          isBullet = true
          nonEmpty[0] = { text: m[1] ?? '' }
        }
      }
      result.push({ isBullet, segments: nonEmpty })
      buf = []
    }
    for (let i = 0; i < cleaned.length; i++) {
      const cur = cleaned[i]
      const next = cleaned[i + 1]
      if (isColonLabel(cur) && isEvidenceSeg(next)) {
        flushBuf()
        const label = cur.text.trim().replace(/^\s*(?:[-•*]|\d+[.、)])\s+/, '')
        result.push({ isBullet: true, segments: [{ text: label }, next] })
        i += 1
        continue
      }
      if (cur && 'text' in cur && typeof cur.text === 'string' && /^[\s,，;；、]+$/.test(cur.text)) {
        if (buf.length === 0 && isColonLabel(next) && isEvidenceSeg(cleaned[i + 2])) continue
      }
      buf.push(cur!)
    }
    flushBuf()
  }
  return result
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
  <div ref="scrollEl" class="conv-scroll">
    <div class="conv-stream">
      <div v-if="agent.sessionLoading.value" class="inline-banner is-info" role="status">
        <span>正在加载调研会话…</span>
      </div>
      <div v-if="agent.sessionError.value" class="inline-banner is-err" role="alert">
        <span>{{ agent.sessionError.value }}</span>
      </div>
      <div
        v-if="reconnectNotice.visible && (isLive || agent.streamDisconnected.value)"
        class="inline-banner"
        :class="reconnectNotice.recovered ? 'is-info' : ''"
        role="status"
        aria-live="polite"
      >
        <div class="rp-run-bar-inline">
          <span>{{ reconnectNotice.text }}</span>
          <button
            v-if="agent.streamDisconnected.value"
            type="button"
            class="btn btn-sm"
            @click="agent.reconnectStream"
          >
            重新连接
          </button>
        </div>
      </div>

      <!-- 1. Transcript Messages -->
      <template v-for="msg in displayedMessages" :key="msg.id">
        <div v-if="msg.role === 'user'" class="turn-user">
          <template v-for="(seg, sIdx) in msg.segments" :key="sIdx">
            <span v-if="seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string'">{{ seg.text }}</span>
            <span v-else class="evi-inline num">{{ renderSegmentText(seg, msg) }}</span>
          </template>
        </div>
        <div v-else class="turn-bot">
          <p
            v-for="(line, lIdx) in splitMessageLines(msg.segments)"
            :key="lIdx"
            :class="{ 'rp-bullet': line.isBullet }"
          >
            <template v-for="(seg, sIdx) in line.segments" :key="sIdx">
              <span v-if="seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string'">{{ seg.text }}</span>
              <span v-else class="evi-inline num">{{ renderSegmentText(seg, msg) }}</span>
            </template>
          </p>
        </div>
      </template>

      <!-- 3. Clarification Options -->
      <section
        v-if="session?.state === 'clarifying' && session.question"
        class="confirm-sheet"
        role="region"
        aria-label="需要补充确认"
      >
        <div class="cf-sec">
          <div class="cf-hd">
            <span>需要补充确认</span>
            <span class="tag tag-warn">待补充</span>
          </div>
          <p class="rp-plain-p">{{ session.question.text }}</p>
          <div class="choice-stack">
            <button
              v-for="(opt, idx) in session.question.options"
              :key="`${opt.value}-${idx}`"
              type="button"
              class="choice-card"
              :disabled="pending || isRunning"
              @click="handleClarifyOption(opt)"
            >
              <strong>{{ opt.label }}</strong>
              <span v-if="opt.path && opt.path !== opt.label" class="set-sub">{{ opt.path }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- 4. Confirmation Sheet -->
      <section
        v-if="session && showConfirmCard"
        class="confirm-sheet"
        role="region"
        :aria-label="isCategory ? '类目调研范围确认' : '指定产品调研范围确认'"
      >
        <div v-if="confirmationVoid" class="cf-sec">
          <div class="inline-banner" role="status">
            <span>调研范围已修改，之前的确认已失效，请重新确认后再开始。</span>
          </div>
        </div>

        <div class="cf-sec">
          <div class="cf-hd">
            <span>调研范围</span>
            <span class="tag" :class="confirmationVoid ? 'tag-warn' : 'tag-brand'">
              {{ confirmationVoid ? '已修改 · 请重新确认' : '点击可改' }}
            </span>
          </div>

          <div class="pill-wrap">
            <button type="button" class="edit-pill" :class="{ 'is-on': !!session.draft.market }" :disabled="confirmDisabled" @click="openFieldEditor('market')">
              站点：<strong>{{ displayText(session.draft.market) }}</strong>
            </button>
            <button type="button" class="edit-pill" :class="{ 'is-on': !!session.draft.object }" :disabled="confirmDisabled" @click="openFieldEditor('object')">
              对象：<strong>{{ displayText(session.draft.object) }}</strong>
            </button>

            <template v-if="isCategory && categoryDraft">
              <button type="button" class="edit-pill" :class="{ 'is-on': !!categoryDraft.node }" :disabled="confirmDisabled" @click="openFieldEditor('node')">
                类目：<strong>{{ displayText(categoryDraft.node?.path || categoryDraft.node?.id) }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('months')">
                时间：<strong>{{ categoryDraft.months != null ? `${categoryDraft.months} 个月` : '未知' }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('topN')">
                榜单：<strong>{{ categoryDraft.topN != null ? `前 ${categoryDraft.topN} 名` : '未知' }}</strong>
              </button>
            </template>

            <template v-else-if="productDraft">
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('keywords')">
                关键词：<strong>{{ displayList(productDraft.keywords, hasListItems(productDraft.keywords) ? '未知' : '未填') }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('asins')">
                参考 ASIN：<strong>{{ displayList(productDraft.asins, hasListItems(productDraft.asins) ? '未知' : '未填') }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('lengths')">
                对比规格：<strong>{{ displayList(productDraft.lengths) }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('exclusions')">
                排除项：<strong>{{ displayList(productDraft.exclusions) }}</strong>
              </button>
              <button type="button" class="edit-pill" :disabled="confirmDisabled" @click="openFieldEditor('supplementScope')">
                补充范围：<strong>{{ displayText(productDraft.supplementScope, hasTextValue(productDraft.supplementScope) ? '未知' : '未填') }}</strong>
              </button>
            </template>
          </div>

          <div class="pill-wrap" role="group" aria-label="调研深度">
            <button
              v-for="opt in DEPTH_OPTIONS"
              :key="opt.value"
              type="button"
              class="edit-pill"
              :class="{ 'is-on': session.draft.depth === opt.value }"
              :aria-pressed="session.draft.depth === opt.value ? 'true' : 'false'"
              :disabled="confirmDisabled"
              @click="selectDepth(opt.value)"
            >
              {{ opt.label }}
            </button>
            <span v-if="!session.draft.depth" class="set-sub">当前深度：未知</span>
          </div>

          <form v-if="editingField" class="rp-field-editor" @submit.prevent="commitFieldEditor">
            <label class="set-sub" :for="`ac-rp-field-${editingField}`">修改{{ FIELD_META[editingField].label }}</label>
            <div class="rp-editor-row">
              <input
                :id="`ac-rp-field-${editingField}`"
                ref="scopeInputEl"
                v-model="fieldInput"
                type="text"
                class="field-select"
                :placeholder="FIELD_META[editingField].placeholder"
                :disabled="confirmDisabled"
                @input="fieldError = ''"
                @keydown.esc.prevent.stop="cancelFieldEditor"
              />
              <button type="submit" class="btn btn-primary" :disabled="confirmDisabled">确定</button>
              <button type="button" class="btn" :disabled="confirmDisabled" @click="cancelFieldEditor">取消</button>
            </div>
            <div v-if="fieldError" class="rp-field-err" role="alert">{{ fieldError }}</div>
            <span v-if="FIELD_META[editingField].hint" class="set-sub">{{ FIELD_META[editingField].hint }}</span>
          </form>
        </div>

        <div class="cf-sec">
          <div class="cf-hd">
            <span>{{ hasPlan ? '预计新增外部查询与缺口' : '已有数据与缺口' }}</span>
            <div class="ctl-grp">
              <span class="num">缺口 {{ session.gaps.length }} 项</span>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="confirmDisabled"
                @click="handleRecalculatePlan"
              >
                重新计算次数
              </button>
            </div>
          </div>

          <div v-if="hasPlan && activePlan" class="rp-svc-list">
            <div v-for="svc in activePlan.services" :key="svc.providerId" class="rp-svc-row">
              <div class="rp-svc-top">
                <strong>{{ PROVIDER_LABELS[svc.providerId] ?? svc.providerId }}</strong>
                <span class="num">
                  预计 <strong>{{ svc.plannedCalls }}</strong> 次 / 单次上限 {{ svc.maxBillableCalls }} 次
                </span>
              </div>
              <span v-if="svc.steps.length > 0" class="set-sub">{{ formatPlanSteps(svc) }}</span>
            </div>
            <div v-if="!planHasXydc" class="rp-svc-row">
              <div class="rp-svc-top">
                <strong>西柚</strong>
                <span class="tag">暂不参与调研取数</span>
              </div>
            </div>
          </div>

          <div v-else class="pill-wrap set-sub">
            <span>已有可用数据：<strong class="num">{{ displayCount(session.estimate?.reusable) }}</strong></span>
            <span>预计新增查询：<strong class="num">{{ displayCount(session.estimate?.estimatedNewCalls) }}</strong></span>
            <span>当前调用上限：<strong class="num">{{ authorizedCap }} 次</strong></span>
          </div>

          <div v-if="!hasGaps && !hasPlan" class="set-sub">已有数据已覆盖当前范围，无需新增外部调用。</div>
          <div v-for="(gap, idx) in session.gaps" :key="`${gap.evidenceSet}-${idx}`" class="gap-line">
            <span>{{ displayText(gap.label || gap.evidenceSet) }}（{{ gap.reason }}）</span>
            <span class="tag tag-warn num">需求 {{ displayScalar(gap.requested) }} / 已有 {{ displayScalar(gap.available) }}</span>
          </div>
        </div>

        <div v-if="!showPaidBar && session.state !== 'stopped'" class="cf-sec">
          <div class="cf-hd">
            <span>下一步</span>
            <span class="set-sub">回车键和空格键不会确认，需手动点击</span>
          </div>
          <div v-if="confirmEnterWarn" class="inline-banner" role="status">
            <span>为防误触，回车键和空格键不会确认生成，请直接点击下方按钮确认。</span>
          </div>

          <div v-if="hasPlan" class="rp-confirm-row">
            <span class="set-sub">已暂不查询外部付费数据，可修改上方范围或重新打开付费确认。</span>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="confirmDisabled"
              @click="paidDeclinedRevision = null"
            >
              重新查看付费确认
            </button>
          </div>

          <div v-else class="rp-confirm-row">
            <span class="set-sub">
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
              class="btn btn-primary"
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
      <div v-if="sending" class="turn-bot" role="status" aria-live="polite">
        <div class="rp-run-bar">
          <span class="rp-run-label">
            <span class="dot dot-live" aria-hidden="true"></span>
            <span>正在理解你的需求…</span>
          </span>
        </div>
      </div>

      <div v-if="session?.state === 'queued'" class="inline-banner" role="status" aria-live="polite">
        <strong>当前同时运行已满，已进入排队</strong>
        <span>
          本次调研排在第 <strong class="num">{{ session.queuePosition ?? '未知' }}</strong> 位，前序任务结束后会自动开始，无需重复提交。
        </span>
        <div class="ctl-grp">
          <button type="button" class="btn btn-sm" :disabled="stopDisabled" @click="requestStop">
            {{ stopping ? '正在取消…' : '取消排队' }}
          </button>
        </div>
      </div>

      <ConsoleSteps
        v-if="session && hasSteps"
        :steps="session.steps"
        :session-state="session.state"
        :waiting="session.waiting"
        :action-pending="stepActionDisabled"
        @step-action="handleStepAction"
      />

      <div v-if="waitingStepNotInList && session?.waiting" class="inline-banner is-err" role="alert">
        <strong>读取失败，等待处理</strong>
        <span>{{ session.waiting.message }}</span>
        <div class="ctl-grp">
          <button
            v-if="session.waiting.canRetry"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="stepActionDisabled"
            @click="handleStepAction({ stepId: session.waiting.stepId, action: 'retry' })"
          >
            重试
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :disabled="stepActionDisabled"
            @click="handleStepAction({ stepId: session.waiting.stepId, action: 'skip' })"
          >
            跳过
          </button>
        </div>
      </div>

      <div v-if="decisionLog" class="rp-decision-log" role="status">{{ decisionLog }}</div>

      <div v-if="session?.state === 'running' && !hasSteps" class="turn-bot" role="status" aria-live="polite">
        <details class="steps-line" :open="Boolean(agent.liveDelta.value)">
          <summary>
            <span class="steps-chevron" aria-hidden="true">▸</span>
            <span>
              {{ agent.streamDisconnected.value ? '流式连接已中断，可点击重新连接' : '正在生成调研报告…' }}
            </span>
          </summary>
          <div class="steps-detail">
            <div class="step-item">
              <span>当前状态</span>
              <span class="mono">{{ STATE_LABELS[session.state] }}</span>
            </div>
            <p v-if="agent.liveDelta.value" class="rp-live-delta">{{ agent.liveDelta.value }}</p>
            <span v-else>正在等待服务返回实时输出…</span>
          </div>
        </details>
      </div>

      <div v-if="session?.state === 'running'" class="rp-run-bar" role="status" aria-live="polite">
        <span class="rp-run-label">
          <span class="dot dot-live" aria-hidden="true"></span>
          <span>{{ session.waiting ? '步骤读取失败，等待你选择重试或跳过…' : '正在生成调研报告…' }}</span>
        </span>
        <div v-if="agent.streamDisconnected.value" class="ctl-grp">
          <button
            type="button"
            class="btn btn-sm"
            @click="agent.reconnectStream"
          >
            重新连接
          </button>
        </div>
      </div>

      <!-- 6. Terminal Banners & Run Provenance -->
      <div v-if="session?.state === 'blocked'" class="inline-banner" role="status">
        <span>
          {{ session.error?.message || '当前范围暂无可用已有数据，无法生成报告，请在上方修改调研范围后再试。' }}
        </span>
      </div>
      <div v-if="session?.state === 'stopped'" class="inline-banner is-info" role="status">
        <span>已停止本次调研，已保留当前范围与已读数据。</span>
        <div class="ctl-grp">
          <button
            v-if="session.canContinueWithReadData"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="confirmDisabled"
            @click="handleConfirmExistingOnlyRun()"
          >
            用已读数据继续
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :disabled="confirmDisabled"
            @click="handleRestartAfterStop"
          >
            重新开始
          </button>
        </div>
      </div>
      <div v-if="session?.state === 'interrupted'" class="inline-banner" role="status">
        <span>调研过程中断，已保留当前范围，你可以修改范围或点击「重新生成报告」。</span>
      </div>
      <div v-if="session?.state === 'failed'" class="inline-banner is-err" role="alert">
        <span>{{ session.error?.message || '本次调研执行失败，你可以修改范围或点击「重新生成报告」。' }}</span>
      </div>
      <div v-if="isPartialReport" class="inline-banner" role="status">
        <span>报告部分完成：有未取到或已跳过的数据项，相关指标已在报告中标为“未知”。</span>
      </div>

      <details v-if="session && hasRunOutcome && !hasSteps" class="steps-line">
        <summary>
          <span class="steps-chevron" aria-hidden="true">▸</span>
          <span>状态：{{ STATE_LABELS[session.state] }} · 本次使用：{{ runSummaryText }}</span>
        </summary>
        <div class="steps-detail">
          <div class="step-item">
            <span>会话状态</span>
            <span class="mono">{{ STATE_LABELS[session.state] }}</span>
          </div>
          <div class="step-item">
            <span>模型与思考档</span>
            <span class="mono">{{ runSummaryText }}</span>
          </div>
        </div>
      </details>

      <!-- 7. Persistent Status Card (Opens Right Artifact Pane On Demand) -->
      <div v-if="statusCardModel" class="turn-bot">
        <div v-if="hasReport && confirmationVoid" class="inline-banner" role="status">
          <span>调研范围已修改，当前报告对应修改前的范围，如需最新结果请重新确认生成。</span>
        </div>
        <ConsoleStatusCard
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

  <!-- 8. Composer + Pinned Paid Bar + Stop Confirm + Queued Follow-Up Strip + RunConfigPicker -->
  <div class="composer-wrap">
    <div v-if="agent.actionError.value" class="inline-banner is-err rp-composer-err" role="alert">
      <span>{{ agent.actionError.value }}</span>
    </div>

    <ConsolePaidBar
      v-if="showPaidBar"
      :summary="paidBarSummary"
      :disabled="confirmDisabled"
      :has-usable-snapshot="hasUsableSnapshot"
      :snapshot="currentActionSnapshot"
      @confirm-paid="handleConfirmPaidRun"
      @decline-paid="handleDeclinePaidRun"
    />

    <div v-if="stopConfirmOpen && isRunning" class="rp-stop-confirm" role="alert">
      <span>正在执行付费查询：停止后，已发出的请求可能已计费并计入本月次数。</span>
      <span class="spacer"></span>
      <button type="button" class="btn btn-danger-outline btn-sm" :disabled="stopDisabled" @click="confirmStopNow">
        确认停止
      </button>
      <button type="button" class="btn btn-sm" @click="stopConfirmOpen = false">继续等待</button>
    </div>

    <div v-if="queuedFollowUps.length > 0" class="rp-queue-strip" role="status" aria-label="已排队的追问">
      <div v-for="q in queuedFollowUps" :key="q.id" class="rp-queue-item">
        <template v-if="q.editing">
          <span class="tag tag-brand">修改追问</span>
          <input
            v-model="q.draft"
            type="text"
            class="rp-queue-input"
            aria-label="编辑排队追问"
            @keydown.enter.prevent="saveEditFollowUp(q.id)"
            @keydown.esc.prevent.stop="cancelEditFollowUp(q.id)"
          />
          <button type="button" class="btn btn-primary btn-sm" @click="saveEditFollowUp(q.id)">保存</button>
          <button type="button" class="btn btn-sm" @click="cancelEditFollowUp(q.id)">取消</button>
        </template>
        <template v-else>
          <span class="tag">已排队</span>
          <span class="rp-queue-text" :title="q.text">{{ q.text }}</span>
          <button type="button" class="btn btn-sm" @click="startEditFollowUp(q.id)">修改</button>
          <button type="button" class="btn btn-sm" @click="removeFollowUp(q.id)">取消</button>
        </template>
      </div>
    </div>

    <div class="composer-inner">
      <textarea
        ref="composerEl"
        v-model="composerInput"
        class="composer-ta"
        rows="2"
        :placeholder="
          showPaidBar
            ? '请点击上方按钮确认或选择不查；也可继续输入修改意见（Enter 发送不会确认付费）'
            : isLive
              ? '运行中可继续发追问，将自动排在后面…'
              : hasReport
                ? '输入追问或修改调研范围（Enter 发送，Shift+Enter 换行）'
                : '输入英国站调研需求或修改意见（Enter 发送，Shift+Enter 换行）'
        "
        aria-label="输入调研需求或追问"
        @compositionstart="isComposing = true"
        @compositionend="isComposing = false"
        @keydown="onComposerKeydown"
      ></textarea>

      <div class="composer-bar">
        <div ref="pickerWrapEl">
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

        <div class="ctl-grp">
          <button
            v-if="(isRunning || sending) && !showPaidBar"
            type="button"
            class="btn btn-danger-outline"
            :disabled="stopDisabled"
            @click="requestStop"
          >
            {{ stopping ? '停止中…' : '停止' }}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!canSendOrQueue"
            @click="handleSendOrQueue"
          >
            {{ isLive ? '排队发送' : sending ? '发送中…' : '发送' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rp-plain-p { margin: 0; font-size: var(--yfn-fs-base); color: var(--yfn-text-primary); }
.rp-bullet { padding-left: 12px; position: relative; }
.rp-bullet::before { content: '•'; position: absolute; left: 0; color: var(--yfn-text-muted); }
.rp-field-editor { display: flex; flex-direction: column; gap: 6px; padding-top: 4px; }
.rp-editor-row { display: flex; gap: 6px; align-items: center; }
.rp-field-err { font-size: var(--yfn-fs-xs); color: var(--yfn-rose-hi); }
.rp-confirm-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.rp-svc-list { display: flex; flex-direction: column; gap: 6px; }
.rp-svc-row {
  padding: 7px 9px; border-radius: var(--yfn-radius-sm); border: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-subtle); display: flex; flex-direction: column; gap: 3px;
}
.rp-svc-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; font-size: var(--yfn-fs-base); }
.rp-run-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
}
.rp-run-bar-inline { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.rp-run-label { display: inline-flex; align-items: center; gap: 6px; font-size: var(--yfn-fs-base); }
.rp-live-delta { margin: 0; white-space: pre-wrap; color: var(--yfn-text-body); }
.rp-composer-err { max-width: 720px; margin: 0 auto 8px; }
.rp-decision-log {
  font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); padding: 5px 10px;
  border-left: 2px solid var(--yfn-border-strong); background: var(--yfn-surface-head);
  border-radius: 0 var(--yfn-radius-sm) var(--yfn-radius-sm) 0;
}
.rp-stop-confirm {
  max-width: 720px; margin: 0 auto 8px; padding: 8px 11px;
  border: 1px solid var(--yfn-danger-border); border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-md); background: var(--yfn-surface-pure);
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  font-size: var(--yfn-fs-base); color: var(--yfn-text-primary);
}
.rp-queue-strip {
  max-width: 720px; margin: 0 auto 8px; padding: 6px 10px;
  border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-head); display: flex; flex-direction: column; gap: 6px;
}
.rp-queue-item { display: flex; align-items: center; gap: 6px; font-size: var(--yfn-fs-base); color: var(--yfn-text-primary); }
.rp-queue-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-queue-input {
  flex: 1 1 auto; min-width: 0; height: 24px; padding: 0 7px;
  border: 1px solid var(--yfn-brand-600); border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure); color: var(--yfn-text-primary); font-size: var(--yfn-fs-base);
}
</style>
