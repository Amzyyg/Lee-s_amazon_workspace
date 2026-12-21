<script setup lang="ts">
// Prominent doughnut visualization card for FBA inventory aging:
//   - Large, clear ECharts doughnut ring (`216px`) with an interactive center readout showing either the ring total
//     or the currently hovered/focused segment's exact value, share and optional SKU count.
//   - Honest non-chart state (`partial`, `unavailable`, `empty`): never draws a misleading 100% ring when a segment or
//     the scope total is missing; instead renders a clean structural state badge inside the ring well while keeping
//     every known segment figure and share bar readable below.
//   - Interactive legend table with inline proportional share bars and bidirectional hover/focus/click sync.
import { computed, ref } from 'vue'
import type { ChartPick } from '../../components/metrics/chartTypes'
import EChart from '../../components/metrics/EChart.vue'
import { t } from '../../i18n'
import type { DonutEntry, DonutModel } from './agingModel'
import './aging.css'

const props = defineProps<{
  title: string
  model: DonutModel
  /** Unit of the segment values (RMB · W or pcs). */
  unit: string
  /** Header of an optional extra column (SKU count); null hides the column. */
  extraHead?: string | null
  /** Optional shared highlighted segment key (e.g. age bucket across value & quantity rings, or local category key). */
  activeKey?: string | null
}>()

const emit = defineEmits<{
  hoverKey: [key: string | null]
  pickKey: [key: string]
}>()

const localKey = ref<string | null>(null)
const localPinnedKey = ref<string | null>(null)

const currentKey = computed<string | null>(() => props.activeKey ?? localKey.value ?? localPinnedKey.value)

const focusedEntry = computed<DonutEntry | null>(() => {
  if (currentKey.value === null) return null
  return props.model.entries.find((entry) => entry.key === currentKey.value) ?? null
})

const note = computed<string | null>(() => {
  switch (props.model.state) {
    case 'partial':
      return t('aging.ring.partial', { count: props.model.missing })
    case 'unavailable':
      return t('aging.ring.unavailable')
    case 'empty':
      return t('aging.ring.empty')
    default:
      return null
  }
})

const stateLabel = computed<string>(() => {
  switch (props.model.state) {
    case 'partial':
      return t('aging.incomplete')
    case 'empty':
      return t('aging.completeness.empty')
    default:
      return t('aging.unavailable')
  }
})

const showExtra = computed(() => props.extraHead != null && props.model.entries.some((entry) => entry.extra !== null))

function setHover(key: string | null): void {
  localKey.value = key
  emit('hoverKey', key)
}

function togglePin(key: string): void {
  localPinnedKey.value = localPinnedKey.value === key ? null : key
  emit('pickKey', key)
}

function onChartPick(pick: ChartPick): void {
  const match = props.model.entries.find((entry) => entry.label === pick.name)
  if (match !== undefined) {
    togglePin(match.key)
  }
}

function shareWidth(share: string | null): string | null {
  if (share === null) return null
  const num = Number.parseFloat(share.replace(/,/g, '').replace(/%$/, ''))
  if (!Number.isFinite(num)) return null
  return `${Math.min(100, Math.max(0, num)).toFixed(1)}%`
}
</script>

