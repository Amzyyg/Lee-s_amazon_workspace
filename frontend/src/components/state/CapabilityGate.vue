<script setup lang="ts">
// Disabled-with-reason wrapper (AC-ADV-49, AC-COL-08/10). The reason is visible text, not only a tooltip.
import { useId } from 'vue'
import type { GateState } from '../../stores/capabilities'

defineProps<{ gate: GateState }>()

const reasonId = useId()
</script>

<template>
  <div class="gate">
    <slot :disabled="gate.disabled" :describedBy="gate.disabled && gate.reason ? reasonId : undefined" />
    <p v-if="gate.disabled && gate.reason" :id="reasonId" class="gate__reason">{{ gate.reason }}</p>
  </div>
</template>

<style scoped>
.gate {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  max-width: 100%;
}

.gate__reason {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
  max-width: 48ch;
}
</style>
