<script setup lang="ts">
// Live status of the task's single active run: backend phase / message / counts and wall-clock elapsed time only (no invented
// percentage). The stop button cancels exactly this run after an explicit confirmation.
import { computed, ref } from 'vue'
import AgentNextIcon from '../AgentNextIcon.vue'
import type { WorkflowTaskState } from './useWorkflowTask'
import { progressOf, runStepTitle } from './workflowModel'
import { formatDuration, formatTime, runStatusText, stepTone, wt } from './workflowText'

const props = defineProps<{ state: WorkflowTaskState }>()
const confirming = ref(false)
const run = computed(() => props.state.activeRun.value)
const view = computed(() => (run.value ? progressOf(run.value, props.state.events.value, props.state.now.value) : null))
const runEvents = computed(() => (run.value ? props.state.events.value.filter((event) => event.runId === run.value!.id).slice(-12).reverse() : []))

async function stop(): Promise<void> {
  if (await props.state.cancelRun()) confirming.value = false
}
</script>

<template>
  <section v-if="run && view && state.task.value" class="wf-progress" data-agent="workflow-progress" role="status" aria-live="polite" :aria-label="wt('progressTitle')">
    <div class="wf-progress-h">
      <i class="run-dot" aria-hidden="true"/>
      <b>{{ runStepTitle(state.task.value, run) }} · #{{ run.attempt }}</b>
      <span class="tag" :class="stepTone(run.status)">{{ runStatusText(run.status) }}</span>
      <span class="fine" data-agent="workflow-progress-elapsed"><AgentNextIcon name="clock" class="sm"/>{{ wt('progressElapsed', { t: formatDuration(view.elapsedMs) }) }}</span>
      <span class="grow"/>
      <template v-if="confirming">
        <span class="fine">{{ wt('stopConfirm') }}</span>
        <button type="button" class="btn xs danger" data-agent="workflow-stop-confirm" :disabled="state.mutating.value" @click="stop">{{ state.action.value==='cancel' ? wt('stopping') : wt('confirm') }}</button>
        <button type="button" class="btn xs" :disabled="state.action.value==='cancel'" @click="confirming=false">{{ wt('cancel') }}</button>
      </template>
      <button v-else type="button" class="btn xs danger" data-agent="workflow-stop" :disabled="state.mutating.value" @click="confirming=true"><AgentNextIcon name="stop" class="sm"/>{{ wt('stop') }}</button>
    </div>
    <p class="wf-progress-line" data-agent="workflow-progress-phase"><span>{{ wt('progressPhase', { phase: view.phase || '—' }) }}</span><span v-if="view.count" class="mono" data-agent="workflow-progress-count">{{ view.count }}</span><span v-if="view.message">{{ view.message }}</span></p>
    <p class="fine">{{ wt('progressNoPercent') }}</p>
    <p v-if="state.pollError.value" class="error-text">{{ wt('progressPollFailed') }}{{ state.pollError.value }}</p>
    <details v-if="runEvents.length" class="wf-events"><summary>{{ wt('events') }} · {{ runEvents.length }}</summary>
      <ol><li v-for="event in runEvents" :key="event.sequence"><time class="mono" :datetime="event.createdAt">{{ formatTime(event.createdAt) }}</time> <span class="tag">{{ event.kind }}</span> {{ event.phase }} <template v-if="event.completed!==null">· {{ event.completed }}<template v-if="event.total!==null"> / {{ event.total }}</template></template> {{ event.message }}</li></ol>
    </details>
  </section>
</template>
