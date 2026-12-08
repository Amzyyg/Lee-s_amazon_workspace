<script setup lang="ts">
// Tri-state checkbox: 'all' only when every eligible key is selected, 'some' is indeterminate.
import type { TriState } from '../selection'

defineProps<{ state: TriState; label: string; disabled?: boolean; title?: string }>()
const emit = defineEmits<{ change: [select: boolean] }>()
</script>

<template>
  <el-checkbox
    :model-value="state === 'all'"
    :indeterminate="state === 'some'"
    :disabled="disabled"
    :aria-label="label"
    :title="title ?? label"
    @change="(value: string | number | boolean) => emit('change', Boolean(value))"
    @click.stop
  />
</template>
