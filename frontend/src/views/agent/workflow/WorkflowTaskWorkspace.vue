<script setup lang="ts">
// One workflow task: step/status rail, the current stage's inputs / controls / results in the main area and a collapsible right
// panel with the complete task timeline + explain-only chat. Everything shown is the server snapshot; leaving the page stops
// observing (dispose) but never cancels the backend run. Only the select stage's "本阶段成果" is collapsible (initially collapsed).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { workflowDownloadUrl } from '../../../api/agentWorkflow'
import type { WorkflowStepId } from '../../../types/agentWorkflow'
import AgentNextIcon from '../AgentNextIcon.vue'
import WorkflowArtifactList from './WorkflowArtifactList.vue'
import WorkflowArtifactPreview from './WorkflowArtifactPreview.vue'
import WorkflowChat from './WorkflowChat.vue'
import WorkflowInputs from './WorkflowInputs.vue'
import WorkflowProgress from './WorkflowProgress.vue'
import WorkflowQuestionSet from './WorkflowQuestionSet.vue'
import WorkflowRunHistory from './WorkflowRunHistory.vue'
import WorkflowRunPanel from './WorkflowRunPanel.vue'
import { useWorkflowQuestionSet } from './useWorkflowQuestionSet'
import { useWorkflowSelection } from './useWorkflowSelection'
import { useWorkflowTask } from './useWorkflowTask'
import { artifactById, artifactSource, runOutputs, runsOfStep, stageRoles, usedBytes } from './workflowModel'
import { formatBytes, stepStatusText, stepTone, taskStatusText, wt } from './workflowText'

const props = defineProps<{ taskId: string }>()
const emit = defineEmits<{ back: []; openNav: [] }>()

const state = useWorkflowTask(props.taskId)
const selection = useWorkflowSelection()
const qs = useWorkflowQuestionSet(props.taskId, state)
const narrowStart = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1100px)').matches
const chatOpen = ref(!narrowStart)
const showFiles = ref(false)
const renaming = ref(false)
const titleDraft = ref('')
const confirmArchive = ref(false)
/** Select stage only: "本阶段成果" starts collapsed; other stages keep their existing always-visible layout. */
const selectResultsOpen = ref(false)

