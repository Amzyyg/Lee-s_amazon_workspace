<script setup lang="ts">
// Cloud collection switch (global or one target). It only asks: the parent opens the explicit confirmation through
// useAmzSwitches. The state is a settings flag (on / off / unknown), never an online or freshness claim. A disabled reason
// stays visible text; `quiet` keeps it for assistive technology only when the same reason is already visible in the header.
import { computed, useId } from 'vue'
import { t } from '../../../i18n'

const props = withDefaults(
  defineProps<{ enabled: boolean | null; label: string; reason: string; busy: boolean; text?: string | null; quiet?: boolean }>(),
  { text: null, quiet: false },
)
defineEmits<{ toggle: [] }>()
const reasonId = useId()
const state = computed(() => (props.enabled === null ? 'unknown' : props.enabled ? 'on' : 'off'))
const stateText = computed(() => t(state.value === 'unknown' ? 'amz.switch.unknownState' : state.value === 'on' ? 'amz.switch.on' : 'amz.switch.off'))
</script>

<template>
  <div class="sw" :class="`sw--${state}`">
    <button
      type="button"
      role="switch"
      class="sw__btn"
      :aria-checked="enabled === true"
      :aria-label="label"
      :aria-describedby="reason ? reasonId : undefined"
      :disabled="busy || !!reason"
      @click="$emit('toggle')"
    >
      <span class="sw__track" aria-hidden="true"><span class="sw__thumb" /></span>
      <span class="sw__text">{{ text ?? label }}</span>
      <span class="sw__state">{{ stateText }}</span>
    </button>
    <span v-if="reason" :id="reasonId" class="sw__reason" :class="{ 'yfn-sr-only': quiet }">{{ reason }}</span>
  </div>
</template>

<style scoped>
.sw { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
.sw__btn { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 0 8px 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); cursor: pointer; transition: var(--yfn-transition-colors); }
.sw__btn:hover:not(:disabled) { border-color: var(--yfn-gray-400); color: var(--yfn-text-primary); }
.sw__btn:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.sw__btn:disabled { cursor: not-allowed; }
.sw__track { position: relative; flex: 0 0 auto; width: 24px; height: 14px; border-radius: 999px; background: var(--yfn-gray-300); transition: var(--yfn-transition-colors); }
.sw__thumb { position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: var(--yfn-gray-0); box-shadow: var(--yfn-shadow-xs); }
.sw__text { font-weight: var(--yfn-fw-medium); white-space: nowrap; }
.sw__state { color: var(--yfn-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sw--on .sw__track { background: var(--yfn-brand-600); }
.sw--on .sw__thumb { left: 12px; }
.sw--on .sw__state { color: var(--yfn-brand-700); font-weight: var(--yfn-fw-semibold); }
.sw--off .sw__state { color: var(--yfn-warning-600); font-weight: var(--yfn-fw-semibold); }
.sw--unknown .sw__track { background: repeating-linear-gradient(45deg, var(--yfn-gray-200), var(--yfn-gray-200) 3px, var(--yfn-gray-300) 3px, var(--yfn-gray-300) 6px); }
.sw--unknown .sw__thumb { left: 7px; background: var(--yfn-gray-50); }
.sw--unknown .sw__state { color: var(--yfn-warning-600); font-weight: var(--yfn-fw-semibold); }
.sw__btn:disabled { cursor: not-allowed; background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border); }
.sw__btn:disabled .sw__track { background: var(--yfn-disabled-border); }
.sw__btn:disabled .sw__text { color: var(--yfn-text-disabled); }
.sw__reason { max-width: 320px; color: var(--yfn-text-muted); font-size: var(--yfn-fs-xs); line-height: 1.35; overflow-wrap: anywhere; }
@media (prefers-reduced-motion: no-preference) { .sw__thumb { transition: left var(--yfn-dur-base) var(--yfn-ease); } }
</style>
