<script setup lang="ts">
// Campaign filter bar (advertising-specific, replaces the generic stacked QueryBar + labelled-above fields).
// Layout: one dense wrapping field grid with the label ABOVE each control (precision filter panel):
//   shop, site, ad type, date range + presets, currency, campaign name (grows), portfolio, ASIN, SKU, state,
//   then the apply/reset actions
// Controls keep their natural widths and wrap only when the viewport really cannot hold them; nothing is hidden behind
// a "more filters" toggle. Behaviour is the QueryBar contract: draft/apply/discard/reset, validation list, Ctrl/Cmd+Enter.
import { computed, useId } from 'vue'
import CurrencySelect from '../../../components/form/CurrencySelect.vue'
import OptionSelect from '../../../components/form/OptionSelect.vue'
import ShopGroupSelect from '../../../components/form/ShopGroupSelect.vue'
import { scopedSiteSet, sitesAfterShopChange } from '../../../components/form/shopScope'
import type { QueryIssue } from '../../../composables/useQueryState'
import { t } from '../../../i18n'
import type { AdTypeFilter, AdsOptions } from '../../../types/advertising'
import { businessToday } from '../adsDates'
import type { CampaignsUrlState } from '../campaignCodec'
import AdsDateRange from './AdsDateRange.vue'

const props = defineProps<{
  draft: CampaignsUrlState
  options: AdsOptions | null
  optionsLoading: boolean
  optionsFailed: boolean
  dirty: boolean
  issues: QueryIssue[]
  loading?: boolean
}>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()

const uid = useId()
const id = (name: string): string => `${uid}-${name}`
const today = computed(() => businessToday(props.options?.businessToday))
const TYPES: readonly AdTypeFilter[] = ['all', 'SP', 'SB', 'SD']
const blocked = computed(() => props.issues.length > 0)
const applyLabel = computed(() => (props.dirty ? t('query.apply') : t('query.rerun')))

function availability(type: AdTypeFilter): { disabled: boolean; reason: string | null } {
  if (type === 'all') return { disabled: false, reason: null }
  const entry = props.options?.adTypes?.find((candidate) => candidate.adType === type)
  // When the server did not report availability it is not assumed: the type stays selectable.
  if (!entry || entry.available) return { disabled: false, reason: null }
  return { disabled: true, reason: entry.unavailableReason ?? t('ads.adType.notConnected') }
}
/** Exact nonempty server reason of an option set (shop / site / portfolio); shown as an inline warning marker. */
function reasonOf(set: { unavailableReason: string | null } | null | undefined): string | null {
  const reason = set?.unavailableReason
  return reason != null && reason.trim() !== '' ? reason : null
}
/** Sites narrowed to the chosen shops' existing sites; a user shop change clears site values of other shops. */
const siteSet = computed(() => scopedSiteSet(props.options?.sites, props.draft.shopIds, props.draft.siteIds))
function onShops(ids: string[]): void {
  props.draft.shopIds = ids
  props.draft.siteIds = sitesAfterShopChange(ids, props.draft.siteIds)
}
function onRange(value: { start: string; end: string }): void {
  props.draft.startDate = value.start
  props.draft.endDate = value.end
}
function onApply(): void {
  if (!blocked.value) emit('apply')
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    onApply()
  }
}
</script>

