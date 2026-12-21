<script setup lang="ts">
// Classified view: ad-type sections (SP, SD, SB). SP is split into six targeting categories, each campaign classified
// exactly ONCE by the server. Category rows load lazily and page independently; shares are of the WHOLE filtered scope.
// SD / SB that have no connected data are shown honestly as such, never as zeros.
import { computed, onScopeDispose, ref, watch } from 'vue'
import { fetchCategoryCampaigns } from '../../../api/advertising'
import { fetchSections } from '../../../api/adsWorkflow'
import ConversionNote from '../../../components/value/ConversionNote.vue'
import { createCategoryLoader, type KeyedLoad } from './categoryLoads'
import DataState from '../../../components/state/DataState.vue'
import { useRequest } from '../../../composables/useRequest'
import { t, type MessageKey } from '../../../i18n'
import type {
  AdsCampaignListRequest,
  AdsCategoryCampaignsRequest,
  AdsScope,
  CampaignListResponse,
  CampaignRow,
  CampaignSortField,
  TargetingCategory,
} from '../../../types/advertising'
import type { AdTypeSection } from '../../../types/adsWorkflow'
import type { SortSpec } from '../../../types/common'
import { isResultStale } from '../../../utils/stale'
import CampaignRowCells from './CampaignRowCells.vue'
import LedgerHead from './LedgerHead.vue'
import TotalCells from './TotalCells.vue'
import { campaignRowKey, LEDGER_COLUMN_COUNT } from './ledgerColumns'

const props = withDefaults(
  defineProps<{
    scope: AdsScope
    sort: SortSpec<CampaignSortField> | null
    pageSize: number
    compare: boolean
    startDate: string
    endDate: string
    /** Changes whenever filters / sort / page size / comparison change: every category pager returns to page 1. */
    resetKey: string
    /** Re-query counter (Apply on an unchanged query). */
    revision: number
    selectedKey?: string | null
  }>(),
  { selectedKey: null },
)
const emit = defineEmits<{ sort: [value: SortSpec<string>]; select: [row: CampaignRow | null] }>()

const sections = useRequest(fetchSections)
// Compare the serialized scope (a string), not a freshly built array: the parent rebuilds the scope object on every sort /
// page-size change, which previously re-sent an identical sections GET.
watch(
  [() => JSON.stringify(props.scope), () => props.revision],
  () => void sections.run(props.scope),
  { immediate: true },
)
const sectionsStale = computed(() => isResultStale(sections.phase.value, sections.dataParams.value, props.scope))
const item = computed(() => sections.data.value?.item ?? null)

const ORDER = ['SP', 'SD', 'SB'] as const
const ordered = computed<AdTypeSection[]>(() =>
  ORDER.map(
    (adType) =>
      item.value?.sections.find((section) => section.adType === adType) ?? {
        adType,
        status: 'notConnected' as const,
        reason: t('ads.section.notReported'),
        campaignCount: null,
        totals: [],
        share: null,
        categories: [],
      },
  ),
)

// ---- lazy category lists (independent paging) ----
// In-flight identical requests are reused (another category toggle no longer aborts/restarts them); a successful result is
// reused on collapse/reopen of the same scope. Changed scope/sort/size/comparison (resetKey), page, retry or revision
// produce a new key and abort only the superseded request. Nothing is cached beyond this mounted view.
const open = ref<TargetingCategory[]>([])
const pages = ref<Partial<Record<TargetingCategory, number>>>({})
const versions = ref<Partial<Record<TargetingCategory, number>>>({})
const loader = createCategoryLoader<TargetingCategory, AdsCategoryCampaignsRequest, CampaignListResponse>(fetchCategoryCampaigns)

function listRequest(category: TargetingCategory): AdsCategoryCampaignsRequest {
  const base: AdsCampaignListRequest = { ...props.scope, adType: 'SP', sort: props.sort, page: pages.value[category] ?? 1, pageSize: props.pageSize }
  return { ...base, category }
}
const requestKey = (category: TargetingCategory): string => JSON.stringify(listRequest(category)) + `#${versions.value[category] ?? 0}#${props.revision}`

watch(
  () => props.resetKey,
  () => {
    pages.value = {}
    loader.reset()
  },
)

const wanted = computed(() => open.value.map((category) => ({ category, key: requestKey(category), request: listRequest(category) })))
watch(wanted, (list) => loader.sync(list), { immediate: true })
onScopeDispose(() => loader.reset())

