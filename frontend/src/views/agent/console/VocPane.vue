<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ConsoleStatusCard from './ConsoleStatusCard.vue'
import ConsoleSteps from './ConsoleSteps.vue'
import RunConfigPicker from './RunConfigPicker.vue'
import { buildVocStatusCard } from './consoleSpaces'
import {
  canPerformSessionAction,
  formatReconnectNotice,
  formatVocPartialNotice,
  hasPartialCompletion,
  type ActionSnapshot,
} from './consoleSteps'
import {
  THINKING_LABELS,
  type ConsoleModel,
  type EffectiveRun,
  type RunOverride,
} from './useAgentConsole'
import {
  registerVocContinueHandler,
  type MarketCoverage,
  type Session,
  type Variant,
  type VocState,
  type useVocAgent,
} from '../voc/useVocAgent'

type VocAgentHandle = ReturnType<typeof useVocAgent>

const props = withDefaults(
  defineProps<{
    agent: VocAgentHandle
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

const MARKET_OPTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'DE', label: 'DE（德国）' },
  { code: 'FR', label: 'FR（法国）' },
  { code: 'IT', label: 'IT（意大利）' },
  { code: 'ES', label: 'ES（西班牙）' },
  { code: 'NL', label: 'NL（荷兰）' },
  { code: 'BE', label: 'BE（比利时）' },
  { code: 'SE', label: 'SE（瑞典）' },
  { code: 'PL', label: 'PL（波兰）' },
  { code: 'IE', label: 'IE（爱尔兰）' },
  { code: 'UK', label: 'UK（英国）' },
  { code: 'US', label: 'US（美国）' },
  { code: 'CA', label: 'CA（加拿大）' },
  { code: 'JP', label: 'JP（日本）' },
  { code: 'AU', label: 'AU（澳大利亚）' },
]

const STATE_LABELS: Record<VocState, string> = {
  clarifying: '待选变体',
  draft: '待确认',
  queued: '排队中',
  running: '分析中',
  reported: '已出报告',
  blocked: '无可用文字',
  stopped: '已停止',
  interrupted: '已中断',
  failed: '分析失败',
}

function formatYmd(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function defaultTrailingYear(): { from: string; to: string } {
  const to = new Date()
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000)
  return { from: formatYmd(from), to: formatYmd(to) }
}

const initRange = defaultTrailingYear()
const formInput = ref('')
const formMarket = ref('DE')
const formFrom = ref(initRange.from)
const formTo = ref(initRange.to)
const useDefaultYear = ref(true)
const editingRange = ref(false)
const selectedVariantSku = ref('')
const pickerOpen = ref(false)
const confirmEnterWarn = ref(false)
const confirmAction = ref<'continue' | 'partial' | null>(null)
const skuInputEl = ref<HTMLInputElement | null>(null)
const pickerWrapEl = ref<HTMLElement | null>(null)

const session = computed(() => props.agent.currentSession.value)
const sessionLoading = computed(() => props.agent.sessionLoading.value)
const pending = computed(() => props.agent.pending.value)
const editing = computed(() => props.agent.editing.value)
const confirming = computed(() => props.agent.confirming.value)
const stopping = computed(() => props.agent.stopping.value)
const isRunning = computed(() => props.agent.isRunning.value)
const isQueued = computed(() => props.agent.isQueued.value)
const isLive = computed(() => isRunning.value || isQueued.value)
const actionDisabled = computed(() => pending.value || isLive.value || sessionLoading.value)
const stopDisabled = computed(() => stopping.value || sessionLoading.value)
const currentActionSnapshot = computed<ActionSnapshot | null>(() => {
  const s = session.value
  return s ? { sessionId: s.id, revision: s.revision } : null
})
const hasSteps = computed(() => (session.value?.steps.length ?? 0) > 0)
const isPartialReport = computed(() =>
  hasPartialCompletion(session.value?.state, {
    failedItems: session.value?.progress?.failed ?? 0,
    steps: session.value?.steps ?? [],
    partial: session.value?.partial ?? null,
  }),
)
const reconnectNotice = computed(() =>
  formatReconnectNotice({
    attempt: props.agent.streamReconnectAttempt.value,
    recovered: props.agent.streamRecovered.value,
    disconnected: props.agent.streamDisconnected.value,
  }),
)

