<script setup lang="ts">
// Data explorer (DESIGN_APPROVAL 4.7). Route /data/:datasetId? with q, layer, tab, page, size.
// "Re-query" re-reads stored data; it never collects from source (AC-DAT-05, AC-COL-01).
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchCatalog, fetchDataset, fetchPreview, fetchSchema } from '../../api/dataExplorer'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import ValueInspector from '../../components/inspector/ValueInspector.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import TwoPane from '../../components/layout/TwoPane.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../../types/common'
import type { DatasetLayerFilter, PreviewCell, PreviewQuery } from '../../types/data'
import { dataFieldLabel } from '../../utils/dataFieldLabels'
import { isResultStale } from '../../utils/stale'
import { formatCount } from '../../utils/format'
import { readEnum, readInt, readString } from '../../utils/queryCodec'
import DatasetCatalog from './DatasetCatalog.vue'
import RecordPreviewGrid from './RecordPreviewGrid.vue'

type DataTab = 'schema' | 'preview'
const LAYERS: readonly DatasetLayerFilter[] = ['all', 'raw', 'core', 'mart']

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()

const catalog = useRequest(fetchCatalog)
const schema = useRequest(fetchSchema)
const preview = useRequest(fetchPreview)

const datasetId = computed(() => {
  const raw = route.params.datasetId
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' && value.length > 0 ? value : null
})
const text = computed(() => readString(route.query, 'q'))
const layer = computed(() => readEnum(route.query, 'layer', LAYERS, 'all'))
const tab = computed(() => readEnum<DataTab>(route.query, 'tab', ['schema', 'preview'], 'schema'))
const page = computed(() => readInt(route.query, 'page', 1))
const pageSize = computed(() => readInt(route.query, 'size', DEFAULT_PAGE_SIZE, 1, PAGE_SIZES))

watch([text, layer], () => void catalog.run({ text: text.value, layer: layer.value }), { immediate: true })

// The open dataset's own metadata (protection, ordering rule, freshness) is read by id, so a catalog search that
// does not list the dataset can never hide that it is protected.
const datasetMeta = useRequest(fetchDataset)

const previewRequest = computed<PreviewQuery | null>(() =>
  datasetId.value ? { datasetId: datasetId.value, page: page.value, pageSize: pageSize.value } : null,
)
const inspecting = ref<{ field: string; label: string; cell: PreviewCell } | null>(null)

// Schema and rows belong to one dataset: they are dropped when another dataset opens, never shown under it.
let loadedDataset: string | null = null
watch(
  datasetId,
  (id) => {
    if (loadedDataset !== null && loadedDataset !== id) {
      schema.reset()
      preview.reset()
      datasetMeta.reset()
      inspecting.value = null
    }
    loadedDataset = id
    if (id) {
      void schema.run(id)
      void datasetMeta.run(id)
    }
  },
  { immediate: true },
)

watch(
  [() => JSON.stringify(previewRequest.value), tab],
  () => {
    inspecting.value = null
    if (tab.value === 'preview' && previewRequest.value) void preview.run(previewRequest.value)
  },
  { immediate: true },
)

// Re-query re-reads stored data only (catalog, metadata, schema, preview). It never starts a collection.
function loadDataset(): void {
  void catalog.run({ text: text.value, layer: layer.value })
  if (!datasetId.value) return
  void schema.run(datasetId.value)
  void datasetMeta.run(datasetId.value)
  if (tab.value === 'preview' && previewRequest.value) void preview.run(previewRequest.value)
}

const dataset = computed(() => {
  const listed = catalog.data.value?.rows.find((row) => row.datasetId === datasetId.value)
  if (listed) return listed
  const looked = datasetMeta.data.value?.item ?? null
  return looked !== null && looked.datasetId === datasetId.value ? looked : null
})

// LCR-2 (APPROVED, DESIGN_REVIEW.md): when the open dataset's metadata is not known from the catalog or the by-id
// read (failed, unavailable, or no matching item), protection, ordering and freshness are UNKNOWN and are said so.
const metaUnknown = computed(() => {
  if (datasetId.value === null || dataset.value !== null) return false
  const phase = datasetMeta.phase.value
  if (phase === 'error') return true
  if (phase !== 'success') return false
  const held = datasetMeta.data.value
  return held === null || held.completeness === 'unavailable' || held.item === null || held.item.datasetId !== datasetId.value
})
const metaUnknownDetail = computed(
  () => datasetMeta.error.value?.reason ?? datasetMeta.data.value?.unavailableReason ?? t('data.metaUnknownDetail'),
)

const schemaStale = computed(() => isResultStale(schema.phase.value, schema.dataParams.value, datasetId.value))
const previewStale = computed(() => isResultStale(preview.phase.value, preview.dataParams.value, previewRequest.value))

