<script setup lang="ts">
// The three source tables share one dense table frame: pinned product column, server-side sorting on the
// fields the server declares, and a Read action that opens the reading inspector. Rows never expand inline
// and long text is never truncated silently: the full value sits in the cell title and in the inspector.
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import TagBadge from '../../components/value/TagBadge.vue'
import type { SortSpec } from '../../types/common'
import type { ReviewSource, ReviewsRow, VocRow } from '../../types/reviews'
import ReviewsCell from './ReviewsCell.vue'
import { isTextualColumn, sortFieldOf, type ReviewsColumnDef } from './reviewsColumns'
import { nextSort } from './reviewsCodec'
import { hasDetailArrays } from './reviewsFormat'

const props = defineProps<{
  source: ReviewSource
  columns: readonly ReviewsColumnDef[]
  rows: ReviewsRow[]
  sort: SortSpec | null
  /** Server whitelist of sortable field names for this source. */
  allowedSort: readonly string[]
  /** Pinning is released below the `sm` breakpoint. */
  pinned: boolean
  selectedRowKey?: string | null
  disabled?: boolean
}>()

const emit = defineEmits<{ inspect: [row: ReviewsRow]; sort: [column: ReviewsColumnDef] }>()

const bp = useBreakpoint()

/** A header sorts only when the server declares the field as sortable for this source. */
function sortFieldFor(column: ReviewsColumnDef): string | null {
  const field = sortFieldOf(column)
  return field !== null && props.allowedSort.includes(field) ? field : null
}

function sortArrow(column: ReviewsColumnDef): string {
  const field = sortFieldFor(column)
  if (field === null || props.sort === null || props.sort.field !== field) return '\u2195'
  return props.sort.direction === 'asc' ? '\u2191' : '\u2193'
}

function sortTitle(column: ReviewsColumnDef): string {
  const field = sortFieldFor(column)
  if (field === null) return t(column.labelKey)
  const next = nextSort(props.sort, field, isTextualColumn(column))
  if (next === null) return t(column.labelKey)
  return t('ads.sort.title', {
    label: t(column.labelKey),
    direction: next.direction === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc'),
  })
}

function headerTitle(column: ReviewsColumnDef): string | null {
  return column.hintKey === undefined ? null : t(column.hintKey)
}

function hasDetail(row: ReviewsRow): boolean {
  return props.source === 'voc' && hasDetailArrays(row as VocRow)
}

const pin = (position: 'left' | 'right'): boolean | 'left' | 'right' => (props.pinned && bp.atLeast('sm') ? position : false)

function rowClassName({ row }: { row: ReviewsRow }): string {
  return props.selectedRowKey != null && row.rowKey === props.selectedRowKey ? 'rv-row--selected' : ''
}
</script>

<template>
  <el-table class="rv-table" :data="rows" row-key="rowKey" size="small" border max-height="var(--yfn-table-max-h)" :row-class-name="rowClassName">
    <el-table-column
      v-for="column in columns"
      :key="column.key"
      :label="t(column.labelKey)"
      :width="column.width"
      :min-width="column.minWidth"
      :align="column.align ?? 'left'"
      :fixed="column.pinned ? pin('left') : false"
    >
      <template #header>
        <button
          v-if="sortFieldFor(column)"
          type="button"
          class="rv-sort"
          :title="sortTitle(column)"
          :aria-label="sortTitle(column)"
          :disabled="disabled"
          @click="emit('sort', column)"
        >
          <span>{{ t(column.labelKey) }}</span>
          <span class="rv-sort__arrow" aria-hidden="true">{{ sortArrow(column) }}</span>
        </button>
        <span v-else>{{ t(column.labelKey) }}</span>
        <el-tooltip v-if="headerTitle(column)" :content="headerTitle(column) ?? ''" placement="top">
          <span class="rv-hint" tabindex="0" role="note" aria-hidden="false">?</span>
        </el-tooltip>
      </template>
      <template #default="{ row }">
        <ReviewsCell :column="column" :row="row" />
      </template>
    </el-table-column>

    <el-table-column :label="t('table.actions')" :width="source === 'voc' ? 108 : 64" :fixed="pin('right')">
      <template #default="{ row }">
        <span class="rv-inline">
          <el-button link size="small" :disabled="disabled" @click="emit('inspect', row)">{{ t('common.inspect') }}</el-button>
          <span v-if="hasDetail(row)" class="rv-detail-tag">
            <TagBadge :label="t('reviews.detailTag')" tone="info" :title="t('reviews.detailTagTip')" />
          </span>
        </span>
      </template>
    </el-table-column>
  </el-table>
</template>
