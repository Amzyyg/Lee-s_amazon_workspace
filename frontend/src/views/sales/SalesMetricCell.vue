<script setup lang="ts" generic="K extends string">
// One sales metric cell: the current value and, in comparison mode, ONE centered change line below it — the relative
// change (%) for ordinary metrics, the percentage-point change for rate metrics (salesComparison.ts). The exact previous
// value and the full shared ComparisonDelta are in the cell's details, opened by hover, click/tap or Enter/Space on the
// change line and closed by Escape, a second click or a pointer outside. The details popover is mounted only for a cell
// that was actually opened, so a large table carries no per-cell popper. Values are rendered exactly as served
// (null/missing/unknown/zero stay distinct); nothing is recomputed in the UI.
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import ComparisonDelta from '../../components/value/ComparisonDelta.vue'
import MetricValue from '../../components/value/MetricValue.vue'
import type { MetricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { ComparisonValue, MetricValue as MetricValueType } from '../../types/common'
import { formatDecimal } from '../../utils/format'
import { salesChangeLine } from './salesComparison'

const props = withDefaults(
  defineProps<{ def: MetricDef<K>; metric: MetricValueType | undefined; comparison?: ComparisonValue | null; compare?: boolean }>(),
  { comparison: null, compare: false },
)

const previous = computed(() => {
  const value = props.comparison?.previous
  return value === null || value === undefined ? null : formatDecimal(value, props.def.format)
})

const line = computed(() => salesChangeLine(props.comparison, props.def.format, props.def.polarity))

/** The one visible change representation; every non-figure state keeps its own shared wording. */
const changeText = computed(() => {
  const current = line.value
  switch (current.kind) {
    case 'relative':
      return current.value ?? t('delta.relNa')
    case 'points':
      return t('sales.cmp.points', { value: current.value ?? '' })
    case 'fromZero':
      return t('delta.fromZero')
    case 'relativeNa':
      return t('delta.relNa')
    case 'noBaseline':
      return t('delta.noBaseline')
    case 'unavailable':
      return t('delta.unavailable')
    case 'notProvided':
    default:
      return t('delta.notProvided')
  }
})

const hasFigure = computed(() => line.value.kind === 'relative' || line.value.kind === 'points' || line.value.kind === 'fromZero')

const buttonLabel = computed(() => {
  const metric = t(props.def.labelKey)
  return `${t('sales.cmp.details', { metric })}: ${changeText.value}; ${t('ads.cell.previous')} ${previous.value ?? '\u2014'}`
})

// ---------- details popover (controlled, lazily mounted) ----------
const detailsId = `${useId()}-cmp`
const trigger = ref<HTMLButtonElement | null>(null)
const content = ref<HTMLElement | null>(null)
const armed = ref(false)
const open = ref(false)
const pinned = ref(false)
let hoverTimer: ReturnType<typeof setTimeout> | null = null

function clearTimer(): void {
  if (hoverTimer !== null) {
    clearTimeout(hoverTimer)
    hoverTimer = null
  }
}

function show(pin: boolean): void {
  clearTimer()
  armed.value = true
  pinned.value = pin || pinned.value
  open.value = true
}

function hide(): void {
  clearTimer()
  open.value = false
  pinned.value = false
}

function onEnter(): void {
  if (open.value) {
    clearTimer()
    return
  }
  clearTimer()
  hoverTimer = setTimeout(() => show(false), 180)
}

function onLeave(): void {
  clearTimer()
  if (pinned.value) return
  hoverTimer = setTimeout(() => {
    if (!pinned.value) hide()
  }, 160)
}

function onClick(): void {
  if (open.value && pinned.value) hide()
  else show(true)
}

function onEscape(event: KeyboardEvent): void {
  if (!open.value) return
  event.stopPropagation()
  hide()
  trigger.value?.focus()
}

function onOutside(event: PointerEvent): void {
  const target = event.target as Node | null
  if (target === null) return
  if (trigger.value?.contains(target) || content.value?.contains(target)) return
  hide()
}

function onDocKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') onEscape(event)
}

