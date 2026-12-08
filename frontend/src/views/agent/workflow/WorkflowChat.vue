<script setup lang="ts">
// Right panel: the COMPLETE user-visible task timeline plus the explain-only task chat composer. The timeline merges, in event
// sequence order, uploads / bindings / question-set saves, run status and real script/progress steps, produced result files and the
// persisted public messages (execution directives are user messages; each model request's public reply is its own assistant
// message whose content grows in place while `streaming`). A message is shown once, at its first referencing event, with the
// snapshot's current content; the event's short notification is never shown as a body. No internal thinking, raw files or tool
// payloads exist in this data. The composer never reruns a step, rebinds inputs or edits the template.
// Display: contiguous status/progress events of one run (model requests, tool and script steps) fold into a compact, collapsed
// "执行过程" span with a live one-line summary; every event stays in it (expand to read). Public messages, uploads, result
// files, errors and terminal statuses always stay visible in place. The list follows the latest content unless the reader
// scrolled up (then "回到最新" resumes); only the list container itself is scrolled.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { workflowDownloadUrl } from '../../../api/agentWorkflow'
import type { WorkflowArtifact, WorkflowMessage } from '../../../types/agentWorkflow'
import AgentMarkdown from '../AgentMarkdownView'
import AgentNextIcon from '../AgentNextIcon.vue'
import WorkflowModelPicker from './WorkflowModelPicker.vue'
import { useFollowScroll } from './useFollowScroll'
import type { WorkflowSelectionState } from './useWorkflowSelection'
import type { WorkflowTaskState } from './useWorkflowTask'
import { artifactById, buildTimeline, groupTimeline, processSummary, progressOf, runById, type ProcessSpan, type ProcessSummary, type TimelineItem } from './workflowModel'
import { formatTime, wt, type WorkflowTextKey } from './workflowText'

/** `open` mirrors the parent's v-show so a re-shown panel lands on the latest (or the reader's kept position). */
const props = withDefaults(defineProps<{ state: WorkflowTaskState; selection: WorkflowSelectionState; open?: boolean }>(), { open: true })
const emit = defineEmits<{ close: [] }>()
const message = ref('')
const artifactId = ref('')
const error = ref('')
const listEl = ref<HTMLElement | null>(null)
const follow = useFollowScroll(listEl)
const { following, unseen } = follow
/** Expanded process spans by stable key: survives polls, replaced snapshots and hiding the panel. */
const expanded = reactive(new Set<string>())

type ProcessEntry = ProcessSpan & { summary: ProcessSummary }
type Entry = TimelineItem | ProcessEntry

const task = computed(() => props.state.task.value)
const timeline = computed(() => (task.value ? buildTimeline(task.value, props.state.events.value) : []))
const entries = computed<Entry[]>(() => groupTimeline(timeline.value).map((entry) => (entry.type === 'process' ? { ...entry, summary: processSummary(entry) } : entry)))
const artifacts = computed(() => [...(task.value?.artifacts ?? [])].sort((a, b) => a.role.localeCompare(b.role) || b.version - a.version))
const chatRun = computed(() => (props.state.activeRun.value?.stepId === 'chat' ? props.state.activeRun.value : null))
const chatProgress = computed(() => (chatRun.value ? progressOf(chatRun.value, props.state.events.value, props.state.now.value) : null))
const canSend = computed(() => task.value !== null && !props.state.busy.value && !props.state.mutating.value && props.selection.ready.value && message.value.trim() !== '')
const lastEntry = computed(() => entries.value[entries.value.length - 1] ?? null)
/** The newest span of the run that is active right now (it is still growing). */
const isLive = (entry: ProcessEntry): boolean => entry === lastEntry.value && entry.runId !== null && entry.runId === (props.state.activeRun.value?.id ?? null)
/**
 * A non-chat run is active and nothing public followed its latest process step: say so honestly (no invented narration, no
 * thinking, no percentage). The chat run keeps its own existing waiting line.
 */
const publicPending = computed(() => {
  const last = lastEntry.value
  return chatRun.value === null && last !== null && last.type === 'process' && isLive(last)
})

