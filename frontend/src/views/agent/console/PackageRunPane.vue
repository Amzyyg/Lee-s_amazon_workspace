<script lang="ts">
import {
  buildDefaultInputs,
  type PackageInputField,
  type PackageManifest,
  type PackageRun,
  type PackageScalar,
} from './packageTypes'

const SAVED_PARAM_ZH_LABELS: Record<string, string> = {
  shop: '店铺',
  region: '区域',
  weeks: '统计周数',
  periodMode: '统计周期',
  startDate: '开始日期',
  endDate: '结束日期',
  sourceAccount: '来源账号',
  marketId: '站点',
  compare: '对比方式',
  mode: '模式',
  scopeId: '范围编号',
  target: '对象',
  value: '筛选值',
}

export interface SavedRunInputItem {
  id: string
  label: string
  value: PackageScalar
}

export function resolveDraftInputsForManifest(
  fields: readonly PackageInputField[],
  run: Pick<PackageRun, 'packageId' | 'version' | 'inputs'> | null,
  targetPackageId: string,
  targetVersion: number,
): Record<string, PackageScalar | ''> {
  const next = buildDefaultInputs(fields)
  if (!run || !targetPackageId || targetVersion <= 0) return next
  if (run.packageId !== targetPackageId || run.version !== targetVersion) return next
  for (const field of fields) {
    if (!Object.hasOwn(run.inputs, field.id)) continue
    const val = run.inputs[field.id]
    if (field.type === 'boolean') {
      if (typeof val === 'boolean') next[field.id] = val
    } else if (field.type === 'integer') {
      if (typeof val === 'number' && Number.isSafeInteger(val)) next[field.id] = val
    } else if (field.type === 'enum') {
      const matched = (field.options ?? []).find((opt) => opt === val)
      if (matched !== undefined) next[field.id] = matched
    } else if (typeof val === 'string') {
      next[field.id] = val
    }
  }
  return next
}

export function shouldSyncDraftInputs(
  prev: { targetKey: string; runId: string | null } | null,
  next: { targetKey: string; runId: string | null },
): boolean {
  if (!prev) return true
  if (prev.targetKey !== next.targetKey) return true
  if (prev.runId !== next.runId) return true
  return false
}

