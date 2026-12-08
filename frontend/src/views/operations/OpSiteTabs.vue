<script setup lang="ts">
// Compact horizontal site switcher; the route-bound selection event stays unchanged.
import { t } from '../../i18n'
import type { SiteCode, SiteRef } from '../../types/operations'

defineProps<{ sites: SiteRef[]; active: SiteCode | null }>()
const emit = defineEmits<{ select: [siteCode: SiteCode] }>()

function onChange(event: Event): void {
  emit('select', (event.target as HTMLSelectElement).value as SiteCode)
}

// Published labels may already carry the site code (e.g. "Germany DE"); append it only when absent as a whole token.
function optionText(site: SiteRef): string {
  const hasCode = site.label.toUpperCase().split(/[^A-Z0-9]+/).includes(site.siteCode.toUpperCase())
  return hasCode ? site.label : `${site.label} ${site.siteCode}`
}
</script>

<template>
  <div class="ost">
    <label class="ost__label" for="ops-site-select">{{ t('ops.sites.label') }}</label>
    <select id="ops-site-select" class="ost__select" :value="active ?? ''" @change="onChange">
      <option v-if="active === null" value="" disabled>{{ t('ops.sites.label') }}</option>
      <option v-for="site in sites" :key="site.siteCode" :value="site.siteCode">{{ optionText(site) }}</option>
    </select>
  </div>
</template>

<style scoped>
.ost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
}
.ost__label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}
.ost__select {
  width: 108px;
  min-width: 0;
  max-width: 100%;
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}
.ost__select:hover {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
}
.ost__select:focus-visible {
  outline: none;
  border-color: var(--yfn-brand-600);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-brand-focus-glow);
}
</style>
