<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  buildDefaultFormValues,
  buildOutboundParamPreview,
  describeZeroRowsNotice,
  formatCapabilityOptionLabel,
  formatCellValue,
  formatDisplayTime,
  formatEnumOptionLabel,
  normalizeFormParams,
  shouldShowEmptyEnumOption,
  type InternalCapability,
  type InternalDataSource,
  type InternalInputSpec,
  type InternalQueryMode,
  type SourceQuerySlot,
  type useInternalData,
} from './internalData'

type InternalDataClient = ReturnType<typeof useInternalData>

const props = withDefaults(
  defineProps<{
    client: InternalDataClient
    delayedDatasetKeys?: readonly string[]
  }>(),
  {
    delayedDatasetKeys: () => [],
  },
)

const emit = defineEmits<{
  (e: 'go-settings'): void
  (e: 'open-sources'): void
}>()

const mode = ref<InternalQueryMode>('internal')
const selectedInternalId = ref('')
const selectedInternalRevision = ref('')
const selectedJijiaId = ref('')
const selectedJijiaRevision = ref('')
const internalDraft = ref<Record<string, unknown>>({})
const jijiaDraft = ref<Record<string, unknown>>({})
const internalFieldErrors = ref<Record<string, string>>({})
const jijiaFieldErrors = ref<Record<string, string>>({})
const formBanner = ref('')

const selectedDiscoverModule = ref('')
const discoverOpen = ref(false)

const delayedSet = computed(() => new Set(props.delayedDatasetKeys))

const internalCaps = computed<readonly InternalCapability[]>(
  () => props.client.options.value?.internal ?? [],
)
const jijiaState = computed(() => props.client.options.value?.jijia.state ?? null)
const jijiaCaps = computed<readonly InternalCapability[]>(
  () => props.client.options.value?.jijia.capabilities ?? [],
)
const jijiaModules = computed(() => props.client.options.value?.jijia.modules ?? [])
const jijiaPreview = computed(() => props.client.options.value?.jijia.preview === true)

const selectedInternalCap = computed<InternalCapability | null>(
  () => internalCaps.value.find((item) => item.id === selectedInternalId.value) ?? null,
)
const selectedJijiaCap = computed<InternalCapability | null>(
  () => jijiaCaps.value.find((item) => item.id === selectedJijiaId.value) ?? null,
)

const jijiaRunnable = computed(
  () => jijiaState.value === 'ready' && jijiaCaps.value.length > 0 && selectedJijiaCap.value !== null,
)

const jijiaStateLabel = computed(() => {
  if (jijiaState.value === 'ready') return '已就绪'
  if (jijiaState.value === 'pendingApproval') return '待服务端开通'
  if (jijiaState.value === 'unconfigured') return '未配置'
  if (jijiaState.value === 'unavailable') return '暂不可用'
  return '未知'
})

const jijiaStateChipClass = computed(() => {
  if (jijiaState.value === 'ready') return 'chip-brand'
  if (jijiaState.value === 'pendingApproval' || jijiaState.value === 'unconfigured') return 'chip-warn'
  if (jijiaState.value === 'unavailable') return 'chip-danger'
  return ''
})

const showInternalPanel = computed(() => mode.value === 'internal' || mode.value === 'combo')
const showJijiaPanel = computed(() => mode.value === 'jijia' || mode.value === 'combo')

const outboundJijiaPreview = computed(() => {
  if (!selectedJijiaCap.value) return []
  return buildOutboundParamPreview(selectedJijiaCap.value.inputs, jijiaDraft.value)
})

const canReuseInternalInCombo = computed(() => {
  if (mode.value !== 'combo' || !selectedInternalCap.value) return false
  const checked = normalizeFormParams(selectedInternalCap.value.inputs, internalDraft.value)
  if (!checked.ok) return false
  return props.client.isSlotReusable('internal', selectedInternalCap.value, checked.params)
})

const anyQueryLoading = computed(
  () => props.client.slots.internal.loading || props.client.slots.jijia.loading,
)

function isInternalDelayed(capabilityId: string | null): boolean {
  return Boolean(capabilityId && delayedSet.value.has(capabilityId))
}

function syncCapabilitiesFromOptions(): void {
  const ints = internalCaps.value
  const prevIntId = selectedInternalId.value
  const prevIntRev = selectedInternalRevision.value
  const intSlot = props.client.slots.internal
  const matchedInt = ints.find((c) => c.id === prevIntId) ?? ints[0] ?? null
  if (!matchedInt) {
    selectedInternalId.value = ''
    selectedInternalRevision.value = ''
    internalDraft.value = {}
    internalFieldErrors.value = {}
    props.client.invalidateSource('internal')
  } else if (matchedInt.id !== prevIntId || matchedInt.revision !== prevIntRev) {
    selectedInternalId.value = matchedInt.id
    selectedInternalRevision.value = matchedInt.revision
    internalDraft.value = buildDefaultFormValues(matchedInt.inputs)
    internalFieldErrors.value = {}
    props.client.invalidateSource('internal')
  } else if (
    intSlot.capabilityId !== null &&
    (intSlot.capabilityId !== matchedInt.id || intSlot.capabilityRevision !== matchedInt.revision)
  ) {
    props.client.invalidateSource('internal')
  }

  const jjs = jijiaState.value === 'ready' ? jijiaCaps.value : []
  const prevJjId = selectedJijiaId.value
  const prevJjRev = selectedJijiaRevision.value
  const jjSlot = props.client.slots.jijia
  const matchedJj = jjs.find((c) => c.id === prevJjId) ?? jjs[0] ?? null
  if (!matchedJj) {
    selectedJijiaId.value = ''
    selectedJijiaRevision.value = ''
    jijiaDraft.value = {}
    jijiaFieldErrors.value = {}
    props.client.invalidateSource('jijia')
  } else if (matchedJj.id !== prevJjId || matchedJj.revision !== prevJjRev) {
    selectedJijiaId.value = matchedJj.id
    selectedJijiaRevision.value = matchedJj.revision
    jijiaDraft.value = buildDefaultFormValues(matchedJj.inputs)
    jijiaFieldErrors.value = {}
    props.client.invalidateSource('jijia')
  } else if (
    jjSlot.capabilityId !== null &&
    (jjSlot.capabilityId !== matchedJj.id || jjSlot.capabilityRevision !== matchedJj.revision)
  ) {
    props.client.invalidateSource('jijia')
  }

  const mods = jijiaModules.value
  if (mods.length > 0 && !mods.some((m) => m.id === selectedDiscoverModule.value)) {
    selectedDiscoverModule.value = mods[0]!.id
  } else if (mods.length === 0) {
    selectedDiscoverModule.value = ''
  }

  if (jijiaState.value === 'pendingApproval') {
    discoverOpen.value = true
  }
}

