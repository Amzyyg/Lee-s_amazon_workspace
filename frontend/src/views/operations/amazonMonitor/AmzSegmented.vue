<script setup lang="ts">
// Compact segmented choice of the cloud monitoring dashboard (layout, keyword scope). A native radio group: one tab stop,
// arrow keys move the choice, every option keeps a stable `data-amz` hook. Presentational only.
const props = withDefaults(
  defineProps<{ modelValue: string; options: readonly { value: string; label: string }[]; label: string; hook?: string | null; disabled?: boolean }>(),
  { hook: null, disabled: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

function isTabStop(value: string, index: number): boolean {
  return props.options.some((option) => option.value === props.modelValue) ? value === props.modelValue : index === 0
}
function choose(value: string): void {
  if (!props.disabled && value !== props.modelValue) emit('update:modelValue', value)
}
function onKey(event: KeyboardEvent, index: number): void {
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
  if (delta === 0 || props.options.length === 0) return
  event.preventDefault()
  const next = (index + delta + props.options.length) % props.options.length
  const option = props.options[next]
  if (!option) return
  choose(option.value)
  const group = (event.currentTarget as HTMLElement | null)?.parentElement
  group?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
}
</script>

<template>
  <div class="seg" role="radiogroup" :aria-label="label" :aria-disabled="disabled || undefined">
    <button
      v-for="(option, index) in options"
      :key="option.value"
      type="button"
      role="radio"
      class="seg__opt"
      :aria-checked="option.value === modelValue"
      :tabindex="isTabStop(option.value, index) ? 0 : -1"
      :disabled="disabled"
      :data-amz="hook ? `${hook}-${option.value}` : undefined"
      @click="choose(option.value)"
      @keydown="onKey($event, index)"
    >{{ option.label }}</button>
  </div>
</template>

<style scoped>
.seg { display: inline-flex; flex: 0 0 auto; gap: 1px; padding: 2px; background: var(--yfn-seg-track); border-radius: var(--yfn-radius-md); }
.seg__opt { min-height: 22px; padding: 0 9px; border: 0; border-radius: var(--yfn-radius-sm); background: transparent; color: var(--yfn-text-secondary); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); white-space: nowrap; cursor: pointer; transition: var(--yfn-transition-colors); }
.seg__opt:hover:not(:disabled) { color: var(--yfn-text-primary); }
.seg__opt[aria-checked="true"] { background: var(--yfn-surface-panel); color: var(--yfn-brand-700); font-weight: var(--yfn-fw-semibold); box-shadow: var(--yfn-seg-shadow); }
.seg__opt:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.seg__opt:disabled { cursor: not-allowed; color: var(--yfn-text-disabled); }
</style>
