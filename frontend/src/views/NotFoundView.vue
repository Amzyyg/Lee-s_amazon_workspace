<script setup lang="ts">
import PageFrame from '../components/layout/PageFrame.vue'
import StateNotice from '../components/state/StateNotice.vue'
import { t } from '../i18n'
</script>

<template>
  <PageFrame dense layout="platform" :title="t('notFound.title')">
    <section class="not-found__panel">
      <StateNotice kind="unavailable" :title="t('notFound.title')" :detail="t('notFound.detail')">
        <template #actions>
          <RouterLink class="not-found__return" :to="{ name: 'adv-campaigns' }">{{ t('notFound.home') }}</RouterLink>
        </template>
      </StateNotice>
    </section>
  </PageFrame>
</template>

<style scoped>
.not-found__panel {
  max-width: 640px;
  padding: var(--yfn-panel-pad);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.not-found__return {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 12px;
  border: 1px solid var(--yfn-brand-700);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-brand-600);
  color: var(--yfn-text-inverse);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.not-found__return:hover {
  background: var(--yfn-brand-700);
  border-color: var(--yfn-brand-800);
}

.not-found__return:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}
</style>
