<script setup lang="ts">
// Saved per-reply feedback (contract §5 PUT .../messages/:mid/feedback). Choosing a rating only opens the form; nothing is written
// until the explicit Save. It never edits knowledge or Skills. A stale edit (409) asks the parent to reload the conversation.
import { computed, onBeforeUnmount, ref, useId } from 'vue'
import { saveAgentMessageFeedback } from '../../api/agent'
import type { Conversation, Message } from '../../types/agent'
import { FEEDBACK_NOTE_MAX, type FeedbackRating } from '../../types/agentWorkspace'
import { describeAgentError, isAborted, isConflict } from './agentModel'
import { nt } from './agentNextText'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
const formId = useId()

const props = defineProps<{ sessionId: string; message: Message; locked: boolean }>()
const emit = defineEmits<{ saved: [conversation: Conversation]; conflict: [] }>()

const open = ref(false)
const rating = ref<FeedbackRating | null>(null)
const note = ref('')
const saving = ref(false)
const error = ref('')
const notice = ref('')
let controller: AbortController | null = null
const saved = computed(() => props.message.feedback ?? null)
const tooLong = computed(() => note.value.length > FEEDBACK_NOTE_MAX)

function start(choice: FeedbackRating | null): void {
  if (props.locked) return
  rating.value = choice ?? saved.value?.rating ?? null
  note.value = saved.value?.note ?? ''
  error.value = ''
  notice.value = ''
  open.value = true
}
function cancel(): void { controller?.abort(); saving.value = false; open.value = false; error.value = '' }

async function save(): Promise<void> {
  if (props.locked || saving.value || tooLong.value) return
  controller?.abort()
  const active = new AbortController()
  controller = active
  saving.value = true
  error.value = ''
  try {
    const result = await saveAgentMessageFeedback(props.sessionId, props.message.id, { rating: rating.value, note: note.value, expectedUpdatedAt: saved.value?.updatedAt ?? null }, active.signal)
    if (active.signal.aborted) return
    open.value = false
    notice.value = nt('feedbackSaved')
    emit('saved', result)
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    error.value = describeAgentError(caught)
    if (isConflict(caught)) { error.value = nt('feedbackConflict'); emit('conflict') }
  } finally {
    if (controller === active) { controller = null; saving.value = false }
  }
}
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <button type="button" class="act" data-agent="feedback-helpful" :aria-pressed="saved?.rating==='helpful'" :disabled="locked" :title="locked ? nt('feedbackRunning') : undefined" @click="start('helpful')"><AgentNextIcon name="up" class="sm"/>{{ nt('feedbackHelpful') }}</button>
  <button type="button" class="act" data-agent="feedback-unhelpful" :aria-pressed="saved?.rating==='unhelpful'" :disabled="locked" :title="locked ? nt('feedbackRunning') : undefined" @click="start('unhelpful')"><AgentNextIcon name="down" class="sm"/>{{ nt('feedbackUnhelpful') }}</button>
  <button type="button" class="act" data-agent="feedback-note" :disabled="locked" @click="start(null)"><AgentNextIcon name="edit" class="sm"/>{{ saved?.note ? nt('feedbackEdit') : nt('feedbackNote') }}</button>
  <span v-if="notice && !open" class="fine" role="status">{{ notice }}</span>
  <AgentAssetDialog :open="open" :title="nt('feedbackNote')" :busy="saving" @close="cancel">
    <form :id="formId" data-agent="feedback-form" @submit.prevent="save"><div class="actions" role="radiogroup" :aria-label="nt('feedbackRating')"><label class="check-row"><input v-model="rating" type="radio" value="helpful" :disabled="saving"/>{{ nt('feedbackHelpful') }}</label><label class="check-row"><input v-model="rating" type="radio" value="unhelpful" :disabled="saving"/>{{ nt('feedbackUnhelpful') }}</label><label class="check-row"><input v-model="rating" type="radio" :value="null" :disabled="saving"/>{{ nt('feedbackNone') }}</label></div><AgentFormField v-slot="{id}" :label="nt('feedbackNote')"><textarea :id="id" v-model="note" class="textarea" data-agent="feedback-text" :aria-invalid="tooLong" :disabled="saving" rows="4"/></AgentFormField><p class="fine">{{ nt('feedbackHint') }} <span class="mono">{{ note.length }}/{{ FEEDBACK_NOTE_MAX }}</span></p><p v-if="error" class="error-text" role="alert">{{ error }}</p></form>
    <template #footer><button type="button" class="btn" :disabled="saving" @click="cancel">{{ nt('kbCancel') }}</button><button type="submit" :form="formId" class="btn primary" data-agent="feedback-save" :disabled="saving || locked || tooLong">{{ saving ? nt('loading') : nt('feedbackSave') }}</button></template>
  </AgentAssetDialog>
</template>