const isProductNotFound = computed(() => {
  const s = session.value
  if (!s) return false
  return (
    (s.state === 'blocked' && s.variants.length === 0 && s.scope === null) ||
    (s.state === 'clarifying' && s.variants.length === 0)
  )
})
const isVariantChoice = computed(
  () => session.value?.state === 'clarifying' && session.value.variants.length > 0,
)
const showRangeForm = computed(() => Boolean(session.value) && (editingRange.value || isProductNotFound.value))
const isShortState = computed(() => {
  const st = session.value?.state
  if (isProductNotFound.value) return false
  return st === 'blocked' || st === 'stopped' || st === 'interrupted' || st === 'failed'
})

const selectedCoverage = computed<MarketCoverage | null>(() => {
  const cov = session.value?.coverage
  if (!cov || !cov.markets.length) return null
  return cov.markets[0] ?? null
})
const europeCoverage = computed<MarketCoverage | null>(() => session.value?.coverage?.europe ?? null)
const selectedTextTotal = computed(() => {
  const m = selectedCoverage.value
  return m ? m.reviewTexts + m.returnComments : 0
})
const europeTextTotal = computed(() => {
  const e = europeCoverage.value
  return e ? e.reviewTexts + e.returnComments : 0
})
const progressPercent = computed(() => {
  const p = session.value?.progress
  if (!p || p.total <= 0) return 0
  return Math.min(100, Math.round((p.done / p.total) * 100))
})

const runSummaryText = computed(() => {
  const r = session.value?.run
  if (!r) return '未记录'
  const base = `${r.channel} / ${r.model}`
  return r.thinking ? `${base} · 思考:${THINKING_LABELS[r.thinking]}` : `${base} · 无思考档`
})

const vocStatusCard = computed(() => {
  const s = session.value
  if (!s) return null
  const label = s.scope?.sku ? `单 ASIN VOC（${s.scope.sku} · ${s.scope.market}）` : '单 ASIN VOC'
  return buildVocStatusCard({
    title: label,
    state: s.state,
    hasReport: Boolean(s.report),
    queuePosition: s.queuePosition ?? null,
    done: s.progress?.done ?? 0,
    total: s.progress?.total ?? 0,
    partial: isPartialReport.value,
  })
})

function formatKnownUnits(returned: number | null, ordered: number | null): string {
  if (returned === null || ordered === null) return ''
  return `${returned}/${ordered} 件`
}

function formatReturnRateText(cov: MarketCoverage | null): string {
  if (!cov) return '未知'
  const c = cov.cohort
  const units = formatKnownUnits(c.returnedUnits, c.orderedUnits)
  if (c.suppressed === 'matchRate') {
    const reason = cov.matchRate === null ? '匹配率未知' : '匹配率低于 98%'
    return units ? `${reason}（${units}）` : reason
  }
  if (c.suppressed === 'orderedUnits') {
    return units ? `下单不足 100 件（${units}）` : '下单不足 100 件'
  }
  if (c.returnRate === null || c.orderedUnits === null || c.orderedUnits <= 0) {
    return units ? `未知（${units}）` : '未知'
  }
  return units ? `${(c.returnRate * 100).toFixed(1)}%（${units}）` : `${(c.returnRate * 100).toFixed(1)}%`
}

function formatTextBreakdown(cov: MarketCoverage | null): string {
  if (!cov) return '暂无可用文字'
  const total = cov.reviewTexts + cov.returnComments
  const base = `评论 ${cov.reviewTexts} 条 + 退货留言 ${cov.returnComments} 条`
  if (total < 30) return `${base}（不足 30 条，仅报条数）`
  const revPct = ((cov.reviewTexts / total) * 100).toFixed(1)
  const comPct = ((cov.returnComments / total) * 100).toFixed(1)
  return `评论 ${cov.reviewTexts} 条（${revPct}%）+ 退货留言 ${cov.returnComments} 条（${comPct}%）`
}

function formatMatchRate(cov: MarketCoverage | null): string {
  if (!cov || cov.matchRate === null) return '匹配率未知'
  const units = formatKnownUnits(cov.matchedUnits, cov.returnedUnits)
  return units ? `${(cov.matchRate * 100).toFixed(1)}%（${units}）` : `${(cov.matchRate * 100).toFixed(1)}%`
}

function stateTagClass(state: VocState): string {
  if (state === 'reported' || state === 'running') return 'tag-brand'
  if (state === 'failed') return 'tag-danger'
  if (state === 'draft' || state === 'queued' || state === 'clarifying' || state === 'blocked' || state === 'interrupted') return 'tag-warn'
  return ''
}