// Anything that changes the rendered content height of the list: new events, a message body growing under the SAME id (length
// and status, not only the array length), paging/error lines and the waiting notes.
const contentSignature = computed(() => {
  const bodies = task.value ? task.value.messages.map((item) => `${item.id}:${item.content.length}:${item.status ?? ''}`).join('|') : ''
  return [props.state.events.value.length, bodies, props.state.historyLoading.value, props.state.pollError.value, chatProgress.value?.message ?? '', publicPending.value].join('#')
})
watch(contentSignature, () => follow.contentChanged(), { flush: 'post' })
// The parent's v-show restores `display` in its own post-render hook, which runs after this watcher: wait for that flush to end,
// otherwise the scroll position would be written to a still-hidden element and lost.
watch(() => props.open, (open) => { if (open) void nextTick(() => follow.shown()) }, { flush: 'post' })
// Another task's state: start following again with every span collapsed (the typed draft is left as it is).
watch(() => props.state, () => { expanded.clear(); follow.resume() }, { flush: 'post' })
onMounted(() => follow.contentChanged())
onBeforeUnmount(() => follow.dispose())

function toggle(key: string): void {
  if (expanded.has(key)) expanded.delete(key)
  else expanded.add(key)
  // An expanded span can push the bottom out of view: stop following instead of yanking the reader on the next poll.
  void nextTick(() => follow.measure())
}
const procId = (key: string): string => `wf-proc-${key.replace(/[^\w-]/g, '_')}`

// A chosen chat attachment that expires is dropped from the composer (the backend would reject it with 410).
watch(() => {
  const chosen = task.value && artifactId.value ? artifactById(task.value, artifactId.value) : null
  return chosen ? props.state.isExpired(chosen) : false
}, (expired) => { if (expired) artifactId.value = '' })

const expired = (item: WorkflowArtifact): boolean => props.state.isExpired(item)
function refs(ids: readonly (string | null)[]): Array<{ id: string; item: WorkflowArtifact | null }> {
  const current = task.value
  const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
  return unique.map((id) => ({ id, item: current ? artifactById(current, id) : null }))
}
const isDirective = (item: WorkflowMessage): boolean => item.role === 'user' && task.value !== null && (runById(task.value, item.runId)?.stepId ?? 'chat') !== 'chat'
const roleLabel = (item: WorkflowMessage): string => (isDirective(item) ? wt('directive') : item.role === 'user' ? wt('you') : wt('assistant'))
function statusLabel(item: WorkflowMessage): string {
  if (!item.status || item.status === 'completed') return ''
  if (item.status === 'streaming') return wt('msgStreaming')
  return wt(`msgStatus_${item.status}` as WorkflowTextKey)
}
const kindLabel = (kind: string): string => wt(`eventKind_${kind}` as WorkflowTextKey)
const kindTone = (kind: string): string => (kind === 'error' ? 'bad' : kind === 'output' ? 'ok' : kind === 'input' ? 'accent' : '')

async function send(): Promise<void> {
  const selection = props.selection.selection.value
  if (!canSend.value || !selection) return
  error.value = ''
  const ok = await props.state.sendChat(message.value, selection, artifactId.value || null)
  if (ok) message.value = ''
  else if (!props.state.chatUncertain.value) error.value = props.state.actionError.value || props.state.notice.value
}
function onKey(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void send() }
}
</script>

