<script setup lang="ts">
// Selectable term table (AC-ADV-32..37). Selection is a custom checkbox column backed by the
// selection store (not el-table selection), so it persists across groups and pages.
import { computed } from 'vue'
import MetricColumns from '../../../components/table/MetricColumns.vue'
import IdText from '../../../components/value/IdText.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import WindowCell from '../../../components/value/WindowCell.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { CAMPAIGN_METRICS, TERM_METRIC_KEYS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import { useTermSelectionStore, withRowScope } from '../../../stores/termSelection'
import type { CampaignMetricKey, TermItem, TermKind, TermSortField, TermWindowKey } from '../../../types/advertising'
import type { IdentityMode, RelatedScopeState, TermIdentityInfo, WindowMetricMap } from '../../../types/adsParity'
import type { SortSpec } from '../../../types/common'
import { toSelectionItem } from '../termCodec'

// v1.2 (DESIGN_APPROVAL_V1_2 4.1, 4.2): optional identity mode, window column groups and related-scope state.
// With the defaults the table renders exactly as in v1.1.
const props = withDefaults(
  defineProps<{
    rows: TermItem[]
    kind: TermKind
    sort: SortSpec<TermSortField> | null
    identityMode?: IdentityMode
    /** Windows shown as column groups (search terms only); empty = no window columns. */
    windowKeys?: TermWindowKey[]
    windowMetrics?: CampaignMetricKey[]
    windowMetricsOf?: ((row: TermItem) => WindowMetricMap | null) | null
    identityOf?: ((row: TermItem) => TermIdentityInfo | null) | null
    /** Server relatedScope.state; anything but resolved/notApplicable replaces "None" in the Related column. */
    relatedState?: RelatedScopeState | null
  }>(),
  {
    identityMode: 'separate',
    windowKeys: () => [],
    windowMetrics: () => [],
    windowMetricsOf: null,
    identityOf: null,
    relatedState: null,
  },
)
const emit = defineEmits<{
  sort: [value: SortSpec<TermSortField> | null]
  detail: [item: TermItem]
  estimate: [item: TermItem]
}>()

const selection = useTermSelectionStore()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('sm'))
const defs = TERM_METRIC_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))

const defaultSort = computed(() =>
  props.sort ? { prop: props.sort.field, order: props.sort.direction === 'asc' ? 'ascending' : 'descending' } : undefined,
)

const allOnPageSelected = computed(() => props.rows.length > 0 && props.rows.every((row) => selection.has(props.kind, row.itemKey)))
const someOnPageSelected = computed(() => props.rows.some((row) => selection.has(props.kind, row.itemKey)))

function togglePage(): void {
  const select = !allOnPageSelected.value
  for (const row of props.rows) {
    if (select) selection.add(withRowScope(toSelectionItem(row), row))
    else selection.remove(props.kind, row.itemKey)
  }
}

function toggle(row: TermItem): void {
  selection.toggle(withRowScope(toSelectionItem(row), row))
}

function onSortChange(payload: { prop: string | null; order: 'ascending' | 'descending' | null }): void {
  if (!payload.prop || !payload.order) emit('sort', null)
  else emit('sort', { field: payload.prop as TermSortField, direction: payload.order === 'ascending' ? 'asc' : 'desc' })
}

const windowDefs = computed(() => props.windowMetrics.map((key) => metricDef(CAMPAIGN_METRICS, key)))
const showWindows = computed(() => props.kind === 'searchTerms' && props.windowKeys.length > 0 && windowDefs.value.length > 0)
const merged = computed(() => props.kind === 'searchTerms' && props.identityMode === 'merged')

function windowOf(row: TermItem, key: TermWindowKey) {
  return props.windowMetricsOf ? (props.windowMetricsOf(row)?.[key] ?? null) : null
}

function identityInfo(row: TermItem): TermIdentityInfo | null {
  return props.identityOf ? props.identityOf(row) : null
}

function windowShort(key: TermWindowKey): string {
  return t(`window.${key}Short` as MessageKey)
}

function windowLong(key: TermWindowKey): string {
  return t(`window.${key}` as MessageKey)
}

/** Related column text when the related scope is not resolved (never "None" or 0, AC Addendum B). */
const relatedPending = computed<string | null>(() => {
  switch (props.relatedState) {
    case 'selectionRequired':
      return t('related.needAsin')
    case 'noAsin':
      return t('related.noAsinShort')
    case 'unavailable':
      return t('related.unavailableShort')
    default:
      return null
  }
})

function matchLabel(value: string): string {
  return t(`matchType.${value}` as MessageKey)
}

function metricsOf(row: TermItem) {
  return row.metrics
}

function rowClassName({ row }: { row: TermItem }): string {
  return selection.has(props.kind, row.itemKey) ? 'tt__row--selected' : ''
}
</script>

