<script setup lang="ts">
// Identifier display: mono, middle-shortened for display only, full value copied (AC-DAT-11).
import { computed } from 'vue'
import { shortenMiddle } from '../../utils/format'
import CopyButton from './CopyButton.vue'
import ValueText from './ValueText.vue'

const props = withDefaults(
  defineProps<{ value: string | null; label: string; max?: number; copyable?: boolean; prefix?: string | null; iconCopy?: boolean }>(),
  { max: 22, copyable: true, prefix: null, iconCopy: false },
)

const display = computed(() => (props.value === null ? '' : shortenMiddle(props.value, props.max)))
</script>

<template>
  <span class="id">
    <span v-if="prefix" class="id__prefix">{{ prefix }}</span>
    <template v-if="value !== null">
      <span class="yfn-mono id__value" :title="value">{{ display }}</span>
      <CopyButton v-if="copyable" :text="value" :label="label" :icon="iconCopy" />
    </template>
    <ValueText v-else-if="value === null" state="null" />
  </span>
</template>

<style scoped>
.id {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
  min-width: 0;
  max-width: 100%;
}

.id__prefix {
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.id__value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
