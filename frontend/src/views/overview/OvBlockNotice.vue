<script setup lang="ts">
// Maps a block state to the shared notice. `available` renders nothing. A partial block keeps its content and gets a
// banner; an empty or unavailable block has no content to show, so its notice replaces it.
import StateNotice from '../../components/state/StateNotice.vue'
import { t } from '../../i18n'

defineProps<{
  state: 'available' | 'partial' | 'empty' | 'unavailable'
  /** Why nothing is available (server reason); a generic sentence is used when absent. */
  reason?: string | null
  /** Findings shown with a partial banner (date coverage and other completeness are separate lines). */
  partialLines?: string[] | null
  emptyTitle: string
  emptyDetail: string
}>()
</script>

<template>
  <StateNotice v-if="state === 'partial'" kind="partial" variant="banner" :title="t('state.partial.title')" :items="partialLines ?? []" />
  <StateNotice v-else-if="state === 'empty'" kind="empty" :title="emptyTitle" :detail="emptyDetail" />
  <StateNotice
    v-else-if="state === 'unavailable'"
    kind="unavailable"
    :title="t('state.unavailable.title')"
    :detail="reason ?? t('state.unavailable.noReason')"
  />
</template>
