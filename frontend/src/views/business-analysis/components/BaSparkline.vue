<script setup lang="ts">
import { computed } from 'vue'
import { useBaPalette } from '../baColors'
import { fmt, isBadNum } from '../baFormat'

const props = withDefaults(
  defineProps<{
    values: ReadonlyArray<number | null | undefined>
    months?: readonly string[]
    showNums?: boolean
  }>(),
  {
    showNums: false,
  },
)

const palette = useBaPalette()
const W = 68
const H = 22
const PAD_X = 8
const PAD_Y = 4

const arr = computed(() => [props.values[0] ?? null, props.values[1] ?? null, props.values[2] ?? null])

const labels = computed(() => {
  if (props.months && props.months.length >= 3) {
    return props.months.slice(-3).map((ym) => {
      const m = Number.parseInt(String(ym).slice(5, 7), 10)
      return Number.isNaN(m) ? ym : `${m}月`
    })
  }
  return ['近3月-2', '近3月-1', '近3月']
})

const titleText = computed(() => arr.value.map((v, i) => `${labels.value[i]}：${fmt.cny(v)}`).join(' | '))

const scale = computed(() => {
  const valid = arr.value.filter((v): v is number => !isBadNum(v)).map(Number)
  let minV = valid.length ? Math.min(0, ...valid) : -1
  let maxV = valid.length ? Math.max(0, ...valid) : 1
  if (maxV - minV < 1) {
    maxV += 1
    minV -= 1
  }
  const yOf = (v: number): number => PAD_Y + (1 - (v - minV) / (maxV - minV)) * (H - PAD_Y * 2)
  const xOf = (i: number): number => PAD_X + (i / 2) * (W - PAD_X * 2)
  const pts: string[] = []
  for (let i = 0; i < 3; i += 1) {
    const val = arr.value[i]
    if (!isBadNum(val)) pts.push(`${xOf(i).toFixed(1)},${yOf(Number(val)).toFixed(1)}`)
  }
  return { zeroY: yOf(0), xOf, yOf, polyPoints: pts.length >= 2 ? pts.join(' ') : '' }
})

const numTag = computed(() => {
  const vals = arr.value
  const last = vals[2] ?? vals[1] ?? vals[0]
  const text = vals
    .map((v) => {
      if (isBadNum(v)) return '—'
      const n = Number(v)
      return Math.abs(n) >= 10000 ? `${(n / 10000).toFixed(1)}w` : `${Math.round(n / 100) / 10}k`
    })
    .join('/')
  return { text, neg: last !== null && last < 0 }
})
</script>

<template>
  <span class="yfn-spark" :title="titleText">
    <svg :width="W" :height="H" :viewBox="`0 0 ${W} ${H}`" aria-hidden="true">
      <line
        x1="2"
        :x2="W - 2"
        :y1="scale.zeroY.toFixed(1)"
        :y2="scale.zeroY.toFixed(1)"
        :stroke="palette.border"
        stroke-width="1"
        stroke-dasharray="2,2"
      />
      <polyline
        v-if="scale.polyPoints"
        :points="scale.polyPoints"
        fill="none"
        :stroke="palette.info"
        stroke-width="1.5"
      />
      <circle
        v-for="(v, idx) in arr"
        :key="idx"
        :cx="scale.xOf(idx).toFixed(1)"
        :cy="isBadNum(v) ? scale.zeroY.toFixed(1) : scale.yOf(Number(v)).toFixed(1)"
        :r="isBadNum(v) ? 2 : 2.8"
        :fill="isBadNum(v) ? palette.surface : Number(v) >= 0 ? palette.pos : palette.neg"
        :stroke="isBadNum(v) ? palette.neutral : 'none'"
        :stroke-width="isBadNum(v) ? 1 : 0"
      />
    </svg>
    <span v-if="showNums" class="yfn-spark-txt" :class="{ 'yfn-num-neg': numTag.neg }">{{ numTag.text }}</span>
  </span>
</template>
