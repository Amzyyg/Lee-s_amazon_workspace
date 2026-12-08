<script setup lang="ts">
// Keywords of the current campaign (as of the end date) to open "Global target terms" for one exact keyword
// (ad group + keyword ID), or all keywords of the campaign at once. Shown above the global data (not a left rail).
import { computed, ref, watch } from 'vue'
import { fetchKeywordPicks } from '../../../api/adsWorkflow'
import DataState from '../../../components/state/DataState.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { CampaignAddress, GlobalSubject, KeywordPickRequest, KeywordPickRow } from '../../../types/adsWorkflow'
import { isResultStale } from '../../../utils/stale'
import { hasText, isTechnicalMatchLabel, matchDisplayText } from '../adsFormat'

const props = defineProps<{ address: CampaignAddress; subject: GlobalSubject | null; allActive: boolean; revision: number }>()
const emit = defineEmits<{ select: [subject: GlobalSubject]; all: [] }>()

const PAGE_SIZE = 25
const draft = ref('')
const text = ref('')
const page = ref(1)
const request = useRequest(fetchKeywordPicks)
const current = computed<KeywordPickRequest>(() => ({ address: props.address, text: text.value, page: page.value, pageSize: PAGE_SIZE }))

watch(
  () => [props.address.startDate, props.address.endDate, props.address.marketId, props.address.campaignId],
  () => {
    page.value = 1
  },
)
watch(
  () => `${JSON.stringify(current.value)}#${props.revision}`,
  () => void request.run(current.value),
  { immediate: true },
)
const stale = computed(() => isResultStale(request.phase.value, request.dataParams.value, current.value))
const data = computed(() => request.data.value)
const lastPage = computed(() => (data.value?.count == null ? null : Math.max(1, Math.ceil(data.value.count / PAGE_SIZE))))

function apply(): void {
  text.value = draft.value.trim()
  page.value = 1
}
function pick(row: KeywordPickRow): void {
  if (!row.adGroupId || !row.targetId) return
  emit('select', { adGroupId: row.adGroupId, targetId: row.targetId, text: row.text, adGroupName: row.adGroupName, matchKind: row.matchKind, matchLabel: row.matchLabel, matchType: row.matchType })
}
const isActive = (row: KeywordPickRow): boolean => props.subject !== null && row.adGroupId === props.subject.adGroupId && row.targetId === props.subject.targetId
// Tooltip / accessible name: text plus the identity that distinguishes same-text keywords (ad group, match type, keyword ID).
function identityText(row: KeywordPickRow): string {
  const match = hasText(row.matchLabel) && !isTechnicalMatchLabel(row.matchLabel) ? (matchDisplayText(row.matchLabel) ?? row.matchLabel) : null
  return [row.text ?? '—', row.adGroupName ?? row.adGroupId ?? null, match, row.targetId ? `ID ${row.targetId}` : null].filter((part) => part !== null).join(' · ')
}
</script>

<template>
  <section class="kp" :aria-label="t('ads.global.pickerTitle')">
    <div class="kp__bar">
      <h3 class="kp__title">{{ t('ads.global.pickerTitle') }} <span v-if="data && data.count !== null" class="ads-chip">{{ data.count }}</span></h3>
      <form class="kp__form" @submit.prevent="apply">
        <el-input v-model="draft" size="small" clearable maxlength="200" :placeholder="t('ads.global.pickerFilter')" :aria-label="t('ads.global.pickerFilter')" />
        <el-button size="small" native-type="submit">{{ t('ads.global.filter') }}</el-button>
      </form>
      <el-button size="small" :type="allActive ? 'primary' : 'default'" @click="emit('all')">{{ t('ads.global.allKeywords') }}</el-button>
    </div>
    <DataState
      :phase="request.phase.value"
      :error="request.error.value"
      :has-data="data !== null"
      :is-empty="(data?.rows.length ?? 0) === 0"
      :meta="data"
      :stale="stale"
      :skeleton-rows="3"
      :empty-title="t('ads.global.noKeywords')"
      @retry="request.retry"
    >
      <!-- Entries show the keyword text only; identity (ad group + keyword ID, match type) stays exact in the pick and in the
           tooltip, so two same-text keywords remain two separate entries and are never merged by text. -->
      <ul class="kp__list">
        <li v-for="row in data?.rows ?? []" :key="row.rowId">
          <button
            type="button"
            class="kp__row"
            :class="{ 'is-active': isActive(row) }"
            :aria-pressed="isActive(row) ? 'true' : 'false'"
            :aria-label="identityText(row)"
            :disabled="!row.adGroupId || !row.targetId"
            :title="!row.adGroupId || !row.targetId ? t('ads.global.noId') : identityText(row)"
            @click="pick(row)"
          >{{ row.text ?? '—' }}</button>
        </li>
      </ul>
      <div class="kp__pager">
        <el-button size="small" :disabled="page <= 1" @click="page -= 1">{{ t('pager.prev') }}</el-button>
        <span class="yfn-num">{{ t('pager.page', { page }) }}<template v-if="lastPage"> / {{ lastPage }}</template></span>
        <el-button size="small" :disabled="lastPage !== null ? page >= lastPage : (data?.rows.length ?? 0) < PAGE_SIZE" @click="page += 1">{{ t('pager.next') }}</el-button>
      </div>
    </DataState>
  </section>
</template>

<style scoped>
/* Full-width picker above the data: a header row (title, filter, all), then wrapping text-only entries, then the pager. */
.kp {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  min-width: 0;
}

.kp__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-2);
}

.kp__title {
  display: flex;
  align-items: center;
  gap: var(--yfn-space-2);
  margin: 0;
  font-size: var(--yfn-fs-base);
}

.kp__form :deep(.el-input) {
  flex: 1 1 auto;
  min-width: 0;
}

.kp__form {
  display: flex;
  flex: 0 1 320px;
  gap: var(--yfn-space-1);
  min-width: 200px;
}

.kp__list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 132px;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.kp__row {
  max-width: 320px;
  padding: 1px var(--yfn-space-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.kp__row.is-active {
  border-color: var(--yfn-brand-500);
  background: var(--yfn-brand-50);
  font-weight: var(--yfn-fw-semibold);
}

.kp__row:disabled {
  color: var(--yfn-text-muted);
  cursor: default;
}

.kp__row:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.kp__pager {
  display: flex;
  align-items: center;
  gap: var(--yfn-space-2);
}
</style>
