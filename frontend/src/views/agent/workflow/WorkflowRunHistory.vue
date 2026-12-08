<script setup lang="ts">
// Historic runs of a task (newest first) with their frozen model selection, real phase/status, error and produced files. Earlier
// outputs stay listed and downloadable: a rerun adds a new run with new artifacts, it never replaces an old report.
import type { Channel } from '../../../types/agent'
import type { WorkflowStepRun, WorkflowTask } from '../../../types/agentWorkflow'
import { selectionLabel } from '../agentModel'
import WorkflowArtifactList from './WorkflowArtifactList.vue'
import { runOutputs, runStepTitle } from './workflowModel'
import { codeText, formatDuration, formatTime, runStatusText, stepTone, wt } from './workflowText'

defineProps<{ task: WorkflowTask; runs: readonly WorkflowStepRun[]; channels: readonly Channel[]; previewId: string | null; now?: number; allowDelete?: boolean; locked?: boolean }>()
const emit = defineEmits<{ preview: [id: string]; remove: [id: string] }>()
const duration = (run: WorkflowStepRun): string | null => {
  if (run.endedAt === null) return null
  const ms = Date.parse(run.endedAt) - Date.parse(run.startedAt)
  return Number.isFinite(ms) ? formatDuration(ms) : null
}
</script>

<template>
  <ol v-if="runs.length" class="wf-runs" data-agent="workflow-runs">
    <li v-for="run in runs" :key="run.id" class="wf-run-item" :data-status="run.status">
      <div class="wf-run-h">
        <b>{{ runStepTitle(task, run) }} · #{{ run.attempt }}</b>
        <span class="tag" :class="stepTone(run.status)">{{ runStatusText(run.status) }}</span>
        <span class="fine">{{ formatTime(run.startedAt) }}</span>
        <span v-if="duration(run)" class="fine">{{ wt('runElapsed', { t: duration(run)! }) }}</span>
      </div>
      <p class="fine">{{ wt('runSelection', { label: `${selectionLabel(channels, run.selection)} · ${run.selection.thinkingLevel}` }) }} · {{ wt('progressPhase', { phase: run.phase || '—' }) }}<template v-if="run.progress.message"> · {{ run.progress.message }}</template></p>
      <p v-if="run.error" class="error-text" data-agent="workflow-run-error">{{ codeText(run.error.code, run.error.message) }}</p>
      <WorkflowArtifactList v-if="run.outputArtifactIds.length" :task="task" :artifacts="runOutputs(task, run)" :active-id="previewId" :now="now" :allow-delete="allowDelete" :locked="locked" @remove="emit('remove', $event)" @preview="emit('preview', $event)"/>
    </li>
  </ol>
  <p v-else class="fine">{{ wt('historyNone') }}</p>
</template>
