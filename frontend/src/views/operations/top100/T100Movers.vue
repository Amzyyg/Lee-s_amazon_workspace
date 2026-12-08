<script setup lang="ts">
// Rank movements of the selected snapshot against the previous business day's complete snapshot of the same scope,
// category node, data source, interface and rank kind. Both dates are always shown, so a historical day is never
// presented as today. The lists are already sorted and capped (Top10) by rankMovers(); nothing is invented here.
//
// Each Top10 entry is a single compact row; narrow panels scroll locally instead of splitting one product into lines.
import { computed, ref, watch } from 'vue'
import { t } from '../../../i18n'
import StateNotice from '../../../components/state/StateNotice.vue'
import type { NoticeKind } from '../../../components/state/notice'
import { moverDeltaText, moverEntry, moverRankText, type RankMover } from './top100Compare'
import { DASH, formatCount } from './top100Format'

const props = withDefaults(
  defineProps<{
    rises: RankMover[]
    falls: RankMover[]
    /** Explains why no movers are shown (still loading / no complete previous day / read failed); null when ready. */
    notice: { kind: NoticeKind; title: string; detail: string | null } | null
    currentDate: string
    priorDate: string
    /** Provenance of the baseline snapshot; null while it is not loaded. */
    baselineText: string | null
  }>(),
  { notice: null, baselineText: null },
)

defineEmits<{ retry: [] }>()

interface Panel {
  key: 'up' | 'down'
  title: string
  aria: string
  empty: string
  items: RankMover[]
}

const panels = computed<Panel[]>(() => [
  { key: 'up', title: t('ops.t100.movers.rises'), aria: t('ops.t100.movers.risesAria', { n: props.rises.length }), empty: t('ops.t100.movers.emptyRises'), items: props.rises },
  { key: 'down', title: t('ops.t100.movers.falls'), aria: t('ops.t100.movers.fallsAria', { n: props.falls.length }), empty: t('ops.t100.movers.emptyFalls'), items: props.falls },
])

// Image failures are remembered per ASIN + image URL, so a changed source (another day, another row) is tried again
// instead of inheriting the failure of the old one. Entries that are no longer shown are dropped.
const failedImages = ref<ReadonlySet<string>>(new Set())
const imageKey = (mover: RankMover): string => `${mover.asin}\n${mover.imageUrl ?? ''}`
function imageShown(mover: RankMover): boolean {
  return !!mover.imageUrl && !failedImages.value.has(imageKey(mover))
}
function markImageFailed(mover: RankMover): void {
  failedImages.value = new Set([...failedImages.value, imageKey(mover)])
}
watch(
  () => [props.rises, props.falls] as const,
  ([rises, falls]) => {
    if (failedImages.value.size === 0) return
    const shown = new Set([...rises, ...falls].map(imageKey))
    const kept = [...failedImages.value].filter((key) => shown.has(key))
    if (kept.length !== failedImages.value.size) failedImages.value = new Set(kept)
  },
)

function rowLabel(mover: RankMover): string {
  return t(mover.direction === 'up' ? 'ops.t100.movement.titleUp' : 'ops.t100.movement.titleDown', {
    prior: moverRankText(mover.prior, 'prior'),
    current: moverRankText(mover.current, 'current'),
    n: formatCount(Math.abs(mover.delta)),
  })
}
function entryText(mover: RankMover): string | null {
  const entry = moverEntry(mover)
  return entry === 'new' ? t('ops.t100.movers.tagNew') : entry === 'out' ? t('ops.t100.movers.tagOut') : null
}
</script>

