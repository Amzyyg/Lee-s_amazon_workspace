<script setup lang="ts">
// Promotion scheduling workspace: PageFrame mast (type scope + view mode), period command bar with the
// "anomalies only" switch, left scope/filter rail with source evidence, central date lanes / event ledger and a
// contextual inspector (inline column when wide, drawer when narrow). All query state transitions live in
// workspace.ts (pure, tested); this file only binds them. Every change = one GET for page 1 (paging excepted).
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ApiError } from '../../../api/http'
import { fetchPromotionCalendar, PROMOTION_KINDS, PROMOTION_STATUSES, DEFAULT_PROMOTION_STATUSES, type PromotionStatus, type PromotionEvent, type PromotionQuery, type PromotionShop } from '../../../api/promotionCalendar'
import PageFrame from '../../../components/layout/PageFrame.vue'
import DataState from '../../../components/state/DataState.vue'
import TablePager from '../../../components/table/TablePager.vue'
import { vTableViewport } from '../../../components/table/tableViewport'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import { formatTimestamp } from '../../../utils/format'
import { currentMonth, shiftMonth, statusLabel, statusTone } from './calendar'
import { applyFilters, clearFilters, initialState, isAnomaly, isValidMonth, MAX_MONTH, MIN_MONTH, normalStatuses, pendingFields, resolveSelection,
  setAnomaly, setKind, setPage, setPageSize, setPeriod, statusList, type PendingField, type WorkspaceState } from './workspace'
import PromotionTimeline from './PromotionTimeline.vue'
import PromotionImage from './PromotionImage.vue'
import PromotionInspector from './PromotionInspector.vue'

const ws = shallowRef<WorkspaceState>(initialState())
const applied = computed(() => ws.value.applied)
const anomaly = computed(() => isAnomaly(ws.value))
const tab = ref<PromotionQuery['kind']>('all')
const mode = ref<'calendar' | 'list'>('calendar')
const draftMonth = ref(currentMonth())
const draftStatuses = ref<PromotionStatus[]>([...DEFAULT_PROMOTION_STATUSES])
const draftShop = ref('')
const draftAsin = ref('')
const validation = ref('')
const periodError = ref('')
const shops = ref<PromotionShop[]>([])
const selectedKey = ref<string | null>(null)
const wide = ref(true)
/** <1024px: filters/sources become collapsed disclosures (v-show keeps the same draft refs and form DOM across resizes). */
const narrow = ref(false)
const filtersOpen = ref(false)
const sourcesOpen = ref(false)
const showFilters = computed(() => !narrow.value || filtersOpen.value)
const showSources = computed(() => !narrow.value || sourcesOpen.value)
const activeFilterCount = computed(() => (applied.value.sourceAccount ? 1 : 0) + (applied.value.asin ? 1 : 0) +
  (statusList(normalStatuses(ws.value)).join(',') !== DEFAULT_PROMOTION_STATUSES.join(',') ? 1 : 0))
const request = useRequest(fetchPromotionCalendar)
const data = computed(() => request.data.value)
const loading = computed(() => request.phase.value === 'loading')
const events = computed(() => data.value?.rows.flatMap(row => row.events) ?? [])
/** Selection is the source-row key; the computed keeps `selected = row` assignments working for table/timeline. */
const selected = computed<PromotionEvent | null>({
  get: () => resolveSelection(selectedKey.value, events.value),
  set: event => { selectedKey.value = event?.key ?? null },
})
const siblings = computed(() => selected.value ? events.value.filter(e => e.activityKey === selected.value!.activityKey && e.asin === selected.value!.asin) : [])
const sources = computed(() => data.value?.sources.filter(s => data.value!.queryEcho.kind === 'all' || s.kind === data.value!.queryEcho.kind) ?? [])
const selectedSource = computed(() => data.value?.sources.find(s => s.kind === selected.value?.kind) ?? null)
const unconfirmed = computed(() => sources.value.filter(s => !s.mappingConfirmed))
const rangeMode = computed(() => applied.value.month ? 'month' : 'rolling')
const baseMonth = computed(() => applied.value.month || currentMonth())
const prevMonth = computed(() => shiftMonth(baseMonth.value, -1))
const nextMonth = computed(() => shiftMonth(baseMonth.value, 1))
const shownError = computed(() => {
  const e = request.error.value
  return e?.status === 404 || e?.status === 503 ? new ApiError('unavailable', t('promo.notEnabled'), e.status, t('promo.notEnabled')) : e
})
const shopKey = (shop: { sourceAccount: string; marketId: string }) => JSON.stringify([shop.sourceAccount, shop.marketId])
const appliedShopKey = computed(() => applied.value.sourceAccount ? shopKey(applied.value) : '')
const drafts = computed(() => {
  const shop = shops.value.find(s => shopKey(s) === draftShop.value)
  return { statuses: draftStatuses.value, shop: shop ? { sourceAccount: shop.sourceAccount, marketId: shop.marketId } : null, asin: draftAsin.value }
})
const pending = computed(() => pendingFields(ws.value, drafts.value))
const fieldLabel = (field: PendingField) => field === 'shop' ? t('promo.shop') : field === 'asin' ? t('promo.asin') : t('promo.status')
const statusNames = (statuses: string) => statusList(statuses).map(s => t(`promo.state.${s}`)).join(' / ')
const hasScopeFilters = computed(() => applied.value.sourceAccount !== '' || applied.value.asin !== '' ||
  statusList(normalStatuses(ws.value)).join(',') !== DEFAULT_PROMOTION_STATUSES.join(','))
