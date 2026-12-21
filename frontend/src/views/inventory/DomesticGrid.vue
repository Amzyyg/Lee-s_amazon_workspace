<script setup lang="ts">
// Presentation only. Header bands partition published columns; they are not computed balances.
import { computed } from 'vue'
import { t, type MessageKey } from '../../i18n'
import type { SortSpec } from '../../types/common'
import { groupOfDomesticColumn } from './domesticColumns'
import { isTextualColumn, sortFieldOf, type FbaColumnDef } from './fbaColumns'
import { nextSort } from './fbaCodec'

const props = defineProps<{
  kind: 'sku' | 'warehouse' | 'breakout'; columns: readonly FbaColumnDef[]; sort?: SortSpec | null; sortable?: readonly string[]; locked: boolean
}>()
const emit = defineEmits<{ sort: [value: SortSpec | null] }>()
defineSlots<{ default(props: { fields: FbaColumnDef[] }): unknown }>()
const caption = computed(() => t(props.kind === 'sku' ? 'domestic.ws.skuBook' : props.kind === 'warehouse' ? 'domestic.ws.register' : 'domestic.ws.breakout'))
const bandLabels = {
  product: 'fba.column.product',
  identity: 'domestic.ws.identity',
  stock: 'domestic.ws.groupStock',
  purchase: 'domestic.ws.groupPurchase',
  observed: 'domestic.ws.groupObserved',
  erp: 'domestic.ws.groupErpExtra',
  classification: 'fba.group.classification',
  time: 'domestic.ws.sourceTimes',
} satisfies Record<string, MessageKey>
type Band = keyof typeof bandLabels
function bandOf(c: FbaColumnDef): Band {
  if (c.kind === 'image' || c.kind === 'product') return 'product'
  const g = groupOfDomesticColumn(c)
  if (g === 'stock') return 'stock'
  if (g === 'purchase') return 'purchase'
  if (g === 'observed') return 'observed'
  if (g === 'erpExtra') return 'erp'
  if (g === 'snapshot') return 'time'
  return g === 'classification' ? 'classification' : 'identity'
}
const bands = computed(() => {
  const order = ['sku', 'unit', 'warehouse', 'owner']
  return (Object.keys(bandLabels) as Band[]).map(key => {
    const columns = props.columns.filter(c => bandOf(c) === key)
    if (key === 'identity') columns.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    return { key, label: t(bandLabels[key]), columns }
  }).filter(b =>
    b.columns.length
    && !(props.kind === 'sku' && (b.key === 'time' || b.key === 'classification')),
  )
})
const fields = computed(() => bands.value.flatMap(b => b.columns))
function width(c: FbaColumnDef): number { return c.key === 'sku' ? 162 : c.width ?? c.minWidth ?? 110 }
const gridWidth = computed(() => fields.value.reduce((n, c) => n + width(c), 78))
function field(c: FbaColumnDef): string | null {
  if (props.kind === 'breakout') return null // Keep embedded warehouse rows in the server's order.
  const f = props.kind === 'sku' && c.key === 'warehouse' ? 'warehouseCount' : sortFieldOf(c)
  return f !== null && props.sortable?.includes(f) ? f : null
}
function next(c: FbaColumnDef): SortSpec | null {
  const f = field(c)
  return f === null ? null : nextSort(props.sort ?? null, f, isTextualColumn(c))
}
function label(c: FbaColumnDef): string {
  return t(props.kind === 'sku' && c.key === 'warehouse' ? 'domestic.ws.matched' : c.labelKey)
}
function sortTitle(c: FbaColumnDef): string {
  const n = next(c)
  return n ? t('ads.sort.title', { label: label(c), direction: t(n.direction === 'asc' ? 'ads.sort.asc' : 'ads.sort.desc') }) : t('domestic.ws.sourceOrder')
}
function direction(c: FbaColumnDef): 'ascending' | 'descending' | undefined {
  return props.sort && props.sort.field === field(c) ? (props.sort.direction === 'asc' ? 'ascending' : 'descending') : undefined
}
</script>

<template>
  <div class="dw-grid" :class="kind === 'breakout' ? 'dw-grid--breakout' : 'dw-grid--primary'" role="region" :aria-label="caption" tabindex="0">
    <table class="dw-ledger" :style="{ width: `${gridWidth}px` }">
      <caption class="yfn-sr-only">{{ caption }}</caption>
      <colgroup v-for="band in bands" :key="band.key">
        <col v-for="col in band.columns" :key="col.key" :style="{ width: `${width(col)}px` }" />
      </colgroup>
      <colgroup><col style="width: 78px" /></colgroup>
      <thead>
        <tr class="dw-bands">
          <th v-for="band in bands" :key="band.key" scope="colgroup" :colspan="band.columns.length" :class="`dw-band--${band.key}`">{{ band.label }}</th>
          <th rowspan="2" scope="col" class="dw-actions-head">{{ t('table.actions') }}</th>
        </tr>
        <tr class="dw-labels">
          <th v-for="(col, i) in fields" :key="col.key" scope="col" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }" :aria-sort="direction(col)">
            <button v-if="field(col)" type="button" class="dw-sort" :disabled="locked" :title="sortTitle(col)" :aria-label="sortTitle(col)" @click="emit('sort', next(col))">
              {{ label(col) }} <span aria-hidden="true">{{ direction(col) === 'ascending' ? '↑' : direction(col) === 'descending' ? '↓' : '↕' }}</span>
            </button>
            <template v-else>{{ label(col) }}</template>
          </th>
        </tr>
      </thead>
      <tbody><slot :fields="fields" /></tbody>
    </table>
  </div>
</template>