<template>
  <aside class="wf-chat" data-agent="workflow-chat" :aria-label="wt('chat')">
    <header class="wf-chat-h"><AgentNextIcon name="chat"/><b>{{ wt('chat') }}</b><span class="fine">· {{ wt('timeline') }}</span><span class="grow"/><button type="button" class="icon-btn" :aria-label="wt('chatClose')" data-agent="workflow-chat-close" @click="emit('close')"><AgentNextIcon name="x"/></button></header>
    <p class="fine wf-chat-hint">{{ wt('chatHint') }}</p>
    <div ref="listEl" class="wf-chat-list" data-agent="workflow-chat-messages" tabindex="0" :aria-label="wt('timeline')" @scroll="follow.onScroll" @wheel.passive="follow.onWheel">
      <p v-if="!entries.length && !state.historyLoading.value" class="fine">{{ state.historyComplete.value ? wt('timelineEmpty') : wt('timelineLoading') }}</p>
      <template v-for="entry in entries" :key="entry.key">
        <article v-if="entry.type==='message'" class="wf-msg" :class="[entry.message.role, { directive: isDirective(entry.message) }]" data-agent="workflow-timeline-message" :data-message-id="entry.message.id" :data-status="entry.message.status ?? 'completed'">
          <div class="wf-msg-h">
            <b>{{ roleLabel(entry.message) }}</b>
            <time class="fine" :datetime="entry.message.createdAt">{{ formatTime(entry.message.createdAt) }}</time>
            <span v-if="statusLabel(entry.message)" class="tag" :class="entry.message.status==='streaming' ? 'info' : 'warn'" data-agent="workflow-message-status">{{ statusLabel(entry.message) }}</span>
          </div>
          <AgentMarkdown v-if="entry.message.role==='assistant'" :source="entry.message.content"/>
          <p v-else class="wf-msg-text">{{ entry.message.content }}</p>
          <ul v-if="refs([entry.message.artifactId, ...entry.artifactIds]).length" class="wf-tl-files" :aria-label="isDirective(entry.message) ? wt('timelineInputs') : wt('timelineFiles')">
            <li v-for="link in refs([entry.message.artifactId, ...entry.artifactIds])" :key="link.id" class="wf-tl-file" :data-expired="link.item && expired(link.item) ? 'true' : undefined">
              <template v-if="link.item"><AgentNextIcon name="file" class="sm"/><span>{{ link.item.name }} v{{ link.item.version }}</span><code class="fine">{{ link.id }}</code>
                <span v-if="expired(link.item)" class="tag warn">{{ wt('artifactExpired') }}</span>
                <template v-else><button type="button" class="link-btn" data-agent="workflow-timeline-preview" @click="state.openPreview(link.id)">{{ wt('preview') }}</button><a class="link-btn" :href="workflowDownloadUrl(task!.id, link.id)" download rel="noopener">{{ wt('download') }}</a></template>
              </template>
              <code v-else class="fine">{{ link.id }}</code>
            </li>
          </ul>
        </article>
        <section v-else-if="entry.type==='process'" class="wf-proc" data-agent="workflow-process" :data-process-key="entry.key" :data-live="isLive(entry) ? 'true' : undefined">
          <button type="button" class="wf-proc-h" data-agent="workflow-process-toggle" :aria-expanded="expanded.has(entry.key)" :aria-controls="procId(entry.key)" :title="expanded.has(entry.key) ? wt('processCollapse') : wt('processExpand')" @click="toggle(entry.key)">
            <AgentNextIcon :name="expanded.has(entry.key) ? 'chev' : 'right'" class="sm"/>
            <span class="tag">{{ wt('processTitle') }}</span>
            <span v-if="isLive(entry)" class="tag info" data-agent="workflow-process-live"><i class="run-dot" aria-hidden="true"/> {{ wt('processLive') }}</span>
            <span class="wf-proc-sum" data-agent="workflow-process-summary">{{ entry.summary.latest.message || entry.summary.latest.phase }}<template v-if="entry.summary.count"> · {{ entry.summary.count }}</template></span>
            <span class="fine wf-proc-meta" data-agent="workflow-process-count">{{ wt('processRecords', { n: entry.summary.records }) }}<template v-if="entry.summary.modelRequests"> · {{ wt('processModelRequests', { n: entry.summary.modelRequests }) }}</template></span>
          </button>
          <div v-show="expanded.has(entry.key)" :id="procId(entry.key)" class="wf-proc-body" data-agent="workflow-process-body">
            <div v-for="item in entry.events" :key="item.sequence" class="wf-tl-event" :data-kind="item.kind" data-agent="workflow-timeline-event" :data-sequence="item.sequence">
              <div class="wf-tl-line">
                <time class="fine mono" :datetime="item.createdAt">{{ formatTime(item.createdAt) }}</time>
                <span class="tag" :class="kindTone(item.kind)">{{ kindLabel(item.kind) }}</span>
                <span v-if="item.phase" class="fine">{{ item.phase }}</span>
                <span v-if="item.completed!==null" class="mono fine">{{ item.completed }}<template v-if="item.total!==null"> / {{ item.total }}</template></span>
                <span class="wf-tl-msg">{{ item.message }}</span>
              </div>
            </div>
          </div>
        </section>
        <div v-else class="wf-tl-event" :data-kind="entry.event.kind" data-agent="workflow-timeline-event" :data-sequence="entry.event.sequence">
          <div class="wf-tl-line">
            <time class="fine mono" :datetime="entry.event.createdAt">{{ formatTime(entry.event.createdAt) }}</time>
            <span class="tag" :class="kindTone(entry.event.kind)">{{ kindLabel(entry.event.kind) }}</span>
            <span v-if="entry.event.phase" class="fine">{{ entry.event.phase }}</span>
            <span v-if="entry.event.completed!==null" class="mono fine">{{ entry.event.completed }}<template v-if="entry.event.total!==null"> / {{ entry.event.total }}</template></span>
            <span class="wf-tl-msg">{{ entry.event.message }}</span>
          </div>
          <ul v-if="entry.event.artifactIds?.length" class="wf-tl-files" :aria-label="wt('timelineFiles')">
            <li v-for="link in refs(entry.event.artifactIds)" :key="link.id" class="wf-tl-file" :data-expired="link.item && expired(link.item) ? 'true' : undefined">
              <template v-if="link.item"><AgentNextIcon name="file" class="sm"/><span>{{ link.item.name }} v{{ link.item.version }}</span><code class="fine">{{ link.id }}</code>
                <span v-if="expired(link.item)" class="tag warn">{{ wt('artifactExpired') }}</span>
                <template v-else><button type="button" class="link-btn" data-agent="workflow-timeline-preview" @click="state.openPreview(link.id)">{{ wt('preview') }}</button><a class="link-btn" data-agent="workflow-timeline-download" :href="workflowDownloadUrl(task!.id, link.id)" download rel="noopener">{{ wt('download') }}</a></template>
              </template>
              <code v-else class="fine">{{ link.id }}</code>
            </li>
          </ul>
        </div>
      </template>
      <p v-if="publicPending" class="fine wf-public-pending" role="status" data-agent="workflow-public-pending">{{ wt('publicPending') }}</p>
      <p v-if="state.historyLoading.value" class="fine" role="status" data-agent="workflow-timeline-more">{{ wt('timelineMore') }}</p>
      <p v-if="state.pollError.value && !state.busy.value" class="error-text" data-agent="workflow-timeline-error">{{ wt('timelineReadFailed') }}{{ state.pollError.value }} <button type="button" class="link-btn" @click="state.refresh()">{{ wt('retry') }}</button></p>
      <p v-if="chatRun && chatProgress" class="fine" role="status" data-agent="workflow-chat-waiting"><i class="run-dot"/> {{ wt('chatWaiting') }} {{ chatProgress.message }}</p>
      <button v-if="!following && entries.length" type="button" class="btn xs wf-follow" data-agent="workflow-follow-latest" @click="follow.resume()">{{ wt('followLatest') }}<template v-if="unseen"> · {{ wt('followUnseen') }}</template></button>
    </div>
    <form class="wf-chat-form" @submit.prevent="send">
      <WorkflowModelPicker :state="selection" :disabled="state.busy.value || state.mutating.value"/>
      <label class="wf-q-field"><span class="fine">{{ wt('chatArtifact') }}</span>
        <select v-model="artifactId" class="select" data-agent="workflow-chat-artifact" :disabled="state.busy.value">
          <option value="">{{ wt('chatArtifactNone') }}</option>
          <option v-for="item in artifacts" :key="item.id" :value="item.id" :disabled="expired(item)">{{ item.role }} · {{ item.name }} · v{{ item.version }}{{ item.status==='invalid' ? ' · invalid' : '' }}{{ expired(item) ? wt('chatArtifactExpired') : '' }}</option>
        </select>
      </label>
      <textarea v-model="message" class="textarea" rows="3" data-agent="workflow-chat-input" :aria-label="wt('chatPlaceholder')" :placeholder="wt('chatPlaceholder')" :disabled="state.busy.value" @keydown="onKey"/>
      <p v-if="state.busy.value && !chatRun" class="fine">{{ wt('chatBusy') }}</p>
      <p v-if="state.chatUncertain.value" class="banner" role="status" data-agent="workflow-chat-uncertain">{{ wt('chatUncertain') }}</p>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <button type="submit" class="btn primary sm" data-agent="workflow-chat-send" :disabled="!canSend"><AgentNextIcon name="send" class="sm"/>{{ state.action.value==='chat' ? wt('chatSending') : wt('chatSend') }}</button>
    </form>
  </aside>
</template>