export function buildSavedRunInputItems(
  run: Pick<PackageRun, 'inputs'> | null,
  runManifest: Pick<PackageManifest, 'inputs'> | null,
): SavedRunInputItem[] {
  if (!run) return []
  const items: SavedRunInputItem[] = []
  const seen = new Set<string>()
  for (const field of runManifest?.inputs ?? []) {
    if (!Object.hasOwn(run.inputs, field.id)) continue
    seen.add(field.id)
    items.push({ id: field.id, label: field.label, value: run.inputs[field.id]! })
  }
  for (const [key, value] of Object.entries(run.inputs)) {
    if (seen.has(key)) continue
    items.push({ id: key, label: SAVED_PARAM_ZH_LABELS[key] ?? key, value })
  }
  return items
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import ConsoleStatusCard from './ConsoleStatusCard.vue'
import PackageReportView from './PackageReportView.vue'
import { buildPackageStatusCard } from './consoleSpaces'
import {
  isTerminalPackageRunState,
  normalizeTypedInputs,
  type PackageRecord,
  type PackageRunState,
  type PackageRunStep,
  type PackageStepState,
  type PackageVersion,
} from './packageTypes'
import type { usePackageConsole } from './usePackageConsole'

type PackageConsoleHandle = ReturnType<typeof usePackageConsole>

const props = withDefaults(
  defineProps<{
    client: PackageConsoleHandle
    mode?: 'run' | 'trial'
    packageRecord?: PackageRecord | null
    versionRecord?: PackageVersion | null
    reportOpen?: boolean
    focusStepId?: string | null
    focusSeq?: number
  }>(),
  {
    mode: 'run',
    packageRecord: null,
    versionRecord: null,
    reportOpen: false,
    focusStepId: null,
    focusSeq: 0,
  },
)

const emit = defineEmits<{
  (e: 'toggle-report'): void
  (e: 'run-started', run: PackageRun): void
  (e: 'trial-done', run: PackageRun): void
}>()

const draftInputs = ref<Record<string, PackageScalar | ''>>({})
const fieldErrors = ref<Record<string, string>>({})
const localError = ref('')
const stepsOpen = ref(true)
const openStepId = ref<string | null>(null)
const highlightedStepId = ref<string | null>(null)
const stepListEl = ref<HTMLElement | null>(null)

const isTrial = computed(() => props.mode === 'trial')

const effectiveVersion = computed<PackageVersion | null>(() => {
  if (props.versionRecord) return props.versionRecord
  const pkg = props.packageRecord
  if (!pkg || pkg.activeVersion === null) return null
  return pkg.versions.find((v) => v.manifest.version === pkg.activeVersion) ?? null
})

const manifest = computed(() => effectiveVersion.value?.manifest ?? null)

const rawActiveRun = computed<PackageRun | null>(() =>
  isTrial.value ? props.client.trialRun.value : props.client.currentRun.value,
)

const activeRun = computed<PackageRun | null>(() => {
  const run = rawActiveRun.value
  if (!run) return null
  if (isTrial.value) {
    if (!props.packageRecord || !effectiveVersion.value) return null
    if (
      run.packageId !== props.packageRecord.id ||
      run.version !== effectiveVersion.value.manifest.version
    ) {
      return null
    }
    return run
  }
  if (props.packageRecord && run.packageId !== props.packageRecord.id) return null
  return run
})

const runLoading = computed(() =>
  isTrial.value ? props.client.trialRunLoading.value : props.client.currentRunLoading.value,
)

const runError = computed(() =>
  isTrial.value ? props.client.trialRunError.value : props.client.currentRunError.value,
)

const isLive = computed(
  () => activeRun.value !== null && !isTerminalPackageRunState(activeRun.value.state),
)

const hasReport = computed(() => activeRun.value?.report != null)

const savedRunNotice = computed<string>(() => {
  if (isTrial.value || !activeRun.value) return ''
  const pkg = props.client.packages.value.find((p) => p.id === activeRun.value!.packageId)
  if (!pkg) return '原功能包当前不在列表中，以下仍保留当时保存的步骤与报告。'
  if (pkg.activeVersion === null) return '该功能包目前已停用；以下仍保留当时保存的步骤与报告，可继续查看。'
  if (pkg.activeVersion !== activeRun.value.version) {
    return `本次记录运行于第 ${activeRun.value.version} 版（当前已启用第 ${pkg.activeVersion} 版），结果按原版本固定保存。`
  }
  return ''
})

const DATASET_ZH_TITLES: Record<string, string> = {
  shops: '店铺清单',
  overview: '经营总览',
  sales: '商品销售',
  diagnostics: '店铺经营诊断',
  asin_diagnostics: '单品经营诊断',
  order_time: '出单时间',
  ads: '广告总览',
  ads_campaigns: '广告活动列表',
  ads_campaign_detail: '广告活动明细',
  domestic_inventory: '国内库存',
  domestic_inventory_skus: '国内库存按 SKU',
  fba_current: 'FBA 库存',
  inventory_aging: '库存库龄',
  inventory_evidence: '库存单据依据',
  inventory_reconciliation: '库存对账',
  fba_transit: 'FBA 头程时效',
  fba_daily_ledger: 'FBA 每日台账',
  fba_movements: 'FBA 库存流水',
  promotion_calendar: '促销活动日历',
  after_sales_returns: '售后退货',
  after_sales_reviews: '售后评论',
  after_sales_buyer_voice: '买家之声',
  domestic_inventory_daily: '国内库存每日留存',
  fba_inventory_age_daily: 'FBA 库龄每日留存',
  buyer_voice_daily: '买家之声每日留存',
}

const PARAM_ZH_LABELS: Record<string, string> = {
  shop: '店铺',
  region: '区域',
  weeks: '统计周数',
  periodMode: '统计周期',
  startDate: '开始日期',
  endDate: '结束日期',
  sourceAccount: '来源账号',
  marketId: '站点',
  compare: '对比方式',
  mode: '模式',
  scopeId: '范围编号',
  target: '对象',
  value: '筛选值',
}

function formatDisplayTime(raw: string | null | undefined): string {
  if (!raw) return '未知'
  const text = raw.trim()
  if (!text) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const ms = Date.parse(text)
  if (!Number.isFinite(ms)) return text
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
}

function formatDatasetName(id: string, version: number): string {
  const base = DATASET_ZH_TITLES[id] ?? id
  return version > 1 ? `${base}（第 ${version} 版）` : base
}

function formatDatasetKeyName(rawKey: string): string {
  const [id, ver] = rawKey.split('@')
  const num = Number(ver)
  if (!id) return rawKey
  return formatDatasetName(id, Number.isSafeInteger(num) && num > 0 ? num : 1)
}

function formatScalarDisplay(val: PackageScalar | '' | null | undefined): string {
  if (val === undefined || val === null || val === '') return '未填写'
  if (typeof val === 'boolean') return val ? '是' : '否'
  if (val === 'all') return '全部'
  if (val === 'week') return '按周'
  if (val === 'month') return '按月'
  if (val === 'year') return '按年'
  if (val === 'previous') return '上一周期'
  if (val === 'lastYear') return '去年同期'
  return String(val)
}

function formatConditionSummary(raw: string): { summary: string; hasRaw: boolean } {
  const trimmed = raw.trim()
  if (!trimmed) return { summary: '无', hasRaw: false }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const parts = Object.entries(parsed as Record<string, unknown>).map(([k, v]) => {
          const label = PARAM_ZH_LABELS[k] ?? k
          const text =
            typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
              ? formatScalarDisplay(v)
              : v === null || v === undefined
                ? '未知'
                : JSON.stringify(v)
          return `${label}：${text}`
        })
        if (parts.length > 0) return { summary: parts.join(' · '), hasRaw: true }
      }
    } catch {
      // Fall back to raw text.
    }
  }
  return { summary: trimmed, hasRaw: false }
}