function loadOf(category: TargetingCategory): KeyedLoad<CampaignListResponse> | null {
  return loader.loadOf(category, requestKey(category))
}
function toggle(category: TargetingCategory): void {
  open.value = open.value.includes(category) ? open.value.filter((entry) => entry !== category) : [...open.value, category]
}
function go(category: TargetingCategory, delta: number): void {
  pages.value = { ...pages.value, [category]: Math.max(1, (pages.value[category] ?? 1) + delta) }
}
function retry(category: TargetingCategory): void {
  versions.value = { ...versions.value, [category]: (versions.value[category] ?? 0) + 1 }
}
function pageCount(count: number | null): number | null {
  return count === null ? null : Math.max(1, Math.ceil(count / props.pageSize))
}
const categoryLabel = (category: string): string => t(`category.${category}` as MessageKey)
const sectionMessage = (section: AdTypeSection): string =>
  section.status === 'excluded' ? (section.reason ?? t('ads.section.excluded')) : (section.reason ?? t('ads.section.notConnected'))

function isInnerControl(target: EventTarget | null, currentTarget: EventTarget | null): boolean {
  if (!(target instanceof Element) || target === currentTarget) return false
  const interactive = target.closest('a, button, input, select, textarea, [role="button"]')
  return interactive !== null && interactive !== currentTarget
}
function onRowClick(row: CampaignRow, event: MouseEvent): void {
  if (isInnerControl(event.target, event.currentTarget)) return
  emit('select', props.selectedKey === campaignRowKey(row) ? null : row)
}
function onRowKeydown(row: CampaignRow, event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  if (isInnerControl(event.target, event.currentTarget)) return
  event.preventDefault()
  emit('select', props.selectedKey === campaignRowKey(row) ? null : row)
}
</script>

