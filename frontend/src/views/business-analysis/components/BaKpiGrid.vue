<script setup lang="ts">
import { BA_TONE_WORDS } from '../baColors'
import type { BaKpiItem } from '../baUiTypes'
import BaBadge from './BaBadge.vue'

defineProps<{
  items: readonly BaKpiItem[]
}>()

const emit = defineEmits<{
  select: [item: BaKpiItem, index: number]
}>()

function onTileClick(item: BaKpiItem, index: number): void {
  if (!item.onClick && !item.clickable) return
  item.onClick?.()
  emit('select', item, index)
}
</script>

<template>
  <div class="yfn-kpis">
    <div
      v-for="(it, idx) in items"
      :key="it.key ?? `${it.label}-${idx}`"
      class="yfn-kpi"
      :class="[
        it.tone ? `yfn-kpi--${it.tone}` : '',
        it.onClick || it.clickable ? 'is-clickable' : '',
        it.selected ? 'is-selected' : '',
      ]"
      :role="it.onClick || it.clickable ? 'button' : undefined"
      :tabindex="it.onClick || it.clickable ? 0 : undefined"
      :aria-pressed="it.onClick || it.clickable ? Boolean(it.selected) : undefined"
      @click="onTileClick(it, idx)"
      @keydown.enter.prevent="onTileClick(it, idx)"
      @keydown.space.prevent="onTileClick(it, idx)"
    >
      <div class="yfn-kpi-top">
        <span class="yfn-kpi-label">{{ it.label }}</span>
        <BaBadge
          v-if="it.statusWord || it.tone"
          :text="it.statusWord || (it.tone ? BA_TONE_WORDS[it.tone] : '指标')"
          :tone="it.tone"
        />
      </div>
      <div class="yfn-kpi-value">{{ it.value == null ? '—' : String(it.value) }}</div>
      <div v-if="it.sub" class="yfn-kpi-sub">{{ it.sub }}</div>
    </div>
  </div>
</template>
