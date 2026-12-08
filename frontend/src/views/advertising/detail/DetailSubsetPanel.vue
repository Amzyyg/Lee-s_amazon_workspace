<script setup lang="ts">
// One campaign-detail subset tab (AC-ADV-23..30). Own request, sort and pager.
// Narrowing uses stable IDs only (AC-ADV-29). Placement totals are never summed with campaign facts.
import { computed, ref, watch } from 'vue'
import { fetchDetailSubset } from '../../../api/advertising'
import ProvenanceBar from '../../../components/layout/ProvenanceBar.vue'
import DataState from '../../../components/state/DataState.vue'
import ConversionNote from '../../../components/value/ConversionNote.vue'
import MetricColumns from '../../../components/table/MetricColumns.vue'
import TablePager from '../../../components/table/TablePager.vue'
import TotalsStrip from '../../../components/table/TotalsStrip.vue'
import IdText from '../../../components/value/IdText.vue'
import StatusPair from '../../../components/value/StatusPair.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import ValueText from '../../../components/value/ValueText.vue'
import { useRequest } from '../../../composables/useRequest'
import { CAMPAIGN_METRIC_GROUPS, CAMPAIGN_METRICS } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type {
  CampaignDetailAddress,
  CampaignMetricKey,
  DetailSubsetKey,
  DetailSubsetRequest,
  SearchTermRow,
} from '../../../types/advertising'
import { DEFAULT_PAGE_SIZE, type SortSpec } from '../../../types/common'
import { isResultStale } from '../../../utils/stale'

const props = defineProps<{
  subset: DetailSubsetKey
  address: CampaignDetailAddress
  adGroupId: string | null
  targetId: string | null
  active: boolean
}>()

const emit = defineEmits<{ estimate: [row: SearchTermRow] }>()

const NARROWABLE: readonly DetailSubsetKey[] = ['products', 'keywords', 'targets', 'searchTerms']
const allGroups = CAMPAIGN_METRIC_GROUPS.map((group) => group.key)

const page = ref(1)
const pageSize = ref(DEFAULT_PAGE_SIZE)
const sort = ref<SortSpec<CampaignMetricKey> | null>({ field: 'cost', direction: 'desc' })
const request = useRequest((req: DetailSubsetRequest, signal: AbortSignal) => fetchDetailSubset(props.subset, req, signal))

const narrowable = computed(() => NARROWABLE.includes(props.subset))
const requestValue = computed<DetailSubsetRequest>(() => ({
  address: props.address,
  adGroupId: narrowable.value ? props.adGroupId : null,
  targetId: narrowable.value ? props.targetId : null,
  sort: sort.value,
  page: page.value,
  pageSize: pageSize.value,
}))

// Rows belong to one campaign. When the route moves to another campaign (the panel is reused), the held
// rows are dropped so that they are never shown under the new campaign while it loads or if it fails.
let loadedIdentity: string | null = null
watch(
  () => [props.active, JSON.stringify(requestValue.value)] as const,
  ([active]) => {
    const identityKey = `${props.address.marketId}:${props.address.campaignId}`
    if (loadedIdentity !== null && loadedIdentity !== identityKey) request.reset()
    loadedIdentity = identityKey
    if (active) void request.run(requestValue.value)
  },
  { immediate: true },
)

const stale = computed(() => isResultStale(request.phase.value, request.dataParams.value, requestValue.value))

watch(
  () => [props.adGroupId, props.targetId, JSON.stringify(props.address)],
  () => {
    page.value = 1
  },
)

function onSortChange(payload: { prop: string | null; order: 'ascending' | 'descending' | null }): void {
  sort.value =
    payload.prop && payload.order
      ? { field: payload.prop as CampaignMetricKey, direction: payload.order === 'ascending' ? 'asc' : 'desc' }
      : null
  page.value = 1
}

function onPageSize(value: number): void {
  pageSize.value = value
  page.value = 1
}

