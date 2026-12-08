<script setup lang="ts">
// Keyword/targeting usage evidence body (AC-ADV-15). Used in the drawer and in the detail tab.
import { computed, watch } from 'vue'
import { fetchUsageEvidence } from '../../../api/advertising'
import ProvenanceBar from '../../../components/layout/ProvenanceBar.vue'
import DataState from '../../../components/state/DataState.vue'
import IdText from '../../../components/value/IdText.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import ValueText from '../../../components/value/ValueText.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { CampaignDetailAddress } from '../../../types/advertising'
import { isResultStale } from '../../../utils/stale'

const props = defineProps<{ address: CampaignDetailAddress | null; active: boolean }>()

const request = useRequest(fetchUsageEvidence)

// Evidence belongs to one campaign: when the panel is reused for another campaign the held rows are dropped
// first, so they are never shown (dimmed or after a failure) under the wrong campaign.
let loadedIdentity: string | null = null
watch(
  () => (props.active && props.address ? JSON.stringify(props.address) : null),
  (key) => {
    if (key === null || !props.address) return
    const identity = `${props.address.marketId}:${props.address.campaignId}`
    if (loadedIdentity !== null && loadedIdentity !== identity) request.reset()
    loadedIdentity = identity
    void request.run(props.address)
  },
  { immediate: true },
)

const stale = computed(() => isResultStale(request.phase.value, request.dataParams.value, props.address))
</script>

<template>
  <div class="evidence">
    <ProvenanceBar :meta="request.data.value" :count="request.data.value?.count ?? null" />
    <DataState
      :phase="request.phase.value"
      :error="request.error.value"
      :has-data="request.data.value !== null"
      :is-empty="(request.data.value?.rows.length ?? 0) === 0"
      :meta="request.data.value"
      :stale="stale"
      :empty-title="t('evidence.empty')"
      @retry="request.retry"
    >
      <el-table :data="request.data.value?.rows ?? []" size="small" border max-height="var(--yfn-table-max-h)">
        <el-table-column :label="t('evidence.text')" min-width="200">
          <template #default="{ row }"><span class="evidence__text">{{ row.text }}</span></template>
        </el-table-column>
        <el-table-column :label="t('evidence.family')" width="130">
          <template #default="{ row }">
            <TagBadge :label="row.sourceFamily === 'keyword' ? t('family.keyword') : t('family.productTarget')" tone="info" />
          </template>
        </el-table-column>
        <el-table-column :label="t('evidence.targetType')" prop="targetType" width="130" />
        <el-table-column :label="t('evidence.targetId')" min-width="160">
          <template #default="{ row }"><IdText :value="row.targetId" :label="t('evidence.targetId')" icon-copy /></template>
        </el-table-column>
        <el-table-column :label="t('evidence.firstSeen')" width="110">
          <template #default="{ row }">
            <span v-if="row.firstSeen" class="yfn-num">{{ row.firstSeen }}</span>
            <ValueText v-else state="null" />
          </template>
        </el-table-column>
        <el-table-column :label="t('evidence.lastSeen')" width="110">
          <template #default="{ row }">
            <span v-if="row.lastSeen" class="yfn-num">{{ row.lastSeen }}</span>
            <ValueText v-else state="null" />
          </template>
        </el-table-column>
        <el-table-column :label="t('provenance.source')" prop="source" min-width="140" />
      </el-table>
    </DataState>
  </div>
</template>

<style scoped>
.evidence {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-3);
}

.evidence__text {
  overflow-wrap: anywhere;
}
</style>
