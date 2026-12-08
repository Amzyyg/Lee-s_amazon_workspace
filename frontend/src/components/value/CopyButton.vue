<script setup lang="ts">
// Copy control with copied/failed feedback and a manual-copy fallback dialog (DESIGN_APPROVAL 8.4).
// Default: labelled button (unchanged for existing consumers). Opt-in `icon`: a compact icon-only button with the same
// behaviour; the accessible name, tooltip and copied/failed feedback (icon + tooltip + live status text) are kept.
import { computed, ref, watch } from 'vue'
import { useCopy } from '../../composables/useCopy'
import { t } from '../../i18n'

const props = withDefaults(defineProps<{ text: string; label: string; showText?: boolean; icon?: boolean }>(), { showText: false, icon: false })

const { status, manualText, copy, dismissManual } = useCopy()
// The manual-copy fallback dialog (ElDialog + overlay + focus trap + textarea) is only instantiated once a copy has
// actually failed: tables render hundreds of these buttons and almost none ever fail. After the first failure it stays
// mounted (hidden while manualText is null), so the close transition and focus restoration behave as before.
const manualMounted = ref(manualText.value !== null)
watch(manualText, (text) => {
  if (text !== null) manualMounted.value = true
})
const visibleLabel = computed(() => {
  if (status.value === 'copied') return t('copy.done')
  if (status.value === 'failed') return t('copy.failedShort')
  return props.showText ? props.label : t('copy.action')
})
const iconTitle = computed(() => {
  if (status.value === 'copied') return t('copy.done')
  if (status.value === 'failed') return t('copy.failedShort')
  return `${t('copy.action')}: ${props.label}`
})

function onClick(): void {
  void copy(props.text)
}

function onDialogChange(open: boolean): void {
  if (!open) dismissManual()
}
</script>

<template>
  <span class="copy-wrap">
  <button
    type="button"
    class="copy"
    :class="[`copy--${status}`, { 'copy--icon': icon }]"
    :aria-label="`${t('copy.action')}: ${label}`"
    :title="icon ? iconTitle : undefined"
    @click.stop="onClick"
  >
    <template v-if="icon">
      <svg class="copy__svg" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
        <path v-if="status === 'copied'" d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <path v-else-if="status === 'failed'" d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        <template v-else>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" />
          <path d="M10.5 3.5v-.2A1.3 1.3 0 0 0 9.2 2H3.8A1.3 1.3 0 0 0 2.5 3.3v5.4A1.3 1.3 0 0 0 3.8 10h.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </template>
      </svg>
      <span class="yfn-sr-only" role="status">{{ status === 'idle' ? '' : visibleLabel }}</span>
    </template>
    <template v-else>
      <span class="copy__icon" aria-hidden="true" />
      <span class="copy__text">{{ visibleLabel }}</span>
    </template>
  </button>
  <el-dialog
    v-if="manualMounted"
    :model-value="manualText !== null"
    :title="t('copy.manualTitle')"
    width="min(560px, 92vw)"
    append-to-body
    @update:model-value="onDialogChange"
  >
    <p class="copy__manual-hint">{{ t('copy.manualHint') }}</p>
    <el-input :model-value="manualText ?? ''" type="textarea" :rows="8" readonly />
  </el-dialog>
  </span>
</template>

<style scoped>
.copy-wrap {
  display: inline-flex;
  flex: none;
}

.copy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  cursor: pointer;
  white-space: nowrap;
}

.copy:hover {
  border-color: var(--yfn-brand-500);
  color: var(--yfn-brand-600);
}

.copy--copied {
  border-color: var(--yfn-success-600);
  color: var(--yfn-success-600);
}

.copy--failed {
  border-color: var(--yfn-danger-600);
  color: var(--yfn-danger-600);
}

/* Icon-only variant: a 20px square, no visible text. */
.copy--icon {
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border-color: transparent;
  background: transparent;
  color: var(--yfn-text-muted);
}

.copy--icon:hover {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
}

.copy__icon {
  position: relative;
  width: 9px;
  height: 10px;
  border: 1.5px solid currentColor;
  border-radius: 1px;
}

.copy__icon::after {
  content: '';
  position: absolute;
  left: 2px;
  top: -4px;
  width: 9px;
  height: 10px;
  border-top: 1.5px solid currentColor;
  border-right: 1.5px solid currentColor;
}

.copy__manual-hint {
  margin: 0 0 var(--yfn-space-2);
  color: var(--yfn-text-secondary);
}
</style>
