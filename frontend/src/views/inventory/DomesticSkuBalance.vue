<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DomesticSkuGroup } from '../../types/domesticInventory'
import { skuTotalOf } from './domesticSkuRows'
import type { FbaColumnDef } from './fbaColumns'
import DomesticQuantity from './DomesticQuantity.vue'

const props = defineProps<{ group: DomesticSkuGroup; column: FbaColumnDef; showCoverage?: boolean }>()
const total = computed(() => skuTotalOf(props.group, props.column))
const coverage = computed(() => total.value === null ? '' : t('domestic.ws.coverage', { reported: total.value.reported, missing: total.value.missing }))
</script>

<template>
  <div class="dw-balance" :title="coverage">
    <DomesticQuantity :value="total?.sum ?? null" />
    <small v-if="total && (showCoverage || total.missing > 0)" :class="{ 'dw-warn': total.missing > 0 }">{{ coverage }}</small>
    <small v-if="group.unitConflict" class="dw-warn" :title="t('domestic.sku.unitConflictHint')">{{ t('domestic.ws.mixed') }}</small>
  </div>
</template>
