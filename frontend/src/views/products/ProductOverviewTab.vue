<script setup lang="ts">
import { computed } from 'vue'
import type { ProductRequestFailure } from '../../api/products'
import { t } from '../../i18n'
import type { ProductOverviewResponse, ProductStatusFilter } from '../../types/products'
import { categoryDisplayName } from '../../utils/categoryLabel'
import {
  formatProductFailureMessage,
  formatRawMetric,
  formatSharePercent,
  isSelectableRootCategory,
  parseStrictNumber,
  type ProductsAsyncStatus,
} from './productsFormat'

const props = defineProps<{
  status: ProductsAsyncStatus
  data: ProductOverviewResponse | null
  error: ProductRequestFailure | null
}>()

const emit = defineEmits<{
  retry: []
  'jump-listings': [payload: { status?: ProductStatusFilter; categoryL1?: string }]
}>()

const CATEGORY_PALETTE = [
  'var(--yfn-chart-1)',
  'var(--yfn-chart-5)',
  'var(--yfn-chart-2)',
  'var(--yfn-chart-3)',
  'var(--yfn-chart-8)',
  'var(--yfn-chart-6)',
  'var(--yfn-chart-7)',
  'var(--yfn-chart-4)',
  'var(--yfn-gray-400)',
] as const

const DONUT_RADIUS = 44
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

const isLoading = computed(() => props.status === 'idle' || props.status === 'loading')
const isUnavailable = computed(() => props.status === 'error' && props.error?.kind === 'unavailable')
const errorMessage = computed(() => formatProductFailureMessage(props.error, 'products.error.overviewFailed'))

const asinTotalText = computed(() => formatRawMetric(props.data?.asinTotal))
const listingTotalText = computed(() => formatRawMetric(props.data?.listingTotal))
const onSaleTotalText = computed(() => formatRawMetric(props.data?.onSaleListingTotal))
const offSaleTotalText = computed(() => formatRawMetric(props.data?.offSaleListingTotal))
const fbaSellableText = computed(() => formatRawMetric(props.data?.fbaSellableTotal))
const sales30dText = computed(() => formatRawMetric(props.data?.sales30dTotal))
const totalSkuText = computed(() => formatRawMetric(props.data?.totalSkuCount))

const statusMappingAvailable = computed(() => props.data?.statusMappingAvailable ?? false)

// Owners without a name fall back to their bare numeric id; those rows mean nothing to the reader and are not shown.
const operatorsOnSale = computed(() => (props.data?.operatorsOnSale ?? []).filter((op) => !/^\d*$/.test(op.operatorName.trim())))

interface DonutSegment {
  key: string
  label: string
  color: string
  dashArray: string
  dashOffset: number
}

const donutSegments = computed<DonutSegment[]>(() => {
  const categories = props.data?.categoriesBySku ?? []
  if (categories.length === 0) return []

  let accumulatedLength = 0
  const segments: DonutSegment[] = []

  categories.forEach((cat, idx) => {
    const ratio = parseStrictNumber(cat.shareRatio)
    if (ratio === null || ratio <= 0) return
    const clampedRatio = Math.min(1, Math.max(0, ratio))
    const segLen = clampedRatio * DONUT_CIRCUMFERENCE
    segments.push({
      key: cat.key,
      label: cat.label,
      color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]!,
      dashArray: `${segLen} ${Math.max(0, DONUT_CIRCUMFERENCE - segLen)}`,
      dashOffset: -accumulatedLength,
    })
    accumulatedLength += segLen
  })

  return segments
})

function getCategoryBarWidth(shareRatio: string | null): string {
  const ratio = parseStrictNumber(shareRatio)
  if (ratio === null || ratio <= 0) return '0%'
  return `${Math.min(100, Math.max(1.5, ratio * 100)).toFixed(1)}%`
}

function handleCategoryClick(key: string): void {
  if (!isSelectableRootCategory(key)) return
  emit('jump-listings', { status: 'all', categoryL1: key })
}

function handleStatusJump(nextStatus: ProductStatusFilter): void {
  if (nextStatus !== 'all' && !statusMappingAvailable.value) return
  emit('jump-listings', { status: nextStatus })
}
</script>

