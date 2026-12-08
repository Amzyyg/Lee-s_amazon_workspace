<script setup lang="ts">
// Right pane of the method workbench: the EPHEMERAL PiAgent discussion about the open method (in memory only; dropped on method switch, view exit, refresh).
// Sending is the only model call (billable, the model is named); it carries the current canvas, the guide, the focused node and - while still valid - the last
// unauthorized proposal. A proposal appears as a diff card against the CURRENT canvas; its button authorizes applying it to the DRAFT only. Nothing here saves.
import { computed, nextTick, ref, watch } from 'vue'
import { t, type MessageKey } from '../../i18n'
import AgentMethodDiff from './AgentMethodDiff.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import { validateCandidate, type MethodDiff } from './agentMethods'
import { nodeName } from './methodCanvas'
import type { AgentMethodAuthoringState } from './useAgentMethodAuthoring'
import type { AgentMethodsState } from './useAgentMethods'
import './agentPrototype.css'

const props = defineProps<{ ai: AgentMethodAuthoringState; state: AgentMethodsState; model: string; allowed: boolean }>()
const ai = props.ai
const s = props.state

const inputRef = ref<HTMLTextAreaElement | null>(null)
const logRef = ref<HTMLElement | null>(null)
/** Prototype shortcut chips: a click SENDS the full prompt at once (like the reference `sendQuickPrompt`) - one billable model call through the normal send path. */
const CAPS: Array<{ id: string; label: MessageKey; prompt: MessageKey }> = [
  { id: 'blindspots', label: 'agent.methods.wb.cap.blindspots', prompt: 'agent.methods.wb.cap.blindspots.prompt' },
  { id: 'trim', label: 'agent.methods.wb.cap.trim', prompt: 'agent.methods.wb.cap.trim.prompt' },
  { id: 'extend', label: 'agent.methods.wb.cap.extend', prompt: 'agent.methods.wb.cap.extend.prompt' },
]
const hasDiscussion = computed(() => ai.turns.value.length > 0 || ai.generating.value || ai.prompt.value !== '')
const pendingId = computed(() => ai.turns.value.find((turn) => turn.proposal?.status === 'pending')?.id ?? null)

interface Line { kind: 'add' | 'chg' | 'del'; tag: string; text: string }
/** One readable line per difference of the live proposal against the current canvas. */
function linesOf(diff: MethodDiff | null): Line[] {
  if (!diff) return []
  const name = (node: { id: string; title: string }): string => nodeName(node)
  const lines: Line[] = []
  for (const change of diff.fields) lines.push({ kind: 'chg', tag: t('agent.methods.wb.tag.chgField'), text: t(`agent.methods.field.${change.field}`) })
  for (const node of diff.nodes.added) lines.push({ kind: 'add', tag: t('agent.methods.wb.tag.addNode'), text: name(node) })
  for (const node of diff.nodes.removed) lines.push({ kind: 'del', tag: t('agent.methods.wb.tag.delNode'), text: name(node) })
  for (const change of diff.nodes.changed) lines.push({ kind: 'chg', tag: t('agent.methods.wb.tag.chgNode'), text: `${name(change.after)} (${change.fields.map((field) => t(`agent.methods.wb.fieldName.${field}`)).join(' / ')})` })
  for (const edge of diff.edges.added) lines.push({ kind: 'add', tag: t('agent.methods.wb.tag.addEdge'), text: `${edge.from} → ${edge.to}${edge.label ? ` · ${edge.label}` : ''}` })
  for (const edge of diff.edges.removed) lines.push({ kind: 'del', tag: t('agent.methods.wb.tag.delEdge'), text: `${edge.from} → ${edge.to}` })
  for (const change of diff.edges.changed) lines.push({ kind: 'chg', tag: t('agent.methods.wb.tag.chgEdge'), text: `${change.after.from} → ${change.after.to}` })
  return lines
}
const liveLines = computed(() => linesOf(ai.diff.value))

function focusInput(): void {
  void nextTick(() => inputRef.value?.focus())
}
function quickSend(key: MessageKey): void {
  if (!ai.canCompose.value) return
  ai.prompt.value = t(key)
  void ai.generate()
}
/** Reference `prefillFollowUp`: fills the follow-up text and focuses the input; it never sends. */
function refine(): void {
  if (ai.generating.value) return
  ai.prompt.value = t('agent.methods.wb.refinePrefill')
  focusInput()
}
function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  void ai.generate()
}
watch([() => ai.turns.value, () => ai.pendingUser.value, () => ai.streamText.value, () => ai.generating.value], () => {
  void nextTick(() => { if (logRef.value) logRef.value.scrollTop = logRef.value.scrollHeight })
})

