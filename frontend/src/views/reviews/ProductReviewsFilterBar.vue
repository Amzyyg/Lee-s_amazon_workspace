<script setup lang="ts">
// Dense Product Reviews filter bar: labels with inline controls in one wrapping row, actions pushed right.
// Same contract as the other workbench bars: draft / apply / discard / reset, Ctrl or Cmd + Enter applies,
// and a validation issue blocks Apply while the issue list stays below the row.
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
  <div class="rv-bar" role="search" :aria-label="t('nav.productReviews')" @keydown="onKeydown">
    <div class="rv-bar__row">
      <slot />
      <div class="rv-bar__actions">
        <span v-if="dirty" class="rv-bar__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ applyLabel }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length > 0" class="rv-bar__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>
