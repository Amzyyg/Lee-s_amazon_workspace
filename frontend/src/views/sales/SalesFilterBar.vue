<script setup lang="ts">
// Sales filter bar: a dense field grid with the label ABOVE each control (enterprise filter panel), actions pinned right.
//   date (narrow preset + range + include today), shop, site, owner, category,
//   ASIN|SKU choice + ONE narrow input + a "..." popup for several values (one per line), currency, compare | actions
// Same contract as QueryBar: draft/apply/discard/reset, validation list, Ctrl/Cmd+Enter. Option "unavailable" reasons are shown
// as an inline focusable marker (tooltip + screen-reader text). Several terms keep the OR semantics, limits and parsing.
import { computed, nextTick, ref, useId, watch } from 'vue'
import DateRangeField from '../../components/date/DateRangeField.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import type { QueryIssue } from '../../composables/useQueryState'
import CurrencySelect from '../../components/form/CurrencySelect.vue'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { SalesOptions, SalesQuery } from '../../types/sales'
import ShopGroupSelect from '../../components/form/ShopGroupSelect.vue'
import { scopedSiteSet, sitesAfterShopChange } from '../../components/form/shopScope'
import { MAX_TERMS, parseTerms } from './salesCodec'
import SalesCategorySelect from './SalesCategorySelect.vue'

const props = defineProps<{
  draft: SalesQuery
  options: SalesOptions | null
  optionsLoading: boolean
  optionsFailed: boolean
  dirty: boolean
  issues: QueryIssue[]
  loading?: boolean
}>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()

const uid = useId()
const id = (name: string): string => `${uid}-${name}`
const blocked = computed(() => props.issues.length > 0)
const categorySet = computed(() => props.options?.categories ?? null)

type ListField = 'siteIds' | 'shopIds' | 'ownerIds' | 'categoryIds'
interface Selector {
  key: string
  field: ListField
  label: string
  set: OptionSet | null
  reason: string | null
}

function reasonOf(set: { state: string; unavailableReason: string | null } | null | undefined, fallback: string | null): string | null {
  if (set == null || set.state !== 'unavailable') return null
  const reason = set.unavailableReason
  return reason != null && reason.trim() !== '' ? reason : fallback
}

// Shop first: choosing shops (grouped by published label) narrows the site choices to those shops' existing sites.
const selectors = computed<Selector[]>(() => {
  const o = props.options
  return [
    { key: 'shop', field: 'shopIds', label: t('filter.shop'), set: o?.shops ?? null, reason: reasonOf(o?.shops, null) },
    { key: 'site', field: 'siteIds', label: t('filter.site'), set: scopedSiteSet(o?.sites, props.draft.shopIds, props.draft.siteIds), reason: reasonOf(o?.sites, null) },
    { key: 'owner', field: 'ownerIds', label: t('filter.owner'), set: o?.owners ?? null, reason: reasonOf(o?.owners, null) },
    {
      key: 'category',
      field: 'categoryIds',
      label: t('filter.category'),
      // Rendered by SalesCategorySelect from `categorySet` (hierarchy-aware); only the unavailable reason is read here.
      set: null,
      reason: reasonOf(o?.categories, t('sales.categoryUnavailable')),
    },
  ]
})
/** User shop change: set the expanded ids and clear site values that belong to another shop (never on load/URL). */
function onShops(ids: string[]): void {
  props.draft.shopIds = ids
  props.draft.siteIds = sitesAfterShopChange(ids, props.draft.siteIds)
}

// ---- ASIN | SKU terms: one narrow input + a multiline popup over the same draft list ----
const termsOpen = ref(false)
const popupText = ref(props.draft.asinSkuTerms.join('\n'))
const inlineText = ref(props.draft.asinSkuTerms.join(', '))
const popupInput = ref<{ focus: () => void } | null>(null)
const moreButton = ref<HTMLButtonElement | null>(null)

// Local text keeps blank lines / trailing separators while typing; the draft gets the parsed terms.
watch(
  () => props.draft.asinSkuTerms.join('\n'),
  (joined) => {
    if (parseTerms(popupText.value).join('\n') !== joined) popupText.value = joined
    if (parseTerms(inlineText.value).join('\n') !== joined) inlineText.value = props.draft.asinSkuTerms.join(', ')
  },
)
function onInline(value: string): void {
  inlineText.value = value
  props.draft.asinSkuTerms = parseTerms(value)
}
function onPopup(value: string): void {
  popupText.value = value
  props.draft.asinSkuTerms = parseTerms(value)
}
function clearTerms(): void {
  popupText.value = ''
  inlineText.value = ''
  props.draft.asinSkuTerms = []
  popupInput.value?.focus()
}
function closePopup(): void {
  termsOpen.value = false
  void nextTick(() => moreButton.value?.focus())
}
function focusPopup(): void {
  popupInput.value?.focus()
}
const termCount = computed(() => props.draft.asinSkuTerms.length)
const fieldLabel = computed(() => (props.draft.termField === 'sku' ? t('listing.sku') : t('listing.asin')))
const termHint = computed(() => t('sales.termsHint', { max: MAX_TERMS, count: termCount.value }))

function onApply(): void {
  if (!blocked.value) emit('apply')
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    onApply()
  }
}
function onPopupKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation()
    closePopup()
    return
  }
  onKeydown(event)
}
</script>

