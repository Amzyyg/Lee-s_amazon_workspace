<script setup lang="ts">
// Sortable header cell. Sorting is ALWAYS server-side over the whole filtered population.
// First click on a text column sorts ascending, on a numeric column descending; the active column flips.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { SortSpec } from '../../../types/common'

const props = withDefaults(
  defineProps<{
    field: string
    label: string
    sort: SortSpec<string> | null
    textual?: boolean
    hint?: string
    title?: string
    rowspan?: number
    colspan?: number
  }>(),
  { textual: false, hint: undefined, title: undefined, rowspan: undefined, colspan: undefined },
)

const emit = defineEmits<{ sort: [value: SortSpec<string>] }>()

const active = computed(() => props.sort?.field === props.field)
const nextDirection = computed<'asc' | 'desc'>(() => (active.value ? (props.sort?.direction === 'asc' ? 'desc' : 'asc') : props.textual ? 'asc' : 'desc'))
const arrow = computed(() => (active.value ? (props.sort?.direction === 'asc' ? '↑' : '↓') : '↕'))
const ariaSort = computed(() => (active.value ? (props.sort?.direction === 'asc' ? 'ascending' : 'descending') : 'none'))
</script>

<template>
  <th scope="col" :class="[textual ? '' : 'ads-num', { 'is-sorted': active }]" :aria-sort="ariaSort" :rowspan="rowspan" :colspan="colspan">
    <button
      type="button"
      class="ads-sort"
      :title="title ?? hint ?? t('ads.sort.title', { label, direction: nextDirection === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc') })"
      @click="emit('sort', { field, direction: nextDirection })"
    >
      <span v-if="!textual" class="ads-sort__arrow" aria-hidden="true">{{ arrow }}</span>
      <slot>{{ label }}</slot>
      <span v-if="textual" class="ads-sort__arrow" aria-hidden="true">{{ arrow }}</span>
    </button>
  </th>
</template>
