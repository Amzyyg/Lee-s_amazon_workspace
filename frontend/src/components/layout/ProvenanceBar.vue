<script setup lang="ts">
// Compact provenance strip: non-default currency, record count, non-complete status, and warnings.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ResponseMeta } from '../../types/common'
import { formatCount } from '../../utils/format'
import TagBadge from '../value/TagBadge.vue'

const props = defineProps<{ meta: ResponseMeta | null; count?: number | null }>()

const countText = computed(() => (props.count === undefined ? null : formatCount(props.count)))
const isIncomplete = computed(() => props.meta !== null && props.meta.completeness !== 'complete')
const hasContent = computed(
  () =>
    props.meta !== null &&
    (countText.value !== null || props.meta.currency !== null || isIncomplete.value || props.meta.warnings.length > 0),
)

const completenessTone = computed(() => {
  switch (props.meta?.completeness) {
    case 'partial':
      return 'warning' as const
    default:
      return 'neutral' as const
  }
})

const completenessLabel = computed(() => {
  switch (props.meta?.completeness) {
    case 'partial':
      return t('provenance.partial')
    case 'unavailable':
      return t('provenance.unavailable')
    default:
      return ''
  }
})
</script>

<template>
  <div v-if="meta && hasContent" class="prov" :aria-label="t('provenance.region')">
    <span v-if="meta.currency !== null" class="prov__item">
      <span class="prov__k">{{ t('provenance.currency') }}</span>
      <span>{{ meta.currency }}</span>
    </span>
    <span v-if="countText !== null" class="prov__item">
      <span class="prov__k">{{ t('provenance.count') }}</span>
      <span class="yfn-num">{{ countText }}</span>
    </span>
    <TagBadge v-if="isIncomplete" :tone="completenessTone" :label="completenessLabel" />
    <el-popover v-if="meta.warnings.length > 0" trigger="click" placement="bottom-start" :width="360">
      <template #reference>
        <button type="button" class="prov__warn">{{ t('provenance.warnings', { count: meta.warnings.length }) }}</button>
      </template>
      <ul class="prov__warn-list">
        <li v-for="(warning, index) in meta.warnings" :key="index">{{ warning }}</li>
      </ul>
    </el-popover>
  </div>
</template>

<style scoped>
.prov {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.prov__item {
  display: inline-flex;
  gap: 4px;
  align-items: baseline;
  min-width: 0;
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure);
  color: var(--yfn-text-body);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
}

.prov__k {
  color: var(--yfn-text-muted);
  font-weight: var(--yfn-fw-medium);
}

.prov__warn {
  padding: 1px 7px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font: inherit;
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
  cursor: pointer;
}

.prov__warn-list {
  margin: 0;
  padding-left: 16px;
  font-size: var(--yfn-fs-sm);
}
</style>
