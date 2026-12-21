<script setup lang="ts">
// Run lifecycle stepper (AC-COL-06): pending > queued > running > succeeded | partial | failed.
import { computed } from 'vue'
import { ElProgress as epProgress } from 'element-plus/es/components/progress/index'
import { t, type MessageKey } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import type { CollectionRun, RunState } from '../../types/collection'
import { formatTimestamp } from '../../utils/format'
import 'element-plus/theme-chalk/el-progress.css'

registerLocalElementPlus(epProgress)

const props = defineProps<{ run: CollectionRun }>()

const STEPS: readonly RunState[] = ['pending', 'queued', 'running']
const terminal = computed(() => (['succeeded', 'partial', 'failed'] as RunState[]).includes(props.run.state))
const currentIndex = computed(() => (terminal.value ? STEPS.length : STEPS.indexOf(props.run.state)))
const progressPercent = computed(() => {
  if (props.run.progress === null) return null
  const n = Number(props.run.progress)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n * 100))) : null
})
const stateKey = (state: RunState): MessageKey => `runState.${state}` as MessageKey
</script>

<template>
  <div class="rl">
    <div class="rl__top">
      <ol class="rl__steps" :aria-label="t('collection.lifecycle')">
        <li
          v-for="(step, index) in STEPS"
          :key="step"
          class="rl__step"
          :class="{ 'rl__step--done': index < currentIndex, 'rl__step--current': index === currentIndex }"
          :aria-current="index === currentIndex ? 'step' : undefined"
        >
          {{ t(stateKey(step)) }}
        </li>
        <li
          class="rl__step rl__step--final"
          :class="{ [`rl__step--${run.state}`]: terminal, 'rl__step--current': terminal }"
          :aria-current="terminal ? 'step' : undefined"
        >
          <span v-if="terminal" aria-hidden="true">{{ run.state === 'succeeded' ? '✓ ' : run.state === 'partial' ? '⚠ ' : '✕ ' }}</span>{{ terminal ? t(stateKey(run.state)) : t('collection.outcomePending') }}
        </li>
      </ol>
      <div class="rl__progress">
        <el-progress
          v-if="progressPercent !== null"
          :percentage="progressPercent"
          :status="run.state === 'failed' ? 'exception' : run.state === 'succeeded' ? 'success' : run.state === 'partial' ? 'warning' : undefined"
          :stroke-width="6"
        />
        <span v-else class="yfn-muted rl__prog-unknown">{{ t('collection.progressUnknown') }}</span>
      </div>
    </div>
    <dl class="rl__times">
      <div class="rl__cell"><dt>{{ t('collection.requestedAt') }}</dt><dd class="yfn-num">{{ formatTimestamp(run.requestedAt) ?? t('status.timeUnknown') }}</dd></div>
      <div class="rl__cell"><dt>{{ t('collection.startedAt') }}</dt><dd class="yfn-num">{{ formatTimestamp(run.startedAt) ?? t('collection.notStarted') }}</dd></div>
      <div class="rl__cell"><dt>{{ t('collection.finishedAt') }}</dt><dd class="yfn-num">{{ formatTimestamp(run.finishedAt) ?? t('collection.notFinished') }}</dd></div>
      <div class="rl__cell"><dt>{{ t('collection.runId') }}</dt><dd class="yfn-mono">{{ run.runId }}</dd></div>
      <!-- v1.2 (DESIGN_APPROVAL_V1_2 4.5): the window the server resolved for THIS run; never computed by the client. -->
      <div class="rl__cell">
        <dt>{{ t('collection.runWindow') }}</dt>
        <dd class="yfn-num">
          {{ run.window ? t('collection.runWindowValue', { start: run.window.start, end: run.window.end }) : t('collection.runWindowUnknown') }}
        </dd>
      </div>
    </dl>
    <p v-if="run.errorSummary" class="rl__error" role="alert">{{ run.errorSummary }}</p>
    <ul v-if="run.warnings.length > 0" class="rl__warnings">
      <li v-for="(warning, index) in run.warnings" :key="index">{{ warning }}</li>
    </ul>
  </div>
</template>

<style scoped>
.rl {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.rl__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
}

.rl__steps {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rl__step {
  padding: 1px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  line-height: 18px;
  color: var(--yfn-text-muted);
}

.rl__step--done {
  color: var(--yfn-text-secondary);
  background: var(--yfn-surface-sunken);
}

.rl__step--current {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-bold);
}

.rl__step--succeeded {
  border-color: var(--yfn-success-border);
  color: var(--yfn-success-600);
  background: var(--yfn-success-50);
}

.rl__step--partial {
  border-color: var(--yfn-warning-border);
  color: var(--yfn-warning-600);
  background: var(--yfn-warning-50);
}

.rl__step--failed {
  border-color: var(--yfn-danger-border);
  color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
}

.rl__progress {
  flex: 0 1 220px;
  min-width: 140px;
}

.rl__prog-unknown {
  font-size: var(--yfn-fs-xs);
}

.rl__times {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(156px, 1fr));
  gap: 6px;
  margin: 0;
}

.rl__cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 5px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-left: 3px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  min-width: 0;
}

.rl__times dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.rl__times dd {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.rl__error {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.rl__warnings {
  margin: 0;
  padding-left: 16px;
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}
</style>
