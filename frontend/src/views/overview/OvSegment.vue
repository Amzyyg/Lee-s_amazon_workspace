<script setup lang="ts" generic="V extends string">
// Small labelled segmented control used for currency line, measure and ad type. A change never re-queries by itself:
// the owner decides whether the choice is view-only or a new request.
defineProps<{ modelValue: V; options: ReadonlyArray<{ value: V; label: string }>; label: string }>()

const emit = defineEmits<{ 'update:modelValue': [value: V] }>()

function onChange(value: string | number | boolean | undefined): void {
  emit('update:modelValue', String(value) as V)
}
</script>

<template>
  <div class="ov-segment">
    <span class="ov-segment__label">{{ label }}</span>
    <el-radio-group size="small" :model-value="modelValue" :aria-label="label" @update:model-value="onChange">
      <el-radio-button v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</el-radio-button>
    </el-radio-group>
  </div>
</template>
