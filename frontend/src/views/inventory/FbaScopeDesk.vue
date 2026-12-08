<script setup lang="ts">
// Staged controls live here, not in the sheet. Toggling the desk never applies or discards a draft.
import { ref } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'

const props = defineProps<{ title: string; dirty: boolean; issues: QueryIssue[]; loading: boolean }>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()
const expanded = ref(!useBreakpoint().below('sm') || props.issues.length > 0)
function apply(): void {
  if (!props.loading && !props.issues.length) emit('apply')
}
</script>

<template>
  <details class="fbw-desk" :open="expanded" @toggle="expanded = ($event.currentTarget as HTMLDetailsElement).open">
    <summary class="fbw-desk__title">
      <span class="fbw-desk__title-main">
        <span class="fbw-desk__chev" aria-hidden="true" />
        <span>{{ title }}</span>
      </span>
      <span v-if="dirty" class="fbw-pending" role="status">{{ t('query.unapplied') }}</span>
    </summary>
    <div class="fbw-desk__panel" role="search" :aria-label="title" @keydown.ctrl.enter.prevent="apply" @keydown.meta.enter.prevent="apply">
      <div class="fbw-desk__row">
        <div class="fbw-desk__body"><slot /></div>
        <div class="fbw-desk__actions">
          <span v-if="dirty" class="fbw-pending" role="status">{{ t('query.unapplied') }}</span>
          <el-button v-if="dirty" size="small" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
          <el-button size="small" @click="emit('reset')">{{ t('query.reset') }}</el-button>
          <el-button size="small" type="primary" :disabled="issues.length > 0" :loading="loading" @click="apply">{{ dirty ? t('query.apply') : t('query.rerun') }}</el-button>
        </div>
      </div>
      <ul v-if="issues.length" class="fbw-issues" aria-live="polite">
        <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
      </ul>
    </div>
  </details>
</template>
