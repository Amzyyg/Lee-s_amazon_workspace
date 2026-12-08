<script setup lang="ts">
// Compact ERP pager with full count. Count null = "count unavailable" with prev/next only.
import { computed } from 'vue'
import { t } from '../../i18n'
import { PAGE_SIZES } from '../../types/common'
import { formatCount } from '../../utils/format'

const props = withDefaults(
  defineProps<{
    page: number
    pageSize: number
    count: number | null
    rowsOnPage: number
    pageSizes?: readonly number[]
    disabled?: boolean
    countText?: string | null
  }>(),
  { pageSizes: () => PAGE_SIZES, disabled: false, countText: null },
)

const emit = defineEmits<{ 'update:page': [value: number]; 'update:pageSize': [value: number] }>()

const sizes = computed(() => [...props.pageSizes])
const hasNextUnknown = computed(() => props.rowsOnPage >= props.pageSize)

function onPage(value: number): void {
  emit('update:page', value)
}

function onSize(value: number): void {
  emit('update:pageSize', value)
}

function onSizeSelect(value: number | string): void {
  emit('update:pageSize', Number(value))
}
</script>

<template>
  <div class="pager">
    <template v-if="count !== null">
      <span class="pager__count yfn-num">{{ countText ?? t('pager.count', { count: formatCount(count) ?? '' }) }}</span>
      <el-pagination
        :current-page="page"
        :page-size="pageSize"
        :total="count"
        :page-sizes="sizes"
        :disabled="disabled"
        layout="sizes, prev, pager, next"
        size="small"
        background
        @update:current-page="onPage"
        @update:page-size="onSize"
      />
    </template>
    <template v-else>
      <span class="pager__count">{{ t('pager.countUnavailable') }}</span>
      <el-select :model-value="pageSize" size="small" class="pager__size" :aria-label="t('pager.pageSize')" @update:model-value="onSizeSelect">
        <el-option v-for="size in sizes" :key="size" :label="t('pager.perPage', { size })" :value="size" />
      </el-select>
      <el-button size="small" :disabled="disabled || page <= 1" @click="onPage(page - 1)">{{ t('pager.prev') }}</el-button>
      <span class="yfn-num">{{ t('pager.page', { page }) }}</span>
      <el-button size="small" :disabled="disabled || !hasNextUnknown" @click="onPage(page + 1)">{{ t('pager.next') }}</el-button>
    </template>
  </div>
</template>

<style scoped>
.pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
  padding: 5px 0;
  min-width: 0;
  max-width: 100%;
}

.pager__count {
  margin-right: auto;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-secondary);
  font-variant-numeric: tabular-nums;
}

.pager__size {
  width: 102px;
}

.pager :deep(.el-pagination) {
  max-width: 100%;
  flex-wrap: wrap;
  justify-content: flex-end;
  row-gap: 6px;
}

.pager :deep(.el-pagination__sizes) {
  margin-right: 6px;
}
</style>