function syncFormFromSession(): void {
  const s = session.value
  if (!s) return
  formInput.value = s.scope?.sku || s.request.input || ''
  formMarket.value = s.scope?.market || s.request.market || 'DE'
  const range = defaultTrailingYear()
  formFrom.value = s.scope?.from || s.request.from || range.from
  formTo.value = s.scope?.to || s.request.to || range.to
  useDefaultYear.value = !s.request.from && !s.request.to
}

watch(session, (next) => {
  confirmEnterWarn.value = false
  pickerOpen.value = false
  if (!next) {
    editingRange.value = false
    selectedVariantSku.value = ''
    const range = defaultTrailingYear()
    formInput.value = ''
    formMarket.value = 'DE'
    formFrom.value = range.from
    formTo.value = range.to
    useDefaultYear.value = true
    return
  }
  syncFormFromSession()
  if (next.state === 'clarifying' && next.variants.length > 0) {
    selectedVariantSku.value = next.variants[0]?.sku ?? ''
  }
})

function onDocumentClick(e: MouseEvent): void {
  if (!props.active || !pickerOpen.value) return
  const target = e.target as Node | null
  if (pickerWrapEl.value && target && !pickerWrapEl.value.contains(target)) {
    pickerOpen.value = false
  }
}

function onDocumentKeydown(e: KeyboardEvent): void {
  if (!props.active) return
  if (e.key === 'Escape' && pickerOpen.value) {
    pickerOpen.value = false
    e.preventDefault()
    e.stopPropagation()
    void nextTick(() => {
      const trigger = pickerWrapEl.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      trigger?.focus()
    })
  }
}

let releaseContinueHandler: (() => void) | null = null

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  releaseContinueHandler = registerVocContinueHandler(() => handleConfirmRun())
})

onBeforeUnmount(() => {
  releaseContinueHandler?.()
  releaseContinueHandler = null
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})

function applyDefaultYear(): void {
  const range = defaultTrailingYear()
  formFrom.value = range.from
  formTo.value = range.to
  useDefaultYear.value = true
}

function startEditRange(): void {
  syncFormFromSession()
  editingRange.value = true
  void nextTick(() => skuInputEl.value?.focus())
}

async function handleSubmitForm(): Promise<void> {
  const trimmed = formInput.value.trim()
  if (!trimmed || pending.value || !session.value) return
  const payload = {
    input: trimmed,
    market: formMarket.value,
    from: useDefaultYear.value ? null : formFrom.value || null,
    to: useDefaultYear.value ? null : formTo.value || null,
  }
  const res = await props.agent.editSession(payload)
  if (res) editingRange.value = false
}

async function handleConfirmVariant(): Promise<void> {
  const sess = session.value
  const sku = selectedVariantSku.value.trim()
  if (!sess || !sku || pending.value) return
  await props.agent.editSession({
    input: sku,
    market: sess.request.market || formMarket.value,
    from: sess.request.from ?? null,
    to: sess.request.to ?? null,
  })
}

function pickVariant(v: Variant): void {
  selectedVariantSku.value = v.sku
}

function onConfirmEnterBlocked(): void {
  confirmEnterWarn.value = true
}

async function handleConfirmRun(): Promise<Session | null> {
  const expected = currentActionSnapshot.value
  if (
    actionDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return null
  }
  confirmEnterWarn.value = false
  pickerOpen.value = false
  confirmAction.value = 'continue'
  try {
    const res = await props.agent.confirmRun(props.runOverride ?? undefined, {
      expected: expected ?? undefined,
    })
    if (res?.state === 'running' || res?.state === 'queued') {
      emit('clear-run-override')
      emit('run-started')
    }
    return res
  } finally {
    if (confirmAction.value === 'continue') confirmAction.value = null
  }
}

async function handleConfirmPartialReport(): Promise<Session | null> {
  const expected = currentActionSnapshot.value
  if (
    actionDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return null
  }
  confirmEnterWarn.value = false
  pickerOpen.value = false
  confirmAction.value = 'partial'
  try {
    const res = await props.agent.confirmRun(props.runOverride ?? undefined, {
      useExistingOnly: true,
      expected: expected ?? undefined,
    })
    if (res?.state === 'running' || res?.state === 'queued') {
      emit('clear-run-override')
      emit('run-started')
    }
    return res
  } finally {
    if (confirmAction.value === 'partial') confirmAction.value = null
  }
}

