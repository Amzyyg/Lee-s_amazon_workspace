<script setup lang="ts">
// Flat campaign table (DESIGN_APPROVAL 4.1). Column order is approved; sorting is server-side.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import MetricColumns from '../../../components/table/MetricColumns.vue'
import IdText from '../../../components/value/IdText.vue'
import StatusPair from '../../../components/value/StatusPair.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import ValueText from '../../../components/value/ValueText.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { CAMPAIGN_METRICS } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type { CampaignIdentity, CampaignRow, CampaignSortField } from '../../../types/advertising'
import type { SortSpec } from '../../../types/common'

const props = defineProps<{
  rows: CampaignRow[]
  visibleGroups: string[]
  comparisonEnabled: boolean
  sort: SortSpec<CampaignSortField> | null
  startDate: string
  endDate: string
}>()

const emit = defineEmits<{ sort: [value: SortSpec<CampaignSortField> | null]; evidence: [identity: CampaignIdentity] }>()

const router = useRouter()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('sm'))

const defaultSort = computed(() =>
  props.sort ? { prop: props.sort.field, order: props.sort.direction === 'asc' ? 'ascending' : 'descending' } : undefined,
)

function detailLocation(identity: CampaignIdentity) {
  // Only marketId, campaignId and the date scope are carried (AC-ADV-20).
  return {
    name: 'adv-campaign-detail',
    params: { marketId: identity.marketId, campaignId: identity.campaignId },
    query: { from: props.startDate, to: props.endDate },
  }
}

function openNewWindow(identity: CampaignIdentity): void {
  const href = router.resolve(detailLocation(identity)).href
  window.open(href, '_blank', 'noopener')
}

function onSortChange(payload: { prop: string | null; order: 'ascending' | 'descending' | null }): void {
  if (!payload.prop || !payload.order) emit('sort', null)
  else emit('sort', { field: payload.prop as CampaignSortField, direction: payload.order === 'ascending' ? 'asc' : 'desc' })
}

const categoryKey = (category: string): MessageKey => `category.${category}` as MessageKey
const targetingKey = (mode: string): MessageKey => `targeting.${mode}` as MessageKey

function rowKey(row: CampaignRow): string {
  return `${row.identity.marketId}:${row.identity.campaignId}`
}

function metricsOf(row: CampaignRow) {
  return row.metrics
}

function comparisonOf(row: CampaignRow) {
  return row.comparison
}
</script>

<template>
  <el-table
    :data="rows"
    :row-key="rowKey"
    size="small"
    border
    max-height="var(--yfn-table-max-h)"
    :default-sort="defaultSort"
    class="ctable"
    @sort-change="onSortChange"
  >
    <el-table-column :fixed="fixed ? 'left' : false" prop="name" :label="t('campaign.name')" min-width="260" sortable="custom">
      <template #default="{ row }">
        <span class="yfn-cell-stack">
          <RouterLink :to="detailLocation(row.identity)" class="ctable__name">{{ row.identity.name }}</RouterLink>
          <span class="ctable__ids">
            <IdText :value="row.identity.marketId" :label="t('campaign.marketId')" :prefix="t('campaign.marketIdShort')" :max="14" icon-copy />
            <IdText :value="row.identity.campaignId" :label="t('campaign.campaignId')" :prefix="t('campaign.campaignIdShort')" :max="16" icon-copy />
          </span>
        </span>
      </template>
    </el-table-column>
    <el-table-column :label="t('campaign.adType')" width="72">
      <template #default="{ row }"><TagBadge :label="row.identity.adType" tone="brand" /></template>
    </el-table-column>
    <el-table-column :label="t('campaign.targeting')" width="104">
      <template #default="{ row }">{{ t(targetingKey(row.identity.targetingMode)) }}</template>
    </el-table-column>
    <el-table-column :label="t('campaign.category')" width="112">
      <template #default="{ row }">{{ t(categoryKey(row.identity.targetingCategory)) }}</template>
    </el-table-column>
    <el-table-column :label="t('campaign.status')" min-width="200">
      <template #default="{ row }"><StatusPair :state="row.identity.status" /></template>
    </el-table-column>
    <el-table-column :label="t('campaign.portfolio')" min-width="140">
      <template #default="{ row }">
        <span v-if="row.identity.portfolioName">{{ row.identity.portfolioName }}</span>
        <ValueText v-else state="null" />
      </template>
    </el-table-column>
    <el-table-column :label="t('campaign.currency')" width="80">
      <template #default="{ row }"><span class="yfn-mono">{{ row.identity.currency }}</span></template>
    </el-table-column>
    <MetricColumns
      :defs="CAMPAIGN_METRICS"
      :visible-groups="visibleGroups"
      :metrics-of="metricsOf"
      :comparison-of="comparisonOf"
      :comparison-enabled="comparisonEnabled"
    />
    <el-table-column :fixed="fixed ? 'right' : false" :label="t('table.actions')" width="200">
      <template #default="{ row }">
        <span class="yfn-row-actions">
          <RouterLink :to="detailLocation(row.identity)">{{ t('campaign.details') }}</RouterLink>
          <el-button link size="small" @click="openNewWindow(row.identity)">{{ t('campaign.newWindow') }}</el-button>
          <el-button link size="small" @click="emit('evidence', row.identity)">{{ t('campaign.evidence') }}</el-button>
        </span>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.ctable {
  width: 100%;
}

.ctable__name {
  font-weight: var(--yfn-fw-semibold);
  overflow-wrap: anywhere;
}

.ctable__ids {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--yfn-space-2);
}
</style>
