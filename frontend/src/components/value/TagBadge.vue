<script setup lang="ts">
import type { BadgeTone } from './badge'

withDefaults(defineProps<{ label: string; tone?: BadgeTone; title?: string | null }>(), { tone: 'neutral', title: null })
</script>

<template>
  <span class="badge" :class="`badge--${tone}`" :title="title ?? undefined">{{ label }}</span>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 1;
  white-space: nowrap;
}

.badge--neutral {
  background: var(--yfn-surface-sunken);
  border-color: var(--yfn-border);
  color: var(--yfn-gray-600);
}

.badge--info {
  background: var(--yfn-info-50);
  border-color: var(--yfn-info-border);
  color: var(--yfn-info-600);
}

.badge--success {
  background: var(--yfn-success-50);
  border-color: var(--yfn-success-border);
  color: var(--yfn-success-600);
}

.badge--warning {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-warning-600);
}

.badge--danger {
  background: var(--yfn-danger-50);
  border-color: var(--yfn-danger-border);
  color: var(--yfn-danger-600);
}

.badge--brand {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-600);
}

.badge--whatif {
  background: var(--yfn-whatif-50);
  border-color: var(--yfn-whatif-100);
  color: var(--yfn-whatif-600);
}
</style>
