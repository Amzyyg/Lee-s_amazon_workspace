<script setup lang="ts">
// The collapsed "+N more ASINs" disclosure of one campaign. The first ASINs stay inline in the table; the rest are built only
// once the native <details> is OPEN (toggle event: mouse, Enter or Space on the summary), so a many-ASIN campaign costs no
// thumbnail / copy-button components, and no product lookup, while it is closed. Closing it drops the list again; every
// ASIN is still reachable with the keyboard through the summary. Product details are matched by the exact ASIN only.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import type { AnomalyCampaignProduct } from '../../types/anomalies'
import AnomalyCampaignAsin from './AnomalyCampaignAsin.vue'
import './anomalies.css'

const props = defineProps<{ asins: readonly string[]; products: readonly AnomalyCampaignProduct[] }>()

const open = ref(false)
function onToggle(event: Event): void {
  open.value = (event.target as HTMLDetailsElement).open === true
}

// Evaluated only while the list is rendered (computed values are lazy): no lookup table for a closed disclosure.
const productByAsin = computed(() => {
  const map = new Map<string, AnomalyCampaignProduct>()
  for (const product of props.products) if (!map.has(product.asin)) map.set(product.asin, product)
  return map
})
</script>

<template>
  <details @toggle="onToggle">
    <summary>{{ t('anomalies.asin.more', { count: asins.length }) }}</summary>
    <ul v-if="open" class="an-asins an-asins--rest">
      <li v-for="asin in asins" :key="asin">
        <AnomalyCampaignAsin :asin="asin" :product="productByAsin.get(asin) ?? null" />
      </li>
    </ul>
  </details>
</template>
