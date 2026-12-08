<script setup lang="ts">
// Search terms of ONE exact target (C4 / C4a). The server decides applicability (AUTO / BROAD / PHRASE only, never
// EXACT), the parent-CVR threshold and every row state; this panel shows the exact rows with identity, the JEV relevance of
// THIS exact target (DrJevTermsPanel kind="target"), the cross-campaign evidence of the SAME ASIN / exact term within the
// actual ad type (not an account-wide view) and every further table (e.g. `term-sources`) generically.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DrAdQuery, DrTable } from '../../types/dailyReview'
import type { DrBundle } from './drGraph'
import DrEvidenceTable from './DrEvidenceTable.vue'
import DrJevTermsPanel from './DrJevTermsPanel.vue'
import { tableAnchor } from './drFormat'

const props = withDefaults(defineProps<{ bundle: DrBundle; query: DrAdQuery; asin: string; sourceAccount: string; campaignLabel?: string; targetLabel?: string }>(), { campaignLabel: '', targetLabel: '' })

const tables = computed(() => props.bundle.response.tables)
const terms = computed<DrTable | null>(() => tables.value.find((table) => table.id === 'search-terms') ?? null)
const cross = computed<DrTable | null>(() => tables.value.find((table) => table.id === 'cross-campaign') ?? null)
const others = computed(() => tables.value.filter((table) => table.id !== 'search-terms' && table.id !== 'cross-campaign'))
const anchor = (id: string): string => tableAnchor(props.bundle.key, id)
const day = computed(() => props.bundle.response.queryEcho.endDate)
</script>

<template>
  <div class="dr-terms">
    <p class="dr-chain__scope">
      <span class="bd-chip bd-chip--scope">{{ query.adType }}</span>
      <template v-if="campaignLabel"><span class="bd-muted">{{ t('dr.id.campaign') }}</span> <strong>{{ campaignLabel }}</strong></template>
      <template v-if="targetLabel"><span class="bd-muted">{{ t('dr.id.target') }}</span> <strong>{{ targetLabel }}</strong></template>
    </p>

    <DrEvidenceTable v-if="terms" :table="terms" :anchor-id="anchor('search-terms')" />
    <p v-else class="bd-empty">{{ t('dr.terms.none') }}</p>

    <DrJevTermsPanel kind="target" :table="terms" :query="query" :day="day" :asin="asin" :source-account="sourceAccount" :signature="bundle.key" />

    <DrEvidenceTable v-if="cross" :table="cross" :anchor-id="anchor('cross-campaign')" />
    <p v-else class="bd-empty">{{ t('dr.terms.noCross') }}</p>
    <p class="bd-muted">{{ t('dr.terms.crossNote') }}</p>
    <DrEvidenceTable v-for="table in others" :key="table.id" :table="table" :anchor-id="anchor(table.id)" />
  </div>
</template>