function matchLabel(value: string): string {
  return t(`matchType.${value}` as MessageKey)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function metricsOf(row: any) {
  return row.metrics
}
</script>

<template>
  <div class="subset">
    <ProvenanceBar :meta="request.data.value" :count="request.data.value?.count ?? null" />
    <ConversionNote v-if="request.data.value" :conversion="request.data.value.conversion" :requested="address.displayCurrency" />
    <DataState
      :phase="request.phase.value"
      :error="request.error.value"
      :has-data="request.data.value !== null"
      :is-empty="(request.data.value?.rows.length ?? 0) === 0"
      :meta="request.data.value"
      :stale="stale"
      :empty-title="t('detail.empty')"
      @retry="request.retry"
    >
      <TotalsStrip :totals="request.data.value?.totals ?? null" :defs="CAMPAIGN_METRICS" :visible-groups="allGroups" :comparison-enabled="false" />
      <el-table :data="request.data.value?.rows ?? []" size="small" border max-height="var(--yfn-table-max-h)" @sort-change="onSortChange">
        <template v-if="subset === 'adGroups'">
          <el-table-column :label="t('detail.adGroup')" min-width="220" fixed="left">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span>{{ row.name }}</span>
                <IdText :value="row.adGroupId" :label="t('detail.adGroupId')" icon-copy />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.adGroupState')" min-width="200">
            <template #default="{ row }"><StatusPair :state="row.state" /></template>
          </el-table-column>
        </template>

        <template v-else-if="subset === 'products'">
          <el-table-column :label="t('detail.product')" min-width="200" fixed="left">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <IdText :value="row.asin" :label="t('listing.asin')" :prefix="t('listing.asin')" icon-copy />
                <IdText :value="row.sku" :label="t('listing.sku')" :prefix="t('listing.sku')" icon-copy />
                <IdText :value="row.productAdId" :label="t('detail.productAdId')" :prefix="t('detail.productAdIdShort')" icon-copy />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.adGroup')" min-width="180">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span v-if="row.adGroupName">{{ row.adGroupName }}</span>
                <IdText :value="row.adGroupId" :label="t('detail.adGroupId')" icon-copy />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.productState')" min-width="180">
            <template #default="{ row }"><StatusPair :state="row.productState" /></template>
          </el-table-column>
          <el-table-column :label="t('detail.adGroupState')" min-width="180">
            <template #default="{ row }"><StatusPair :state="row.adGroupState" :show-delivery="false" /></template>
          </el-table-column>
        </template>

        <template v-else-if="subset === 'keywords' || subset === 'targets'">
          <el-table-column :label="subset === 'keywords' ? t('detail.keyword') : t('detail.target')" min-width="220" fixed="left">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span class="subset__text">{{ subset === 'keywords' ? row.keywordText : row.targetExpression }}</span>
                <IdText
                  :value="subset === 'keywords' ? row.keywordId : row.targetId"
                  :label="t('detail.targetId')"
                  :prefix="t('detail.idShort')"
                  icon-copy
                />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="subset === 'keywords' ? t('detail.matchType') : t('detail.targetType')" width="120">
            <template #default="{ row }">{{ subset === 'keywords' ? matchLabel(row.matchType) : row.targetType }}</template>
          </el-table-column>
          <el-table-column :label="t('terms.origin')" width="110">
            <template #default="{ row }">
              <TagBadge :label="row.origin === 'manual' ? t('origin.manual') : t('origin.automatic')" tone="info" />
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.adGroup')" min-width="160">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span v-if="row.adGroupName">{{ row.adGroupName }}</span>
                <IdText :value="row.adGroupId" :label="t('detail.adGroupId')" icon-copy />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('campaign.status')" min-width="180">
            <template #default="{ row }"><StatusPair :state="row.state" /></template>
          </el-table-column>
        </template>

        <template v-else-if="subset === 'searchTerms'">
          <el-table-column :label="t('detail.searchTerm')" min-width="220" fixed="left">
            <template #default="{ row }"><span class="subset__text">{{ row.searchTerm }}</span></template>
          </el-table-column>
          <el-table-column :label="t('terms.family')" width="130">
            <template #default="{ row }">
              <TagBadge :label="row.sourceFamily === 'keyword' ? t('family.keyword') : t('family.productTarget')" tone="info" />
            </template>
          </el-table-column>
          <el-table-column :label="t('terms.origin')" width="110">
            <template #default="{ row }">
              <TagBadge :label="row.origin === 'manual' ? t('origin.manual') : t('origin.automatic')" tone="neutral" />
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.target')" min-width="200">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span v-if="row.targetText">{{ row.targetText }}</span>
                <IdText v-if="row.targetId" :value="row.targetId" :label="t('detail.targetId')" icon-copy />
                <TagBadge v-else :label="t('terms.noTargetId')" tone="warning" />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('detail.adGroup')" min-width="160">
            <template #default="{ row }">
              <span v-if="row.adGroupName">{{ row.adGroupName }}</span>
              <IdText v-else-if="row.adGroupId" :value="row.adGroupId" :label="t('detail.adGroupId')" icon-copy />
              <ValueText v-else state="null" />
            </template>
          </el-table-column>
        </template>

        <template v-else>
          <el-table-column :label="t('detail.placement')" prop="placementName" min-width="200" fixed="left" />
        </template>

        <MetricColumns :defs="CAMPAIGN_METRICS" :metrics-of="metricsOf" />

        <el-table-column v-if="subset === 'searchTerms'" :label="t('table.actions')" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link size="small" class="subset__whatif" @click="emit('estimate', row)">{{ t('terms.estimateRemoval') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
      <TablePager
        v-model:page="page"
        :page-size="pageSize"
        :count="request.data.value?.count ?? null"
        :rows-on-page="request.data.value?.rows.length ?? 0"
        :disabled="request.phase.value === 'loading'"
        @update:page-size="onPageSize"
      />
    </DataState>
  </div>
</template>

<style scoped>
.subset {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
}

.subset__text {
  overflow-wrap: anywhere;
}

.subset__whatif {
  color: var(--yfn-whatif-600);
}
</style>
