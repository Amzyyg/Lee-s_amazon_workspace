<script setup lang="ts">
// Channel / model / thinking choice from the existing settings. A previously chosen entry that is no longer usable stays visible as
// that exact entry with its reason; nothing is swapped for another model.
import { computed, useId } from 'vue'
import { t } from '../../../i18n'
import type { Thinking } from '../../../types/agent'
import { levelLabelKey } from '../agentModel'
import type { WorkflowSelectionState } from './useWorkflowSelection'
import { wt } from './workflowText'

const props = defineProps<{ state: WorkflowSelectionState; disabled: boolean }>()
const id = useId()
const s = props.state
/** The current channel/model are offered even when no longer usable, so the unavailable choice is shown, not replaced. */
const channelOptions = computed(() => {
  const list = s.usable.value.map((item) => ({ id: item.id, name: item.name }))
  if (s.pick.channelId && !list.some((item) => item.id === s.pick.channelId)) list.unshift({ id: s.pick.channelId, name: s.channels.value.find((item) => item.id === s.pick.channelId)?.name ?? s.pick.channelId })
  return list
})
const modelOptions = computed(() => {
  const list = s.models.value.map((item) => ({ id: item.id, name: item.name }))
  if (s.pick.modelId && !list.some((item) => item.id === s.pick.modelId)) list.unshift({ id: s.pick.modelId, name: s.pick.modelId })
  return list
})
</script>

<template>
  <div class="wf-model" data-agent="workflow-model">
    <p v-if="state.error.value" class="error-text" role="alert">{{ wt('modelLoadFailed') }}{{ state.error.value }}</p>
    <p v-else-if="state.loading.value && !state.settings.value" class="fine" role="status">{{ wt('loading') }}</p>
    <p v-else-if="state.settings.value && !state.usable.value.length" class="banner">{{ wt('modelNone') }}</p>
    <div class="wf-model-row">
      <label :for="`${id}-c`" class="sr-only">{{ wt('channel') }}</label>
      <select :id="`${id}-c`" class="select" data-agent="workflow-model-channel" :aria-label="wt('channel')" :value="state.pick.channelId" :disabled="disabled || !state.settings.value" @change="state.setChannel(($event.target as HTMLSelectElement).value)">
        <option value="" disabled>{{ wt('channel') }} · {{ wt('modelChoose') }}</option>
        <option v-for="item in channelOptions" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <label :for="`${id}-m`" class="sr-only">{{ wt('model') }}</label>
      <select :id="`${id}-m`" class="select" data-agent="workflow-model-model" :aria-label="wt('model')" :value="state.pick.modelId" :disabled="disabled || !state.pick.channelId" @change="state.setModel(($event.target as HTMLSelectElement).value)">
        <option value="" disabled>{{ wt('model') }} · {{ wt('modelChoose') }}</option>
        <option v-for="item in modelOptions" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <label :for="`${id}-t`" class="sr-only">{{ wt('thinking') }}</label>
      <select :id="`${id}-t`" class="select" data-agent="workflow-model-level" :aria-label="wt('thinking')" :value="state.pick.thinkingLevel" :disabled="disabled || !state.pick.modelId" @change="state.setLevel(($event.target as HTMLSelectElement).value as Thinking)">
        <option v-for="level in state.levels.value" :key="level" :value="level">{{ t(levelLabelKey(level)) }}</option>
      </select>
    </div>
    <p v-if="state.issue.value" class="error-text" role="alert" data-agent="workflow-model-issue">{{ wt('modelUnavailable', { reason: state.issue.value }) }}</p>
  </div>
</template>
