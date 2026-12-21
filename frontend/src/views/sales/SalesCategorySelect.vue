<script setup lang="ts">
// Sales category multi-select with a visible parent/child hierarchy. Same states and submitted values as the shared
// OptionSelect (unavailable / empty / loading / failed placeholders, ids as values, several selections); the only addition
// is the indented, level-marked option list built from the server's real `parentId` metadata (see salesCategories.ts).
import { computed } from 'vue'
import { t } from '../../i18n'
import type { SalesCategorySet } from '../../types/sales'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { orderCategories } from './salesCategories'

const props = withDefaults(
  defineProps<{
    id?: string
    modelValue: string[]
    optionSet: SalesCategorySet | null
    loading?: boolean
    /** Error loading the option set (not the same as an unavailable set). */
    failed?: boolean
  }>(),
  { id: undefined, loading: false, failed: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const disabled = computed(() => props.failed || props.optionSet === null || props.optionSet.state !== 'available')

const placeholder = computed(() => {
  if (props.loading && props.optionSet === null) return t('options.loading')
  if (props.failed) return t('options.failed')
  if (props.optionSet?.state === 'empty') return t('options.empty')
  if (props.optionSet?.state === 'unavailable') return t('options.unavailable')
  return t('options.all')
})

const rows = computed(() => orderCategories(props.optionSet?.options ?? []))
// Level markers are only meaningful when the server really supplied a hierarchy (a flat/older set stays plain).
const hierarchical = computed(() => rows.value.some((row) => row.level > 0))
// Indent per level; deeper levels keep the same step so any real depth stays distinguishable.
const indent = (level: number): string => `${level * 16}px`
</script>

<template>
  <el-select
    :id="id"
    :model-value="modelValue"
    multiple
    collapse-tags
    collapse-tags-tooltip
    filterable
    clearable
    popper-class="sl-cat-pop"
    :disabled="disabled"
    :loading="loading"
    :placeholder="placeholder"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-option
      v-for="row in rows"
      :key="row.option.id"
      :label="categoryDisplayName(row.option.label)"
      :value="row.option.id"
    >
      <span
        class="sl-cat"
        :class="{ 'sl-cat--child': row.level > 0, 'sl-cat--parent': row.hasChildren }"
        :style="{ paddingInlineStart: indent(row.level) }"
        :title="row.path.join(' / ')"
        :aria-label="row.path.join(' / ')"
      >
        <span v-if="row.level > 0" class="sl-cat__branch" aria-hidden="true">&#x2514;</span>
        <span class="sl-cat__text">{{ categoryDisplayName(row.option.label) }}</span>
        <template v-if="hierarchical">
          <span class="sl-cat__lv" aria-hidden="true">{{ t('sales.category.levelShort', { level: row.level + 1 }) }}</span>
          <span class="yfn-sr-only">{{ t('sales.category.level', { level: row.level + 1 }) }}</span>
        </template>
      </span>
    </el-option>
  </el-select>
</template>
