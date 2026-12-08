<script setup lang="ts">
// Knowledge management view (inside /agent, no route). It reuses the SAME useAgentKnowledge state as the compact chat selector: one
// store, one editor. Nothing loads by opening the view; Load / Save / Confirm / Retire are explicit clicks, and no entry is ever
// selected automatically. Entries are manually entered goals, constraints, definitions, methods and cases, never measured facts.
import { computed, reactive, ref, useId, watch } from 'vue'
import { t } from '../../i18n'
import { KNOWLEDGE_KINDS, KNOWLEDGE_LIMITS, KNOWLEDGE_MAX_SELECTED, KNOWLEDGE_STATUSES, type BusinessScope } from '../../types/agent'
import { describeScope } from './agentModel'
import {
  emptyKnowledgeFilter, filterKnowledgeItems, isKnowledgeSelectable, knowledgeAvailability, knowledgeAvailabilityKey, knowledgeKindKey, knowledgeStatusKey,
} from './agentKnowledge'
import type { useAgentKnowledge } from './useAgentKnowledge'
import { assetText as a } from './agentAssetUi'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'

const props = defineProps<{
  state: ReturnType<typeof useAgentKnowledge>
  /** Panel-wide lock (sending, stopping, loading a conversation, pending attach/scope write ...). */
  locked: boolean
  /** The scope in force. null = ordinary conversation (or none yet): knowledge is unavailable and nothing is faked. */
  scope: BusinessScope | null
  /** false = not-yet-created draft: Load would first create an EMPTY conversation from the confirmed scope. */
  hasSession: boolean
}>()
defineEmits<{ (e: 'bindScope'): void }>()

const filter = reactive(emptyKnowledgeFilter())
const activeId = ref<string | null>(null)
const items = computed(() => props.state.list.value?.items ?? [])
const asOf = computed(() => props.state.list.value?.asOf ?? '')
const visible = computed(() => filterKnowledgeItems(items.value, filter))
const active = computed(() => items.value.find((item) => item.id === activeId.value) ?? null)
const disabled = (): boolean => props.locked || props.state.busy.value
/** Presentation only: which pane of the detail column is visible; the draft lives in the composable and is never touched here. */
const pane = ref<'read' | 'form'>('read')
const dialogOpen=ref(false)
const formId = useId()
watch(() => props.state.editing.value, (value) => { if (value) {pane.value='form';dialogOpen.value=true} })
watch(activeId, () => { pane.value = 'read' })
const draftChanged = computed(() => {
  const d = props.state.draft, ref = props.state.editing.value
  if (!ref) return Boolean(d.title || d.content)
  // The editing ref is {id, version}; compare with that exact stored version (unknown base = treat as in progress).
  const e = items.value.find((item) => item.id === ref.id && item.version === ref.version)
  return !e || d.title !== e.title || d.content !== e.content || d.source !== e.source || d.kind !== e.kind || d.validFrom !== e.validFrom || d.validTo !== e.validTo
})</script>

