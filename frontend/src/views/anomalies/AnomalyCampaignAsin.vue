<script setup lang="ts">
// One related ASIN of a campaign: real thumbnail (when the backend sent one for exactly this ASIN), the full ASIN with a copy
// button and the product title as a hover hint. The ASIN is always shown, whether or not product details exist.
import IdText from '../../components/value/IdText.vue'
import type { AnomalyCampaignProduct } from '../../types/anomalies'
import AnomalyAsinThumbnail from './AnomalyAsinThumbnail.vue'
import './anomalies.css'

defineProps<{ asin: string; product: AnomalyCampaignProduct | null }>()
</script>

<template>
  <span class="an-asin" :title="product?.title ?? undefined">
    <AnomalyAsinThumbnail :url="product?.imageUrl ?? null" :asin="asin" :title="product?.title" />
    <IdText :value="asin" label="ASIN" :max="24" icon-copy />
  </span>
</template>
