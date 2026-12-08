<script setup lang="ts">
// What-if container: violet simulation border + explicit estimate banner. Used strictly for read-only simulations.
import { t } from '../../i18n'

defineProps<{ title: string }>()
</script>

<template>
  <section class="whatif" :aria-label="title">
    <header class="whatif__banner">
      <span class="whatif__tag">{{ t('whatIf.tag') }}</span>
      <div class="whatif__head-copy">
        <h2 class="whatif__title">{{ title }}</h2>
        <p class="whatif__text">{{ t('whatIf.banner') }}</p>
      </div>
    </header>
    <div class="whatif__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.whatif {
  border: 1.5px solid var(--yfn-whatif-600);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.whatif__banner {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  background: var(--yfn-whatif-hatch);
  border-bottom: 1px solid var(--yfn-whatif-100);
}

.whatif__tag {
  flex: 0 0 auto;
  padding: 2px 6px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-whatif-600);
  color: var(--yfn-text-inverse);
  font-size: 10.5px;
  font-weight: var(--yfn-fw-bold);
  text-transform: uppercase;
}

.whatif__head-copy {
  min-width: 0;
}

.whatif__title {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-whatif-600);
}

.whatif__text {
  margin: 1px 0 0;
  color: var(--yfn-gray-700);
  font-size: var(--yfn-fs-xs);
}

.whatif__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
}
</style>