<template>
  <section data-agent="knowledge-view" tabindex="-1" :aria-label="t('agent.knowledge.viewTitle')" :aria-busy="state.busy.value">
    <div class="banner info"><AgentNextIcon name="info"/><span>{{ t('agent.knowledge.boundary') }} 范围与有效期由已有记录决定，不会自动选入对话。</span></div>
    <div class="sec-h"><h2>{{ t('agent.knowledge.viewTitle') }}</h2><p>{{ t('agent.knowledge.viewIntro') }}</p><div v-if="scope" class="r"><button type="button" class="btn sm" data-agent="knowledge-manage-load" :disabled="disabled()" @click="state.load">{{ state.loading.value ? t('agent.action.loading') : state.list.value ? t('agent.knowledge.reload') : hasSession ? t('agent.knowledge.load') : t('agent.knowledge.createLoad') }}</button><button v-if="draftChanged || state.editing.value" type="button" class="btn sm" @click="pane='form';dialogOpen=true">继续编辑</button><button v-if="state.list.value" type="button" class="btn primary sm" data-agent="knowledge-new" :disabled="disabled() || !!state.editing.value" @click="pane='form';dialogOpen=true"><AgentNextIcon name="plus" class="sm"/>{{ t('agent.knowledge.new') }}</button></div></div>
    <div v-if="scope===null" class="banner" data-agent="knowledge-no-scope" role="status"><AgentNextIcon name="alert"/><div><b>{{ t('agent.knowledge.noScopeTitle') }}</b><p>{{ t('agent.knowledge.noScope') }}</p><button type="button" class="btn sm" data-agent="knowledge-bind-scope" @click="$emit('bindScope')">{{ t('agent.status.bindAction') }}</button></div></div>
    <template v-else><p class="fine" data-agent="knowledge-scope"><b>{{ t('agent.knowledge.scopeTitle') }}：{{ describeScope(scope,null) }}</b> · {{ t('agent.knowledge.cutoff',{date:scope.endDate}) }}</p><p v-if="!hasSession" class="fine">{{ t('agent.knowledge.createNote') }}</p><p v-if="state.needsReload.value" class="fine">{{ t('agent.knowledge.reloadHint') }}</p></template>
    <p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p><p v-if="state.error.value" class="error-text" data-agent="knowledge-error" role="alert">{{ state.error.value }}</p>
    <template v-if="scope!==null && state.list.value">
      <div class="toolbar" data-agent="knowledge-filter"><div class="search"><AgentNextIcon name="search" class="sm"/><input v-model="filter.query" type="search" autocomplete="off" :aria-label="t('agent.library.filter.search')" :placeholder="t('agent.library.filter.searchHint')"/></div><select v-model="filter.kind" class="select toolbar-select" :aria-label="t('agent.knowledge.field.kind')"><option value="">{{ t('agent.library.filter.all') }}</option><option v-for="kind in KNOWLEDGE_KINDS" :key="kind" :value="kind">{{ t(knowledgeKindKey(kind)) }}</option></select><select v-model="filter.status" class="select toolbar-select" :aria-label="t('agent.library.filter.status')"><option value="">{{ t('agent.library.filter.all') }}</option><option v-for="status in KNOWLEDGE_STATUSES" :key="status" :value="status">{{ t(knowledgeStatusKey(status)) }}</option></select></div>
      <div class="tbl-card" data-agent="knowledge-list" role="region" tabindex="0" aria-label="经营知识列表"><table class="tbl"><thead><tr><th scope="col">条目</th><th scope="col">类型</th><th scope="col">有效期</th><th scope="col">状态</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead><tbody><tr v-for="item in visible" :key="item.id"><td><b>{{ item.title }}</b><div class="fine">v{{ item.version }} · {{ item.source }}</div></td><td>{{ t(knowledgeKindKey(item.kind)) }}</td><td class="num">{{ item.validFrom }} — {{ item.validTo }}</td><td><span class="tag" :class="knowledgeAvailability(item,asOf)==='selectable' ? 'ok' : 'warn'">{{ t(knowledgeStatusKey(item.status)) }} · {{ t(knowledgeAvailabilityKey(knowledgeAvailability(item,asOf))) }}</span></td><td><button type="button" class="btn xs" data-agent="knowledge-item" :data-status="item.status" :aria-pressed="item.id===activeId" @click="activeId=item.id;pane='read';dialogOpen=true">查看</button></td></tr><tr v-if="!visible.length"><td colspan="5" class="t-mute" style="text-align:center;padding:18px">{{ items.length ? t('agent.library.filter.none') : t('agent.knowledge.empty') }}</td></tr></tbody></table></div>
      <AgentAssetDialog :open="dialogOpen" :title="pane==='form' ? (state.editing.value ? t('agent.knowledge.editing',{n:state.editing.value.version}) : t('agent.knowledge.new')) : active?.title || t('agent.knowledge.viewTitle')" :wide="pane==='read'" :busy="state.mutating.value" @close="dialogOpen=false">
        <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><div class="toolbar"><div class="seg"><button type="button" :aria-pressed="pane==='read'" data-agent="knowledge-pane-read" @click="pane='read'">{{ t('agent.workspace.paneRead') }}</button><button type="button" :aria-pressed="pane==='form'" data-agent="knowledge-pane-form" @click="pane='form'">{{ t('agent.knowledge.edit') }}</button></div><span v-if="draftChanged" class="tag warn">{{ a('unsavedBadge') }}</span></div>
        <article v-if="active" v-show="pane==='read'" data-agent="knowledge-detail"><div class="kv"><span>{{ t('agent.knowledge.field.kind') }}</span><b>{{ t(knowledgeKindKey(active.kind)) }}</b></div><div class="kv"><span>{{ t('agent.library.field.version') }}</span><b>v{{ active.version }} · {{ t(knowledgeStatusKey(active.status)) }}</b></div><div class="kv"><span>{{ t('agent.library.field.valid') }}</span><span>{{ t('agent.knowledge.period',{from:active.validFrom,to:active.validTo}) }}</span></div><div class="kv"><span>{{ t('agent.library.field.applicable') }}</span><span>{{ t(knowledgeAvailabilityKey(knowledgeAvailability(active,asOf))) }}</span></div><div class="kv"><span>{{ t('agent.knowledge.field.source') }}</span><span>{{ t('agent.knowledge.sourceLine',{source:active.source}) }}</span></div><div class="kv"><span>{{ t('agent.library.field.confirmed') }}</span><span>{{ active.confirmedAt ? t('agent.knowledge.confirmedAt',{time:active.confirmedAt}) : t('agent.knowledge.notConfirmed') }}</span></div><div class="kv"><span>{{ t('agent.library.field.updated') }}</span><span class="mono">{{ active.updatedAt }}</span></div><pre class="raw-text">{{ active.content }}</pre><p v-if="isKnowledgeSelectable(active,asOf)" class="fine">{{ t('agent.knowledge.selectNote',{max:KNOWLEDGE_MAX_SELECTED}) }}</p><p class="fine">{{ a('stateNext') }}</p></article><p v-else v-show="pane==='read'" class="empty">{{ t('agent.library.pickOne') }}</p>
        <form v-show="pane==='form'" :id="formId" data-agent="knowledge-form" @submit.prevent="state.save">
          <div class="row2"><AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.title')"><input :id="id" v-model="state.draft.title" class="input" :maxlength="KNOWLEDGE_LIMITS.title" autocomplete="off" :disabled="disabled()"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.kind')"><select :id="id" v-model="state.draft.kind" class="select" :disabled="disabled()"><option v-for="kind in KNOWLEDGE_KINDS" :key="kind" :value="kind">{{ t(knowledgeKindKey(kind)) }}</option></select></AgentFormField></div>
          <AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.content')"><textarea :id="id" v-model="state.draft.content" class="textarea" rows="6" :maxlength="KNOWLEDGE_LIMITS.content" :disabled="disabled()"/></AgentFormField>
          <AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.source')" :hint="t('agent.knowledge.field.sourceHint')"><input :id="id" v-model="state.draft.source" class="input" :maxlength="KNOWLEDGE_LIMITS.source" autocomplete="off" :disabled="disabled()"/></AgentFormField>
          <div class="row2"><AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.validFrom')"><input :id="id" v-model="state.draft.validFrom" class="input" type="date" :disabled="disabled()"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.knowledge.field.validTo')"><input :id="id" v-model="state.draft.validTo" class="input" type="date" :disabled="disabled()"/></AgentFormField></div>
          <p class="fine">{{ t('agent.knowledge.field.dateHint') }}</p><ul v-if="state.issues.value.length" class="error-text" role="alert"><li v-for="issue in state.issues.value" :key="issue">{{ issue }}</li></ul><p class="fine">{{ draftChanged ? a('stateUnsaved') : state.editing.value ? a('stateClean') : a('stateNew') }}</p>
        </form>
        <template #footer><template v-if="pane==='form'"><button v-if="state.editing.value" type="button" class="btn" data-agent="knowledge-cancel-edit" :disabled="state.mutating.value" @click="state.cancelEdit">{{ t('agent.knowledge.cancelEdit') }}</button><button type="submit" :form="formId" class="btn primary" data-agent="knowledge-save" :disabled="disabled()">{{ state.mutating.value ? t('agent.knowledge.saving') : t('agent.knowledge.saveDraft') }}</button></template><template v-else-if="active"><button v-if="active.status!=='retired'" type="button" class="btn danger" data-agent="knowledge-retire" :disabled="disabled()" @click="state.retire(active)">{{ t('agent.knowledge.retire') }}</button><button type="button" class="btn" data-agent="knowledge-edit" :disabled="disabled()" @click="state.startEdit(active)">{{ t('agent.knowledge.edit') }}</button><button v-if="active.status==='draft'" type="button" class="btn primary" data-agent="knowledge-confirm" :disabled="disabled()" @click="state.confirm(active)">{{ t('agent.knowledge.confirm') }}</button></template></template>
      </AgentAssetDialog>
    </template>
  </section>
</template>