<template>
  <div
    id="pd-tabpanel-overview"
    role="tabpanel"
    aria-labelledby="pd-tab-overview"
    class="pd-root pd-overview-tab"
  >
    <!-- Unavailable / Error Banner -->
    <section
      v-if="status === 'error'"
      class="pd-panel pd-banner"
      :class="isUnavailable ? 'pd-banner--unavailable' : 'pd-banner--error'"
      role="alert"
    >
      <div class="pd-banner-left">
        <span class="pd-badge" :class="isUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'">
          {{ isUnavailable ? t('products.badge.unavailable') : t('products.badge.error') }}
        </span>
        <span class="pd-banner-msg">{{ errorMessage }}</span>
      </div>
      <button type="button" class="pd-btn pd-btn--sm" @click="emit('retry')">
        {{ t('products.action.retryOverview') }}
      </button>
    </section>

    <!-- Explicit Empty Snapshot Notice (kept separate from unavailable/error) -->
    <section
      v-else-if="status === 'ok' && data && data.status === 'empty'"
      class="pd-panel pd-banner pd-banner--empty"
      role="status"
    >
      <div class="pd-banner-left">
        <span class="pd-badge pd-badge--slate">{{ t('products.badge.empty') }}</span>
        <span class="pd-notice-item">{{ t('products.overview.emptyNotice') }}</span>
        <span
          v-for="(warn, idx) in data.warnings"
          :key="idx"
          class="pd-notice-item"
        >
          <span class="pd-badge pd-badge--warn">{{ t('products.badge.notice') }}</span>
          <span>{{ warn }}</span>
        </span>
      </div>
    </section>

    <!-- Warnings Notice -->
    <section
      v-else-if="status === 'ok' && data && data.warnings.length > 0"
      class="pd-panel pd-banner pd-banner--notice"
    >
      <div class="pd-banner-left">
        <span
          v-for="(warn, idx) in data.warnings"
          :key="idx"
          class="pd-notice-item"
        >
          <span class="pd-badge pd-badge--warn">{{ t('products.badge.notice') }}</span>
          <span>{{ warn }}</span>
        </span>
      </div>
    </section>

    <!-- 4-Card Summary KPI Strip -->
    <section class="pd-kpi-strip" :aria-label="t('products.overview.kpiLabel')">
      <article class="pd-kpi-cell is-brand">
        <div class="pd-kpi-label">
          <span>{{ t('products.overview.asinTotal') }}</span>
          <span v-if="isLoading" class="pd-badge pd-badge--brand">{{ t('products.badge.loading') }}</span>
          <span v-else class="pd-unit-tag">{{ t('products.overview.unitDistinctAsin') }}</span>
        </div>
        <div class="pd-kpi-val-row">
          <span
            class="pd-kpi-val pd-mono"
            :class="{ 'is-empty': asinTotalText === '—' }"
            :title="data?.asinTotal ?? undefined"
          >
            {{ isLoading ? '…' : asinTotalText }}
          </span>
          <span v-if="status === 'ok' && data" class="pd-sub-pill" :title="data.listingTotal">
            <strong>{{ t('products.overview.listingTotalPill', { count: listingTotalText }) }}</strong>
          </span>
        </div>
      </article>

      <article class="pd-kpi-cell is-success">
        <div class="pd-kpi-label">
          <span>{{ t('products.overview.onSaleTotal') }}</span>
          <span v-if="isLoading" class="pd-badge pd-badge--brand">{{ t('products.badge.loading') }}</span>
          <span v-else-if="status === 'ok' && !statusMappingAvailable" class="pd-badge pd-badge--warn">
            {{ t('products.badge.statusUnverified') }}
          </span>
          <span v-else class="pd-unit-tag">{{ t('products.overview.unitListings') }}</span>
        </div>
        <div class="pd-kpi-val-row">
          <span
            class="pd-kpi-val pd-mono"
            :class="{ 'is-empty': onSaleTotalText === '—' }"
            :title="data?.onSaleListingTotal ?? undefined"
          >
            {{ isLoading ? '…' : onSaleTotalText }}
          </span>
        </div>
        <div class="pd-kpi-subline">
          <span v-if="status === 'ok' && !statusMappingAvailable">
            {{ t('products.overview.statusPendingSub') }}
          </span>
          <span v-else-if="status === 'ok'" :title="data?.offSaleListingTotal ?? undefined">
            {{ t('products.overview.offSaleSub', { count: offSaleTotalText }) }}
          </span>
          <span v-else>—</span>
        </div>
      </article>

      <article class="pd-kpi-cell is-info">
        <div class="pd-kpi-label">
          <span>{{ t('products.overview.fbaSellable') }}</span>
          <span v-if="isLoading" class="pd-badge pd-badge--brand">{{ t('products.badge.loading') }}</span>
          <span
            v-else-if="status === 'ok' && data && data.fbaSellableTotal === null"
            class="pd-badge pd-badge--warn"
          >
            {{ t('products.badge.missing') }}
          </span>
          <span v-else class="pd-unit-tag">{{ t('products.overview.unitUnits') }}</span>
        </div>
        <div class="pd-kpi-val-row">
          <span
            class="pd-kpi-val pd-mono"
            :class="{ 'is-empty': fbaSellableText === '—' }"
            :title="data?.fbaSellableTotal ?? undefined"
          >
            {{ isLoading ? '…' : fbaSellableText }}
          </span>
        </div>
      </article>

      <article class="pd-kpi-cell is-warn">
        <div class="pd-kpi-label">
          <span>{{ t('products.overview.sales30d') }}</span>
          <span v-if="isLoading" class="pd-badge pd-badge--brand">{{ t('products.badge.loading') }}</span>
          <span
            v-else-if="status === 'ok' && data && data.salesRange.missingDates.length > 0"
            class="pd-badge pd-badge--warn"
            :title="data.salesRange.missingDates.join(', ')"
          >
            {{ t('products.badge.missingDays', { count: data.salesRange.missingDates.length }) }}
          </span>
          <span v-else class="pd-unit-tag">{{ t('products.overview.unitUnits') }}</span>
        </div>
        <div class="pd-kpi-val-row">
          <span
            class="pd-kpi-val pd-mono"
            :class="{ 'is-empty': sales30dText === '—' }"
            :title="data?.sales30dTotal ?? undefined"
          >
            {{ isLoading ? '…' : sales30dText }}
          </span>
        </div>
        <div class="pd-kpi-subline pd-mono">
          <span v-if="status === 'ok' && data">
            {{ t('products.overview.salesRange', { start: data.salesRange.startDate, end: data.salesRange.endDate }) }}
          </span>
          <span v-else>{{ t('products.overview.salesWindow') }}</span>
        </div>
      </article>
    </section>

    <!-- Category Structure & Listing Distribution -->
    <section class="pd-panel" :aria-label="t('products.overview.structureTitle')">
      <div class="pd-panel-head">
        <div class="pd-panel-title">
          <span class="pd-panel-bar" />
          <span>{{ t('products.overview.structureTitle') }}</span>
        </div>
        <button
          type="button"
          class="pd-btn pd-btn--sm pd-btn--accent"
          @click="handleStatusJump('all')"
        >
          <span>{{ t('products.action.openListings') }}</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>

      <div class="pd-structure-grid">
        <!-- Left: Category SKU Structure -->
        <div class="pd-sub-card">
          <div class="pd-sub-head">
            <span class="pd-sub-title">{{ t('products.overview.categoryTitle') }}</span>
            <span class="pd-metric-tag pd-mono" :title="data?.totalSkuCount ?? undefined">
              {{ t('products.overview.totalSkuTag', { count: isLoading ? '…' : totalSkuText }) }}
            </span>
          </div>

          <div v-if="isLoading" class="pd-state-box" role="status">
            <div class="pd-skel" aria-hidden="true">
              <span class="pd-skel-bar" style="width: 72%" />
              <span class="pd-skel-bar" style="width: 92%" />
              <span class="pd-skel-bar" style="width: 64%" />
            </div>
            <span class="yfn-sr-only">{{ t('products.badge.loading') }}</span>
          </div>

          <div v-else-if="status === 'error'" class="pd-state-box">
            <span class="pd-badge" :class="isUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'">
              {{ isUnavailable ? t('products.badge.unavailable') : t('products.badge.error') }}
            </span>
            <p>{{ errorMessage }}</p>
          </div>

          <div v-else-if="!data || data.categoriesBySku.length === 0" class="pd-state-box">
            <span class="pd-badge pd-badge--slate">{{ t('products.badge.empty') }}</span>
            <p>{{ t('products.overview.categoryEmpty') }}</p>
          </div>

          <div v-else class="pd-cat-content">
            <div class="pd-donut-row">
              <div class="pd-donut-box" aria-hidden="true">
                <svg viewBox="0 0 120 120" class="pd-donut-svg">
                  <circle
                    cx="60"
                    cy="60"
                    :r="DONUT_RADIUS"
                    fill="none"
                    stroke="var(--yfn-chart-grid)"
                    stroke-width="14"
                  />
                  <circle
                    v-for="seg in donutSegments"
                    :key="seg.key"
                    cx="60"
                    cy="60"
                    :r="DONUT_RADIUS"
                    fill="none"
                    :stroke="seg.color"
                    stroke-width="14"
                    :stroke-dasharray="seg.dashArray"
                    :stroke-dashoffset="seg.dashOffset"
                    transform="rotate(-90 60 60)"
                  />
                </svg>
                <div class="pd-donut-center">
                  <span class="pd-donut-val pd-mono" :title="data.totalSkuCount">{{ totalSkuText }}</span>
                  <span class="pd-donut-sub">{{ t('products.overview.donutTotalSub') }}</span>
                </div>
              </div>
              <div class="pd-donut-meta pd-mono">
                {{ t('products.overview.categoryGroups', { count: data.categoriesBySku.length }) }}
              </div>
            </div>

            <div class="pd-cat-list">
              <component
                :is="isSelectableRootCategory(cat.key) ? 'button' : 'div'"
                v-for="(cat, idx) in data.categoriesBySku"
                :key="cat.key"
                :type="isSelectableRootCategory(cat.key) ? 'button' : undefined"
                class="pd-cat-row"
                :class="{ 'is-clickable': isSelectableRootCategory(cat.key) }"
                @click="handleCategoryClick(cat.key)"
              >
                <div class="pd-cat-top">
                  <div class="pd-cat-name-wrap">
                    <span
                      class="pd-cat-swatch"
                      :style="{ background: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length] }"
                    />
                    <span class="pd-cat-name" :title="cat.label" :aria-label="cat.label">{{ categoryDisplayName(cat.label) }}</span>
                  </div>
                  <div class="pd-cat-nums pd-mono">
                    <strong :title="cat.skuCount">{{ formatRawMetric(cat.skuCount) }}</strong>
                    <span class="pd-cat-pct" :title="cat.shareRatio ?? undefined">
                      ({{ formatSharePercent(cat.shareRatio) }})
                    </span>
                  </div>
                </div>
                <div class="pd-cat-track">
                  <div
                    class="pd-cat-fill"
                    :style="{
                      width: getCategoryBarWidth(cat.shareRatio),
                      background: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
                    }"
                  />
                </div>
              </component>
            </div>
          </div>
        </div>

        <!-- Right: Status, Operator & Site Distribution -->
        <div class="pd-sub-card">
          <div class="pd-sub-head">
            <span class="pd-sub-title">{{ t('products.overview.distributionTitle') }}</span>
            <span
              v-if="status === 'ok' && !statusMappingAvailable"
              class="pd-badge pd-badge--warn"
            >
              {{ t('products.badge.statusUnverified') }}
            </span>
          </div>

          <div class="pd-dist-grid">
            <!-- Sub-box A: Listing Status + Operator On-sale Counts -->
            <div class="pd-inner-box">
              <div class="pd-inner-title">
                <span class="pd-dot pd-dot--success" />
                <span>{{ t('products.overview.statusBoxTitle') }}</span>
              </div>

              <div class="pd-status-pair">
                <button
                  type="button"
                  class="pd-status-tile is-onsale"
                  :disabled="!statusMappingAvailable || isLoading"
                  @click="handleStatusJump('onsale')"
                >
                  <div class="pd-tile-head">
                    <span class="pd-tile-label">{{ t('products.overview.onSaleTile') }}</span>
                    <span v-if="status === 'ok' && !statusMappingAvailable" class="pd-tile-pending">
                      {{ t('products.overview.pendingShort') }}
                    </span>
                  </div>
                  <div
                    class="pd-tile-val pd-mono"
                    :class="{ 'pd-is-empty': onSaleTotalText === '—' }"
                    :title="data?.onSaleListingTotal ?? undefined"
                  >
                    {{ isLoading ? '…' : onSaleTotalText }}
                  </div>
                </button>

                <button
                  type="button"
                  class="pd-status-tile is-offsale"
                  :disabled="!statusMappingAvailable || isLoading"
                  @click="handleStatusJump('offsale')"
                >
                  <div class="pd-tile-head">
                    <span class="pd-tile-label">{{ t('products.overview.offSaleTile') }}</span>
                    <span v-if="status === 'ok' && !statusMappingAvailable" class="pd-tile-pending">
                      {{ t('products.overview.pendingShort') }}
                    </span>
                  </div>
                  <div
                    class="pd-tile-val pd-mono"
                    :class="{ 'pd-is-empty': offSaleTotalText === '—' }"
                    :title="data?.offSaleListingTotal ?? undefined"
                  >
                    {{ isLoading ? '…' : offSaleTotalText }}
                  </div>
                </button>
              </div>

              <div class="pd-operator-section">
                <div class="pd-inner-head">
                  <div class="pd-inner-title">
                    <span class="pd-dot pd-dot--brand" />
                    <span>{{ t('products.overview.operatorTitle') }}</span>
                  </div>
                  <span v-if="status === 'ok' && data" class="pd-count-meta pd-mono">
                    {{ t('products.overview.operatorCount', { count: operatorsOnSale.length }) }}
                  </span>
                </div>

                <div v-if="isLoading" class="pd-slot-state" role="status">
                  <div class="pd-skel" aria-hidden="true">
                    <span class="pd-skel-bar" style="width: 82%" />
                    <span class="pd-skel-bar" style="width: 66%" />
                  </div>
                  <span class="yfn-sr-only">{{ t('products.badge.loading') }}</span>
                </div>
                <div v-else-if="status === 'error'" class="pd-slot-state">
                  <span>{{ isUnavailable ? t('products.badge.unavailable') : t('products.badge.error') }}</span>
                </div>
                <div v-else-if="!data || operatorsOnSale.length === 0" class="pd-slot-state">
                  <span>{{ t('products.overview.operatorEmpty') }}</span>
                </div>
                <div v-else class="pd-metric-rows">
                  <div
                    v-for="op in operatorsOnSale"
                    :key="op.key"
                    class="pd-metric-row"
                  >
                    <span class="pd-row-label" :title="op.operatorName || op.key">
                      {{ op.operatorName || op.key }}
                    </span>
                    <strong
                      v-if="op.onSaleCount !== null"
                      class="pd-row-val pd-mono"
                      :title="op.onSaleCount"
                    >
                      {{ t('products.overview.countListings', { count: formatRawMetric(op.onSaleCount) }) }}
                    </strong>
                    <span v-else class="pd-row-unverified pd-mono">
                      {{ t('products.overview.unverifiedValue') }}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Sub-box B: Site On-sale Counts -->
            <div class="pd-inner-box">
              <div class="pd-inner-head">
                <div class="pd-inner-title">
                  <span class="pd-dot pd-dot--info" />
                  <span>{{ t('products.overview.siteTitle') }}</span>
                </div>
                <span v-if="status === 'ok' && data" class="pd-count-meta pd-mono">
                  {{ t('products.overview.siteCount', { count: data.sitesOnSale.length }) }}
                </span>
              </div>

              <div v-if="isLoading" class="pd-slot-state" role="status">
                <div class="pd-skel" aria-hidden="true">
                  <span class="pd-skel-bar" style="width: 78%" />
                  <span class="pd-skel-bar" style="width: 62%" />
                </div>
                <span class="yfn-sr-only">{{ t('products.badge.loading') }}</span>
              </div>
              <div v-else-if="status === 'error'" class="pd-slot-state">
                <span>{{ isUnavailable ? t('products.badge.unavailable') : t('products.badge.error') }}</span>
              </div>
              <div v-else-if="!data || data.sitesOnSale.length === 0" class="pd-slot-state">
                <span>{{ t('products.overview.siteEmpty') }}</span>
              </div>
              <div v-else class="pd-metric-rows">
                <div
                  v-for="site in data.sitesOnSale"
                  :key="site.key"
                  class="pd-metric-row"
                >
                  <div class="pd-site-group">
                    <span class="pd-row-label">{{ site.siteLabel }}</span>
                    <span v-if="site.siteLabel !== site.key" class="pd-site-code pd-mono">
                      {{ site.key }}
                    </span>
                  </div>
                  <strong
                    v-if="site.onSaleCount !== null"
                    class="pd-row-val pd-mono"
                    :title="site.onSaleCount"
                  >
                    {{ t('products.overview.countListings', { count: formatRawMetric(site.onSaleCount) }) }}
                  </strong>
                  <span v-else class="pd-row-unverified pd-mono">
                    {{ t('products.overview.unverifiedValue') }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