<template>
  <section class="ag-ring" :class="`ag-ring--${model.state}`" :aria-label="title">
    <header class="ag-ring__head">
      <div class="ag-ring__titles">
        <h3 class="ag-ring__title">{{ title }}</h3>
        <span class="ag-ring__unit">{{ unit }}</span>
      </div>
      <span v-if="model.totalText" class="ag-ring__total-badge yfn-num">
        {{ t('aging.chart.total', { value: model.totalText, unit }) }}
      </span>
      <span
        v-else-if="model.state !== 'ok'"
        class="ag-ring__state-pill"
        :class="`ag-ring__state-pill--${model.state}`"
      >
        {{ stateLabel }}
      </span>
    </header>

    <div class="ag-ring__stage">
      <div class="ag-ring__plot">
        <template v-if="model.state === 'ok' && model.option">
          <EChart
            :option="model.option"
            height="216px"
            :label="t('aging.chart.aria', { title })"
            @pick="onChartPick"
          />
          <div class="ag-ring__center" aria-hidden="true">
            <template v-if="focusedEntry !== null">
              <span class="ag-ring__center-k">
                <span class="ag-swatch ag-swatch--sm" :style="{ background: focusedEntry.color }" />
                <span class="ag-ring__center-name">{{ focusedEntry.label }}</span>
              </span>
              <span class="ag-ring__center-v yfn-num">{{ focusedEntry.share ?? focusedEntry.text ?? '–' }}</span>
              <span v-if="focusedEntry.text !== null" class="ag-ring__center-sub yfn-num">
                {{ focusedEntry.text }} {{ unit }}
              </span>
            </template>
            <template v-else>
              <span class="ag-ring__center-v yfn-num">{{ model.totalText ?? '–' }}</span>
              <span class="ag-ring__center-sub">{{ unit }}</span>
            </template>
          </div>
        </template>

        <div
          v-else
          class="ag-ghost"
          :class="`ag-ghost--${model.state}`"
          role="img"
          :aria-label="note ?? title"
        >
          <div class="ag-ghost__inner">
            <span class="ag-ghost__badge">{{ stateLabel }}</span>
          </div>
        </div>
      </div>

      <p v-if="note" class="ag-ring__note" :class="{ 'ag-ring__note--warn': model.state === 'partial' }" role="status">
        {{ note }}
      </p>
    </div>

    <div v-if="model.entries.length > 0" class="ag-ring__legend-wrap">
      <table class="ag-legend">
        <thead>
          <tr>
            <th scope="col" class="ag-legend__col-name">
              <span class="yfn-sr-only">{{ title }}</span>
            </th>
            <th scope="col" class="ag-num ag-legend__col-val">{{ unit }}</th>
            <th scope="col" class="ag-num ag-legend__col-share">%</th>
            <th v-if="showExtra" scope="col" class="ag-num ag-legend__col-extra">{{ extraHead }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="entry in model.entries"
            :key="entry.key"
            class="ag-legend__row"
            :class="{
              'ag-legend__row--active': currentKey === entry.key,
              'ag-legend__row--dim': currentKey !== null && currentKey !== entry.key,
            }"
            @mouseenter="setHover(entry.key)"
            @mouseleave="setHover(null)"
            @focusin="setHover(entry.key)"
            @focusout="setHover(null)"
            @click="togglePin(entry.key)"
          >
            <th scope="row" class="ag-legend__th">
              <button
                type="button"
                class="ag-legend__btn"
                :aria-pressed="currentKey === entry.key"
                @click.stop="togglePin(entry.key)"
              >
                <span class="ag-swatch" :style="{ background: entry.color }" aria-hidden="true" />
                <span class="ag-legend__label" :title="entry.rawLabel" :aria-label="entry.rawLabel">{{ entry.label }}</span>
              </button>
            </th>

            <td class="ag-num ag-legend__val">
              <span v-if="entry.text !== null" class="yfn-num">{{ entry.text }}</span>
              <span v-else class="ag-incomplete" :title="entry.hint ?? undefined" tabindex="0">{{ t('aging.incomplete') }}</span>
            </td>

            <td class="ag-num ag-legend__share">
              <div class="ag-legend__barcell">
                <span
                  class="ag-legend__track"
                  :class="{ 'ag-legend__track--muted': shareWidth(entry.share) === null }"
                  aria-hidden="true"
                >
                  <span
                    v-if="shareWidth(entry.share) !== null"
                    class="ag-legend__fill"
                    :style="{ width: shareWidth(entry.share) ?? '0%', background: entry.color }"
                  />
                </span>
                <span class="ag-legend__pct yfn-num">{{ entry.share ?? '–' }}</span>
              </div>
            </td>

            <td v-if="showExtra" class="ag-num ag-legend__extra yfn-num">{{ entry.extra ?? '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
