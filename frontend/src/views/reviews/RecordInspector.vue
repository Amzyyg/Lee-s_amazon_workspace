<script setup lang="ts">
// Shared reading inspector for all three sources. It opens on the URL `rowKey`, reads the row from the current
// page when it is there and otherwise fetches that one row. A key that no longer resolves is reported as such:
// the inspector never substitutes another row, and it holds no edit or workflow control.
import { computed, watch } from 'vue'
import { REVIEW_ROW_PARSERS, fetchReviewRow } from '../../api/reviews'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { ReviewRow, ReviewSource, ReviewsRow, ReviewsRowRequest, ReturnRow, VocRow } from '../../types/reviews'
import ReviewBody from './ReviewBody.vue'
import ReturnBody from './ReturnBody.vue'
import VocBody from './VocBody.vue'

const props = defineProps<{
  source: ReviewSource
  rowKey: string | null
  /** The row of the displayed page, when the inspected key is on it. */
  fromRow: ReviewsRow | null

}>()

const emit = defineEmits<{ close: [] }>()

const detail = useRequest((params: ReviewsRowRequest, signal: AbortSignal) =>
  fetchReviewRow(props.source, REVIEW_ROW_PARSERS[props.source])(params, signal),
)

watch(
  () => [props.source, props.rowKey, props.fromRow] as const,
  () => {
    if (props.rowKey === null || props.fromRow !== null) {
      detail.reset()
      return
    }
    if (detail.lastParams.value?.rowKey !== props.rowKey) void detail.run({ rowKey: props.rowKey })
  },
  { immediate: true },
)

const row = computed<ReviewsRow | null>(() => {
  if (props.fromRow !== null) return props.fromRow
  const loaded = detail.data.value?.item ?? null
  return loaded !== null && loaded.rowKey === props.rowKey ? loaded : null
})

const reviewRow = computed<ReviewRow | null>(() => (props.source === 'reviews' && row.value !== null ? (row.value as ReviewRow) : null))
const returnRow = computed<ReturnRow | null>(() => (props.source === 'returns' && row.value !== null ? (row.value as ReturnRow) : null))
const vocRow = computed<VocRow | null>(() => (props.source === 'voc' && row.value !== null ? (row.value as VocRow) : null))

const open = computed(() => props.rowKey !== null)

/** A stale key answers 404 with a truthful message; it never resolves to a different row. */
const notFound = computed(() => {
  if (props.rowKey === null || props.fromRow !== null) return false
  if (detail.error.value?.status === 404) return true
  return detail.phase.value === 'success' && detail.data.value?.item === null
})

const title = computed(() => {
  switch (props.source) {
    case 'returns':
      return t('reviews.inspector.title.returns')
    case 'voc':
      return t('reviews.inspector.title.voc')
    default:
      return t('reviews.inspector.title.reviews')
  }
})

function onModel(value: boolean): void {
  if (!value) emit('close')
}
</script>

<template>
  <InspectorDrawer :model-value="open" :title="title" wide @update:model-value="onModel">
    <StateNotice
      v-if="notFound"
      kind="unavailable"
      :title="t('reviews.inspector.notFound')"
      :detail="t('reviews.inspector.notFoundDetail')"
    />
    <DataState
      v-else
      :phase="fromRow ? 'success' : detail.phase.value"
      :error="fromRow ? null : detail.error.value"
      :has-data="row !== null"
      :is-empty="row === null"
      :meta="fromRow ? null : detail.data.value"
      @retry="detail.retry"
    >
      <ReviewBody v-if="reviewRow" :row="reviewRow" />
      <ReturnBody v-else-if="returnRow" :row="returnRow" />
      <VocBody v-else-if="vocRow" :row="vocRow" />
    </DataState>
  </InspectorDrawer>
</template>