const time = (value: string | null) => value ? formatTimestamp(value) ?? value : '—'
const discount = (event: PromotionEvent) => event.discount === null ? '—' : event.discountType === 'percent'
  ? `${event.discount}%` : `${event.discount} ${event.discountCurrency ?? ''} (${event.discountType ?? '—'})`
const mark = (status: string | null) => statusTone(status) === 'normal' ? '' : statusTone(status) === 'unknown' ? '?' : '!'
const rowClass = ({ row }: { row: PromotionEvent }) => statusTone(row.status) === 'normal' ? '' : `pc-row--${statusTone(row.status)}`

function commit(next: WorkspaceState | null): void { if (next && next !== ws.value) ws.value = next }

// One request per applied change; old request aborted and old rows cleared (useRequest ignores stale tickets).
watch(() => ws.value.applied, async query => {
  selectedKey.value = null
  request.reset()
  await request.run({ ...query })
}, { immediate: true })
watch(data, value => {
  if (!value) return
  shops.value = value.shops
  if (selectedKey.value !== null && resolveSelection(selectedKey.value, events.value) === null) selectedKey.value = null
})
watch(() => applied.value.month, month => { if (month) draftMonth.value = month })
watch(tab, kind => { mode.value = kind === 'all' ? 'calendar' : 'list'; commit(setKind(ws.value, kind)) })

function toggleAnomaly(on: boolean): void { validation.value = ''; commit(setAnomaly(ws.value, on)) }
function applyDrafts(): void {
  const result = applyFilters(ws.value, drafts.value)
  if ('error' in result) { validation.value = t('promo.statusRequired'); return }
  validation.value = ''
  commit(result)
  if (narrow.value) filtersOpen.value = false
}
function revertDrafts(): void {
  draftShop.value = appliedShopKey.value
  draftAsin.value = applied.value.asin
  draftStatuses.value = statusList(normalStatuses(ws.value))
  validation.value = ''
}
function clearAll(): void {
  draftShop.value = ''; draftAsin.value = ''; draftStatuses.value = [...DEFAULT_PROMOTION_STATUSES]; validation.value = ''
  commit(clearFilters(ws.value))
}
function onRange(value: unknown): void {
  periodError.value = ''
  if (value === 'rolling') { commit(setPeriod(ws.value, '')); return }
  const month = isValidMonth(draftMonth.value) ? draftMonth.value : currentMonth()
  draftMonth.value = month
  commit(setPeriod(ws.value, month))
}
function onMonthInput(): void {
  if (!isValidMonth(draftMonth.value)) { periodError.value = t('promo.monthRequired'); return }
  periodError.value = ''
  commit(setPeriod(ws.value, draftMonth.value))
}
function moveMonth(step: number): void {
  const target = step < 0 ? prevMonth.value : nextMonth.value
  if (!isValidMonth(target)) return
  periodError.value = ''
  draftMonth.value = target
  commit(setPeriod(ws.value, target))
}
function resetRange(): void { periodError.value = ''; commit(setPeriod(ws.value, '')) }

