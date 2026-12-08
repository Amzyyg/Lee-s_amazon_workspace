<script setup lang="ts">
// Metric families (DESIGN.md 6.1). Google search interest is a family that is explicitly not connected, with the
// server reason; it never adds a series, axis, legend item or zero value.
import TagBadge from '../../../components/value/TagBadge.vue'
import { t } from '../../../i18n'
import type { MetricFamily } from '../../../types/operations'

defineProps<{ families: MetricFamily[] }>()

function stateLabel(family: MetricFamily): string {
  if (family.state === 'available') return t('ops.mt.family.available')
  return family.state === 'blocked' ? t('ops.mt.family.blocked') : t('ops.mt.family.notConnected')
}
</script>

<template>
  <ul class="mmf" :aria-label="t('ops.mt.family.label')">
    <li v-for="family in families" :key="family.family" class="mmf__chip" :class="{ 'mmf__chip--off': family.state !== 'available' }">
      <span class="mmf__name">{{ family.family === 'abaWeeklySearchVolume' ? t('ops.mt.family.aba') : t('ops.mt.family.google') }}</span>
      <TagBadge :tone="family.state === 'available' ? 'success' : 'neutral'" :label="stateLabel(family)" />
      <span v-if="family.family === 'abaWeeklySearchVolume' && family.state === 'available'" class="mmf__sub">{{ t('ops.mt.family.abaSub') }}</span>
      <span v-if="family.state !== 'available' && family.unavailableReason" class="mmf__reason">{{ family.unavailableReason }}</span>
      <span v-if="family.family === 'googleSearchInterest'" class="mmf__reason">{{ t('ops.mt.family.googleNote') }}</span>
    </li>
  </ul>
</template>

<style scoped>
.mmf {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mmf__chip {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
}

.mmf__chip--off {
  border-style: dashed;
  border-color: var(--od-unavailable-border);
  background: var(--od-unavailable-bg);
}

.mmf__name {
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-semibold);
}

.mmf__sub,
.mmf__reason {
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}
</style>
