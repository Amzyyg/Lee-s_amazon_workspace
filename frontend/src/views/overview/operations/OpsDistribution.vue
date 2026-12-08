<script setup lang="ts">
// Site and category distribution matrices from the period response. Rows keep their returned identity (shop + site
// name + site code; category group + label); nothing is merged, recomputed or hidden.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { OpsPeriodResponse } from '../../../types/operationsOverview'
import OpsMatrixTable from './OpsMatrixTable.vue'
import { nextSort, type OpsMatrixRow, type OpsPeriodStatus, type OpsRankingMetric, type OpsSortState } from './opsModel'

const props = defineProps<{
  status: OpsPeriodStatus
  data: OpsPeriodResponse | null
  errorText: string | null
  siteSort: OpsSortState
  categorySort: OpsSortState
}>()

const emit = defineEmits<{ 'update:siteSort': [value: OpsSortState]; 'update:categorySort': [value: OpsSortState]; retry: [] }>()

const siteRows = computed<OpsMatrixRow[]>(() =>
  (props.data?.sites ?? []).map((row) => ({
    id: row.id,
    tag: t(row.shop === '01' ? 'opov.shop.tag01' : 'opov.shop.tag12'),
    tagClass: 'is-shop',
    primary: row.siteName,
    secondary: row.siteCode,
    metrics: row.metrics,
  })),
)
const categoryRows = computed<OpsMatrixRow[]>(() =>
  (props.data?.categories ?? []).map((row) => ({
    id: row.id,
    tag: t(row.group === 'hose' ? 'opov.group.hose' : 'opov.group.tools'),
    tagClass: row.group === 'hose' ? 'is-hose' : 'is-tools',
    primary: row.label,
    secondary: null,
    metrics: row.metrics,
  })),
)

const onSite = (metric: OpsRankingMetric): void => emit('update:siteSort', nextSort(props.siteSort, metric))
const onCategory = (metric: OpsRankingMetric): void => emit('update:categorySort', nextSort(props.categorySort, metric))
</script>

<template>
  <section class="ops-dist" :aria-label="t('opov.dist.label')">
    <OpsMatrixTable :title="t('opov.dist.sites')" :identity-header="t('opov.dist.siteIdentity')" :rows="siteRows" :sort="siteSort"
      :status="status" :error-text="errorText" @sort="onSite" @retry="emit('retry')" />
    <OpsMatrixTable :title="t('opov.dist.categories')" :identity-header="t('opov.dist.categoryIdentity')" :rows="categoryRows" :sort="categorySort"
      :status="status" :error-text="errorText" @sort="onCategory" @retry="emit('retry')" />
  </section>
</template>