<template>
  <p v-if="sections.data.value && scope.displayCurrency !== 'original'" class="ads-conv-line">
    <span class="ads-sub">{{ t('ads.view.classified') }}</span>
    <ConversionNote :conversion="sections.data.value.conversion" :requested="scope.displayCurrency" />
  </p>
  <DataState
    :phase="sections.phase.value"
    :error="sections.error.value"
    :has-data="sections.data.value !== null"
    :is-empty="sections.data.value !== null && item === null"
    :empty-title="t('campaigns.empty')"
    :meta="sections.data.value"
    :stale="sectionsStale"
    :skeleton-rows="6"
    @retry="sections.retry"
  >
    <div class="ads-scroll" tabindex="0" :aria-label="t('ads.ledger.region')">
      <table class="ads-table">
        <LedgerHead :sort="sort" @sort="emit('sort', $event)" />
        <template v-for="section in ordered" :key="section.adType">
          <tbody>
            <template v-if="section.status === 'connected'">
              <tr v-for="(line, index) in section.totals.length > 0 ? section.totals : [null]" :key="line?.currency ?? `s${index}`" class="ads-group-head cv__section">
                <td class="ads-num ads-pin"><span class="ads-chip ads-chip--on">{{ section.adType }}</span></td>
                <td class="ads-pin-2">
                  <strong>{{ section.adType }}</strong>
                  <span class="ads-sub">
                    {{ t('ads.total.campaigns', { count: section.campaignCount ?? '?' }) }}<template v-if="line?.currency"> · {{ line.currency }}</template>
                  </span>
                </td>
                <td /><td />
                <TotalCells :line="line" :share="index === 0 ? section.share : null" :compare="compare" />
              </tr>
            </template>
            <tr v-else class="ads-group-head cv__section cv__section--off">
              <td class="ads-num ads-pin"><span class="ads-chip">{{ section.adType }}</span></td>
              <td :colspan="LEDGER_COLUMN_COUNT - 1" class="ads-pin-2">
                <span class="ads-chip ads-chip--info">{{ section.status === 'excluded' ? t('ads.section.excludedShort') : t('ads.section.notConnectedShort') }}</span>
                {{ sectionMessage(section) }}
              </td>
            </tr>
          </tbody>
          <template v-if="section.status === 'connected' && section.adType === 'SP'">
            <tbody v-for="cat in section.categories" :key="cat.category">
              <tr v-for="(line, index) in cat.totals.length > 0 ? cat.totals : [null]" :key="line?.currency ?? `c${index}`" class="ads-group-head cv__cat">
                <td class="ads-num ads-pin" />
                <td class="ads-pin-2">
                  <button
                    v-if="index === 0"
                    type="button"
                    class="ads-link-btn cv__toggle"
                    :aria-expanded="open.includes(cat.category)"
                    :disabled="(cat.campaignCount ?? 0) === 0"
                    @click="toggle(cat.category)"
                  >
                    <span aria-hidden="true">{{ open.includes(cat.category) ? '▾' : '▸' }}</span>
                    {{ categoryLabel(cat.category) }}
                    <span class="ads-chip">{{ cat.campaignCount ?? '?' }}</span>
                  </button>
                  <span v-if="line?.currency" class="ads-sub">{{ line.currency }}</span>
                </td>
                <td /><td />
                <TotalCells :line="line" :share="index === 0 ? cat.share : null" :compare="compare" />
              </tr>
              <template v-if="open.includes(cat.category) && (cat.campaignCount ?? 0) > 0">
                <tr v-if="!loadOf(cat.category)">
                  <td :colspan="LEDGER_COLUMN_COUNT" class="ads-empty" role="status">
                    <span class="ads-skel-bar" aria-hidden="true" />
                    <span class="yfn-sr-only">{{ t('state.loading') }}</span>
                  </td>
                </tr>
                <tr v-else-if="loadOf(cat.category)?.error">
                  <td :colspan="LEDGER_COLUMN_COUNT" class="ads-empty" role="alert">
                    {{ loadOf(cat.category)?.error?.reason ?? loadOf(cat.category)?.error?.message }}
                    <el-button size="small" @click="retry(cat.category)">{{ t('state.retry') }}</el-button>
                  </td>
                </tr>
                <template v-else-if="loadOf(cat.category)?.data">
                  <tr v-if="scope.displayCurrency !== 'original'">
                    <td :colspan="LEDGER_COLUMN_COUNT" class="ads-conv-line"><ConversionNote :conversion="loadOf(cat.category)!.data!.conversion" :requested="scope.displayCurrency" /></td>
                  </tr>
                  <tr v-if="loadOf(cat.category)!.data!.rows.length === 0"><td :colspan="LEDGER_COLUMN_COUNT" class="ads-empty">{{ t('campaigns.empty') }}</td></tr>
                  <tr
                    v-for="(row, index) in loadOf(cat.category)!.data!.rows"
                    :key="campaignRowKey(row)"
                    tabindex="0"
                    class="ads-row-pick"
                    :data-campaign-key="campaignRowKey(row)"
                    :aria-selected="selectedKey === campaignRowKey(row)"
                    :class="{ 'is-scope': selectedKey === campaignRowKey(row) }"
                    @click="onRowClick(row, $event)"
                    @keydown="onRowKeydown(row, $event)"
                  >
                    <CampaignRowCells
                      :row="row"
                      :number="((pages[cat.category] ?? 1) - 1) * pageSize + index + 1"
                      :compare="compare"
                      :start-date="startDate"
                      :end-date="endDate"
                      :show-market="true"
                    />
                  </tr>
                  <tr>
                    <td :colspan="LEDGER_COLUMN_COUNT" class="cv__pagerow">
                      <span class="cv__pager">
                        <el-button size="small" :disabled="(pages[cat.category] ?? 1) <= 1" @click="go(cat.category, -1)">{{ t('pager.prev') }}</el-button>
                        <span class="yfn-num">
                          {{ t('pager.page', { page: pages[cat.category] ?? 1 }) }}<template v-if="pageCount(loadOf(cat.category)!.data!.count) !== null"> / {{ pageCount(loadOf(cat.category)!.data!.count) }}</template>
                        </span>
                        <el-button
                          size="small"
                          :disabled="pageCount(loadOf(cat.category)!.data!.count) !== null ? (pages[cat.category] ?? 1) >= (pageCount(loadOf(cat.category)!.data!.count) ?? 1) : loadOf(cat.category)!.data!.rows.length < pageSize"
                          @click="go(cat.category, 1)"
                        >{{ t('pager.next') }}</el-button>
                      </span>
                    </td>
                  </tr>
                </template>
              </template>
            </tbody>
          </template>
        </template>
        <tfoot v-if="item">
          <tr v-for="(line, index) in item.overall.totals.length > 0 ? item.overall.totals : [null]" :key="line?.currency ?? `t${index}`">
            <th scope="row" class="ads-pin">{{ t('ads.total.short') }}</th>
            <td class="ads-pin-2">
              <strong>{{ t('ads.total.title') }}</strong>
              <span class="ads-sub">{{ t('ads.total.campaigns', { count: item.overall.campaignCount ?? '?' }) }}<template v-if="line?.currency"> · {{ line.currency }}</template></span>
            </td>
            <td /><td />
            <TotalCells :line="line" :compare="compare" :base="item.overall.totals.length === 1" />
          </tr>
        </tfoot>
      </table>
    </div>
  </DataState>
</template>

<style scoped>
/* Section / category row tints live in ads.css (unscoped): their metric cells come from the multi-root TotalCells. */
.cv__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
  border-radius: var(--yfn-radius-sm);
  font-weight: var(--yfn-fw-semibold);
}

.cv__toggle:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.cv__pager {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
}
</style>