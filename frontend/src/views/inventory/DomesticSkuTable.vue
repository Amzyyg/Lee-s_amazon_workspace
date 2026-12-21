<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { ReconciliationKey, ReconciliationRow } from '../../api/inventoryReconciliation'
import IdText from '../../components/value/IdText.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { DomesticQuery, DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import { claimDomesticEvidence, releaseDomesticEvidence, type DomesticEvidenceTarget } from './DomesticCell.vue'
import DomesticGrid from './DomesticGrid.vue'
import DomesticSkuBalance from './DomesticSkuBalance.vue'
import DomesticTransitTable from './DomesticTransitTable.vue'
import InventoryEvidenceDrawer from './InventoryEvidenceDrawer.vue'
import {
  dedupeReconciliationKeys,
  isSkuQuerySubsetFiltered,
  reconciliationKeyOfRow,
  skuOwnerNames,
  skuWarehouseName,
} from './domesticSkuRows'
import type { FbaColumnDef } from './fbaColumns'
import { useInventoryReconciliation } from './useInventoryReconciliation'

const props = defineProps<{
  groups: DomesticSkuGroup[]
  columns: readonly FbaColumnDef[]
  published: ReadonlySet<string>
  locked: boolean
  inspectedKey: string | null
  sort: SortSpec | null
  sortable: readonly string[]
  applied: DomesticQuery
  findReconciliation?: (group: DomesticSkuGroup) => ReconciliationRow | undefined
  reconciliationLoading?: boolean
  reconciliationError?: string | null
}>()
const emit = defineEmits<{
  sort: [value: SortSpec | null]
  inspect: [row: DomesticRow]
  closeEvidence: []
  retryReconciliation: []
}>()
const selectedKey = ref<string | null>(null)
const selected = computed(() => props.groups.find(g => g.groupKey === selectedKey.value) ?? null)
const breakoutKeys = computed<ReconciliationKey[]>(() =>
  selected.value ? dedupeReconciliationKeys(selected.value.warehouses.map(reconciliationKeyOfRow)) : [],
)
const breakoutRecon = useInventoryReconciliation('domestic', () => 'warehouse', () => breakoutKeys.value)
function findBreakoutRecon(row: DomesticRow): ReconciliationRow | undefined {
  const key = reconciliationKeyOfRow(row)
  return key ? breakoutRecon.find(key) : undefined
}
defineExpose({ findWarehouseReconciliation: findBreakoutRecon })
const hasSubsetScope = computed(() => props.groups.some(g => isSkuQuerySubsetFiltered(props.applied, g.sku)))
const breakoutId = useId()
const heading = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null
// A child deep link restores its group behind the inspector; a missing key never selects a substitute.
watch([() => props.groups, () => props.inspectedKey], ([groups, key]) => {
  if (key) selectedKey.value = groups.find(g => g.warehouses.some(r => r.rowKey === key))?.groupKey ?? null
  else if (!selected.value) selectedKey.value = null
}, { immediate: true })
async function compare(group: DomesticSkuGroup, event: MouseEvent): Promise<void> {
  if (props.locked) return
  opener = event.currentTarget as HTMLElement
  if (selectedKey.value === group.groupKey) { closeComparison(); return }
  if (props.inspectedKey) emit('closeEvidence')
  selectedKey.value = group.groupKey
  await nextTick()
  heading.value?.focus()
}
function closeComparison(): void {
  if (props.inspectedKey) emit('closeEvidence')
  selectedKey.value = null
  opener?.focus()
}
async function openBreakout(group: DomesticSkuGroup, trigger: HTMLElement | null): Promise<void> {
  if (props.locked) return
  if (trigger) opener = trigger
  if (selectedKey.value !== group.groupKey) {
    if (props.inspectedKey) emit('closeEvidence')
    selectedKey.value = group.groupKey
  }
  await nextTick()
  heading.value?.focus()
}
const evidenceTarget = ref<DomesticEvidenceTarget | null>(null)
function clearEvidenceTarget(): void {
  evidenceTarget.value = null
  releaseDomesticEvidence(clearEvidenceTarget)
}
function openEvidenceTarget(next: DomesticEvidenceTarget): void {
  if (props.locked) return
  if (!next.sourceAccount.trim() || !next.sku.trim()) return
  if (next.warehouseId !== null && !next.warehouseId.trim()) return
  claimDomesticEvidence(clearEvidenceTarget)
  evidenceTarget.value = next
}
onBeforeUnmount(clearEvidenceTarget)
</script>

