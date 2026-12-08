<script setup lang="ts">
// The "day dock" of the shop / ASIN desks: a night identity band (target name, source identity, site, paused state) that
// carries the date control and the target switch, with an optional light footer (the shop change tabs). Presentational.
import { t } from '../../../i18n'

withDefaults(defineProps<{ title: string; identity?: string | null; site: string; paused?: boolean }>(), { identity: null, paused: false })
</script>

<template>
  <div class="dock">
    <header class="dock__bar">
      <div class="dock__id">
        <h2 class="dock__name" :title="title">{{ title }}</h2>
        <p class="dock__meta">
          <span v-if="identity" class="dock__mono">{{ identity }}</span>
          <span>{{ site }}</span>
          <span v-if="paused" class="dock__paused">{{ t('amz.target.disabledNote') }}</span>
        </p>
      </div>
      <slot name="date" />
      <div class="dock__switch"><slot name="switch" /></div>
    </header>
    <div v-if="$slots.footer" class="dock__foot"><slot name="footer" /></div>
  </div>
</template>

<style scoped>
.dock { overflow: hidden; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.dock__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-width: 0; padding: 7px 12px; background: var(--yfn-surface-head); color: var(--yfn-text-primary); }
.dock__id { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; margin-right: auto; }
.dock__name { display: inline-flex; align-items: center; gap: 6px; overflow: hidden; margin: 0; font-size: var(--yfn-panel-title-fs); font-weight: var(--yfn-fw-semibold); line-height: 1.3; color: var(--yfn-text-primary); text-overflow: ellipsis; white-space: nowrap; }
.dock__name::before { content: ''; flex: 0 0 3px; width: 3px; height: 12px; border-radius: 2px; background: var(--yfn-brand-600); }
.dock__meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); }
.dock__mono { padding: 0 6px; height: 18px; line-height: 18px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font-family: var(--yfn-font-table-mono); font-size: 11px; }
.dock__paused { padding: 0 6px; height: 18px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-weight: var(--yfn-fw-medium); line-height: 16px; }
.dock__switch { display: inline-flex; align-items: center; }
.dock__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; padding: 6px 12px; border-top: 1px solid var(--yfn-border); background: var(--yfn-surface-panel); }
@media (max-width: 560px) { .dock__bar, .dock__foot { padding: 6px 10px; } }
</style>
