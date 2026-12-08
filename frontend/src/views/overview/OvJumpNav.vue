<script setup lang="ts">
// In-page jump strip. The page is one scrolling column of bands; this moves between them without touching the URL.
import { t } from '../../i18n'
import type { JumpItem } from './overviewMetrics'

defineProps<{ items: readonly JumpItem[] }>()

function go(id: string): void {
  const target = document.getElementById(id)
  if (target === null) return
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  target.focus({ preventScroll: true })
}
</script>

<template>
  <nav class="ov-jump" :aria-label="t('overview.jump.label')">
    <button v-for="item in items" :key="item.id" type="button" class="ov-jump__item" @click="go(item.id)">
      {{ t(item.labelKey) }}
    </button>
  </nav>
</template>
