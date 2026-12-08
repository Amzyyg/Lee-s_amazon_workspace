<script setup lang="ts">
// Compact chat selector for the manually maintained knowledge of ONE exact business identity. The full editor lives in the Knowledge
// management view (same state, same composable). Opening this panel performs no request; Load is an explicit click, and no entry is
// ever selected automatically. Nothing here is a business fact.
import { computed } from 'vue'
import { t } from '../../i18n'
import { KNOWLEDGE_MAX_SELECTED, type BusinessScope } from '../../types/agent'
import { describeScope } from './agentModel'
import { isKnowledgeSelectable, knowledgeKindKey } from './agentKnowledge'
import type { useAgentKnowledge } from './useAgentKnowledge'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

const props = defineProps<{
  state: ReturnType<typeof useAgentKnowledge>
  /** Panel-wide lock (sending, stopping, loading a conversation, pending attach/scope write ...). */
  locked: boolean
  /** The scope in force (conversation's own or the confirmed draft). null = ordinary conversation: knowledge is unavailable. */
  scope: BusinessScope | null
  /** false = not-yet-created draft: Load would first create an EMPTY conversation from the confirmed scope. */
  hasSession: boolean
}>()
defineEmits<{ (e: 'manage'): void }>()

const items = computed(() => props.state.list.value?.items ?? [])
const asOf = computed(() => props.state.list.value?.asOf ?? '')
/** Only confirmed entries that apply at the cutoff are offered here; everything else is managed in the Knowledge view. */
const applicable = computed(() => items.value.filter((item) => isKnowledgeSelectable(item, asOf.value)))
const disabled = (): boolean => props.locked || props.state.busy.value
const canPick = (id: string): boolean => !disabled() && (props.state.selected.value.some((item) => item.id === id) || props.state.selected.value.length < KNOWLEDGE_MAX_SELECTED)
</script>

<template>
  <section class="card" data-agent="knowledge-panel" :aria-label="t('agent.knowledge.title')" :aria-busy="state.busy.value">
    <div class="card-h"><AgentNextIcon name="kb"/><b>{{ t('agent.knowledge.title') }}</b><button type="button" class="link-btn r" data-agent="knowledge-manage" @click="$emit('manage')">{{ t('agent.library.manageLink') }}</button></div>
    <p class="fine">{{ t('agent.knowledge.share') }}</p>
    <p v-if="scope===null" class="banner" data-agent="knowledge-no-scope" role="status">{{ t('agent.knowledge.noScope') }}</p>
    <template v-else>
      <p class="fine" data-agent="knowledge-scope"><strong>{{ describeScope(scope,null) }}</strong></p><p class="fine">{{ t('agent.knowledge.cutoff',{date:scope.endDate}) }}</p><p v-if="!hasSession" class="banner">{{ t('agent.knowledge.createNote') }}</p>
      <div class="actions"><button type="button" class="btn sm" data-agent="knowledge-load" :disabled="disabled()" @click="state.load">{{ state.loading.value ? t('agent.action.loading') : state.list.value ? t('agent.knowledge.reload') : hasSession ? t('agent.knowledge.load') : t('agent.knowledge.createLoad') }}</button><span v-if="state.needsReload.value" class="tag warn">{{ t('agent.knowledge.reloadHint') }}</span></div>
    </template>
    <p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p><p v-if="state.error.value" class="error-text" data-agent="knowledge-error" role="alert">{{ state.error.value }}</p>
    <template v-if="scope!==null && state.list.value">
      <p class="fine">{{ t('agent.knowledge.selectNote',{max:KNOWLEDGE_MAX_SELECTED}) }}</p><p class="fine" data-agent="knowledge-selected-count">{{ t('agent.knowledge.selected',{n:state.selected.value.length,max:KNOWLEDGE_MAX_SELECTED}) }}</p>
      <p v-if="applicable.length===0" class="empty" data-agent="knowledge-none">{{ t('agent.knowledge.noneApplicable') }}</p>
      <template v-else><label v-for="item in applicable" :key="item.id" class="pop-row check-row" data-agent="knowledge-item" :data-status="item.status"><input type="checkbox" :checked="state.selected.value.some((ref)=>ref.id===item.id)" :disabled="!canPick(item.id)" @change="state.toggle(item)"/><span class="tx"><b>{{ item.title }}</b><span>{{ t(knowledgeKindKey(item.kind)) }} · v{{ item.version }} · {{ t('agent.knowledge.period',{from:item.validFrom,to:item.validTo}) }}</span></span></label></template>
      <p v-if="items.length>applicable.length" class="fine" data-agent="knowledge-hidden">{{ t('agent.knowledge.hiddenCount',{n:items.length-applicable.length}) }}</p>
    </template>
  </section>
</template>
