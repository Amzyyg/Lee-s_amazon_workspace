<script setup lang="ts">
// Responsive right inspector drawer: 430px (lg+), 50% (md), 100% (below md).
import { computed } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'

const props = withDefaults(defineProps<{ modelValue: boolean; title: string; wide?: boolean }>(), { wide: false })
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; closed: [] }>()

const bp = useBreakpoint()
const size = computed(() => {
  if (bp.below('md')) return '100%'
  if (props.wide) return bp.atLeast('lg') ? '640px' : '80%'
  return bp.atLeast('lg') ? '430px' : '50%'
})

function onChange(value: boolean): void {
  emit('update:modelValue', value)
}
</script>

<template>
  <el-drawer
    :model-value="modelValue"
    :title="title"
    :size="size"
    direction="rtl"
    append-to-body
    destroy-on-close
    @update:model-value="onChange"
    @closed="emit('closed')"
  >
    <div class="inspector">
      <slot />
    </div>
    <template v-if="$slots.footer" #footer>
      <slot name="footer" />
    </template>
  </el-drawer>
</template>

<style scoped>
.inspector {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
