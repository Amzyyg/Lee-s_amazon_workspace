<script setup lang="ts">
// Method editing uses the approved resource-tree / workspace / conversation primitives.
// Selection, graph algorithms, candidate continuity and explicit versioned writes remain in their existing state owners.
import { computed, reactive, ref, watch } from 'vue'
import { t } from '../../i18n'
import AgentGuideLibrary from './AgentGuideLibrary.vue'
import AgentMethodAssistant from './AgentMethodAssistant.vue'
import AgentMethodCanvas from './AgentMethodCanvas.vue'
import AgentMethodDiff from './AgentMethodDiff.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import AgentMethodInspector from './AgentMethodInspector.vue'
import { METHOD_LIMITS } from './agentMethods'
import { nodeName, type CanvasMode } from './methodCanvas'
import type { AgentAnalysisState } from './useAgentAnalysis'
import type { AgentMethodAuthoringState } from './useAgentMethodAuthoring'
import type { AgentMethodsState } from './useAgentMethods'
import './agentPrototype.css'

const props = defineProps<{ state: AgentMethodsState; ai: AgentMethodAuthoringState; analysis: AgentAnalysisState; model: string; aiAllowed: boolean }>()
const emit = defineEmits<{editSkill:[id:string,path:string]}>()
const s = props.state
const ai = props.ai

/** Description/guide disclosure starts closed; the local node inspector starts open. */
const configDrawerOpen = ref(false)
const inspectorOpen = ref(true)
const canvasMode = ref<CanvasMode>('mind')
const search = ref('')
const historyOpen = ref(false)
const saveOpen = ref(false)
const addOpen = ref(false)
const addForm = reactive({ title: '', parentId: '', question: '', side: '' })
const assistant = ref<{ focusInput: () => void } | null>(null)

const listed = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return needle === '' ? s.methods.value : s.methods.value.filter((method) => method.title.toLowerCase().includes(needle))
})
const nextVersion = computed(() => (s.isNew.value ? 1 : (s.baseVersion.value ?? 0) + 1))
const origin = computed(() => (s.current.value ? t(s.current.value.origin === 'builtin' ? 'agent.methods.originBuiltin' : 'agent.methods.originCustom') : ''))
const viewing = computed(() => s.historyView.value)
const shownNodes = computed(() => viewing.value?.nodes ?? s.draft.nodes)
const shownEdges = computed(() => viewing.value?.edges ?? s.draft.edges)
const shownTitle = computed(() => (viewing.value?.title ?? s.draft.title).trim() || t('agent.methods.untitled'))
// While an older version is shown, ITS title / description / guide appear in the normal places (read-only); the current draft is never touched.
const shownTitleRaw = computed(() => viewing.value?.title ?? s.draft.title)
const shownDescription = computed(() => viewing.value?.description ?? s.draft.description)
const shownInstructions = computed(() => viewing.value?.instructions ?? s.draft.instructions)
const reserve = 24 // End padding only; the property editor never overlays the graph.
const repaintKey = computed(() => `${configDrawerOpen.value}|${inspectorOpen.value}|${viewing.value?.version ?? 0}|${s.open.value}`)
const guideLines = computed(() => shownInstructions.value.split('\n').filter((line) => line.trim() !== '').length)
const summary = computed(() => (shownInstructions.value.split('\n').find((line) => line.trim() !== '') ?? shownDescription.value).trim().slice(0, 120))
const saveLabel = computed(() => (s.saving.value ? t('agent.action.loading') : s.isNew.value ? t('agent.methods.create') : s.dirty.value ? t('agent.methods.save', { version: nextVersion.value }) : t('agent.methods.wb.saveIdle')))
const addValid = computed(() => addForm.title.trim() !== '' && addForm.question.trim() !== '' && s.draft.nodes.some((node) => node.id === addForm.parentId) && s.draft.nodes.length < METHOD_LIMITS.nodes)

