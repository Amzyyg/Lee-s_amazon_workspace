<script setup lang="ts">
// Dense FBA filter bar: labels with inline controls in one wrapping row, actions pushed right.
// Same contract as QueryBar: draft / apply / discard / reset, Ctrl or Cmd + Enter applies, a validation
// issue blocks Apply, and the issue list stays below the row. The bottom-drawer variant is not used
// (fields wrap on narrow screens, as on the Sales and Advertising bars).
import { computed } from 'vue'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'

const props = defineProps<{ dirty: boolean; issues: QueryIssue[]; loading?: boolean }>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()

const blocked = computed(() => props.issues.length > 0)
const applyLabel = computed(() => (props.dirty ? t('query.apply') : t('query.rerun')))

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
  <div class="fb-bar" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="fb-bar__row">
      <slot />
      <div class="fb-bar__actions">
        <span v-if="dirty" class="fb-bar__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ applyLabel }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length > 0" class="fb-bar__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>
