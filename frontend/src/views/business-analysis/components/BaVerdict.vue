<script setup lang="ts">
import { BA_TONE_WORDS } from '../baColors'
import BaBadge from './BaBadge.vue'

withDefaults(
  defineProps<{
    text?: string
    tone?: 'pos' | 'warn' | 'neg'
    statusText?: string
    stepLabel?: string
    meta?: string
  }>(),
  {
    tone: 'pos',
    stepLabel: '1 · 一句话结论',
  },
)
</script>

<template>
  <section class="yfn-verdict" :class="tone ? `yfn-verdict--${tone}` : ''">
    <div class="yfn-verdict-head">
      <div class="yfn-verdict-tags">
        <span class="yfn-step-tag">{{ stepLabel }}</span>
        <BaBadge :text="statusText || BA_TONE_WORDS[tone]" :tone="tone" />
      </div>
      <span v-if="meta" class="yfn-note">{{ meta }}</span>
    </div>
    <div class="yfn-verdict-text">
      <slot>{{ text }}</slot>
    </div>
  </section>
</template>