const fmtTime = (iso: string | null): string => {
  if (iso === null) return t('agent.methods.baseline')
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

function onText(field: 'title' | 'description' | 'instructions', event: Event): void {
  if (viewing.value !== null || s.saving.value) return
  s.draft[field] = (event.target as HTMLInputElement | HTMLTextAreaElement).value
}
function openAdd(): void {
  addForm.title = ''
  addForm.question = ''
  addForm.side = ''
  addForm.parentId = s.selectedNodeId.value ?? s.draft.nodes.find((node) => node.parentId === null)?.id ?? ''
  addOpen.value = true
}
function confirmAdd(): void {
  if (!addValid.value) return
  const side = addForm.side === 'left' || addForm.side === 'right' ? addForm.side : null
  if (s.addNode(addForm.parentId, { title: addForm.title.trim(), question: addForm.question.trim(), layoutSide: side })) addOpen.value = false
}
async function confirmSave(): Promise<void> {
  const result = await s.saveDraft()
  if (result?.ok) saveOpen.value = false
}
function discussNode(): void {
  const node = s.selectedNode.value
  if (!node || ai.generating.value) return
  ai.prompt.value = t('agent.methods.wb.discussPrefill', { node: nodeName(node) })
  assistant.value?.focusInput()
}
function toggleHistory(): void {
  historyOpen.value = !historyOpen.value
}

// A save review never outlives the method / version it was opened for (a reload of the latest version, a switch or a successful save closes it).
watch(() => [s.current.value?.id, s.current.value?.version, s.isNew.value], () => { if (!s.saving.value) saveOpen.value = false })
</script>

<template>
  <section class="workspace-stage" data-agent="methods-view" :aria-label="t('agent.methods.title')">
    <div class="pkg method-workspace">
      <aside class="pkg-tree" :aria-label="t('agent.methods.listLabel')">
        <div class="tree-h"><span>{{ t('agent.methods.wb.library',{n:s.methods.value.length}) }}</span><button type="button" class="btn xs" data-agent="method-new" :disabled="s.saving.value" @click="s.request('new')"><AgentNextIcon name="plus" class="sm"/>{{ t('agent.methods.new') }}</button></div>
        <label class="search"><AgentNextIcon name="search"/><input v-model="search" type="search" data-agent="method-search" autocomplete="off" :placeholder="t('agent.methods.wb.search')" :aria-label="t('agent.methods.wb.search')"/></label>
        <AgentGuideLibrary :locked="s.saving.value" @edit-skill="(id,path)=>emit('editSkill',id,path)"/>
        <p v-if="analysis.loading.value" class="fine" role="status" data-agent="methods-loading">{{ t('agent.analysis.loading') }}</p>
        <div v-else-if="analysis.error.value" role="alert" data-agent="methods-error"><p class="error-text">{{ analysis.error.value }}</p><button type="button" class="link-btn" @click="analysis.load()">{{ t('agent.analysis.retry') }}</button></div>
        <p v-else-if="analysis.methods.value!==null && s.methods.value.length===0 && !s.isNew.value" class="empty">{{ t('agent.analysis.empty') }}</p>
        <div class="stack" data-agent="methods-list">
          <div v-if="s.isNew.value" class="tree-file sel" aria-current="true" data-agent="method-list-new"><AgentNextIcon name="branch" class="sm"/><span>{{ s.draft.title.trim() || t('agent.methods.untitled') }} <span class="tag">{{ t('agent.methods.newTag') }}</span></span></div>
          <button v-for="method in listed" :key="method.id" type="button" class="tree-file" :class="{sel:s.current.value?.id===method.id}" :aria-current="s.current.value?.id===method.id?'true':undefined" :data-method="method.id" :disabled="s.saving.value" @click="s.request(method.id)"><AgentNextIcon name="branch" class="sm"/><span><span :title="method.title">{{ method.title }}</span><span class="tag" data-agent="method-list-version">v{{ method.version }}</span><span class="fine" data-agent="method-list-nodes">{{ t('agent.methods.wb.nodeCount',{n:method.nodes.length}) }}</span></span></button>
        </div>
        <div class="pkg-meta fine">{{ t('agent.methods.wb.switchNote') }}</div>
      </aside>
      <main class="pkg-pane" data-agent="method-center">
        <div v-if="!s.open.value && !s.detailLoading.value && !s.detailError.value" class="empty" data-agent="method-empty"><strong>{{ t('agent.methods.emptyTitle') }}</strong><p>{{ t('agent.methods.emptyBody') }}</p></div>
        <p v-else-if="s.detailLoading.value" class="empty" role="status" data-agent="method-loading">{{ t('agent.action.loading') }}</p>
        <p v-else-if="s.detailError.value" class="error-text" role="alert" data-agent="method-load-error">{{ s.detailError.value }}</p>
        <fieldset v-else class="form-fields workspace-stage" data-agent="method-fields" :disabled="s.saving.value">
          <div class="pane-h method-heading"><span class="fn">{{ shownTitle }}</span><span v-if="s.isNew.value" class="tag" data-agent="method-new-tag">{{ t('agent.methods.newTag') }}</span><span v-else-if="s.current.value" class="tag" data-agent="method-version">{{ t('agent.methods.versionCurrent',{version:s.current.value.version}) }}</span><span v-if="s.current.value" class="fine" data-agent="method-origin">{{ origin }}</span><span class="sp"/><span v-if="s.dirty.value" class="tag warn" data-agent="method-dirty" role="status">{{ t('agent.methods.wb.dirty') }}</span><button v-if="s.dirty.value && !s.isNew.value" type="button" class="btn xs" data-agent="method-revert" :disabled="s.saving.value" @click="s.revert()">{{ t('agent.methods.revert') }}</button><button v-if="!s.isNew.value" type="button" class="btn xs" data-agent="method-history-toggle" :aria-expanded="historyOpen" @click="toggleHistory"><AgentNextIcon name="history" class="sm"/>{{ t('agent.methods.wb.history') }}</button><button type="button" class="btn primary sm" data-agent="method-save-open" :disabled="!(s.isNew.value || s.dirty.value) || s.saving.value || viewing!==null" @click="saveOpen=true">{{ saveLabel }}</button></div>
          <div v-if="(s.issues.value.length>0 && (s.dirty.value || s.isNew.value)) || (!saveOpen && (s.saveError.value || s.saveNotice.value))" class="workspace-notices"><ul v-if="s.issues.value.length>0 && (s.dirty.value || s.isNew.value)" class="error-text" data-agent="method-issues" role="alert"><li v-for="(issue,index) in s.issues.value" :key="index">{{ t(issue.key,issue.params) }}</li></ul><p v-if="!saveOpen && s.saveError.value" class="error-text" data-agent="method-save-error" role="alert">{{ s.saveError.value }} <button v-if="s.stale.value" type="button" class="link-btn" data-agent="method-reload-latest" @click="s.reloadLatest()">{{ t('agent.methods.reloadLatest') }}</button></p><p v-if="!saveOpen && s.saveNotice.value" class="notice-text" data-agent="method-save-notice" role="status">{{ s.saveNotice.value }}</p></div>
          <div v-if="viewing" class="banner" data-agent="method-history-view" role="status"><AgentNextIcon name="history"/><span><b>{{ t('agent.methods.history.viewOnly',{version:viewing.version}) }}</b> · {{ viewing.title }}</span><button type="button" class="btn xs" data-agent="method-history-back" @click="s.viewVersion(null)">{{ t('agent.methods.wb.historyBack') }}</button></div>
          <details class="exec method-meta" data-agent="method-meta" :open="configDrawerOpen" @toggle="configDrawerOpen=($event.target as HTMLDetailsElement).open">
            <summary data-agent="meta-toggle"><AgentNextIcon name="edit"/><b>{{ t('agent.methods.wb.metaTitle') }}</b><span class="fine" data-agent="meta-injected">{{ t('agent.methods.wb.injected',{n:guideLines}) }}</span><AgentNextIcon name="chev" class="chev"/></summary>
            <div class="exec-body method-meta-body" data-agent="meta-body"><p v-if="summary" class="fine" data-agent="meta-summary">{{ t('agent.methods.wb.summary',{text:summary}) }}</p><AgentFormField v-slot="{id}" :label="t('agent.methods.field.title')"><input :id="id" :value="shownTitleRaw" class="input" type="text" data-agent="method-title" :readonly="viewing!==null" :maxlength="METHOD_LIMITS.title" autocomplete="off" :placeholder="t('agent.methods.untitled')" @input="onText('title',$event)"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.field.description')" :hint="`${shownDescription.length} / ${METHOD_LIMITS.description}`"><textarea :id="id" :value="shownDescription" class="textarea" rows="4" data-agent="method-description" :readonly="viewing!==null" :maxlength="METHOD_LIMITS.description" @input="onText('description',$event)"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.field.instructions')" :hint="`${t('agent.methods.wb.affectsAi')} · ${shownInstructions.length} / ${METHOD_LIMITS.instructions} · ${t('agent.methods.instructionsHint')}`"><textarea :id="id" :value="shownInstructions" class="textarea" rows="4" data-agent="method-instructions" :readonly="viewing!==null" :maxlength="METHOD_LIMITS.instructions" @input="onText('instructions',$event)"/></AgentFormField></div>
          </details>
          <div class="method-work">
            <AgentMethodCanvas :title="shownTitle" :nodes="shownNodes" :edges="shownEdges" :mode="canvasMode" :selected-id="viewing ? null : s.selectedNodeId.value" :highlight-ids="viewing ? [] : ai.addedIds.value" :readonly="viewing!==null" :repaint-key="repaintKey" :can-add="s.draft.nodes.length<METHOD_LIMITS.nodes" :reserve="reserve" @update:mode="canvasMode=$event" @select="s.selectNode($event)" @add="openAdd"/>
            <AgentMethodInspector v-if="!viewing" v-model:open="inspectorOpen" :state="s" @add="openAdd" @discuss="discussNode"/>
          </div>
        </fieldset>
      </main>
      <AgentMethodAssistant ref="assistant" :ai="ai" :state="s" :model="model" :allowed="aiAllowed"/>
    </div>
    <AgentAssetDialog :open="historyOpen" :title="t('agent.methods.wb.historyHead')" @close="historyOpen=false"><div class="stack" data-agent="method-history"><p v-if="s.historyLoading.value" class="fine" role="status">{{ t('agent.action.loading') }}</p><p v-else-if="s.historyError.value" class="error-text" role="alert">{{ s.historyError.value }}</p><div v-else-if="s.history.value" class="stack" data-agent="method-versions"><button v-for="version in s.history.value" :key="version.version" type="button" class="btn" :class="{primary:viewing?.version===version.version}" :aria-pressed="viewing?.version===version.version" :data-version="version.version" @click="s.viewVersion(viewing?.version===version.version?null:version)">v{{ version.version }} · {{ fmtTime(version.updatedAt) }} · {{ version.version===s.current.value?.version ? t('agent.methods.history.current') : t('agent.methods.history.historical') }} · {{ t(version.origin==='builtin'?'agent.methods.originBuiltin':'agent.methods.originCustom') }}</button></div><p class="fine">{{ t('agent.methods.history.note') }}</p></div><template #footer><button type="button" class="btn" @click="historyOpen=false">{{ t('agent.action.cancel') }}</button></template></AgentAssetDialog>
    <AgentAssetDialog :open="s.pendingSwitch.value!==null" :title="t('agent.methods.switchTitle')" data-agent="method-switch-confirm" @close="s.cancelSwitch()"><p>{{ t('agent.methods.switchBody') }}</p><template #footer><button type="button" class="btn danger" data-agent="method-switch-discard" @click="s.confirmSwitch()">{{ t('agent.methods.switchDiscard') }}</button><button type="button" class="btn primary" data-agent="method-switch-keep" @click="s.cancelSwitch()">{{ t('agent.methods.switchKeep') }}</button></template></AgentAssetDialog>
    <AgentAssetDialog :open="saveOpen" :title="s.isNew.value ? t('agent.methods.create') : t('agent.methods.save',{version:nextVersion})" wide :busy="s.saving.value" data-agent="method-save-review" @close="saveOpen=false">
      <form id="agent-method-save-form" class="stack" @submit.prevent="confirmSave"><p class="fine">{{ t('agent.methods.wb.reviewNote') }}</p><div data-agent="method-manual-diff"><AgentMethodDiff :diff="s.diff.value"/></div><ul v-if="s.issues.value.length>0" class="error-text" data-agent="method-save-issues" role="alert"><li v-for="(issue,index) in s.issues.value" :key="index">{{ t(issue.key,issue.params) }}</li></ul><p v-if="s.saveError.value" class="error-text" data-agent="method-save-error" role="alert">{{ s.saveError.value }}</p><label class="check-row"><input v-model="s.authorize.value" type="checkbox" data-agent="method-authorize" :disabled="s.saving.value"/>{{ t('agent.methods.authorize',{version:nextVersion}) }}</label></form>
      <template #footer><button v-if="s.stale.value" type="button" class="btn" data-agent="method-reload-latest" @click="s.reloadLatest()">{{ t('agent.methods.reloadLatest') }}</button><button type="button" class="btn" :disabled="s.saving.value" @click="saveOpen=false">{{ t('agent.action.cancel') }}</button><button type="submit" form="agent-method-save-form" class="btn primary" data-agent="method-save" :disabled="!s.canSave.value">{{ saveLabel }}</button></template>
    </AgentAssetDialog>
    <AgentAssetDialog :open="addOpen" :title="t('agent.methods.wb.addTitle')" data-agent="method-add-node" @close="addOpen=false">
      <form id="agent-method-add-form" @submit.prevent="confirmAdd"><AgentFormField v-slot="{id}" :label="t('agent.methods.node.name')" :hint="`${addForm.title.length} / ${METHOD_LIMITS.nodeTitle}`"><input :id="id" v-model="addForm.title" class="input" type="text" data-agent="add-title" :maxlength="METHOD_LIMITS.nodeTitle" autocomplete="off"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.node.parent')"><select :id="id" v-model="addForm.parentId" class="select" data-agent="add-parent"><option v-for="node in s.draft.nodes" :key="node.id" :value="node.id">{{ nodeName(node) }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.wb.side')"><select :id="id" v-model="addForm.side" class="select" data-agent="add-side"><option value="">{{ t('agent.methods.wb.sideAuto') }}</option><option value="left">{{ t('agent.methods.wb.sideLeft') }}</option><option value="right">{{ t('agent.methods.wb.sideRight') }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.node.question')" :hint="`${addForm.question.length} / ${METHOD_LIMITS.nodeQuestion}`"><textarea :id="id" v-model="addForm.question" class="textarea" rows="4" data-agent="add-question" :maxlength="METHOD_LIMITS.nodeQuestion"/></AgentFormField><p v-if="s.graphNotice.value" class="banner" role="status">{{ s.graphNotice.value }}</p></form>
      <template #footer><button type="button" class="btn" @click="addOpen=false">{{ t('agent.action.cancel') }}</button><button type="submit" form="agent-method-add-form" class="btn primary" data-agent="add-confirm" :disabled="!addValid">{{ t('agent.methods.wb.addConfirm') }}</button></template>
    </AgentAssetDialog>
  </section>
</template>