function search(nextText: string, nextLayer: DatasetLayerFilter): void {
  void router.replace({
    name: 'data',
    params: route.params,
    query: { ...route.query, q: nextText || undefined, layer: nextLayer === 'all' ? undefined : nextLayer },
  })
}

function select(id: string): void {
  void router.push({ name: 'data', params: { datasetId: id }, query: { q: route.query.q, layer: route.query.layer } })
}

function back(): void {
  void router.push({ name: 'data', params: {}, query: { q: route.query.q, layer: route.query.layer } })
}

function setTab(value: string | number): void {
  void router.replace({ query: { ...route.query, tab: value === 'schema' ? undefined : String(value), page: undefined } })
}

function setPage(value: number): void {
  void router.replace({ query: { ...route.query, page: value === 1 ? undefined : String(value) } })
}

function setPageSize(value: number): void {
  void router.replace({ query: { ...route.query, size: String(value), page: undefined } })
}

function inspect(field: string, cell: PreviewCell): void {
  inspecting.value = { field, label: dataFieldLabel(datasetId.value, field), cell }
}

function onInspector(open: boolean): void {
  if (!open) inspecting.value = null
}

const single = computed(() => bp.below('md'))
</script>

<template>
  <PageFrame dense layout="platform" :title="t('data.title')">
    <TwoPane :detail-active="datasetId !== null" :list-label="t('data.catalog')" :detail-label="t('data.dataset')">
      <template #list>
        <DatasetCatalog :catalog="catalog" :text="text" :layer="layer" :selected-id="datasetId" @search="search" @select="select" />
      </template>
      <template #detail>
        <StateNotice v-if="datasetId === null" kind="idle" :title="t('data.pickDataset')" :detail="t('data.pickDatasetDetail')" />
        <div v-else class="dx">
          <el-button v-if="single" link type="primary" size="small" class="dx__back" @click="back">{{ t('data.backToCatalog') }}</el-button>

          <header class="dx__head yfn-panel">
            <div class="dx__head-bar">
              <div class="dx__title-group">
                <h2 class="dx__title">{{ dataset?.displayName ?? datasetId }}</h2>
                <TagBadge v-if="dataset" :label="t(`layer.${dataset.layer}`)" tone="brand" />
                <TagBadge v-if="dataset?.isProtected" :label="t('data.protected')" tone="warning" />
              </div>
              <div class="dx__actions">
                <el-button size="small" type="primary" plain :loading="schema.phase.value === 'loading' || preview.phase.value === 'loading'" @click="loadDataset">
                  {{ t('data.requery') }}
                </el-button>
              </div>
            </div>

            <div class="dx__id-bar">
              <IdText :value="datasetId" :label="t('data.datasetId')" :prefix="t('data.datasetId')" :max="48" />
              <p v-if="dataset?.description" class="dx__desc">{{ dataset.description }}</p>
            </div>

            <dl class="dx__grid" :aria-label="t('data.dataset')">
              <div class="dx__stat-cell">
                <dt>{{ t('data.rowEstimate') }}</dt>
                <dd class="yfn-num">{{ formatCount(dataset?.rowCountEstimate ?? null) ?? t('value.unknown') }}</dd>
              </div>
            </dl>
          </header>

          <StateNotice
            v-if="dataset?.isProtected"
            kind="info"
            variant="banner"
            :title="t('data.protectedTitle')"
            :detail="dataset.protectionReason ?? t('data.protectedNoReason')"
          />
          <StateNotice
            v-else-if="metaUnknown"
            kind="partial"
            variant="banner"
            :title="t('data.metaUnknownTitle')"
            :detail="metaUnknownDetail"
          >
            <template #actions>
              <el-button size="small" @click="datasetMeta.retry">{{ t('state.retry') }}</el-button>
            </template>
          </StateNotice>

          <el-tabs :model-value="tab" @update:model-value="setTab">
            <el-tab-pane name="schema" :label="t('data.tab.schema')">
              <div v-table-viewport>
                <section class="dx__sheet">
                  <div class="dx__sheet-bar">
                    <span class="dx__sheet-title">{{ t('data.tab.schema') }}</span>
                    <ProvenanceBar :meta="schema.data.value" :count="schema.data.value?.count ?? null" />
                  </div>
                  <DataState
                    :phase="schema.phase.value"
                    :error="schema.error.value"
                    :has-data="schema.data.value !== null"
                    :is-empty="(schema.data.value?.rows.length ?? 0) === 0"
                    :meta="schema.data.value"
                    :stale="schemaStale"
                    :empty-title="t('data.schemaEmpty')"
                    @retry="schema.retry"
                  >
                    <el-table :data="schema.data.value?.rows ?? []" size="small" border row-key="fieldName" max-height="var(--yfn-table-max-h)">
                      <el-table-column label="中文翻译" min-width="190">
                        <template #default="{ row }"><span class="dx__cn">{{ dataFieldLabel(datasetId, row.fieldName) }}</span></template>
                      </el-table-column>
                      <el-table-column label="英文原文" min-width="190">
                        <template #default="{ row }"><span class="yfn-mono">{{ row.fieldName }}</span></template>
                      </el-table-column>
                      <el-table-column :label="t('data.type')" width="132">
                        <template #default="{ row }"><span class="dx__type yfn-mono">{{ row.dataType }}</span></template>
                      </el-table-column>
                      <el-table-column :label="t('data.nullable')" width="92">
                        <template #default="{ row }">{{ row.nullable ? t('common.yes') : t('common.no') }}</template>
                      </el-table-column>
                      <el-table-column :label="t('data.redacted')" width="108">
                        <template #default="{ row }">
                          <TagBadge v-if="row.isRedacted" :label="t('value.redacted')" tone="warning" />
                          <span v-else class="yfn-muted">{{ t('common.no') }}</span>
                        </template>
                      </el-table-column>
                      <el-table-column :label="t('data.explanation')" min-width="260">
                        <template #default="{ row }">
                          <span v-if="row.explanation">{{ row.explanation }}</span>
                          <ValueText v-else state="null" />
                        </template>
                      </el-table-column>
                    </el-table>
                  </DataState>
                </section>
              </div>
            </el-tab-pane>
            <el-tab-pane name="preview" :label="t('data.tab.preview')">
              <div v-table-viewport>
                <section class="dx__sheet">
                  <div class="dx__sheet-bar">
                    <span class="dx__sheet-title">{{ t('data.tab.preview') }}</span>
                    <ProvenanceBar :meta="preview.data.value" :count="preview.data.value?.count ?? null" />
                  </div>
                  <DataState
                    :phase="preview.phase.value"
                    :error="preview.error.value"
                    :has-data="preview.data.value !== null"
                    :is-empty="(preview.data.value?.rows.length ?? 0) === 0"
                    :meta="preview.data.value"
                    :stale="previewStale"
                    :empty-title="t('data.previewEmpty')"
                    @retry="preview.retry"
                  >
                    <RecordPreviewGrid
                      :dataset-id="datasetId"
                      :fields="preview.data.value?.fields ?? []"
                      :rows="preview.data.value?.rows ?? []"
                      :selected-cell="inspecting?.cell ?? null"
                      @inspect="inspect"
                    />
                    <div class="dx__sheet-foot">
                      <TablePager
                        :page="page"
                        :page-size="pageSize"
                        :count="preview.data.value?.count ?? null"
                        :rows-on-page="preview.data.value?.rows.length ?? 0"
                        :disabled="preview.phase.value === 'loading'"
                        @update:page="setPage"
                        @update:page-size="setPageSize"
                      />
                    </div>
                  </DataState>
                </section>
              </div>
            </el-tab-pane>
          </el-tabs>
        </div>
      </template>
    </TwoPane>

    <InspectorDrawer :model-value="inspecting !== null" :title="t('inspector.title')" wide @update:model-value="onInspector">
      <ValueInspector
        v-if="inspecting"
        :field-name="inspecting.field"
        :field-label="inspecting.label"
        :cell="inspecting.cell"
      />
    </InspectorDrawer>
  </PageFrame>