const delayedSources = computed<readonly string[]>(() =>
  (effectiveVersion.value?.delayed ?? []).map(formatDatasetKeyName),
)
const readOnlySources = computed<Array<{ label: string; rawId: string }>>(() => {
  const ver = effectiveVersion.value
  if (!ver) return []
  const seen = new Set<string>()
  const list: Array<{ label: string; rawId: string }> = []
  for (const st of ver.manifest.steps) {
    const rawId = `${st.dataset.id}@${st.dataset.version}`
    if (!seen.has(rawId)) {
      seen.add(rawId)
      list.push({ label: formatDatasetName(st.dataset.id, st.dataset.version), rawId })
    }
  }
  return list
})

const canStart = computed(() => {
  if (!props.packageRecord || !effectiveVersion.value || !manifest.value) return false
  if (runLoading.value || isLive.value) return false
  if (!isTrial.value && props.packageRecord.activeVersion !== effectiveVersion.value.manifest.version) {
    return false
  }
  return true
})

const RUN_STATE_LABELS: Record<PackageRunState, { text: string; cls: string }> = {
  queued: { text: '排队中', cls: 'chip-warn' },
  running: { text: '运行中', cls: 'chip-brand' },
  done: { text: '✓ 已完成', cls: '' },
  partial: { text: '部分完成', cls: 'chip-warn' },
  failed: { text: '运行失败', cls: 'chip-danger' },
  stopped: { text: '已停止', cls: '' },
  interrupted: { text: '已中断', cls: 'chip-danger' },
}

function mapStepVisual(state: PackageStepState): { glyph: string; label: string; cls: string } {
  switch (state) {
    case 'done':
      return { glyph: '✓', label: '已完成', cls: 'is-done' }
    case 'running':
      return { glyph: '', label: '进行中', cls: 'is-run' }
    case 'failed':
      return { glyph: '!', label: '失败', cls: 'is-err' }
    case 'skipped':
      return { glyph: '–', label: '已跳过', cls: 'is-skip' }
    case 'stopped':
      return { glyph: '■', label: '已停止', cls: 'is-stop' }
    default:
      return { glyph: '○', label: '待执行', cls: 'is-pend' }
  }
}

const activeRunManifest = computed<PackageManifest | null>(() => {
  const run = activeRun.value
  if (!run) return null
  if (manifest.value && manifest.value.id === run.packageId && manifest.value.version === run.version) {
    return manifest.value
  }
  const pkg = props.client.packages.value.find((p) => p.id === run.packageId)
  return pkg?.versions.find((v) => v.manifest.version === run.version)?.manifest ?? null
})

const savedRunInputItems = computed<SavedRunInputItem[]>(() =>
  buildSavedRunInputItems(activeRun.value, activeRunManifest.value),
)

const draftTargetKey = computed(
  () => `${props.packageRecord?.id ?? ''}@${effectiveVersion.value?.manifest.version ?? 0}`,
)

let lastSyncedState: { targetKey: string; runId: string | null } | null = null

function syncDraftFromTargetAndRun(targetKey: string, runId: string | null): void {
  const nextState = { targetKey, runId }
  if (!shouldSyncDraftInputs(lastSyncedState, nextState)) return
  lastSyncedState = nextState
  const fields = manifest.value?.inputs ?? []
  draftInputs.value = resolveDraftInputsForManifest(
    fields,
    activeRun.value,
    props.packageRecord?.id ?? '',
    effectiveVersion.value?.manifest.version ?? 0,
  )
  fieldErrors.value = {}
  localError.value = ''
}

