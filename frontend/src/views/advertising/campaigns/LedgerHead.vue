<script setup lang="ts">
// Ledger header. Every header sorts the WHOLE filtered population on the server.
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t } from '../../../i18n'
import type { SortSpec } from '../../../types/common'
import SortHead from '../components/SortHead.vue'
import { LEDGER_METRICS, LEDGER_SHARES } from './ledgerColumns'

defineProps<{ sort: SortSpec<string> | null }>()
const emit = defineEmits<{ sort: [value: SortSpec<string>] }>()

const label = (field: (typeof LEDGER_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const hint = (field: (typeof LEDGER_METRICS)[number]): string | undefined => {
  const key = metricDef(CAMPAIGN_METRICS, field).hintKey
  return key ? t(key) : undefined
}
</script>

<template>
  <thead>
    <tr>
      <th scope="col" class="ads-num ads-pin">#</th>
      <SortHead field="name" :label="t('campaign.name')" :sort="sort" textual class="ads-pin-2" @sort="emit('sort', $event)" />
      <SortHead field="state" :label="t('ads.col.state')" :sort="sort" textual @sort="emit('sort', $event)" />
      <SortHead field="servingStatus" :label="t('ads.col.serving')" :sort="sort" textual @sort="emit('sort', $event)" />
      <SortHead v-for="field in LEDGER_METRICS" :key="field" :field="field" :label="label(field)" :hint="hint(field)" :sort="sort" @sort="emit('sort', $event)" />
      <SortHead v-for="share in LEDGER_SHARES" :key="share.field" :field="share.field" :label="t(share.labelKey)" :hint="t('ads.share.hint')" :sort="sort" @sort="emit('sort', $event)" />
    </tr>
  </thead>
</template>
