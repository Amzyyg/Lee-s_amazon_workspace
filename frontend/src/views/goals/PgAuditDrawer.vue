<script setup lang="ts">
// Change-log right drawer (修改记录) backed by GET /api/performance-goals/audit.
// Shows year + operator filter, date-grouped timeline, concise 万 diffs, and muted note/reason (no actor/revision clutter).
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toApiError, type ApiError } from '../../api/http'
import { fetchPgAudit } from '../../api/performanceGoals'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { PgAuditRow, PgContext } from '../../types/performanceGoals'
import PgAuditChange from './PgAuditChange.vue'
import { auditActionLabel, auditOperatorName, describePgError, formatAuditTime, groupAuditByDate, yearOptions } from './pgModel'

const PAGE_LIMIT = 50

const props = defineProps<{
  modelValue: boolean
  context: PgContext | null
  version: number
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const filterYear = ref<number | 'all'>('all')
const operatorKeyword = ref('')
const appliedOperator = ref('')

const phase = ref<RequestPhase>('idle')
const error = shallowRef<ApiError | null>(null)
const rows = shallowRef<PgAuditRow[]>([])
const hasMore = ref(false)
const loadingMore = ref(false)
const moreError = ref('')

let controller: AbortController | null = null
let seq = 0

function abortActive(): void {
  controller?.abort()
  controller = null
  seq += 1
}
onScopeDispose(abortActive)

const years = computed(() => (props.context ? yearOptions(props.context) : []))
const groups = computed(() => groupAuditByDate(rows.value))

function actionBadgeClass(action: string): string {
  if (action === 'quarterRosterRemoved') return 'pgad-badge--warn'
  if (action === 'quarterRosterAdded' || action === 'quarterRosterRestored') return 'pgad-badge--ok'
  if (action === 'targetsSaved') return 'pgad-badge--info'
  return ''
}

function onYearSelectChange(ev: Event): void {
  const val = (ev.target as HTMLSelectElement).value
  filterYear.value = val === 'all' ? 'all' : Number(val)
}

async function loadPage(offset: number, append: boolean): Promise<void> {
  abortActive()
  const current = new AbortController()
  controller = current
  const ticket = ++seq
  if (append) {
    loadingMore.value = true
    moreError.value = ''
  } else {
    phase.value = 'loading'
    error.value = null
    rows.value = []
    hasMore.value = false
    moreError.value = ''
  }

  try {
    const res = await fetchPgAudit(
      {
        year: filterYear.value === 'all' ? null : filterYear.value,
        operator: appliedOperator.value || undefined,
        limit: PAGE_LIMIT,
        offset,
      },
      current.signal,
    )
    if (ticket !== seq) return
    rows.value = append ? [...rows.value, ...res.rows] : res.rows
    hasMore.value = res.hasMore
    phase.value = 'success'
  } catch (caught) {
    if (ticket !== seq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    if (append) {
      moreError.value = describePgError(apiErr)
    } else {
      error.value = apiErr
      phase.value = 'error'
    }
  } finally {
    if (ticket === seq) {
      controller = null
      loadingMore.value = false
    }
  }
}

function reloadFirstPage(): void {
  appliedOperator.value = operatorKeyword.value.replace(/^ +| +$/g, '')
  void loadPage(0, false)
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      if (filterYear.value === 'all' && props.context) {
        filterYear.value = props.context.defaultYear
      }
      reloadFirstPage()
    } else {
      abortActive()
    }
  },
)

watch(filterYear, () => {
  if (props.modelValue) reloadFirstPage()
})

watch(
  () => props.version,
  () => {
    if (props.modelValue) reloadFirstPage()
  },
)
</script>

