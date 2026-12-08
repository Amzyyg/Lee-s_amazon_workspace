<script setup lang="ts">
// FBA tab "亚马逊库存分布": CONFIRMED latest daily-ledger balance of ONE exact sourceAccount + warehouse pool, split by
// the physical storage country of the stock. Own GET /api/inventory/fba/distribution/* only (never the three-mode FBA
// endpoints). Totals are the server's totals of ALL products matched by the search (not a page sum); country shares,
// missing flags and reconciliation are server values. Newer movements and in-transit are shown separately and never
// added to the confirmed numbers. A new snapshot never mixes with held pages: another page on a new snapshot is held
// back until an explicit refresh from page 1.
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchFbdDetail, fetchFbdList, fetchFbdOptions, scopeId } from '../../../api/fbaDistribution'
import DataState from '../../../components/state/DataState.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import TablePager from '../../../components/table/TablePager.vue'
import { vTableViewport } from '../../../components/table/tableViewport'
import IdText from '../../../components/value/IdText.vue'
import ValueText from '../../../components/value/ValueText.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { useRequest } from '../../../composables/useRequest'
import { t, type MessageKey } from '../../../i18n'
import { FBD_PAGE_SIZES, FBD_TEXT_MAX, type FbdDetailQuery, type FbdList, type FbdListQuery, type FbdProduct } from '../../../types/fbaDistribution'
import FbaField from '../FbaField.vue'
import QuantityCell from '../QuantityCell.vue'
import '../fba.css'
import '../fbaWorkspace.css'
import './fbaDistribution.css'
import FbdDetailDrawer from './FbdDetailDrawer.vue'
import FbaCountryBalanceCell from './FbaCountryBalanceCell.vue'
import { acceptListReply, countryColumns, countryEntry, hasNewerMovements, listScopeKey, pickScope, readFbdUrl, scopeLabel, writeFbdUrl, type FbdUrlState } from './fbdModel'

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('md'))

const options = useRequest(fetchFbdOptions)
const list = useRequest(fetchFbdList)
const detail = useRequest(fetchFbdDetail)

onMounted(() => {
  void options.run(null)
})

const url = computed(() => readFbdUrl(route.query))
const scopes = computed(() => options.data.value?.scopes ?? [])
const picked = computed(() => pickScope(scopes.value, url.value.acct, url.value.wh))
const scope = computed(() => picked.value.scope)

function go(patch: Partial<FbdUrlState>): void {
  const next = { ...url.value, ...patch }
  void router.push({ query: writeFbdUrl(route.query, next) })
}

// ---- toolbar ----
const selectedScope = computed({
  get: () => (scope.value ? scopeId(scope.value) : ''),
  set: (value: string) => {
    const next = scopes.value.find((entry) => scopeId(entry) === value)
    if (next) go({ acct: next.sourceAccount, wh: next.warehouseId, page: 1, row: '' })
  },
})
const draftText = ref(url.value.text)
watch(() => url.value.text, (value) => {
  draftText.value = value
})
function applySearch(): void {
  go({ text: draftText.value.trim().slice(0, FBD_TEXT_MAX), page: 1, row: '' })
}
function clearSearch(): void {
  draftText.value = ''
  go({ text: '', page: 1, row: '' })
}

// ---- list ----
const listQuery = computed<FbdListQuery | null>(() =>
  scope.value === null
    ? null
    : { sourceAccount: scope.value.sourceAccount, warehouseId: scope.value.warehouseId, text: url.value.text, page: url.value.page, pageSize: url.value.pageSize },
)
const revision = ref(0)
watch([() => JSON.stringify(listQuery.value), revision], () => {
  if (listQuery.value !== null) void list.run({ ...listQuery.value })
})

const displayed = shallowRef<FbdList | null>(null)
const displayedKey = ref('')
const versionConflict = ref(false)
let acceptNext = false

watch(list.data, (next) => {
  const params = list.dataParams.value
  if (next === null || params === null) return
  const key = listScopeKey(params)
  const shown = displayed.value === null ? null : { key: displayedKey.value, version: displayed.value.scope.snapshotVersion }
  if (acceptListReply(shown, { key, version: next.scope.snapshotVersion }, acceptNext)) {
    displayed.value = next
    displayedKey.value = key
    versionConflict.value = false
    acceptNext = false
    return
  }
  versionConflict.value = true
})

