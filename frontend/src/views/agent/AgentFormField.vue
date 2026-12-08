<script setup lang="ts">
// Direct component form of the approved prototype's fInput / fSelect / fText wrapper.
// Keep the empty error paragraph: it is part of the approved field geometry, not optional decoration.
import { useId } from 'vue'
const props = defineProps<{ label: string; for?: string; hint?: string; error?: string }>()
const generatedId = useId()
</script>
<template>
  <div class="field">
    <label :for="props.for || generatedId">{{ label }}</label>
    <slot :id="props.for || generatedId"/>
    <p v-if="hint" class="hint">{{ hint }}</p>
    <p class="err" :role="error ? 'alert' : undefined">{{ error || '' }}</p>
  </div>
</template>
