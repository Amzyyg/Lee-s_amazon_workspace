<script setup lang="ts">
// Same-text keyword records in the ASIN-related active campaigns, by match type. "Unknown" is never "enabled":
// the dash/count shows only confirmed-enabled records. Rows expand to the contributing campaigns / ad groups / targets.
import { ref } from 'vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type { GlobalDetail, MatchGroup } from '../../../types/adsWorkflow'
import { REPORT_METRICS } from '../../../types/adsWorkflow'
import DeliveryPill from '../components/DeliveryPill.vue'
import MatchChip from '../components/MatchChip.vue'
import MetricCell from '../components/MetricCell.vue'
import GlobalDetailTable from './GlobalDetailTable.vue'

defineProps<{ matches: MatchGroup[]; current: GlobalDetail | null; today: string | null }>()

const open = ref<string[]>([])
function toggle(kind: string): void {
  open.value = open.value.includes(kind) ? open.value.filter((k) => k !== kind) : [...open.value, kind]
}
const label = (field: (typeof REPORT_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const kindLabel = (kind: string): string => t(`ads.match.${kind}` as MessageKey)
</script>

<template>
  <div class="ads-scroll mp__scroll" tabindex="0" :aria-label="t('ads.global.matchRegion')">
    <table class="ads-table">
      <thead>
        <tr>
          <th scope="col">{{ t('ads.col.matchType') }}</th>
          <th scope="col">{{ t('ads.col.delivery') }}</th>
          <th scope="col" class="ads-num">{{ t('ads.global.records') }}</th>
          <th scope="col">{{ t('ads.global.latestRecord') }}</th>
          <th v-for="field in REPORT_METRICS" :key="field" scope="col" class="ads-num">{{ label(field) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="current" class="is-scope">
          <td><strong>{{ t('ads.global.currentSource') }}</strong> <MatchChip :kind="current.matchKind" :label="current.matchLabel" :raw="current.matchType" /></td>
          <td colspan="3">{{ current.campaign.name ?? current.campaign.campaignId }} <DeliveryPill :delivery="current.delivery" quiet-unknown /></td>
          <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="current.metrics[field]" /></td>
        </tr>
      </tbody>
      <tbody v-for="group in matches" :key="group.matchKind">
        <tr :class="{ 'ads-group-head': open.includes(group.matchKind) }">
          <td>
            <button type="button" class="ads-link-btn" :disabled="group.recordCount === 0" :aria-expanded="open.includes(group.matchKind)" :title="group.recordCount === 0 ? t('ads.global.noDetails') : undefined" @click="toggle(group.matchKind)">
              <span aria-hidden="true">{{ open.includes(group.matchKind) ? '▾' : '▸' }}</span>
            </button>
            <MatchChip :kind="group.matchKind" :label="kindLabel(group.matchKind)" :none="group.recordCount === 0" />
          </td>
          <td>
            <span v-if="group.recordCount === 0" class="ads-dash">&mdash;</span>
            <span v-else class="ads-tone" :class="group.enabledCount > 0 ? 'ads-tone--ok' : 'ads-tone--idle'" :title="t('ads.global.enabledHint')">
              {{ t('ads.global.enabledCount', { count: group.enabledCount }) }}
            </span>
          </td>
          <td class="ads-num"><span v-if="group.recordCount === 0" class="ads-dash">&mdash;</span><template v-else>{{ group.recordCount }}</template></td>
          <td class="yfn-num">{{ group.recordCount === 0 ? '—' : (group.latestRecordDate ?? '—') }}</td>
          <td v-for="field in REPORT_METRICS" :key="field" class="ads-num">
            <MetricCell v-if="group.recordCount > 0" :field="field" :metric="group.metrics[field]" />
            <span v-else class="ads-dash">&mdash;</span>
          </td>
        </tr>
        <tr v-if="open.includes(group.matchKind) && group.recordCount > 0">
          <td :colspan="4 + REPORT_METRICS.length"><GlobalDetailTable :details="group.details" mode="match" :today="today" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.mp__scroll {
  max-height: none;
}
</style>
