<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    asins?: string | null
    maxShow?: number
  }>(),
  {
    maxShow: 2,
  },
)

const emit = defineEmits<{
  pick: [asin: string]
}>()

const list = computed(() => {
  if (!props.asins) return []
  return String(props.asins)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '-')
})

const visible = computed(() => list.value.slice(0, props.maxShow))
const hiddenCount = computed(() => Math.max(0, list.value.length - props.maxShow))
</script>

<template>
  <span v-if="list.length === 0" class="yfn-note">—</span>
  <span v-else class="yfn-flags">
    <template v-for="(asin, idx) in visible" :key="asin">
      <span v-if="idx > 0">, </span>
      <button type="button" class="yfn-link yfn-link-btn" @click.stop="emit('pick', asin)">{{ asin }}</button>
    </template>
    <span v-if="hiddenCount > 0" class="yfn-note" :title="list.join(', ')">+{{ hiddenCount }}</span>
  </span>
</template>
