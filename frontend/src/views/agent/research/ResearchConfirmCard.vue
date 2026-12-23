<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type {
  ResearchCategoryDraft,
  ResearchDepth,
  ResearchDraftPatch,
  ResearchProductDraft,
  ResearchSession,
} from './useResearchAgent'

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
    session: ResearchSession
    pending?: boolean
  }>(),
  {
    pending: false,
  },
)

const emit = defineEmits<{
  (e: 'edit', patch: ResearchDraftPatch): void
  (e: 'confirm', useExistingOnly: boolean): void
}>()

const DEPTH_OPTIONS: ReadonlyArray<{ value: ResearchDepth; label: string }> = [
  { value: 'basic', label: '基础' },
  { value: 'standard', label: '标准' },
  { value: 'advanced', label: '加强' },
]

const FIELD_META: Record<EditableField, { label: string; placeholder: string; hint?: string }> = {
  market: { label: '站点', placeholder: '输入站点代码，如 UK / US / DE' },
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

const editingField = ref<EditableField | null>(null)
const fieldInput = ref('')
const fieldError = ref('')

const isDisabled = computed(() => props.pending || props.session.state === 'running')
const isBlocked = computed(() => props.session.state === 'blocked')
const isRetryableTerminal = computed(
  () =>
    props.session.state === 'stopped' ||
    props.session.state === 'interrupted' ||
    props.session.state === 'failed',
)
const isCategory = computed(() => props.session.entry === 'category')
const categoryDraft = computed(() => props.session.draft as ResearchCategoryDraft)
const productDraft = computed(() => props.session.draft as ResearchProductDraft)

const hasGaps = computed(() => props.session.gaps.length > 0)
const confirmationVoid = computed(
  () =>
    props.session.confirmedRevision !== null &&
    props.session.confirmedRevision !== props.session.revision,
)

const authorizedCap = computed(() => props.session.estimate?.authorizedCap ?? 0)
const hasNewCallGap = computed(() => {
  if (hasGaps.value) return true
  const est = props.session.estimate?.estimatedNewCalls
  return typeof est === 'number' && est > authorizedCap.value
})

watch(
  () => [props.session.id, props.session.revision],
  () => {
    editingField.value = null
    fieldInput.value = ''
    fieldError.value = ''
  },
)

function displayText(value: string | null | undefined, emptyLabel = '未知'): string {
  return value && value.trim() !== '' ? value.trim() : emptyLabel
}

function hasListItems(items: readonly (string | number)[] | undefined): boolean {
  return Array.isArray(items) && items.some((s) => String(s).trim() !== '')
}

function hasTextValue(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim() !== ''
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

function selectDepth(depth: ResearchDepth): void {
  if (isDisabled.value || props.session.draft.depth === depth) return
  emit('edit', { depth })
}

function openFieldEditor(field: EditableField): void {
  if (isDisabled.value) return
  editingField.value = field
  fieldError.value = ''
  const d = props.session.draft
  if (field === 'market') fieldInput.value = d.market ?? ''
  else if (field === 'object') fieldInput.value = d.object ?? ''
  else if (field === 'node') fieldInput.value = categoryDraft.value.node?.path || categoryDraft.value.node?.id || ''
  else if (field === 'months') fieldInput.value = categoryDraft.value.months != null ? String(categoryDraft.value.months) : ''
  else if (field === 'topN') fieldInput.value = categoryDraft.value.topN != null ? String(categoryDraft.value.topN) : ''
  else if (field === 'keywords') fieldInput.value = (productDraft.value.keywords ?? []).join('、')
  else if (field === 'asins') fieldInput.value = (productDraft.value.asins ?? []).join('、')
  else if (field === 'lengths') fieldInput.value = (productDraft.value.lengths ?? []).join('、')
  else if (field === 'exclusions') fieldInput.value = (productDraft.value.exclusions ?? []).join('、')
  else if (field === 'supplementScope') fieldInput.value = productDraft.value.supplementScope ?? ''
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
  if (!field || isDisabled.value) return
  const trimmed = fieldInput.value.trim()
  fieldError.value = ''
  let patch: ResearchDraftPatch | null = null
  if (field === 'market') {
    patch = isCategory.value ? { market: trimmed || null, node: null } : { market: trimmed || null }
  } else if (field === 'object') {
    patch = isCategory.value ? { object: trimmed || null, node: null } : { object: trimmed || null }
  } else if (field === 'node') {
    patch = { object: trimmed || null, node: null }
  } else if (field === 'months') {
    if (trimmed === '') {
      patch = { months: null }
    } else if (/^\d+$/.test(trimmed) && Number(trimmed) > 0) {
      patch = { months: Number(trimmed) }
    } else {
      fieldError.value = '请输入正整数月数'
      return
    }
  } else if (field === 'topN') {
    if (trimmed === '') {
      patch = { topN: null }
    } else if (/^\d+$/.test(trimmed) && Number(trimmed) > 0) {
      patch = { topN: Number(trimmed) }
    } else {
      fieldError.value = '请输入正整数名次'
      return
    }
  } else if (field === 'keywords') patch = { keywords: splitTokens(trimmed) }
  else if (field === 'asins') patch = { asins: splitTokens(trimmed) }
  else if (field === 'lengths') patch = { lengths: splitTokens(trimmed) }
  else if (field === 'exclusions') patch = { exclusions: splitTokens(trimmed) }
  else if (field === 'supplementScope') patch = { supplementScope: trimmed || null }

  if (patch) emit('edit', patch)
  cancelFieldEditor()
}

function handlePrimaryConfirm(): void {
  if (isDisabled.value) return
  emit('confirm', hasGaps.value)
}
</script>

<template>
  <section
    class="ra-confirm-card"
    :class="{ 'is-has-gaps': hasGaps }"
    role="region"
    :aria-label="isCategory ? '类目调研范围确认' : '指定产品调研范围确认'"
  >
    <div v-if="confirmationVoid" class="ra-alert ra-alert--warn" role="status">
      <span>调研范围已修改，之前的确认已失效，请重新确认后再开始。</span>
    </div>

    <!-- 1. Scope First -->
    <div class="ra-cf-scope">
      <div class="ra-cf-row">
        <span class="ra-cf-row__label">调研对象</span>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-selected': !!session.draft.market }"
          :disabled="isDisabled"
          @click="openFieldEditor('market')"
        >
          <span>站点：{{ displayText(session.draft.market) }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-selected': !!session.draft.object }"
          :disabled="isDisabled"
          @click="openFieldEditor('object')"
        >
          <span>对象：{{ displayText(session.draft.object) }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
      </div>

      <div v-if="isCategory" class="ra-cf-row">
        <span class="ra-cf-row__label">类目范围</span>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-selected': !!categoryDraft.node }"
          :disabled="isDisabled"
          @click="openFieldEditor('node')"
        >
          <span>类目：{{ displayText(categoryDraft.node?.path || categoryDraft.node?.id) }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :disabled="isDisabled"
          @click="openFieldEditor('months')"
        >
          <span>时间：{{ categoryDraft.months != null ? `${categoryDraft.months} 个月` : '未知' }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :disabled="isDisabled"
          @click="openFieldEditor('topN')"
        >
          <span>榜单：{{ categoryDraft.topN != null ? `前 ${categoryDraft.topN} 名` : '未知' }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
      </div>

      <div v-else class="ra-cf-row">
        <span class="ra-cf-row__label">产品范围</span>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-optional-empty': !hasListItems(productDraft.keywords) }"
          :disabled="isDisabled"
          @click="openFieldEditor('keywords')"
        >
          <span>关键词：{{ displayList(productDraft.keywords, '未填') }}</span>
          <span class="ra-cf-pill__action">{{ hasListItems(productDraft.keywords) ? '修改' : '添加' }}</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-optional-empty': !hasListItems(productDraft.asins) }"
          :disabled="isDisabled"
          @click="openFieldEditor('asins')"
        >
          <span>参考 ASIN：{{ displayList(productDraft.asins, '未填') }}</span>
          <span class="ra-cf-pill__action">{{ hasListItems(productDraft.asins) ? '修改' : '添加' }}</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :disabled="isDisabled"
          @click="openFieldEditor('lengths')"
        >
          <span>对比规格：{{ displayList(productDraft.lengths) }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :disabled="isDisabled"
          @click="openFieldEditor('exclusions')"
        >
          <span>排除项：{{ displayList(productDraft.exclusions) }}</span>
          <span class="ra-cf-pill__action">修改</span>
        </button>
        <button
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-optional-empty': !hasTextValue(productDraft.supplementScope) }"
          :disabled="isDisabled"
          @click="openFieldEditor('supplementScope')"
        >
          <span>补充范围：{{ displayText(productDraft.supplementScope, '未填') }}</span>
          <span class="ra-cf-pill__action">{{ hasTextValue(productDraft.supplementScope) ? '修改' : '添加' }}</span>
        </button>
      </div>

      <div class="ra-cf-row">
        <span class="ra-cf-row__label">调研深度</span>
        <button
          v-for="opt in DEPTH_OPTIONS"
          :key="opt.value"
          type="button"
          class="ra-cf-pill"
          :class="{ 'is-selected': session.draft.depth === opt.value }"
          :aria-pressed="session.draft.depth === opt.value"
          :disabled="isDisabled"
          @click="selectDepth(opt.value)"
        >
          <span>{{ opt.label }}</span>
        </button>
        <span v-if="!session.draft.depth" class="ra-cf-unknown">当前：未知</span>
      </div>

      <form
        v-if="editingField"
        class="ra-cf-editor"
        @submit.prevent="commitFieldEditor"
      >
        <label class="ra-cf-editor__label" :for="`ra-cf-input-${editingField}`">
          修改{{ FIELD_META[editingField].label }}
        </label>
        <div class="ra-cf-editor__controls">
          <input
            :id="`ra-cf-input-${editingField}`"
            v-model="fieldInput"
            type="text"
            class="ra-cf-input"
            :placeholder="FIELD_META[editingField].placeholder"
            :disabled="isDisabled"
            @input="fieldError = ''"
            @keydown.esc.prevent="cancelFieldEditor"
          />
          <button type="submit" class="ra-btn ra-btn--primary" :disabled="isDisabled">应用</button>
          <button type="button" class="ra-btn" :disabled="isDisabled" @click="cancelFieldEditor">取消</button>
        </div>
        <div v-if="fieldError" class="ra-cf-editor__error" role="alert">{{ fieldError }}</div>
        <span v-if="FIELD_META[editingField].hint" class="ra-cf-editor__hint">
          {{ FIELD_META[editingField].hint }}
        </span>
      </form>
    </div>

    <!-- 2. Reusable / Estimated New / Fixed 0 Cap -->
    <div class="ra-cf-metrics">
      <div class="ra-cf-metric">
        <span class="ra-cf-metric__k">已有可用数据</span>
        <strong class="ra-cf-metric__v ra-num">{{ displayCount(session.estimate?.reusable) }}</strong>
      </div>
      <div class="ra-cf-metric" :class="{ 'ra-cf-metric--gap': hasNewCallGap }">
        <span class="ra-cf-metric__k">预计新增查询</span>
        <strong class="ra-cf-metric__v ra-num">{{ displayCount(session.estimate?.estimatedNewCalls) }}</strong>
      </div>
      <div class="ra-cf-metric">
        <span class="ra-cf-metric__k">本次可用额度（固定不可改）</span>
        <strong class="ra-cf-metric__v ra-num">{{ authorizedCap }} 次</strong>
      </div>
    </div>

    <!-- 3. Gaps -->
    <div v-if="hasGaps" class="ra-cf-gaps" role="region" aria-label="数据缺口说明">
      <div class="ra-cf-gaps__title">数据缺口（共 {{ session.gaps.length }} 项）</div>
      <ul class="ra-cf-gaps__list">
        <li v-for="(gap, idx) in session.gaps" :key="`${gap.evidenceSet}-${idx}`" class="ra-cf-gap-item">
          <div class="ra-cf-gap-item__head">
            <strong class="ra-cf-gap-item__label">{{ displayText(gap.label || gap.evidenceSet) }}</strong>
            <span class="ra-cf-gap-item__counts ra-num">
              需求 {{ displayScalar(gap.requested) }} / 已有 {{ displayScalar(gap.available) }}
            </span>
          </div>
          <div class="ra-cf-gap-item__reason">{{ displayText(gap.reason) }}</div>
        </li>
      </ul>
    </div>

    <!-- 4. Single Primary Action -->
    <div class="ra-cf-cta-bar">
      <span class="ra-cf-cta-note" :class="{ 'is-warn': hasGaps || isBlocked }">
        {{
          isBlocked
            ? '当前范围暂无可用已有数据，且本次可用额度固定为 0 次，请先修改上方调研范围。'
            : hasGaps
              ? '存在数据缺口且本次可用额度固定为 0 次，不会发起新付费查询。'
              : '已有数据已覆盖当前范围，确认后即可开始生成报告。'
        }}
      </span>
      <button
        v-if="!isBlocked"
        type="button"
        class="ra-btn ra-btn--primary"
        :disabled="isDisabled"
        @click="handlePrimaryConfirm"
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
  </section>
</template>

<style scoped>
.ra-cf-pill.is-optional-empty {
  border-style: dashed;
  border-color: var(--ba-line);
  background: var(--ba-panel);
  color: var(--ba-ink-3);
  font-weight: 500;
}
</style>