defineExpose({ focusInput })
</script>

<template>
  <aside class="pkg-pane preview-pane method-assistant" data-agent="method-ai" :aria-label="t('agent.methods.ai.title')">
    <div class="pane-h"><AgentNextIcon name="logo"/><b>{{ t('agent.methods.wb.aiName') }}</b><span class="sp"/><button type="button" class="btn xs" data-agent="method-ai-reset" :disabled="!hasDiscussion" :title="t('agent.methods.wb.resetTitle')" @click="ai.reset()"><AgentNextIcon name="refresh" class="sm"/>{{ t('agent.methods.wb.reset') }}</button></div>
    <div class="method-assistant-info stack">
      <details class="advanced" data-agent="method-ai-ephemeral"><summary>{{ t('agent.methods.wb.ephemeral') }}</summary><div class="advanced-body"><p class="fine"><b>{{ t('agent.methods.wb.ephemeralTitle') }}</b> {{ t('agent.methods.wb.ephemeralBody') }}</p></div></details>
      <div class="kv"><span>{{ t('agent.methods.wb.bound') }}</span><b data-agent="method-ai-bound">{{ s.open.value ? (s.draft.title.trim() || t('agent.methods.untitled')) : '—' }}</b></div>
      <p class="fine" data-agent="method-ai-model">{{ t('agent.methods.ai.modelTag',{model}) }}</p><p v-if="ai.focusNode.value" class="fine" data-agent="method-ai-focus" :data-node="ai.focusNode.value.id">{{ t('agent.methods.wb.focus',{node:nodeName(ai.focusNode.value)}) }}</p><p v-else class="fine" data-agent="method-ai-focus">{{ t('agent.methods.wb.noFocus') }}</p>
    </div>
    <div ref="logRef" class="thread-scroll" data-agent="method-ai-dialogue" role="log" aria-live="polite" :aria-label="t('agent.methods.ai.title')" tabindex="0"><div class="thread">
      <p v-if="!s.open.value" class="empty" data-agent="method-ai-empty">{{ t('agent.methods.wb.pickFirst') }}</p>
      <template v-else>
        <p class="fine">{{ t('agent.methods.wb.contextNote',{nodes:s.draft.nodes.length}) }}</p><p v-if="ai.turns.value.length===0 && ai.pendingUser.value===null" class="empty" data-agent="method-ai-hint">{{ t('agent.methods.wb.discussHint') }}</p>
        <article v-for="turn in ai.turns.value" :key="turn.id" class="msg" :class="turn.role==='user'?'user':'ai'">
          <div v-if="turn.role==='user'" class="bubble preserve-text">{{ turn.content }}</div>
          <template v-else><div class="ai-av"><AgentNextIcon name="logo"/></div><div class="ai-body">
            <div v-if="turn.content" class="answer preserve-text" data-agent="method-ai-reply">{{ turn.content }}</div>
            <section v-if="turn.proposal" class="card stack" data-agent="method-ai-proposal" :data-status="turn.proposal.status">
              <div class="card-h"><AgentNextIcon name="file"/><b>{{ t('agent.methods.wb.previewTitle') }}</b><span v-if="turn.id===pendingId" class="tag r">{{ t('agent.methods.wb.previewCount',{n:ai.diff.value?.count??0}) }}</span></div>
              <template v-if="turn.id===pendingId">
                <div v-if="liveLines.length>0" class="stack" data-agent="method-ai-lines"><p v-for="(line,index) in liveLines" :key="index" class="fine"><span class="tag" :class="line.kind==='add'?'ok':line.kind==='del'?'bad':'accent'">{{ line.kind==='add'?'+':line.kind==='del'?'−':'✎' }} {{ line.tag }}</span> {{ line.text }}</p></div>
                <details v-if="ai.diff.value && !ai.diff.value.identical" class="advanced"><summary>{{ t('agent.methods.wb.fullDiff') }}</summary><div class="advanced-body"><AgentMethodDiff :diff="ai.diff.value" against="current"/></div></details>
                <p v-if="ai.applyBlock.value" class="banner" data-agent="method-ai-block" role="status">{{ t(ai.applyBlock.value) }}</p>
                <div class="actions"><button type="button" class="btn primary sm" data-agent="method-ai-apply" :disabled="!ai.canApply.value" @click="ai.apply()"><AgentNextIcon name="check"/>{{ t('agent.methods.ai.apply') }}</button><button type="button" class="btn sm" data-agent="method-ai-refine" :disabled="ai.generating.value" @click="refine">{{ t('agent.methods.wb.refine') }}</button></div><p class="fine">{{ t('agent.methods.wb.applyNote') }}</p>
              </template>
              <p v-else-if="turn.proposal.status==='applied'" class="notice-text" data-agent="method-ai-applied">{{ t('agent.methods.wb.applied',{n:turn.proposal.addedIds.length}) }}</p><p v-else-if="turn.proposal.status==='superseded'" class="fine" data-agent="method-ai-superseded">{{ t('agent.methods.wb.superseded') }}</p><p v-else-if="turn.proposal.status==='stale'" class="fine" data-agent="method-ai-stale">{{ t('agent.methods.wb.stale') }}</p><ul v-else class="error-text" data-agent="method-ai-issues" role="alert"><li v-for="(issue,index) in validateCandidate(turn.proposal.candidate)" :key="index">{{ t(issue.key,issue.params) }}</li></ul>
            </section>
          </div></template>
        </article>
        <article v-if="ai.pendingUser.value!==null" class="msg user"><div class="bubble preserve-text" data-agent="method-ai-pending">{{ ai.pendingUser.value }}</div></article>
        <article v-if="ai.generating.value" class="msg ai" data-agent="method-ai-stream" role="status"><div class="ai-av"><AgentNextIcon name="logo"/></div><div class="ai-body"><span class="fine" data-agent="method-ai-stream-label">{{ t('agent.methods.ai.streamLabel') }}</span><pre class="raw-text">{{ ai.streamText.value || t('agent.methods.ai.waiting') }}</pre><div class="actions"><button type="button" class="btn sm" data-agent="method-ai-cancel" @click="ai.cancel()"><AgentNextIcon name="stop"/>{{ t('agent.methods.ai.cancel') }}</button></div></div></article>
      </template>
    </div></div>
    <div class="composer-wrap">
      <p v-if="!allowed" class="banner" role="status" data-agent="method-ai-unavailable">{{ t('agent.methods.ai.unavailable') }}</p><p v-if="s.historyView.value" class="banner" role="status" data-agent="method-ai-history-block">{{ t('agent.methods.wb.historyBlocked') }}</p><p v-if="ai.error.value" class="error-text" data-agent="method-ai-error" role="alert">{{ ai.error.value }}</p><p v-if="ai.notice.value" class="notice-text" data-agent="method-ai-notice" role="status">{{ ai.notice.value }}</p>
      <div class="actions" data-agent="method-ai-caps"><button v-for="cap in CAPS" :key="cap.id" type="button" class="btn xs" :data-cap="cap.id" :disabled="!ai.canCompose.value" :title="`${t(cap.prompt)} — ${t('agent.methods.wb.capNote')}`" @click="quickSend(cap.prompt)">{{ t(cap.label) }}</button></div><p class="fine" data-agent="method-ai-caps-note">{{ t('agent.methods.wb.capNote') }}</p>
      <form class="composer" data-agent="method-ai-form" @submit.prevent="ai.generate()"><textarea ref="inputRef" v-model="ai.prompt.value" rows="2" maxlength="6000" data-agent="method-ai-prompt" :disabled="ai.generating.value || !s.open.value" :placeholder="t('agent.methods.wb.placeholder')" :aria-label="t('agent.methods.ai.prompt')" @keydown="onKey"/><div class="comp-bar"><span class="fine">{{ t('agent.methods.wb.keys') }}</span><div class="comp-right"><button type="submit" class="send" data-agent="method-ai-send" :disabled="!ai.canGenerate.value" :aria-label="ai.generating.value ? t('agent.methods.ai.generating') : t('agent.methods.wb.send')"><AgentNextIcon name="send"/></button></div></div></form>
      <p class="fine" data-agent="method-ai-billing">{{ t('agent.methods.wb.billing',{model}) }}</p>
    </div>
  </aside>
</template>
