<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { useAgentAssetAuthoring } from './useAgentAssetAuthoring'
import type { Selection } from '../../types/agent'
import type { AssetCandidate, ProductCardWrite } from '../../types/agentAssets'
import AgentMarkdown from './AgentMarkdownView'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'
import { assetText as a } from './agentAssetUi'
const props = defineProps<{ target: 'card' | 'skill'; identity: string; current: ProductCardWrite | Record<string, string>; context?: ProductCardWrite | Record<string, string>; selection: Selection | null; model: string; sessionId?: string; taskIds: string[]; messageIds?: string[]; locked: boolean }>()
const emit = defineEmits<{ apply: [candidate: AssetCandidate]; busy: [busy: boolean] }>()
const state=useAgentAssetAuthoring({target:()=>props.target,identity:()=>props.identity,current:()=>props.current,context:()=>props.context??props.current,selection:()=>props.selection,sessionId:()=>props.sessionId,taskIds:()=>props.taskIds,messageIds:()=>props.messageIds??[],locked:()=>props.locked,onBusy:value=>emit('busy',value),onApply:value=>emit('apply',value)})
const {turns,candidate,busy,confirmed,applyConfirmed,request,error,changed,generate,apply,reset}=state
const paths = computed(() => candidate.value?.kind === 'skill' ? [...new Set([...Object.keys(candidate.value.files), ...candidate.value.remove])].sort() : [])
const beforeFile = (path: string): string => props.target === 'skill' ? String((props.current as Record<string, string>)[path] ?? '') : ''
const afterFile = (path: string): string => candidate.value?.kind === 'skill' ? candidate.value.files[path] ?? '' : ''
const removed = (path: string): boolean => candidate.value?.kind === 'skill' && candidate.value.remove.includes(path) && !(path in candidate.value.files)
const added = (path: string): boolean => props.target === 'skill' && !(path in (props.current as Record<string, string>))
const CARD_FIELDS = ['title','kind','targetType','targetId','market','tags','source','window','body'] as const
const cardValue = (card: ProductCardWrite, key: typeof CARD_FIELDS[number]): string => { const value = card[key]; return Array.isArray(value) ? value.join(', ') : String(value ?? '') }
/** Candidate vs CURRENT editor draft, field by field. Nothing is applied until the explicit confirmation below. */
const cardRows = computed(() => candidate.value?.kind === 'card' ? CARD_FIELDS.map(key => { const before = cardValue(props.current as ProductCardWrite, key), after = cardValue((candidate.value as Extract<AssetCandidate, { kind: 'card' }>).card, key); return { key, before, after, changed: before !== after } }) : [])
const changedCount = computed(() => props.target === 'card' ? cardRows.value.filter(row => row.changed).length : paths.value.length)
onBeforeUnmount(state.dispose)
</script>
<template>
  <section class="card stack" data-agent="asset-ai-candidate" :aria-label="a('ai')">
    <div class="card-h"><AgentNextIcon name="spark"/><b>{{ a('ai') }}</b><span class="tag r">{{ a('tasks') }} · {{ taskIds.length }}</span></div>
    <p class="fine">{{ a('model') }} · {{ model || '—' }}</p><p class="fine">{{ a('aiHint') }} {{ a('flowHint') }}</p>
    <div v-if="turns.length" class="thread" :aria-label="a('discussion')">
      <article v-for="(turn,index) in turns" :key="index" class="msg" :class="turn.role==='user'?'user':'ai'">
        <template v-if="turn.role==='user'"><div class="msg-meta"><b>{{ a('you') }}</b></div><div class="bubble preserve-text">{{ turn.content }}</div></template>
        <template v-else><div class="ai-av"><AgentNextIcon name="logo"/></div><div class="ai-body"><div class="msg-meta"><b>{{ a('assistant') }}</b></div><AgentMarkdown :source="turn.content"/></div></template>
      </article>
    </div>
    <div>
      <AgentFormField v-slot="{id}" :label="a('request')"><textarea :id="id" v-model="request" class="textarea" rows="3" maxlength="6000" :disabled="busy || locked"/></AgentFormField>
      <label class="check-row"><input v-model="confirmed" type="checkbox" :disabled="busy || locked"/>{{ a('confirmAI') }}</label>
      <div class="actions"><button type="button" class="btn primary" :disabled="locked || busy || !selection || !confirmed || !request.trim()" :aria-busy="busy" @click="generate"><AgentNextIcon name="send"/>{{ busy ? a('generate') + '…' : a('generate') }}</button><button v-if="busy" type="button" class="btn" @click="reset">{{ a('stop') }}</button><button v-else type="button" class="btn" :disabled="!turns.length && !candidate" @click="reset">{{ a('reset') }}</button></div>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    </div>
    <section v-if="candidate" class="stack" data-agent="asset-ai-compare">
      <div class="card-h"><AgentNextIcon name="file"/><b>{{ a('candidate') }}</b><span class="tag accent r">{{ changedCount }} · {{ a('fieldChanged') }}</span></div>
      <div v-if="candidate.kind==='card'" class="tbl-card table-scroll"><table class="tbl"><thead><tr><th>{{ a('field') }}</th><th>{{ a('before') }}</th><th>{{ a('after') }}</th></tr></thead><tbody><tr v-for="row in cardRows" :key="row.key"><th>{{ a(row.key==='targetType'?'target':row.key) }}<span v-if="row.changed" class="tag warn">{{ a('fieldChanged') }}</span></th><td><div class="preserve-text">{{ row.before || '—' }}</div></td><td><div class="preserve-text">{{ row.after || '—' }}</div></td></tr></tbody></table></div>
      <template v-else><details v-for="path in paths" :key="path" class="advanced" :open="paths.length===1"><summary>{{ path }} <span v-if="removed(path)" class="tag bad">{{ a('removed') }}</span><span v-else-if="added(path)" class="tag ok">{{ a('newFile') }}</span><span v-else class="tag warn">{{ a('fieldChanged') }}</span></summary><div class="advanced-body row2"><div><h5 class="sub-h">{{ a('before') }}</h5><pre class="raw-text">{{ beforeFile(path) || '—' }}</pre></div><div><h5 class="sub-h">{{ a('after') }}</h5><pre class="raw-text">{{ removed(path) ? a('removed') : afterFile(path) }}</pre></div></div></details></template>
      <p v-if="changed" class="banner" role="status">{{ a('changed') }}</p>
      <div class="actions"><label class="check-row"><input v-model="applyConfirmed" type="checkbox" :disabled="changed || busy || locked"/>{{ a('apply') }}</label><button type="button" class="btn primary" data-agent="asset-ai-apply" :disabled="!applyConfirmed || changed || busy || locked" @click="apply"><AgentNextIcon name="check"/>{{ a('apply') }}</button></div>
    </section>
    <p v-else-if="!busy" class="fine">{{ a('noCandidate') }}</p>
  </section>
</template>