<script setup lang="ts">
// Contextual inspector for one source row: complete metadata, raw source times and source evidence/freshness.
// Rendered inline (wide workspace) or inside a drawer (narrow); the parent owns selection.
import { computed } from 'vue'
import type { PromotionEvent, PromotionSource } from '../../../api/promotionCalendar'
import { t } from '../../../i18n'
import { formatTimestamp } from '../../../utils/format'
import { statusLabel, statusTone } from './calendar'
import { spanDays } from './workspace'
import PromotionImage from './PromotionImage.vue'

const props = defineProps<{ event: PromotionEvent | null; siblings: PromotionEvent[]; source: PromotionSource | null; showClose?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const tone = computed(() => props.event ? statusTone(props.event.status) : 'normal')
const span = computed(() => props.event ? spanDays(props.event) : null)
const time = (value: string | null) => value ? formatTimestamp(value) ?? value : '—'
function discount(event: PromotionEvent): string {
  if (event.discount === null) return '—'
  return event.discountType === 'percent' ? `${event.discount}%` : `${event.discount} ${event.discountCurrency ?? ''} (${event.discountType ?? '—'})`
}
</script>

<template>
  <section class="pi" :aria-label="t('promo.details')">
    <header class="pi__head">
      <strong class="pi__head-title">{{ t('promo.details') }}</strong>
      <el-button v-if="showClose && event" link size="small" :aria-label="t('promo.close')" @click="emit('close')">{{ t('promo.close') }}</el-button>
    </header>
    <p v-if="!event" class="pi__hint">{{ t('promo.selectHint') }}</p>
    <template v-else>
      <div class="pi__card">
        <div class="pi__title">
          <span class="pi__kind" :class="`pi-${event.kind}`">{{ t(`promo.${event.kind}`) }}<template v-if="event.dealType"> · {{ event.dealType }}</template></span>
          <span class="pi__state" :class="`pi-state-${tone}`" :title="event.status ?? ''">
            <b v-if="tone !== 'normal'" aria-hidden="true">{{ tone === 'unknown' ? '?' : '!' }}</b>{{ statusLabel(event.status) }}
          </span>
          <h2 class="pi__name">{{ event.name ?? event.sourceId }}</h2>
        </div>
        <div class="pi__product">
          <PromotionImage :src="event.imageUrl" :asin="event.asin" />
          <div>
            <div class="pi__asin">{{ event.asin ?? t('promo.noAsin') }} <span class="pi__muted">/ {{ event.msku ?? '—' }}</span></div>
            <div class="pi__muted pi__clamp" :title="event.productTitle ?? ''">{{ event.productTitle ?? '—' }}</div>
          </div>
        </div>
      </div>

      <div class="pi__group">
        <h3 class="pi__sec">{{ t('promo.timing') }}</h3>
        <dl class="pi__dl">
          <dt>{{ t('promo.start') }}</dt><dd class="yfn-num">{{ event.startsAt ?? '—' }}</dd>
          <dt>{{ t('promo.end') }}</dt><dd class="yfn-num">{{ event.endsAt ?? '—' }}</dd>
          <dt>{{ t('promo.calendarDays') }}</dt>
          <dd v-if="span !== null" class="yfn-num">{{ event.startDay }} → {{ event.endDay }} · {{ t('promo.spanDays', { days: span }) }}</dd>
          <dd v-else class="pi__warn">{{ event.dateIssue ? t(`promo.${event.dateIssue}`) : t('promo.missingDate') }}</dd>
          <dt>{{ t('promo.discount') }}</dt><dd class="yfn-num pi__strong">{{ discount(event) }}</dd>
        </dl>
      </div>

      <div class="pi__group">
        <h3 class="pi__sec">{{ t('promo.identity') }}</h3>
        <dl class="pi__dl">
          <dt>{{ t('promo.id') }}</dt><dd class="pi__mono">{{ event.activityId ?? '—' }} / {{ event.sourceId }}</dd>
          <dt>{{ t('promo.sourceAccount') }}</dt><dd>{{ event.sourceAccount }}</dd>
          <dt>{{ t('promo.shop') }}</dt><dd>{{ event.shopName ?? '—' }}</dd>
          <dt>{{ t('promo.marketId') }}</dt><dd class="pi__mono">{{ event.marketId ?? '—' }}</dd>
          <dt>{{ t('promo.country') }}</dt><dd>{{ event.country ?? '—' }}</dd>
        </dl>
      </div>

      <div class="pi__group">
        <h3 class="pi__sec">{{ t('promo.evidence') }}</h3>
        <dl class="pi__dl">
          <dt>{{ t('promo.rawStatus') }}</dt><dd class="pi__mono">{{ event.status ?? '—' }}</dd>
          <dt>{{ t('promo.updated') }}</dt><dd class="yfn-num">{{ event.sourceUpdatedAt ?? '—' }}</dd>
          <dt>{{ t('promo.observed') }}</dt><dd class="yfn-num" :title="event.observedAt ?? ''">{{ time(event.observedAt) }}</dd>
          <dt>{{ t('promo.mapping') }}</dt><dd :class="{ pi__warn: !event.mappingConfirmed }">{{ event.mappingConfirmed ? t('promo.mappingConfirmed') : t('promo.schemaUnconfirmed') }}</dd>
          <dt>{{ t('promo.kindPublication') }}</dt>
          <dd class="yfn-num" :title="source?.publishedAt ?? ''">{{ source?.publishedAt ? time(source.publishedAt) : t('promo.noPublication') }}</dd>
        </dl>
      </div>

      <div v-if="siblings.length > 1" class="pi__group">
        <h3 class="pi__sec">{{ t('promo.siblings', { count: siblings.length }) }}</h3>
        <ul class="pi__rows">
          <li v-for="row in siblings" :key="row.key" :class="{ 'is-current': row.key === event.key }">
            <span class="pi__mono">{{ row.msku ?? '—' }}</span><span class="pi__muted pi__clamp" :title="row.productTitle ?? ''">{{ row.productTitle ?? '—' }}</span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<style scoped>
.pi { display: flex; flex-direction: column; gap: 8px; min-width: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-body); }
.pi__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -8px -10px 0; padding: 7px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); }
.pi__head-title { display: inline-flex; align-items: center; gap: 6px; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pi__head-title::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.pi__hint { margin: 2px 0 0; padding: 10px 8px; border: 1px dashed var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); color: var(--yfn-text-muted); }
.pi__card { display: flex; flex-direction: column; gap: 6px; padding: 7px 8px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); }
.pi__title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.pi__name { flex-basis: 100%; margin: 0; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); line-height: 18px; color: var(--yfn-text-primary); overflow-wrap: anywhere; }
.pi__kind, .pi__state { display: inline-flex; align-items: center; gap: 3px; padding: 0 5px; height: 18px; border: 1px solid currentColor; border-radius: var(--yfn-radius-sm); font-size: 11px; font-weight: var(--yfn-fw-medium); }
.pi-coupon { color: var(--yfn-success-600); background: var(--yfn-success-50); }
.pi-deal { color: var(--yfn-brand-700); background: var(--yfn-brand-50); }
.pi-prime { color: var(--yfn-warning-600); background: var(--yfn-warning-50); }
.pi-promotion { color: var(--yfn-text-secondary); background: var(--yfn-surface-sunken); }
.pi-state-normal { color: var(--yfn-text-secondary); background: var(--yfn-surface-panel); }
.pi-state-warning { color: var(--yfn-warning-600); background: var(--yfn-warning-50); }
.pi-state-danger { color: var(--yfn-danger-600); background: var(--yfn-danger-50); }
.pi-state-draft { color: var(--yfn-text-secondary); background: var(--yfn-surface-sunken); border-style: dashed; }
.pi-state-unknown { color: var(--yfn-whatif-600); background: var(--yfn-whatif-50); border-style: dashed; }
.pi__product { display: flex; align-items: center; gap: 8px; min-width: 0; }
.pi__product > div { min-width: 0; }
.pi__asin, .pi__mono { font-family: var(--yfn-font-mono); overflow-wrap: anywhere; }
.pi__asin { font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pi__strong { font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pi__muted { color: var(--yfn-text-muted); }
.pi__clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.pi__group { display: flex; flex-direction: column; gap: 4px; padding-top: 6px; border-top: 1px solid var(--yfn-border-subtle); }
.pi__sec { margin: 0; font-size: 11px; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); text-transform: uppercase; letter-spacing: 0.02em; }
.pi__dl { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 3px 8px; margin: 0; }
.pi__dl dt { color: var(--yfn-text-muted); }
.pi__dl dd { margin: 0; overflow-wrap: anywhere; }
.pi__warn { color: var(--yfn-warning-600); font-weight: var(--yfn-fw-medium); }
.pi__rows { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.pi__rows li { display: grid; grid-template-columns: minmax(76px, auto) minmax(0, 1fr); gap: 6px; padding: 3px 6px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); }
.pi__rows li.is-current { border-color: var(--yfn-brand-200); background: var(--yfn-brand-50); }
</style>