<template>
  <div class="afb" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="afb__row">
      <div class="af">
        <span class="af__lrow">
          <label class="af__l" :for="id('shop')">{{ t('filter.shop') }}</label>
          <el-tooltip v-if="reasonOf(options?.shops)" :content="reasonOf(options?.shops)!" placement="bottom"><span :id="id('shop-reason')" class="af__why" tabindex="0" role="note"><span aria-hidden="true">!</span><span class="yfn-sr-only">{{ reasonOf(options?.shops) }}</span></span></el-tooltip>
        </span>
        <ShopGroupSelect :id="id('shop')" :model-value="draft.shopIds" class="af__sel" :aria-describedby="reasonOf(options?.shops) ? id('shop-reason') : undefined" :option-set="options?.shops ?? null" :loading="optionsLoading" :failed="optionsFailed" @update:model-value="onShops" />
      </div>
      <div class="af">
        <span class="af__lrow">
          <label class="af__l" :for="id('site')">{{ t('filter.site') }}</label>
          <el-tooltip v-if="reasonOf(options?.sites)" :content="reasonOf(options?.sites)!" placement="bottom"><span :id="id('site-reason')" class="af__why" tabindex="0" role="note"><span aria-hidden="true">!</span><span class="yfn-sr-only">{{ reasonOf(options?.sites) }}</span></span></el-tooltip>
        </span>
        <OptionSelect :id="id('site')" v-model="draft.siteIds" class="af__sel af__sel--sm" :aria-describedby="reasonOf(options?.sites) ? id('site-reason') : undefined" :option-set="siteSet" :loading="optionsLoading" :failed="optionsFailed" />
      </div>
      <div class="af" role="group" :aria-labelledby="id('type')">
        <span :id="id('type')" class="af__l">{{ t('filter.adType') }}</span>
        <el-radio-group v-model="draft.adType">
          <el-radio-button v-for="type in TYPES" :key="type" :value="type" :disabled="availability(type).disabled" :title="availability(type).reason ?? undefined">
            {{ type === 'all' ? t('filter.all') : type }}
          </el-radio-button>
        </el-radio-group>
      </div>
      <div class="af" role="group" :aria-labelledby="id('date')">
        <span :id="id('date')" class="af__l">{{ t('filter.dateRange') }}</span>
        <AdsDateRange :start="draft.startDate" :end="draft.endDate" :today="today" hide-issue @update:range="onRange" />
      </div>
      <div class="af">
        <label class="af__l" :for="id('cur')">{{ t('sales.currency') }}</label>
        <CurrencySelect :id="id('cur')" v-model="draft.displayCurrency" bare :capability="options?.conversion ?? null" :loading="optionsLoading" />
      </div>

      <div class="af af--grow">
        <label class="af__l" :for="id('name')">{{ t('filter.campaignText') }}</label>
        <el-input :id="id('name')" v-model="draft.campaignText" clearable maxlength="200" :placeholder="t('filter.campaignTextPlaceholder')" />
      </div>
      <div class="af">
        <span class="af__lrow">
          <label class="af__l" :for="id('portfolio')">{{ t('filter.portfolio') }}</label>
          <el-tooltip v-if="reasonOf(options?.portfolios)" :content="reasonOf(options?.portfolios)!" placement="bottom"><span :id="id('portfolio-reason')" class="af__why" tabindex="0" role="note"><span aria-hidden="true">!</span><span class="yfn-sr-only">{{ reasonOf(options?.portfolios) }}</span></span></el-tooltip>
        </span>
        <OptionSelect :id="id('portfolio')" v-model="draft.portfolioIds" class="af__sel" :aria-describedby="reasonOf(options?.portfolios) ? id('portfolio-reason') : undefined" :option-set="options?.portfolios ?? null" :loading="optionsLoading" :failed="optionsFailed" />
      </div>
      <div class="af">
        <label class="af__l" :for="id('asin')">{{ t('ads.filter.asin') }}</label>
        <el-input :id="id('asin')" v-model="draft.asinText" class="af__txt" clearable maxlength="200" :placeholder="t('ads.filter.asinPlaceholder')" />
      </div>
      <div class="af">
        <label class="af__l" :for="id('sku')">{{ t('ads.filter.sku') }}</label>
        <el-input :id="id('sku')" v-model="draft.skuText" class="af__txt" clearable maxlength="200" :placeholder="t('ads.filter.skuPlaceholder')" />
      </div>
      <div class="af">
        <label class="af__l" :for="id('state')">{{ t('filter.campaignState') }}</label>
        <el-select :id="id('state')" v-model="draft.campaignState" class="af__state">
          <el-option value="enabled" :label="t('status.enabled')" />
          <el-option value="paused" :label="t('status.paused')" />
          <el-option value="archived" :label="t('status.archived')" />
          <el-option value="all" :label="t('ads.filter.allStates')" />
        </el-select>
      </div>
      <div class="afb__actions">
        <span v-if="dirty" class="afb__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ applyLabel }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length > 0" class="afb__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>

<style scoped>
.afb {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2) var(--yfn-space-3);
  background: var(--yfn-surface-deck);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
}

/* Label ABOVE each control (precision filter panel). base.css gives .afb .afb__row .af an inline layout; the doubled
   selectors here are more specific so the stacked field always wins. */
div.afb > div.afb__row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px 12px;
  min-width: 0;
}

div.afb > div.afb__row > div.af {
  display: inline-flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  min-width: 0;
}

div.afb > div.afb__row > div.af > .af__l,
.af__lrow > .af__l {
  flex: none;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 16px;
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.af__lrow {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 16px;
}

div.afb > div.afb__row > div.af--grow {
  flex: 0 1 220px;
}

.af--grow .el-input {
  min-width: 140px;
}

.af__why {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 14px;
  height: 14px;
  border: 1px solid var(--yfn-warning-600);
  border-radius: 50%;
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: 10px;
  font-weight: var(--yfn-fw-bold);
  line-height: 1;
  cursor: help;
}

.af__why:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.afb :deep(.af__sel) {
  width: 148px;
}

.afb :deep(.af__sel--sm) {
  width: 116px;
}

.afb :deep(.af__txt) {
  width: 120px;
}

.afb :deep(.af__state) {
  width: 108px;
}

.afb__actions {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
  margin-left: auto;
  padding-left: 12px;
  border-left: 1px solid var(--yfn-border-subtle);
}

.afb__dirty {
  padding: 0 6px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 18px;
  color: var(--yfn-warning-600);
  white-space: nowrap;
}

.afb__issues {
  margin: 0;
  padding: 0 0 0 var(--yfn-space-5);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

@media (max-width: 759px) {
  div.afb > div.afb__row > div.af {
    flex: 1 1 100%;
  }

  .afb :deep(.af__sel),
  .afb :deep(.af__txt),
  .afb :deep(.af__state) {
    flex: 1 1 auto;
    width: auto;
  }

  .afb__actions {
    flex: 1 1 100%;
    justify-content: flex-end;
    padding-left: 0;
    border-left: 0;
  }
}
</style>
