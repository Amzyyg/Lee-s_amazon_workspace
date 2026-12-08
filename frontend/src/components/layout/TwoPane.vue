<script setup lang="ts">
// Master list / right detail split. Uses v-show so neither pane unmounts across breakpoint transitions.
import { computed } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'

const props = defineProps<{ detailActive: boolean; listLabel: string; detailLabel: string }>()

const bp = useBreakpoint()
const single = computed(() => bp.below('md'))
const showList = computed(() => !single.value || !props.detailActive)
const showDetail = computed(() => !single.value || props.detailActive)
</script>

<template>
  <div class="two-pane" :class="{ 'two-pane--single': single }">
    <aside v-show="showList" class="two-pane__list" :aria-label="listLabel">
      <slot name="list" />
    </aside>
    <section v-show="showDetail" class="two-pane__detail" :aria-label="detailLabel">
      <slot name="detail" />
    </section>
  </div>
</template>

<style scoped>
.two-pane {
  display: grid;
  grid-template-columns: var(--yfn-catalog-w) minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}

.two-pane--single {
  grid-template-columns: minmax(0, 1fr);
}

.two-pane__list {
  position: sticky;
  top: var(--yfn-space-2);
  max-height: calc(100vh - var(--yfn-topbar-h) - var(--yfn-space-6));
  overflow: auto;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  padding: 8px;
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.two-pane--single .two-pane__list {
  position: static;
  max-height: none;
}

.two-pane__detail {
  min-width: 0;
}
</style>
