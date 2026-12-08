<script setup lang="ts">
// Companion exact-number summary matrix for the FBA transit visualization: average transit days and valid shipment
// counts per returned region and mode for both trailing windows (30 days and 60 days). Computed by the server over all
// valid shipments (never from the detail page). An empty sample is a dash.
import { computed } from 'vue'
import { t } from '../../i18n'
import { TRANSIT_WINDOWS, type TransitSummaryRow, type TransitWindow } from '../../types/fbaTransit'
import { windowStart } from './fbaTransitCodec'
import { averageText, countText, laneKey, orderTransitSummary } from './transitChart'
import './fbaTransit.css'

const props = withDefaults(
  defineProps<{
    summary: TransitSummaryRow[]
    endDate: string
    activeWindow: TransitWindow
    focusedLane?: string | null
  }>(),
  { focusedLane: null },
)

const emit = defineEmits<{
  hoverLane: [key: string | null]
  pickLane: [key: string]
}>()

const ordered = computed<TransitSummaryRow[]>(() => orderTransitSummary(props.summary))

function range(windowDays: TransitWindow): string {
  return `${windowStart(props.endDate, windowDays)} ~ ${props.endDate}`
}

/** The detail table shows the active window; its columns are tinted so table and detail stay related. */
function isActive(index: number): boolean {
  return props.activeWindow === TRANSIT_WINDOWS[index]
}
</script>

<template>
  <div class="ft-sum-scroll">
    <table class="ft-sum">
      <caption class="yfn-sr-only">{{ t('fbaTransit.summary.caption') }}</caption>
      <thead>
        <tr>
          <th rowspan="2" scope="col" class="ft-sum__lead">{{ t('fbaTransit.col.region') }}</th>
          <th rowspan="2" scope="col" class="ft-sum__lead">{{ t('fbaTransit.col.mode') }}</th>
          <th colspan="2" scope="colgroup" class="ft-sum__whead" :class="{ 'ft-sum__on': activeWindow === 30 }">
            <span class="ft-sum__wtitle">{{ t('fbaTransit.window.30') }}</span>
            <span class="ft-sum__range yfn-num">{{ range(30) }}</span>
          </th>
          <th colspan="2" scope="colgroup" class="ft-sum__whead" :class="{ 'ft-sum__on': activeWindow === 60 }">
            <span class="ft-sum__wtitle">{{ t('fbaTransit.window.60') }}</span>
            <span class="ft-sum__range yfn-num">{{ range(60) }}</span>
          </th>
        </tr>
        <tr>
          <th scope="col" class="ft-num ft-sum__subhead" :class="{ 'ft-sum__cell-on': activeWindow === 30 }">
            {{ t('fbaTransit.col.average') }}
          </th>
          <th scope="col" class="ft-num ft-sum__subhead" :class="{ 'ft-sum__cell-on': activeWindow === 30 }">
            {{ t('fbaTransit.col.samples') }}
          </th>
          <th scope="col" class="ft-num ft-sum__subhead" :class="{ 'ft-sum__cell-on': activeWindow === 60 }">
            {{ t('fbaTransit.col.average') }}
          </th>
          <th scope="col" class="ft-num ft-sum__subhead" :class="{ 'ft-sum__cell-on': activeWindow === 60 }">
            {{ t('fbaTransit.col.samples') }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in ordered"
          :key="laneKey(row)"
          class="ft-sum__row"
          :class="{
            'ft-sum__row--active': focusedLane === laneKey(row),
            'ft-sum__row--dim': focusedLane !== null && focusedLane !== laneKey(row),
          }"
          @mouseenter="emit('hoverLane', laneKey(row))"
          @mouseleave="emit('hoverLane', null)"
          @click="emit('pickLane', laneKey(row))"
        >
          <th scope="row" class="ft-sum__lead">{{ t(`fbaTransit.region.${row.region}`) }}</th>
          <td class="ft-sum__mode">{{ t(`fbaTransit.mode.${row.mode}`) }}</td>
          <template v-for="(stat, index) in [row.days30, row.days60]" :key="index">
            <td class="ft-num ft-sum__avg" :class="{ 'ft-sum__cell-on': isActive(index) }">
              <span v-if="averageText(stat) !== null" class="yfn-num">{{ averageText(stat) }}</span>
              <span v-else class="ft-dash" :title="t('fbaTransit.noSample')">
                <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('fbaTransit.noSample') }}</span>
              </span>
            </td>
            <td class="ft-num ft-sum__cnt yfn-num" :class="{ 'ft-sum__cell-on': isActive(index) }">{{ countText(stat) }}</td>
          </template>
        </tr>
      </tbody>
    </table>
  </div>
</template>
