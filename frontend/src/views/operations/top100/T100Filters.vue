<script setup lang="ts">
// Snapshot filters. The default is TODAY (the Shanghai business date from the server, never the browser clock); a single
// date or an inclusive range reads history. The draft is validated locally and applied explicitly, so an invalid or
// half-entered range never reaches the API. History is NOT restricted to the current configuration.
import { computed, ref, watch } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { Top100ProviderId } from '../../../types/operations'
import {
  TODAY_FILTER,
  TOP100_PROVIDERS,
  validateDateFilter,
  type CategoryChoice,
  type DateFilter,
  type DateMode,
  type FilterError,
} from './top100Format'

const props = defineProps<{
  /** Applied filter (single source of truth lives in the panel). */
  modelValue: DateFilter
  businessDate: string | null
  categoryConfigId: string | null
  providerId: Top100ProviderId | null
  /** Categories that actually appear in the history of this scope (not only the current configuration). */
  categories: CategoryChoice[]
  busy: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: DateFilter]
  'update:categoryConfigId': [value: string | null]
  'update:providerId': [value: Top100ProviderId | null]
}>()

const draft = ref<DateFilter>({ ...props.modelValue })
const rangeValue = ref<[string, string] | null>(props.modelValue.from && props.modelValue.to ? [props.modelValue.from, props.modelValue.to] : null)

watch(
  () => props.modelValue,
  (value) => {
    draft.value = { ...value }
    rangeValue.value = value.from && value.to ? [value.from, value.to] : null
  },
)

const error = computed<FilterError | null>(() => validateDateFilter(draft.value))
const dirty = computed(() => {
  const a = draft.value
  const b = props.modelValue
  return a.mode !== b.mode || a.date !== b.date || a.from !== b.from || a.to !== b.to
})

function setMode(value: string | number | boolean | undefined): void {
  const mode = value as DateMode
  if (mode === 'today') {
    draft.value = { ...TODAY_FILTER }
    rangeValue.value = null
    emit('update:modelValue', { ...TODAY_FILTER })
    return
  }
  draft.value = { mode, date: mode === 'date' ? draft.value.date : null, from: mode === 'range' ? draft.value.from : null, to: mode === 'range' ? draft.value.to : null }
}

function onDate(value: string | null): void {
  draft.value = { mode: 'date', date: value, from: null, to: null }
}

function onRange(value: [string, string] | null): void {
  rangeValue.value = value
  draft.value = { mode: 'range', date: null, from: value?.[0] ?? null, to: value?.[1] ?? null }
}

function apply(): void {
  if (error.value !== null) return
  emit('update:modelValue', { ...draft.value })
}

function reset(): void {
  emit('update:modelValue', { ...TODAY_FILTER })
}

function pick(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

const errorText = computed(() => (error.value ? t(`ops.t100.filter.${error.value}` as MessageKey) : null))
const showError = computed(() => error.value !== null && draft.value.mode !== 'today' && (draft.value.date !== null || draft.value.from !== null || draft.value.to !== null || dirty.value))
</script>

<template>
  <section class="t100f" :aria-label="t('ops.t100.filter.label')">
    <div class="t100f__row">
      <div class="t100f__field">
        <span class="t100f__name">{{ t('ops.t100.filter.label') }}</span>
        <el-radio-group :model-value="draft.mode" size="small" :disabled="busy" :aria-label="t('ops.t100.filter.label')" @update:model-value="setMode">
          <el-radio-button value="today">{{ t('ops.t100.filter.today') }}</el-radio-button>
          <el-radio-button value="date">{{ t('ops.t100.filter.date') }}</el-radio-button>
          <el-radio-button value="range">{{ t('ops.t100.filter.range') }}</el-radio-button>
        </el-radio-group>
      </div>

      <div v-if="draft.mode === 'date'" class="t100f__field">
        <el-date-picker
          :model-value="draft.date"
          type="date"
          size="small"
          value-format="YYYY-MM-DD"
          :clearable="false"
          :editable="false"
          :disabled="busy"
          :disabled-date="(date: Date) => businessDate !== null && date.getTime() > Date.parse(`${businessDate}T23:59:59`)"
          :aria-label="t('ops.t100.filter.date')"
          @update:model-value="onDate"
        />
      </div>
      <div v-else-if="draft.mode === 'range'" class="t100f__field">
        <el-date-picker
          :model-value="rangeValue"
          type="daterange"
          size="small"
          value-format="YYYY-MM-DD"
          :clearable="false"
          :editable="false"
          :disabled="busy"
          :aria-label="t('ops.t100.filter.range')"
          @update:model-value="onRange"
        />
      </div>

      <div v-if="draft.mode !== 'today'" class="t100f__field t100f__field--actions">
        <el-button size="small" type="primary" :disabled="busy || error !== null || !dirty" @click="apply">{{ t('ops.t100.filter.apply') }}</el-button>
        <el-button size="small" :disabled="busy" @click="reset">{{ t('ops.t100.filter.reset') }}</el-button>
      </div>

      <label class="t100f__field">
        <span class="t100f__name">{{ t('ops.t100.filter.category') }}</span>
        <el-select
          :model-value="categoryConfigId ?? ''"
          size="small"
          clearable
          class="t100f__select"
          :disabled="busy"
          :placeholder="t('ops.t100.filter.categoryAll')"
          :aria-label="t('ops.t100.filter.category')"
          @update:model-value="(v: unknown) => emit('update:categoryConfigId', pick(v))"
        >
          <el-option v-for="item in categories" :key="item.configId" :label="item.label" :value="item.configId" />
        </el-select>
      </label>

      <label class="t100f__field">
        <span class="t100f__name">{{ t('ops.t100.filter.provider') }}</span>
        <el-select
          :model-value="providerId ?? ''"
          size="small"
          clearable
          class="t100f__select"
          :disabled="busy"
          :placeholder="t('ops.t100.filter.providerAll')"
          :aria-label="t('ops.t100.filter.provider')"
          @update:model-value="(v: unknown) => emit('update:providerId', pick(v) as Top100ProviderId | null)"
        >
          <el-option v-for="item in TOP100_PROVIDERS" :key="item.providerId" :label="item.name" :value="item.providerId" />
        </el-select>
      </label>
    </div>
    <p v-if="draft.mode === 'today' && businessDate" class="od-note">{{ t('ops.t100.filter.todayNote', { date: businessDate }) }}</p>
    <p v-if="showError && errorText" class="t100f__error" role="alert">{{ errorText }}</p>
    <p class="od-note">{{ t('ops.t100.filter.note') }}</p>
  </section>
</template>

<style scoped>
.t100f {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.t100f__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}

.t100f__field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.t100f__field--actions {
  gap: 6px;
}

.t100f__name {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

.t100f__select {
  width: 156px;
}

.t100f__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

@media (max-width: 639px) {
  .t100f__field {
    width: 100%;
  }

  .t100f__select {
    width: 100%;
  }
}
</style>
