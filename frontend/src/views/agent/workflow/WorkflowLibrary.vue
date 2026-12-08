<script setup lang="ts">
// Workflow Library (工作流库): the backend's built-in workflow templates with their purpose, input roles, steps and output types,
// the runtime capability (an unavailable runner is shown with its reason; the library stays visible) and the task list by status.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { WorkflowTaskStatus, WorkflowTemplate } from '../../../types/agentWorkflow'
import AgentAssetDialog from '../AgentAssetDialog.vue'
import AgentFormField from '../AgentFormField.vue'
import AgentNextIcon from '../AgentNextIcon.vue'
import { useWorkflowLibrary } from './useWorkflowLibrary'
import { formatBytes, formatTime, taskStatusText, wt } from './workflowText'

const emit = defineEmits<{ open: [taskId: string]; openNav: [] }>()
const lib = useWorkflowLibrary()
const creatingFor = shallowRef<WorkflowTemplate | null>(null)
const title = ref('')

const runtime = computed(() => lib.templates.value?.runtime ?? null)
const filters: Array<WorkflowTaskStatus | 'all'> = ['all', 'active', 'waiting', 'completed', 'archived']
const filterLabel = (value: WorkflowTaskStatus | 'all'): string => (value === 'all' ? wt('tasksAll') : taskStatusText(value))
const stepTitle = (template: WorkflowTemplate | null, id: string): string => template?.steps.find((step) => step.id === id)?.title ?? id

function openCreate(template: WorkflowTemplate): void {
  creatingFor.value = template
  lib.createError.value = ''
  if (!title.value) title.value = template.title
}
async function submit(): Promise<void> {
  const template = creatingFor.value
  if (!template || !title.value.trim()) return
  const task = await lib.create(template, title.value)
  if (task) { creatingFor.value = null; title.value = ''; emit('open', task.id) }
}

onMounted(() => { void lib.load() })
onBeforeUnmount(() => lib.dispose())
</script>

