<script setup lang="ts">
// Offer chips of one product: coupon green, promotion / lightning / limited-time deal red, other badges neutral.
// Source strings are cleaned to plain words (HTML / CSS fragments never render); a missing offer renders nothing at all.
import { computed } from 'vue'
import type { AmzProduct } from '../../../types/amazonMonitor'
import { offerChips } from './amazonMonitorModel'

const props = withDefaults(defineProps<{ product: AmzProduct; wrap?: boolean }>(), { wrap: false })
const chips = computed(() => offerChips(props.product))
const full = (label: string, text: string): string => (label && text ? `${label} · ${text}` : label || text)
</script>

<template>
  <ul v-if="chips.length > 0" class="of" :class="{ 'of--wrap': wrap }">
    <li v-for="(chip, index) in chips" :key="`${chip.kind}-${index}`" class="of__chip" :class="`of__chip--${chip.kind}`" :title="full(chip.label, chip.text)">
      <span v-if="chip.kind === 'deal'" class="of__bolt" aria-hidden="true">⚡</span>
      <strong v-if="chip.label" class="of__label">{{ chip.label }}</strong>
      <span v-if="chip.text" class="of__text">{{ chip.text }}</span>
    </li>
  </ul>
</template>

<style scoped>
.of { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.of--wrap { flex-flow: row wrap; }
.of__chip { display: inline-flex; align-items: baseline; gap: 3px; max-width: 100%; min-width: 0; padding: 0 5px; border: 1px solid transparent; border-radius: var(--yfn-radius-sm); font-size: 10.5px; line-height: 15px; }
.of__label { flex: 0 0 auto; font-weight: var(--yfn-fw-semibold); }
.of__text { overflow: hidden; min-width: 0; text-overflow: ellipsis; white-space: nowrap; }
.of__bolt { flex: 0 0 auto; font-size: 9.5px; }
.of__chip--coupon { border-color: var(--yfn-success-border); background: var(--yfn-success-50); color: var(--yfn-trend-up-fg); }
.of__chip--promotion, .of__chip--deal { border-color: var(--yfn-danger-border); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.of__chip--deal { background: var(--yfn-danger-600); border-color: var(--yfn-danger-600); color: var(--yfn-text-inverse); }
.of__chip--badge { border-color: var(--yfn-border); background: var(--yfn-surface-sunken); color: var(--yfn-text-body); }
</style>