watch(
  () => props.client.options.value,
  () => {
    syncCapabilitiesFromOptions()
  },
  { immediate: true },
)

function selectMode(next: InternalQueryMode): void {
  if (mode.value === next) return
  mode.value = next
  formBanner.value = ''
  internalFieldErrors.value = {}
  jijiaFieldErrors.value = {}
}

function onSelectInternalCap(event: Event): void {
  const nextId = (event.target as HTMLSelectElement).value
  selectedInternalId.value = nextId
  const cap = internalCaps.value.find((c) => c.id === nextId) ?? null
  selectedInternalRevision.value = cap?.revision ?? ''
  internalDraft.value = cap ? buildDefaultFormValues(cap.inputs) : {}
  internalFieldErrors.value = {}
  formBanner.value = ''
  props.client.invalidateSource('internal')
}

function onSelectJijiaCap(event: Event): void {
  const nextId = (event.target as HTMLSelectElement).value
  selectedJijiaId.value = nextId
  const cap = jijiaCaps.value.find((c) => c.id === nextId) ?? null
  selectedJijiaRevision.value = cap?.revision ?? ''
  jijiaDraft.value = cap ? buildDefaultFormValues(cap.inputs) : {}
  jijiaFieldErrors.value = {}
  formBanner.value = ''
  props.client.invalidateSource('jijia')
}

function updateDraftField(source: InternalDataSource, fieldId: string, value: unknown): void {
  formBanner.value = ''
  if (source === 'internal') {
    internalDraft.value = { ...internalDraft.value, [fieldId]: value }
    if (internalFieldErrors.value[fieldId]) {
      const next = { ...internalFieldErrors.value }
      delete next[fieldId]
      internalFieldErrors.value = next
    }
    props.client.invalidateSource('internal')
    return
  }
  jijiaDraft.value = { ...jijiaDraft.value, [fieldId]: value }
  if (jijiaFieldErrors.value[fieldId]) {
    const next = { ...jijiaFieldErrors.value }
    delete next[fieldId]
    jijiaFieldErrors.value = next
  }
  props.client.invalidateSource('jijia')
}

function enumSelectedIndex(field: InternalInputSpec, draft: Record<string, unknown>): number {
  const opts = field.options ?? []
  const current = draft[field.id]
  if (current === '' || current === null || current === undefined) return -1
  return opts.findIndex((opt) => opt === current || String(opt) === String(current))
}

function onEnumChange(source: InternalDataSource, field: InternalInputSpec, event: Event): void {
  const raw = (event.target as HTMLSelectElement).value
  if (raw === '-1') {
    updateDraftField(source, field.id, '')
    return
  }
  const idx = Number(raw)
  const opts = field.options ?? []
  if (idx >= 0 && idx < opts.length) {
    updateDraftField(source, field.id, opts[idx]!)
  }
}

function onBooleanChange(source: InternalDataSource, field: InternalInputSpec, event: Event): void {
  const raw = (event.target as HTMLSelectElement).value
  if (raw === '') updateDraftField(source, field.id, '')
  else updateDraftField(source, field.id, raw === 'true')
}

function onTextInput(source: InternalDataSource, field: InternalInputSpec, event: Event): void {
  const raw = (event.target as HTMLInputElement | HTMLTextAreaElement).value
  updateDraftField(source, field.id, raw)
}

function formatOptionLabel(opt: string | number): string {
  return formatEnumOptionLabel(opt)
}

function inputTypeBadge(type: InternalInputSpec['type']): string {
  if (type === 'string[]') return '多项文本'
  if (type === 'integer[]') return '多个整数'
  if (type === 'integer') return '整数'
  if (type === 'number') return '数值'
  if (type === 'date') return '日期'
  if (type === 'boolean') return '是/否'
  if (type === 'enum') return '选项'
  return '文本'
}

async function handleRunInternalOnly(): Promise<void> {
  const cap = selectedInternalCap.value
  if (!cap) return
  formBanner.value = ''
  const checked = normalizeFormParams(cap.inputs, internalDraft.value)
  if (!checked.ok) {
    internalFieldErrors.value = checked.errors
    formBanner.value = '请先检查并补全内部库查询参数'
    return
  }
  internalFieldErrors.value = {}
  await props.client.runSingleQuery('internal', { capability: cap, params: checked.params })
}

