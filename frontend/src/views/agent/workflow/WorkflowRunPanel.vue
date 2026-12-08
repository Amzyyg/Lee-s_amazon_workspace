<script setup lang="ts">
// Explicit start of one model-bearing step (select / report). The model is chosen right here before every run and frozen by the
// backend for that run; a busy task, an unavailable runner or model, missing required inputs or a missing confirmation keep the
// button disabled with the reason shown. Nothing starts automatically and nothing is retried. A bound input (or, for report, the
// bound question set) that passed its 72 h retention blocks the start: the backend would reject it (410) and nothing is replaced.
import { computed, ref } from 'vue'
import type { WorkflowArtifact, WorkflowRunStepId } from '../../../types/agentWorkflow'
import AgentNextIcon from '../AgentNextIcon.vue'
import WorkflowModelPicker from './WorkflowModelPicker.vue'
import type { WorkflowSelectionState } from './useWorkflowSelection'
import type { WorkflowTaskState } from './useWorkflowTask'
import { artifactById, missingRequired } from './workflowModel'
import { wt } from './workflowText'

const props = defineProps<{ state: WorkflowTaskState; selection: WorkflowSelectionState; stepId: WorkflowRunStepId }>()
const instruction = ref('')
const confirmed = ref(false)

const missing = computed(() => (props.state.task.value && props.state.template.value ? missingRequired(props.state.template.value, props.state.task.value, props.stepId) : []))
/** Names of the bound role inputs this step would read that are already expired (same set the backend validates). */
const expiredInputs = computed(() => {
  const task = props.state.task.value
  const template = props.state.template.value
  if (!task || !template) return []
  const ids = template.inputRoles.filter((spec) => spec.requiredFor === props.stepId).map((spec) => task.inputRefs[spec.role])
  return ids.map((id) => artifactById(task, id)).filter((item): item is WorkflowArtifact => item !== null && props.state.isExpired(item)).map((item) => `${item.name} v${item.version}`)
})
/** Report only: the bound question set has expired. It blocks the run until the user explicitly unlinks it (never silently). */
const expiredQuestionSet = computed(() => {
  const task = props.state.task.value
  if (props.stepId !== 'report' || !task) return null
  const item = artifactById(task, task.questionSetArtifactId)
  return item && props.state.isExpired(item) ? item : null
})
const archived = computed(() => props.state.task.value?.status === 'archived')
const unlinkDisabled = computed(() => props.state.busy.value || props.state.mutating.value || archived.value)
const runtimeOff = computed(() => props.state.runtime.value !== null && !props.state.runtime.value.available)
const blocked = computed(() =>
  !props.state.task.value || !props.state.runtime.value || runtimeOff.value || props.state.busy.value || props.state.mutating.value || !props.selection.ready.value || missing.value.length > 0 || expiredInputs.value.length > 0 || expiredQuestionSet.value !== null || !confirmed.value)

/** Explicit unlink of the expired question set only; does not start or confirm any run. */
function unlink(): void {
  if (unlinkDisabled.value || !expiredQuestionSet.value) return
  void props.state.unlinkQuestionSet()
}

async function start(): Promise<void> {
  const selection = props.selection.selection.value
  if (blocked.value || !selection) return
  if (await props.state.startRun(props.stepId, selection, instruction.value)) { confirmed.value = false; instruction.value = '' }
}
</script>

<template>
  <div class="wf-run" :data-agent="`workflow-run-${stepId}`">
    <WorkflowModelPicker :state="selection" :disabled="state.busy.value || state.mutating.value"/>
    <p class="fine">{{ wt('modelFrozen') }}</p>
    <label class="wf-q-field"><span class="fine">{{ wt('instruction') }}</span><textarea v-model="instruction" class="textarea" rows="2" data-agent="workflow-run-instruction" :disabled="state.busy.value" :placeholder="wt('instructionHint')"/></label>
    <p v-if="runtimeOff" class="banner" role="note">{{ wt('runRuntimeOff') }} {{ state.runtime.value?.reason ?? '' }}</p>
    <p v-if="missing.length" class="banner" role="note" data-agent="workflow-run-missing">{{ wt('missingInputs', { roles: missing.join('、') }) }}</p>
    <p v-if="expiredInputs.length" class="banner" role="note" data-agent="workflow-run-expired">{{ wt('runExpiredInputs', { names: expiredInputs.join('、') }) }}</p>
    <div v-if="expiredQuestionSet" class="banner" role="note" data-agent="workflow-run-expired-qs">
      <span>{{ wt('runExpiredQuestionSet', { name: expiredQuestionSet.name, v: expiredQuestionSet.version, id: expiredQuestionSet.id }) }}</span>
      <button type="button" class="btn xs" data-agent="workflow-unlink-question-set" :disabled="unlinkDisabled" @click="unlink">{{ state.action.value==='question-set:unlink' ? wt('starting') : wt('qsUnlink') }}</button>
    </div>
    <p v-if="state.busy.value" class="banner info" role="status">{{ wt('runBusy') }}</p>
    <p v-if="state.runUncertain.value" class="banner" role="status" data-agent="workflow-run-uncertain">{{ wt('runUncertain') }}</p>
    <div class="wf-run-actions">
      <label class="check-row"><input v-model="confirmed" type="checkbox" data-agent="workflow-run-confirm" :disabled="state.busy.value"/><span>{{ wt('runConfirm') }}</span></label>
      <button type="button" class="btn primary sm" data-agent="workflow-run-start" :disabled="blocked" @click="start"><AgentNextIcon name="spark" class="sm"/>{{ state.action.value==='run' ? wt('starting') : wt('start') }}</button>
    </div>
  </div>
</template>
