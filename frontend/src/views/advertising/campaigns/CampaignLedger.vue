<script setup lang="ts">
// Flat campaign ledger: server sort of the whole filtered population, fixed bottom total of the WHOLE population
// (one line per currency), contribution bars, budget as of the end date, utilization bars.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { CampaignRow, CampaignSortField, CampaignTotals } from '../../../types/advertising'
import type { SortSpec } from '../../../types/common'
import { sumCurrency } from '../adsFormat'
import { campaignRowKey, LEDGER_COLUMN_COUNT } from './ledgerColumns'
import CampaignRowCells from './CampaignRowCells.vue'
import LedgerHead from './LedgerHead.vue'
import TotalCells from './TotalCells.vue'

const props = withDefaults(
  defineProps<{
    rows: CampaignRow[]
    totals: CampaignTotals | null
    count: number | null
    page: number
    pageSize: number
    sort: SortSpec<CampaignSortField> | null
    compare: boolean
    startDate: string
    endDate: string
    cohort: number | null
    selectedKey?: string | null
  }>(),
  { selectedKey: null },
)
const emit = defineEmits<{ sort: [value: SortSpec<string>]; select: [row: CampaignRow | null] }>()

const markets = computed(() => new Set(props.rows.map((row) => row.identity.marketId)))
const showMarket = computed(() => markets.value.size > 1)
const lines = computed(() => props.totals ?? [])
const mixedCurrency = computed(() => lines.value.length > 1)
const costShareReason = computed(() => (mixedCurrency.value ? t('ads.share.mixedCurrency') : undefined))
const offset = computed(() => (props.page - 1) * props.pageSize)

function isInnerControl(target: EventTarget | null, currentTarget: EventTarget | null): boolean {
  if (!(target instanceof Element) || target === currentTarget) return false
  const interactive = target.closest('a, button, input, select, textarea, [role="button"]')
  return interactive !== null && interactive !== currentTarget
}
function onRowClick(row: CampaignRow, event: MouseEvent): void {
  if (isInnerControl(event.target, event.currentTarget)) return
  emit('select', props.selectedKey === campaignRowKey(row) ? null : row)
}
function onRowKeydown(row: CampaignRow, event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  if (isInnerControl(event.target, event.currentTarget)) return
  event.preventDefault()
  emit('select', props.selectedKey === campaignRowKey(row) ? null : row)
}
</script>

<template>
  <div class="ads-scroll" tabindex="0" :aria-label="t('ads.ledger.region')">
    <table class="ads-table" :class="{ 'ads-table--compare': compare }">
      <LedgerHead :sort="sort" @sort="emit('sort', $event)" />
      <tbody>
        <tr
          v-for="(row, index) in rows"
          :key="campaignRowKey(row)"
          tabindex="0"
          class="ads-row-pick"
          :data-campaign-key="campaignRowKey(row)"
          :aria-selected="selectedKey === campaignRowKey(row)"
          :class="{ 'is-scope': selectedKey === campaignRowKey(row) }"
          @click="onRowClick(row, $event)"
          @keydown="onRowKeydown(row, $event)"
        >
          <CampaignRowCells
            :row="row"
            :number="offset + index + 1"
            :compare="compare"
            :start-date="startDate"
            :end-date="endDate"
            :show-market="showMarket"
            :cost-share-reason="costShareReason"
          />
        </tr>
      </tbody>
      <tfoot v-if="rows.length > 0">
        <tr v-for="(line, index) in lines" :key="line.currency ?? `line-${index}`">
          <th scope="row" class="ads-pin">{{ t('ads.total.short') }}</th>
          <td class="ads-pin-2">
            <strong>{{ t('ads.total.title') }}</strong>
            <span class="ads-sub">
              <template v-if="count !== null">{{ t('ads.total.campaigns', { count }) }}</template>
              <template v-if="line.currency"> · {{ line.currency }}</template>
              <template v-if="compare && cohort !== null && index === 0"> · {{ t('ads.total.cohort', { with: cohort, count: count ?? '?' }) }}</template>
            </span>
            <span v-if="mixedCurrency && index === 0" class="ads-sub">{{ t('ads.total.mixed', { currencies: sumCurrency(lines) }) }}</span>
          </td>
          <td /><td />
          <TotalCells :line="line" :compare="compare" :base="lines.length === 1" />
        </tr>
        <tr v-if="lines.length === 0">
          <td :colspan="LEDGER_COLUMN_COUNT" class="ads-empty">{{ t('ads.total.unavailable') }}</td>
        </tr>
      </tfoot>
    </table>
    <p v-if="rows.length === 0" class="ads-empty">{{ t('campaigns.empty') }}</p>
  </div>
</template>
