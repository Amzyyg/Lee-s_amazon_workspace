<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import RunConfigPicker from './RunConfigPicker.vue'
import { getSpaceMeta, spaceForAgent, spaceForPackage, type ConsoleSpaceId } from './consoleSpaces'
import type { JijiaState } from './internalData'
import {
  buildDefaultInputs,
  normalizeTypedInputs,
  type PackageInputField,
  type PackageInputsMap,
  type PackageRecord,
  type PackageScalar,
  type PackageVersion,
} from './packageTypes'
import type {
  AgentId,
  ConsoleAgentItem,
  ConsoleModel,
  EffectiveRun,
  RunOverride,
} from './useAgentConsole'

interface HomeExample {
  label: string
  text: string
  market?: string
}

interface AgentCardMeta {
  id: AgentId
  name: string
  group: string
  desc: string
  placeholder: string
  examples: readonly HomeExample[]
}

const AGENT_CARDS: readonly AgentCardMeta[] = [
  {
    id: 'category',
    name: '类目市场调研',
    group: '选品',
    desc: '看一个类目值不值得做：市场规模、近一年变化、竞争集中度与价格带。',
    placeholder: '例如：帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
    examples: [
      {
        label: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
        text: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
      },
      {
        label: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局',
        text: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局',
      },
      {
        label: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征',
        text: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征',
      },
    ],
  },
  {
    id: 'product',
    name: '指定产品调研',
    group: '选品',
    desc: '盯一款指定产品：对比主流规格、子体表现、竞争格局与低星评论痛点。',
    placeholder: '例如：帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
    examples: [
      {
        label: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
        text: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
      },
      {
        label: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置',
        text: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置',
      },
      {
        label: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议',
        text: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议',
      },
    ],
  },
  {
    id: 'voc',
    name: 'VOC 分析',
    group: '运营',
    desc: '读取自家库评论与退货留言，按单品变体拆解好评点、差评点与泛欧站点对比。',
    placeholder: '输入自家产品 ASIN 或 SKU（将按所选站点查询近一年可用评论与退货留言）',
    examples: [
      { label: '按德国站 ASIN 查询近一年评论与退货留言', text: 'B0XXXXXXXX', market: 'DE' },
      { label: '按英国站 SKU 核对单变体可用文字', text: 'SKU-UK-001', market: 'UK' },
      { label: '按法国站 ASIN 查看泛欧同款对比', text: 'B0YYYYYYYY', market: 'FR' },
    ],
  },
]

const VOC_MARKETS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'DE', label: 'DE 德国' },
  { code: 'FR', label: 'FR 法国' },
  { code: 'IT', label: 'IT 意大利' },
  { code: 'ES', label: 'ES 西班牙' },
  { code: 'NL', label: 'NL 荷兰' },
  { code: 'BE', label: 'BE 比利时' },
  { code: 'SE', label: 'SE 瑞典' },
  { code: 'PL', label: 'PL 波兰' },
  { code: 'IE', label: 'IE 爱尔兰' },
  { code: 'UK', label: 'UK 英国' },
  { code: 'US', label: 'US 美国' },
  { code: 'CA', label: 'CA 加拿大' },
  { code: 'JP', label: 'JP 日本' },
  { code: 'AU', label: 'AU 澳大利亚' },
]

const props = withDefaults(
  defineProps<{
    activeSpace: ConsoleSpaceId
    agents: readonly ConsoleAgentItem[]
    selectedAgent: AgentId
    models: readonly ConsoleModel[]
    effectiveRun: (EffectiveRun & { isOverride?: boolean }) | null
    runOverride: RunOverride | null
    submitting?: boolean
    error?: string
    activePackages?: readonly PackageRecord[]
    selectedPackageId?: string | null
    packagesLoading?: boolean
    packagesError?: string
    packageSubmitting?: boolean
    jijiaState?: JijiaState | null
    draftText?: string
    vocMarket?: string
    packageInputsByKey?: Readonly<Record<string, Record<string, PackageScalar | ''>>>
  }>(),
  {
    submitting: false,
    error: '',
    activePackages: () => [],
    selectedPackageId: null,
    packagesLoading: false,
    packagesError: '',
    packageSubmitting: false,
    jijiaState: null,
    draftText: undefined,
    vocMarket: undefined,
    packageInputsByKey: undefined,
  },
)

