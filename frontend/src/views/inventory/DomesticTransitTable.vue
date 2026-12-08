<script setup lang="ts">
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import ValueText from '../../components/value/ValueText.vue'
import DomesticCell from './DomesticCell.vue'
import DomesticGrid from './DomesticGrid.vue'
import DomesticSkuBalance from './DomesticSkuBalance.vue'
import type { FbaColumnDef } from './fbaColumns'

// The breakout is already loaded and has no independent paging, sorting or query.
defineProps<{
  rows: DomesticRow[]; columns: readonly FbaColumnDef[]; published: ReadonlySet<string>; locked: boolean
  inspectedKey: string | null; sort?: SortSpec | null; sortable?: readonly string[]; comparison?: DomesticSkuGroup
}>()
const emit = defineEmits<{ sort: [value: SortSpec | null]; inspect: [row: DomesticRow] }>()
</script>

<template>
  <p v-if="!comparison" class="dw-grain">{{ t('domestic.ws.recordsHint') }}</p>
  <DomesticGrid v-slot="{ fields }" :kind="comparison ? 'breakout' : 'warehouse'" :columns="columns" :sort="sort"
    :sortable="sortable" :locked="locked" @sort="emit('sort', $event)">
    <tr v-if="comparison" class="dw-matched">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <strong v-if="i === 0 && col.kind !== 'quantity'">{{ t('domestic.ws.matchedSum') }}</strong>
        <DomesticSkuBalance v-if="col.kind === 'quantity'" show-coverage :group="comparison" :column="col" />
        <template v-else-if="col.key === 'unit'">
          <small v-if="comparison.unitConflict" class="dw-warn">{{ t('domestic.sku.unitConflict') }}</small>
          <ValueText v-else :state="comparison.unit === null ? 'null' : 'present'" :text="comparison.unit" />
        </template>
      </td>
      <td class="dw-action"><!-- A matched sum is not an inspectable record. --></td>
    </tr>
    <tr v-for="row in rows" :key="row.rowKey" :class="{ 'dw-chosen': row.rowKey === inspectedKey }">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <DomesticCell :row="row" :column="col" :server-columns="published" />
      </td>
      <td class="dw-action"><button type="button" class="dw-rowbtn" :disabled="locked" @click="emit('inspect', row)">{{ t('common.inspect') }}</button></td>
    </tr>
  </DomesticGrid>
</template>