watch(
  () => [draftTargetKey.value, activeRun.value?.id ?? null] as const,
  ([targetKey, runId]) => {
    syncDraftFromTargetAndRun(targetKey, runId)
  },
  { immediate: true },
)

watch(
  () => [activeRun.value?.id ?? null, activeRun.value?.state ?? null] as const,
  ([nextId, nextState], [prevId, prevState]) => {
    if (nextId !== prevId) {
      highlightedStepId.value = null
      openStepId.value = null
    }
    if (!nextState) return
    if (nextState === 'queued' || nextState === 'running' || nextState === 'failed' || nextState === 'partial') {
      stepsOpen.value = true
      const failed = activeRun.value?.steps.find((s) => s.state === 'failed')
      if (failed) openStepId.value = failed.id
    } else if (nextState === 'done') {
      stepsOpen.value = false
    }
    if (
      isTrial.value &&
      activeRun.value &&
      prevId === nextId &&
      prevState &&
      !isTerminalPackageRunState(prevState) &&
      isTerminalPackageRunState(nextState)
    ) {
      emit('trial-done', activeRun.value)
    }
  },
)

watch(
  () => [props.focusStepId ?? null, props.focusSeq] as const,
  ([stepId]) => {
    if (!stepId || !activeRun.value) return
    if (!activeRun.value.steps.some((s) => s.id === stepId)) return
    stepsOpen.value = true
    openStepId.value = stepId
    highlightedStepId.value = stepId
    void nextTick(() => {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(stepId)
          : stepId.replace(/["\\]/g, '\\$&')
      const el = stepListEl.value?.querySelector<HTMLElement>(`[data-step-id="${escaped}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  },
)

function enumSelectedIndex(field: PackageInputField): number {
  const opts = field.options ?? []
  const current = draftInputs.value[field.id]
  const exact = opts.findIndex((opt) => opt === current)
  if (exact >= 0) return exact
  return opts.findIndex((opt) => String(opt) === String(current))
}

function onEnumChange(field: PackageInputField, event: Event): void {
  const select = event.target as HTMLSelectElement | null
  const idx = Number(select?.value ?? -1)
  const opts = field.options ?? []
  if (idx >= 0 && idx < opts.length) {
    draftInputs.value = { ...draftInputs.value, [field.id]: opts[idx]! }
  }
}

function onBooleanChange(field: PackageInputField, event: Event): void {
  const select = event.target as HTMLSelectElement | null
  draftInputs.value = { ...draftInputs.value, [field.id]: select?.value === 'true' }
}

function formatInputValue(val: PackageScalar | '' | undefined): string {
  return formatScalarDisplay(val)
}

function isStepOpen(step: PackageRunStep): boolean {
  return openStepId.value === step.id || (step.state === 'failed' && openStepId.value === null)
}

function toggleStep(stepId: string): void {
  openStepId.value = openStepId.value === stepId ? null : stepId
}

const stepsSummary = computed(() => {
  const steps = activeRun.value?.steps ?? []
  const total = steps.length
  const doneCount = steps.filter((s) => s.state === 'done').length
  const st = activeRun.value?.state
  if (st === 'queued') return `排队等待执行（共 ${total} 步）`
  if (st === 'running') return `正在执行（已完成 ${doneCount} / ${total} 步）`
  if (st === 'failed') return `执行失败（已完成 ${doneCount} / ${total} 步）`
  if (st === 'partial') return `部分完成（已完成 ${doneCount} / ${total} 步）`
  if (st === 'stopped') return `已停止（已完成 ${doneCount} / ${total} 步）`
  return `已完成 ${doneCount} / ${total} 步`
})

const packageStatusCard = computed(() => {
  const run = activeRun.value
  if (!run || isTrial.value) return null
  const doneSteps = run.steps.filter((s) => s.state === 'done').length
  return buildPackageStatusCard({
    title: run.title || manifest.value?.title || '功能包运行',
    state: run.state,
    hasReport: Boolean(run.report),
    queuePosition: run.queuePosition ?? null,
    doneSteps,
    totalSteps: run.steps.length,
  })
})

async function handleStart(): Promise<void> {
  if (!props.packageRecord || !effectiveVersion.value || !manifest.value) return
  localError.value = ''
  const checked = normalizeTypedInputs(manifest.value.inputs, draftInputs.value)
  if (!checked.ok) {
    fieldErrors.value = checked.errors
    localError.value = '请先修正下方参数填写错误'
    return
  }
  fieldErrors.value = {}
  const version = effectiveVersion.value.manifest.version
  if (isTrial.value) {
    const res = await props.client.startTrial(props.packageRecord.id, {
      revision: props.client.revision.value,
      version,
      inputs: checked.values,
    })
    if (!res.ok) {
      localError.value = res.message
      return
    }
    if (isTerminalPackageRunState(res.run.state)) emit('trial-done', res.run)
    return
  }
  const res = await props.client.startRun(props.packageRecord.id, {
    version,
    inputs: checked.values,
  })
  if (!res.ok) {
    localError.value = res.message
    return
  }
  emit('run-started', res.run)
}

async function handleStop(): Promise<void> {
  if (!activeRun.value || !isLive.value) return
  localError.value = ''
  const res = await props.client.stopRun(activeRun.value.id, isTrial.value ? 'trial' : 'run')
  if (!res.ok) localError.value = res.message
}
</script>

<template>
  <div class="prun-pane" :class="{ 'is-trial': isTrial }">
    <div :class="isTrial ? 'prun-trial-body' : 'conv-scroll'">
      <div :class="isTrial ? 'prun-trial-stream' : 'conv-stream'">
        <div v-if="!packageRecord && !activeRun" class="inline-banner" role="status">
          <span>请先从首页选择一个已启用的功能包，或在左侧历史记录中打开已保存的运行结果。</span>
        </div>

        <template v-else>
          <div v-if="savedRunNotice" class="inline-banner is-info" role="status">
            <span>{{ savedRunNotice }}</span>
          </div>

          <section v-if="manifest" class="prun-card" aria-label="参数与范围确认">
            <header class="prun-card-hd">
              <div class="prun-hd-l">
                <strong class="prun-title">{{ manifest.title }}</strong>
                <span class="tag">第 {{ manifest.version }} 版</span>
                <span v-if="isTrial" class="chip chip-warn">草稿试跑</span>
              </div>
              <span class="tag">付费调用 0 次 · 只读数据</span>
            </header>

            <p v-if="manifest.description" class="prun-desc">{{ manifest.description }}</p>

            <div class="prun-scope-strip">
              <div class="prun-scope-row">
                <span class="prun-scope-lbl">{{ activeRun ? '下次运行参数：' : '当前参数范围：' }}</span>
                <span v-if="manifest.inputs.length === 0" class="prun-scope-val">无需额外参数</span>
                <span v-else class="prun-scope-pills">
                  <span v-for="field in manifest.inputs" :key="field.id" class="tag">
                    {{ field.label }}：{{ formatInputValue(draftInputs[field.id]) }}
                  </span>
                </span>
              </div>
              <div class="prun-scope-row">
                <span class="prun-scope-lbl">只读数据来源：</span>
                <span v-if="readOnlySources.length === 0" class="prun-scope-val">无</span>
                <span v-else class="prun-scope-pills">
                  <span
                    v-for="src in readOnlySources"
                    :key="src.rawId"
                    class="tag"
                    :title="src.rawId"
                  >
                    {{ src.label }}
                  </span>
                </span>
              </div>
            </div>

            <div v-if="delayedSources.length > 0" class="inline-banner prun-delay" role="status">
              <span>提示：该版本涉及的部分数据来源最近观测有延迟（{{ delayedSources.join('、') }}），仍可按最新已观测数据运行。</span>
            </div>

            <form class="prun-form" @submit.prevent="handleStart">
              <div v-if="manifest.inputs.length > 0" class="prun-grid">
                <div v-for="field in manifest.inputs" :key="field.id" class="prun-field">
                  <label :for="`pkg-in-${mode}-${field.id}`" class="prun-lbl">
                    <span>{{ field.label }}</span>
                    <span v-if="field.type === 'integer' && (field.min !== undefined || field.max !== undefined)" class="prun-range num">
                      ({{ field.min ?? '-∞' }} ~ {{ field.max ?? '+∞' }})
                    </span>
                  </label>

                  <select
                    v-if="field.type === 'enum'"
                    :id="`pkg-in-${mode}-${field.id}`"
                    class="field-select"
                    :value="enumSelectedIndex(field)"
                    :disabled="isLive || runLoading"
                    @change="onEnumChange(field, $event)"
                  >
                    <option value="-1" disabled>请选择</option>
                    <option
                      v-for="(opt, oIdx) in field.options ?? []"
                      :key="`${field.id}-${oIdx}`"
                      :value="oIdx"
                    >
                      {{ formatScalarDisplay(opt) }}
                    </option>
                  </select>

                  <select
                    v-else-if="field.type === 'boolean'"
                    :id="`pkg-in-${mode}-${field.id}`"
                    class="field-select"
                    :value="draftInputs[field.id] === true ? 'true' : 'false'"
                    :disabled="isLive || runLoading"
                    @change="onBooleanChange(field, $event)"
                  >
                    <option value="true">是</option>
                    <option value="false">否</option>
                  </select>

                  <input
                    v-else-if="field.type === 'integer'"
                    :id="`pkg-in-${mode}-${field.id}`"
                    v-model="draftInputs[field.id]"
                    type="number"
                    step="1"
                    :min="field.min"
                    :max="field.max"
                    class="field-input num"
                    :disabled="isLive || runLoading"
                  />

                  <input
                    v-else-if="field.type === 'date'"
                    :id="`pkg-in-${mode}-${field.id}`"
                    v-model="draftInputs[field.id]"
                    type="date"
                    class="field-input num"
                    :disabled="isLive || runLoading"
                  />

                  <input
                    v-else
                    :id="`pkg-in-${mode}-${field.id}`"
                    v-model="draftInputs[field.id]"
                    type="text"
                    class="field-input"
                    :disabled="isLive || runLoading"
                  />

                  <span v-if="fieldErrors[field.id]" class="prun-ferr" role="alert">
                    {{ fieldErrors[field.id] }}
                  </span>
                </div>
              </div>

              <div class="prun-actions">
                <button
                  type="submit"
                  class="btn btn-primary"
                  :disabled="!canStart"
                >
                  {{
                    runLoading
                      ? '正在提交…'
                      : isLive
                        ? '正在运行…'
                        : activeRun && (activeRun.state === 'failed' || activeRun.state === 'stopped' || activeRun.state === 'interrupted')
                          ? isTrial ? '重新试跑' : '重新运行'
                          : isTrial ? '开始草稿试跑' : '开始运行'
                  }}
                </button>

                <button
                  v-if="isLive"
                  type="button"
                  class="btn btn-danger-outline"
                  :disabled="client.stoppingRun.value"
                  @click="handleStop"
                >
                  {{ client.stoppingRun.value ? '正在停止…' : '停止运行' }}
                </button>
              </div>
            </form>
          </section>

          <div v-if="localError || runError" class="inline-banner is-err" role="alert">
            <span>{{ localError || runError }}</span>
          </div>

          <section v-if="activeRun" class="prun-run-sec" aria-label="运行状态与执行步骤">
            <div class="prun-status-bar">
              <div class="prun-hd-l">
                <strong>{{ manifest ? '本次运行' : activeRun.title }}</strong>
                <span class="tag">第 {{ activeRun.version }} 版</span>
                <span class="chip" :class="RUN_STATE_LABELS[activeRun.state].cls">
                  {{ RUN_STATE_LABELS[activeRun.state].text }}
                </span>
              </div>
              <span v-if="activeRun.updatedAt" class="prun-time num" :title="activeRun.updatedAt">
                更新：{{ formatDisplayTime(activeRun.updatedAt) }}
              </span>
            </div>

            <div class="prun-scope-strip prun-saved-scope" aria-label="本次已保存运行参数">
              <div class="prun-scope-row">
                <span class="prun-scope-lbl">本次运行参数：</span>
                <span v-if="savedRunInputItems.length === 0" class="prun-scope-val">无额外参数</span>
                <span v-else class="prun-scope-pills">
                  <span v-for="item in savedRunInputItems" :key="item.id" class="tag">
                    {{ item.label }}：{{ formatScalarDisplay(item.value) }}
                  </span>
                </span>
              </div>
            </div>

            <div v-if="activeRun.state === 'queued'" class="inline-banner is-info" role="status">
              <span>
                任务已进入排队队列{{ activeRun.queuePosition !== null ? `（当前第 ${activeRun.queuePosition} 位）` : '' }}，轮到后将自动执行。
              </span>
            </div>
            <div v-else-if="activeRun.state === 'failed'" class="inline-banner is-err" role="alert">
              <strong>运行失败</strong>
              <span>{{ activeRun.error || '执行过程出错，请核对下方失败步骤与参数后重试。' }}</span>
            </div>
            <div v-else-if="activeRun.state === 'partial'" class="inline-banner" role="status">
              <strong>部分完成</strong>
              <span>部分步骤存在缺失或未完整返回，结果仅供参考；未知值已如实标为“未知”。</span>
            </div>
            <div v-else-if="activeRun.state === 'stopped' || activeRun.state === 'interrupted'" class="inline-banner is-err" role="status">
              <span>{{ activeRun.error || (activeRun.state === 'stopped' ? '任务已手动停止，可重新发起运行。' : '任务已中断，请重新发起运行。') }}</span>
            </div>

            <div v-if="activeRun.gaps.length > 0" class="inline-banner" role="status">
              <strong>本次数据说明</strong>
              <ul class="prun-gap-list">
                <li v-for="(gap, gIdx) in activeRun.gaps" :key="gIdx">{{ gap }}</li>
              </ul>
            </div>

            <div v-if="activeRun.steps.length > 0" ref="stepListEl" class="prun-steps-box" role="region" aria-label="执行步骤">
              <button
                type="button"
                class="prun-steps-sum"
                :aria-expanded="stepsOpen ? 'true' : 'false'"
                @click="stepsOpen = !stepsOpen"
              >
                <span>{{ stepsSummary }}</span>
                <span class="prun-steps-sub">
                  {{ stepsOpen ? '点每一步核对查询条件、口径、截止日期与截断情况' : '点开查看每步取数明细' }}
                </span>
                <span class="prun-chev" aria-hidden="true">{{ stepsOpen ? '▾' : '▸' }}</span>
              </button>

              <div v-if="stepsOpen" class="prun-steps-list">
                <div
                  v-for="(step, sIdx) in activeRun.steps"
                  :key="step.id"
                  :data-step-id="step.id"
                  class="prun-step-row"
                  :class="[
                    mapStepVisual(step.state).cls,
                    { 'is-open': isStepOpen(step), 'is-focus': highlightedStepId === step.id },
                  ]"
                >
                  <button
                    type="button"
                    class="prun-step-hd"
                    :aria-expanded="isStepOpen(step) ? 'true' : 'false'"
                    @click="toggleStep(step.id)"
                  >
                    <span class="prun-step-ic" aria-hidden="true">{{ mapStepVisual(step.state).glyph }}</span>
                    <span class="prun-step-main">
                      <span class="prun-step-title">第 {{ sIdx + 1 }} 步 · {{ step.title || step.id }}</span>
                      <span
                        class="prun-step-ds"
                        :title="`${step.dataset.id}@${step.dataset.version}`"
                      >
                        {{ formatDatasetName(step.dataset.id, step.dataset.version) }} · 截止：{{ formatDisplayTime(step.asOf) }}
                      </span>
                    </span>
                    <span v-if="step.truncated" class="chip chip-warn">已截断</span>
                    <span class="prun-step-st">{{ mapStepVisual(step.state).label }}</span>
                  </button>

                  <div v-if="isStepOpen(step)" class="prun-step-detail">
                    <div class="prun-kv">
                      <b>查询条件：</b>
                      <span>{{ formatConditionSummary(step.condition).summary }}</span>
                    </div>
                    <div class="prun-kv"><b>口径说明：</b><span>{{ step.rule || '无' }}</span></div>
                    <div class="prun-kv">
                      <b>数据截止：</b>
                      <span class="num" :title="step.asOf ?? undefined">{{ formatDisplayTime(step.asOf) }}</span>
                    </div>
                    <div class="prun-kv">
                      <b>读取时间：</b>
                      <span class="num" :title="step.fetchedAt ?? undefined">{{ formatDisplayTime(step.fetchedAt) }}</span>
                    </div>
                    <div class="prun-kv"><b>是否截断：</b><span>{{ step.truncated ? '是（已截断）' : '否' }}</span></div>
                    <details class="prun-raw-det">
                      <summary>查看技术明细（数据源编号与原始参数）</summary>
                      <div class="prun-raw-body mono">
                        <div>数据源：{{ step.dataset.id }}@{{ step.dataset.version }}</div>
                        <div v-if="step.condition">参数：{{ step.condition }}</div>
                      </div>
                    </details>
                    <div v-if="step.error" class="prun-step-err" role="alert">
                      <b>失败原因：</b><span>{{ step.error }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <ConsoleStatusCard
              v-if="packageStatusCard"
              :model="packageStatusCard"
              :report-open="reportOpen"
              open-button-text="打开报告 →"
              @open-report="emit('toggle-report')"
            >
              <div v-if="hasReport && activeRun.report" class="ac-status-meta">
                <span>{{ activeRun.report.title }}</span>
                <span>
                  共 {{ activeRun.report.blocks.length }} 个结果块{{
                    reportOpen ? ' · 点击报告中的数据来源可定位上方对应步骤' : ''
                  }}
                </span>
              </div>
            </ConsoleStatusCard>

            <div v-if="isTrial && hasReport" class="prun-trial-report">
              <PackageReportView
                :report="activeRun.report!"
                :steps="activeRun.steps"
                :run-state="activeRun.state"
                :run-gaps="activeRun.gaps"
                mode="trial"
                :updated-at="activeRun.updatedAt"
                initial-view="overview"
                @locate-step="(stepId) => { stepsOpen = true; openStepId = stepId; highlightedStepId = stepId }"
              />
            </div>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.prun-pane {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.prun-pane.is-trial {
  min-height: auto;
}

.prun-trial-body,
.prun-trial-stream {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.prun-card {
  padding: 12px 14px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.prun-card-hd,
.prun-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.prun-hd-l {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.prun-title {
  font-size: var(--yfn-fs-md);
  color: var(--yfn-text-primary);
}

.prun-desc {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.prun-scope-strip {
  padding: 8px 10px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-head);
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: var(--yfn-fs-xs);
}

.prun-scope-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
}

.prun-scope-lbl {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.prun-scope-val {
  color: var(--yfn-text-primary);
}

.prun-scope-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.prun-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.prun-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.prun-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.prun-lbl {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
}

.prun-range {
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.prun-ferr {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-rose-hi);
}

.prun-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.prun-run-sec {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.prun-time {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.prun-gap-list {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: var(--yfn-fs-xs);
}

.prun-steps-box {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  overflow: hidden;
}

.prun-steps-sum {
  width: 100%;
  padding: 8px 11px;
  border: 0;
  background: var(--yfn-surface-head);
  color: var(--yfn-text-primary);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}

.prun-steps-sum:hover { background: var(--yfn-table-row-hover); }
.prun-steps-sub { font-weight: var(--yfn-fw-regular); color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); }
.prun-chev { margin-left: auto; color: var(--yfn-text-secondary); font-size: 11px; }
.prun-steps-list { border-top: 1px solid var(--yfn-border); }
.prun-step-row { border-bottom: 1px solid var(--yfn-border-subtle); }
.prun-step-row:last-child { border-bottom: 0; }
.prun-step-row.is-focus { background: var(--yfn-brand-50); box-shadow: inset 3px 0 0 var(--yfn-brand-600); }
.prun-step-hd { width: 100%; padding: 8px 11px; border: 0; background: transparent; display: flex; align-items: flex-start; gap: 8px; text-align: left; cursor: pointer; }
.prun-step-hd:hover { background: var(--yfn-table-row-hover); }
.prun-step-ic { width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: var(--yfn-fw-bold); flex: none; background: var(--yfn-surface-sunken); border: 1.5px solid var(--yfn-border-strong); color: var(--yfn-text-primary); }
.prun-step-row.is-run .prun-step-ic { background: transparent; border: 2px solid var(--yfn-brand-600); border-top-color: transparent; }
.prun-step-row.is-err .prun-step-ic, .prun-step-row.is-stop .prun-step-ic { background: var(--yfn-danger-50); border-color: var(--yfn-rose-hi); color: var(--yfn-rose-hi); }
.prun-step-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.prun-step-title { font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.prun-step-ds { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.prun-step-st { font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); padding: 1px 6px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); white-space: nowrap; }
.prun-step-row.is-run .prun-step-st { color: var(--yfn-brand-700); background: var(--yfn-brand-50); }
.prun-step-row.is-err .prun-step-st, .prun-step-row.is-stop .prun-step-st { color: var(--yfn-rose-hi); background: var(--yfn-danger-50); }
.prun-step-detail { padding: 0 11px 9px 37px; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); display: flex; flex-direction: column; gap: 4px; }
.prun-kv { display: flex; gap: 6px; }
.prun-kv b { flex: none; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); }
.prun-step-err { margin-top: 3px; padding: 6px 8px; border-radius: var(--yfn-radius-sm); border-left: 3px solid var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-text-primary); }
.prun-raw-det { margin-top: 2px; color: var(--yfn-text-muted); }
.prun-raw-det summary { cursor: pointer; user-select: none; }
.prun-raw-body { margin-top: 4px; padding: 5px 7px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); overflow-x: auto; word-break: break-all; display: flex; flex-direction: column; gap: 2px; }
.prun-open-note { padding: 8px 11px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-head); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.prun-trial-report { margin-top: 4px; }
@media (max-width: 640px) { .prun-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