const emit = defineEmits<{
  (e: 'select-agent', agent: AgentId): void
  (e: 'select-package', packageId: string): void
  (e: 'submit', payload: { agent: AgentId; text: string; vocMarket: string }): void
  (e: 'submit-package', payload: { packageId: string; version: number; inputs: PackageInputsMap }): void
  (e: 'open-packages'): void
  (e: 'open-internal-data'): void
  (e: 'update:run-override', value: RunOverride | null): void
  (e: 'clear-run-override'): void
  (e: 'go-settings', tab: 'agent' | 'global'): void
  (e: 'update:draft-text', value: string): void
  (e: 'update:voc-market', value: string): void
  (e: 'update:package-inputs', key: string, values: Record<string, PackageScalar | ''>): void
}>()

const draftBySpace = ref<Record<ConsoleSpaceId, string>>({ ops: '', selection: '' })
const inputText = computed<string>({
  get: () => (props.draftText !== undefined ? props.draftText : draftBySpace.value[props.activeSpace] ?? ''),
  set: (val: string) => {
    draftBySpace.value = { ...draftBySpace.value, [props.activeSpace]: val }
    emit('update:draft-text', val)
  },
})
const localVocMarket = ref('DE')
const vocMarket = computed<string>({
  get: () => (props.vocMarket !== undefined ? props.vocMarket : localVocMarket.value),
  set: (val: string) => {
    localVocMarket.value = val
    emit('update:voc-market', val)
  },
})
const pickerOpen = ref(false)
const isComposing = ref(false)
const inputEl = ref<HTMLTextAreaElement | null>(null)
const pickerWrapEl = ref<HTMLElement | null>(null)
const pkgInputs = ref<Record<string, PackageScalar | ''>>({})
const pkgFieldErrors = ref<Record<string, string>>({})
const pkgFormError = ref('')

function activeVersionOf(pkg: PackageRecord): PackageVersion | null {
  if (pkg.activeVersion === null) return null
  return pkg.versions.find((v) => v.manifest.version === pkg.activeVersion) ?? null
}

const selectedPackage = computed<PackageRecord | null>(() => {
  if (!props.selectedPackageId) return null
  return props.activePackages.find((p) => p.id === props.selectedPackageId) ?? null
})

const selectedPackageVersion = computed<PackageVersion | null>(() =>
  selectedPackage.value ? activeVersionOf(selectedPackage.value) : null,
)

const isPackageSelected = computed(
  () => selectedPackage.value !== null && selectedPackageVersion.value !== null,
)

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

function formatOptionLabel(opt: PackageScalar): string {
  if (typeof opt === 'boolean') return opt ? '是' : '否'
  if (opt === 'all') return '全部'
  if (opt === 'week') return '按周'
  if (opt === 'month') return '按月'
  if (opt === 'year') return '按年'
  if (opt === 'previous') return '上一周期'
  if (opt === 'lastYear') return '去年同期'
  return String(opt)
}