const queries: Array<[MediaQueryList, () => void]> = []
function track(query: string, target: typeof wide): void {
  const list = window.matchMedia(query)
  const sync = () => { target.value = list.matches }
  sync()
  list.addEventListener('change', sync)
  queries.push([list, sync])
}
onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  track('(min-width: 1360px)', wide)
  track('(max-width: 1023px)', narrow)
})
onBeforeUnmount(() => { for (const [list, sync] of queries) list.removeEventListener('change', sync) })
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" :title="t('promo.title')">
      <template #tabs>
        <el-radio-group v-model="tab" class="yfn-seg yfn-seg--sm pc-kinds" :aria-label="t('promo.type')" data-pc="kind">
          <el-radio-button value="all">{{ t('promo.all') }}</el-radio-button>
          <el-radio-button v-for="kind in PROMOTION_KINDS" :key="kind" :value="kind">{{ t(`promo.${kind}`) }}</el-radio-button>
        </el-radio-group>
      </template>
      <template #actions>
        <el-radio-group v-model="mode" class="yfn-seg yfn-seg--sm" :aria-label="`${t('promo.calendar')} / ${t('promo.list')}`" data-pc="mode">
          <el-radio-button value="calendar">{{ t('promo.calendar') }}</el-radio-button>
          <el-radio-button value="list">{{ t('promo.list') }}</el-radio-button>
        </el-radio-group>
        <el-button :disabled="loading || request.lastParams.value === null" data-pc="refresh" @click="request.retry">{{ t('promo.refresh') }}</el-button>
      </template>

      <template #query>
        <div class="pc-strip" data-pc="command-strip">
          <div class="pc-cmd">
            <div class="pc-cmd__period" role="group" :aria-label="t('promo.period')">
              <el-radio-group :model-value="rangeMode" class="yfn-seg yfn-seg--sm" :aria-label="t('promo.range')" data-pc="range" @update:model-value="onRange">
                <el-radio-button value="rolling">{{ t('promo.rolling') }}</el-radio-button>
                <el-radio-button value="month">{{ t('promo.byMonth') }}</el-radio-button>
              </el-radio-group>
              <el-button :aria-label="t('promo.previous')" :title="t('promo.previous')" :disabled="!isValidMonth(prevMonth)" data-pc="prev" @click="moveMonth(-1)">‹</el-button>
              <input v-model="draftMonth" type="month" :min="MIN_MONTH" :max="MAX_MONTH" class="pc-month" :class="{ 'is-idle': rangeMode === 'rolling' }"
                :aria-label="t('promo.month')" :aria-invalid="periodError !== ''" data-pc="month" @change="onMonthInput" @keydown.enter.prevent="onMonthInput" />
              <el-button :aria-label="t('promo.next')" :title="t('promo.next')" :disabled="!isValidMonth(nextMonth)" data-pc="next" @click="moveMonth(1)">›</el-button>
              <el-button :disabled="rangeMode === 'rolling'" data-pc="reset-range" @click="resetRange">{{ t('promo.current') }}</el-button>
            </div>
            <div class="pc-cmd__window yfn-num" aria-live="polite">
              <strong>{{ data ? `${data.startDay} — ${data.endDay}` : (applied.month || t('promo.rolling')) }}</strong>
            </div>
            <dl class="pc-cmd__stats" data-pc="stats">
              <div><dt>{{ t('promo.activities') }}</dt><dd class="yfn-num">{{ data?.activityCount ?? '—' }}</dd></div>
              <div><dt>{{ t('promo.groups') }}</dt><dd class="yfn-num">{{ data?.totalGroups ?? '—' }}</dd></div>
              <div :class="{ 'is-warn': (data?.undatedActivityCount ?? 0) > 0 }"><dt>{{ t('promo.undatedShort') }}</dt><dd class="yfn-num"><span v-if="(data?.undatedActivityCount ?? 0) > 0" aria-hidden="true">&#x26a0; </span>{{ data?.undatedActivityCount ?? '—' }}</dd></div>
            </dl>
            <button type="button" role="switch" class="pc-anomaly" :class="{ 'is-on': anomaly }" :aria-checked="anomaly"
              data-pc="anomaly-switch" @click="toggleAnomaly(!anomaly)">
              <span class="pc-anomaly__track" aria-hidden="true"><span class="pc-anomaly__thumb" /></span>
              <span class="pc-anomaly__label">{{ t('promo.anomalyOnly') }}</span>
            </button>
          </div>
          <p v-if="periodError" role="alert" class="pc-error" data-pc="period-error">{{ periodError }}</p>
        </div>
      </template>

      <div class="pc-ws" :class="{ 'pc-ws--inspect': wide }">
        <aside class="pc-rail" :class="{ 'pc-rail--narrow': narrow }" :aria-label="t('promo.filters')" data-pc="rail">
          <div v-if="narrow" class="pc-toggles">
            <button type="button" class="pc-toggle" :aria-expanded="filtersOpen" aria-controls="pc-filter-panel" data-pc="filters-toggle" @click="filtersOpen = !filtersOpen">
              <span class="pc-toggle__caret" aria-hidden="true">{{ filtersOpen ? '▾' : '▸' }}</span>{{ t('promo.filters') }}
              <span v-if="activeFilterCount" class="pc-badge yfn-num" data-pc="filters-active">{{ t('promo.activeCount', { count: activeFilterCount }) }}</span>
              <span v-if="pending.length" class="pc-badge pc-badge--warn yfn-num" data-pc="filters-pending">{{ t('promo.pendingCount', { count: pending.length }) }}</span>
              <span v-if="anomaly" class="pc-badge pc-badge--danger">{{ t('promo.anomalyOnly') }}</span>
            </button>
            <button type="button" class="pc-toggle" :aria-expanded="sourcesOpen" aria-controls="pc-source-panel" data-pc="sources-toggle" @click="sourcesOpen = !sourcesOpen">
              <span class="pc-toggle__caret" aria-hidden="true">{{ sourcesOpen ? '▾' : '▸' }}</span>{{ t('promo.source') }}
              <span v-if="unconfirmed.length" class="pc-badge pc-badge--warn yfn-num">{{ t('promo.unconfirmedCount', { count: unconfirmed.length }) }}</span>
            </button>
          </div>
          <form v-show="showFilters" id="pc-filter-panel" class="pc-filter" data-pc="filters" @submit.prevent="applyDrafts">
            <h2 v-if="!narrow" class="pc-rail__title">{{ t('promo.filters') }}</h2>
            <label class="pc-field"><span>{{ t('promo.shop') }}</span>
              <el-select v-model="draftShop" filterable :aria-label="t('promo.shop')" data-pc="shop">
                <el-option value="" :label="t('promo.allShops')" />
                <el-option v-for="shop in shops" :key="shopKey(shop)" :value="shopKey(shop)" :label="`${shop.name} · ${shop.country ?? '—'}`" />
              </el-select>
            </label>
            <label class="pc-field"><span>{{ t('promo.asin') }}</span>
              <el-input v-model="draftAsin" maxlength="100" clearable :placeholder="t('promo.search')" :aria-label="t('promo.asin')" data-pc="asin" />
            </label>
            <fieldset class="pc-statuses" :class="{ 'is-locked': anomaly }" :disabled="anomaly" data-pc="statuses">
              <legend>{{ t('promo.status') }}</legend>
              <p v-if="anomaly" class="pc-locked" data-pc="status-locked">{{ t('promo.anomalyLocked', { statuses: statusNames(normalStatuses(ws)) }) }}</p>
              <el-checkbox-group v-model="draftStatuses" :disabled="anomaly" :aria-label="t('promo.status')">
                <el-checkbox v-for="status in PROMOTION_STATUSES" :key="status" :value="status" :title="status === 'attention' ? t('promo.anomalyHint') : undefined">{{ t(`promo.state.${status}`) }}</el-checkbox>
              </el-checkbox-group>
            </fieldset>
            <p v-if="validation" role="alert" class="pc-error">{{ validation }}</p>
            <p v-if="pending.length" class="pc-pending" role="status" data-pc="pending">
              {{ t('promo.pending', { fields: pending.map(fieldLabel).join(' / ') }) }}
              <template v-if="anomaly && pending.includes('statuses')"><br>{{ t('promo.pendingAnomaly') }}</template>
            </p>
            <div class="pc-filter__actions">
              <el-button type="primary" native-type="submit" :loading="loading" data-pc="apply">{{ t('promo.apply') }}</el-button>
              <el-button :disabled="pending.length === 0" data-pc="revert" @click="revertDrafts">{{ t('promo.revert') }}</el-button>
            </div>
          </form>
          <section v-show="showSources" id="pc-source-panel" class="pc-evidence" :aria-label="t('promo.source')" data-pc="sources">
            <h2 v-if="!narrow" class="pc-rail__title">{{ t('promo.source') }}</h2>
            <table v-if="sources.length" class="pc-src">
              <tbody>
                <tr v-for="source in sources" :key="source.kind">
                  <th scope="row"><i class="pc-dot" :class="`pc-dot--${source.kind}`" aria-hidden="true" />{{ t(`promo.${source.kind}`) }}</th>
                  <td class="yfn-num pc-src__n">{{ source.activityCount }}</td>
                  <td class="pc-src__time" :title="source.publishedAt ?? ''">
                    {{ source.publishedAt ? time(source.publishedAt) : t('promo.noPublication') }}
                    <small v-if="!source.mappingConfirmed" class="pc-src__warn">{{ t('promo.schemaUnconfirmed') }}</small>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="pc-muted">—</p>
          </section>
        </aside>

        <div class="pc-main">
          <div v-if="anomaly || (data && data.undatedActivityCount)" class="pc-notes">
            <div v-if="anomaly" class="pc-note pc-note--anomaly" role="status" data-pc="anomaly-banner">
              <b aria-hidden="true">!</b><span>{{ t('promo.anomalyOn') }}</span>
              <el-button link type="danger" data-pc="anomaly-exit" @click="toggleAnomaly(false)">{{ t('promo.anomalyExit') }}</el-button>
            </div>
            <div v-if="data && data.undatedActivityCount" class="pc-note pc-note--warn" data-pc="undated-note">
              <span>{{ t('promo.undated', { count: data.undatedActivityCount }) }}</span>
              <el-button v-if="mode === 'calendar'" link type="primary" @click="mode = 'list'">{{ t('promo.undatedList') }}</el-button>
            </div>
          </div>
          <DataState :phase="request.phase.value" :error="shownError" :has-data="data !== null" :is-empty="false" @retry="request.retry">
            <div v-if="data" v-table-viewport="'.pc-table, .pc-scroll'" class="pc-surface">
              <div v-if="data.rows.length === 0" class="pc-empty" role="status" data-pc="empty">
                <strong>{{ anomaly ? t('promo.emptyAnomaly') : t('promo.empty') }}</strong>
                <span class="pc-muted yfn-num">{{ data.startDay }} — {{ data.endDay }} · {{ tab === 'all' ? t('promo.all') : t(`promo.${tab}`) }}</span>
                <div class="pc-empty__actions">
                  <el-button v-if="anomaly" type="primary" data-pc="empty-anomaly-exit" @click="toggleAnomaly(false)">{{ t('promo.anomalyExit') }}</el-button>
                  <el-button v-if="hasScopeFilters" data-pc="empty-clear" @click="clearAll">{{ t('promo.clearFilters') }}</el-button>
                  <el-button v-if="applied.month" data-pc="empty-rolling" @click="resetRange">{{ t('promo.current') }}</el-button>
                </div>
              </div>
              <PromotionTimeline v-else-if="mode === 'calendar'" :groups="data.rows" :start-day="data.startDay" :end-day="data.endDay"
                :business-date="data.businessDate" :selected="selected" @select="selected = $event" />
              <div v-else class="pc-ledger">
                <el-table :data="events" row-key="key" border max-height="var(--yfn-table-max-h)" class="pc-table" highlight-current-row
                  :current-row-key="selectedKey ?? undefined" :row-class-name="rowClass" @row-click="selected = $event">
                  <el-table-column :label="t('promo.shop')" min-width="130" :fixed="!narrow ? 'left' : false"><template #default="{ row }"><span :title="row.marketId ?? ''">{{ row.shopName ?? row.marketId ?? '—' }}</span><small class="pc-cell-sub">{{ row.country ?? '—' }}</small></template></el-table-column>
                  <el-table-column label="ASIN / MSKU" min-width="200" :fixed="!narrow ? 'left' : false"><template #default="{ row }"><div class="pc-product"><PromotionImage :src="row.imageUrl" :asin="row.asin" /><div><div class="pc-mono">{{ row.asin ?? t('promo.noAsin') }}</div><small class="pc-cell-sub">{{ row.msku ?? '—' }}</small></div></div></template></el-table-column>
                  <el-table-column :label="t('promo.type')" width="96"><template #default="{ row }"><i class="pc-dot" :class="`pc-dot--${(row as PromotionEvent).kind}`" aria-hidden="true" />{{ t(`promo.${(row as PromotionEvent).kind}`) }}</template></el-table-column>
                  <el-table-column :label="t('promo.name')" min-width="210"><template #default="{ row }"><el-button link type="primary" :aria-pressed="row.key === selectedKey" @click.stop="selected = row">{{ row.name ?? row.sourceId }}</el-button></template></el-table-column>
                  <el-table-column :label="t('promo.status')" min-width="150"><template #default="{ row }"><span class="pc-st" :class="`pc-st--${statusTone(row.status)}`" :title="row.status ?? ''"><b v-if="mark(row.status)" aria-hidden="true">{{ mark(row.status) }}</b>{{ statusLabel(row.status) }}</span></template></el-table-column>
                  <el-table-column :label="t('promo.start')" width="160"><template #default="{ row }"><span class="yfn-num">{{ row.startsAt ?? '—' }}</span><small v-if="row.dateIssue" class="pc-cell-sub pc-warn">{{ t(`promo.${(row as PromotionEvent).dateIssue!}`) }}</small></template></el-table-column>
                  <el-table-column :label="t('promo.end')" width="160"><template #default="{ row }"><span class="yfn-num">{{ row.endsAt ?? '—' }}</span></template></el-table-column>
                  <el-table-column :label="t('promo.discount')" min-width="130" align="right"><template #default="{ row }"><span class="yfn-num">{{ discount(row) }}</span></template></el-table-column>
                </el-table>
              </div>
              <TablePager v-if="data.totalGroups > 0" :page="data.queryEcho.page" :page-size="data.queryEcho.pageSize" :count="data.totalGroups"
                :rows-on-page="data.rows.length" :page-sizes="[25, 50, 100]" :disabled="loading" :count-text="t('promo.groupPaging')"
                @update:page="commit(setPage(ws, $event))" @update:page-size="commit(setPageSize(ws, $event))" />
            </div>
          </DataState>
        </div>

        <aside v-if="wide" class="pc-inspector" data-pc="inspector">
          <PromotionInspector :event="selected" :siblings="siblings" :source="selectedSource" show-close @close="selected = null" />
        </aside>
      </div>

      <el-drawer v-if="!wide" :model-value="selected !== null" :title="t('promo.details')" size="min(420px, 94vw)" @close="selected = null">
        <PromotionInspector :event="selected" :siblings="siblings" :source="selectedSource" />
      </el-drawer>
    </PageFrame>
  </el-config-provider>
