<script setup lang="ts">
// Compact chat selector for memories and text-only skills. Opening it (or switching conversation) performs no request: Load is an
// explicit click. It offers only ACTIVE entries that fit this conversation (workspace-wide ones everywhere, business ones only for the
// exact same scope). Nothing is ever selected automatically, and a selection exists only until the send that is accepted.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BusinessScope } from '../../types/agent'
import { libraryScopeOf, libraryScopeText } from './agentLibrary'
import type { AgentLibraryState } from './useAgentLibrary'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

const props = defineProps<{
  memories: AgentLibraryState
  skills: AgentLibraryState
  /** Panel-wide lock (sending, stopping, loading a conversation, pending attach/scope write ...). */
  locked: boolean
  /** The scope in force (conversation's own or the confirmed draft); null = ordinary conversation or none yet. */
  scope: BusinessScope | null
}>()
defineEmits<{ (e: 'manage', family: 'memory' | 'skill'): void }>()

const sections = computed(() => [props.memories, props.skills])
const currentScope = computed(() => {
  const scope = libraryScopeOf(props.scope)
  return scope === null ? null : libraryScopeText(scope)
})
const disabled = (state: AgentLibraryState): boolean => props.locked || state.busy.value
const canPick = (state: AgentLibraryState, id: string): boolean => !disabled(state) && (state.selected.value.some((item) => item.id === id) || state.selected.value.length < state.max)
</script>

<template>
  <section class="stack" data-agent="library-panel" :aria-label="t('agent.library.selectorTitle')">
    <p class="fine">{{ t('agent.library.selectorIntro') }}</p><p class="fine" data-agent="library-scope-note">{{ currentScope === null ? t('agent.library.scopeNoteNone') : t('agent.library.scopeNote', { scope: currentScope }) }}</p>
    <section v-for="state in sections" :key="state.collection" class="card" :data-agent="`${state.family}-selector`" :aria-busy="state.busy.value">
      <div class="card-h"><AgentNextIcon :name="state.family==='memory'?'memory':'skill'"/><b>{{ t(state.family==='memory'?'agent.memory.selectorTitle':'agent.skill.selectorTitle') }}</b><button type="button" class="link-btn r" :data-agent="`${state.family}-manage`" @click="$emit('manage', state.family)">{{ t('agent.library.manageLink') }}</button></div>
      <p class="fine">{{ t(state.family==='memory'?'agent.memory.selectorNote':'agent.skill.selectorNote', { max: state.max }) }}</p>
      <div class="actions"><button type="button" class="btn sm" :data-agent="`${state.family}-load`" :disabled="disabled(state)" @click="state.load">{{ state.loading.value ? t('agent.action.loading') : state.list.value ? t('agent.library.reload') : t('agent.library.load') }}</button><span v-if="state.needsReload.value" class="tag warn">{{ t('agent.library.reloadHint') }}</span></div>
      <p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p><p v-if="state.error.value" class="error-text" :data-agent="`${state.family}-selector-error`" role="alert">{{ state.error.value }}</p>
      <template v-if="state.list.value">
        <p class="fine" :data-agent="`${state.family}-selected-count`">{{ t('agent.library.selected', { n: state.selected.value.length, max: state.max }) }}</p>
        <p v-if="state.selectable.value.length===0" class="empty" :data-agent="`${state.family}-none`">{{ t(state.family==='memory'?'agent.memory.noneSelectable':'agent.skill.noneSelectable') }}</p>
        <template v-else><label v-for="item in state.selectable.value" :key="item.id" class="pop-row check-row" :data-agent="`${state.family}-pick`"><input type="checkbox" :checked="state.selected.value.some((ref)=>ref.id===item.id)" :disabled="!canPick(state,item.id)" @change="state.toggle(item)"/><span class="tx"><b>{{ item.title }}</b><span v-if="item.summary">{{ item.summary }}</span><span>v{{ item.version }} · {{ item.scope===null ? t('agent.library.scope.workspace') : libraryScopeText(item.scope) }}</span></span></label></template>
        <p v-if="state.list.value.items.length>state.selectable.value.length" class="fine" :data-agent="`${state.family}-hidden`">{{ t('agent.library.hiddenCount', { n: state.list.value.items.length-state.selectable.value.length }) }}</p>
      </template>
    </section>
  </section>
</template>
