<script setup lang="ts">
// Global collection summary badge (read-only). Never starts a collection.
import { computed, onMounted, onUnmounted } from 'vue'
import { t } from '../../i18n'
import { useCollectionStore } from '../../stores/collection'

const collection = useCollectionStore()

onMounted(() => collection.startPolling())
onUnmounted(() => collection.stopPolling())

const label = computed(() => {
  const { kind, count } = collection.summary
  switch (kind) {
    case 'active':
      return t('collection.pill.active', { count })
    case 'backfill':
      return t('collection.pill.backfill')
    case 'idle':
      return t('collection.pill.idle')
    case 'unavailable':
      return t('collection.pill.unavailable')
    case 'error':
      return t('collection.pill.error')
    case 'checking':
    default:
      return t('collection.pill.checking')
  }
})
</script>

<template>
  <RouterLink :to="{ name: 'collection' }" class="pill" :class="`pill--${collection.summary.kind}`">
    <span class="pill__dot" aria-hidden="true" />
    <span class="pill__text">{{ label }}</span>
  </RouterLink>
</template>

<style scoped>
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 23px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-sunken);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.pill:hover {
  background: var(--yfn-table-row-hover);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
  text-decoration: none;
}

.pill__dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--yfn-gray-400);
}

.pill--active {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-600);
}

.pill--active .pill__dot {
  background: var(--yfn-dot-info);
  box-shadow: var(--yfn-dot-info-ring);
}

.pill--backfill {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-warning-600);
}

.pill--backfill .pill__dot {
  background: var(--yfn-dot-warn);
  box-shadow: var(--yfn-dot-warn-ring);
}

.pill--idle {
  background: var(--yfn-success-50);
  border-color: var(--yfn-success-border);
  color: var(--yfn-success-600);
}

.pill--idle .pill__dot {
  background: var(--yfn-dot-ok);
  box-shadow: var(--yfn-dot-ok-ring);
}

.pill--error {
  background: var(--yfn-danger-50);
  border-color: var(--yfn-danger-border);
  color: var(--yfn-danger-600);
}

.pill--error .pill__dot {
  background: var(--yfn-dot-err);
  box-shadow: var(--yfn-dot-err-ring);
}

@media (max-width: 639px) {
  .pill__text {
    max-width: 112px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
</style>
