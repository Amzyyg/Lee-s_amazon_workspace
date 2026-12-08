// Model choice for workflow runs and task chat. Reuses the existing /api/agent/settings (no second settings store) and the existing
// availability rules; an unavailable choice is shown as such and never silently replaced by another model.
import { computed, reactive, ref, shallowRef } from 'vue'
import { fetchAgentSettings } from '../../../api/agent'
import { t } from '../../../i18n'
import type { Channel, Selection, Settings, Thinking } from '../../../types/agent'
import { enabledModels, levelsOf, selectableChannels, selectionIssue, selectionIssueKey } from '../agentModel'
import { describeWorkflowError, isAbort } from './workflowText'

export function useWorkflowSelection() {
  const settings = shallowRef<Settings | null>(null)
  const loading = ref(false)
  const error = ref('')
  const pick = reactive<{ channelId: string; modelId: string; thinkingLevel: Thinking }>({ channelId: '', modelId: '', thinkingLevel: 'auto' })
  let touched = false
  let controller: AbortController | null = null

  const channels = computed<Channel[]>(() => settings.value?.channels ?? [])
  const usable = computed(() => selectableChannels(channels.value))
  const channel = computed(() => channels.value.find((item) => item.id === pick.channelId))
  const models = computed(() => enabledModels(channel.value))
  const levels = computed<Thinking[]>(() => levelsOf(channels.value, pick.channelId, pick.modelId))
  const selection = computed<Selection | null>(() => (pick.channelId && pick.modelId ? { channelId: pick.channelId, modelId: pick.modelId, thinkingLevel: pick.thinkingLevel } : null))
  /** Why the current choice cannot run, as text; null when it can (or when nothing is chosen yet). */
  const issue = computed<string | null>(() => {
    if (!settings.value || !selection.value) return null
    const found = selectionIssue(channels.value, selection.value)
    return found ? t(selectionIssueKey(found)) : null
  })
  const ready = computed(() => settings.value !== null && selection.value !== null && issue.value === null)

  function apply(value: Selection | null): void {
    pick.channelId = value?.channelId ?? ''
    pick.modelId = value?.modelId ?? ''
    pick.thinkingLevel = value?.thinkingLevel ?? 'auto'
  }

  /** Loads the configured channels. The initial choice is the task's last selection, else the global default, applied only once. */
  async function load(initial: Selection | null): Promise<void> {
    controller?.abort()
    const own = new AbortController()
    controller = own
    loading.value = true
    error.value = ''
    try {
      settings.value = await fetchAgentSettings(own.signal)
      if (!touched) apply(initial ?? settings.value.defaultSelection)
    } catch (caught) {
      if (!isAbort(caught)) error.value = describeWorkflowError(caught)
    } finally {
      if (controller === own) { loading.value = false; controller = null }
    }
  }

  function setChannel(id: string): void {
    touched = true
    pick.channelId = id
    pick.modelId = ''
    pick.thinkingLevel = 'auto'
  }
  function setModel(id: string): void {
    touched = true
    pick.modelId = id
    if (!levels.value.includes(pick.thinkingLevel)) pick.thinkingLevel = 'auto'
  }
  function setLevel(level: Thinking): void {
    touched = true
    pick.thinkingLevel = level
  }

  const dispose = (): void => { controller?.abort(); controller = null }

  return { settings, loading, error, pick, channels, usable, models, levels, selection, issue, ready, load, setChannel, setModel, setLevel, dispose }
}

export type WorkflowSelectionState = ReturnType<typeof useWorkflowSelection>
