<script setup lang="ts">
// Narrowing by stable IDs (AC-ADV-29). Option labels show name + ID; the value is always the ID.
import { computed, watch } from 'vue'
import { fetchDetailSubset } from '../../../api/advertising'
import QueryField from '../../../components/form/QueryField.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { AdGroupRow, CampaignDetailAddress, DetailSubsetRequest, KeywordRow, TargetRow } from '../../../types/advertising'

/**
 * Number of groups / keywords / targets loaded as narrowing options. When the server reports more rows than
 * were loaded, the field says so (see the partial reasons below), so a short list is never taken for the full one.
 */
const OPTION_PAGE_SIZE = 200

const props = defineProps<{
  address: CampaignDetailAddress
  adGroupId: string | null
  targetId: string | null
  /** Reason shown when the current tab does not support narrowing. */
  disabledReason: string | null
}>()

const emit = defineEmits<{ 'update:adGroupId': [value: string | null]; 'update:targetId': [value: string | null] }>()

const groups = useRequest((req: DetailSubsetRequest, signal: AbortSignal) => fetchDetailSubset('adGroups', req, signal))
const targets = useRequest((req: DetailSubsetRequest, signal: AbortSignal) => fetchDetailSubset('targets', req, signal))
const keywords = useRequest((req: DetailSubsetRequest, signal: AbortSignal) => fetchDetailSubset('keywords', req, signal))

// Options belong to one campaign: they are dropped when the route moves to another campaign.
let loadedIdentity: string | null = null
watch(
  () => JSON.stringify(props.address),
  () => {
    const identity = `${props.address.marketId}:${props.address.campaignId}`
    if (loadedIdentity !== null && loadedIdentity !== identity) {
      groups.reset()
      targets.reset()
      keywords.reset()
    }
    loadedIdentity = identity
    const base: DetailSubsetRequest = { address: props.address, adGroupId: null, targetId: null, sort: null, page: 1, pageSize: OPTION_PAGE_SIZE }
    void groups.run(base)
    void targets.run(base)
    void keywords.run(base)
  },
  { immediate: true },
)

const groupOptions = computed(() =>
  ((groups.data.value?.rows ?? []) as AdGroupRow[]).map((row) => ({ value: row.adGroupId, label: `${row.name} (${row.adGroupId})` })),
)

const targetOptions = computed(() => {
  const out: Array<{ value: string; label: string }> = []
  for (const row of (keywords.data.value?.rows ?? []) as KeywordRow[]) {
    if (row.keywordId && (!props.adGroupId || row.adGroupId === props.adGroupId)) {
      out.push({ value: row.keywordId, label: `${row.keywordText} (${row.keywordId})` })
    }
  }
  for (const row of (targets.data.value?.rows ?? []) as TargetRow[]) {
    if (row.targetId && (!props.adGroupId || row.adGroupId === props.adGroupId)) {
      out.push({ value: row.targetId, label: `${row.targetExpression} (${row.targetId})` })
    }
  }
  return out
})

const optionsFailed = computed(() => groups.phase.value === 'error' || targets.phase.value === 'error' || keywords.phase.value === 'error')

interface Listed {
  rows: unknown[]
  count: number | null
}

/** Text when fewer options were loaded than the server counted (null when complete or the count is unknown). */
function partialReason(...lists: Array<Listed | null>): string | null {
  let shown = 0
  let total = 0
  let partial = false
  for (const list of lists) {
    if (list === null) continue
    shown += list.rows.length
    total += list.count ?? list.rows.length
    if (list.count !== null && list.count > list.rows.length) partial = true
  }
  return partial ? t('detail.narrow.partial', { shown, total }) : null
}

const groupReason = computed(() => (optionsFailed.value ? t('options.failed') : partialReason(groups.data.value)))
const targetReason = computed(() =>
  optionsFailed.value ? t('options.failed') : partialReason(targets.data.value, keywords.data.value),
)

function onGroup(value: string | undefined | null): void {
  emit('update:adGroupId', value ? value : null)
  emit('update:targetId', null)
}

function onTarget(value: string | undefined | null): void {
  emit('update:targetId', value ? value : null)
}

function clear(): void {
  emit('update:adGroupId', null)
  emit('update:targetId', null)
}
</script>

<template>
  <div class="narrow yfn-qf-inline" role="group" :aria-label="t('detail.narrow.label')">
    <QueryField :label="t('detail.narrow.adGroup')" width="xl" :reason="groupReason">
      <template #default="{ id }">
        <el-select
          :id="id"
          :model-value="adGroupId ?? ''"
          filterable
          clearable
          :disabled="disabledReason !== null"
          :loading="groups.phase.value === 'loading'"
          :placeholder="t('detail.narrow.allGroups')"
          @update:model-value="onGroup"
        >
          <el-option v-for="option in groupOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </template>
    </QueryField>
    <QueryField :label="t('detail.narrow.target')" width="xl" :reason="targetReason">
      <template #default="{ id }">
        <el-select
          :id="id"
          :model-value="targetId ?? ''"
          filterable
          clearable
          :disabled="disabledReason !== null"
          :loading="targets.phase.value === 'loading' || keywords.phase.value === 'loading'"
          :placeholder="t('detail.narrow.allTargets')"
          @update:model-value="onTarget"
        >
          <el-option v-for="option in targetOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </template>
    </QueryField>
    <el-button size="small" :disabled="disabledReason !== null || (!adGroupId && !targetId)" @click="clear">
      {{ t('detail.narrow.clear') }}
    </el-button>
    <p v-if="disabledReason" class="narrow__hint">{{ disabledReason }}</p>
  </div>
</template>

<style scoped>
.narrow {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--yfn-space-2) var(--yfn-space-3);
}

.narrow > .el-button {
  margin-top: 4px;
}

.narrow__hint {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}
</style>
