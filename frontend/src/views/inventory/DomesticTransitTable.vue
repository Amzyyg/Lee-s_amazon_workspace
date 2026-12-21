<script setup lang="ts">
import { computed } from 'vue'
import type { ReconciliationRow } from '../../api/inventoryReconciliation'
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import DomesticCell from './DomesticCell.vue'
import { isDomesticObservedColumn, type DomesticObservedKey } from './domesticColumns'
import DomesticGrid from './DomesticGrid.vue'
import DomesticQuantity from './DomesticQuantity.vue'
import DomesticSkuBalance from './DomesticSkuBalance.vue'
import {
  isPositiveDomesticDecimal,
  isWarehouseReconSameStockScope,
  reconciliationKeyOfRow,
  sumDomesticDecimals,
  type DomesticDecimalSum,
} from './domesticSkuRows'
import type { FbaColumnDef } from './fbaColumns'

// The breakout is already loaded and has no independent paging, sorting or query.
const props = defineProps<{
  rows: DomesticRow[]
  columns: readonly FbaColumnDef[]
  published: ReadonlySet<string>
  locked: boolean
  inspectedKey: string | null
  sort?: SortSpec | null
  sortable?: readonly string[]
  comparison?: DomesticSkuGroup
  findReconciliation?: (row: DomesticRow) => ReconciliationRow | undefined
  reconciliationLoading?: boolean
  reconciliationError?: string | null
}>()
const emit = defineEmits<{
  sort: [value: SortSpec | null]
  inspect: [row: DomesticRow]
  retryReconciliation: []
}>()

const matchedObserved = computed(() => {
  const cmp = props.comparison
  const unit = cmp?.unit?.trim() || null
  if (!cmp || cmp.unitConflict || !unit || !props.findReconciliation) return null
  const seen = new Set<string>()
  const recons: ReconciliationRow[] = []
  for (const row of props.rows) {
    const key = reconciliationKeyOfRow(row)
    const recon = props.findReconciliation(row)
    if (!key || !recon || !isWarehouseReconSameStockScope(row, recon) || recon.unit !== unit) return 'mismatch' as const
    const id = `${key.sourceAccount}\0${key.warehouseId ?? ''}\0${key.sku}`
    if (!seen.has(id)) {
      seen.add(id)
      recons.push(recon)
    }
  }
  return recons
})

function matchedObservedSum(col: FbaColumnDef): DomesticDecimalSum | null {
  const list = matchedObserved.value
  if (!Array.isArray(list) || !list.length) return null
  return sumDomesticDecimals(list.map(r => r[col.key as DomesticObservedKey]))
}
</script>

<template>
  <p v-if="!comparison" class="dw-grain">{{ t('domestic.ws.recordsHint') }}</p>
  <DomesticGrid v-slot="{ fields }" :kind="comparison ? 'breakout' : 'warehouse'" :columns="columns" :sort="sort"
    :sortable="sortable" :locked="locked" @sort="emit('sort', $event)">
    <tr v-if="comparison" class="dw-matched">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <strong v-if="i === 0 && col.kind !== 'quantity'">{{ t('domestic.ws.matchedSum') }}</strong>
        <div v-if="isDomesticObservedColumn(col)" class="dw-balance">
          <span v-if="comparison.unitConflict" class="dw-tag dw-tag--unknown">{{ t('domestic.ws.mixedBlocked') }}</span>
          <span v-else-if="!comparison.unit || !comparison.unit.trim()" class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unitBlocked') }}</span>
          <span v-else-if="reconciliationLoading && matchedObserved === 'mismatch'" class="dw-muted-state">{{ t('domestic.ws.reconLoading') }}</span>
          <button
            v-else-if="reconciliationError && matchedObserved === 'mismatch'"
            type="button"
            class="dw-drill-btn dw-drill-btn--unknown"
            :disabled="locked"
            @click.stop="emit('retryReconciliation')"
          >
            {{ t('domestic.ws.reconFailedShort') }} · {{ t('state.retry') }}
          </button>
          <span v-else-if="matchedObserved === 'mismatch' || matchedObserved === null" class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unknownVerify') }}</span>
          <template v-else>
            <span v-if="matchedObservedSum(col)?.sum !== null && matchedObservedSum(col)?.sum !== undefined">
              <span v-if="col.key === 'excess' && isPositiveDomesticDecimal(matchedObservedSum(col)?.sum)" aria-hidden="true">+</span>
              <DomesticQuantity :value="matchedObservedSum(col)?.sum ?? null" />
            </span>
            <span v-else class="dw-muted-state">{{ t('domestic.ws.noDocs') }}</span>
            <small v-if="(matchedObservedSum(col)?.missing ?? 0) > 0" class="dw-warn">
              {{ t('domestic.ws.coverage', { reported: matchedObservedSum(col)?.reported ?? 0, missing: matchedObservedSum(col)?.missing ?? 0 }) }}
            </small>
          </template>
        </div>
        <DomesticSkuBalance v-else-if="col.kind === 'quantity'" show-coverage :group="comparison" :column="col" />
        <template v-else-if="col.key === 'unit'">
          <span v-if="comparison.unitConflict" class="dw-tag dw-tag--danger">{{ t('domestic.sku.unitConflict') }}</span>
          <span v-else-if="comparison.unit && comparison.unit.trim()" class="dw-tag dw-tag--info">{{ comparison.unit.trim() }}</span>
          <span v-else class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unitMissing') }}</span>
        </template>
      </td>
      <td class="dw-action"><!-- A matched sum is not an inspectable record. --></td>
    </tr>
    <tr v-for="row in rows" :key="row.rowKey" :class="{ 'dw-chosen': row.rowKey === inspectedKey }">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <DomesticCell
          :row="row"
          :column="col"
          :server-columns="published"
          :reconciliation="findReconciliation?.(row)"
          :reconciliation-loading="reconciliationLoading"
          :reconciliation-error="reconciliationError"
          :locked="locked"
          @retry-reconciliation="emit('retryReconciliation')"
        />
      </td>
      <td class="dw-action"><button type="button" class="dw-rowbtn" :disabled="locked" @click="emit('inspect', row)">{{ t('common.inspect') }}</button></td>
    </tr>
  </DomesticGrid>
</template>
