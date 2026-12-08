<script setup lang="ts">
// "Execution limits" section of /agent/settings: three per-message limits, each with its own explicit Unlimited toggle.
// Presentational only: the draft lives in useAgentRunLimits and nothing here saves except the explicit "Save limits" button.
import { computed } from 'vue'
import { t } from '../../i18n'
import { DEFAULT_RUN_LIMITS, RUN_LIMIT_BOUNDS, RUN_LIMIT_KEYS, type RunLimitKey, type RunLimits } from '../../types/agent'
import { RUN_LIMIT_HINT_KEYS, RUN_LIMIT_LABEL_KEYS, RUN_LIMIT_UNIT_KEYS, type RunLimitIssue, type RunLimitsDraft } from './agentRunLimits'
import AgentFormField from './AgentFormField.vue'

const props = defineProps<{
  draft: RunLimitsDraft
  /** Limits as persisted by the service (null = unlimited). */
  savedLimits: Readonly<RunLimits>
  issues: readonly RunLimitIssue[]
  dirty: boolean
  saving: boolean
  canSave: boolean
  /** The page is loading/saving/testing: every control is disabled. */
  locked: boolean
  error: string
  savedOk: boolean
}>()
const emit = defineEmits<{
  value: [key: RunLimitKey, value: string]
  unlimited: [key: RunLimitKey, unlimited: boolean]
  save: []
  restore: []
}>()

const num = (value: number): string => value.toLocaleString('en-US')
const bounds = (key: RunLimitKey): { min: string; max: string } => ({ min: num(RUN_LIMIT_BOUNDS[key].min), max: num(RUN_LIMIT_BOUNDS[key].max) })
const fieldId = (key: RunLimitKey): string => `agent-limit-${key}`
const invalid = (key: RunLimitKey): boolean => props.issues.some((issue) => issue.field === key)
const issueText = (issue: RunLimitIssue): string => t('agent.limits.err.range', { label: t(RUN_LIMIT_LABEL_KEYS[issue.field]), ...bounds(issue.field) })

const savedSummary = computed(() => {
  const saved = props.savedLimits
  const part = (value: number | null, key: 'agent.limits.currentReads' | 'agent.limits.currentSteps' | 'agent.limits.currentTimeout'): string =>
    value === null ? t('agent.limits.unlimited') : t(key, { n: num(value) })
  return t('agent.limits.current', {
    reads: part(saved.maxBusinessReads, 'agent.limits.currentReads'),
    steps: part(saved.maxModelSteps, 'agent.limits.currentSteps'),
    seconds: part(saved.timeoutSeconds, 'agent.limits.currentTimeout'),
  })
})
const defaultsNote = computed(() =>
  t('agent.limits.note', { reads: num(DEFAULT_RUN_LIMITS.maxBusinessReads!), steps: num(DEFAULT_RUN_LIMITS.maxModelSteps!), seconds: num(DEFAULT_RUN_LIMITS.timeoutSeconds!) }),
)
</script>

<template>
  <section data-agent="run-limits" :aria-label="t('agent.limits.title')">
    <p class="fine">{{ savedSummary }} <span v-if="dirty" class="tag warn">{{ t('agent.limits.unsaved') }}</span></p>
    <p class="fine">{{ defaultsNote }}</p>
    <div v-for="key in RUN_LIMIT_KEYS" :key="key">
      <AgentFormField :for="fieldId(key)" :label="t(RUN_LIMIT_LABEL_KEYS[key])" :error="invalid(key) ? issueText(issues.find(issue=>issue.field===key)!) : ''">
        <div class="actions"><input :id="fieldId(key)" class="input" :value="draft[key].unlimited ? '' : draft[key].value" :disabled="locked || draft[key].unlimited" :placeholder="draft[key].unlimited ? t('agent.limits.unlimited') : ''" inputmode="numeric" maxlength="9" autocomplete="off" :aria-invalid="invalid(key) ? 'true' : 'false'" :aria-describedby="`${fieldId(key)}-hint`" @input="emit('value',key,($event.target as HTMLInputElement).value)"/><span class="fine">{{ t(RUN_LIMIT_UNIT_KEYS[key]) }}</span></div>
        <label class="check-row"><input type="checkbox" :checked="draft[key].unlimited" :disabled="locked" :aria-label="t('agent.limits.unlimitedFor',{label:t(RUN_LIMIT_LABEL_KEYS[key])})" @change="emit('unlimited',key,($event.target as HTMLInputElement).checked)"/>{{ t('agent.limits.unlimited') }}</label>
        <p :id="`${fieldId(key)}-hint`" class="hint">{{ t(RUN_LIMIT_HINT_KEYS[key],bounds(key)) }}</p>
      </AgentFormField>
    </div>
    <p class="banner">{{ t('agent.limits.risk') }}</p><p class="fine">{{ t('agent.limits.scope') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="savedOk" class="notice-text" role="status">{{ t('agent.limits.saved') }}</p>
    <div class="actions"><button type="button" class="btn primary" :disabled="!canSave" @click="emit('save')">{{ saving ? t('agent.action.loading') : t('agent.limits.save') }}</button><button type="button" class="btn" :disabled="locked" @click="emit('restore')">{{ t('agent.limits.restore') }}</button></div><p class="fine">{{ t('agent.limits.restoreNote') }}</p>
  </section>
</template>
