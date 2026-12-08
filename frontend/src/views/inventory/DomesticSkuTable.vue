<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import IdText from '../../components/value/IdText.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import DomesticGrid from './DomesticGrid.vue'
import DomesticSkuBalance from './DomesticSkuBalance.vue'
import DomesticTransitTable from './DomesticTransitTable.vue'
import { skuOwnerNames, skuWarehouseName } from './domesticSkuRows'
import type { FbaColumnDef } from './fbaColumns'

const props = defineProps<{
  groups: DomesticSkuGroup[]; columns: readonly FbaColumnDef[]; published: ReadonlySet<string>; locked: boolean
  inspectedKey: string | null; sort: SortSpec | null; sortable: readonly string[]
}>()
const emit = defineEmits<{ sort: [value: SortSpec | null]; inspect: [row: DomesticRow]; closeEvidence: [] }>()
const selectedKey = ref<string | null>(null)
const selected = computed(() => props.groups.find(g => g.groupKey === selectedKey.value) ?? null)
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
</script>

<template>
  <p class="dw-grain">{{ t('domestic.ws.groupsHint') }}</p>
  <DomesticGrid v-slot="{ fields }" kind="sku" :columns="columns" :sort="sort" :sortable="sortable" :locked="locked" @sort="emit('sort', $event)">
    <tr v-for="group in groups" :key="group.groupKey" :class="{ 'dw-chosen': group.groupKey === selectedKey }">
      <td v-for="(col, i) in fields" :key="col.key" :class="{ 'dw-anchor': i === 0, 'dw-num': col.kind === 'quantity' }">
        <DomesticSkuBalance v-if="col.kind === 'quantity'" :group="group" :column="col" />
        <div v-else-if="col.key === 'sku'" class="dw-stack">
          <IdText :value="group.sku" :label="t('listing.sku')" :max="18" icon-copy />
          <small><IdText :prefix="t('fba.column.sourceAccount')" :label="t('fba.column.sourceAccount')" :value="group.sourceAccount" :max="18" icon-copy /></small>
        </div>
        <div v-else-if="col.key === 'warehouse'" class="dw-stack">
          <span>{{ t('domestic.sku.warehouseCount', { count: group.warehouseCount }) }}</span>
          <small v-if="skuWarehouseName(group)" class="dw-clip" :title="skuWarehouseName(group) ?? undefined">{{ skuWarehouseName(group) }}</small>
        </div>
        <div v-else-if="col.key === 'owner'" class="dw-owners">
          <span v-for="(owner, n) in skuOwnerNames(group)" :key="n"><template v-if="owner">{{ owner }}</template><ValueText v-else state="null" /></span>
        </div>
        <template v-else-if="col.key === 'unit'">
          <small v-if="group.unitConflict" class="dw-warn" :title="t('domestic.sku.unitConflictHint')">{{ t('domestic.sku.unitConflict') }}</small>
          <template v-else-if="group.unit">{{ group.unit }}</template><ValueText v-else state="null" />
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
        <IdText :prefix="t('fba.column.sourceAccount')" :value="selected.sourceAccount" :label="t('fba.column.sourceAccount')" icon-copy />
        <span class="dw-count">{{ t('domestic.ws.matchCount', { count: selected.warehouseCount }) }}</span>
        <button class="dw-link" type="button" @click="closeComparison">{{ t('domestic.ws.closeBreakout') }}</button>
      </template>
    </header>
    <template v-if="selected">
      <p class="dw-grain">{{ t('domestic.sku.sumHint') }}</p>
      <DomesticTransitTable :comparison="selected" :rows="selected.warehouses" :columns="columns" :published="published" :locked="locked"
        :inspected-key="inspectedKey" @inspect="emit('inspect', $event)" />
    </template>
    <p v-else class="dw-grain">{{ t('domestic.ws.selectHint') }}</p>
  </section>
</template>