async function handleRunJijiaOnly(): Promise<void> {
  const cap = selectedJijiaCap.value
  if (!cap || !jijiaRunnable.value) return
  formBanner.value = ''
  const checked = normalizeFormParams(cap.inputs, jijiaDraft.value)
  if (!checked.ok) {
    jijiaFieldErrors.value = checked.errors
    formBanner.value = '请先检查并补全积加查询参数'
    return
  }
  jijiaFieldErrors.value = {}
  await props.client.runSingleQuery('jijia', { capability: cap, params: checked.params })
}

async function handleRunCombo(reuseInternal: boolean): Promise<void> {
  const intCap = selectedInternalCap.value
  const jjCap = selectedJijiaCap.value
  if (!intCap || !jjCap || !jijiaRunnable.value) return
  formBanner.value = ''
  const intCheck = normalizeFormParams(intCap.inputs, internalDraft.value)
  const jjCheck = normalizeFormParams(jjCap.inputs, jijiaDraft.value)
  internalFieldErrors.value = intCheck.ok ? {} : intCheck.errors
  jijiaFieldErrors.value = jjCheck.ok ? {} : jjCheck.errors
  if (!intCheck.ok || !jjCheck.ok) {
    formBanner.value = '请先检查并补全两侧标红参数'
    return
  }
  await props.client.runComboQuery(
    { capability: intCap, params: intCheck.params },
    { capability: jjCap, params: jjCheck.params },
    { reuseInternal },
  )
}

async function handleRefreshOptions(): Promise<void> {
  formBanner.value = ''
  if (props.client.slots.internal.error) props.client.invalidateSource('internal')
  if (props.client.slots.jijia.error) props.client.invalidateSource('jijia')
  await props.client.loadOptions()
}

async function handleDiscover(): Promise<void> {
  if (!selectedDiscoverModule.value || props.client.discoverLoading.value) return
  await props.client.discoverTools(selectedDiscoverModule.value)
}

function resultStateChip(slot: SourceQuerySlot): { text: string; cls: string } | null {
  const st = slot.result?.state
  if (!st) return null
  if (st === 'ok') return { text: '已返回', cls: 'chip-brand' }
  if (st === 'empty') return { text: '无匹配数据', cls: '' }
  return { text: '数据不完整', cls: 'chip-warn' }
}

function slotNeedsRefresh(slot: SourceQuerySlot): boolean {
  return slot.errorCode === 'revisionConflict' || slot.errorCode === 'conflict' || slot.error.includes('已更新')
}

onMounted(() => {
  if (!props.client.optionsLoaded.value && !props.client.optionsLoading.value) {
    void props.client.loadOptions()
  }
})
</script>

