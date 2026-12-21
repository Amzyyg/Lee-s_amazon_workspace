<script setup lang="ts">
// Dataset catalog (AC-DAT-01/06/09/10): allowlisted datasets only; search + layer filter. No SQL input.
import { computed, ref, watch } from 'vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import type { ScopeChip } from '../../components/layout/scope'
import DataState from '../../components/state/DataState.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import type { RequestHandle } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { CatalogQuery, CatalogResponse, DatasetLayerFilter } from '../../types/data'
import { formatTimestamp } from '../../utils/format'

const props = defineProps<{
  catalog: RequestHandle<CatalogQuery, CatalogResponse>
  text: string
  layer: DatasetLayerFilter
  selectedId: string | null
}>()

const emit = defineEmits<{ search: [text: string, layer: DatasetLayerFilter]; select: [datasetId: string] }>()

const draftText = ref(props.text)
watch(
  () => props.text,
  (value) => {
    draftText.value = value
  },
)

function submit(): void {
  emit('search', draftText.value.trim(), props.layer)
}

function onLayer(value: string | number | boolean | undefined): void {
  emit('search', draftText.value.trim(), String(value) as DatasetLayerFilter)
}

const scopeChips = computed<ScopeChip[]>(() => {
  const out: ScopeChip[] = []
  if (props.layer !== 'all') out.push({ label: t('data.catalog'), value: t(`layer.${props.layer}`) })
  if (props.text.trim()) out.push({ label: t('filter.text'), value: props.text.trim() })
  return out
})

function resetScope(): void {
  draftText.value = ''
  emit('search', '', 'all')
}
</script>

<template>
  <div class="cat">
    <div class="cat__head">
      <span class="cat__title">{{ t('data.catalog') }}</span>
      <span v-if="catalog.data.value" class="cat__count yfn-num">{{ catalog.data.value.rows.length }}</span>
    </div>
    <form class="cat__search" role="search" @submit.prevent="submit">
      <el-input v-model="draftText" size="small" clearable :placeholder="t('data.searchPlaceholder')" :aria-label="t('data.search')" @clear="submit" />
      <el-button size="small" type="primary" plain native-type="submit">{{ t('data.searchAction') }}</el-button>
    </form>
    <el-radio-group :model-value="layer" size="small" class="cat__layers" @update:model-value="onLayer">
      <el-radio-button value="all">{{ t('filter.all') }}</el-radio-button>
      <el-radio-button value="raw">{{ t('layer.raw') }}</el-radio-button>
      <el-radio-button value="core">{{ t('layer.core') }}</el-radio-button>
      <el-radio-button value="mart">{{ t('layer.mart') }}</el-radio-button>
    </el-radio-group>
    <div v-if="scopeChips.length > 0" class="cat__scope">
      <AppliedScope :chips="scopeChips" />
      <el-button link type="primary" size="small" @click="resetScope">{{ t('query.reset') }}</el-button>
    </div>
    <DataState
      :phase="catalog.phase.value"
      :error="catalog.error.value"
      :has-data="catalog.data.value !== null"
      :is-empty="(catalog.data.value?.rows.length ?? 0) === 0"
      :meta="catalog.data.value"
      :empty-title="t('data.catalogEmpty')"
      @retry="catalog.retry"
    >
      <ul class="cat__list" role="list">
        <li v-for="dataset in catalog.data.value?.rows ?? []" :key="dataset.datasetId">
          <button
            type="button"
            class="cat__item"
            :class="{ 'cat__item--active': dataset.datasetId === selectedId }"
            :aria-current="dataset.datasetId === selectedId ? 'true' : undefined"
            @click="emit('select', dataset.datasetId)"
          >
            <span class="cat__top">
              <span class="cat__name">{{ dataset.displayName }}</span>
              <span class="cat__badges">
                <TagBadge :label="t(`layer.${dataset.layer}`)" tone="brand" />
                <TagBadge v-if="dataset.isProtected" :label="t('data.protected')" tone="warning" :title="dataset.protectionReason ?? undefined" />
              </span>
            </span>
            <span class="cat__id yfn-mono">{{ dataset.datasetId }}</span>
            <span class="cat__fresh yfn-num">{{ formatTimestamp(dataset.freshnessAsOf) ?? t('provenance.asOfUnknown') }}</span>
          </button>
        </li>
      </ul>
    </DataState>
  </div>
</template>

<style scoped>
.cat {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.cat__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.cat__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.cat__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.cat__count {
  padding: 0 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  line-height: 17px;
}

.cat__search {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cat__search :deep(.el-input) {
  flex: 1 1 140px;
  min-width: 0;
}

.cat__scope {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
}

.cat__layers {
  display: flex;
  flex-wrap: wrap;
}

.cat__list {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  overflow: hidden;
}

.cat__item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-left: 3px solid transparent;
  border-bottom: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-panel);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.cat__list > li:last-child .cat__item {
  border-bottom: 0;
}

.cat__item:hover {
  background: var(--yfn-table-row-hover);
}

.cat__item:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.cat__item--active {
  border-left-color: var(--yfn-brand-600);
  background: var(--yfn-table-row-selected);
}

.cat__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 6px;
}

.cat__name {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.cat__badges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.cat__id {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}

.cat__fresh {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}
</style>
