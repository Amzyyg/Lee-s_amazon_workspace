<script setup lang="ts">
// The five-bucket structure matrix: quantity, quantity share, value and value share per source age bucket, with inline
// share bars and bidirectional hover/focus coordination with the Value-by-Age and Quantity-by-Age doughnut charts.
// A bucket cell is a figure only when complete; otherwise it says "Incomplete" and the title discloses the known
// partial subtotal. Shares appear only when all five buckets of that column are complete.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import type { AgingBucketRow, AgingCell } from './agingModel'
import './aging.css'

const props = defineProps<{
  rows: AgingBucketRow[]
  activeKey?: string | null
}>()

const emit = defineEmits<{
  hoverKey: [key: string | null]
}>()

const localKey = ref<string | null>(null)
const currentKey = computed<string | null>(() => props.activeKey ?? localKey.value)

function setHover(key: string | null): void {
  localKey.value = key
  emit('hoverKey', key)
}

function cellHint(cell: AgingCell): string | undefined {
  return cell.hint ?? undefined
}

function shareWidth(share: string | null): string | null {
  if (share === null) return null
  const num = Number.parseFloat(share.replace(/,/g, '').replace(/%$/, ''))
  if (!Number.isFinite(num)) return null
  const clamped = Math.min(100, Math.max(0, num))
  return `${clamped.toFixed(1)}%`
}
</script>

<template>
  <div class="ag-tbl-wrap">
    <div class="ag-tbl-scroll">
      <table class="ag-tbl">
        <caption class="yfn-sr-only">{{ t('aging.table.title') }}</caption>
        <thead>
          <tr>
            <th scope="col" class="ag-tbl__col-bucket">{{ t('aging.table.bucket') }}</th>
            <th scope="col" class="ag-num ag-tbl__col-val">{{ t('aging.table.quantity') }}</th>
            <th scope="col" class="ag-num ag-tbl__col-share">{{ t('aging.table.quantityShare') }}</th>
            <th scope="col" class="ag-num ag-tbl__col-val ag-tbl__gstart">{{ t('aging.table.value') }}</th>
            <th scope="col" class="ag-num ag-tbl__col-share">{{ t('aging.table.valueShare') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            class="ag-tbl__row"
            :class="[
              `ag-tbl__row--${row.key}`,
              {
                'ag-tbl__row--active': currentKey === row.key,
                'ag-tbl__row--dim': currentKey !== null && currentKey !== row.key,
              },
            ]"
            @mouseenter="setHover(row.key)"
            @mouseleave="setHover(null)"
            @focusin="setHover(row.key)"
            @focusout="setHover(null)"
          >
            <th scope="row" class="ag-tbl__name">
              <span class="ag-swatch" :style="{ background: row.color }" aria-hidden="true" />
              <span class="ag-tbl__bucket-text">{{ row.label }}</span>
            </th>

            <td class="ag-num ag-tbl__val">
              <span v-if="row.quantity.text !== null" class="yfn-num">{{ row.quantity.text }}</span>
              <span v-else class="ag-incomplete" :title="cellHint(row.quantity)" tabindex="0">{{ t('aging.incomplete') }}</span>
            </td>

            <td class="ag-num ag-tbl__share">
              <div class="ag-barcell">
                <span class="ag-barcell__track" :class="{ 'ag-barcell__track--muted': row.quantity.share === null }" aria-hidden="true">
                  <span
                    v-if="shareWidth(row.quantity.share) !== null"
                    class="ag-barcell__fill"
                    :style="{ width: shareWidth(row.quantity.share) ?? '0%', background: row.color }"
                  />
                </span>
                <span class="ag-barcell__pct yfn-num">{{ row.quantity.share ?? '–' }}</span>
              </div>
            </td>

            <td class="ag-num ag-tbl__val ag-tbl__gstart">
              <span v-if="row.value.text !== null" class="yfn-num">{{ row.value.text }}</span>
              <span v-else class="ag-incomplete" :title="cellHint(row.value)" tabindex="0">{{ t('aging.incomplete') }}</span>
            </td>

            <td class="ag-num ag-tbl__share">
              <div class="ag-barcell">
                <span class="ag-barcell__track" :class="{ 'ag-barcell__track--muted': row.value.share === null }" aria-hidden="true">
                  <span
                    v-if="shareWidth(row.value.share) !== null"
                    class="ag-barcell__fill"
                    :style="{ width: shareWidth(row.value.share) ?? '0%', background: row.color }"
                  />
                </span>
                <span class="ag-barcell__pct yfn-num">{{ row.value.share ?? '–' }}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="ag-note">{{ t('aging.table.note') }}</p>
  </div>
</template>
