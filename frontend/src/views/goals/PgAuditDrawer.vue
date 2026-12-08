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
    <form class="pg-bar" @submit.prevent="reloadFirstPage">
      <div class="pg-bar__left">
        <el-select v-model="filterYear" class="pg-select-yr" :aria-label="t('pg.year')">
          <el-option value="all" :label="t('pg.allYears')" />
          <el-option v-for="y in years" :key="y" :value="y" :label="String(y)" />
        </el-select>
        <el-input
          v-model="operatorKeyword"
          clearable
          class="pg-select-op"
          :placeholder="t('pg.audit.operatorPlaceholder')"
          :aria-label="t('pg.audit.operatorPlaceholder')"
          @clear="reloadFirstPage"
        />
        <el-button native-type="submit">{{ t('pg.action.audit') === '修改记录' ? '筛选' : 'Filter' }}</el-button>
      </div>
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
      <div class="pg-timeline">
        <section v-for="group in groups" :key="group.date">
          <div class="pg-timeline__date">{{ group.date }}</div>
          <ul class="pg-timeline__items">
            <li v-for="row in group.rows" :key="row.auditId" class="pg-timeline__card">
              <div class="pg-timeline__head">
                <span class="pg-timeline__who">
                  <span>{{ auditOperatorName(row) }}</span>
                  <span class="pg-badge">{{ auditActionLabel(row.action) }}</span>
                  <span v-if="row.year !== null" class="pg-muted pg-mono">{{ row.year }}</span>
                </span>
                <time class="pg-timeline__time" :datetime="row.occurredAt">{{ formatAuditTime(row.occurredAt) }}</time>
              </div>
              <PgAuditChange :row="row" />
              <p v-if="row.reason" class="pg-timeline__reason">{{ row.reason }}</p>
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
