<script setup lang="ts">
import { t } from '../../../i18n'
import type { FbdCountry } from '../../../types/fbaDistribution'
import QuantityCell from '../QuantityCell.vue'
import { isZeroText, shareText, shareWidth } from './fbdModel'

defineProps<{ entry: FbdCountry | null; measure: 'sellable' | 'other' | 'total' }>()
</script>

<template>
  <div v-if="entry" class="fbd-balance-cell" :class="{ 'fbd-balance-cell--partial': entry.hasMissingQuantities }">
    <span><QuantityCell :value="entry[measure]" />
      <span v-if="entry.hasMissingQuantities" class="fbd-balance-cell__flag" tabindex="0" role="note" :title="t('fbd.missing.country')" :aria-label="t('fbd.missing.country')">!</span>
    </span>
    <template v-if="measure === 'sellable'">
      <small v-if="entry.sellableShare !== null" class="fbd-balance-cell__share" :title="t('fbw.pool.sellableShare')">
        <span class="fbd-scale" aria-hidden="true"><i :style="{ width: shareWidth(entry.sellableShare) }" /></span>
        <span class="yfn-sr-only">{{ t('fbw.pool.sellableShare') }}</span>{{ shareText(entry.sellableShare) }}
      </small>
      <small v-if="entry.other !== null && !isZeroText(entry.other)" class="fbd-balance-cell__other">{{ t('fbd.country.other') }} <QuantityCell :value="entry.other" /></small>
    </template>
  </div>
  <span v-else class="fbd-no-record" :title="t('fbd.country.noRecord')"><span aria-hidden="true">·</span><span class="yfn-sr-only">{{ t('fbd.country.noRecord') }}</span></span>
</template>
