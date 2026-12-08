<script setup lang="ts">
// Match type chip: one tone per kind, always with a readable label (colour is never the only signal).
// A technical record label ("Target expression (raw record)", TARGETING_EXPRESSION...) is not a business match type: the
// chip shows a dash like any absent match, and the recorded value stays available in the tooltip (evidence kept).
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { MatchKind } from '../../../types/adsWorkflow'
import { hasText, isTechnicalMatchLabel, matchDisplayText } from '../adsFormat'

// `neutral` renders the existing neutral gray chip (no per-kind colour) for a chip whose displayed value is absent (—).
const props = withDefaults(defineProps<{ kind: MatchKind; label?: string | null; raw?: string | null; none?: boolean; neutral?: boolean }>(), {
  label: null,
  raw: null,
  none: false,
  neutral: false,
})

const source = computed(() => (hasText(props.label) ? props.label : hasText(props.raw) ? props.raw : null))
const technical = computed(() => source.value !== null && isTechnicalMatchLabel(source.value))
// Known source labels/codes are shown localized; unknown real values stay verbatim. The raw value remains in the title.
const text = computed(() => {
  if (technical.value) return '—'
  if (source.value === null) return t(`ads.match.${props.kind}` as MessageKey)
  return matchDisplayText(source.value) ?? source.value
})
const title = computed(() => {
  const values = [props.label, props.raw].filter((value): value is string => hasText(value) && value !== text.value)
  const unique = [...new Set(values)]
  return unique.length > 0 ? unique.join(' · ') : undefined
})
</script>

<template>
  <span class="ads-mk" :class="[`ads-mk--${kind}`, { 'ads-mk--none': none || technical, 'ads-mk--neutral': neutral }]" :title="title"><span class="yfn-sr-only">{{ t('ads.match.label') }} </span>{{ text }}</span>
</template>
