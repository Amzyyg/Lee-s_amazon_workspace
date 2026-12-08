<script setup lang="ts">
// Role-bound inputs (questions / market / own). Labels and required/optional come from the backend template. A chosen file is
// checked against the runtime limits and parsed as JSON locally, then only its text and display name are uploaded explicitly.
// Switching to another task-owned version or clearing an optional role goes through PUT /inputs; a busy task locks all of it.
// Retention: an expired bound file stays shown (name / version / id) and marked; expired versions cannot be chosen for binding.
import { computed } from 'vue'
import type { WorkflowInputRoleSpec } from '../../../types/agentWorkflow'
import AgentNextIcon from '../AgentNextIcon.vue'
import type { WorkflowTaskState } from './useWorkflowTask'
import { artifactById, artifactsOfRole } from './workflowModel'
import { artifactStatusText, formatBytes, formatTime, stepTone, wt } from './workflowText'

const props = defineProps<{ state: WorkflowTaskState; specs: readonly WorkflowInputRoleSpec[]; locked: boolean }>()

const rows = computed(() => {
  const task = props.state.task.value
  if (!task) return []
  return props.specs.map((spec) => {
    const boundId = task.inputRefs[spec.role]
    const current = artifactById(task, boundId)
    return { spec, boundId, current, currentExpired: current !== null && props.state.isExpired(current), others: artifactsOfRole(task, spec.role).filter((item) => item.id !== boundId), bound: boundId !== null }
  })
})

function onFile(spec: WorkflowInputRoleSpec, event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void props.state.chooseFile(spec.role, file)
}

function onSwitch(spec: WorkflowInputRoleSpec, event: Event): void {
  const select = event.target as HTMLSelectElement
  const id = select.value
  select.value = ''
  if (id) void props.state.bind(spec.role, id)
}
</script>

<template>
  <div class="wf-inputs" data-agent="workflow-inputs">
    <p v-if="state.busy.value" class="banner info" role="status">{{ wt('inputBusy') }}</p>
    <article v-for="row in rows" :key="row.spec.role" class="wf-input" :data-role="row.spec.role" :aria-label="row.spec.label">
      <header class="wf-input-h">
        <b>{{ row.spec.label }}</b><code>{{ row.spec.role }}</code>
        <span class="tag" :class="row.spec.optional ? '' : 'accent'">{{ row.spec.optional ? wt('optional') : wt('required') }}</span>
      </header>
      <p v-if="row.current" class="wf-input-cur" data-agent="workflow-input-current">
        <AgentNextIcon name="file" class="sm"/>
        <span>{{ wt('inputCurrent', { name: row.current.name, v: row.current.version, size: formatBytes(row.current.bytes) }) }}</span>
        <span class="tag" :class="stepTone(row.currentExpired ? 'expired' : row.current.status)">{{ artifactStatusText(row.currentExpired ? 'expired' : row.current.status) }}</span>
      </p>
      <p v-else-if="row.boundId" class="error-text" data-agent="workflow-input-missing">{{ wt('inputMissingRef', { id: row.boundId }) }}</p>
      <p v-else class="fine" data-agent="workflow-input-none">{{ wt('inputNone') }}</p>
      <p v-if="row.currentExpired" class="banner" role="note" data-agent="workflow-input-expired">{{ wt('inputExpired') }}</p>
      <div class="wf-input-actions">
        <select v-if="row.others.length" class="select" data-agent="workflow-input-switch" :aria-label="`${wt('inputSwitch')}：${row.spec.label}`" value="" :disabled="locked" @change="onSwitch(row.spec, $event)">
          <option value="" disabled>{{ wt('inputSwitch') }}</option>
          <option v-for="item in row.others" :key="item.id" :value="item.id" :disabled="state.isExpired(item)">{{ item.name }} · v{{ item.version }} · {{ formatTime(item.createdAt) }}{{ state.isExpired(item) ? wt('inputExpiredOption') : '' }}</option>
        </select>
        <button v-if="row.spec.optional && row.bound" type="button" class="btn xs" data-agent="workflow-input-clear" :disabled="locked" @click="state.bind(row.spec.role, null)">{{ wt('inputClear') }}</button>
        <label class="btn xs wf-file-pick" :class="{ disabled: locked }"><AgentNextIcon name="upload" class="sm"/>{{ wt('inputChoose') }}<input type="file" class="sr-only" accept=".json,application/json" data-agent="workflow-input-file" :aria-label="`${wt('inputChoose')}：${row.spec.label}`" :disabled="locked" @change="onFile(row.spec, $event)"/></label>
      </div>
      <div v-if="state.pending[row.spec.role]" class="wf-input-pending" data-agent="workflow-input-pending">
        <span>{{ wt('inputPending', { name: state.pending[row.spec.role]!.name, size: formatBytes(state.pending[row.spec.role]!.size) }) }}</span>
        <button type="button" class="btn primary xs" data-agent="workflow-input-upload" :disabled="locked" @click="state.upload(row.spec.role)">{{ state.action.value===`upload:${row.spec.role}` ? wt('inputUploading') : wt('inputUpload') }}</button>
        <button type="button" class="btn xs" :disabled="state.action.value===`upload:${row.spec.role}`" @click="state.discardFile(row.spec.role)">{{ wt('inputDiscard') }}</button>
      </div>
      <p v-if="state.fileErrors[row.spec.role]" class="error-text" role="alert" data-agent="workflow-input-error">{{ state.fileErrors[row.spec.role] }}</p>
    </article>
  </div>
</template>
