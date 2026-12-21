<script setup lang="ts">
// Expanded facts of one central run (SHARED_SERVICES_DESIGN.md 4.3): run id, requested weeks, progress only when
// the server sends it, all translated notes, missing source weeks and the full redacted error.
import { computed } from 'vue'
import { ElProgress as epProgress } from 'element-plus/es/components/progress/index'
import { t } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import type { RunRecord } from '../../types/operations'
import { errorLabel, noteLabel, periodFull } from '../operations/operationsFormat'
import 'element-plus/theme-chalk/el-progress.css'

registerLocalElementPlus(epProgress)

const props = defineProps<{ run: RunRecord }>()

const progressPercent = computed(() => {
  if (props.run.progress === null) return null
  const n = Number(props.run.progress)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n * 100))) : null
})
</script>

<template>
  <div class="mrd">
    <dl class="mrd__strip">
      <div class="mrd__cell">
        <dt>{{ t('ops.runs.runId') }}</dt>
        <dd class="od-mono">{{ run.runId }}</dd>
      </div>
      <div class="mrd__cell">
        <dt>{{ t('ops.runs.requestedWeeks', { n: run.requestedWeeks }) }}</dt>
        <dd class="yfn-num">
          {{ run.resolvedWindow ? t('ops.runs.window', { from: run.resolvedWindow.from, to: run.resolvedWindow.to }) : t('ops.runs.windowUnknown') }}
        </dd>
      </div>
      <div class="mrd__cell">
        <dt>{{ t('ops.runs.progress') }}</dt>
        <dd>
          <el-progress v-if="progressPercent !== null" :percentage="progressPercent" :stroke-width="6" />
          <span v-else class="yfn-muted">{{ t('ops.runs.progressUnknown') }}</span>
        </dd>
      </div>
    </dl>
    <p v-if="run.errorCode || run.errorMessage" class="mrd__error">
      <strong>{{ t('ops.runs.error') }}：</strong>
      <span v-if="run.errorCode">{{ errorLabel(run.errorCode) }}</span>
      <span v-if="run.errorMessage"> {{ run.errorMessage }}</span>
    </p>
    <div v-if="run.notes.length > 0" class="mrd__block">
      <span class="mrd__k">{{ t('ops.runs.notes') }}</span>
      <ul class="od-list">
        <li v-for="note in run.notes" :key="note">{{ noteLabel(note) }}</li>
      </ul>
    </div>
    <div v-if="run.missingWeeks.length > 0" class="mrd__block">
      <span class="mrd__k">{{ t('ops.runs.missingWeeks') }}</span>
      <ul class="od-list yfn-num">
        <li v-for="week in run.missingWeeks" :key="week.periodFrom + week.periodTo">{{ periodFull(week) }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.mrd {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
  white-space: normal;
}

.mrd__strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.mrd__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.mrd__cell dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.mrd__cell dd {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.mrd__block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.mrd__k {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.mrd__error {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
  overflow-wrap: anywhere;
}

@media (max-width: 640px) {
  .mrd__strip {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
