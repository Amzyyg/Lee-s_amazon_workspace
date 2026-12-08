<script setup lang="ts">
// Head of one band or panel: title, the question it answers, the source it reads, its own state and data time.
// Controls that belong to the band (currency line, measure switch) go in the default slot.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import type { BadgeTone } from '../../components/value/badge'
import { t, type MessageKey } from '../../i18n'
import type { OverviewBlockState } from '../../types/overview'

const props = defineProps<{
  headingId: string
  title: string
  hint: string
  source?: string | null
  /** Block state; the badge is hidden for `available` and when no state is given. */
  state?: OverviewBlockState | null
  asOf?: string | null
  asOfLabel?: string | null
  /** Heading level: bands use h2, panels inside a band use h3. */
  level?: 2 | 3
}>()

const badge = computed<{ tone: BadgeTone; labelKey: MessageKey } | null>(() => {
  switch (props.state) {
    case 'partial':
      return { tone: 'warning', labelKey: 'overview.state.partial' }
    case 'empty':
      return { tone: 'info', labelKey: 'overview.state.empty' }
    case 'unavailable':
      return { tone: 'neutral', labelKey: 'overview.state.unavailable' }
    default:
      return null
  }
})
</script>

<template>
  <header class="ov-head">
    <div class="ov-head__titles">
      <component :is="level === 3 ? 'h3' : 'h2'" :id="headingId" class="ov-head__title" :class="{ 'ov-head__title--panel': level === 3 }">
        {{ title }}
      </component>
    </div>
    <div v-if="badge || $slots.default" class="ov-head__side">
      <div v-if="badge" class="ov-head__meta">
        <TagBadge :tone="badge.tone" :label="t(badge.labelKey)" />
      </div>
      <div v-if="$slots.default" class="ov-head__controls">
        <slot />
      </div>
    </div>
  </header>
</template>
