<script setup lang="ts">
// Memory / Skills management view (inside /agent, no route). One component for both collections: a memory is a manually maintained note
// (workspace-wide or bound to one exact business identity), a skill is a TEXT-ONLY procedure (always workspace-wide, runs nothing).
// Nothing loads by opening the view; Load / Save / Confirm-Enable / Invalidate-Disable are explicit clicks and nothing is ever selected
// for a message here. The conversation's automatic compaction metadata is shown separately and is NOT an editable memory.
import { computed, reactive, ref, useId, watch } from 'vue'
import { t, type MessageKey } from '../../i18n'
import { LIBRARY_LIMITS, LIBRARY_STATUSES, type BusinessScope, type Conversation } from '../../types/agent'
import { emptyLibraryFilter, filterLibraryItems, libraryAvailability, libraryAvailabilityKey, libraryContentLimit, libraryScopeText, libraryStatusKey } from './agentLibrary'
import type { AgentLibraryState } from './useAgentLibrary'
import { assetText as a } from './agentAssetUi'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'

const props = defineProps<{
  state: AgentLibraryState
  /** Panel-wide lock (sending, stopping, loading a conversation, pending attach/scope write ...). */
  locked: boolean
  /** The visible saved conversation (compaction metadata and the source of a business memory's scope), or null. */
  session: Conversation | null
  /** The scope in force (conversation's own or the confirmed draft), only used to say whether an entry is usable here. */
  scope: BusinessScope | null
}>()

const family = props.state.family
const isMemory = family === 'memory'
const fk = (suffix: string, params?: Record<string, string | number>): string => t(`agent.${family}.${suffix}` as MessageKey, params)
const filter = reactive(emptyLibraryFilter())
const activeId = ref<string | null>(null)
const items = computed(() => props.state.list.value?.items ?? [])
const visible = computed(() => filterLibraryItems(items.value, filter))
const active = computed(() => items.value.find((item) => item.id === activeId.value) ?? null)
const disabled = (): boolean => props.locked || props.state.busy.value
const compaction = computed(() => props.session?.compaction ?? null)
/** Why a business memory cannot be created right now (honest, never a fake option). */
const businessReason = computed<MessageKey>(() => {
  if (props.session === null) return 'agent.memory.scopeNoSession'
  if (props.session.businessScope === null) return 'agent.memory.scopeUnbound'
  return 'agent.memory.scopeBusy'
})
const scopeText = (scope: Parameters<typeof libraryScopeText>[0] | null): string => (scope === null ? t('agent.library.scope.workspace') : libraryScopeText(scope))
const time = (value: string): string => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}
/** Presentation only: which pane of the detail column is visible. The draft lives in the composable and is never touched here. */
const pane = ref<'read' | 'form'>('read')
const dialogOpen = ref(false)
const formId = useId(), filtersOpen = ref(false)
watch(() => props.state.editing.value, (value) => { if (value) { pane.value = 'form'; dialogOpen.value = true } })
watch(activeId, () => { pane.value = 'read' })
const draftChanged = computed(() => {
  const d = props.state.draft, ref = props.state.editing.value, m = props.state.memory
  if (!ref) return Boolean(d.title || d.summary || d.content) || (isMemory && (m.purpose !== 'preference' || m.validFrom !== '' || m.validTo !== ''))
  // The editing ref is {id, version}; compare with that exact stored version (unknown base = treat as in progress).
  const e = items.value.find((item) => item.id === ref.id && item.version === ref.version)
  return !e || d.title !== e.title || d.summary !== e.summary || d.content !== e.content || d.source !== e.source
    || (isMemory && (m.purpose !== (e.purpose ?? 'preference') || m.validFrom !== (e.validFrom ?? '') || m.validTo !== (e.validTo ?? '') || m.keepActive))
})
/** Status of the memory being edited: only an ACTIVE one offers the explicit "keep active" choice (API §4). */
const editingStatus = computed(() => { const ref = props.state.editing.value; return ref ? items.value.find((item) => item.id === ref.id)?.status ?? null : null })
/** Older records lack the additive field: shown as the API default (preference, no window), never guessed. */
const purposeText = (purpose: 'preference' | 'goal' | undefined): string => (purpose === 'goal' ? '目标' : '偏好')
const validityText = (item: { validFrom?: string | null; validTo?: string | null }): string => (item.validFrom && item.validTo ? `${item.validFrom} ~ ${item.validTo}` : '无期限')
const historyOpen = computed(() => props.state.history.value !== null && props.state.history.value.id === active.value?.id)
</script>

