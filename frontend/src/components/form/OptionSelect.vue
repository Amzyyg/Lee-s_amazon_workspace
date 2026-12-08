<script setup lang="ts">
// Source-backed option select. Empty option sets differ from unavailable ones (CONTENT_SCHEMA 2.2).
import { computed } from 'vue'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'

const props = withDefaults(
  defineProps<{
    id?: string
    modelValue: string[]
    optionSet: OptionSet | null
    loading?: boolean
    /** Error loading the option set (not the same as an unavailable set). */
    failed?: boolean
    multiple?: boolean
    placeholder?: string
  }>(),
  { id: undefined, loading: false, failed: false, multiple: true, placeholder: undefined },
)

const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const disabled = computed(() => props.failed || props.optionSet === null || props.optionSet.state !== 'available')

const effectivePlaceholder = computed(() => {
  if (props.loading && props.optionSet === null) return t('options.loading')
  if (props.failed) return t('options.failed')
  if (props.optionSet?.state === 'empty') return t('options.empty')
  if (props.optionSet?.state === 'unavailable') return t('options.unavailable')
  return props.placeholder ?? t('options.all')
})

const single = computed(() => props.modelValue[0] ?? '')

function onMultiple(value: string[]): void {
  emit('update:modelValue', value)
}

function onSingle(value: string | undefined | null): void {
  emit('update:modelValue', value ? [value] : [])
}
</script>

<template>
  <el-select
    v-if="multiple"
    :id="id"
    :model-value="modelValue"
    multiple
    collapse-tags
    collapse-tags-tooltip
    filterable
    clearable
    :disabled="disabled"
    :loading="loading"
    :placeholder="effectivePlaceholder"
    @update:model-value="onMultiple"
  >
    <el-option v-for="option in optionSet?.options ?? []" :key="option.id" :label="option.label" :value="option.id" />
  </el-select>
  <el-select
    v-else
    :id="id"
    :model-value="single"
    filterable
    clearable
    :disabled="disabled"
    :loading="loading"
    :placeholder="effectivePlaceholder"
    @update:model-value="onSingle"
  >
    <el-option v-for="option in optionSet?.options ?? []" :key="option.id" :label="option.label" :value="option.id" />
  </el-select>
</template>