<template>
  <div class="sfb sfb--grid" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="sfb__row">
      <div class="sf sf--date" role="group" :aria-labelledby="id('date')">
        <span :id="id('date')" class="sf__l">{{ t('filter.dateRange') }}</span>
        <DateRangeField
          v-model:preset="draft.preset"
          v-model:start="draft.startDate"
          v-model:end="draft.endDate"
          v-model:include-today="draft.includeToday"
          compact
          show-today
        />
      </div>
      <div v-for="selector in selectors" :key="selector.key" class="sf">
        <span class="sf__lrow">
          <label class="sf__l" :for="id(selector.key)">{{ selector.label }}</label>
          <el-tooltip v-if="selector.reason" :content="selector.reason" placement="bottom">
            <span :id="id(`${selector.key}-reason`)" class="sf__why" tabindex="0" role="note"><span aria-hidden="true">!</span><span class="yfn-sr-only">{{ selector.reason }}</span></span>
          </el-tooltip>
        </span>
        <ShopGroupSelect
          v-if="selector.key === 'shop'"
          :id="id(selector.key)"
          :model-value="draft.shopIds"
          class="sf__sel"
          :aria-describedby="selector.reason ? id(`${selector.key}-reason`) : undefined"
          :option-set="selector.set"
          :loading="optionsLoading"
          :failed="optionsFailed"
          @update:model-value="onShops"
        />
        <SalesCategorySelect
          v-else-if="selector.key === 'category'"
          :id="id(selector.key)"
          v-model="draft.categoryIds"
          class="sf__sel"
          :aria-describedby="selector.reason ? id(`${selector.key}-reason`) : undefined"
          :option-set="categorySet"
          :loading="optionsLoading"
          :failed="optionsFailed"
        />
        <OptionSelect
          v-else
          :id="id(selector.key)"
          v-model="draft[selector.field]"
          class="sf__sel"
          :aria-describedby="selector.reason ? id(`${selector.key}-reason`) : undefined"
          :option-set="selector.set"
          :loading="optionsLoading"
          :failed="optionsFailed"
        />
      </div>

      <div class="sf sf--terms" role="group" :aria-labelledby="id('terms-l')">
        <span :id="id('terms-l')" class="sf__l">{{ t('sales.terms') }}</span>
        <span class="sf__inline">
        <el-select v-model="draft.termField" class="sf__mode" :aria-label="t('sales.termField')">
          <el-option :label="t('listing.asin')" value="asin" />
          <el-option :label="t('listing.sku')" value="sku" />
        </el-select>
        <el-input
          :id="id('terms')"
          class="sf__term"
          :model-value="inlineText"
          clearable
          :aria-label="fieldLabel"
          :placeholder="t(draft.termField === 'sku' ? 'sales.termInput.sku' : 'sales.termInput.asin')"
          @update:model-value="onInline"
        >
          <template v-if="termCount > 1" #suffix>
            <span class="sfb__count" :class="{ 'is-over': termCount > MAX_TERMS }">{{ t('sales.termsMulti', { count: termCount }) }}</span>
          </template>
        </el-input>
        <el-popover v-model:visible="termsOpen" trigger="click" placement="bottom-start" :width="300" @after-enter="focusPopup">
          <template #reference>
            <button ref="moreButton" type="button" class="sf__more" :aria-label="t('sales.termsMore')" :title="t('sales.termsMore')" aria-haspopup="dialog" :aria-expanded="termsOpen">
              <span aria-hidden="true">&middot;&middot;&middot;</span>
            </button>
          </template>
          <div class="sf__pop" role="dialog" :aria-label="t('sales.termsPopupTitle', { field: fieldLabel })" @keydown="onPopupKeydown">
            <el-input
              ref="popupInput"
              :model-value="popupText"
              type="textarea"
              :rows="8"
              resize="vertical"
              :aria-label="t('sales.termsPopupTitle', { field: fieldLabel })"
              :placeholder="t('sales.termsPopupPlaceholder')"
              @update:model-value="onPopup"
            />
            <div class="sf__pop-foot">
              <span class="sfb__count" :class="{ 'is-over': termCount > MAX_TERMS }">{{ termCount }} / {{ MAX_TERMS }}</span>
              <span class="sf__pop-actions">
                <el-button size="small" text :disabled="termCount === 0 && popupText === ''" @click="clearTerms">{{ t('sales.termsClear') }}</el-button>
                <el-button size="small" type="primary" @click="closePopup">{{ t('ads.dock.close') }}</el-button>
              </span>
            </div>
            <div class="sf__pop-hint">{{ termHint }}</div>
          </div>
        </el-popover>
        </span>
      </div>

      <div class="sf">
        <label class="sf__l" :for="id('cur')">{{ t('sales.currency') }}</label>
        <CurrencySelect :id="id('cur')" v-model="draft.displayCurrency" bare :capability="options?.conversion ?? null" :loading="optionsLoading" />
      </div>

      <div class="sf sf--switch">
        <label class="sf__l" :for="id('cmp')">{{ t('sales.filter.compare') }}</label>
        <el-switch :id="id('cmp')" v-model="draft.comparisonEnabled" />
      </div>

      <div class="sfb__actions">
        <span v-if="dirty" class="sfb__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ t('sales.query') }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length > 0" class="sfb__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>
