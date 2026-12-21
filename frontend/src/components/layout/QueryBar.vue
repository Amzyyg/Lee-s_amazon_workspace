<script setup lang="ts">
// Compact ERP query bar: preserves draft input instances (`v-show`), validation blocking, and explicit Apply / Ctrl+Enter semantics.
import { computed, ref, useSlots } from 'vue'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'

const props = defineProps<{ dirty: boolean; issues: QueryIssue[]; loading?: boolean; summary?: string }>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()
const slots = useSlots()
const moreOpen = ref(false)
const hasMore = computed(() => Boolean(slots.more))
const applyLabel = computed(() => (props.dirty ? t('query.apply') : t('query.rerun')))
const blocked = computed(() => props.issues.length > 0)

function onApply(): void {
  if (blocked.value) return
  emit('apply')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    onApply()
  }
}
</script>

<template>
  <div class="qb yfn-qf-inline" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="qb__row">
      <div class="qb__fields">
        <slot name="primary" />
        <div v-if="hasMore" v-show="moreOpen" class="qb__more"><slot name="more" /></div>
        <button
          v-if="hasMore"
          type="button"
          class="qb__more-toggle"
          :aria-expanded="moreOpen"
          @click="moreOpen = !moreOpen"
        >{{ moreOpen ? t('query.lessFilters') : t('query.moreFilters') }}</button>
      </div>
      <div class="qb__actions">
        <span v-if="dirty" class="qb__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" size="small" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button size="small" @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button size="small" type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ applyLabel }}</el-button>
      </div>
    </div>
    <p v-if="summary" class="qb__summary">{{ summary }}</p>
    <ul v-if="issues.length > 0" class="qb__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>

<style scoped>
.qb {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 10px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.qb__row,
.qb__fields,
.qb__more,
.qb__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 9px;
  min-width: 0;
}

.qb__fields {
  flex: 0 1 auto;
}

.qb__more {
  display: contents;
}

.qb__actions {
  margin-left: auto;
  gap: 6px;
}

.qb__more-toggle {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.qb__more-toggle:hover {
  background: var(--yfn-brand-100);
}

.qb__more-toggle:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
}

.qb__dirty {
  padding: 1px 7px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
}

.qb__summary {
  margin: 0;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.qb__issues {
  margin: 0;
  padding: 5px 10px 5px 22px;
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
}

@media (max-width: 767px) {
  .qb__actions {
    width: 100%;
    margin-left: 0;
  }
}
</style>
