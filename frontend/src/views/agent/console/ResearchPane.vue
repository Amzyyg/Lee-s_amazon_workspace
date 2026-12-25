<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import RunConfigPicker from './RunConfigPicker.vue'
import {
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
const queuedText = ref('')
const queuedSessionId = ref<string | null>(null)

const isCategory = computed(() => props.entry === 'category')
const pageTitle = computed(() => (isCategory.value ? '类目市场调研' : '指定产品调研'))
const session = computed(() => props.agent.currentSession.value)
const pending = computed(() => props.agent.pending.value)
const sending = computed(() => props.agent.sending.value)
const stopping = computed(() => props.agent.stopping.value)
const isRunning = computed(() => props.agent.isRunning.value)
const hasReport = computed(() => session.value?.report != null)
const confirmDisabled = computed(() => pending.value || isRunning.value)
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
const planTotalCalls = computed(() =>
  (activePlan.value?.services ?? []).reduce((sum, s) => sum + s.plannedCalls, 0),
)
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

const EXAMPLE_PROMPTS = computed<ReadonlyArray<{ title: string; text: string }>>(() =>
  isCategory.value
    ? [
        { title: '类目结构与近一年变化', text: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化' },
        { title: '新品进入与头部格局', text: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局' },
        { title: '价格带与变体特征', text: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征' },
      ]
    : [
        { title: '对比规格与改进方向', text: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向' },
        { title: '低星痛点与主推配置', text: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置' },
        { title: '竞争格局与定位建议', text: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议' },
      ],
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

const showEmptyState = computed(() => {
  if (displayedMessages.value.length > 0) return false
  const s = session.value
  if (!s) return true
  return (
    s.messages.length === 0 &&
    s.state !== 'clarifying' &&
    s.state !== 'draft' &&
    s.state !== 'running' &&
    s.report === null
  )
})

const canSendOrQueue = computed(() => {
  if (composerInput.value.trim() === '') return false
  if (isRunning.value) return queuedText.value === ''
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

function scrollChatToBottom(): void {
  void nextTick(() => {
    const el = scrollEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function restoreQueueToInput(): void {
  if (!queuedText.value) return
  const text = queuedText.value
  queuedText.value = ''
  queuedSessionId.value = null
  if (!composerInput.value.trim()) composerInput.value = text
  else composerInput.value = `${composerInput.value}\n${text}`
}

watch(
  () => [props.entry, session.value?.id ?? null],
  ([nextEntry, nextId], [prevEntry, prevId]) => {
    editingField.value = null
    fieldInput.value = ''
    fieldError.value = ''
    confirmEnterWarn.value = false
    pickerOpen.value = false
    if (queuedText.value && (nextEntry !== prevEntry || nextId !== prevId)) {
      restoreQueueToInput()
    }
    if (!nextId && props.active) void nextTick(() => composerEl.value?.focus())
  },
)

watch(
  () => session.value?.revision,
  () => {
    editingField.value = null
    fieldInput.value = ''
    fieldError.value = ''
    confirmEnterWarn.value = false
  },
)

watch(
  () => [session.value?.id ?? null, session.value?.state ?? null] as const,
  ([id, nextState], [_prevId, prevState]) => {
    if (!queuedText.value || !queuedSessionId.value) return
    if (id !== queuedSessionId.value) {
      restoreQueueToInput()
      return
    }
    if (prevState === 'running' && nextState && nextState !== 'running') {
      if (nextState === 'reported' && session.value?.report) {
        const text = queuedText.value
        queuedText.value = ''
        queuedSessionId.value = null
        void dispatchSend(text)
      } else {
        restoreQueueToInput()
        void nextTick(() => composerEl.value?.focus())
      }
    }
  },
)

watch(
  () => [displayedMessages.value.length, sending.value],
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

function fillExample(text: string): void {
  composerInput.value = text
  void nextTick(() => composerEl.value?.focus())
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
  if (confirmDisabled.value || isBlocked.value) return
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const res = await props.agent.confirmRun(hasGaps.value, props.runOverride ?? undefined)
  if (res?.state === 'running') {
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleConfirmExistingOnlyRun(): Promise<void> {
  if (confirmDisabled.value || isBlocked.value) return
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const res = await props.agent.confirmRun(true, props.runOverride ?? undefined)
  if (res?.state === 'running') {
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleConfirmPaidRun(): Promise<void> {
  const plan = activePlan.value
  if (confirmDisabled.value || !plan || plan.services.length === 0) return
  confirmEnterWarn.value = false
  pickerOpen.value = false
  const consent: ResearchConfirmConsent = {
    planId: plan.planId,
    services: plan.services.map((s) => ({
      providerId: s.providerId,
      plannedCalls: s.plannedCalls,
    })),
  }
  const res = await props.agent.confirmRun(false, props.runOverride ?? undefined, consent)
  if (res?.state === 'running') {
    emit('clear-run-override')
    emit('run-started')
  }
}

async function handleRecalculatePlan(): Promise<void> {
  if (confirmDisabled.value) return
  confirmEnterWarn.value = false
  await props.agent.editDraft({})
}

async function dispatchSend(text: string): Promise<boolean> {
  const overrideToUse = props.runOverride ?? undefined
  const res = await props.agent.sendMessage(text, overrideToUse)
  if (res) {
    if (overrideToUse) emit('clear-run-override')
    if (res.state === 'running') emit('run-started')
    return true
  }
  return false
}

async function handleSendOrQueue(): Promise<void> {
  if (!canSendOrQueue.value) return
  const text = composerInput.value.trim()
  pickerOpen.value = false
  if (isRunning.value) {
    if (!session.value || queuedText.value) return
    queuedText.value = text
    queuedSessionId.value = session.value.id
    composerInput.value = ''
    return
  }
  const ok = await dispatchSend(text)
  if (ok) composerInput.value = ''
}

function withdrawQueued(): void {
  restoreQueueToInput()
  void nextTick(() => composerEl.value?.focus())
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

      <!-- 1. Empty State (UK Starters Only) -->
      <div v-if="showEmptyState" class="empty-hero">
        <h3>{{ pageTitle }}</h3>
        <p>
          {{
            isCategory
              ? '输入英国站类目方向，先在对话内核对调研范围与已有数据覆盖情况，生成后点击产出卡在右侧审阅报告。'
              : '输入英国站目标产品，先在对话内核对规格、排除项与已有数据覆盖情况，生成后点击产出卡在右侧审阅报告。'
          }}
        </p>
        <div class="starter-list">
          <button
            v-for="(ex, idx) in EXAMPLE_PROMPTS"
            :key="idx"
            type="button"
            class="starter-row"
            @click="fillExample(ex.text)"
          >
            <span>{{ ex.text }}</span>
            <span class="rp-starter-cue">填入 →</span>
          </button>
        </div>
      </div>

      <!-- 2. Transcript Messages -->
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

        <div class="cf-sec">
          <div class="cf-hd">
            <span>下一步</span>
            <span class="set-sub">回车键和空格键不会确认，需手动点击</span>
          </div>
          <div v-if="confirmEnterWarn" class="inline-banner" role="status">
            <span>为防误触，回车键和空格键不会确认生成，请直接点击下方按钮确认。</span>
          </div>

          <div v-if="hasPlan" class="rp-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="confirmDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmPaidRun"
            >
              确认并查询（预计 {{ planTotalCalls }} 次）
            </button>
            <button
              v-if="hasUsableSnapshot"
              type="button"
              class="btn"
              :disabled="confirmDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmExistingOnlyRun"
            >
              仅用已有数据生成报告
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

      <!-- 5. Sending / Running Status -->
      <div v-if="sending" class="turn-bot" role="status" aria-live="polite">
        <div class="rp-run-bar">
          <span class="rp-run-label">
            <span class="dot dot-live" aria-hidden="true"></span>
            <span>正在理解你的需求…</span>
          </span>
          <button type="button" class="btn btn-danger btn-sm" :disabled="stopping" @click="agent.stopRun">
            {{ stopping ? '正在停止…' : '停止' }}
          </button>
        </div>
      </div>

      <div v-if="session?.state === 'running'" class="turn-bot" role="status" aria-live="polite">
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

        <div class="rp-run-bar">
          <span class="rp-run-label">
            <span class="dot dot-live" aria-hidden="true"></span>
            <span>正在生成调研报告…</span>
          </span>
          <div class="ctl-grp">
            <button
              v-if="agent.streamDisconnected.value"
              type="button"
              class="btn btn-sm"
              @click="agent.reconnectStream"
            >
              重新连接
            </button>
            <button type="button" class="btn btn-danger btn-sm" :disabled="stopping" @click="agent.stopRun">
              {{ stopping ? '正在停止…' : '停止生成' }}
            </button>
          </div>
        </div>
      </div>

      <!-- 6. Terminal Banners & Run Provenance -->
      <div v-if="session?.state === 'blocked'" class="inline-banner" role="status">
        <span>
          {{ session.error?.message || '当前范围暂无可用已有数据，无法生成报告，请在上方修改调研范围后再试。' }}
        </span>
      </div>
      <div v-if="session?.state === 'stopped'" class="inline-banner is-info" role="status">
        <span>已停止本次调研，已保留当前范围，你可以修改范围或点击「重新生成报告」。</span>
      </div>
      <div v-if="session?.state === 'interrupted'" class="inline-banner" role="status">
        <span>调研过程中断，已保留当前范围，你可以修改范围或点击「重新生成报告」。</span>
      </div>
      <div v-if="session?.state === 'failed'" class="inline-banner is-err" role="alert">
        <span>{{ session.error?.message || '本次调研执行失败，你可以修改范围或点击「重新生成报告」。' }}</span>
      </div>

      <details v-if="session && hasRunOutcome" class="steps-line">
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

      <!-- 7. Report Result Card -->
      <div v-if="hasReport && session?.report" class="turn-bot">
        <div v-if="confirmationVoid" class="inline-banner" role="status">
          <span>调研范围已修改，下方报告对应修改前的范围，如需最新结果请重新确认生成。</span>
        </div>
        <button
          type="button"
          class="result-card"
          :class="{ 'is-open': reportOpen }"
          :aria-expanded="reportOpen ? 'true' : 'false'"
          @click="emit('toggle-report')"
        >
          <span class="result-card-main">
            <span class="result-card-title">{{ session.report.title || '调研报告' }}</span>
            <span class="result-card-sub">
              观测时间：{{ formatLocalDateTime(session.report.observedAt) }} · 含一页纸与完整报告
            </span>
          </span>
          <span class="tag tag-brand">
            {{ reportOpen ? '右侧已打开 · 点击收起' : '点击在右侧打开 →' }}
          </span>
        </button>
      </div>
    </div>
  </div>

  <!-- 8. Composer + Queued Follow-Up Strip + RunConfigPicker -->
  <div class="composer-wrap">
    <div v-if="agent.actionError.value" class="inline-banner is-err rp-composer-err" role="alert">
      <span>{{ agent.actionError.value }}</span>
    </div>

    <div v-if="queuedText" class="queue-strip" role="status">
      <span class="rp-queue-text">排队待发（报告完成后自动发送）：{{ queuedText }}</span>
      <button type="button" class="btn btn-ghost btn-sm" @click="withdrawQueued">撤回</button>
    </div>

    <div class="composer-inner">
      <textarea
        ref="composerEl"
        v-model="composerInput"
        class="composer-ta"
        rows="2"
        :placeholder="
          isRunning
            ? queuedText
              ? '已排队 1 条消息，等待当前报告完成…'
              : '运行中可输入 1 条排队消息，报告完成后自动发送…'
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
            v-if="isRunning || sending"
            type="button"
            class="btn btn-danger"
            :disabled="stopping"
            @click="agent.stopRun"
          >
            {{ stopping ? '停止中…' : '停止' }}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!canSendOrQueue"
            @click="handleSendOrQueue"
          >
            {{ isRunning ? '排队发送' : sending ? '发送中…' : '发送' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rp-starter-cue { color: var(--yfn-brand-700); font-size: var(--yfn-fs-base); flex: none; }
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
.rp-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.rp-run-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
}
.rp-run-label { display: inline-flex; align-items: center; gap: 6px; font-size: var(--yfn-fs-base); }
.rp-live-delta { margin: 0; white-space: pre-wrap; color: var(--yfn-text-body); }
.rp-composer-err { max-width: 720px; margin: 0 auto 8px; }
.rp-queue-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