<template>
  <section class="t100m" :aria-label="t('ops.t100.movers.title')">
    <header class="od-panel__head t100m__header">
      <h3 class="od-panel__title">{{ t('ops.t100.movers.heading') }}</h3>
      <p class="od-panel__meta t100m__window">
        <span class="od-pill yfn-num">{{ t('ops.t100.compare.window', { prior: props.priorDate, current: props.currentDate }) }}</span>
        <span v-if="props.baselineText" class="yfn-num">{{ props.baselineText }}</span>
      </p>
    </header>
    <StateNotice v-if="props.notice" :kind="props.notice.kind" :title="props.notice.title" :detail="props.notice.detail" variant="banner">
      <template v-if="props.notice.kind === 'error'" #actions>
        <button type="button" class="t100m__retry" @click="$emit('retry')">{{ t('ops.t100.compare.retry') }}</button>
      </template>
    </StateNotice>
    <template v-else>
      <div class="t100m__grid">
        <section v-for="panel in panels" :key="panel.key" class="t100m__panel" :class="`t100m__panel--${panel.key}`" :aria-label="panel.aria">
          <div class="t100m__panel-head">
            <h4 class="t100m__title">{{ panel.title }}</h4>
            <span class="od-pill yfn-num">{{ panel.items.length }}</span>
          </div>
          <ol v-if="panel.items.length > 0" class="t100m__items">
            <li v-for="mover in panel.items" :key="mover.asin" class="t100m__item" :title="rowLabel(mover)">
              <span class="t100m__thumb">
                <img
                  v-if="imageShown(mover)"
                  :key="imageKey(mover)"
                  class="t100m__img"
                  :src="mover.imageUrl ?? ''"
                  :alt="t('ops.t100.imageAlt', { asin: mover.asin })"
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  width="26"
                  height="26"
                  @error="markImageFailed(mover)"
                />
                <span v-else class="od-missing" :aria-label="t('ops.t100.table.noImage')" :title="t('ops.t100.table.noImage')">{{ DASH }}</span>
              </span>
              <span class="od-mono t100m__asin">{{ mover.asin }}</span>
              <span class="t100m__brand" :title="mover.brand ?? undefined">{{ mover.brand ?? DASH }}</span>
              <span class="t100m__change">
                <span v-if="entryText(mover)" class="t100m__tag" :class="`t100m__tag--${moverEntry(mover)}`">{{ entryText(mover) }}</span>
                <span class="yfn-num t100m__ranks">{{ moverRankText(mover.prior, 'prior') }} → {{ moverRankText(mover.current, 'current') }}</span>
              </span>
              <strong class="t100m__delta" :class="`t100m__delta--${panel.key}`">{{ moverDeltaText(mover) }}</strong>
            </li>
          </ol>
          <p v-else class="od-note t100m__empty">{{ panel.empty }}</p>
        </section>
      </div>
      <p class="od-note">{{ t('ops.t100.movers.note', { prior: props.priorDate }) }}</p>
    </template>
  </section>
</template>

<style scoped>
.t100m {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.t100m__window {
  margin: 0;
}

.t100m__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: 8px;
}

.t100m__panel {
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-top-width: 2px;
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  overflow: hidden;
}

.t100m__panel--up {
  border-top-color: var(--yfn-success-600);
}

.t100m__panel--down {
  border-top-color: var(--yfn-danger-600);
}

.t100m__panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.t100m__title {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
}

.t100m__panel--up .t100m__title {
  color: var(--yfn-success-600);
}

.t100m__panel--down .t100m__title {
  color: var(--yfn-danger-600);
}

.t100m__items {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  background: var(--yfn-surface-panel);
  list-style: none;
  overflow-x: auto;
}

.t100m__item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: max-content;
  min-width: 100%;
  padding: 3px 10px;
  border-bottom: 1px solid var(--yfn-table-cell-divider);
  white-space: nowrap;
  font-size: var(--yfn-fs-sm);
}

.t100m__item:last-child {
  border-bottom: 0;
}

.t100m__item:hover {
  background: var(--yfn-table-row-hover);
}

.t100m__thumb {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  overflow: hidden;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
}

.t100m__img {
  display: block;
  width: 26px;
  height: 26px;
  object-fit: contain;
  background: var(--yfn-surface-panel);
}

.t100m__asin {
  flex: none;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.t100m__brand {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.t100m__change {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.t100m__ranks {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.t100m__tag {
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 16px;
}

.t100m__tag--new {
  border-color: var(--yfn-success-border);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
}

.t100m__tag--out {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.t100m__delta {
  flex: none;
  min-width: 44px;
  text-align: right;
  font-size: var(--yfn-fs-xs);
  font-variant-numeric: tabular-nums;
}

.t100m__delta--up {
  color: var(--yfn-success-600);
}

.t100m__delta--down {
  color: var(--yfn-danger-600);
}

.t100m__empty {
  padding: 8px 10px;
}

.t100m__retry {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: inherit;
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
}

.t100m__retry:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}
</style>
