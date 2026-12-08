<script setup lang="ts">
// One-row filter strip: shop (all / AZ01 / AZ12) and region (all / UK / EU). Draft / apply / discard / reset like the
// other dense bars: Ctrl or Cmd + Enter applies. When nothing is changed the primary button re-runs the applied query,
// which is the explicit refresh (the page never polls).
import { computed, useId } from 'vue'
import { t } from '../../i18n'
import { AGING_REGIONS, AGING_SHOPS, type AgingQuery, type AgingRegion, type AgingShop } from '../../types/inventoryAging'
import './aging.css'

const props = defineProps<{ draft: AgingQuery; dirty: boolean; loading: boolean }>()
const emit = defineEmits<{ patch: [value: Partial<AgingQuery>]; apply: []; discard: []; reset: [] }>()

const uid = useId()
const shopLabelId = `${uid}-shop`
const regionLabelId = `${uid}-region`

const applyLabel = computed(() => (props.dirty ? t('query.apply') : t('aging.action.refresh')))

function shopText(shop: AgingShop): string {
  return shop === 'all' ? t('aging.shop.all') : shop
}

function regionText(region: AgingRegion): string {
  return region === 'all' ? t('aging.region.all') : region
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    emit('apply')
  }
}
</script>

<template>
  <div class="ag-bar" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="ag-bar__row">
      <div class="ag-f">
        <span :id="shopLabelId" class="ag-f__l">{{ t('aging.filter.shop') }}</span>
        <el-radio-group :model-value="draft.shop" :aria-labelledby="shopLabelId" @update:model-value="(value: string | number | boolean) => emit('patch', { shop: value as AgingShop })">
          <el-radio-button v-for="entry in AGING_SHOPS" :key="entry" :value="entry">{{ shopText(entry) }}</el-radio-button>
        </el-radio-group>
      </div>

      <div class="ag-f">
        <span :id="regionLabelId" class="ag-f__l">{{ t('aging.filter.region') }}</span>
        <el-radio-group :model-value="draft.region" :aria-labelledby="regionLabelId" @update:model-value="(value: string | number | boolean) => emit('patch', { region: value as AgingRegion })">
          <el-radio-button v-for="entry in AGING_REGIONS" :key="entry" :value="entry">{{ regionText(entry) }}</el-radio-button>
        </el-radio-group>
      </div>

      <div class="ag-bar__actions">
        <span v-if="dirty" class="ag-bar__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" @click="emit('apply')">{{ applyLabel }}</el-button>
      </div>
    </div>
  </div>
</template>