<template>
  <InspectorDrawer :model-value="modelValue" :title="t('pg.audit.title')" @update:model-value="emit('update:modelValue', $event)">
    <form class="pgad-toolbar" @submit.prevent="reloadFirstPage">
      <select
        class="pgad-select"
        :value="String(filterYear)"
        :aria-label="t('pg.year')"
        @change="onYearSelectChange"
      >
        <option value="all">{{ t('pg.allYears') }}</option>
        <option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option>
      </select>
      <input
        v-model="operatorKeyword"
        type="search"
        class="pgad-input"
        :placeholder="t('pg.audit.operatorPlaceholder')"
        :aria-label="t('pg.audit.operatorPlaceholder')"
      />
      <button type="submit" class="pgad-btn">{{ t('pg.action.audit') === '修改记录' ? '筛选' : 'Filter' }}</button>
    </form>

    <DataState
      :phase="phase"
      :error="error"
      :has-data="phase === 'success'"
      :is-empty="phase === 'success' && rows.length === 0"
      :empty-title="t('pg.audit.empty')"
      :skeleton-rows="5"
      @retry="reloadFirstPage"
    >
      <div class="pgad-timeline">
        <section v-for="group in groups" :key="group.date" class="pgad-group">
          <div class="pgad-date">{{ group.date }}</div>
          <ul class="pgad-items">
            <li v-for="row in group.rows" :key="row.auditId" class="pgad-card">
              <div class="pgad-card__head">
                <span class="pgad-card__who">
                  <strong>{{ auditOperatorName(row) }}</strong>
                  <span class="pgad-badge" :class="actionBadgeClass(row.action)">{{ auditActionLabel(row.action) }}</span>
                  <span v-if="row.year !== null" class="pgad-muted pgad-mono">{{ row.year }}</span>
                </span>
                <time class="pgad-time pgad-mono" :datetime="row.occurredAt">{{ formatAuditTime(row.occurredAt) }}</time>
              </div>
              <PgAuditChange :row="row" />
              <p v-if="row.reason" class="pgad-reason">{{ row.reason }}</p>
            </li>
          </ul>
        </section>

        <p v-if="moreError" class="pg-banner pg-banner--danger" role="alert">{{ moreError }}</p>
        <div v-if="hasMore" class="pg-more-bar">
          <el-button :loading="loadingMore" @click="loadPage(rows.length, true)">{{ t('pg.loadMore') }}</el-button>
        </div>
      </div>
    </DataState>
  </InspectorDrawer>
</template>

<style scoped>
.pgad-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.pgad-select,
.pgad-input {
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm, 11.5px);
}

.pgad-select:focus,
.pgad-input:focus {
  outline: none;
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.pgad-input {
  flex: 1;
  min-width: 0;
}

.pgad-btn {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-head);
  color: var(--yfn-text-body);
  font: inherit;
  font-size: var(--yfn-fs-sm, 11.5px);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.pgad-btn:hover {
  border-color: var(--yfn-brand-500);
  color: var(--yfn-text-primary);
}

.pgad-timeline {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pgad-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pgad-date {
  font-family: var(--yfn-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: var(--yfn-fs-xs, 11px);
  font-weight: 700;
  color: var(--yfn-text-muted);
  padding-bottom: 2px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.pgad-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pgad-card {
  padding: 7px 9px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-panel);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pgad-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pgad-card__who {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: var(--yfn-fs-base, 12px);
}

.pgad-time {
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
}

.pgad-reason {
  margin: 0;
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
}

.pgad-muted {
  color: var(--yfn-text-muted);
}

.pgad-mono {
  font-family: var(--yfn-font-mono);
  font-variant-numeric: tabular-nums;
}

.pgad-badge {
  display: inline-flex;
  align-items: center;
  height: 17px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border-subtle);
  color: var(--yfn-text-secondary);
}

.pgad-badge--ok {
  background: var(--yfn-success-50);
  border-color: var(--yfn-success-border);
  color: var(--yfn-brand-700);
}

.pgad-badge--info {
  background: var(--yfn-info-50);
  border-color: var(--yfn-info-border);
  color: var(--yfn-sky-hi, var(--yfn-info-600));
}

.pgad-badge--warn {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-ochre-hi, var(--yfn-warning-600));
}
</style>