/** Only a reply of the currently selected pool is shown (another pool's figures never stay on screen). */
const shown = computed<FbdList | null>(() => {
  const value = displayed.value
  if (value === null || scope.value === null) return null
  return value.scope.sourceAccount === scope.value.sourceAccount && value.scope.warehouseId === scope.value.warehouseId ? value : null
})
const listScope = computed(() => shown.value?.scope ?? scope.value)
const stale = computed(() => listQuery.value !== null && list.phase.value !== 'loading' && list.dataParams.value !== null && JSON.stringify(list.dataParams.value) !== JSON.stringify(listQuery.value))

function reload(): void {
  if (url.value.page <= 1) acceptNext = true
  revision.value++
}
function reloadFromPageOne(): void {
  acceptNext = true
  if (url.value.page > 1) go({ page: 1 })
  else revision.value++
}
function setPage(value: number): void {
  if (!versionConflict.value) go({ page: value })
}
function setPageSize(value: number): void {
  if (!versionConflict.value) go({ pageSize: value, page: 1 })
}

// ---- detail ----
const rowKey = computed(() => url.value.row)
const detailQuery = computed<FbdDetailQuery | null>(() => {
  const value = shown.value
  if (value === null || rowKey.value === '') return null
  return { sourceAccount: value.scope.sourceAccount, warehouseId: value.scope.warehouseId, key: rowKey.value, snapshotVersion: value.scope.snapshotVersion }
})
watch(() => JSON.stringify(detailQuery.value), () => {
  if (detailQuery.value === null) detail.reset()
  else void detail.run({ ...detailQuery.value })
}, { immediate: true })
const detailRow = computed<FbdProduct | null>(() => shown.value?.rows.find((row) => row.key === rowKey.value) ?? null)
const drawerOpen = computed(() => rowKey.value !== '')

function inspect(row: FbdProduct): void {
  if (!versionConflict.value) go({ row: row.key })
}
function closeDetail(): void {
  go({ row: '' })
}

// ---- display ----
const newer = computed(() => (listScope.value ? hasNewerMovements(listScope.value) : false))
const stateKey = computed<MessageKey | null>(() => (shown.value && shown.value.state !== 'complete' ? (`fbd.state.${shown.value.state}` as MessageKey) : null))
const countryLabel = (code: string | null): string => code ?? t('fbd.country.unspecified')
const countryCols = computed(() => countryColumns(shown.value?.rows ?? []))
// A reading of the existing matrix, not a filter or a new total. Never derive a country's
// balance from a product total, transits, subsequent events or the other country cells.
const measures = ['sellable', 'other', 'total'] as const
const measure = ref<(typeof measures)[number]>('sellable')
</script>