</template>

<style scoped>
.dx {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.dx__back {
  align-self: flex-start;
}

.dx__head {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dx__head-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.dx__title-group,
.dx__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.dx__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.dx__title::before {
  content: '';
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.dx__hint {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.dx__id-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  padding: 6px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.dx__desc {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
}

.dx__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
  background: var(--yfn-surface-subtle);
}

.dx__stat-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px var(--yfn-bar-px);
  border-left: 3px solid var(--yfn-brand-600);
  border-right: 1px solid var(--yfn-border-subtle);
  min-width: 0;
}

.dx__stat-cell:last-child {
  border-right: 0;
}

.dx__grid dt {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
}

.dx__grid dd {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.dx__sheet {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
  min-width: 0;
}

.dx__sheet-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 4px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.dx__sheet-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.dx__sheet-title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.dx__sheet :deep(.el-table) {
  border-radius: 0;
  border-left: 0;
  border-right: 0;
}

.dx__sheet :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.dx__sheet :deep(.el-table__row:hover > td.el-table__cell) {
  background: var(--yfn-table-row-hover);
}

.dx__cn {
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
}

.dx__type {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.dx__sheet-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: var(--yfn-foot-h);
  padding: 3px var(--yfn-bar-px);
  border-top: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
}

.dx__sheet-foot :deep(.pager) {
  width: 100%;
}

@media (max-width: 767px) {
  .dx__grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .dx__stat-cell {
    border-right: 0;
    border-bottom: 1px solid var(--yfn-border-subtle);
  }
  .dx__stat-cell:last-child {
    border-bottom: 0;
  }
  .dx__head-bar,
  .dx__sheet-bar {
    gap: 6px 8px;
  }
}
</style>