watch(open, (value) => {
  if (value) {
    document.addEventListener('pointerdown', onOutside, true)
    document.addEventListener('keydown', onDocKey)
  } else {
    document.removeEventListener('pointerdown', onOutside, true)
    document.removeEventListener('keydown', onDocKey)
  }
})

onBeforeUnmount(() => {
  clearTimer()
  document.removeEventListener('pointerdown', onOutside, true)
  document.removeEventListener('keydown', onDocKey)
})
</script>

<template>
  <span class="smc">
    <MetricValue :metric="metric" :format="def.format" />
    <template v-if="compare">
      <button
        ref="trigger"
        type="button"
        class="smc__chg yfn-num"
        :class="[`smc__chg--${line.tone}`, { 'smc__chg--state': !hasFigure }]"
        :aria-label="buttonLabel"
        :aria-expanded="open"
        :aria-controls="armed ? detailsId : undefined"
        @mouseenter="onEnter"
        @mouseleave="onLeave"
        @click="onClick"
        @keydown.esc="onEscape"
      >
        <span v-if="line.direction === 1 && hasFigure" class="smc__arrow smc__arrow--up" aria-hidden="true" />
        <span v-else-if="line.direction === -1 && hasFigure" class="smc__arrow smc__arrow--down" aria-hidden="true" />
        <span aria-hidden="true">{{ changeText }}</span>
      </button>
      <el-popover
        v-if="armed"
        :visible="open"
        :virtual-ref="trigger ?? undefined"
        virtual-triggering
        placement="top"
        :width="260"
        :persistent="false"
        :show-arrow="true"
      >
        <div
          :id="detailsId"
          ref="content"
          class="smc-pop"
          role="group"
          :aria-label="t('sales.cmp.details', { metric: t(def.labelKey) })"
          @mouseenter="clearTimer"
          @mouseleave="onLeave"
          @keydown.esc="onEscape"
        >
          <p class="smc-pop__title">{{ t(def.labelKey) }}</p>
          <dl class="smc-pop__facts">
            <div class="smc-pop__fact">
              <dt>{{ t('sales.cmp.current') }}</dt>
              <dd><MetricValue :metric="metric" :format="def.format" /></dd>
            </div>
            <div class="smc-pop__fact">
              <dt>{{ t('ads.cell.previous') }}</dt>
              <dd class="yfn-num">{{ previous ?? '\u2014' }}</dd>
            </div>
            <div class="smc-pop__fact">
              <dt>{{ t('sales.cmp.change') }}</dt>
              <dd><ComparisonDelta :cmp="comparison" :format="def.format" :polarity="def.polarity" /></dd>
            </div>
          </dl>
        </div>
      </el-popover>
    </template>
  </span>
</template>

<style scoped>
.smc {
  vertical-align: middle;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.smc__chg {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 0 2px;
  border: 0;
  border-bottom: 1px dotted currentColor;
  border-radius: 0;
  background: transparent;
  font: inherit;
  font-size: var(--yfn-fs-xs);
  line-height: 15px;
  white-space: nowrap;
  cursor: pointer;
}

.smc__chg:focus-visible {
  outline: 2px solid var(--yfn-brand-600);
  outline-offset: 1px;
}

.smc__chg--good {
  color: var(--yfn-delta-good);
}

.smc__chg--bad {
  color: var(--yfn-delta-bad);
}

.smc__chg--neutral {
  color: var(--yfn-delta-neutral);
}

.smc__chg--state {
  color: var(--yfn-text-muted);
}

.smc__arrow {
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
}

.smc__arrow--up {
  border-bottom: 6px solid currentColor;
}

.smc__arrow--down {
  border-top: 6px solid currentColor;
}

.smc-pop {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-body);
}

.smc-pop__title {
  margin: 0;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.smc-pop__facts {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
}

.smc-pop__fact {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--yfn-space-2);
  align-items: center;
}

.smc-pop__fact dt {
  color: var(--yfn-text-muted);
}

.smc-pop__fact dd {
  margin: 0;
  color: var(--yfn-text-primary);
  white-space: nowrap;
}
</style>