<template>
  <header class="topbar" data-agent="workflow-library-bar">
    <button type="button" class="icon-btn only-narrow" :aria-label="wt('library')" @click="emit('openNav')"><AgentNextIcon name="menu"/></button>
    <div class="tb-title"><h1>{{ wt('library') }}</h1><span class="tb-sub">{{ wt('librarySub') }}</span></div>
    <div class="tb-actions"><button type="button" class="btn sm" data-agent="workflow-library-reload" :disabled="lib.loading.value" @click="lib.load()"><AgentNextIcon name="refresh" class="sm"/><span class="hide-sm">{{ wt('reload') }}</span></button></div>
  </header>
  <div class="asset-scroll"><div id="agent-workflows-main" class="asset-inner" tabindex="-1" data-agent="workflow-library">
    <div v-if="runtime && !runtime.available" class="banner" role="alert" data-agent="workflow-runtime-off"><AgentNextIcon name="alert"/><span>{{ wt('runtimeOff') }}{{ runtime.reason ?? '—' }}</span></div>
    <p v-if="runtime" class="fine" data-agent="workflow-runtime">{{ wt('runtimeMode', { mode: runtime.executionMode }) }} · {{ wt('runtimeLimits', { input: formatBytes(runtime.limits.maxInputBytes), task: formatBytes(runtime.limits.maxTaskBytes), preview: runtime.limits.maxPreviewChars }) }}</p>

    <div class="sec-h"><h2>{{ wt('templates') }}</h2><p v-if="lib.templates.value">{{ lib.templates.value.items.length }}</p></div>
    <div v-if="lib.templatesError.value" class="empty" role="alert"><p>{{ lib.templatesError.value }}</p><button type="button" class="btn sm" :disabled="lib.loading.value" @click="lib.load()">{{ wt('retry') }}</button></div>
    <p v-else-if="lib.loading.value && !lib.templates.value" class="empty" role="status">{{ wt('loading') }}</p>
    <p v-else-if="lib.templates.value && !lib.templates.value.items.length" class="empty">{{ wt('templatesEmpty') }}</p>
    <div v-if="lib.templates.value?.items.length" class="wf-templates" data-agent="workflow-templates">
      <article v-for="template in lib.templates.value.items" :key="`${template.id}@${template.version}`" class="a-card wf-template" :aria-label="template.title">
        <div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="branch"/></span><div class="a-ttl"><b>{{ template.title }}</b><code>{{ template.id }} · {{ wt('templateVersion', { v: template.version }) }}</code></div></div>
        <p class="wf-desc">{{ template.description }}</p>
        <div class="wf-tpl-sec"><span class="fine">{{ wt('templateInputs') }}</span>
          <ul class="wf-tpl-roles"><li v-for="spec in template.inputRoles" :key="spec.role"><b>{{ spec.label }}</b> <code>{{ spec.role }}</code> <span class="tag" :class="spec.optional ? '' : 'accent'">{{ spec.optional ? wt('optional') : wt('required') }}</span> <span class="fine">{{ wt('requiredFor', { step: stepTitle(template, spec.requiredFor) }) }}</span></li></ul>
        </div>
        <div class="wf-tpl-sec"><span class="fine">{{ wt('templateSteps') }}</span>
          <ol class="wf-tpl-steps"><li v-for="step in template.steps" :key="step.id"><b>{{ step.title }}</b> <span class="tag">{{ step.kind==='analysis' ? wt('kindAnalysis') : wt('kindUpload') }}</span><span class="fine">{{ step.description }}</span></li></ol>
        </div>
        <div class="wf-tpl-sec"><span class="fine">{{ wt('templateOutputs') }}</span><div class="a-tags"><span v-for="role in template.outputRoles" :key="role" class="tag">{{ role }}</span></div></div>
        <div class="a-foot"><span class="sp"/><button type="button" class="btn primary sm" data-agent="workflow-create-open" @click="openCreate(template)"><AgentNextIcon name="plus" class="sm"/>{{ wt('newTask') }}</button></div>
      </article>
    </div>

    <div class="sec-h"><h2>{{ wt('tasks') }}</h2><p v-if="lib.tasks.value">{{ lib.counts.value.all }}</p></div>
    <div class="tabbar" role="tablist" :aria-label="wt('tasks')">
      <button v-for="value in filters" :key="value" type="button" role="tab" :aria-selected="lib.filter.value===value" :data-filter="value" @click="lib.filter.value=value">{{ filterLabel(value) }}<span class="cnt">{{ lib.counts.value[value] }}</span></button>
    </div>
    <div v-if="lib.tasksError.value" class="empty" role="alert"><p>{{ lib.tasksError.value }}</p><button type="button" class="btn sm" :disabled="lib.loading.value" @click="lib.load()">{{ wt('retry') }}</button></div>
    <p v-else-if="lib.loading.value && !lib.tasks.value" class="empty" role="status">{{ wt('loading') }}</p>
    <p v-else-if="lib.tasks.value && !lib.visibleTasks.value.length" class="empty" data-agent="workflow-tasks-empty">{{ wt('tasksEmpty') }}</p>
    <ul v-if="lib.visibleTasks.value.length" class="wf-tasks" data-agent="workflow-tasks">
      <li v-for="task in lib.visibleTasks.value" :key="task.id">
        <button type="button" class="wf-task" data-agent="workflow-task-open" @click="emit('open', task.id)">
          <span class="wf-task-t"><b>{{ task.title }}</b><span class="fine">{{ lib.templateOf(task)?.title ?? task.templateId }} · v{{ task.templateVersion }} · {{ wt('phase', { phase: stepTitle(lib.templateOf(task), task.phase) }) }}</span></span>
          <span v-if="task.activeRunId" class="tag info"><i class="run-dot"/>{{ wt('running') }}</span>
          <span class="tag">{{ taskStatusText(task.status) }}</span>
          <time class="fine" :datetime="task.updatedAt">{{ wt('updated', { time: formatTime(task.updatedAt) }) }}</time>
        </button>
      </li>
    </ul>
  </div></div>

  <AgentAssetDialog :open="creatingFor!==null" :title="creatingFor ? wt('newTaskTitle', { name: creatingFor.title }) : wt('newTask')" :busy="lib.creating.value" @close="creatingFor=null">
    <form id="workflow-create-form" @submit.prevent="submit">
      <AgentFormField v-slot="{ id }" :label="wt('taskTitle')" :hint="wt('taskTitleHint')" :error="lib.createError.value">
        <input :id="id" v-model="title" class="input" data-agent="workflow-create-title" maxlength="120" :disabled="lib.creating.value">
      </AgentFormField>
    </form>
    <template #footer>
      <button type="button" class="btn" :disabled="lib.creating.value" @click="creatingFor=null">{{ wt('cancel') }}</button>
      <button type="submit" form="workflow-create-form" class="btn primary" data-agent="workflow-create-submit" :disabled="lib.creating.value || !title.trim()">{{ lib.creating.value ? wt('creating') : wt('create') }}</button>
    </template>
  </AgentAssetDialog>
</template>
