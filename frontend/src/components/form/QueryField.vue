<script setup lang="ts">
// Compact labeled query field. Disabled reasons stay visible text; hints remain concise.
import { useId } from 'vue'

withDefaults(
  defineProps<{
    label: string
    reason?: string | null
    hint?: string | null
    width?: 'sm' | 'md' | 'lg' | 'xl'
  }>(),
  { reason: null, hint: null, width: 'md' },
)

const id = useId()
</script>

<template>
  <div class="qf" :class="`qf--${width}`">
    <label class="qf__label" :for="id">{{ label }}</label>
    <slot :id="id" />
    <p v-if="reason" class="qf__reason">{{ reason }}</p>
    <p v-else-if="hint" class="qf__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.qf {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.qf--sm {
  width: 112px;
}

.qf--md {
  width: 168px;
}

.qf--lg {
  width: 244px;
}

.qf--xl {
  width: 300px;
}

.yfn-qf-inline .qf {
  display: grid;
  grid-template-columns: auto minmax(0, var(--qf-w, 144px));
  align-items: center;
  column-gap: 6px;
  row-gap: 2px;
  width: auto;
  min-width: 0;
}

.yfn-qf-inline .qf--sm {
  --qf-w: 96px;
}

.yfn-qf-inline .qf--md {
  --qf-w: 136px;
}

.yfn-qf-inline .qf--lg {
  --qf-w: 192px;
}

.yfn-qf-inline .qf--xl {
  --qf-w: 280px;
}

.yfn-qf-inline .qf__label {
  white-space: nowrap;
}

.yfn-qf-inline .qf__reason,
.yfn-qf-inline .qf__hint {
  grid-column: 1 / -1;
}

.qf__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.qf__reason,
.qf__hint {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  line-height: var(--yfn-lh-tight);
}

.qf__reason {
  color: var(--yfn-warning-600);
}

.qf__hint {
  color: var(--yfn-text-muted);
}

.qf :deep(.el-select),
.qf :deep(.el-input),
.qf :deep(.el-date-editor) {
  width: 100%;
}

@media (max-width: 767px) {
  .yfn-qf-inline .qf {
    width: 100%;
    grid-template-columns: 78px minmax(0, 1fr);
  }
}
</style>
