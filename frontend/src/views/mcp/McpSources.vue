<script setup lang="ts">
import type { CatalogSource } from './catalog'
defineProps<{ ids: string[]; sources: CatalogSource[] }>()
</script>

<template>
  <span class="sources">
    <template v-for="(id, index) in ids" :key="index">
      <a v-if="sources.find(source => source.id === id)" class="sources__chip sources__link yfn-mono" :href="sources.find(source => source.id === id)!.url" target="_blank" rel="noopener noreferrer" :title="sources.find(source => source.id === id)!.title">{{ id }}</a>
      <span v-else class="sources__chip yfn-mono">{{ id }}</span>
    </template>
  </span>
</template>

<style scoped>
.sources {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  overflow-wrap: anywhere;
}

.sources__chip {
  display: inline-flex;
  align-items: center;
  padding: 0 5px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  line-height: 16px;
  color: var(--yfn-text-secondary);
}

.sources__link {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-semibold);
}

.sources__link:hover {
  background: var(--yfn-brand-100);
  color: var(--yfn-brand-700);
  text-decoration: none;
}
</style>