</template>

<style scoped>
/* Command strip: compact Swiss-precision bar inside PageFrame's command surface
   (period navigator · window echo · full-result counts · anomaly switch). */
.pc-strip { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.pc-cmd { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
.pc-cmd__period { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.pc-cmd__period :deep(.el-button + .el-button) { margin-left: 0; }
.pc-month { height: 26px; width: 128px; padding: 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); font-variant-numeric: tabular-nums; transition: var(--yfn-transition-colors); }
.pc-month.is-idle { color: var(--yfn-text-muted); background: var(--yfn-surface-subtle); }
.pc-month:focus-visible { border-color: var(--yfn-brand-500); outline: none; box-shadow: var(--yfn-brand-focus-glow); }
.pc-month[aria-invalid='true'] { border-color: var(--yfn-danger-600); }
.pc-cmd__window { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 0 8px; height: 26px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.pc-cmd__window strong { color: var(--yfn-text-primary); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); }
.pc-cmd__stats { display: inline-flex; gap: 6px; margin: 0; }
.pc-cmd__stats > div { position: relative; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px 0 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); overflow: hidden; }
.pc-cmd__stats > div::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--yfn-brand-600); }
.pc-cmd__stats > div:nth-child(2)::before { background: var(--yfn-info-600); }
.pc-cmd__stats dt { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.pc-cmd__stats dd { margin: 0; min-width: 2ch; text-align: right; font-family: var(--yfn-font-table-mono); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.pc-cmd__stats > .is-warn { border-color: var(--yfn-warning-border); background: var(--yfn-warning-50); }
.pc-cmd__stats > .is-warn::before { background: var(--yfn-warning-600); }
.pc-cmd__stats > .is-warn dd { color: var(--yfn-warning-600); }
.pc-anomaly { display: inline-flex; align-items: center; gap: 6px; height: 26px; margin-left: auto; padding: 0 9px 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); cursor: pointer; transition: var(--yfn-transition-colors); }
.pc-anomaly:hover { border-color: var(--yfn-danger-600); color: var(--yfn-text-primary); }
.pc-anomaly:focus-visible { outline: 2px solid var(--yfn-brand-600); outline-offset: 2px; }
.pc-anomaly__track { position: relative; width: 24px; height: 14px; border-radius: 7px; background: var(--yfn-gray-200); transition: background-color 0.15s; }
.pc-anomaly__thumb { position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: var(--yfn-surface-panel); box-shadow: 0 0 0 1px var(--yfn-border-strong); transition: transform 0.15s; }
.pc-anomaly.is-on { border-color: var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.pc-anomaly.is-on .pc-anomaly__track { background: var(--yfn-danger-600); }
.pc-anomaly.is-on .pc-anomaly__thumb { transform: translateX(10px); }
.pc-error { margin: 2px 0 0; color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); }
.pc-strip .pc-error { margin: 0; }

/* Workspace: rail | lanes/ledger | inspector. */
.pc-ws { display: grid; grid-template-columns: 224px minmax(0, 1fr); gap: 8px; align-items: start; min-width: 0; }
.pc-ws--inspect { grid-template-columns: 224px minmax(0, 1fr) 296px; }
.pc-rail, .pc-inspector { position: sticky; top: 8px; display: flex; flex-direction: column; gap: 8px; min-width: 0; max-height: calc(100vh - 96px); overflow: auto; padding: 8px 10px; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); }
.pc-rail__title { display: flex; align-items: center; gap: 6px; margin: -8px -10px 2px; padding: 7px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pc-rail__title::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.pc-evidence .pc-rail__title { margin: -8px -10px 2px; }
.pc-filter { display: flex; flex-direction: column; gap: 7px; }
.pc-field { display: flex; flex-direction: column; gap: 3px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); color: var(--yfn-text-secondary); }
.pc-field .el-select, .pc-field .el-input { width: 100%; }
.pc-statuses { margin: 0; padding: 4px 6px 2px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); }
.pc-statuses legend { padding: 0 3px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); color: var(--yfn-text-secondary); }
.pc-statuses :deep(.el-checkbox-group) { display: flex; flex-direction: column; }
.pc-statuses :deep(.el-checkbox) { height: 21px; margin-right: 0; }
.pc-statuses.is-locked { border-color: var(--yfn-danger-600); background: var(--yfn-danger-50); }
.pc-locked { margin: 0 0 4px; font-size: 11px; line-height: 15px; color: var(--yfn-danger-600); }
.pc-pending { margin: 0; padding: 4px 6px; border-left: 3px solid var(--yfn-warning-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); font-size: 11px; color: var(--yfn-warning-600); }
.pc-filter__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.pc-filter__actions .el-button + .el-button { margin-left: 0; }
.pc-evidence { display: flex; flex-direction: column; gap: 6px; margin: 0 -10px; padding: 8px 10px 0; border-top: 1px solid var(--yfn-border); }
.pc-src { width: 100%; border-collapse: collapse; font-size: var(--yfn-fs-xs); }
.pc-src th, .pc-src td { padding: 4px 2px; border-bottom: 1px solid var(--yfn-border-subtle); text-align: left; vertical-align: top; font-weight: normal; }
.pc-src tr:last-child th, .pc-src tr:last-child td { border-bottom: 0; }
.pc-src th { white-space: nowrap; color: var(--yfn-text-body); font-weight: var(--yfn-fw-medium); }
.pc-src__n { text-align: right; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); padding-right: 6px; }
.pc-src__time { color: var(--yfn-text-secondary); font-size: 11px; }
.pc-src__warn { display: block; color: var(--yfn-warning-600); font-weight: var(--yfn-fw-medium); }
.pc-muted { margin: 0; font-size: 11px; line-height: 15px; color: var(--yfn-text-muted); }
.pc-evidence__note { padding-top: 4px; border-top: 1px dashed var(--yfn-border-subtle); }
.pc-dot { display: inline-block; width: 8px; height: 8px; margin-right: 5px; border-radius: 2px; vertical-align: 0; }
.pc-dot--coupon { background: var(--yfn-success-600); }
.pc-dot--deal { background: var(--yfn-brand-700); }
.pc-dot--prime { background: var(--yfn-warning-600); }
.pc-dot--promotion { background: var(--yfn-text-secondary); }

