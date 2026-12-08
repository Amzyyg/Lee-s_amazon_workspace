<script setup lang="ts">
// Merchandise toolbar shared by the shop and ASIN desks: literal search (title / ASIN / brand, max 100 characters), the
// local read time of the last successful read, and the gallery / table layout switch (layout is never part of a request).
import { computed } from 'vue'
import { t } from '../../../i18n'
import AmzSegmented from './AmzSegmented.vue'
import type { AmzLayout } from './amazonMonitorModel'

const MAX_QUERY = 100
const props = defineProps<{ draft: string; applied: string; layout: AmzLayout; readAt: string | null }>()
const emit = defineEmits<{ 'update:draft': [value: string]; apply: [q: string]; reset: []; 'update:layout': [value: AmzLayout] }>()
const tooLong = computed(() => props.draft.trim().length > MAX_QUERY)
const layoutOptions = computed(() => [
  { value: 'cards', label: t('amz.layout.cards') },
  { value: 'table', label: t('amz.layout.table') },
])
function submit(): void {
  if (!tooLong.value) emit('apply', props.draft.trim())
}
</script>

<template>
  <div class="mt">
    <form class="mt__search" role="search" :aria-label="t('amz.products.search')" @submit.prevent="submit">
      <el-input
        :model-value="draft"
        class="mt__q"
        clearable
        :maxlength="MAX_QUERY + 20"
        :placeholder="t('amz.products.searchPlaceholder')"
        :aria-label="t('amz.products.search')"
        :aria-invalid="tooLong || undefined"
        @update:model-value="emit('update:draft', String($event ?? ''))"
        @clear="emit('reset')"
      />
      <el-button native-type="submit" :disabled="tooLong">{{ t('amz.products.searchApply') }}</el-button>
      <el-button v-if="applied !== '' || draft !== ''" link @click="emit('reset')">{{ t('query.reset') }}</el-button>
      <span v-if="tooLong" class="mt__err" role="alert">{{ t('amz.products.searchTooLong', { max: MAX_QUERY }) }}</span>
    </form>
    <div class="mt__tools">
      <span v-if="readAt" class="mt__read">{{ t('amz.refresh.readAt', { time: readAt }) }}</span>
      <AmzSegmented :model-value="layout" :options="layoutOptions" :label="t('amz.layout.label')" hook="layout" @update:model-value="emit('update:layout', $event as AmzLayout)" />
    </div>
  </div>
</template>

<style scoped>
.mt { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; padding: 6px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.mt__search { display: flex; flex: 1 1 300px; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.mt__search :deep(.el-button + .el-button) { margin-left: 0; }
.mt__q { width: min(260px, 100%); }
.mt__err { color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); }
.mt__tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-left: auto; }
.mt__read { color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 767px) { .mt__search { flex-basis: 100%; } .mt__q { width: 100%; } .mt__tools { margin-left: 0; } }
</style>