<template>
  <section class="settings-stage id-stage" aria-label="内部数据查询">
    <div class="id-box">
      <!-- Top Mode Bar & Guardrail Summary -->
      <div class="id-top-bar">
        <div class="seg" role="tablist" aria-label="切换查询来源">
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="mode === 'internal' ? 'true' : 'false'"
            @click="selectMode('internal')"
          >
            内部库
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="mode === 'jijia' ? 'true' : 'false'"
            @click="selectMode('jijia')"
          >
            积加 MCP
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="mode === 'combo' ? 'true' : 'false'"
            @click="selectMode('combo')"
          >
            组合查询
          </button>
        </div>

        <div class="ctl-grp">
          <span v-if="jijiaPreview" class="chip chip-warn">积加：模拟数据</span>
          <span v-else-if="jijiaState" class="chip" :class="jijiaStateChipClass">
            积加：{{ jijiaStateLabel }}
          </span>
          <button
            type="button"
            class="btn btn-sm"
            :disabled="client.optionsLoading.value"
            @click="handleRefreshOptions"
          >
            {{ client.optionsLoading.value ? '刷新中…' : '刷新目录' }}
          </button>
        </div>
      </div>

      <!-- Concise Jijia Notice (details live in Settings / Data Sources) -->
      <div v-if="mode !== 'internal' && jijiaState === 'ready'" class="inline-banner id-guard" role="status">
        <span>积加免费只读，全 ERP 共 60 次/分；不会把内部库结果发给积加。</span>
      </div>

      <div v-if="client.optionsError.value" class="inline-banner is-err" role="alert">
        <span>{{ client.optionsError.value }}</span>
        <div class="ctl-grp">
          <button type="button" class="btn btn-sm" :disabled="client.optionsLoading.value" @click="handleRefreshOptions">
            重试
          </button>
        </div>
      </div>

      <div v-if="formBanner" class="inline-banner is-err" role="alert">
        <span>{{ formBanner }}</span>
      </div>

      <div v-if="client.optionsLoading.value && !client.options.value" class="id-empty" role="status">
        正在加载可查询列表…
      </div>

      <template v-else-if="client.options.value">
        <!-- Query Forms Area -->
        <div class="id-forms" :class="{ 'is-dual': mode === 'combo' }">
          <!-- Internal DB Query Card -->
          <section v-if="showInternalPanel" class="id-panel id-panel--db" aria-label="内部库查询条件">
            <header class="id-panel-hd">
              <div class="ctl-grp">
                <span class="chip chip-brand">来源：内部库</span>
                <strong>内部数据集</strong>
                <span v-if="isInternalDelayed(selectedInternalId)" class="chip chip-warn">数据延迟</span>
              </div>
              <span v-if="canReuseInternalInCombo" class="tag tag-brand">已查可复用</span>
            </header>

            <div class="id-panel-body">
              <div v-if="internalCaps.length === 0" class="id-muted">
                当前暂无可查询的内部数据集。
              </div>

              <template v-else>
                <div class="id-field">
                  <label for="id-internal-cap" class="id-lbl">选择数据集</label>
                  <select
                    id="id-internal-cap"
                    class="field-select"
                    :value="selectedInternalId"
                    :disabled="client.slots.internal.loading"
                    @change="onSelectInternalCap"
                  >
                    <option v-for="cap in internalCaps" :key="cap.id" :value="cap.id">
                      {{ formatCapabilityOptionLabel(cap, internalCaps) }}
                    </option>
                  </select>
                </div>

                <p v-if="selectedInternalCap?.description" class="id-desc">
                  {{ selectedInternalCap.description }}
                </p>

                <div v-if="selectedInternalCap && selectedInternalCap.inputs.length > 0" class="id-field-grid">
                  <div v-for="field in selectedInternalCap.inputs" :key="field.id" class="id-field">
                    <label :for="`id-int-${field.id}`" class="id-lbl">
                      <span>{{ field.label }}<span v-if="field.required" class="id-req">*</span></span>
                      <span class="id-type-hint">{{ inputTypeBadge(field.type) }}</span>
                    </label>

                    <select
                      v-if="field.type === 'enum'"
                      :id="`id-int-${field.id}`"
                      class="field-select"
                      :value="enumSelectedIndex(field, internalDraft)"
                      :disabled="client.slots.internal.loading"
                      @change="onEnumChange('internal', field, $event)"
                    >
                      <option v-if="field.required && enumSelectedIndex(field, internalDraft) === -1" value="-1" disabled>
                        请选择
                      </option>
                      <option v-else-if="shouldShowEmptyEnumOption(field)" value="-1">
                        使用默认
                      </option>
                      <option v-for="(opt, idx) in field.options ?? []" :key="`${field.id}-${idx}`" :value="idx">
                        {{ formatOptionLabel(opt) }}
                      </option>
                    </select>

                    <select
                      v-else-if="field.type === 'boolean'"
                      :id="`id-int-${field.id}`"
                      class="field-select"
                      :value="internalDraft[field.id] === true ? 'true' : internalDraft[field.id] === false ? 'false' : ''"
                      :disabled="client.slots.internal.loading"
                      @change="onBooleanChange('internal', field, $event)"
                    >
                      <option v-if="!field.required && typeof field.default !== 'boolean'" value="">使用默认</option>
                      <option value="true">是</option>
                      <option value="false">否</option>
                    </select>

                    <input
                      v-else-if="field.type === 'integer'"
                      :id="`id-int-${field.id}`"
                      type="number"
                      step="1"
                      class="field-input num"
                      :value="internalDraft[field.id] ?? ''"
                      :disabled="client.slots.internal.loading"
                      :placeholder="field.help || '输入整数'"
                      @input="onTextInput('internal', field, $event)"
                    />

                    <input
                      v-else-if="field.type === 'number'"
                      :id="`id-int-${field.id}`"
                      type="number"
                      step="any"
                      class="field-input num"
                      :value="internalDraft[field.id] ?? ''"
                      :disabled="client.slots.internal.loading"
                      :placeholder="field.help || '输入数值'"
                      @input="onTextInput('internal', field, $event)"
                    />

                    <input
                      v-else-if="field.type === 'date'"
                      :id="`id-int-${field.id}`"
                      type="date"
                      class="field-input num"
                      :value="internalDraft[field.id] ?? ''"
                      :disabled="client.slots.internal.loading"
                      @input="onTextInput('internal', field, $event)"
                    />

                    <input
                      v-else
                      :id="`id-int-${field.id}`"
                      type="text"
                      class="field-input"
                      :value="internalDraft[field.id] ?? ''"
                      :disabled="client.slots.internal.loading"
                      :placeholder="field.help || (field.type === 'string[]' ? '多项用逗号分隔' : field.type === 'integer[]' ? '多个整数用逗号分隔' : '')"
                      @input="onTextInput('internal', field, $event)"
                    />

                    <span v-if="field.help && !internalFieldErrors[field.id]" class="id-help">{{ field.help }}</span>
                    <span v-if="internalFieldErrors[field.id]" class="id-ferr" role="alert">
                      {{ internalFieldErrors[field.id] }}
                    </span>
                  </div>
                </div>
                <div v-else class="id-muted">该数据集无需额外筛选参数，可直接查询。</div>
              </template>
            </div>

            <footer v-if="mode === 'internal'" class="id-panel-foot">
              <span class="id-foot-note">只查内部库，不调用外部服务</span>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="!selectedInternalCap || client.slots.internal.loading"
                @click="handleRunInternalOnly"
              >
                {{ client.slots.internal.loading ? '查询中…' : '查询内部库' }}
              </button>
            </footer>
          </section>

          <!-- Jijia MCP Query Card -->
          <section v-if="showJijiaPanel" class="id-panel id-panel--jj" aria-label="积加只读查询条件">
            <header class="id-panel-hd">
              <div class="ctl-grp">
                <span class="chip id-chip-jj">来源：积加 MCP</span>
                <strong>积加自有只读</strong>
                <span v-if="jijiaPreview" class="chip chip-warn">模拟数据</span>
                <span v-else class="chip" :class="jijiaStateChipClass">{{ jijiaStateLabel }}</span>
              </div>
              <button
                v-if="jijiaModules.length > 0 && jijiaState !== 'unconfigured'"
                type="button"
                class="btn btn-ghost btn-sm"
                :aria-expanded="discoverOpen ? 'true' : 'false'"
                @click="discoverOpen = !discoverOpen"
              >
                {{ discoverOpen ? '收起工具列表' : '查看模块工具' }}
              </button>
            </header>

            <div class="id-panel-body">
              <!-- Unconfigured Explanation & Entry -->
              <div v-if="jijiaState === 'unconfigured'" class="inline-banner" role="status">
                <strong>积加只读账号未配置</strong>
                <span>
                  请由管理员在经营台服务端配置积加只读账号（不在系统 MCP 密钥页配置）。未配置时仍可正常查询内部库。
                </span>
                <div class="ctl-grp">
                  <button type="button" class="btn btn-sm" @click="emit('go-settings')">查看权限说明</button>
                  <button type="button" class="btn btn-ghost btn-sm" @click="emit('open-sources')">查看数据来源</button>
                </div>
              </div>

              <!-- Unavailable Explanation -->
              <div v-else-if="jijiaState === 'unavailable'" class="inline-banner is-err" role="alert">
                <strong>积加暂时连不上</strong>
                <span>当前无法连接积加服务，不影响查询内部库。</span>
                <div class="ctl-grp">
                  <button type="button" class="btn btn-sm" :disabled="client.optionsLoading.value" @click="handleRefreshOptions">
                    重新检测
                  </button>
                </div>
              </div>

              <!-- Pending Approval Explanation -->
              <div v-else-if="jijiaState === 'pendingApproval'" class="inline-banner is-info" role="status">
                <strong>等待服务端开通可用工具</strong>
                <span>
                  可在下方按模块查看工具名与参数，交由管理员在经营台服务端授权（本页不能直接开通或填写密钥）。
                </span>
              </div>

              <!-- Ready Tool Selector & Dynamic Form -->
              <template v-if="jijiaState === 'ready'">
                <div v-if="jijiaCaps.length === 0" class="id-muted">
                  当前尚未开通积加只读工具，可点右上角「查看模块工具」核对后在服务端授权。
                </div>

                <template v-else>
                  <div class="id-field">
                    <label for="id-jijia-cap" class="id-lbl">选择积加工具</label>
                    <select
                      id="id-jijia-cap"
                      class="field-select"
                      :value="selectedJijiaId"
                      :disabled="client.slots.jijia.loading"
                      @change="onSelectJijiaCap"
                    >
                      <option v-for="cap in jijiaCaps" :key="cap.id" :value="cap.id">
                        {{ formatCapabilityOptionLabel(cap, jijiaCaps) }}
                      </option>
                    </select>
                  </div>

                  <p v-if="selectedJijiaCap?.description" class="id-desc">
                    {{ selectedJijiaCap.description }}
                  </p>

                  <div v-if="selectedJijiaCap && selectedJijiaCap.inputs.length > 0" class="id-field-grid">
                    <div v-for="field in selectedJijiaCap.inputs" :key="field.id" class="id-field">
                      <label :for="`id-jj-${field.id}`" class="id-lbl">
                        <span>{{ field.label }}<span v-if="field.required" class="id-req">*</span></span>
                        <span class="id-type-hint">{{ inputTypeBadge(field.type) }}</span>
                      </label>

                      <select
                        v-if="field.type === 'enum'"
                        :id="`id-jj-${field.id}`"
                        class="field-select"
                        :value="enumSelectedIndex(field, jijiaDraft)"
                        :disabled="client.slots.jijia.loading"
                        @change="onEnumChange('jijia', field, $event)"
                      >
                        <option v-if="field.required && enumSelectedIndex(field, jijiaDraft) === -1" value="-1" disabled>
                          请选择
                        </option>
                        <option v-else-if="shouldShowEmptyEnumOption(field)" value="-1">
                          使用默认
                        </option>
                        <option v-for="(opt, idx) in field.options ?? []" :key="`${field.id}-${idx}`" :value="idx">
                          {{ formatOptionLabel(opt) }}
                        </option>
                      </select>

                      <select
                        v-else-if="field.type === 'boolean'"
                        :id="`id-jj-${field.id}`"
                        class="field-select"
                        :value="jijiaDraft[field.id] === true ? 'true' : jijiaDraft[field.id] === false ? 'false' : ''"
                        :disabled="client.slots.jijia.loading"
                        @change="onBooleanChange('jijia', field, $event)"
                      >
                        <option v-if="!field.required && typeof field.default !== 'boolean'" value="">使用默认</option>
                        <option value="true">是</option>
                        <option value="false">否</option>
                      </select>

                      <input
                        v-else-if="field.type === 'integer'"
                        :id="`id-jj-${field.id}`"
                        type="number"
                        step="1"
                        class="field-input num"
                        :value="jijiaDraft[field.id] ?? ''"
                        :disabled="client.slots.jijia.loading"
                        :placeholder="field.help || '输入整数'"
                        @input="onTextInput('jijia', field, $event)"
                      />

                      <input
                        v-else-if="field.type === 'number'"
                        :id="`id-jj-${field.id}`"
                        type="number"
                        step="any"
                        class="field-input num"
                        :value="jijiaDraft[field.id] ?? ''"
                        :disabled="client.slots.jijia.loading"
                        :placeholder="field.help || '输入数值'"
                        @input="onTextInput('jijia', field, $event)"
                      />

                      <input
                        v-else-if="field.type === 'date'"
                        :id="`id-jj-${field.id}`"
                        type="date"
                        class="field-input num"
                        :value="jijiaDraft[field.id] ?? ''"
                        :disabled="client.slots.jijia.loading"
                        @input="onTextInput('jijia', field, $event)"
                      />

                      <input
                        v-else
                        :id="`id-jj-${field.id}`"
                        type="text"
                        class="field-input"
                        :value="jijiaDraft[field.id] ?? ''"
                        :disabled="client.slots.jijia.loading"
                        :placeholder="field.help || (field.type === 'string[]' ? '多项用逗号分隔' : field.type === 'integer[]' ? '多个整数用逗号分隔' : '')"
                        @input="onTextInput('jijia', field, $event)"
                      />

                      <span v-if="field.help && !jijiaFieldErrors[field.id]" class="id-help">{{ field.help }}</span>
                      <span v-if="jijiaFieldErrors[field.id]" class="id-ferr" role="alert">
                        {{ jijiaFieldErrors[field.id] }}
                      </span>
                    </div>
                  </div>
                  <div v-else class="id-muted">该积加工具无需额外参数。</div>

                  <!-- Outbound Conditions Preview -->
                  <div class="id-outbound-box" aria-label="本次填写的条件">
                    <div class="id-outbound-hd">
                      <strong>本次填写的条件</strong>
                      <span>积加还会使用管理员设置的固定条件，不会发送内部库结果</span>
                    </div>
                    <div v-if="outboundJijiaPreview.length === 0" class="id-outbound-empty">
                      未填写筛选条件（积加仍会使用管理员设置的固定条件）。
                    </div>
                    <div v-else class="id-outbound-tags">
                      <span v-for="item in outboundJijiaPreview" :key="item.id" class="tag">
                        {{ item.label }}：{{ item.valueText }}
                      </span>
                    </div>
                  </div>
                </template>
              </template>

              <!-- On-Demand Tool Discovery Panel -->
              <div
                v-if="discoverOpen && jijiaModules.length > 0 && jijiaState !== 'unconfigured'"
                class="id-discover-box"
                aria-label="查看积加模块工具"
              >
                <div class="id-discover-hd">
                  <strong>查看积加模块工具</strong>
                  <span class="id-muted">仅列出工具名与参数供服务端授权，不会执行查询</span>
                </div>

                <div class="id-discover-ctrl">
                  <select
                    v-model="selectedDiscoverModule"
                    class="field-select id-discover-sel"
                    :disabled="client.discoverLoading.value"
                    aria-label="选择积加模块"
                  >
                    <option v-for="mod in jijiaModules" :key="mod.id" :value="mod.id">
                      {{ mod.label }}
                    </option>
                  </select>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="!selectedDiscoverModule || client.discoverLoading.value"
                    @click="handleDiscover"
                  >
                    {{ client.discoverLoading.value ? '查看中…' : '查看该模块工具' }}
                  </button>
                </div>

                <div v-if="client.discoverError.value" class="inline-banner is-err" role="alert">
                  <span>{{ client.discoverError.value }}</span>
                </div>

                <div v-if="client.discoverResult.value" class="id-discover-res">
                  <div class="id-discover-meta">
                    <span>
                      模块 <code class="mono">{{ client.discoverModule.value }}</code> 共找到
                      <strong class="num">{{ client.discoverResult.value.tools.length }}</strong> 个工具
                    </span>
                    <span v-if="client.discoverResult.value.truncated" class="chip chip-warn">列表已截断</span>
                  </div>

                  <div v-if="client.discoverResult.value.tools.length === 0" class="id-muted">
                    该模块下未返回可用工具。
                  </div>

                  <ul v-else class="id-tool-list">
                    <li v-for="tool in client.discoverResult.value.tools" :key="tool.name" class="id-tool-item">
                      <div class="id-tool-top">
                        <code class="mono id-tool-name">{{ tool.name }}</code>
                        <span class="tag" :class="tool.approved ? 'tag-brand' : 'tag-warn'">
                          {{ tool.approved ? '已开通' : '待服务端开通' }}
                        </span>
                        <span v-if="tool.revision" class="tag mono id-tool-rev">{{ tool.revision }}</span>
                      </div>
                      <p v-if="tool.description" class="id-tool-desc">{{ tool.description }}</p>
                      <div v-if="tool.inputs && tool.inputs.length > 0" class="id-tool-params">
                        <span class="id-tool-plbl">参数：</span>
                        <span v-for="inp in tool.inputs" :key="inp.id" class="tag">
                          {{ inp.id }}（{{ inp.label }} · {{ inputTypeBadge(inp.type) }}{{ inp.required ? ' · 必填' : '' }}）
                        </span>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <footer v-if="mode === 'jijia'" class="id-panel-foot">
              <span class="id-foot-note">全 ERP 共 60 次/分</span>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="!jijiaRunnable || client.slots.jijia.loading"
                @click="handleRunJijiaOnly"
              >
                {{ client.slots.jijia.loading ? '查询中…' : '查询积加' }}
              </button>
            </footer>
          </section>
        </div>

        <!-- Combo Submit Action Bar -->
        <div v-if="mode === 'combo'" class="id-combo-bar">
          <div class="id-combo-note">
            <span v-if="canReuseInternalInCombo">
              内部库结果已查好，可直接「只补查积加」，不用重复查内部库；两边结果分开看，不要直接相加。
            </span>
            <span v-else>
              两边结果分开展示，互不影响，不要直接相加；空值显示“—”，不代表 0。
            </span>
          </div>
          <div class="ctl-grp">
            <button
              v-if="canReuseInternalInCombo"
              type="button"
              class="btn btn-primary"
              :disabled="!jijiaRunnable || anyQueryLoading"
              @click="handleRunCombo(true)"
            >
              {{ client.slots.jijia.loading ? '补查中…' : '只补查积加' }}
            </button>
            <button
              type="button"
              class="btn"
              :class="canReuseInternalInCombo ? '' : 'btn-primary'"
              :disabled="!selectedInternalCap || !jijiaRunnable || anyQueryLoading"
              @click="handleRunCombo(false)"
            >
              {{ anyQueryLoading ? '查询中…' : canReuseInternalInCombo ? '重查两边' : '一起查询' }}
            </button>
          </div>
        </div>

        <!-- Results Area (One Independent Card + Table Per Source; Stacked on Narrow Viewports) -->
        <div class="id-results" :class="{ 'is-dual': mode === 'combo' }">
          <!-- Internal Result Card -->
          <article v-if="showInternalPanel" class="id-res-card id-res-card--db" aria-label="内部库查询结果">
            <header class="id-res-hd">
              <div class="ctl-grp">
                <span class="chip chip-brand">来源：内部库</span>
                <strong>{{ client.slots.internal.capabilityLabel || selectedInternalCap?.label || '内部库' }}</strong>
                <span v-if="client.slots.internal.reused" class="tag tag-brand">复用已查</span>
                <span v-if="resultStateChip(client.slots.internal)" class="chip" :class="resultStateChip(client.slots.internal)!.cls">
                  {{ resultStateChip(client.slots.internal)!.text }}
                </span>
                <span v-if="client.slots.internal.result?.truncated" class="chip chip-warn">已截断</span>
                <span v-if="isInternalDelayed(client.slots.internal.capabilityId ?? selectedInternalId)" class="chip chip-warn">
                  数据延迟
                </span>
              </div>
              <span v-if="client.slots.internal.result" class="id-row-cnt num">
                {{ client.slots.internal.result.rows.length }} 行
              </span>
            </header>

            <div class="id-res-body">
              <div v-if="client.slots.internal.loading" class="id-empty" role="status">
                正在查询内部库…
              </div>

              <div v-else-if="client.slots.internal.error" class="inline-banner is-err" role="alert">
                <span>{{ client.slots.internal.error }}</span>
                <div v-if="slotNeedsRefresh(client.slots.internal)" class="ctl-grp">
                  <button type="button" class="btn btn-sm" @click="handleRefreshOptions">刷新目录</button>
                </div>
              </div>

              <div v-else-if="!client.slots.internal.result" class="id-empty">
                选好数据集并填好条件后点击查询。
              </div>

              <template v-else>
                <div class="id-meta-strip">
                  <span><strong>范围：</strong>{{ client.slots.internal.result.scope || '未标明' }}</span>
                  <span><strong>数据时间：</strong><span class="num">{{ formatDisplayTime(client.slots.internal.result.asOf) }}</span></span>
                  <span><strong>查询时间：</strong><span class="num">{{ formatDisplayTime(client.slots.internal.result.fetchedAt) }}</span></span>
                </div>

                <div v-if="client.slots.internal.result.gaps.length > 0" class="inline-banner id-gap-box" role="status">
                  <strong>数据缺口与口径提示：</strong>
                  <ul class="id-gap-list">
                    <li v-for="(gap, gIdx) in client.slots.internal.result.gaps" :key="gIdx">{{ gap }}</li>
                  </ul>
                </div>

                <div
                  v-if="client.slots.internal.result.rows.length === 0"
                  :class="describeZeroRowsNotice(client.slots.internal.result).isWarning ? 'inline-banner' : 'id-empty'"
                  :role="describeZeroRowsNotice(client.slots.internal.result).isWarning ? 'status' : undefined"
                >
                  {{ describeZeroRowsNotice(client.slots.internal.result).text }}
                </div>

                <div v-else class="id-table-wrap">
                  <table class="id-table">
                    <thead>
                      <tr>
                        <th v-for="col in client.slots.internal.result.columns" :key="col.id" scope="col">
                          {{ col.label }}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, rIdx) in client.slots.internal.result.rows" :key="rIdx">
                        <td
                          v-for="col in client.slots.internal.result.columns"
                          :key="col.id"
                          :class="{
                            'is-num': formatCellValue(row[col.id]).isNumeric,
                            'is-empty': formatCellValue(row[col.id]).isEmpty,
                          }"
                        >
                          {{ formatCellValue(row[col.id]).text }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </div>
          </article>

          <!-- Jijia Result Card -->
          <article v-if="showJijiaPanel" class="id-res-card id-res-card--jj" aria-label="积加查询结果">
            <header class="id-res-hd">
              <div class="ctl-grp">
                <span class="chip id-chip-jj">来源：积加 MCP</span>
                <strong>{{ client.slots.jijia.capabilityLabel || selectedJijiaCap?.label || '积加自有只读' }}</strong>
                <span v-if="jijiaPreview" class="chip chip-warn">模拟数据</span>
                <span v-if="resultStateChip(client.slots.jijia)" class="chip" :class="resultStateChip(client.slots.jijia)!.cls">
                  {{ resultStateChip(client.slots.jijia)!.text }}
                </span>
                <span v-if="client.slots.jijia.result?.truncated" class="chip chip-warn">已截断</span>
              </div>
              <span v-if="client.slots.jijia.result" class="id-row-cnt num">
                {{ client.slots.jijia.result.rows.length }} 行
              </span>
            </header>

            <div class="id-res-body">
              <div v-if="client.slots.jijia.loading" class="id-empty" role="status">
                正在查询积加…
              </div>

              <div v-else-if="client.slots.jijia.error" class="inline-banner is-err" role="alert">
                <span>{{ client.slots.jijia.error }}</span>
                <div v-if="slotNeedsRefresh(client.slots.jijia)" class="ctl-grp">
                  <button type="button" class="btn btn-sm" @click="handleRefreshOptions">刷新目录</button>
                </div>
              </div>

              <div v-else-if="!client.slots.jijia.result" class="id-empty">
                {{
                  jijiaRunnable
                    ? mode === 'combo' && canReuseInternalInCombo
                      ? '可点「只补查积加」补齐积加结果。'
                      : '选好工具并填好条件后点击查询。'
                    : '积加尚未就绪，就绪后可在此查看结果。'
                }}
              </div>

              <template v-else>
                <div class="id-meta-strip">
                  <span><strong>范围：</strong>{{ client.slots.jijia.result.scope || '未标明' }}</span>
                  <span><strong>数据时间：</strong><span class="num">{{ formatDisplayTime(client.slots.jijia.result.asOf) }}</span></span>
                  <span><strong>查询时间：</strong><span class="num">{{ formatDisplayTime(client.slots.jijia.result.fetchedAt) }}</span></span>
                </div>

                <div v-if="client.slots.jijia.result.gaps.length > 0" class="inline-banner id-gap-box" role="status">
                  <strong>数据缺口与口径提示：</strong>
                  <ul class="id-gap-list">
                    <li v-for="(gap, gIdx) in client.slots.jijia.result.gaps" :key="gIdx">{{ gap }}</li>
                  </ul>
                </div>

                <div
                  v-if="client.slots.jijia.result.rows.length === 0"
                  :class="describeZeroRowsNotice(client.slots.jijia.result).isWarning ? 'inline-banner' : 'id-empty'"
                  :role="describeZeroRowsNotice(client.slots.jijia.result).isWarning ? 'status' : undefined"
                >
                  {{ describeZeroRowsNotice(client.slots.jijia.result).text }}
                </div>

                <div v-else class="id-table-wrap">
                  <table class="id-table">
                    <thead>
                      <tr>
                        <th v-for="col in client.slots.jijia.result.columns" :key="col.id" scope="col">
                          {{ col.label }}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, rIdx) in client.slots.jijia.result.rows" :key="rIdx">
                        <td
                          v-for="col in client.slots.jijia.result.columns"
                          :key="col.id"
                          :class="{
                            'is-num': formatCellValue(row[col.id]).isNumeric,
                            'is-empty': formatCellValue(row[col.id]).isEmpty,
                          }"
                        >
                          {{ formatCellValue(row[col.id]).text }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </div>
          </article>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.id-stage {
  padding: 16px 20px 28px;
}

.id-box {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.id-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.id-guard {
  font-size: var(--yfn-fs-xs);
}

.id-forms,
.id-results {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

.id-forms.is-dual,
.id-results.is-dual {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.id-panel,
.id-res-card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.id-panel--db,
.id-res-card--db {
  border-top: 2px solid var(--yfn-brand-600);
}

.id-panel--jj,
.id-res-card--jj {
  border-top: 2px solid var(--yfn-whatif-600);
}

.id-chip-jj {
  color: var(--yfn-group-global-fg);
  border-color: var(--yfn-whatif-100);
  background: var(--yfn-whatif-50);
}

.id-panel-hd,
.id-res-hd {
  padding: 8px 12px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.id-panel-hd strong,
.id-res-hd strong {
  font-size: var(--yfn-fs-md);
  color: var(--yfn-text-primary);
}

.id-panel-body,
.id-res-body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.id-panel-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.id-foot-note {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-desc {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 10px;
}

.id-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.id-lbl {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.id-req {
  color: var(--yfn-rose-hi);
  margin-left: 2px;
}

.id-type-hint {
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.id-help {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.id-ferr {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-rose-hi);
}

.id-muted {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-outbound-box {
  padding: 8px 10px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-whatif-100);
  background: var(--yfn-whatif-50);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.id-outbound-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-outbound-hd strong {
  color: var(--yfn-group-global-fg);
}

.id-outbound-empty {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-outbound-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.id-discover-box {
  padding: 9px 10px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-border);
  background: var(--yfn-surface-panel);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.id-discover-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: var(--yfn-fs-xs);
}

.id-discover-ctrl {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.id-discover-sel {
  flex: 1 1 180px;
  width: auto;
}

.id-discover-res {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.id-discover-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-tool-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.id-tool-item {
  min-width: 0;
  padding: 7px 9px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.id-tool-top {
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.id-tool-name {
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  max-width: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.id-tool-top .id-tool-rev {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.id-tool-desc {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-tool-params {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  font-size: var(--yfn-fs-xs);
}

.id-tool-params .tag {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.id-tool-plbl {
  color: var(--yfn-text-muted);
}

.id-combo-bar {
  padding: 9px 12px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-brand-50);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.id-combo-note {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-primary);
  flex: 1 1 260px;
}

.id-row-cnt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.id-meta-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  padding: 6px 9px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-meta-strip strong {
  color: var(--yfn-text-primary);
}

.id-gap-box {
  font-size: var(--yfn-fs-xs);
}

.id-gap-list {
  margin: 2px 0 0 16px;
  padding: 0;
}

.id-empty {
  padding: 18px 12px;
  text-align: center;
  border: 1px dashed var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.id-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--yfn-table-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-table-row-bg);
}

.id-table {
  width: 100%;
  min-width: 360px;
  border-collapse: collapse;
  font-size: var(--yfn-fs-xs);
}

.id-table th,
.id-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  color: var(--yfn-text-body);
  white-space: nowrap;
}

.id-table th {
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-semibold);
}

.id-table tbody tr:last-child td {
  border-bottom: 0;
}

.id-table tbody tr:hover td {
  background: var(--yfn-table-row-hover);
}

.id-table td.is-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.id-table td.is-empty {
  color: var(--yfn-vs-missing-fg);
}

@media (max-width: 960px) {
  .id-forms.is-dual,
  .id-results.is-dual {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 600px) {
  .id-stage {
    padding: 12px;
  }
  .id-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