const task = computed(() => state.task.value)
const template = computed(() => state.template.value)
const locked = computed(() => state.busy.value || state.mutating.value)
const view = computed<WorkflowStepId | 'files'>(() => (showFiles.value ? 'files' : state.stage.value))
const stepSpec = (id: WorkflowStepId) => template.value?.steps.find((step) => step.id === id) ?? null
const latestSelect = computed(() => (task.value ? runsOfStep(task.value, 'select')[0] ?? null : null))
const reportRuns = computed(() => (task.value ? runsOfStep(task.value, 'report') : []))
const allRuns = computed(() => (task.value ? [...task.value.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : []))
const allArtifacts = computed(() => (task.value ? [...task.value.artifacts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : []))
const questionSet = computed(() => (task.value ? artifactById(task.value, task.value.questionSetArtifactId) : null))
const previewArtifact = computed(() => (task.value && state.previewId.value ? artifactById(task.value, state.previewId.value) : null))
const ownMissing = computed(() => task.value !== null && task.value.inputRefs.own === null)
const selectOutputs = computed(() => (task.value && latestSelect.value ? runOutputs(task.value, latestSelect.value) : []))
const questionSetExpired = computed(() => questionSet.value !== null && state.isExpired(questionSet.value))

function choose(id: WorkflowStepId): void {
  showFiles.value = false
  state.chooseStage(id)
}
function startRename(): void {
  titleDraft.value = task.value?.title ?? ''
  renaming.value = true
}
async function saveRename(): Promise<void> {
  if (!titleDraft.value.trim()) return
  if (await state.rename(titleDraft.value)) renaming.value = false
}
async function archive(flag: boolean): Promise<void> {
  if (await state.setArchived(flag)) confirmArchive.value = false
}
const preview = (id: string): void => { void state.openPreview(id) }

onMounted(async () => {
  await state.load()
  void selection.load(state.task.value?.selection ?? null)
})
onBeforeUnmount(() => {
  state.dispose()
  selection.dispose()
  qs.dispose()
})
</script>

<template>
  <header class="topbar" data-agent="workflow-task-bar">
    <button type="button" class="icon-btn only-narrow" :aria-label="wt('library')" @click="emit('openNav')"><AgentNextIcon name="menu"/></button>
    <button type="button" class="btn ghost sm" data-agent="workflow-back" @click="emit('back')"><AgentNextIcon name="left" class="sm"/><span class="hide-sm">{{ wt('backToLibrary') }}</span></button>
    <div class="tb-title">
      <template v-if="renaming">
        <input v-model="titleDraft" class="input" data-agent="workflow-title-input" :aria-label="wt('renamePrompt')" maxlength="120" @keydown.enter.prevent="saveRename" @keydown.esc.prevent="renaming=false">
        <button type="button" class="btn xs primary" :disabled="state.mutating.value || !titleDraft.trim()" @click="saveRename">{{ wt('save') }}</button>
        <button type="button" class="btn xs" :disabled="state.action.value==='rename'" @click="renaming=false">{{ wt('cancel') }}</button>
      </template>
      <template v-else>
        <h1 :title="task?.title">{{ task?.title || wt('loading') }}</h1>
        <span v-if="task" class="tb-sub">{{ template?.title ?? task.templateId }} · v{{ task.templateVersion }} · {{ taskStatusText(task.status) }}</span>
      </template>
    </div>
    <div class="tb-actions">
      <button type="button" class="btn ghost sm" :disabled="state.loading.value" :aria-label="wt('reload')" @click="state.refresh()"><AgentNextIcon name="refresh" class="sm"/></button>
      <button v-if="task && !renaming" type="button" class="btn ghost sm" data-agent="workflow-rename" :disabled="state.mutating.value" @click="startRename"><AgentNextIcon name="edit" class="sm"/><span class="hide-sm">{{ wt('rename') }}</span></button>
      <button v-if="task && task.status==='archived'" type="button" class="btn ghost sm" :disabled="locked" @click="archive(false)">{{ wt('unarchive') }}</button>
      <button v-else-if="task" type="button" class="btn ghost sm" data-agent="workflow-archive" :disabled="locked" @click="confirmArchive=true"><AgentNextIcon name="folder" class="sm"/><span class="hide-sm">{{ wt('archive') }}</span></button>
      <button type="button" class="btn sm" data-agent="workflow-chat-toggle" :aria-pressed="chatOpen" :aria-label="chatOpen ? wt('chatClose') : wt('chatOpen')" @click="chatOpen=!chatOpen"><AgentNextIcon name="chat" class="sm"/><span class="hide-sm">{{ wt('chat') }}</span></button>
    </div>
  </header>

  <div v-if="!task" class="asset-scroll"><div class="asset-inner">
    <div v-if="state.loadError.value" class="empty" role="alert"><p>{{ state.loadError.value }}</p><button type="button" class="btn" :disabled="state.loading.value" @click="state.load()">{{ wt('retry') }}</button></div>
    <div v-else class="empty" role="status">{{ wt('loading') }}</div>
  </div></div>

  <div v-else class="wf-body" :class="{ 'chat-on': chatOpen }" data-agent="workflow-task">
    <nav class="wf-rail" :aria-label="wt('steps')" data-agent="workflow-rail">
      <ol>
        <li v-for="(step, index) in task.steps" :key="step.id">
          <button type="button" class="wf-step" :class="{ active: view===step.id }" :aria-current="view===step.id ? 'step' : undefined" :data-step="step.id" @click="choose(step.id)">
            <span class="wf-step-n">{{ index + 1 }}</span>
            <span class="wf-step-t"><b>{{ step.title }}</b><span class="tag" :class="stepTone(step.status)">{{ stepStatusText(step.status) }}</span><span v-if="step.note" class="fine">{{ step.note }}</span></span>
          </button>
        </li>
        <li><button type="button" class="wf-step" :class="{ active: view==='files' }" :aria-current="view==='files' ? 'step' : undefined" data-step="files" @click="showFiles=true"><span class="wf-step-n"><AgentNextIcon name="history" class="sm"/></span><span class="wf-step-t"><b>{{ wt('filesView') }}</b><span class="fine">{{ task.artifacts.length }} · {{ task.runs.length }}</span></span></button></li>
      </ol>
    </nav>

    <div id="agent-workflows-main" class="wf-main" tabindex="-1" data-agent="workflow-main">
      <p v-if="state.templatesError.value" class="banner" role="alert">{{ wt('templatesFailed') }}{{ state.templatesError.value }}</p>
      <p v-else-if="state.templates.value && !template" class="banner" role="alert">{{ wt('templateMissing') }}</p>
      <p v-if="state.notice.value" class="banner" role="status" data-agent="workflow-notice">{{ state.notice.value }}</p>
      <p v-if="state.actionError.value" class="error-text" role="alert" data-agent="workflow-action-error">{{ state.actionError.value }}</p>
      <p v-if="state.loadError.value" class="error-text" role="alert">{{ state.loadError.value }}</p>
      <div v-if="confirmArchive" class="banner" role="alertdialog" :aria-label="wt('archive')"><span>{{ wt('archiveConfirm') }}</span><button type="button" class="btn xs danger" data-agent="workflow-archive-confirm" :disabled="locked" @click="archive(true)">{{ wt('confirm') }}</button><button type="button" class="btn xs" @click="confirmArchive=false">{{ wt('cancel') }}</button></div>

      <WorkflowProgress :state="state"/>

      <WorkflowArtifactPreview v-if="previewArtifact" :task-id="taskId" :artifact="previewArtifact" :file="state.preview.value" :loading="state.previewLoading.value" :error="state.previewError.value" :source="artifactSource(task, previewArtifact)" :expired="state.isExpired(previewArtifact)" @close="state.closePreview()"/>

      <template v-if="template && view==='select'">
        <div class="sec-h"><h2>{{ stepSpec('select')?.title ?? wt('selectTitle') }}</h2><p>{{ stepSpec('select')?.description || wt('selectSub') }}</p></div>
        <p class="fine wf-skip">{{ wt('selectSkip') }} <button type="button" class="link-btn" data-agent="workflow-skip-select" @click="choose('answers')">{{ wt('selectSkipBtn') }}</button></p>
        <WorkflowInputs :state="state" :specs="stageRoles(template, 'select')" :locked="locked"/>
        <WorkflowRunPanel :state="state" :selection="selection" step-id="select"/>
        <div class="sec-h wf-results-h">
          <h2><button type="button" class="wf-collapse" data-agent="workflow-select-results-toggle" :aria-expanded="selectResultsOpen" aria-controls="workflow-select-results" :aria-label="selectResultsOpen ? wt('resultsCollapse') : wt('resultsExpand')" @click="selectResultsOpen=!selectResultsOpen"><AgentNextIcon :name="selectResultsOpen ? 'chev' : 'right'" class="sm"/>{{ wt('results') }}</button></h2>
          <p>{{ wt('resultsCount', { n: selectOutputs.length }) }}<template v-if="latestSelect"> · {{ wt('resultsOf', { n: latestSelect.attempt }) }}</template></p>
        </div>
        <div v-show="selectResultsOpen" id="workflow-select-results" data-agent="workflow-select-results">
          <WorkflowArtifactList :task="task" :artifacts="selectOutputs" :active-id="state.previewId.value" :empty="wt('resultsNone')" :now="state.expiryNow.value" :allow-delete="true" :locked="locked" @remove="state.removeFile" @preview="preview"/>
        </div>
        <WorkflowQuestionSet :qs="qs" :locked="locked" :saving="state.action.value"/>
      </template>

      <template v-else-if="template && view==='answers'">
        <div class="sec-h"><h2>{{ stepSpec('answers')?.title ?? wt('answersTitle') }}</h2><p>{{ stepSpec('answers')?.description || wt('answersSub') }}</p></div>
        <p class="banner info" role="note">{{ wt('inputExtHint') }}</p>
        <p v-if="questionSet" class="fine" data-agent="workflow-collector-question-set">{{ wt('questionSetForCollector') }} <b>{{ questionSet.name }} v{{ questionSet.version }}</b> <span v-if="questionSet.frozen" class="tag ok">{{ wt('artifactFrozen') }}</span> <span v-if="questionSetExpired" class="tag warn" data-agent="workflow-collector-question-set-expired">{{ wt('artifactExpired') }}</span><a v-else class="link-btn" :href="workflowDownloadUrl(task.id, questionSet.id)" download rel="noopener">{{ wt('download') }}</a></p>
        <WorkflowInputs :state="state" :specs="stageRoles(template, 'answers')" :locked="locked"/>
      </template>

      <template v-else-if="template && view==='report'">
        <div class="sec-h"><h2>{{ stepSpec('report')?.title ?? wt('reportTitle') }}</h2><p>{{ stepSpec('report')?.description || wt('reportSub') }}</p></div>
        <WorkflowInputs :state="state" :specs="stageRoles(template, 'report')" :locked="locked"/>
        <p v-if="ownMissing" class="banner info" role="note" data-agent="workflow-market-only">{{ wt('reportMarketOnly') }}</p>
        <WorkflowRunPanel :state="state" :selection="selection" step-id="report"/>
        <div class="sec-h"><h2>{{ wt('reportHistory') }}</h2></div>
        <WorkflowRunHistory :task="task" :runs="reportRuns" :channels="selection.channels.value" :preview-id="state.previewId.value" :now="state.expiryNow.value" :allow-delete="true" :locked="locked" @remove="state.removeFile" @preview="preview"/>
      </template>

      <template v-else-if="view==='files'">
        <div class="sec-h"><h2>{{ wt('artifacts') }}</h2><p>{{ task.artifacts.length }} · {{ formatBytes(usedBytes(task, state.expiryNow.value)) }}<template v-if="state.runtime.value"> / {{ formatBytes(state.runtime.value.limits.maxTaskBytes) }}</template></p></div>
        <WorkflowArtifactList :task="task" :artifacts="allArtifacts" :active-id="state.previewId.value" :now="state.expiryNow.value" :allow-delete="true" :locked="locked" @remove="state.removeFile" @preview="preview"/>
        <div class="sec-h"><h2>{{ wt('historyRuns') }}</h2></div>
        <WorkflowRunHistory :task="task" :runs="allRuns" :channels="selection.channels.value" :preview-id="state.previewId.value" :now="state.expiryNow.value" :allow-delete="true" :locked="locked" @remove="state.removeFile" @preview="preview"/>
      </template>
    </div>

    <!-- v-show keeps a typed chat draft when the pane is collapsed. -->
    <WorkflowChat v-show="chatOpen" :state="state" :selection="selection" :open="chatOpen" @close="chatOpen=false"/>
  </div>
</template>
