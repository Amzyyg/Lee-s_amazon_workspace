<script setup lang="ts">
// Regional ASIN identity: thumbnail (http/https only, placeholder on load error), ASIN, region and a two-line title (full title
// on hover). The source account is kept in the row data for identity but is never shown. UK and EU are different regions of
// the same ASIN; the badge keeps them apart.
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { AnomalyRow } from '../../types/anomalies'
import AnomalyAsinThumbnail from './AnomalyAsinThumbnail.vue'
import './anomalies.css'

defineProps<{ row: AnomalyRow }>()
</script>

<template>
  <div class="an-prod">
    <AnomalyAsinThumbnail :url="row.imageUrl" :asin="row.asin" :title="row.title" />
    <span class="an-prod__text">
      <span class="an-prod__id">
        <IdText :value="row.asin" label="ASIN" :max="24" icon-copy />
        <TagBadge :label="t(row.region === 'UK' ? 'anomalies.region.UK' : 'anomalies.region.EU')" :tone="row.region === 'UK' ? 'brand' : 'info'" />
      </span>
      <span class="an-prod__title" :title="row.title ?? undefined">{{ row.title ?? t('anomalies.row.noTitle') }}</span>
    </span>
  </div>
</template>
