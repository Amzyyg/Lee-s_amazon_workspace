<script setup lang="ts">
// Share bar from the returned share string. Geometry only uses Number; the label carries the exact formatted value.
// Unknown is a dashed track (not zero); negative shares grow left of a zero notch; >100% shows a 100% notch.
import { computed } from 'vue'
import { geometry, percent } from './opsModel'

const props = defineProps<{ share: string | null; min: number; max: number; tone: 'brand' | 'profit' | 'units'; label: string }>()

const value = computed(() => geometry(props.share))
const text = computed(() => `${props.label} ${percent(props.share)}`)
const span = computed(() => Math.max(1e-9, props.max - props.min))
const zeroPct = computed(() => (-props.min / span.value) * 100)
const unitPct = computed(() => ((1 - props.min) / span.value) * 100)
const fill = computed<Record<string, string> | null>(() => {
  const v = value.value
  if (v === null || v === 0) return null
  const width = `max(2px, ${((Math.abs(v) / span.value) * 100).toFixed(3)}%)`
  if (v > 0) return { left: `${zeroPct.value.toFixed(3)}%`, width }
  return { left: `${Math.max(0, ((v - props.min) / span.value) * 100).toFixed(3)}%`, width }
})
const fillClass = computed(() => (value.value !== null && value.value < 0 ? 'is-neg' : `is-${props.tone}`))
</script>

<template>
  <div class="ops-share" role="img" :aria-label="text" :title="text">
    <div v-if="value === null" class="ops-share__track is-null" />
    <div v-else class="ops-share__track">
      <span v-if="max > 1 + 1e-9" class="ops-share__notch" :style="{ left: `${unitPct.toFixed(3)}%` }" />
      <span v-if="min < -1e-9" class="ops-share__zero" :style="{ left: `${zeroPct.toFixed(3)}%` }" />
      <span v-if="fill" class="ops-share__fill" :class="fillClass" :style="fill" />
    </div>
  </div>
</template>