<template>
  <p class="dw-grain">{{ t(hasSubsetScope ? 'domestic.ws.scopeBanner' : 'domestic.ws.groupsHint') }}</p>
  <DomesticGrid v-slot="{ fields }" kind="sku" :columns="columns" :sort="sort" :sortable="sortable" :locked="locked" @sort="emit('sort', $event)">
    <tr v-for="group in groups" :key="group.groupKey" :class="{ 'dw-chosen': group.groupKey === selectedKey }">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <DomesticSkuBalance
          v-if="col.kind === 'quantity'"
          :group="group"
          :column="col"
          :applied="applied"
          :reconciliation="findReconciliation?.(group)"
          :reconciliation-loading="reconciliationLoading"
          :reconciliation-error="reconciliationError"
          :locked="locked"
          :expanded="selectedKey === group.groupKey"
          :find-warehouse-reconciliation="selectedKey === group.groupKey ? findBreakoutRecon : undefined"
          @select-warehouse="openEvidenceTarget"
          @expand="openBreakout(group, $event)"
          @retry-reconciliation="emit('retryReconciliation')"
        />
        <div v-else-if="col.key === 'sku'" class="dw-stack">
          <IdText :value="group.sku" :label="t('listing.sku')" :max="18" icon-copy />
        </div>
        <div v-else-if="col.key === 'warehouse'" class="dw-stack">
          <span v-if="group.warehouseCount > 1" class="dw-tag dw-tag--brand">{{ t('domestic.sku.warehouseCount', { count: group.warehouseCount }) }}</span>
          <span v-else>{{ skuWarehouseName(group) ?? t('domestic.sku.warehouseCount', { count: group.warehouseCount }) }}</span>
        </div>
        <div v-else-if="col.key === 'owner'" class="dw-owners">
          <span v-for="(owner, n) in skuOwnerNames(group)" :key="n"><template v-if="owner">{{ owner }}</template><ValueText v-else state="null" /></span>
        </div>
        <template v-else-if="col.key === 'unit'">
          <span v-if="group.unitConflict" class="dw-tag dw-tag--danger" :title="t('domestic.sku.unitConflictHint')">{{ t('domestic.sku.unitConflict') }}</span>
          <span v-else-if="group.unit && group.unit.trim()" class="dw-tag dw-tag--info">{{ group.unit.trim() }}</span>
          <span v-else class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unitMissing') }}</span>
        </template>
        <template v-else-if="col.kind === 'image'">
          <img v-if="group.imageUrl" class="dw-thumb" :src="group.imageUrl" alt="" loading="lazy" referrerpolicy="no-referrer" />
          <span v-else class="dw-noimg" :title="t('listing.noImage')" />
        </template>
        <div v-else-if="col.kind === 'product'" class="dw-stack">
          <span v-if="group.productName" class="dw-clip" :title="group.productName">{{ group.productName }}</span><ValueText v-else state="null" />
          <small v-if="published.has('brand') && group.brandName" class="dw-clip" :title="group.brandName">{{ group.brandName }}</small>
        </div>
      </td>
      <td class="dw-action"><button type="button" class="dw-rowbtn" :aria-controls="breakoutId" :aria-expanded="selectedKey === group.groupKey"
        :disabled="locked" @click="compare(group, $event)">{{ t('domestic.ws.compare') }}</button></td>
    </tr>
  </DomesticGrid>
  <section :id="breakoutId" class="dw-breakout" :aria-label="t('domestic.ws.breakout')">
    <header class="dw-breakout__head">
      <h3 ref="heading" tabindex="-1">{{ t('domestic.ws.breakout') }}</h3>
      <template v-if="selected">
        <IdText v-if="published.has('sku')" :value="selected.sku" :label="t('listing.sku')" icon-copy />
        <span class="dw-count">{{ t('domestic.ws.matchCount', { count: selected.warehouseCount }) }}</span>
        <button class="dw-link" type="button" @click="closeComparison">{{ t('domestic.ws.closeBreakout') }}</button>
      </template>
    </header>
    <template v-if="selected">
      <div v-if="breakoutRecon.error.value" class="dw-recon-alert" role="status">
        <span>{{ t('domestic.ws.reconFailed', { reason: breakoutRecon.error.value }) }}</span>
        <el-button size="small" :disabled="breakoutRecon.loading.value" @click="breakoutRecon.retry">{{ t('domestic.ws.reconRetry') }}</el-button>
      </div>
      <DomesticTransitTable :comparison="selected" :rows="selected.warehouses" :columns="columns" :published="published" :locked="locked"
        :inspected-key="inspectedKey" :find-reconciliation="findBreakoutRecon" :reconciliation-loading="breakoutRecon.loading.value"
        :reconciliation-error="breakoutRecon.error.value" @inspect="emit('inspect', $event)" @retry-reconciliation="breakoutRecon.retry" />
    </template>
    <p v-else class="dw-grain">{{ t('domestic.ws.selectHint') }}</p>
  </section>
  <InventoryEvidenceDrawer
    v-if="evidenceTarget"
    :key="`${evidenceTarget.sourceAccount}:${evidenceTarget.groupBy ?? 'wh'}:${evidenceTarget.warehouseId ?? 'ALL'}:${evidenceTarget.sku}:${evidenceTarget.kind}`"
    :source-account="evidenceTarget.sourceAccount"
    :warehouse-id="evidenceTarget.warehouseId"
    :group-by="evidenceTarget.groupBy ?? (evidenceTarget.warehouseId === null ? 'sku' : 'warehouse')"
    :sku="evidenceTarget.sku"
    :kind="evidenceTarget.kind"
    :unit="evidenceTarget.unit"
    :reconciliation="evidenceTarget.reconciliation"
    :original-quantity="evidenceTarget.originalQuantity"
    @close="clearEvidenceTarget"
  />
</template>