const selectedPackageDatasets = computed<Array<{ label: string; rawId: string }>>(() => {
  const ver = selectedPackageVersion.value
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

const availabilityMap = computed<Record<AgentId, boolean>>(() => {
  const map: Record<AgentId, boolean> = { category: false, product: false, voc: false }
  for (const item of props.agents) map[item.id] = item.available
  return map
})

function isAvailable(id: AgentId): boolean {
  return availabilityMap.value[id]
}

const spaceMeta = computed(() => getSpaceMeta(props.activeSpace))

const spaceAgentCards = computed(() =>
  AGENT_CARDS.filter((card) => spaceForAgent(card.id) === props.activeSpace),
)

const spacePackages = computed(() =>
  props.activePackages.filter((pkg) => spaceForPackage(pkg) === props.activeSpace),
)

const jijiaChipText = computed(() => {
  if (props.jijiaState === 'ready') return '积加已就绪'
  if (props.jijiaState === 'unconfigured') return '积加未接入'
  if (props.jijiaState === 'pendingApproval') return '积加待开通'
  if (props.jijiaState === 'unavailable') return '积加暂不可用'
  return '内部库 + 积加'
})

const activeMeta = computed<AgentCardMeta>(
  () =>
    spaceAgentCards.value.find((c) => c.id === props.selectedAgent) ??
    spaceAgentCards.value[0] ??
    AGENT_CARDS[0]!,
)

const activeAvailable = computed(() => isAvailable(activeMeta.value.id))

const canSubmit = computed(
  () => !props.submitting && activeAvailable.value && inputText.value.trim() !== '',
)

function selectCard(id: AgentId): void {
  if (!isAvailable(id)) return
  pickerOpen.value = false
  emit('select-agent', id)
  void nextTick(() => inputEl.value?.focus())
}

function fillExample(ex: HomeExample): void {
  if (ex.market) vocMarket.value = ex.market
  inputText.value = ex.text
  void nextTick(() => {
    inputEl.value?.focus()
    if (props.selectedAgent === 'voc') inputEl.value?.select()
  })
}

function handleSubmit(): void {
  if (!canSubmit.value) return
  pickerOpen.value = false
  emit('submit', {
    agent: activeMeta.value.id,
    text: inputText.value.trim(),
    vocMarket: vocMarket.value,
  })
}

function onTextareaKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposing.value && e.keyCode !== 229) {
    e.preventDefault()
    handleSubmit()
  }
}

function onDocumentClick(e: MouseEvent): void {
  if (!pickerOpen.value) return
  const target = e.target as Node | null
  if (pickerWrapEl.value && target && !pickerWrapEl.value.contains(target)) {
    pickerOpen.value = false
  }
}

function onDocumentKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !pickerOpen.value) return
  pickerOpen.value = false
  e.preventDefault()
  e.stopPropagation()
  void nextTick(() => {
    const trigger = pickerWrapEl.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
    trigger?.focus()
  })
}

function selectPackageCard(packageId: string): void {
  pickerOpen.value = false
  pkgFormError.value = ''
  pkgFieldErrors.value = {}
  emit('select-package', packageId)
}

function enumSelectedIndex(field: PackageInputField): number {
  const opts = field.options ?? []
  const current = pkgInputs.value[field.id]
  return opts.findIndex((opt) => opt === current || String(opt) === String(current))
}

function pkgDraftKey(): string {
  const id = selectedPackage.value?.id ?? ''
  const ver = selectedPackageVersion.value?.manifest.version ?? 0
  return id && ver > 0 ? `${id}@${ver}` : ''
}

function updatePkgField(fieldId: string, val: PackageScalar | ''): void {
  const next = { ...pkgInputs.value, [fieldId]: val }
  pkgInputs.value = next
  const key = pkgDraftKey()
  if (key) emit('update:package-inputs', key, next)
}

function onPkgEnumChange(field: PackageInputField, event: Event): void {
  const select = event.target as HTMLSelectElement | null
  const idx = Number(select?.value ?? -1)
  const opts = field.options ?? []
  if (idx >= 0 && idx < opts.length) {
    updatePkgField(field.id, opts[idx]!)
  }
}

function onPkgBooleanChange(field: PackageInputField, event: Event): void {
  const select = event.target as HTMLSelectElement | null
  updatePkgField(field.id, select?.value === 'true')
}

function onPkgInputChange(field: PackageInputField, event: Event): void {
  const raw = (event.target as HTMLInputElement | null)?.value ?? ''
  updatePkgField(field.id, raw)
}

function handlePackageSubmit(): void {
  if (!selectedPackage.value || !selectedPackageVersion.value || props.packageSubmitting) return
  pkgFormError.value = ''
  const checked = normalizeTypedInputs(selectedPackageVersion.value.manifest.inputs, pkgInputs.value)
  if (!checked.ok) {
    pkgFieldErrors.value = checked.errors
    pkgFormError.value = '请先检查并补全下方参数'
    return
  }
  pkgFieldErrors.value = {}
  emit('submit-package', {
    packageId: selectedPackage.value.id,
    version: selectedPackageVersion.value.manifest.version,
    inputs: checked.values,
  })
}

