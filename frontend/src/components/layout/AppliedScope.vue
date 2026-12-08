<script setup lang="ts">
// Applied scope chips built from the server queryEcho, showing non-default filters and comparison periods.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ComparisonMeta } from '../../types/common'
import type { ScopeChip } from './scope'

const props = defineProps<{
  chips: ScopeChip[]
  comparison?: ComparisonMeta | null
  /** True when the chips come from the client request because no response exists yet. */
  provisional?: boolean
}>()

const visibleChips = computed(() => {
  const defaultValues = new Set([t('filter.all'), t('options.all')])
  return props.chips.filter((chip) => !defaultValues.has(chip.value))
})

const hasComparison = computed(() => Boolean(props.comparison?.enabled))
</script>

<template>
  <div v-if="visibleChips.length > 0 || hasComparison" class="scope" :aria-label="t('scope.applied')">
    <ul v-if="visibleChips.length > 0" class="scope__chips">
      <li v-for="chip in visibleChips" :key="chip.label" class="scope__chip">
        <span class="scope__chip-label">{{ chip.label }}</span>
        <span class="scope__chip-value yfn-num">{{ chip.value }}</span>
      </li>
    </ul>
    <div v-if="comparison && comparison.enabled" class="scope__cmp">
      <template v-if="comparison.currentPeriod && comparison.previousPeriod">
        <span class="yfn-num">{{
          t('scope.comparisonPeriods', {
            currentStart: comparison.currentPeriod.start,
            currentEnd: comparison.currentPeriod.end,
            previousStart: comparison.previousPeriod.start,
            previousEnd: comparison.previousPeriod.end,
          })
        }}</span>
      </template>
      <template v-else>
        <span class="scope__cmp-warn">{{ comparison.unavailableReason ?? t('scope.comparisonUnavailable') }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.scope {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  font-size: var(--yfn-fs-xs);
}

.scope__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.scope__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  line-height: 17px;
}

.scope__chip-label {
  color: var(--yfn-text-muted);
}

.scope__chip-value {
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-semibold);
  overflow-wrap: anywhere;
}

.scope__cmp {
  color: var(--yfn-text-secondary);
}

.scope__cmp-warn {
  color: var(--yfn-warning-600);
  font-weight: var(--yfn-fw-medium);
}
</style>