function handleStopRun(): void {
  const expected = currentActionSnapshot.value
  if (
    stopDisabled.value ||
    !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentActionSnapshot.value, expected })
  ) {
    return
  }
  void props.agent.stopRun(expected ?? undefined)
}
</script>

<template>
  <div class="conv-scroll">
    <div class="conv-stream">
      <div v-if="agent.sessionLoading.value" class="inline-banner is-info" role="status">
        <span>正在加载分析记录…</span>
      </div>
      <div v-if="agent.sessionError.value" class="inline-banner is-err" role="alert">
        <span>{{ agent.sessionError.value }}</span>
      </div>
      <div v-if="agent.actionError.value" class="inline-banner is-err" role="alert">
        <span>{{ agent.actionError.value }}</span>
      </div>
      <div
        v-if="reconnectNotice.visible && (isLive || agent.streamDisconnected.value)"
        class="inline-banner"
        :class="reconnectNotice.recovered ? 'is-info' : ''"
        role="status"
        aria-live="polite"
      >
        <div class="voc-cta-row">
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

      <!-- 1. Range Edit / Product Not Found Form -->
      <template v-if="!agent.sessionLoading.value && showRangeForm">
        <section class="confirm-sheet" aria-label="修改 VOC 分析产品与范围">
          <div class="cf-sec">
            <div class="cf-hd">
              <span>{{ editingRange ? '修改分析范围' : '重新核对产品与范围' }}</span>
              <span class="tag tag-brand">自家库只读</span>
            </div>
            <p class="voc-sub-note">
              输入自家 ASIN 或 SKU 与站点，先核对库内可用评论与退货留言条数，确认后再逐条分析。
            </p>
            <div v-if="isProductNotFound && session" class="inline-banner" role="status">
              <span>
                没找到这款产品（{{ session.request.input }} · {{ session.request.market }}），请核对 ASIN 或 SKU 以及所选站点后重新查询。
              </span>
            </div>
          </div>

          <form class="cf-sec voc-form" @submit.prevent="handleSubmitForm">
            <div class="voc-form-grid">
              <div class="voc-field">
                <label for="ac-voc-sku">ASIN 或 SKU</label>
                <input
                  id="ac-voc-sku"
                  ref="skuInputEl"
                  v-model="formInput"
                  type="text"
                  class="field-select"
                  placeholder="输入 ASIN 或 SKU"
                  :disabled="pending"
                  required
                />
                <span class="set-sub">一个 ASIN 对应多个 SKU 时，会先让你选一款。</span>
              </div>
              <div class="voc-field">
                <label for="ac-voc-market">所选站点</label>
                <select id="ac-voc-market" v-model="formMarket" class="field-select" :disabled="pending">
                  <option v-for="m in MARKET_OPTIONS" :key="m.code" :value="m.code">{{ m.label }}</option>
                </select>
                <span class="set-sub">欧洲站点会自动并排补充泛欧其他同款站点，单独列示不混算。</span>
              </div>
            </div>

            <div class="voc-field">
              <label>时间范围</label>
              <div class="pill-wrap">
                <button
                  type="button"
                  class="edit-pill"
                  :class="{ 'is-on': useDefaultYear }"
                  :disabled="pending"
                  @click="applyDefaultYear"
                >
                  近一年（默认）
                </button>
                <span class="set-sub">或自行调整起止日期：</span>
              </div>
              <div class="voc-form-grid">
                <div class="voc-field">
                  <label for="ac-voc-from">开始日期</label>
                  <input
                    id="ac-voc-from"
                    v-model="formFrom"
                    type="date"
                    class="field-select"
                    :disabled="pending"
                    @input="useDefaultYear = false"
                  />
                </div>
                <div class="voc-field">
                  <label for="ac-voc-to">结束日期</label>
                  <input
                    id="ac-voc-to"
                    v-model="formTo"
                    type="date"
                    class="field-select"
                    :disabled="pending"
                    @input="useDefaultYear = false"
                  />
                </div>
              </div>
            </div>

            <div class="voc-cta-row">
              <span class="set-sub">先核对可用评论、退货留言条数与复用情况，不会发起外部付费调用。</span>
              <div class="ctl-grp">
                <button
                  v-if="editingRange"
                  type="button"
                  class="btn"
                  :disabled="pending"
                  @click="editingRange = false"
                >
                  取消修改
                </button>
                <button type="submit" class="btn btn-primary" :disabled="pending || formInput.trim() === ''">
                  {{ editing ? '查询中…' : '查询可用数据' }}
                </button>
              </div>
            </div>
          </form>
        </section>
      </template>

      <!-- 2. Variant Choice -->
      <section
        v-else-if="!agent.sessionLoading.value && session && isVariantChoice"
        class="confirm-sheet"
        aria-label="选择具体变体"
      >
        <div class="cf-sec">
          <div class="cf-hd">
            <span>找到多个变体，请选择其中 1 款分析</span>
            <span class="tag tag-warn">待选变体</span>
          </div>
          <p class="voc-sub-note">
            输入 <span class="mono">{{ session.request.input }}</span>（站点 {{ session.request.market }}）匹配到
            {{ session.variants.length }} 个变体。不同变体绝不合并，请点选具体一款：
          </p>
          <div class="choice-stack">
            <button
              v-for="v in session.variants"
              :key="`${v.asin}-${v.sku}`"
              type="button"
              class="choice-card"
              :class="{ 'is-on': selectedVariantSku === v.sku }"
              :disabled="pending"
              @click="pickVariant(v)"
            >
              <div class="voc-cta-row">
                <strong>{{ v.title || v.sku }}</strong>
                <span class="tag" :class="{ 'tag-brand': selectedVariantSku === v.sku }">
                  {{ selectedVariantSku === v.sku ? '已选中' : '点选' }}
                </span>
              </div>
              <div class="pill-wrap set-sub">
                <span>ASIN：<strong class="mono">{{ v.asin }}</strong></span>
                <span>SKU：<strong class="mono">{{ v.sku }}</strong></span>
                <span v-if="v.parentAsin">父 ASIN：<span class="mono">{{ v.parentAsin }}</span></span>
              </div>
            </button>
          </div>
        </div>
        <div class="cf-sec voc-cta-row">
          <span class="set-sub">一次仅分析 1 个具体变体（单个 ASIN + SKU）。</span>
          <div class="ctl-grp">
            <button type="button" class="btn" :disabled="pending" @click="startEditRange">返回重填</button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="pending || !selectedVariantSku"
              @click="handleConfirmVariant"
            >
              {{ editing ? '核对中…' : '确认此变体并核对数据' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 3. Confirm Card -->
      <section
        v-else-if="!agent.sessionLoading.value && session && session.state === 'draft'"
        class="confirm-sheet"
        aria-label="确认分析范围与可用数据"
      >
        <div class="cf-sec">
          <div class="cf-hd">
            <span>分析范围</span>
            <span class="tag tag-warn">待确认</span>
          </div>
          <div v-if="session.scope" class="pill-wrap">
            <span class="edit-pill is-on">{{ session.scope.title || session.scope.sku }}</span>
            <span class="edit-pill mono">ASIN：{{ session.scope.asin || '未知' }}</span>
            <span class="edit-pill mono">SKU：{{ session.scope.sku || '未知' }}</span>
            <span class="edit-pill is-on">所选站点：{{ session.scope.market || '未知' }}</span>
            <span v-if="session.scope.otherMarkets.length > 0" class="edit-pill">
              泛欧补充：{{ session.scope.otherMarkets.join('、') }}（共 {{ session.scope.otherMarkets.length }} 站）
            </span>
            <span v-else class="edit-pill">无其他泛欧同款站点</span>
            <span class="edit-pill mono">{{ session.scope.from || '未知' }} ~ {{ session.scope.to || '未知' }}</span>
            <button type="button" class="btn btn-sm" :disabled="pending" @click="startEditRange">修改范围</button>
          </div>
        </div>

        <div class="cf-sec">
          <div class="cf-hd"><span>可用文字与复用情况</span></div>
          <div class="voc-metrics">
            <div class="voc-metric">
              <span class="set-sub">所选站点 {{ session.scope?.market || '未知' }} 可用文字</span>
              <strong class="num">{{ selectedTextTotal }} 条</strong>
              <span class="set-sub">{{ formatTextBreakdown(selectedCoverage) }}</span>
            </div>
            <div class="voc-metric">
              <span class="set-sub">泛欧同款合计</span>
              <strong class="num">{{ europeCoverage ? `${europeTextTotal} 条` : '不适用' }}</strong>
              <span class="set-sub">
                {{ europeCoverage ? formatTextBreakdown(europeCoverage) : '无泛欧其他同款站点补充' }}
              </span>
            </div>
            <div class="voc-metric">
              <span class="set-sub">分析复用情况</span>
              <strong class="num">
                已分析 {{ session.textStatus?.complete ?? 0 }} 条 / 新增 {{ session.textStatus?.new ?? 0 }} 条
              </strong>
              <span class="set-sub">正文未变的已分析记录直接复用</span>
            </div>
          </div>
          <div v-if="selectedCoverage" class="inline-banner is-info" role="status">
            <span>
              所选站点 {{ selectedCoverage.market }} 满 {{ selectedCoverage.cohort.matureDays }} 天退货率：
              <strong>{{ formatReturnRateText(selectedCoverage) }}</strong>；退货-订单匹配：{{ formatMatchRate(selectedCoverage) }}。
              <template v-if="europeCoverage">
                泛欧合计满 {{ europeCoverage.cohort.matureDays }} 天退货率：
                <strong>{{ formatReturnRateText(europeCoverage) }}</strong>。
              </template>
            </span>
          </div>
        </div>

        <div class="cf-sec">
          <div class="cf-hd">
            <span>下一步</span>
            <span class="set-sub">仅读自家库，不会发起付费数据调用 · 回车键和空格键不会确认</span>
          </div>
          <div v-if="confirmEnterWarn" class="inline-banner" role="status">
            <span>为防误触，回车键和空格键不会确认开始分析，请直接点击下方按钮确认。</span>
          </div>
          <div class="voc-cta-row">
            <div ref="pickerWrapEl">
              <RunConfigPicker
                :models="models"
                :effective="effectiveRun"
                :override="runOverride"
                :open="pickerOpen"
                :disabled="pending || isRunning"
                @update:open="pickerOpen = $event"
                @update:override="emit('update:run-override', $event)"
                @clear-override="emit('clear-run-override')"
                @go-settings="pickerOpen = false; emit('go-settings', $event)"
              />
            </div>
            <div class="ctl-grp">
              <button type="button" class="btn" :disabled="pending" @click="startEditRange">返回修改</button>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="actionDisabled"
                @keydown.enter.prevent.stop="onConfirmEnterBlocked"
                @keydown.space.prevent.stop="onConfirmEnterBlocked"
                @keyup.space.prevent.stop
                @click="handleConfirmRun"
              >
                {{ confirming ? '正在启动…' : '确认并开始分析' }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 3.5 Queued -->
      <section
        v-else-if="!agent.sessionLoading.value && session && session.state === 'queued'"
        class="inline-banner"
        role="status"
        aria-live="polite"
      >
        <strong>当前同时运行已满，已进入排队</strong>
        <span>
          本次分析排在第 <strong class="num">{{ session.queuePosition ?? '未知' }}</strong> 位，前序任务结束后会自动开始，无需重复提交。
        </span>
        <div class="ctl-grp">
          <button type="button" class="btn btn-sm" :disabled="stopDisabled" @click="handleStopRun">
            {{ stopping ? '正在取消…' : '取消排队' }}
          </button>
        </div>
      </section>

      <!-- 4. Running -->
      <section
        v-else-if="!agent.sessionLoading.value && session && session.state === 'running'"
        class="confirm-sheet"
        role="status"
        aria-live="polite"
      >
        <div class="cf-sec">
          <div class="voc-cta-row">
            <div>
              <strong class="voc-run-title">
                <span class="dot dot-live" aria-hidden="true"></span>
                <span>正在逐条分析评论与退货留言…</span>
              </strong>
              <div v-if="session.scope" class="set-sub">
                {{ session.scope.title || session.scope.sku }} ·
                <span class="mono">{{ session.scope.sku }}</span> · {{ session.scope.market }}
              </div>
            </div>
            <div class="ctl-grp">
              <button
                v-if="agent.streamDisconnected.value"
                type="button"
                class="btn btn-sm"
                @click="agent.reconnectStream"
              >
                重新连接
              </button>
              <button type="button" class="btn btn-danger-outline" :disabled="stopDisabled" @click="handleStopRun">
                {{ stopping ? '正在停止…' : '停止分析' }}
              </button>
            </div>
          </div>
          <ConsoleSteps
            v-if="hasSteps"
            :steps="session.steps"
            :session-state="session.state"
          />
          <template v-else>
            <div
              class="voc-prog-track"
              role="progressbar"
              :aria-valuenow="session.progress?.done ?? 0"
              aria-valuemin="0"
              :aria-valuemax="session.progress?.total ?? 0"
            >
              <div class="voc-prog-fill" :style="{ width: `${progressPercent}%` }"></div>
            </div>
            <div class="voc-metrics">
              <div class="voc-metric">
                <span class="set-sub">已完成</span>
                <strong class="num">{{ session.progress?.done ?? 0 }} 条</strong>
              </div>
              <div class="voc-metric">
                <span class="set-sub">待处理总计</span>
                <strong class="num">{{ session.progress?.total ?? 0 }} 条</strong>
              </div>
              <div class="voc-metric">
                <span class="set-sub">未能分析</span>
                <strong class="num">{{ session.progress?.failed ?? 0 }} 条</strong>
              </div>
            </div>
          </template>
          <div v-if="session.progress && session.progress.failed > 0" class="inline-banner" role="status">
            <span>其中 {{ session.progress.failed }} 条文字未能完成分析，其余条目仍在继续处理。</span>
          </div>
        </div>
      </section>

      <!-- 5. Reported -->
      <template v-else-if="!agent.sessionLoading.value && session && session.state === 'reported'">
        <div
          v-if="isPartialReport || session.error?.code === 'adviceFailed'"
          class="inline-banner"
          role="status"
        >
          <span v-if="session.partial" class="num">
            {{ formatVocPartialNotice(session.partial) }}
          </span>
          <span v-else-if="session.progress && session.progress.failed > 0">
            本次分析共有 {{ session.progress.failed }} 条文字未能完成分析，未完成部分在报告中视为“未知”，当前报告基于已完成条目统计。
          </span>
          <span v-else-if="isPartialReport">
            报告部分完成：有步骤未完成或已跳过，相关部分在报告中视为“未知”。
          </span>
          <span v-if="session.error?.code === 'adviceFailed'">
            改进建议没有生成，报告数字不受影响。
          </span>
          <div v-if="confirmEnterWarn" class="set-sub">
            为防误触，回车键和空格键不会触发重试，请直接点击按钮。
          </div>
          <div class="voc-cta-row">
            <div ref="pickerWrapEl">
              <RunConfigPicker
                :models="models"
                :effective="effectiveRun"
                :override="runOverride"
                :open="pickerOpen"
                :disabled="pending || isLive"
                @update:open="pickerOpen = $event"
                @update:override="emit('update:run-override', $event)"
                @clear-override="emit('clear-run-override')"
                @go-settings="pickerOpen = false; emit('go-settings', $event)"
              />
            </div>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="actionDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmRun"
            >
              <template v-if="session.partial">
                {{ confirming ? '正在启动…' : '继续分析剩余留言' }}
              </template>
              <template v-else-if="session.progress && session.progress.failed > 0">
                {{ confirming ? '正在重试…' : `重试未完成的 ${session.progress.failed} 条` }}
              </template>
              <template v-else>
                {{ confirming ? '正在重试…' : '重新生成建议' }}
              </template>
            </button>
          </div>
        </div>

        <ConsoleSteps
          v-if="hasSteps"
          :steps="session.steps"
          :session-state="session.state"
        />
        <details v-else class="steps-line">
          <summary>
            <span class="steps-chevron" aria-hidden="true">▸</span>
            <span>已完成分析 · 本次使用：{{ runSummaryText }}</span>
          </summary>
          <div class="steps-detail">
            <div class="step-item">
              <span>进度统计</span>
              <span class="mono">
                已完成 {{ session.progress?.done ?? 0 }} / 总计 {{ session.progress?.total ?? 0 }} / 失败 {{ session.progress?.failed ?? 0 }}
              </span>
            </div>
            <div class="step-item">
              <span>模型与思考档</span>
              <span class="mono">{{ runSummaryText }}</span>
            </div>
          </div>
        </details>

        <ConsoleStatusCard
          v-if="vocStatusCard"
          :model="vocStatusCard"
          :report-open="reportOpen"
          open-button-text="打开报告 →"
          @open-report="emit('toggle-report')"
        >
          <div class="ac-status-meta">
            <span>{{ session.scope?.title || session.scope?.sku || session.request.input || 'VOC 分析报告' }}</span>
            <span>
              站点：{{ session.scope?.market || session.request.market || '未知' }} ·
              时间：{{ session.scope?.from || '未知' }} ~ {{ session.scope?.to || '未知' }} · 含一页纸与完整报告
            </span>
          </div>
        </ConsoleStatusCard>

        <div class="ctl-grp">
          <button type="button" class="btn" :disabled="pending" @click="startEditRange">修改范围重新分析</button>
        </div>
      </template>

      <!-- 6. Short States: blocked / stopped / interrupted / failed -->
      <section
        v-else-if="!agent.sessionLoading.value && session && isShortState"
        class="confirm-sheet"
        aria-label="分析状态提示"
      >
        <div class="cf-sec">
          <div class="cf-hd">
            <span>{{ STATE_LABELS[session.state] }}</span>
            <span class="tag" :class="stateTagClass(session.state)">{{ STATE_LABELS[session.state] }}</span>
          </div>
          <div
            class="inline-banner"
            :class="{ 'is-err': session.state === 'failed', 'is-info': session.state === 'stopped' }"
            :role="session.state === 'failed' ? 'alert' : 'status'"
          >
            <span v-if="session.state === 'blocked'">
              {{ session.error?.message || '当前范围暂无可用评论或退货留言，无法生成 VOC 报告。请放宽时间范围或更换站点/产品。' }}
            </span>
            <span v-else-if="session.state === 'stopped'">
              已手动停止本次分析。已完成条目已入库保存，再次开始将直接复用，仅继续分析未完成文字。
            </span>
            <span v-else-if="session.state === 'interrupted'">
              分析服务发生重启，任务已中断。已完成条目已保存不丢，点击继续后仅处理未完成文字。
            </span>
            <span v-else>
              {{ session.error?.message || '本次分析执行失败，已完成条目已保留，可重试未完成项或稍后再试。' }}
            </span>
          </div>
          <div v-if="session.state !== 'blocked' && session.canReportPartial" class="set-sub">
            也可以直接用已分析的部分出报告，但未分析留言不会计入，结论可能不全。
          </div>
          <ConsoleSteps
            v-if="hasSteps"
            :steps="session.steps"
            :session-state="session.state"
          />
          <div v-if="session.progress && session.progress.failed > 0" class="set-sub">
            其中 {{ session.progress.failed }} 条文字未能完成分析（已完成 {{ session.progress.done }} / {{ session.progress.total }}）。
          </div>
          <div class="set-sub">本次使用：<span class="mono">{{ runSummaryText }}</span></div>
          <div v-if="confirmEnterWarn" class="inline-banner" role="status">
            <span>为防误触，回车键和空格键不会确认开始分析，请直接点击按钮。</span>
          </div>
        </div>
        <div class="cf-sec voc-cta-row">
          <div v-if="session.state !== 'blocked'" ref="pickerWrapEl">
            <RunConfigPicker
              :models="models"
              :effective="effectiveRun"
              :override="runOverride"
              :open="pickerOpen"
              :disabled="pending || isLive"
              @update:open="pickerOpen = $event"
              @update:override="emit('update:run-override', $event)"
              @clear-override="emit('clear-run-override')"
              @go-settings="pickerOpen = false; emit('go-settings', $event)"
            />
          </div>
          <div class="ctl-grp">
            <button type="button" class="btn" :disabled="pending" @click="startEditRange">修改范围</button>
            <button
              v-if="session.state !== 'blocked' && session.canReportPartial"
              type="button"
              class="btn"
              :disabled="actionDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmPartialReport"
            >
              {{ confirming && confirmAction === 'partial' ? '正在启动…' : '直接用已分析的部分出报告' }}
            </button>
            <button
              v-if="session.state !== 'blocked'"
              type="button"
              class="btn btn-primary"
              :disabled="actionDisabled"
              @keydown.enter.prevent.stop="onConfirmEnterBlocked"
              @keydown.space.prevent.stop="onConfirmEnterBlocked"
              @keyup.space.prevent.stop
              @click="handleConfirmRun"
            >
              <template v-if="confirming && confirmAction === 'continue'">正在启动…</template>
              <template v-else-if="session.canReportPartial">继续分析剩余留言</template>
              <template v-else>
                {{ session.state === 'stopped' ? '重新开始' : session.state === 'failed' ? '重新尝试分析' : '继续分析未完成项' }}
              </template>
            </button>
          </div>
        </div>
      </section>
      <!-- Persistent Status Card for Active / Queued / Pending States -->
      <ConsoleStatusCard
        v-if="!agent.sessionLoading.value && vocStatusCard && session && session.state !== 'reported'"
        :model="vocStatusCard"
        :report-open="reportOpen"
        open-button-text="打开报告 →"
        @open-report="emit('toggle-report')"
      />
    </div>
  </div>
</template>

<style scoped>
.voc-sub-note { margin: 0; font-size: var(--yfn-fs-base); color: var(--yfn-text-secondary); }
.voc-cta-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.voc-run-title { display: inline-flex; align-items: center; gap: 6px; color: var(--yfn-text-primary); }
</style>