<template>
  <el-table
    class="tt__table"
    :data="rows"
    row-key="itemKey"
    size="small"
    border
    highlight-current-row
    :row-class-name="rowClassName"
    max-height="var(--yfn-table-max-h)"
    :default-sort="defaultSort"
    @sort-change="onSortChange"
  >
    <el-table-column :fixed="fixed ? 'left' : false" width="44" align="center">
      <template #header>
        <el-checkbox
          :model-value="allOnPageSelected"
          :indeterminate="someOnPageSelected && !allOnPageSelected"
          :aria-label="t('terms.selectPage')"
          @change="togglePage"
        />
      </template>
      <template #default="{ row }">
        <el-checkbox
          :model-value="selection.has(kind, row.itemKey)"
          :aria-label="t('terms.selectItem', { text: row.text })"
          @change="toggle(row)"
        />
      </template>
    </el-table-column>
    <el-table-column :fixed="fixed ? 'left' : false" prop="text" :label="kind === 'targets' ? t('terms.keywordOrTarget') : t('terms.searchTerm')" min-width="220" sortable="custom">
      <template #default="{ row }"><span class="tt__text">{{ row.text }}</span></template>
    </el-table-column>
    <el-table-column :label="t('terms.origin')" width="104">
      <template #default="{ row }">
        <TagBadge :label="row.origin === 'manual' ? t('origin.manual') : t('origin.automatic')" tone="info" />
      </template>
    </el-table-column>
    <el-table-column :label="t('terms.family')" :width="merged ? 168 : 124">
      <template #default="{ row }">
        <TagBadge
          v-if="merged && (identityInfo(row)?.memberFamilies.length ?? 0) > 1"
          :label="t('identity.familiesBoth')"
          tone="info"
        />
        <TagBadge v-else :label="row.sourceFamily === 'keyword' ? t('family.keyword') : t('family.productTarget')" />
      </template>
    </el-table-column>
    <el-table-column v-if="kind === 'targets'" :label="t('detail.matchType')" width="96">
      <template #default="{ row }">{{ row.matchType ? matchLabel(row.matchType) : t('value.unknown') }}</template>
    </el-table-column>
    <el-table-column :label="t('terms.relation')" width="96">
      <template #default="{ row }">
        <TagBadge
          v-if="row.relationToCurrent"
          :label="row.relationToCurrent === 'current' ? t('terms.relationCurrent') : t('terms.relationRelated')"
          :tone="row.relationToCurrent === 'current' ? 'brand' : 'neutral'"
        />
        <span v-else class="yfn-muted">{{ t('terms.relationNone') }}</span>
      </template>
    </el-table-column>
    <el-table-column :label="t('terms.campaignGroup')" min-width="200">
      <template #default="{ row }">
        <span class="yfn-cell-stack">
          <span>{{ row.campaignName ?? row.campaignId }}</span>
          <span class="yfn-muted">{{ row.adGroupName ?? row.adGroupId ?? t('terms.noAdGroup') }}</span>
        </span>
      </template>
    </el-table-column>
    <el-table-column :label="t('detail.targetId')" min-width="160">
      <template #default="{ row }">
        <TagBadge
          v-if="merged"
          :label="
            identityInfo(row)?.memberCount == null
              ? t('identity.mergedMembersUnknown')
              : t('identity.mergedMembers', { count: identityInfo(row)?.memberCount ?? 0 })
          "
          tone="info"
        />
        <IdText v-else-if="row.targetId" :value="row.targetId" :label="t('detail.targetId')" icon-copy />
        <!-- v1.2: blocking (warning) only for target-identity estimates; informational for search terms. -->
        <TagBadge
          v-else
          :label="t('terms.noTargetId')"
          :tone="kind === 'targets' ? 'warning' : 'neutral'"
         
        />
      </template>
    </el-table-column>
    <el-table-column :label="t('terms.related')" width="110">
      <template #default="{ row }">
        <span v-if="row.related" class="yfn-num">{{ row.related.relatedCampaignCount ?? t('value.unknown') }}</span>
        <span v-else-if="relatedPending" class="tt__pending"><span aria-hidden="true">&#x26a0; </span>{{ relatedPending }}</span>
        <span v-else class="yfn-muted">{{ t('terms.relationNone') }}</span>
      </template>
    </el-table-column>
    <MetricColumns :defs="defs" :metrics-of="metricsOf" />
    <template v-if="showWindows">
      <el-table-column
        v-for="def in windowDefs"
        :key="`win-${def.key}`"
        :label="t('window.groupHeader', { metric: t(def.labelKey) })"
        label-class-name="tt__period"
        align="center"
      >
        <el-table-column
          v-for="key in windowKeys"
          :key="`${key}.${def.key}`"
          :prop="`${key}.${def.key}`"
          :label="windowShort(key)"
          label-class-name="tt__period"
          sortable="custom"
          align="right"
          min-width="96"
        >
          <template #header>
            <span :title="windowLong(key)">{{ windowShort(key) }}</span>
          </template>
          <template #default="{ row }">
            <WindowCell :state="windowOf(row, key)?.state ?? null" :metric="windowOf(row, key)?.metrics?.[def.key]" :format="def.format" />
          </template>
        </el-table-column>
      </el-table-column>
    </template>
    <el-table-column :fixed="fixed ? 'right' : false" :label="t('table.actions')" width="200">
      <template #default="{ row }">
        <span class="yfn-row-actions">
          <el-button link size="small" @click="emit('detail', row)">{{ t('terms.sourceDetail') }}</el-button>
          <el-button v-if="kind === 'searchTerms'" link size="small" class="tt__whatif" @click="emit('estimate', row)">
            {{ t('terms.estimateRemoval') }}
          </el-button>
        </span>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.tt__text {
  overflow-wrap: anywhere;
}

.tt__whatif {
  color: var(--yfn-whatif-600);
}

.tt__pending {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
}

:deep(.tt__period) {
  background: var(--yfn-period-head-bg) !important;
  color: var(--yfn-period-head-fg);
}

.tt__table :deep(.el-table__row td) {
  height: 29px;
  padding: 2px 0;
}

.tt__table :deep(tr.tt__row--selected > td.el-table__cell) {
  background: var(--yfn-table-row-checked);
}

.tt__table :deep(tr.tt__row--selected > td.el-table__cell:first-child) {
  box-shadow: inset 3px 0 0 var(--yfn-table-row-accent);
}

.tt__table :deep(tr.current-row > td.el-table__cell) {
  background: var(--yfn-table-row-selected) !important;
}
</style>
