<script setup lang="ts">
// Compact, collapsible queue of the returned cohort beside the open workspace (wide screens): ASIN, title, server verdicts
// and a quick filter. Up/Down move the selection; nothing is requested until an ASIN is chosen.
import { computed, nextTick, ref } from 'vue'
import { t } from '../../i18n'
import type { DrSummary } from '../../types/dailyReview'
import { COMPARISON_ARROW, comparisonText, profitStateText, salesStateText } from './drFormat'

const props = defineProps<{ rows: readonly DrSummary[]; selected: string | null; truncated: boolean; totalRows: number; collapsed: boolean }>()
const emit = defineEmits<{ open: [asin: string]; toggle: [] }>()

const search = ref('')
const list = ref<HTMLElement | null>(null)
const shown = computed(() => {
  const needle = search.value.trim().toUpperCase()
  return needle === '' ? props.rows : props.rows.filter((row) => row.asin.toUpperCase().includes(needle) || (row.title ?? '').toUpperCase().includes(needle))
})

function onKey(event: KeyboardEvent, index: number): void {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step === 0) return
  const next = shown.value[index + step]
  if (!next) return
  event.preventDefault()
  emit('open', next.asin)
  void nextTick(() => list.value?.querySelectorAll<HTMLButtonElement>('button')[index + step]?.focus())
}
</script>

<template>
  <nav class="dr-rail" :class="{ 'dr-rail--collapsed': collapsed }" :aria-label="t('dr.rail.label')">
    <div class="dr-rail__head">
      <span v-show="!collapsed" class="dr-rail__heading">{{ t('dr.rail.label') }}</span>
      <button
        type="button"
        class="dr-rail__toggle"
        :aria-expanded="collapsed ? 'false' : 'true'"
        aria-controls="dr-rail-body"
        :title="collapsed ? t('dr.rail.expand') : t('dr.rail.collapse')"
        @click="emit('toggle')"
      >
        <span aria-hidden="true">{{ collapsed ? '»' : '«' }}</span>
        <span :class="collapsed ? 'dr-rail__toggle-text' : ''">{{ collapsed ? t('dr.rail.expandShort') : t('dr.rail.collapse') }}</span>
      </button>
    </div>
    <div v-show="!collapsed" id="dr-rail-body" class="dr-rail__body">
      <div class="dr-rail__tools">
        <el-input v-model="search" size="small" clearable :placeholder="t('dr.screen.search')" :aria-label="t('dr.screen.search')" />
        <p class="bd-muted dr-rail__count">{{ t('dr.rail.count', { shown: shown.length, returned: rows.length, total: totalRows }) }}<template v-if="truncated"> · {{ t('dr.rail.truncated') }}</template></p>
      </div>
      <ol ref="list" class="dr-rail__list">
        <li v-for="(row, index) in shown" :key="row.asin">
          <button
            type="button"
            class="dr-rail__item"
            :class="{ 'is-active': row.asin === selected }"
            :aria-current="row.asin === selected ? 'true' : undefined"
            @click="emit('open', row.asin)"
            @keydown="onKey($event, index)"
          >
            <span class="dr-rail__asin">{{ row.asin }}</span>
            <span class="dr-rail__title">{{ row.title ?? t('dr.screen.noTitle') }}</span>
            <span class="dr-rail__chips">
              <span class="dr-mini" :class="`dr-mini--${row.salesState}`">{{ salesStateText(row.salesState) }}</span>
              <span class="dr-mini" :class="`dr-mini--${row.profitState}`">{{ profitStateText(row.profitState) }}</span>
              <span class="dr-mini" :class="`dr-mini--cmp-${row.cvrComparison}`" :title="`CVR ${comparisonText(row.cvrComparison)}`">CVR {{ COMPARISON_ARROW[row.cvrComparison] }}</span>
            </span>
          </button>
        </li>
      </ol>
    </div>
  </nav>
</template>