<template>
  <section :data-agent="`${family}-view`" tabindex="-1" :aria-label="fk('viewTitle')" :aria-busy="state.busy.value">
    <div class="banner" :class="{info:!isMemory}"><AgentNextIcon :name="isMemory ? 'memory' : 'skill'"/><span>{{ fk('intro') }} {{ fk('boundary') }}</span></div>
    <div class="sec-h"><h2>{{ fk('viewTitle') }}</h2><p>{{ state.list.value ? `${items.length} 个条目` : t('agent.library.loadNote') }}</p><div class="r"><button type="button" class="icon-btn" aria-label="筛选条目" :aria-expanded="filtersOpen" @click="filtersOpen=!filtersOpen"><AgentNextIcon name="search" class="sm"/></button><button type="button" class="btn sm" :data-agent="`${family}-manage-load`" :title="t('agent.library.loadNote')" :disabled="disabled()" @click="state.load">{{ state.loading.value ? t('agent.action.loading') : state.list.value ? t('agent.library.reload') : t('agent.library.load') }}</button><button v-if="draftChanged || state.editing.value" type="button" class="btn sm" @click="pane='form';dialogOpen=true">继续编辑<span v-if="draftChanged"> · 未保存</span></button><button v-if="state.list.value" type="button" class="btn primary sm" :data-agent="`${family}-new`" :disabled="disabled() || !!state.editing.value" @click="pane='form';dialogOpen=true"><AgentNextIcon name="plus" class="sm"/>{{ fk('new') }}</button></div></div>
    <p v-if="state.needsReload.value" class="fine">{{ t('agent.library.reloadHint') }}</p><p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p><p v-if="state.error.value" class="error-text" :data-agent="`${family}-error`" role="alert">{{ state.error.value }}</p>
    <template v-if="state.list.value">
      <div v-if="filtersOpen" class="toolbar" :data-agent="`${family}-filter`"><div class="search"><AgentNextIcon name="search" class="sm"/><input v-model="filter.query" type="search" autocomplete="off" :aria-label="t('agent.library.filter.search')" :placeholder="t('agent.library.filter.searchHint')"/></div><select v-model="filter.status" class="select toolbar-select" :aria-label="t('agent.library.filter.status')"><option value="">{{ t('agent.library.filter.all') }}</option><option v-for="status in LIBRARY_STATUSES" :key="status" :value="status">{{ t(libraryStatusKey(state.family,status)) }}</option></select><select v-if="isMemory" v-model="filter.scopeMode" class="select toolbar-select" :aria-label="t('agent.library.filter.scope')"><option value="">{{ t('agent.library.filter.all') }}</option><option value="workspace">{{ t('agent.library.scope.workspace') }}</option><option value="business">{{ t('agent.library.scope.business') }}</option></select></div>
      <div v-if="!visible.length" class="empty">{{ items.length ? t('agent.library.filter.none') : fk('empty') }}</div>
      <div v-else-if="isMemory" class="mem-list" :data-agent="`${family}-list`"><article v-for="item in visible" :key="item.id" class="mem-item"><span class="tag" :class="item.status==='active' ? 'ok' : item.status==='draft' ? 'warn' : ''">{{ t(libraryStatusKey(state.family,item.status)) }}</span><div class="tx"><p><b>{{ item.title }}</b><br/>{{ item.summary || item.content }}</p><span>{{ purposeText(item.purpose) }} · {{ validityText(item) }} · {{ scopeText(item.scope) }} · {{ item.source }} · {{ time(item.updatedAt) }} · v{{ item.version }}</span></div><div class="acts"><button v-if="item.status==='draft'" type="button" class="btn xs primary" :data-agent="`${family}-activate`" :disabled="disabled()" @click="state.activate(item)">{{ fk('activate') }}</button><button type="button" class="btn xs" :data-agent="`${family}-item`" :data-status="item.status" :aria-pressed="item.id===activeId" @click="activeId=item.id;pane='read';dialogOpen=true">查看</button><button type="button" class="btn xs" :disabled="disabled()" @click="state.startEdit(item)">{{ t('agent.library.edit') }}</button></div></article></div>
      <div v-else class="grid-cards" :data-agent="`${family}-list`"><article v-for="item in visible" :key="item.id" class="a-card" :class="{off:item.status==='retired'}"><div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="skill"/></span><div class="a-ttl"><b>{{ item.title }}</b><code>{{ item.id }}</code></div><span class="tag">文字 SOP</span></div><div class="a-desc">{{ item.summary || item.content }}</div><div class="a-tags"><span class="tag" :class="item.status==='active' ? 'ok' : 'warn'">{{ t(libraryStatusKey(state.family,item.status)) }}</span><span class="tag">v{{ item.version }}</span></div><div class="a-foot"><span>只提供步骤文本，不执行脚本</span><span class="sp"/><button type="button" class="btn xs" :data-agent="`${family}-item`" :data-status="item.status" :aria-pressed="item.id===activeId" @click="activeId=item.id;pane='read';dialogOpen=true">查看</button><button type="button" class="btn xs" :disabled="disabled()" @click="state.startEdit(item)">{{ t('agent.library.edit') }}</button></div></article></div>
    </template><p v-else class="empty" :data-agent="`${family}-not-loaded`">{{ t('agent.library.notLoaded') }}</p>
    <details v-if="isMemory" class="advanced" data-agent="memory-compaction"><summary>{{ t('agent.memory.compaction.title') }} · {{ compaction===null ? t('agent.memory.compaction.noSession') : compaction.count>0 ? t('agent.compaction.status',{n:compaction.count,time:compaction.lastAt ? time(compaction.lastAt) : '—'}) : t('agent.compaction.none') }}</summary><div class="advanced-body"><p v-if="compaction===null" class="fine" data-agent="memory-compaction-none">{{ t('agent.memory.compaction.noSession') }}</p><template v-else><p class="fine">{{ compaction.count>0 ? t('agent.compaction.status',{n:compaction.count,time:compaction.lastAt ? time(compaction.lastAt) : '—'}) : t('agent.compaction.none') }}</p><p v-if="compaction.count>0 && compaction.tokensBefore!==null" class="fine">{{ t('agent.compaction.before',{tokens:compaction.tokensBefore.toLocaleString('en-US')}) }}</p></template><p class="fine">{{ t('agent.memory.compaction.note') }}</p></div></details>

    <AgentAssetDialog v-if="state.list.value" :open="dialogOpen" :title="pane==='form' ? (state.editing.value ? t('agent.library.editing',{n:state.editing.value.version}) : fk('new')) : active?.title || fk('viewTitle')" :wide="!isMemory || pane==='read'" :busy="state.mutating.value" @close="dialogOpen=false">
      <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><div class="toolbar"><div class="seg"><button type="button" :aria-pressed="pane==='read'" :data-agent="`${family}-pane-read`" @click="pane='read'">{{ t('agent.workspace.paneRead') }}</button><button type="button" :aria-pressed="pane==='form'" :data-agent="`${family}-pane-form`" @click="pane='form'">{{ state.editing.value ? t('agent.library.edit') : fk('new') }}</button></div><span v-if="draftChanged" class="tag warn">{{ a('unsavedBadge') }}</span></div>
      <article v-if="active" v-show="pane==='read'" :data-agent="`${family}-detail`"><div class="kv"><span>{{ t('agent.library.field.version') }}</span><b>v{{ active.version }} · {{ t(libraryStatusKey(state.family,active.status)) }}</b></div><template v-if="isMemory"><div class="kv"><span>类型</span><span data-agent="memory-purpose">{{ purposeText(active.purpose) }}<template v-if="active.purpose===undefined">（旧记录默认）</template></span></div><div class="kv"><span>有效期</span><span class="mono" data-agent="memory-validity">{{ validityText(active) }}</span></div></template><div class="kv"><span>{{ t('agent.library.field.scope') }}</span><span :data-agent="`${family}-scope`">{{ scopeText(active.scope) }}</span></div><div class="kv"><span>{{ t('agent.library.field.usable') }}</span><span>{{ t(libraryAvailabilityKey(libraryAvailability(active,scope))) }}</span></div><div class="kv"><span>{{ t('agent.library.field.source') }}</span><span>{{ t('agent.library.sourceLine',{source:active.source}) }}</span></div><div class="kv"><span>{{ t('agent.library.field.activated') }}</span><span class="mono">{{ active.activatedAt ? time(active.activatedAt) : '—' }}</span></div><div class="kv"><span>{{ t('agent.library.field.updated') }}</span><span class="mono">{{ time(active.updatedAt) }}</span></div><p v-if="active.summary" class="fine">{{ active.summary }}</p><pre class="raw-text">{{ active.content }}</pre><p v-if="active.status==='retired'" class="fine">{{ fk('retiredNote') }}</p><p class="fine">{{ a('stateNext') }}</p>
        <section v-if="isMemory" class="stack" data-agent="memory-history"><div class="actions"><button type="button" class="btn sm" :disabled="state.historyLoading.value" @click="historyOpen ? state.closeHistory() : state.loadHistory(active)">{{ historyOpen ? '收起历史' : '查看版本历史（只读）' }}</button></div>
          <template v-if="historyOpen"><p v-if="state.historyLoading.value" class="fine" role="status">{{ t('agent.action.loading') }}</p><p v-else-if="state.historyError.value" class="error-text" role="alert">{{ state.historyError.value }}</p><p v-else-if="!state.history.value?.items.length" class="fine">没有历史版本记录。</p><ul v-else class="issue-list"><li v-for="rev in state.history.value?.items ?? []" :key="rev.version"><b>v{{ rev.version }}</b> · {{ t(libraryStatusKey(state.family,rev.status)) }} · {{ purposeText(rev.purpose) }} · {{ validityText(rev) }} · {{ time(rev.updatedAt) }} — {{ rev.title }}</li></ul><p class="fine">历史快照只读，不会恢复或启用任何版本。</p></template>
        </section>
      </article><p v-else v-show="pane==='read'" class="empty">{{ t('agent.library.pickOne') }}</p>
      <form v-show="pane==='form'" :id="formId" :data-agent="`${family}-form`" @submit.prevent="state.save">
        <p class="fine">{{ fk('formNote') }}</p>
        <AgentFormField v-slot="{id}" :label="t('agent.library.field.title')"><input :id="id" v-model="state.draft.title" class="input" :maxlength="LIBRARY_LIMITS.title" autocomplete="off" :disabled="disabled()"/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="fk('field.content')" :hint="`${fk('field.contentHint')} · ${state.draft.content.length} / ${libraryContentLimit(state.collection)}`"><textarea :id="id" v-model="state.draft.content" class="textarea" :rows="isMemory ? 3 : 8" :maxlength="libraryContentLimit(state.collection)" :disabled="disabled()"/></AgentFormField>
        <fieldset v-if="isMemory && !state.editing.value" class="form-fields field" data-agent="memory-scope-choice"><legend>{{ t('agent.memory.scopeLegend') }}</legend><label class="check-row"><input v-model="state.draft.scopeMode" type="radio" value="workspace" :disabled="disabled()"/>{{ t('agent.memory.scopeWorkspace') }}</label><label class="check-row"><input v-model="state.draft.scopeMode" type="radio" value="business" :disabled="disabled() || state.businessTarget.value===null"/><span v-if="state.businessTarget.value">{{ t('agent.memory.scopeBusiness',{scope:libraryScopeText(state.businessTarget.value.scope)}) }}</span><span v-else data-agent="memory-business-unavailable">{{ t('agent.memory.scopeBusinessNone') }} {{ t(businessReason) }}</span></label></fieldset><p v-else-if="!isMemory" class="fine">{{ t('agent.skill.scopeFixed') }}</p><p v-else class="fine">{{ t('agent.memory.scopeImmutable') }}</p>
        <AgentFormField v-slot="{id}" :label="t('agent.library.field.source')" :hint="t('agent.library.field.sourceHint')"><input :id="id" v-model="state.draft.source" class="input" :maxlength="LIBRARY_LIMITS.source" autocomplete="off" :disabled="disabled()"/></AgentFormField>
        <fieldset v-if="isMemory" class="form-fields field" data-agent="memory-purpose-choice"><legend>类型与有效期</legend>
          <div class="row2"><AgentFormField v-slot="{id}" label="类型"><select :id="id" v-model="state.memory.purpose" class="select" :disabled="disabled()"><option value="preference">偏好（长期有效，可选期限）</option><option value="goal">目标（必须填写有效期）</option></select></AgentFormField><span/></div>
          <div class="row2"><AgentFormField v-slot="{id}" label="有效期开始"><input :id="id" v-model="state.memory.validFrom" class="input" type="date" :disabled="disabled()"/></AgentFormField><AgentFormField v-slot="{id}" label="有效期结束"><input :id="id" v-model="state.memory.validTo" class="input" type="date" :disabled="disabled()"/></AgentFormField></div>
          <p class="fine">两端同时填写或都留空；到期后不再被选择或自动读取，历史快照不变。工作区目标按宿主上海日，精确产品范围目标按调查截止日期。</p>
          <label v-if="state.editing.value && editingStatus==='active'" class="check-row" data-agent="memory-keep-active"><input v-model="state.memory.keepActive" type="checkbox" :disabled="disabled()"/>保存后保持启用（我已确认修改内容；不勾选则新版本回到草稿，需要重新确认）</label>
        </fieldset>
        <details class="advanced"><summary>{{ t('agent.library.field.summary') }}</summary><div class="advanced-body"><AgentFormField v-slot="{id}" :label="t('agent.library.field.summary')" :hint="t('agent.library.field.summaryHint')"><input :id="id" v-model="state.draft.summary" class="input" :maxlength="LIBRARY_LIMITS.summary" autocomplete="off" :disabled="disabled()"/></AgentFormField></div></details>
        <ul v-if="state.issues.value.length" class="error-text" role="alert"><li v-for="issue in state.issues.value" :key="issue">{{ issue }}</li></ul><p class="fine">{{ draftChanged ? a('stateUnsaved') : state.editing.value ? a('stateClean') : a('stateNew') }}</p>
      </form>
      <template #footer><template v-if="pane==='form'"><button v-if="state.editing.value" type="button" class="btn" :data-agent="`${family}-cancel-edit`" :disabled="state.mutating.value" @click="state.cancelEdit">{{ t('agent.library.cancelEdit') }}</button><button type="submit" :form="formId" class="btn primary" :data-agent="`${family}-save`" :disabled="disabled()">{{ state.mutating.value ? t('agent.library.saving') : isMemory && state.memory.keepActive && editingStatus==='active' ? '保存（保持启用）' : t('agent.library.saveDraft') }}</button></template><template v-else-if="active"><button v-if="active.status!=='retired'" type="button" class="btn danger" :data-agent="`${family}-retire`" :disabled="disabled()" @click="state.retire(active)">{{ fk('retire') }}</button><button type="button" class="btn" :data-agent="`${family}-edit`" :disabled="disabled()" @click="state.startEdit(active)">{{ t('agent.library.edit') }}</button><button v-if="active.status==='draft'" type="button" class="btn primary" :data-agent="`${family}-activate`" :disabled="disabled()" @click="state.activate(active)">{{ fk('activate') }}</button></template></template>
    </AgentAssetDialog>
  </section>
</template>
