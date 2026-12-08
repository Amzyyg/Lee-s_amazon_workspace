import { computed, reactive, ref, shallowRef } from 'vue'
import { attachAgentResearch, fetchAgentResearch, fetchResearchOptions } from '../../api/agent'
import { t } from '../../i18n'
import type { Conversation, ResearchOptions, ResearchRef } from '../../types/agent'
import { isAborted } from './agentModel'
import {
  describeResearchError, emptyResearchDraft, findAttachedRef, formatResearchData,
  researchIdsToSend, toggleResearchSelection, validateResearchDraft,
} from './agentResearch'

interface Dependencies {
  session: () => Conversation | null
  locked: () => boolean
  ensureSession: (signal: AbortSignal) => Promise<Conversation>
  attached: (session: Conversation) => void
}
interface DetailView { state: 'loading' | 'ready' | 'error'; text: string; cut: boolean }

/** Conversation-local UI state only. No request on construction, opening a panel or changing a selection. */
export function useAgentResearch(deps: Dependencies) {
  const options = shallowRef<ResearchOptions | null>(null)
  const draft = reactive(emptyResearchDraft())
  const loading = ref(false)
  const attaching = ref(false)
  const error = ref('')
  const issues = ref<string[]>([])
  const selectedIds = ref<string[]>([])
  const pendingIds = ref<string[]>([])
  const details = reactive<Record<string, DetailView>>({})
  const refs = computed(() => deps.session()?.research ?? [])
  let epoch = 0
  let optionsController: AbortController | null = null
  let attachController: AbortController | null = null
  const detailControllers = new Map<string, AbortController>()

  function reset(): void {
    epoch++
    optionsController?.abort(); attachController?.abort()
    optionsController = null; attachController = null
    for (const controller of detailControllers.values()) controller.abort()
    detailControllers.clear()
    for (const id of Object.keys(details)) delete details[id]
    options.value = null
    Object.assign(draft, emptyResearchDraft())
    selectedIds.value = []; pendingIds.value = []
    loading.value = false; attaching.value = false
    error.value = ''; issues.value = []
  }
  async function loadOptions(): Promise<void> {
    if (deps.locked() || attaching.value) return
    optionsController?.abort()
    const controller = new AbortController(); optionsController = controller
    const token = epoch
    loading.value = true; error.value = ''
    try {
      const result = await fetchResearchOptions(controller.signal)
      if (controller.signal.aborted || token !== epoch) return
      options.value = result
      if (!draft.date) draft.date = result.businessDate
      // A changed option set is validated on Attach; don't silently replace a selected project/date/site.
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) error.value = describeResearchError(caught, 'agent.research.err.load')
    } finally { if (optionsController === controller) loading.value = false }
  }
  function chooseProject(value: string): void {
    draft.projectId = value; draft.siteCode = ''
  }
  function toggle(id: string): void {
    if (deps.locked() || attaching.value) return
    const next = toggleResearchSelection(selectedIds.value, id, refs.value)
    selectedIds.value = next.selected
    error.value = next.limited ? t('agent.research.err.selectionLimit') : ''
  }
  async function attach(): Promise<void> {
    if (deps.locked() || attaching.value || loading.value) return
    const validation = validateResearchDraft(draft, options.value)
    issues.value = validation.issues.map(issue => t(issue.key, issue.params))
    if (!validation.request) return
    const request = validation.request
    const token = epoch
    const controller = new AbortController(); attachController = controller
    attaching.value = true; error.value = ''
    try {
      const current = await deps.ensureSession(controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== current.id) return
      const before = current.research ?? []
      const result = await attachAgentResearch(current.id, request, controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== current.id) return
      if (result.id !== current.id) throw new Error('researchSessionMismatch')
      deps.attached(result)
      const added = findAttachedRef(before, result.research ?? [], request)
      if (added && !selectedIds.value.includes(added.id)) {
        const next = toggleResearchSelection(selectedIds.value, added.id, result.research ?? [])
        selectedIds.value = next.selected
        if (next.limited) error.value = t('agent.research.attachedNotSelected')
      }
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) error.value = describeResearchError(caught, 'agent.research.err.attach')
    } finally { if (attachController === controller) attaching.value = false }
  }
  async function toggleDetail(reference: ResearchRef): Promise<void> {
    if (details[reference.id]) {
      detailControllers.get(reference.id)?.abort(); detailControllers.delete(reference.id)
      delete details[reference.id]; return
    }
    const id = deps.session()?.id
    if (!id || !refs.value.some(item => item.id === reference.id)) return
    const token = epoch; const controller = new AbortController()
    detailControllers.set(reference.id, controller)
    details[reference.id] = { state: 'loading', text: '', cut: false }
    try {
      const result = await fetchAgentResearch(id, reference.id, controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== id) return
      const r = result.reference; const data = result.data
      if (r.id !== reference.id || r.projectId !== reference.projectId || r.siteCode !== reference.siteCode || r.date !== reference.date || data.projectId !== r.projectId || data.siteCode !== r.siteCode || data.date !== r.date) throw new Error('researchIdentityMismatch')
      details[reference.id] = { state: 'ready', ...formatResearchData(data) }
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) details[reference.id] = { state: 'error', text: t('agent.research.err.read'), cut: false }
    } finally { if (detailControllers.get(reference.id) === controller) detailControllers.delete(reference.id) }
  }
  function capture(): string[] {
    const ids = researchIdsToSend(selectedIds.value, refs.value)
    pendingIds.value = ids.slice()
    return ids
  }
  function accepted(): void { selectedIds.value = [] }
  function finish(): void { pendingIds.value = [] }
  return { options, draft, loading, attaching, error, issues, refs, selectedIds, pendingIds, details, reset, loadOptions, chooseProject, toggle, attach, toggleDetail, capture, accepted, finish }
}
