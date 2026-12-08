<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { t, type MessageKey } from '../../i18n'
import type { AuthoringTarget } from '../../types/agent'
import type { AgentAuthoringState } from './useAgentAuthoring'
import AgentFormField from './AgentFormField.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'
const props = defineProps<{state:AgentAuthoringState;locked:boolean;model:string;currentDraft:string;canFill:boolean;needsReplace:boolean}>()
defineEmits<{(e:'fill'):void}>()
const candidatePanel = ref<HTMLElement | null>(null)
const targets:{value:AuthoringTarget;label:MessageKey}[] = [
  {value:'roles',label:'agent.author.roles'}, {value:'knowledge',label:'agent.knowledge.viewTitle'},
  {value:'memories',label:'agent.memory.viewTitle'}, {value:'skills',label:'agent.skill.viewTitle'},
]
function reply(content:string):string { return (JSON.parse(content) as {reply:string}).reply }
watch(() => props.state.readyCandidate.value, async candidate => {
  if (!candidate) return
  await nextTick()
  candidatePanel.value?.scrollIntoView({block:'nearest', behavior:'auto'})
})
</script>
<template>
  <section class="stack" data-agent="authoring-view">
    <div class="banner info" data-agent="authoring-steps" role="note"><AgentNextIcon name="info"/><div>{{ t('agent.workspace.authorSteps') }}<p class="fine">{{ t('agent.polish.authoringIntro') }} · {{ t('agent.author.model') }} {{ model }}</p></div></div>
    <form class="card" @submit.prevent="state.generate">
      <div class="card-h"><AgentNextIcon name="spark"/><b>{{ t('agent.polish.request') }}</b><button type="button" class="link-btn r" @click="state.reset">{{ t('agent.author.reset') }}</button></div>
      <AgentFormField v-slot="{id}" :label="t('agent.author.target')"><select :id="id" v-model="state.target.value" class="select" :disabled="state.fixed.value"><option v-for="item in targets" :key="item.value" :value="item.value">{{ t(item.label) }}</option></select></AgentFormField>
      <details class="advanced" :open="!state.fixed.value"><summary>{{ t('agent.author.context') }} <span class="tag">{{ state.context.value.length }} / 8000</span></summary><div class="advanced-body"><AgentFormField v-slot="{id}" :label="t('agent.author.context')"><textarea :id="id" v-model="state.context.value" class="textarea" rows="5" maxlength="8000" :disabled="state.fixed.value"/></AgentFormField></div></details>
      <AgentFormField v-slot="{id}" :label="t('agent.author.prompt')"><textarea :id="id" v-model="state.prompt.value" class="textarea" rows="4" maxlength="6000" :disabled="state.busy.value"/></AgentFormField>
      <details class="advanced"><summary>{{ t('agent.polish.limits') }}</summary><div class="advanced-body"><p class="fine">{{ t('agent.author.limits') }}</p></div></details>
      <p class="fine">{{ t('agent.author.billing') }}</p>
      <label class="check-row"><input v-model="state.confirmed.value" type="checkbox" :disabled="state.busy.value"/>{{ t('agent.author.consent') }}</label>
      <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p>
      <div class="actions end"><button v-if="state.busy.value" type="button" class="btn" @click="state.cancel">{{ t('agent.author.cancel') }}</button><button type="submit" class="btn primary" :disabled="locked||state.busy.value||!state.confirmed.value">{{ state.busy.value ? t('agent.action.loading') : t('agent.author.generate') }}</button></div>
    </form>
    <div v-if="state.messages.value.length" class="thread" aria-live="polite" :aria-label="t('agent.polish.dialogue')">
      <article v-for="(message,index) in state.messages.value" :key="index" class="msg" :class="message.role==='user'?'user':'ai'">
        <template v-if="message.role==='user'"><div class="msg-meta"><b>{{ t('agent.chat.you') }}</b></div><div class="bubble preserve-text">{{ message.content }}</div></template>
        <template v-else><div class="ai-av"><AgentNextIcon name="logo"/></div><div class="ai-body"><div class="msg-meta"><b>{{ t('agent.chat.assistant') }}</b></div><div class="answer preserve-text">{{ reply(message.content) }}</div></div></template>
      </article>
    </div>
    <section v-if="state.readyCandidate.value" ref="candidatePanel" class="card" data-agent="authoring-candidate" tabindex="-1">
      <div class="card-h"><AgentNextIcon name="file"/><b>{{ state.readyCandidate.value.title }}</b><span class="tag warn r">{{ t('agent.author.preview') }}</span></div>
      <p class="fine">{{ state.readyCandidate.value.source }}</p><p v-if="state.readyCandidate.value.summary">{{ state.readyCandidate.value.summary }}</p>
      <div v-if="currentDraft" class="row2" data-agent="authoring-compare"><div><h4 class="sub-h">{{ t('agent.polish.existingDraft') }}</h4><pre class="raw-text">{{ currentDraft }}</pre></div><div><h4 class="sub-h">{{ t('agent.author.preview') }}</h4><pre class="raw-text">{{ state.readyCandidate.value.content }}</pre></div></div>
      <pre v-else class="raw-text">{{ state.readyCandidate.value.content }}</pre>
      <label v-if="needsReplace" class="check-row"><input v-model="state.overwrite.value" type="checkbox"/>{{ t('agent.author.replace') }}</label><p v-if="!canFill" class="banner">{{ t('agent.author.fillBlocked') }}</p>
      <div class="actions"><span class="fine">{{ t('agent.polish.draftHint') }}</span><button type="button" class="btn primary" :disabled="!canFill||locked||state.busy.value||(needsReplace&&!state.overwrite.value)" @click="$emit('fill')">{{ t('agent.author.fill') }}</button></div>
    </section>
    <div v-else class="empty"><strong>{{ state.busy.value ? t('agent.action.loading') : t('agent.polish.candidateWaiting') }}</strong><p>{{ state.result.value ? t('agent.author.noCandidate') : t('agent.polish.candidateHint') }}</p></div>
  </section>
</template>