<template>
  <div class="fbw-work fbd-work">
    <section class="fbw-desk fbd-command" :aria-label="t('fbw.scope.pool')">
      <div class="fbd-command__head">
        <h2 class="fbd-pool__heading">{{ t('fbw.scope.pool') }}</h2>
        <div v-if="scope" class="fbd-pool__ids">
          <IdText :value="scope.sourceAccount" :label="t('fbd.id.account')" :prefix="t('fbd.id.account')" :max="24" icon-copy />
          <IdText :value="scope.warehouseId" :label="t('fba.column.warehouseId')" :prefix="t('fba.column.warehouseId')" :max="24" icon-copy />
        </div>
      </div>

      <div class="fbd-command__row">
        <div class="fbd-command__pool">
          <FbaField :label="t('fbd.filter.scope')" :hint="t('fbd.filter.scopeHint')">
            <template #default="{ id }">
              <el-select :id="id" v-model="selectedScope" filterable :loading="options.phase.value === 'loading'" :disabled="scopes.length === 0" :placeholder="t('fbd.filter.scopePlaceholder')">
                <el-option v-for="entry in scopes" :key="scopeId(entry)" :value="scopeId(entry)" :label="scopeLabel(entry)">
                  <span class="fbd-opt">{{ scopeLabel(entry) }}</span><span class="fbd-opt__sub">{{ t('fbd.scope.reportDate') }} {{ entry.reportDate ?? '—' }}</span>
                </el-option>
              </el-select>
            </template>
          </FbaField>
        </div>

        <form class="fbd-search" role="search" :aria-label="t('fbd.toolbar.label')" @submit.prevent="applySearch">
          <FbaField :label="t('fbd.filter.text')">
            <template #default="{ id }"><el-input :id="id" v-model="draftText" clearable :maxlength="FBD_TEXT_MAX" :placeholder="t('fbd.filter.textPlaceholder')" @clear="clearSearch" /></template>
          </FbaField>
          <div class="fbd-search-actions">
            <span v-if="draftText.trim() !== url.text" class="fbw-pending" role="status">{{ t('query.unapplied') }}</span>
            <el-button size="small" type="primary" native-type="submit" :disabled="scope === null">{{ t('fbd.filter.search') }}</el-button>
          </div>
        </form>
      </div>
    </section>

    <section v-table-viewport class="fbw-sheet" :aria-label="t('fbw.result.countries')">
      <header class="fbw-heading">
        <div class="fbw-heading__main">
          <h2 :title="t('fbd.country.storageHint')">{{ t('fbw.result.countries') }}</h2>
          <div v-if="options.data.value !== null && scopes.length > 0" class="fbd-cutoff">
            <span class="fb-chip fb-chip--info" :title="t('fbd.scope.reportDateHint')">
              {{ t('fbd.scope.reportDate') }} <strong class="yfn-num">{{ listScope?.reportDate ?? '—' }}</strong>
            </span>
            <span v-if="stateKey && list.phase.value === 'success'" class="fb-chip fb-chip--warn">{{ t(stateKey) }}</span>
            <span v-if="newer" class="fb-chip fb-chip--warn fbd-excluded" role="note">{{ t('fbd.scope.newerNotIncluded') }}</span>
          </div>
        </div>
        <div class="fbd-reading-tools">
          <el-button size="small" :loading="list.phase.value === 'loading'" :disabled="scope === null" @click="reload">{{ t('fbd.refresh') }}</el-button>
        </div>
      </header>
      <StateNotice v-if="picked.missing" kind="partial" variant="banner" :title="t('fbd.scope.urlMissing', { acct: url.acct || '—', wh: url.wh || '—' })" />
      <StateNotice v-for="warning in options.data.value?.warnings ?? []" :key="warning" kind="info" variant="banner" :title="warning" />
      <DataState v-if="options.data.value === null || scopes.length === 0" :phase="options.phase.value" :error="options.error.value"
        :has-data="options.data.value !== null" :is-empty="scopes.length === 0" :meta="null" :empty-title="t('fbd.empty.scopes')" :empty-detail="t('fbd.empty.scopesDetail')" @retry="options.run(null)" />
      <template v-else>
        <section v-if="shown && shown.state !== 'unavailable' && list.phase.value === 'success'" class="fbd-book" :aria-label="t('fbd.totals.label')">
          <div class="fbd-book__caption"><h3>{{ t('fbd.totals.label') }}</h3><p>{{ shown.queryEcho.text ? t('fbd.totals.scopeSearch', { text: shown.queryEcho.text }) : t('fbd.totals.scopeAll') }}</p></div>
          <dl class="fbd-book__figures">
            <div class="fbd-book__total"><dt>{{ t('fbd.col.total') }}</dt><dd><QuantityCell :value="shown.totals.total" /></dd></div>
            <div><dt>{{ t('fbd.col.sellable') }}</dt><dd><QuantityCell :value="shown.totals.sellable" /></dd></div>
            <div><dt>{{ t('fbd.col.other') }}</dt><dd><QuantityCell :value="shown.totals.other" /></dd></div>
            <div class="fbd-book__count"><dt>{{ t('fbd.totals.products') }}</dt><dd class="yfn-num">{{ shown.totals.productCount }}</dd></div>
            <div class="fbd-book__count"><dt>{{ t('fbd.totals.countries') }}</dt><dd class="yfn-num">{{ shown.totals.countryCount }}</dd></div>
          </dl>
        </section>
        <ul v-if="shown?.warnings.length && list.phase.value === 'success'" class="fbd-warnings"><li v-for="warning in shown.warnings" :key="warning">{{ warning }}</li></ul>
        <div class="fbw-tools">
          <strong class="fbd-matrix-title">{{ t('fbw.pool.matrix') }}</strong>
          <div class="fbw-picks" role="group" :aria-label="t('fbw.pool.measure')">
            <span class="fbw-kicker">{{ t('fbw.pool.measure') }}</span>
            <button v-for="key in measures" :key="key" type="button" :aria-pressed="measure === key" @click="measure = key">{{ t(`fbd.col.${key}`) }}</button>
          </div>
        </div>
        <StateNotice v-if="versionConflict && list.phase.value === 'success'" kind="stale" variant="banner" :title="t('fbd.snapshot.changed')" :detail="t('fbd.snapshot.changedDetail')">
          <template #actions><el-button size="small" @click="reloadFromPageOne">{{ t('fbd.snapshot.reload') }}</el-button></template>
        </StateNotice>
        <DataState :phase="list.phase.value" :error="list.error.value" :has-data="shown !== null" :meta="null" :stale="stale"
          :is-empty="shown?.state !== 'unavailable' && (shown?.rows.length ?? 0) === 0"
          :empty-title="shown?.queryEcho.text ? t('fbd.empty.search') : t('fbd.empty.list')" :empty-detail="t('fbd.empty.listDetail')" @retry="list.retry">
          <StateNotice v-if="shown?.state === 'unavailable'" kind="unavailable" :title="t('state.unavailable.title')" />
          <el-table v-else class="fb-table fbd-table" :data="shown?.rows ?? []" row-key="key" size="small" border max-height="var(--yfn-table-max-h)">
            <el-table-column :label="t('fbd.col.product')" min-width="232" :fixed="fixed ? 'left' : false">
              <template #default="{ row }">
                <div class="fbd-prod">
                  <span class="fb-clip fbd-prod__name" :title="row.productName ?? undefined">
                    <template v-if="row.productName">{{ row.productName }}</template><ValueText v-else state="null" />
                  </span>
                  <details class="fbd-prod__keys">
                    <summary><IdText :value="row.identity.sku" label="SKU" prefix="SKU" :max="18" :copyable="false" /> <span>{{ t('fba.inspector.identifiers') }}</span></summary>
                    <span class="fbd-prod__ids">
                      <IdText :value="row.identity.sku" label="SKU" prefix="SKU" :max="18" icon-copy />
                      <IdText :value="row.identity.msku" label="MSKU" prefix="MSKU" :max="18" icon-copy />
                      <IdText :value="row.identity.asin" label="ASIN" prefix="ASIN" :max="12" icon-copy />
                      <IdText :value="row.identity.fnsku" label="FNSKU" prefix="FNSKU" :max="14" icon-copy />
                      <IdText v-if="row.identity.sourceMsku && row.identity.sourceMsku !== row.identity.msku" :value="row.identity.sourceMsku" :label="t('fbd.id.sourceMsku')" :prefix="t('fbd.id.sourceMskuShort')" :max="18" icon-copy />
                    </span>
                  </details>
                </div>
              </template>
            </el-table-column>
            <el-table-column :label="`${t('fbd.col.countries')} · ${t(`fbd.col.${measure}`)}`" align="center" label-class-name="fbd-band-country">
              <el-table-column v-for="code in countryCols" :key="code ?? '∅'" :label="countryLabel(code)" :min-width="code === null ? 108 : 88" align="right">
                <template #header><span :title="t('fbd.country.storageHint')">{{ countryLabel(code) }}</span></template>
                <template #default="{ row }"><FbaCountryBalanceCell :entry="countryEntry(row, code)" :measure="measure" /></template>
              </el-table-column>
            </el-table-column>
            <el-table-column :label="t('fbw.pool.allCountries')" align="center">
              <el-table-column v-for="key in measures" :key="key" :label="t(`fbd.col.${key}`)" :width="key === 'other' ? 128 : 96" align="right">
                <template #default="{ row }"><QuantityCell :value="row[key]" />
                  <span v-if="key === 'total' && row.hasMissingQuantities" class="fb-f__why" tabindex="0" role="note" :title="t('fbd.missing.product')">
                    <span aria-hidden="true">!</span><span class="yfn-sr-only">{{ t('fbd.missing.product') }}</span>
                  </span>
                </template>
              </el-table-column>
            </el-table-column>
            <el-table-column :label="t('table.actions')" width="64" :fixed="fixed ? 'right' : false">
              <template #default="{ row }"><el-button link size="small" :disabled="versionConflict" @click="inspect(row)">{{ t('common.inspect') }}</el-button></template>
            </el-table-column>
          </el-table>
        </DataState>
        <div v-if="shown && list.phase.value === 'success' && shown.state !== 'unavailable'" class="fb-foot">
          <TablePager :page="shown.queryEcho.page" :page-size="url.pageSize" :count="shown.totalRows" :rows-on-page="shown.rows.length" :page-sizes="FBD_PAGE_SIZES"
            :disabled="versionConflict" :count-text="t('fbd.pager.count', { count: shown.totalRows })" @update:page="setPage" @update:page-size="setPageSize" />
        </div>
      </template>
    </section>

    <FbdDetailDrawer
      :open="drawerOpen"
      :row-key="rowKey"
      :row="detailRow"
      :detail="detail.data.value"
      :phase="detail.phase.value"
      :error="detail.error.value"
      :waiting-for-list="drawerOpen && detailQuery === null"
      @close="closeDetail"
      @retry="detail.retry"
      @refresh-list="reloadFromPageOne"
    />
  </div>
</template>
