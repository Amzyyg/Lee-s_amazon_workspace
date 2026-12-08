<script setup lang="ts">
// A single published warehouse field, identical in the register and the breakout.
import { computed } from 'vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { DomesticRow } from '../../types/domesticInventory'
import { formatTimestamp } from '../../utils/format'
import { columnValue, type FbaColumnDef } from './fbaColumns'
import DomesticQuantity from './DomesticQuantity.vue'

const props = defineProps<{ row: DomesticRow; column: FbaColumnDef; serverColumns: ReadonlySet<string> }>()
const value = computed(() => columnValue(props.row, props.column))
const identity = computed(() => props.row.identity)
</script>

<template>
  <DomesticQuantity v-if="column.kind === 'quantity'" :value="value" />
  <template v-else-if="column.kind === 'image'">
    <img v-if="value" class="dw-thumb" :src="value" alt="" loading="lazy" referrerpolicy="no-referrer" />
    <span v-else class="dw-noimg" :title="t('listing.noImage')" />
  </template>
  <div v-else-if="column.kind === 'product'" class="dw-stack">
    <span v-if="value" class="dw-clip" :title="value">{{ value }}</span><ValueText v-else state="null" />
    <small v-if="serverColumns.has('brand') && identity.brandName" class="dw-clip" :title="identity.brandName">{{ identity.brandName }}</small>
  </div>
  <div v-else-if="column.key === 'sku'" class="dw-stack">
    <IdText :value="value" :label="t('listing.sku')" :max="18" icon-copy />
    <small><IdText :prefix="t('fba.column.sourceAccount')" :label="t('fba.column.sourceAccount')" :value="identity.sourceAccount" :max="18" icon-copy /></small>
  </div>
  <div v-else-if="column.key === 'warehouse'" class="dw-stack">
    <strong v-if="value" class="dw-clip" :title="value">{{ value }}</strong><ValueText v-else state="null" />
    <small><IdText :label="t('fba.column.warehouseId')" :value="identity.warehouseId" :max="16" icon-copy /></small>
  </div>
  <div v-else-if="column.kind === 'category'" class="dw-stack">
    <span v-if="identity.categoryName ?? identity.categoryCode" class="dw-clip" :title="identity.categoryName ?? identity.categoryCode ?? undefined">{{ identity.categoryName ?? identity.categoryCode }}</span>
    <ValueText v-else state="null" />
    <IdText :value="identity.categoryCode" :label="t('fba.column.category')" :max="12" icon-copy />
    <TagBadge v-if="identity.categoryMatched === false" tone="warning" :label="t('fba.category.unclassified')" :title="t('fba.category.unclassifiedHint')" />
  </div>
  <template v-else-if="column.kind === 'timestamp'">
    <time v-if="value" :datetime="value" :title="value">{{ formatTimestamp(value) ?? value }}</time><ValueText v-else state="null" />
  </template>
  <span v-else-if="value !== null" class="dw-clip" :title="value">{{ value }}</span><ValueText v-else state="null" />
</template>