watch(
  () => [selectedPackage.value?.id ?? '', selectedPackageVersion.value?.manifest.version ?? 0] as const,
  ([pkgId, ver]) => {
    const fields = selectedPackageVersion.value?.manifest.inputs ?? []
    const key = pkgId && ver > 0 ? `${pkgId}@${ver}` : ''
    const saved = key ? props.packageInputsByKey?.[key] : undefined
    pkgInputs.value = saved ? { ...buildDefaultInputs(fields), ...saved } : buildDefaultInputs(fields)
    pkgFieldErrors.value = {}
    pkgFormError.value = ''
  },
  { immediate: true },
)

watch(
  () => props.selectedAgent,
  () => {
    pickerOpen.value = false
  },
)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <section class="home-stage" aria-label="开始分析">
    <div class="home-wrap">
      <div class="home-head">
        <h2>{{ spaceMeta.label }} · 开始分析</h2>
        <p>{{ spaceMeta.description }}</p>
      </div>

      <div v-if="error || pkgFormError" class="inline-banner is-err home-err" role="alert">
        <span>{{ error || pkgFormError }}</span>
      </div>

      <form
        v-if="isPackageSelected && selectedPackage && selectedPackageVersion"
        class="home-composer home-pkg-launch"
        aria-label="运行所选功能包"
        @submit.prevent="handlePackageSubmit"
      >
        <div class="home-pkg-top">
          <span class="chip chip-brand">已选功能包：{{ selectedPackage.title }}</span>
          <span class="tag">第 {{ selectedPackageVersion.manifest.version }} 版</span>
          <span class="tag">付费调用 0 次 · 只读数据</span>
          <span v-if="selectedPackageVersion.delayed.length > 0" class="chip chip-warn">部分数据延迟</span>
        </div>

        <p v-if="selectedPackageVersion.manifest.description" class="home-pkg-desc">
          {{ selectedPackageVersion.manifest.description }}
        </p>

        <div v-if="selectedPackageVersion.delayed.length > 0" class="inline-banner home-pkg-warn" role="status">
          <span>该功能包依赖的部分数据来源有延迟记录（{{ selectedPackageVersion.delayed.map(formatDatasetKeyName).join('、') }}），仍可基于最新已观测数据运行。</span>
        </div>

        <div v-if="selectedPackageVersion.manifest.inputs.length > 0" class="home-pkg-grid">
          <div
            v-for="field in selectedPackageVersion.manifest.inputs"
            :key="field.id"
            class="home-pkg-field"
          >
            <label :for="`home-pkg-${field.id}`" class="home-pkg-lbl">
              <span>{{ field.label }}</span>
              <span v-if="field.type === 'integer' && (field.min !== undefined || field.max !== undefined)" class="home-pkg-range num">
                ({{ field.min ?? '-∞' }} ~ {{ field.max ?? '+∞' }})
              </span>
            </label>

            <select
              v-if="field.type === 'enum'"
              :id="`home-pkg-${field.id}`"
              class="field-select"
              :value="enumSelectedIndex(field)"
              :disabled="packageSubmitting"
              @change="onPkgEnumChange(field, $event)"
            >
              <option value="-1" disabled>请选择</option>
              <option
                v-for="(opt, oIdx) in field.options ?? []"
                :key="`${field.id}-${oIdx}`"
                :value="oIdx"
              >
                {{ formatOptionLabel(opt) }}
              </option>
            </select>

            <select
              v-else-if="field.type === 'boolean'"
              :id="`home-pkg-${field.id}`"
              class="field-select"
              :value="pkgInputs[field.id] === true ? 'true' : 'false'"
              :disabled="packageSubmitting"
              @change="onPkgBooleanChange(field, $event)"
            >
              <option value="true">是</option>
              <option value="false">否</option>
            </select>

            <input
              v-else-if="field.type === 'integer'"
              :id="`home-pkg-${field.id}`"
              :value="pkgInputs[field.id] ?? ''"
              type="number"
              step="1"
              :min="field.min"
              :max="field.max"
              class="field-input num"
              :disabled="packageSubmitting"
              @input="onPkgInputChange(field, $event)"
            />

            <input
              v-else-if="field.type === 'date'"
              :id="`home-pkg-${field.id}`"
              :value="pkgInputs[field.id] ?? ''"
              type="date"
              class="field-input num"
              :disabled="packageSubmitting"
              @input="onPkgInputChange(field, $event)"
            />

            <input
              v-else
              :id="`home-pkg-${field.id}`"
              :value="pkgInputs[field.id] ?? ''"
              type="text"
              class="field-input"
              :disabled="packageSubmitting"
              @input="onPkgInputChange(field, $event)"
            />

            <span v-if="pkgFieldErrors[field.id]" class="home-pkg-ferr" role="alert">
              {{ pkgFieldErrors[field.id] }}
            </span>
          </div>
        </div>

        <div class="home-composer-row">
          <span class="home-pkg-sources">
            只读来源：
            <template v-if="selectedPackageDatasets.length === 0">系统数据目录</template>
            <template v-else>
              <span
                v-for="(ds, dIdx) in selectedPackageDatasets"
                :key="ds.rawId"
                :title="ds.rawId"
              >
                {{ ds.label }}<template v-if="dIdx < selectedPackageDatasets.length - 1">、</template>
              </span>
            </template>
          </span>
          <span class="spacer"></span>
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="packageSubmitting"
          >
            {{ packageSubmitting ? '正在启动…' : '开始运行' }}
          </button>
        </div>
      </form>

      <template v-else>
      <div class="home-composer">
        <textarea
          ref="inputEl"
          v-model="inputText"
          class="home-ta"
          rows="2"
          :placeholder="activeMeta.placeholder"
          :disabled="submitting || !activeAvailable"
          aria-label="输入要分析的内容"
          @compositionstart="isComposing = true"
          @compositionend="isComposing = false"
          @keydown="onTextareaKeydown"
        ></textarea>

        <div class="home-composer-row">
          <div class="home-picked">
            <span class="chip chip-brand">已选：{{ activeMeta.name }}</span>
            <select
              v-if="activeMeta.id === 'voc'"
              v-model="vocMarket"
              class="field-select home-market-select"
              :disabled="submitting || !activeAvailable"
              aria-label="选择分析站点"
            >
              <option v-for="m in VOC_MARKETS" :key="m.code" :value="m.code">{{ m.label }}</option>
            </select>
          </div>

          <span class="spacer"></span>

          <div ref="pickerWrapEl" class="home-picker-wrap">
            <RunConfigPicker
              :models="models"
              :effective="effectiveRun"
              :override="runOverride"
              :open="pickerOpen"
              :disabled="submitting || !activeAvailable"
              @update:open="pickerOpen = $event"
              @update:override="emit('update:run-override', $event)"
              @clear-override="emit('clear-run-override')"
              @go-settings="pickerOpen = false; emit('go-settings', $event)"
            />
          </div>

          <button
            type="button"
            class="btn btn-primary"
            :disabled="!canSubmit"
            @click="handleSubmit"
          >
            {{ submitting ? '正在启动…' : '开始分析' }}
          </button>
        </div>
      </div>

      <div class="home-starters" aria-label="示例问题">
        <button
          v-for="(ex, idx) in activeMeta.examples"
          :key="`${selectedAgent}-${idx}`"
          type="button"
          class="starter-pill"
          :disabled="submitting || !activeAvailable"
          @click="fillExample(ex)"
        >
          {{ ex.label }}
        </button>
      </div>
      </template>

      <div class="home-group">
        <h3>
          {{ activeSpace === 'ops' ? '运营专项' : '选品专项' }}
          <small>{{ activeSpace === 'ops' ? '各专项保持独立流程与口径' : '①② 各自独立，互不读取结果' }}</small>
        </h3>
        <div class="home-cards" role="group" aria-label="选择分析方式">
          <button
            v-for="card in spaceAgentCards"
            :key="card.id"
            type="button"
            class="acard"
            :aria-pressed="!isPackageSelected && activeMeta.id === card.id ? 'true' : 'false'"
            :aria-disabled="isAvailable(card.id) ? undefined : 'true'"
            :disabled="!isAvailable(card.id)"
            @click="selectCard(card.id)"
          >
            <div class="acard-hd">
              <strong>{{ card.name }}</strong>
              <span v-if="!isAvailable(card.id)" class="chip chip-warn">未配置</span>
            </div>
            <span class="acard-desc">{{ card.desc }}</span>
            <div class="acard-foot">
              <span class="chip">{{ card.group }}</span>
            </div>
          </button>

          <button
            v-if="activeSpace === 'ops'"
            type="button"
            class="acard"
            @click="emit('open-internal-data')"
          >
            <div class="acard-hd">
              <strong>内部数据查询</strong>
              <span
                class="chip"
                :class="jijiaState === 'unconfigured' || jijiaState === 'unavailable' ? 'chip-warn' : 'chip-brand'"
              >
                {{ jijiaChipText }}
              </span>
            </div>
            <span class="acard-desc">
              支持单查内部库、单查积加，或两边一起查询对照；结果在右侧面板上下分块展示，不合并求和。
            </span>
            <div class="acard-foot">
              <span class="chip">只读 · 0 付费</span>
              <span class="tag">内部库</span>
              <span class="tag">积加 MCP</span>
            </div>
          </button>
        </div>
      </div>

      <div v-if="activeSpace === 'ops' || spacePackages.length > 0" class="home-group">
        <div class="home-pkg-sec-hd">
          <h3>已启用功能包 <small>按固定口径只读分析，不调用付费服务</small></h3>
          <button type="button" class="btn btn-ghost btn-sm" @click="emit('open-packages')">
            管理功能包
          </button>
        </div>

        <div v-if="packagesError" class="inline-banner is-err" role="alert">
          <span>功能包暂不可用：{{ packagesError }}</span>
        </div>

        <div v-else-if="packagesLoading && spacePackages.length === 0" class="home-pkg-empty" role="status">
          正在加载已启用功能包…
        </div>

        <div v-else-if="spacePackages.length === 0" class="home-pkg-empty" role="status">
          <span>当前空间还没有已启用的功能包。可在“功能包”中载入内置示例或上传 JSON 文件试跑启用。</span>
          <button type="button" class="btn btn-sm" @click="emit('open-packages')">
            导入示例 / 管理功能包
          </button>
        </div>

        <div v-else class="home-cards" role="group" aria-label="选择已启用功能包">
          <button
            v-for="pkg in spacePackages"
            :key="pkg.id"
            type="button"
            class="acard"
            :aria-pressed="isPackageSelected && selectedPackage?.id === pkg.id ? 'true' : 'false'"
            @click="selectPackageCard(pkg.id)"
          >
            <div class="acard-hd">
              <strong>{{ pkg.title }}</strong>
              <span v-if="(activeVersionOf(pkg)?.delayed.length ?? 0) > 0" class="chip chip-warn">
                数据延迟
              </span>
            </div>
            <span class="acard-desc">
              {{ activeVersionOf(pkg)?.manifest.description || '按固定口径读取系统数据并生成报告。' }}
            </span>
            <div class="acard-foot">
              <span class="chip">功能包</span>
              <span class="tag">第 {{ pkg.activeVersion }} 版</span>
              <span class="tag">只读</span>
            </div>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.home-pkg-launch {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.home-pkg-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.home-pkg-desc {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.home-pkg-warn {
  font-size: var(--yfn-fs-xs);
}

.home-pkg-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 10px;
}

.home-pkg-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.home-pkg-lbl {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
}

.home-pkg-range {
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.home-pkg-ferr {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-rose-hi);
}

.home-pkg-sources {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  min-width: 0;
}

.home-pkg-sec-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.home-pkg-sec-hd h3 {
  margin: 0;
}

.home-pkg-empty {
  padding: 12px 14px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

@media (max-width: 600px) {
  .home-pkg-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