.pc-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.pc-notes { display: flex; flex-direction: column; gap: 4px; }
.pc-note { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 8px; border: 1px solid var(--yfn-border); border-left-width: 3px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.pc-note--anomaly { border-color: var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-danger-600); font-weight: var(--yfn-fw-medium); }
.pc-note--warn { border-left-color: var(--yfn-warning-600); background: var(--yfn-warning-50); color: var(--yfn-text-body); }
.pc-surface { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.pc-ledger { border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.pc-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 14px 12px; background: var(--yfn-surface-panel); border: 1px dashed var(--yfn-border-strong); border-radius: var(--yfn-radius-panel); font-size: var(--yfn-fs-sm); }
.pc-empty__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.pc-empty__actions .el-button + .el-button { margin-left: 0; }
.pc-table { width: 100%; }
.pc-table :deep(.el-button span) { white-space: normal; text-align: left; overflow-wrap: anywhere; }
.pc-table :deep(.el-table__row) { cursor: pointer; }
.pc-table :deep(.el-table__row td.el-table__cell) { height: 29px; padding: 2px 0; }
.pc-table :deep(tr.current-row > td.el-table__cell) { background: var(--yfn-table-row-selected) !important; }
.pc-table :deep(.pc-row--warning > td:first-child) { box-shadow: inset 3px 0 var(--yfn-warning-600); }
.pc-table :deep(.pc-row--danger > td:first-child) { box-shadow: inset 3px 0 var(--yfn-danger-600); }
.pc-table :deep(.pc-row--draft > td:first-child) { box-shadow: inset 3px 0 var(--yfn-text-muted); }
.pc-table :deep(.pc-row--unknown > td:first-child) { box-shadow: inset 3px 0 var(--yfn-whatif-600); }
.pc-product { display: flex; align-items: center; gap: 8px; }
.pc-mono { font-family: var(--yfn-font-mono); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pc-cell-sub { display: block; font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.pc-warn { color: var(--yfn-warning-600); }
.pc-st { display: inline-flex; align-items: center; gap: 3px; }
.pc-st--warning { color: var(--yfn-warning-600); font-weight: var(--yfn-fw-semibold); }
.pc-st--danger { color: var(--yfn-danger-600); font-weight: var(--yfn-fw-semibold); }
.pc-st--draft { color: var(--yfn-text-secondary); }
.pc-st--unknown { color: var(--yfn-whatif-600); }

/* Narrow (<1024): schedule first. Filters and source evidence collapse into disclosures above the lanes. */
.pc-rail--narrow { position: static; max-height: none; overflow: visible; gap: 6px; padding: 6px 8px; }
.pc-toggles { display: flex; flex-wrap: wrap; gap: 6px; }
.pc-toggle { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); cursor: pointer; }
.pc-toggle[aria-expanded='true'] { border-color: var(--yfn-brand-600); color: var(--yfn-brand-700); background: var(--yfn-brand-50); }
.pc-toggle:focus-visible { outline: 2px solid var(--yfn-brand-600); outline-offset: 1px; }
.pc-toggle__caret { width: 10px; color: var(--yfn-text-muted); }
.pc-badge { display: inline-flex; align-items: center; height: 16px; padding: 0 5px; border-radius: var(--yfn-radius-sm); background: var(--yfn-gray-100); color: var(--yfn-text-secondary); font-size: 11px; }
.pc-badge--warn { background: var(--yfn-warning-50); color: var(--yfn-warning-600); box-shadow: inset 0 0 0 1px var(--yfn-warning-border); }
.pc-badge--danger { background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.pc-rail--narrow .pc-filter, .pc-rail--narrow .pc-evidence { margin: 0; padding: 6px 2px 2px; border-top: 1px solid var(--yfn-border-subtle); }
@media (max-width: 1023px) { .pc-ws, .pc-ws--inspect { grid-template-columns: minmax(0, 1fr); } }
@media (min-width: 600px) and (max-width: 1023px) { .pc-rail--narrow .pc-filter { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); align-items: start; } }
@media (max-width: 599px) {
  .pc-cmd { gap: 4px 8px; }
  .pc-month { width: 116px; }
  .pc-cmd__biz { display: none; }
  .pc-cmd__stats > div { padding: 0 6px; }
}
@media (prefers-reduced-motion: reduce) { .pc-anomaly__track, .pc-anomaly__thumb { transition: none; } }
</style>
