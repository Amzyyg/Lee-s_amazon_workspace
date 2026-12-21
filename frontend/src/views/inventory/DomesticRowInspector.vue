<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { ReconciliationRow } from '../../api/inventoryReconciliation'
import type { DomesticRow } from '../../types/domesticInventory'
import DomesticRecordEvidence from './DomesticRecordEvidence.vue'

// Exact page-local evidence only. A group key, or a record on another page, cannot open a substitute.
const props = defineProps<{
  rowKey: string | null
  row: DomesticRow | null
  published: ReadonlySet<string>
  reconciliation?: ReconciliationRow
}>()
const emit = defineEmits<{ close: [] }>()
const bp = useBreakpoint()
const docked = computed(() => bp.atLeast('lg'))
const closeButton = ref<HTMLButtonElement | null>(null)
const dockPanel = ref<HTMLElement | null>(null)
let returnTo: HTMLElement | null = null
watch([() => props.rowKey, docked], async ([key, dock]) => {
  if (!dock) return // The modal drawer manages its own focus and Escape key.
  if (key) {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) returnTo = document.activeElement
    await nextTick()
    closeButton.value?.focus({ preventScroll: true })
  } else {
    if (dockPanel.value?.contains(document.activeElement)) returnTo?.focus({ preventScroll: true })
    returnTo = null
  }
}, { immediate: true })
</script>

<template>
  <aside v-if="docked && rowKey" ref="dockPanel" class="dw-dock" :aria-label="t('domestic.ws.evidence')" @keydown.esc.stop="emit('close')">
    <header class="dw-dock__head"><h3>{{ t('domestic.ws.evidence') }}</h3>
      <button ref="closeButton" type="button" class="dw-link" :aria-label="t('domestic.ws.closeEvidence')" :title="t('domestic.ws.closeEvidence')" @click="emit('close')">×</button>
    </header>
    <DomesticRecordEvidence v-if="row" :row="row" :published="published" :reconciliation="reconciliation" />
    <StateNotice v-else kind="unavailable" :title="t('fba.row.notFound')" :detail="t('fba.row.notFoundDetail')" />
  </aside>
  <InspectorDrawer v-else-if="!docked" :model-value="rowKey !== null" :title="t('domestic.ws.evidence')" @update:model-value="open => { if (!open) emit('close') }">
    <DomesticRecordEvidence v-if="row" :row="row" :published="published" :reconciliation="reconciliation" />
    <StateNotice v-else kind="unavailable" :title="t('fba.row.notFound')" :detail="t('fba.row.notFoundDetail')" />
  </InspectorDrawer>
</template>
