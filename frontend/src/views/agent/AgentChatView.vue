<script setup lang="ts">
import { reconcileSwitch } from './agentPresentationSwitch'
// Local Agent conversation: streaming, scoped read-only tools, images, saved evidence/advice and explicitly attached research.
// Research loading/import is user-triggered; stored data is sent only with selected message IDs, never by opening the panel.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import {
  createAgentSession,
  enableAgentWorkspace,
  fetchAgentSession,
  fetchAgentSessions,
  fetchAgentSettings,
  stopAgentSession,
  updateAgentSessionSelection,
  fetchAgentEvidence,
  fetchBusinessOptions,
  updateAgentSessionBusinessScope,
  archiveAgentSession,
} from '../../api/agent'
import { invokeRole } from '../../api/agentAssets'
import { fetchRootRuns, followRootRun, startRootRun, stopRootRun } from '../../api/agentFoundation'
import { ApiError } from '../../api/http'
import type { AssetRuntimeOptions } from '../../types/agentAssets'
import type { LibraryEntry, StreamFrame } from '../../types/agent'
import AgentProductCards from './AgentProductCards.vue'
import AgentSkillPackages from './AgentSkillPackages.vue'
import AgentAssetRuntime from './AgentAssetRuntime.vue'
import AgentTaskPanel from './AgentTaskPanel.vue'
import { applyAssetFrame, emptyAssetLive } from './agentAssets'
import { assetText as a } from './agentAssetUi'
import AgentSettingsView from './AgentSettingsView.vue'
import AgentEvidenceStrip from './AgentEvidenceStrip.vue'
import SessionControl from '../../components/auth/SessionControl.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from './agentWorkspace'
import { replyEvidence, replyPresentation } from './agentEvidenceDisplay'
import AgentMarkdown from './AgentMarkdownView'
import AgentCopyButton from './AgentCopyButton.vue'
import AgentAdviceCards from './AgentAdviceCards.vue'
import { stripAdviceBlock } from './agentAdvice'
import AgentResearchPanel from './AgentResearchPanel.vue'
import { useAgentResearch } from './useAgentResearch'
import { researchLabel } from './agentResearch'
import AgentKnowledgePanel from './AgentKnowledgePanel.vue'
import AgentKnowledgeSnapshots from './AgentKnowledgeSnapshots.vue'
import AgentKnowledgeManager from './AgentKnowledgeManager.vue'
import AgentLibraryManager from './AgentLibraryManager.vue'
import AgentLibrarySelector from './AgentLibrarySelector.vue'
import AgentLibrarySnapshots from './AgentLibrarySnapshots.vue'
import { useAgentKnowledge } from './useAgentKnowledge'
import { useAgentLibrary } from './useAgentLibrary'
import { describeLibrarySendError, entriesForLibraryRefs, isLibrarySelectionRejected, libraryLabel } from './agentLibrary'
import { useAgentRoles } from './useAgentRoles'
import { useAgentAuthoring } from './useAgentAuthoring'
import AgentRoleManager from './AgentRoleManager.vue'
import AgentAuthoringPanel from './AgentAuthoringPanel.vue'
import AgentMcpManager from './AgentMcpManager.vue'
import AgentAnalysisBasis from './AgentAnalysisBasis.vue'
import AgentAnalysisGraph from './AgentAnalysisGraph.vue'
import AgentAnalysisSelector from './AgentAnalysisSelector.vue'
import AgentUsage from './AgentUsage.vue'
import { useAgentAnalysis } from './useAgentAnalysis'
import { analysisBlockHidden, analysisNotice } from './agentAnalysis'
import { describeKnowledgeSendError, entriesForRefs, isKnowledgeSelectionRejected, knowledgeLabel } from './agentKnowledge'
import { buildRail, FILTER_ALL, FILTER_UNFILED, FOLDER_NAME_MAX, SESSION_TITLE_MAX } from './agentFolders'
import { useAgentFolders } from './useAgentFolders'
import { isStaleRevision, useAgentMethods } from './useAgentMethods'
import { useAgentMethodAuthoring } from './useAgentMethodAuthoring'
import AgentMethodManager from './AgentMethodManager.vue'
// Workspace Next (approved prototype shell): new presentation components and the contract's workspace / knowledge-base state.
import AgentNextIcon from './AgentNextIcon.vue'
import AgentExecRecord from './AgentExecRecord.vue'
import AgentMessageFeedback from './AgentMessageFeedback.vue'
import AgentStatusPanel from './AgentStatusPanel.vue'
import AgentSkillStats from './AgentSkillStats.vue'
import AgentDocLibrary from './AgentDocLibrary.vue'
import AgentKnowledgeSummary from './AgentKnowledgeSummary.vue'
import AgentEmbeddingPanel from './AgentEmbeddingPanel.vue'
import { useAgentWorkspace } from './useAgentWorkspace'
import { useAgentKnowledgeBase } from './useAgentKnowledgeBase'
import { focusAssistant, gateRefs, HUB_OF, HUB_TABS, HUB_TITLE, navCounts, primaryTabOf, replyOrdinal, rerunTarget, executionStatusText, executionTone, subTabsOf, type HubName } from './agentNextModel'
import AgentSkillMigration from './AgentSkillMigration.vue'
import AgentTaskContext from './AgentTaskContext.vue'
import AgentCaptureDialog from './AgentCaptureDialog.vue'
import { useAgentTaskContext } from './useAgentTaskContext'
import { CAPTURE_MAX, toggleCapture, type CaptureTarget } from './agentCapture'
import type { DraftSaveResult } from '../../types/agentAssets'
import { formatElapsed, nt, type NextKey } from './agentNextText'
import type { KnowledgeSource } from '../../types/agentWorkspace'
import './agentPrototype.css'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import { t, type MessageKey } from '../../i18n'
import { registerRunningWork } from '../../auth/session'
import { useRoute, useRouter } from 'vue-router'
import { candidateReasonKey, checkCandidate, parseAgentCandidate, type CandidateParse } from './agentCandidate'
import type { BusinessOptions, BusinessScope, Conversation, ConversationSummary, EvidenceRef, Message, MessageImage, Selection, Settings, Thinking } from '../../types/agent'
import {
  applyStreamFrame,
  currencyChoices,
  describeScope,
  describeScopeError,
  emptyScopeDraft,
  EVIDENCE_DISPLAY_LIMIT,
  formatEvidenceData,
  isConflict,
  isRealDate,
  safeDiagnosticLink,
  scopeMode,
  sessionEvidence,
  shopKey,
  toolLabelKey,
  validateScopeDraft,
  type CompactionProgress,
  type ScopeDraft,
  base64ByteLength,
  checkImageSelection,
  codeMessage,
  describeAgentError,
  emptyStream,
  enabledModels,
  imageSrc,
  isAborted,
  levelLabelKey,
  levelsOf,
  messagesHaveImages,
  parseImageDataUrl,
  sanitizeImageName,
  selectableChannels,
  selectionIssue,
  selectionIssueKey,
  selectionSupportsImages,
  type StreamState,
} from './agentModel'

interface Option {
  value: string
  label: string
  disabled: boolean
}

const settings = shallowRef<Settings | null>(null)
const settingsLoading = ref(false)
const settingsError = ref('')
const sessions = shallowRef<ConversationSummary[]>([])
const sessionsLoading = ref(false)
const sessionsError = ref('')
/** null = a new, not yet created conversation (it is created on the first message, so no empty sessions are left behind). */
const session = shallowRef<Conversation | null>(null)
const sessionLoading = ref(false)
const sessionError = ref('')
const pick = reactive<Selection>({ channelId: '', modelId: '', thinkingLevel: 'auto' })
const input = ref('')
const pendingUser = ref<string | null>(null)
const stream = shallowRef<StreamState>(emptyStream())
const sending = ref(false)
const stopping = ref(false)
const applying = ref(false)
const runError = ref('')
const unknownSubmission = shallowRef<{ sid: string; key: string } | null>(null)
const transcript = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLTextAreaElement | null>(null)

/** A composer attachment: wire fields (raw base64, no data-URL prefix) plus local list key and decoded byte size. */
interface Attachment extends MessageImage {
  uid: number
  bytes: number
}
const attachments = shallowRef<Attachment[]>([])
/** Snapshot of the images of the message being sent; shown in the pending bubble until the authoritative transcript replaces it. */
const pendingImages = shallowRef<Attachment[]>([])
const readingCount = ref(0)
const readingBytes = ref(0)
const attachError = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
let attachEpoch = 0
let attachUid = 1

// M2 state: scope options are loaded only on an explicit click; draft scope is sent with the first message.
interface EvidenceView {
  status: 'loading' | 'ready' | 'error'
  text: string
  cut: boolean
}
const scopeOptions = shallowRef<BusinessOptions | null>(null)
const scopeOptionsLoading = ref(false)
const scopeOptionsError = ref('')
const scopeForm = reactive<ScopeDraft>(emptyScopeDraft())
const scopeFormIssues = ref<string[]>([])
const draftScope = shallowRef<BusinessScope | null>(null)
const workspaceConsent = ref(false)
const workspaceEnabled = computed(() => session.value ? session.value.dataAccess === 'workspace' : workspaceConsent.value && !draftScope.value)
const scopeApplying = ref(false)
const scopeError = ref('')
const compactionIssue = ref<CompactionProgress | null>(null)
const folderState = useAgentFolders()
/** The folder a NOT-YET-CREATED conversation will be filed in (null = unfiled). It reaches the creation request of BOTH creation paths: the first send and the attachment-driven ensureSession. */
const draftFolderId = ref<string | null>(null)
const draftFolderName = computed(() => folderState.folders.value.find((folder) => folder.id === draftFolderId.value)?.name ?? '')
const evidenceOpen = reactive<Record<string, EvidenceView>>({})
const evidenceControllers = new Map<string, AbortController>()
let optionsController: AbortController | null = null
let scopeController: AbortController | null = null
/** Bumped whenever the visible conversation changes; async scope/evidence answers from an older epoch are discarded. */
let contextEpoch = 0

let settingsController: AbortController | null = null
let listController: AbortController | null = null
let readController: AbortController | null = null
let runController: AbortController | null = null
let stopController: AbortController | null = null
let applyController: AbortController | null = null
let runToken = 0
const observedRootRunId = ref<string | null>(null)

const researchLocked = computed(() => sending.value || stopping.value || applying.value || scopeApplying.value || knowledge.busy.value || libraryBusy.value || session.value?.state === 'running' || sessionLoading.value || sessionsLoading.value || settingsLoading.value || !settings.value || pickIssue.value !== null || selectionDirty.value)
const research = useAgentResearch({
  session: () => session.value,
  locked: () => researchLocked.value,
  ensureSession: ensureSessionFromDraft,
  attached: (result) => { session.value = result; upsertSummary(result) },
})

/** Creates the EMPTY conversation (with the confirmed draft scope, if any) when none exists yet. Only reached from an explicit user action. */
async function ensureSessionFromDraft(signal: AbortSignal): Promise<Conversation> {
  if (session.value) return session.value
  const epoch = contextEpoch
  const created = await createAgentSession({ ...pick }, signal, draftScope.value, workspaceEnabled.value, draftFolderId.value)
  if (signal.aborted || epoch !== contextEpoch) throw new Error('researchCancelled')
  session.value = created
  draftScope.value = null
  draftFolderId.value = null
  upsertSummary(created)
  return created
}

// M6: goals/constraints share the epoch/abort pattern of research. Nothing here loads on open; Load/Save/Confirm/Retire are explicit.
const knowledgeLocked = computed(
  () =>
    sending.value || stopping.value || applying.value || scopeApplying.value || research.attaching.value || session.value?.state === 'running' || sessionLoading.value ||
    (session.value === null && (settings.value === null || pickIssue.value !== null)),
)
const knowledge = useAgentKnowledge({
  session: () => session.value,
  scope: () => boundScope.value,
  locked: () => knowledgeLocked.value,
  ensureSession: ensureSessionFromDraft,
})
const knowledgeSelectionText = computed(() => entriesForRefs(knowledge.selected.value, knowledge.list.value).map(knowledgeLabel).join('；'))

// Library V1: workspace-level memories and text-only skills. Same explicit-only pattern: Load / Save / Confirm-Enable / Invalidate-Disable
// are clicks, the list is workspace-wide (it survives view and conversation changes), only the SELECTION belongs to one conversation/scope.
const libraryLocked = computed(() => sending.value || stopping.value || applying.value || scopeApplying.value || research.attaching.value || sessionLoading.value)
const memories = useAgentLibrary({ collection: 'memories', session: () => session.value, scope: () => boundScope.value, locked: () => libraryLocked.value })
const skills = useAgentLibrary({ collection: 'skills', session: () => session.value, scope: () => boundScope.value, locked: () => libraryLocked.value })
const roles = useAgentRoles(() => libraryLocked.value)
const runtime = ref<AssetRuntimeOptions>({ mode: 'auto', skillRef: null, allowDelegation: false, newTask: false, useGuides: true })
const assetLive = shallowRef(emptyAssetLive()), selectedTaskIds = ref<string[]>([])
const cardsBusy = ref(false), packagesBusy = ref(false), taskBusy = ref(false)
const assetsBusy = computed(() => cardsBusy.value || packagesBusy.value || taskBusy.value)
const packagesView = ref<InstanceType<typeof AgentSkillPackages> | null>(null)
const cardsView = ref<InstanceType<typeof AgentProductCards> | null>(null)
// Skill-centric API §2: the visible task context above the composer. Reads only on an explicit click; writes are confirmed.
const taskCtx = useAgentTaskContext({ session: () => session.value, locked: () => busy.value || sessionLoading.value, onUpdated: (task) => { const current = session.value; if (current) session.value = { ...current, taskId: task?.id, taskContext: task } } })
// API §5 capture: an explicit selection mode on THIS conversation's messages (max 6), then one reviewed draft save. Never automatic.
const capturing = ref(false), captureIds = ref<string[]>([]), captureNotice = ref(''), captureTarget = ref<CaptureTarget | null>(null), captureBusy = ref(false)
watch(() => session.value?.id ?? null, () => { capturing.value = false; captureIds.value = []; captureTarget.value = null; captureNotice.value = '' })
function startCapture(id: string): void { capturing.value = true; captureIds.value = [id]; captureNotice.value = '' }
function toggleCaptureId(id: string): void { const next = toggleCapture(captureIds.value, id); captureIds.value = next.selected; captureNotice.value = next.limited ? `最多选择 ${CAPTURE_MAX} 条消息。` : '' }
function stopCapture(): void { if (captureBusy.value) return; capturing.value = false; captureIds.value = []; captureTarget.value = null; captureNotice.value = '' }
function onCaptured(result: DraftSaveResult): void {
  captureNotice.value = result.target === 'skill' ? '已保存 Skill 草稿（未发布、未启用），可在 Skills 中继续编辑。' : result.target === 'card' ? '已保存产品卡片草稿（未发布），可在知识库 › 产品卡片中审阅。' : '已保存长期记忆草稿（未确认），可在知识库 › 长期约定中确认。'
  onWorkspaceChanged()
}
async function openCaptured(result: DraftSaveResult): Promise<void> {
  captureTarget.value = null
  if (result.target === 'skill') { openView('packages'); await nextTick(); await packagesView.value?.openResource(result.resource.id) }
  else if (result.target === 'memory') { openView('memory'); await memories.load(); const item = memories.list.value?.items.find(row => row.id === result.resource.id); if (item) memories.startEdit(item) }
  else { openView('cards'); await nextTick(); await cardsView.value?.openCard(result.resource.id) }
}
const effectiveSelection = computed(() => roles.selectedEntry.value?.agent?.selection ?? pick)
const effectiveIssue = computed(() => selectionIssue(channels.value, effectiveSelection.value))
watch(() => JSON.stringify(roles.selected.value), () => { runtime.value = { ...runtime.value, allowDelegation: false, skillRef: null, mode: 'auto' } })
function assetFrame(frame: StreamFrame): void { if (frame.type === 'asset' || frame.type === 'delegate') assetLive.value = applyAssetFrame(assetLive.value, frame) }
function markChildInterrupted(): void { assetLive.value = { ...assetLive.value, children: Object.fromEntries(Object.entries(assetLive.value.children).map(([id, run]) => [id, run.status === 'running' ? { ...run, status: 'interrupted' as const } : run])) } }
async function editGuideSkill(id: string, path: string): Promise<void> { openView('packages'); await nextTick(); await packagesView.value?.openResource(id, path) }
async function invokeChild(value: {role:LibraryEntry;task:string;evidenceIds:string[]}): Promise<void> {
  const sid = session.value?.id; if (!sid || busy.value || sessionLoading.value) return
  const controller = new AbortController(), token = ++runToken; runController = controller; sending.value = true; runError.value = ''; stream.value = emptyStream(); assetLive.value = emptyAssetLive(); openView('chat')
  try {
    await invokeRole(value.role.id, {sessionId:sid,version:value.role.version,task:value.task,evidenceIds:value.evidenceIds,confirmed:true}, controller.signal, frame => { if (token !== runToken) return; assetFrame(frame); stream.value = applyStreamFrame(stream.value, frame); scrollSoon() })
    if (token !== runToken) return
    const final = stream.value.done; if (final) { session.value = final; upsertSummary(final); stream.value = emptyStream() } else if (!(await reload(sid, token))) runError.value = t('agent.chat.unconfirmed')
  } catch (caught) { if (token === runToken && !isAborted(caught)) { runError.value = describeAgentError(caught, 'agent.chat.sendFailed'); await reload(sid, token) } }
  finally { if (token === runToken) { markChildInterrupted(); sending.value = false; runController = null } }
}
const analysis = useAgentAnalysis(() => analysisLocked.value)
const methodsManager = useAgentMethods({ catalog: () => analysis.methods.value, loadCatalog: () => analysis.load(), refreshCatalog: () => analysis.refresh(), locked: () => false })
const methodAuthoring = useAgentMethodAuthoring({ manager: methodsManager, selection: () => ({ ...pick }), modelLabel: () => modelChipText.value, allowed: () => settings.value !== null && pickIssue.value === null && !busy.value })
const mcpBusy = ref(false)
const settingsBusy = ref(false)
const settingsVisited = ref(false)
const authoring = useAgentAuthoring({ selection: () => ({...pick}), locked: () => busy.value || !settings.value || pickIssue.value !== null,
  identity: () => JSON.stringify([session.value?.id ?? null, session.value ? session.value.businessScope : draftScope.value, knowledge.editing.value, knowledge.draft, memories.editing.value, memories.draft, skills.editing.value, skills.draft, roles.editing.value, roles.draft]),
})
const libraryBusy = computed(() => memories.busy.value || skills.busy.value || roles.busy.value || mcpBusy.value)
const authorDraft = computed(() => authoring.target.value === 'knowledge' ? knowledge.draft : authoring.target.value === 'memories' ? memories.draft : authoring.target.value === 'skills' ? skills.draft : roles.draft)
const authorDraftText = computed(() => authorDraft.value.content)
const authorNeedsReplace = computed(() => Boolean(authorDraft.value.title || authorDraft.value.content || authorDraft.value.source))
const authorCanFill = computed(() => {
  if (authoring.target.value === 'knowledge') return boundScope.value !== null && knowledge.list.value !== null && knowledge.editing.value === null
  if (authoring.target.value === 'roles') return roles.items.value !== null && roles.editing.value === null
  const state = authoring.target.value === 'memories' ? memories : skills
  return state.list.value !== null && state.editing.value === null
})
function fillAuthorDraft(): void {
  const candidate = authoring.readyCandidate.value, target = authoring.target.value
  if (!candidate || !authorCanFill.value || busy.value || authoring.busy.value || (authorNeedsReplace.value && !authoring.overwrite.value)) return
  const value = {...candidate}
  authoring.reset()
  if (target === 'knowledge') Object.assign(knowledge.draft, {title:value.title, content:value.content, source:value.source})
  else Object.assign(target === 'roles' ? roles.draft : target === 'memories' ? memories.draft : skills.draft, value)
  authoring.notice.value = t('agent.author.filled')
  openView(target === 'memories' ? 'memory' : target)
}
/** Any management write in flight: switching conversation then would orphan its answer, so the rail and "new" wait for it. */
const managementMutating = computed(() => assetsBusy.value || knowledge.mutating.value || memories.mutating.value || skills.mutating.value || roles.busy.value || mcpBusy.value || settingsBusy.value)
const librarySelectedCount = computed(() => memories.selected.value.length + skills.selected.value.length)
const librarySelectionText = computed(() =>
  [...entriesForLibraryRefs(memories.selected.value, memories.list.value), ...entriesForLibraryRefs(skills.selected.value, skills.list.value)].map(libraryLabel).join('；'),
)

const channels = computed(() => settings.value?.channels ?? [])
const usable = computed(() => selectableChannels(channels.value))
const remoteRunning = computed(() => !sending.value && session.value?.state === 'running')
const busy = computed(() => assetsBusy.value || sending.value || stopping.value || applying.value || scopeApplying.value || research.attaching.value || knowledge.busy.value || libraryBusy.value || session.value?.state === 'running' || !!unknownSubmission.value && unknownSubmission.value.sid === session.value?.id)
const pickIssue = computed(() => (pick.channelId === '' ? 'channel-missing' : selectionIssue(channels.value, pick)))
const selectionDirty = computed(() => {
  const current = session.value?.selection
  return current !== undefined && (current.channelId !== pick.channelId || current.modelId !== pick.modelId || current.thinkingLevel !== pick.thinkingLevel)
})
const canApply = computed(() => session.value !== null && !busy.value && selectionDirty.value && pickIssue.value === null && !imageHistoryBlocked.value)
const hasContent = computed(() => input.value.trim() !== '' || attachments.value.length > 0)
const canSend = computed(
  () =>
    settings.value !== null &&
    !busy.value &&
    !sessionLoading.value &&
    pickIssue.value === null &&
    effectiveIssue.value === null &&
    (runtime.value.mode !== 'manual' || runtime.value.skillRef !== null) &&
    !selectionDirty.value &&
    hasContent.value &&
    readingCount.value === 0 &&
    !imagesBlocked.value &&
    !imageHistoryBlocked.value,
)
const sendHint = computed(() => {
  if (!settings.value || busy.value || sessionLoading.value) return ''
  if (pickIssue.value) return t('agent.chat.hintUnavailable', { reason: t(selectionIssueKey(pickIssue.value)) })
  if (effectiveIssue.value) return t('agent.chat.hintUnavailable', { reason: t(selectionIssueKey(effectiveIssue.value)) })
  if (runtime.value.mode === 'manual' && !runtime.value.skillRef) return a('manual')
  if (imageHistoryBlocked.value) return t('agent.chat.hintImageHistory')
  if (imagesBlocked.value) return t('agent.chat.hintImagesModel')
  if (selectionDirty.value) return t('agent.chat.hintApply')
  if (readingCount.value > 0) return t('agent.chat.hintReadingImages')
  return ''
})
const messages = computed<Message[]>(() => session.value?.messages ?? [])
const streaming = computed(() => pendingUser.value !== null || (sending.value && observedRootRunId.value !== null))
const lastError = computed(() => (streaming.value ? null : (session.value?.lastError ?? null)))

const attachLocked = computed(() => busy.value || sessionLoading.value || settings.value === null)
const pickSupportsImages = computed(() => selectionSupportsImages(channels.value, effectiveSelection.value))
const historyImages = computed(() => messagesHaveImages(messages.value))
/** A conversation that already contains images cannot continue (or switch) on a text-only model: no silent image dropping. */
const imageHistoryBlocked = computed(() => historyImages.value && !pickSupportsImages.value)
const imagesBlocked = computed(() => attachments.value.length > 0 && !pickSupportsImages.value)
const canAttach = computed(() => !attachLocked.value && pickIssue.value === null && pickSupportsImages.value)
const imageHint = computed(() => {
  if (pickIssue.value !== null) return ''
  if (attachLocked.value) return t('agent.chat.image.locked')
  return pickSupportsImages.value ? t('agent.chat.image.hint') : t('agent.chat.image.unsupported')
})

// ---------------------------------------------------------------- M2 derived state
const scopeMode_ = computed(() => scopeMode(session.value))
const scopeLocked = computed(() => scopeMode_.value === 'locked')
/** The scope in force: the conversation's own, or the one a not-yet-created draft will be created with. */
const boundScope = computed<BusinessScope | null>(() => (session.value ? session.value.businessScope : draftScope.value))
const scopeBusy = computed(() => busy.value || sessionLoading.value)
const dataPermissionDisabled = computed(() => workspaceEnabled.value || boundScope.value !== null || scopeBusy.value || sessionsLoading.value)
const dataPermissionHint = computed(() => boundScope.value ? t('agent.workbench.boundHint') : workspaceEnabled.value ? t(session.value ? 'agent.workbench.permissionEnabledHint' : 'agent.workbench.permissionDraftHint') : t('agent.workbench.permissionHint'))
const evidenceItems = computed(() => sessionEvidence(session.value?.id ?? null, session.value?.evidence ?? [], stream.value))
const liveCompaction = computed(() => (pendingUser.value !== null ? stream.value.compaction : null))

const channelOptions = computed<Option[]>(() => {
  const options = usable.value.map((channel) => ({ value: channel.id, label: channel.name, disabled: false }))
  if (pick.channelId !== '' && !options.some((option) => option.value === pick.channelId)) {
    const known = channels.value.find((channel) => channel.id === pick.channelId)
    options.unshift({ value: pick.channelId, label: `${known?.name ?? pick.channelId} (${t('agent.chat.unavailableTag')})`, disabled: true })
  }
  return options
})
const modelOptions = computed<Option[]>(() => {
  const channel = usable.value.find((item) => item.id === pick.channelId)
  const options = enabledModels(channel).map((model) => ({ value: model.id, label: model.name, disabled: false }))
  if (pick.modelId !== '' && !options.some((option) => option.value === pick.modelId)) {
    const known = channels.value.find((item) => item.id === pick.channelId)?.models.find((model) => model.id === pick.modelId)
    options.unshift({ value: pick.modelId, label: `${known?.name ?? pick.modelId} (${t('agent.chat.unavailableTag')})`, disabled: true })
  }
  return options
})
const levelOptions = computed<Option[]>(() => {
  const levels = levelsOf(channels.value, pick.channelId, pick.modelId)
  const options = levels.map((level) => ({ value: level, label: t(levelLabelKey(level)), disabled: false }))
  if (!levels.includes(pick.thinkingLevel)) options.unshift({ value: pick.thinkingLevel, label: `${t(levelLabelKey(pick.thinkingLevel))} (${t('agent.chat.unavailableTag')})`, disabled: true })
  return options
})

// Workspace chrome (presentation only): compact chip texts and the single stop/progress flag.
const pickModelLabel = computed(() => modelOptions.value.find((option) => option.value === pick.modelId)?.label ?? '')
const modelChipText = computed(() =>
  pickModelLabel.value === '' ? t('agent.default.choose') : `${pickModelLabel.value} · ${t(levelLabelKey(pick.thinkingLevel))}`,
)
/** The saved conversation's model can no longer be used: ONE alert says so, so the send hint must not repeat it. */
const sessionUnavailable = computed(() => session.value !== null && selectionIssue(channels.value, session.value.selection) !== null && !selectionDirty.value)
/** Why Send is disabled, shown only when no alert already says the same thing (no duplicated warnings). */
const footHint = computed(() => {
  if (sendHint.value === '') return ''
  if (pickIssue.value !== null && (usable.value.length === 0 || sessionUnavailable.value)) return ''
  if (imageHistoryBlocked.value) return ''
  return sendHint.value
})
const historySearch = ref('')
const onlyMethodSessions = ref(false)
const filteredSessions = computed(() => {
  const query = historySearch.value.trim().toLowerCase()
  return sessions.value.filter(item => (!query || item.title.toLowerCase().includes(query)) && (!onlyMethodSessions.value || !!item.lastAnalysisMethod))
})
const limitText = (value: number | null): string => value === null ? t('agent.workspace.unlimited') : String(value)
const limitsLabel = computed(() => {
  const limits = settings.value?.runLimits
  return limits ? t('agent.workspace.limits', { reads: limitText(limits.maxBusinessReads), steps: limitText(limits.maxModelSteps), seconds: limitText(limits.timeoutSeconds) }) : t('agent.workspace.settings')
})
/** History grouped by how recently each conversation was updated (presentation only). */
/** Folder sections (every folder, even an empty one) followed by the recency groups of the unfiled conversations (presentation only). */
const railSections = computed(() =>
  buildRail(filteredSessions.value, folderState.folders.value, folderState.filter.value, new Date()).map((section) => ({
    ...section,
    label: section.folder ? section.folder.name : t(`agent.chat.group.${section.recency}` as MessageKey),
  })),
)
const running = computed(() => sending.value || stopping.value)
/** A reply is in flight (here or elsewhere): the usage shown is the last COMPLETED measurement, not a live counter. */
const usageLive = computed(() => running.value || streaming.value || session.value?.state === 'running')
/** M4: the streaming reply contains a reserved advice block (hidden from the text); the real cards only arrive with the done message. */
const adviceOrganizing = computed(() => pendingUser.value !== null && stripAdviceBlock(stream.value.text).hidden)
/** Analysis methods: the streaming reply contains the reserved analysis block (hidden from the text); the real graph only arrives with the done message. */
const analysisOrganizing = computed(() => pendingUser.value !== null && analysisBlockHidden(stream.value.text))
/** The selection is frozen while a reply is running or a conversation is loading. */
const analysisLocked = computed(() => busy.value || sessionLoading.value)

function assignPick(selection: Selection | null): void {
  pick.channelId = selection?.channelId ?? ''
  pick.modelId = selection?.modelId ?? ''
  pick.thinkingLevel = selection?.thinkingLevel ?? 'auto'
}

/** New-conversation preset: the global default when it is still usable, otherwise the first usable model (never a silent fallback for an existing session). */
function presetPick(): void {
  const current = settings.value
  const preferred = current?.defaultSelection ?? null
  if (current && preferred && selectionIssue(current.channels, preferred) === null) return assignPick(preferred)
  const channel = selectableChannels(current?.channels ?? [])[0]
  const model = enabledModels(channel)[0]
  assignPick(channel && model ? { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' } : null)
}

function summaryOf(conversation: Conversation): ConversationSummary {
  return {
    id: conversation.id,
    title: conversation.title,
    selection: conversation.selection,
    state: conversation.state,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    lastError: conversation.lastError,
    businessScope: conversation.businessScope,
    dataAccess: conversation.dataAccess,
    compaction: conversation.compaction,
    folderId: conversation.folderId ?? null,
    lastAnalysisMethod: conversation.lastAnalysisMethod,
  }
}

function upsertSummary(conversation: Conversation): void {
  sessions.value = [summaryOf(conversation), ...sessions.value.filter((item) => item.id !== conversation.id)]
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

function scrollSoon(force = false): void {
  const el = transcript.value
  const near = el === null || el.scrollHeight - el.scrollTop - el.clientHeight < 120
  if (force || near) void nextTick(() => { if (transcript.value) transcript.value.scrollTop = transcript.value.scrollHeight })
}

async function loadSettings(): Promise<void> {
  settingsController?.abort()
  const active = new AbortController()
  settingsController = active
  settingsLoading.value = true
  try {
    const result = await fetchAgentSettings(active.signal)
    if (active.signal.aborted) return
    settings.value = result
    settingsError.value = ''
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    settingsError.value = describeAgentError(caught, 'agent.chat.settingsFailed')
  } finally {
    if (settingsController === active) settingsLoading.value = false
  }
}

async function loadSessions(): Promise<void> {
  listController?.abort()
  const active = new AbortController()
  listController = active
  sessionsLoading.value = true
  try {
    const result = await fetchAgentSessions(active.signal)
    if (active.signal.aborted) return
    sessions.value = result
    sessionsError.value = ''
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    sessionsError.value = describeAgentError(caught, 'agent.chat.historyFailed')
  } finally {
    if (listController === active) sessionsLoading.value = false
  }
}

/** Stops local observation and invalidates callbacks. For root runs, closing the page/stream does not stop the server run. */
function abortRun(): void {
  runToken += 1
  markChildInterrupted()
  runController?.abort()
  runController = null
  observedRootRunId.value = null
  sending.value = false
  stopping.value = false
  pendingUser.value = null
  pendingImages.value = []
  research.finish()
  knowledge.finish()
  memories.finish()
  skills.finish()
  analysis.finish()
  stream.value = emptyStream()
}

async function openSession(id: string): Promise<void> {
  if (session.value?.id === id && !sessionError.value) return
  if (managementMutating.value) return
  abortRun()
  const token = runToken
  resetAttachments()
  resetContext()
  applyController?.abort()
  applying.value = false
  readController?.abort()
  const active = new AbortController()
  readController = active
  sessionLoading.value = true
  sessionError.value = ''
  runError.value = ''
  try {
    const result = await fetchAgentSession(id, active.signal)
    if (active.signal.aborted || token !== runToken) return
    session.value = result
    assignPick(result.selection)
    scrollSoon(true)
    if (result.state === 'running' && !sending.value) {
      try {
        const runs = await fetchRootRuns(id, active.signal)
        if (active.signal.aborted || token !== runToken || session.value?.id !== id || sending.value) return
        const latest = runs.filter(run => run.sessionId === id && (run.status === 'accepted' || run.status === 'running'))
          .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))[0]
        if (latest) void resumeRootRun(latest.id)
      } catch (caught) {
        if (!active.signal.aborted && token === runToken && session.value?.id === id && !isAborted(caught)) {
          runError.value = describeAgentError(caught, 'agent.chat.openFailed')
        }
      }
    }
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    sessionError.value = describeAgentError(caught, 'agent.chat.openFailed')
  } finally {
    if (readController === active) sessionLoading.value = false
  }
}

function newConversation(folderId: string | null = null): void {
  if (managementMutating.value) return
  abortRun()
  resetAttachments()
  resetContext()
  applyController?.abort()
  applying.value = false
  readController?.abort()
  sessionLoading.value = false
  session.value = null
  sessionError.value = ''
  runError.value = ''
  presetPick()
  draftFolderId.value = folderId
}

async function reload(id: string, token: number): Promise<boolean> {
  readController?.abort()
  const active = new AbortController()
  readController = active
  try {
    const result = await fetchAgentSession(id, active.signal)
    if (active.signal.aborted || token !== runToken) return false
    session.value = result
    upsertSummary(result)
    pendingUser.value = null
    stream.value = emptyStream()
    return true
  } catch {
    return false
  }
}

async function refreshSession(): Promise<void> {
  const id = session.value?.id
  if (!id) return
  runError.value = ''
  if (await reload(id, runToken)) scrollSoon(true)
  else runError.value = t('agent.chat.openFailed')
}

/** Saved reply feedback (contract §5): the PUT answers with the authoritative conversation, adopted only if it is still the open one. */
function onFeedbackSaved(result: Conversation): void {
  if (session.value?.id !== result.id) return
  session.value = result
  upsertSummary(result)
}
/** A management view saved something that changes the workspace counts / enabled states: re-read the authoritative summary. */
function onWorkspaceChanged(): void {
  void workspace.load()
}

/** Families a persistent master switch kept OFF the run in flight (their selections are not consumed when it is accepted). */
let sentGate = { knowledgeOff: false, skillsOff: false }
async function resumeRootRun(runId: string): Promise<void> {
  const sid = session.value?.id; if (!sid || sending.value) return
  const token = ++runToken, controller = new AbortController(); runController = controller; sending.value = true; stream.value = emptyStream(); assetLive.value = emptyAssetLive(); runError.value = ''
  observedRootRunId.value = runId
  try { await followRootRun(sid, runId, controller.signal, frame => { if (token !== runToken) return; stream.value = applyStreamFrame(stream.value, frame); assetFrame(frame); scrollSoon() }); if (token === runToken) { const result = stream.value.done; if (result) { session.value = result; upsertSummary(result); stream.value = emptyStream(); pendingUser.value = null } } }
  catch (caught) { if (token === runToken && !isAborted(caught)) runError.value = describeAgentError(caught, 'agent.chat.openFailed') }
  finally { if (token === runToken) { sending.value = false; stopping.value = false; runController = null; observedRootRunId.value = null } }
}
async function reconcileSubmission(): Promise<void> {
  const pending = unknownSubmission.value; if (!pending || pending.sid !== session.value?.id || sending.value) return
  const controller = new AbortController()
  try { const runs = await fetchRootRuns(pending.sid, controller.signal); if (pending.sid !== session.value?.id) return; const found = runs.find(run => run.requestKey === pending.key); unknownSubmission.value = null; if (found) await resumeRootRun(found.id); else runError.value = '已核对：上次请求未被接受，可重新发送。' }
  catch (caught) { if (pending.sid === session.value?.id) runError.value = describeAgentError(caught, 'agent.chat.openFailed') }
}

async function send(): Promise<void> {
  await runTurn(null)
}

/** Rerun (contract §5 `rerunOf`): only after the explicit confirmation, with the CURRENT model and switches; history is kept. */
const rerunTargetId = ref<string | null>(null)
const rerunReady = computed(
  () =>
    session.value !== null &&
    settings.value !== null &&
    !busy.value &&
    !sessionLoading.value &&
    pickIssue.value === null &&
    effectiveIssue.value === null &&
    (runtime.value.mode !== 'manual' || runtime.value.skillRef !== null) &&
    !selectionDirty.value &&
    readingCount.value === 0 &&
    !imageHistoryBlocked.value,
)
function askRerun(messageIndex: number): void {
  const id = rerunTarget(messages.value, messageIndex)
  if (id && rerunReady.value) rerunTargetId.value = id
}
async function confirmRerun(): Promise<void> {
  const id = rerunTargetId.value
  rerunTargetId.value = null
  if (id) await runTurn(id)
}

async function runTurn(rerunOf: string | null): Promise<void> {
  const rerunSource = rerunOf === null ? null : messages.value.find((turn) => turn.id === rerunOf && turn.role === 'user') ?? null
  if (rerunOf === null ? !canSend.value : !rerunReady.value || rerunSource === null) return
  // A rerun re-asks a SAVED user message (contract §5): the host uses its stored question/images; the composer draft and attachments stay untouched.
  const text = rerunSource ? rerunSource.text : input.value.trim()
  const images = rerunSource ? [] : attachments.value.slice()
  const wireImages: MessageImage[] = images.map(({ name, mimeType, data }) => ({ name, mimeType, data }))
  const researchIds = research.capture()
  // Workspace Next: an OFF persistent master switch keeps that family's NEW selections off this message (the host enforces the same gate).
  const switches = prefs.value
  sentGate = { knowledgeOff: switches !== null && !switches.knowledgeEnabled, skillsOff: switches !== null && !switches.skillsEnabled }
  const knowledgeRefs = sentGate.knowledgeOff ? [] : knowledge.capture()
  // Library V1: the explicit selection is captured HERE, before any session is created, so a first send carries it through creation.
  const memoryRefs = sentGate.knowledgeOff ? [] : memories.capture()
  const skillRefs = sentGate.skillsOff ? [] : skills.capture()
  const roleRef = roles.selected.value ? {...roles.selected.value} : null
  // Analysis methods: captured HERE (before any session is created) so a first send carries it; consumed only when the service accepts the send.
  const analysisMethodId = analysis.capture()
  const analysisMethodVersion = analysis.pendingMethod.value?.version ?? null
  const runtimeSnapshot: AssetRuntimeOptions = gateRefs(switches, { knowledgeRefs, memoryRefs, skillRefs, runtime: { ...runtime.value, skillRef: runtime.value.skillRef ? { ...runtime.value.skillRef } : null } }).runtime
  const token = ++runToken
  const controller = new AbortController()
  runController = controller
  sending.value = true
  runError.value = ''
  compactionIssue.value = null
  pendingUser.value = text
  pendingImages.value = images
  if (!rerunSource) input.value = ''
  rerunTargetId.value = null
  focusPinned.value = null
  stream.value = emptyStream()
  assetLive.value = emptyAssetLive()
  scrollSoon(true)
  let sid = session.value?.id ?? null
  let creatingWithScope = false
  let requestKey = ''
  try {
    // Public HTTP is not a secure context: randomUUID is unavailable there, but getRandomValues is supported.
    // Keep generation inside try/finally so a client-side failure restores the draft and clears the running state.
    requestKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
    if (sid === null) {
      creatingWithScope = draftScope.value !== null
      const created = await createAgentSession({ channelId: pick.channelId, modelId: pick.modelId, thinkingLevel: pick.thinkingLevel }, controller.signal, draftScope.value, workspaceEnabled.value, draftFolderId.value)
      creatingWithScope = false
      if (token !== runToken) return
      session.value = created
      draftScope.value = null // the conversation itself now carries the (frozen) scope
      draftFolderId.value = null // filed: the folder now lives on the conversation
      sid = created.id
      upsertSummary(created)
    }
    unknownSubmission.value = { sid, key: requestKey }
    const accepted = await startRootRun(sid, { requestKey, text, images: wireImages, researchIds, knowledgeRefs, memoryRefs, skillRefs, roleRef, analysisMethodId, analysisMethodVersion, runtime: runtimeSnapshot, rerunOf: rerunSource ? rerunSource.id : null, expectedTaskId: session.value?.taskId ?? null }, controller.signal)
    unknownSubmission.value = null
    if (token !== runToken) return
    if (rerunSource) acceptSelections(); else acceptAttachments()
    await followRootRun(sid, accepted.id, controller.signal, frame => {
      if (token !== runToken) return
      stream.value = applyStreamFrame(stream.value, frame); assetFrame(frame)
      if (frame.type === 'start') runtime.value = { ...runtime.value, allowDelegation: false, newTask: false }
      scrollSoon()
    })
    if (token !== runToken) return
    captureCompaction()
    const final = stream.value.done
    if (final) {
      if (rerunSource) acceptSelections(); else acceptAttachments()
      session.value = final
      assignPick(final.selection)
      upsertSummary(final)
      pendingUser.value = null
      stream.value = emptyStream()
    } else {
      // The stream ended without the authoritative transcript: read it back instead of trusting partial deltas.
      // The terminal error is the server's exact code/message (B1: an exhausted model-timeout retry is worded by the
      // runtime itself); the client never infers "retries exhausted" from the number of retry frames.
      const streamError = stream.value.error
      if (!(await reload(sid, token))) runError.value = t('agent.chat.unconfirmed')
      else if (streamError) runError.value = codeMessage(streamError.code, streamError.message)
    }
    scrollSoon(true)
    void workspace.load() // executions changed the recorded metrics: re-read the authoritative summary
  } catch (caught) {
    if (token !== runToken || isAborted(caught)) return
    if (unknownSubmission.value?.key === requestKey && caught instanceof ApiError && caught.status !== null && caught.status >= 400 && caught.status < 500) unknownSubmission.value = null
    runError.value = describeKnowledgeSendError(caught) ?? describeLibrarySendError(caught) ?? describeAgentError(caught, 'agent.chat.sendFailed')
    if (isKnowledgeSelectionRejected(caught)) knowledge.rejectedBySend(runError.value)
    if (isLibrarySelectionRejected(caught)) for (const state of [memories, skills]) if (state.selected.value.length > 0) state.rejectedBySend(runError.value)
    if (creatingWithScope) runError.value = `${runError.value} ${t('agent.scope.createFailedHint')}`
    if (isStaleRevision(caught)) { runError.value = t('agent.methods.staleSend'); void analysis.refresh() } // the selected method changed: nothing was sent
    captureCompaction()
    if (stream.value.sessionId === null) {
      // Refused before the run started (busy, unavailable, invalid): nothing was sent, so give the text back.
      pendingUser.value = null
      if (!rerunSource && input.value === '') input.value = text
      if (sid !== null) void reload(sid, token)
    } else if (sid !== null && !(await reload(sid, token))) {
      runError.value = `${runError.value} ${t('agent.chat.unconfirmed')}`
    }
  } finally {
    if (token === runToken) {
      markChildInterrupted()
      sending.value = false
      stopping.value = false
      if (runController === controller) runController = null
      research.finish()
      knowledge.finish()
      memories.finish()
      skills.finish()
      analysis.finish()
    }
  }
}

async function stop(): Promise<void> {
  if (stopping.value) return
  const sid = session.value?.id
  if (!sid) {
    // Still creating the conversation: cancel locally and hand the text back.
    if (pendingUser.value !== null && input.value === '') input.value = pendingUser.value
    abortRun()
    void loadSessions()
    return
  }
  stopping.value = true
  runError.value = ''
  stopController?.abort()
  const controller = new AbortController() // its own controller: the message stream's controller must stay untouched
  stopController = controller
  try {
    if (observedRootRunId.value) await stopRootRun(sid, observedRootRunId.value, controller.signal)
    else await stopAgentSession(sid, controller.signal)
    if (controller.signal.aborted) return
    if (!sending.value) {
      stopping.value = false
      await refreshSession()
    }
  } catch (caught) {
    if (controller.signal.aborted || isAborted(caught)) return
    stopping.value = false
    runError.value = describeAgentError(caught, 'agent.chat.stopFailed')
  }
}

async function applySelection(): Promise<void> {
  const current = session.value
  if (!current || !canApply.value) return
  applyController?.abort()
  const controller = new AbortController()
  applyController = controller
  applying.value = true
  runError.value = ''
  try {
    const result = await updateAgentSessionSelection(current.id, { channelId: pick.channelId, modelId: pick.modelId, thinkingLevel: pick.thinkingLevel }, controller.signal)
    if (controller.signal.aborted) return
    session.value = result
    assignPick(result.selection)
    upsertSummary(result)
  } catch (caught) {
    if (controller.signal.aborted || isAborted(caught)) return
    runError.value = describeAgentError(caught, 'agent.chat.applyFailed')
  } finally {
    if (applyController === controller) applying.value = false
  }
}

function revertSelection(): void {
  if (session.value) assignPick(session.value.selection)
}

function onChannel(channelId: string): void {
  pick.channelId = channelId
  pick.modelId = enabledModels(usable.value.find((channel) => channel.id === channelId))[0]?.id ?? ''
  pick.thinkingLevel = 'auto'
}

function onModel(modelId: string): void {
  pick.modelId = modelId
  if (!levelsOf(channels.value, pick.channelId, modelId).includes(pick.thinkingLevel)) pick.thinkingLevel = 'auto'
}

function onLevel(level: Thinking): void {
  pick.thinkingLevel = level
}

function onKey(event: Event): void {
  const key = event as KeyboardEvent
  if (key.key !== 'Enter' || key.shiftKey || key.isComposing) return
  key.preventDefault()
  void send()
}

// ---------------------------------------------------------------- image attachments

function resetAttachments(): void {
  attachEpoch += 1 // invalidates any FileReader batch still in flight (it belongs to the previous conversation/context)
  attachments.value = []
  readingCount.value = 0
  readingBytes.value = 0
  attachError.value = ''
}

/** The service accepted the send (stream `start`): the attachments now live in the persisted message, so clear the composer. */
function acceptAttachments(): void {
  resetAttachments()
  acceptSelections()
}
/**
 * The accepted run consumed the selections it actually carried. A family held back by an OFF master switch was not sent, so its
 * selection stays (it is never silently dropped or sent later without the user seeing it).
 */
function acceptSelections(): void {
  research.accepted()
  if (!sentGate.knowledgeOff) {
    knowledge.accepted()
    memories.accepted()
  }
  if (!sentGate.skillsOff) skills.accepted()
  analysis.accepted()
}

function removeAttachment(uid: number): void {
  if (attachLocked.value) return
  attachments.value = attachments.value.filter((item) => item.uid !== uid)
  attachError.value = ''
}

function clearAttachments(): void {
  if (!attachLocked.value) resetAttachments()
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read')))
    reader.onerror = () => reject(reader.error ?? new Error('read'))
    reader.onabort = () => reject(new Error('read'))
    reader.readAsDataURL(file)
  })
}

/**
 * Validates the WHOLE selection first (count, type, 5 MiB each, 10 MiB total) and rejects it with a message instead of dropping
 * files, then reads it. A result that arrives after the conversation/context changed (epoch) or after sending/loading started is
 * discarded, so it can never attach to a different conversation.
 */
async function addFiles(files: File[]): Promise<void> {
  if (files.length === 0) return
  if (attachLocked.value) {
    attachError.value = t('agent.chat.image.locked')
    return
  }
  if (!canAttach.value) {
    attachError.value = t('agent.chat.image.unsupported')
    return
  }
  const attachedBytes = attachments.value.reduce((sum, item) => sum + item.bytes, 0)
  const issue = checkImageSelection(
    files.map((file) => ({ name: file.name, type: file.type, size: file.size })),
    { count: attachments.value.length + readingCount.value, bytes: attachedBytes + readingBytes.value },
  )
  if (issue) {
    attachError.value = t(issue.key, issue.params)
    return
  }
  attachError.value = ''
  const epoch = attachEpoch
  const batchBytes = files.reduce((sum, file) => sum + file.size, 0)
  readingCount.value += files.length
  readingBytes.value += batchBytes
  const loaded = await Promise.all(
    files.map(async (file) => {
      try {
        return { file, url: await readAsDataUrl(file) }
      } catch {
        return { file, url: null }
      }
    }),
  )
  if (epoch !== attachEpoch) return // context changed while reading: drop silently (the counters were reset with it)
  readingCount.value -= files.length
  readingBytes.value -= batchBytes
  if (attachLocked.value) {
    attachError.value = t('agent.chat.image.locked')
    return
  }
  const next: Attachment[] = []
  for (const { file, url } of loaded) {
    const parsed = url === null ? null : parseImageDataUrl(url)
    if (parsed === null || parsed.mimeType !== file.type) {
      attachError.value = t('agent.chat.image.errRead', { name: file.name })
      return
    }
    const uid = attachUid++
    next.push({ uid, name: sanitizeImageName(file.name, `image-${uid}`), mimeType: parsed.mimeType, data: parsed.data, bytes: base64ByteLength(parsed.data) })
  }
  const final = checkImageSelection(
    next.map((item) => ({ name: item.name, type: item.mimeType, size: item.bytes })),
    { count: attachments.value.length, bytes: attachments.value.reduce((sum, item) => sum + item.bytes, 0) },
  )
  if (final) {
    attachError.value = t(final.key, final.params)
    return
  }
  attachments.value = [...attachments.value, ...next]
}

function openPicker(): void {
  if (canAttach.value) fileInput.value?.click()
}

function onFilePicked(event: Event): void {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files ?? [])
  target.value = '' // allow picking the same file again after removing it
  void addFiles(files)
}

function onPaste(event: Event): void {
  const data = (event as ClipboardEvent).clipboardData
  if (!data) return
  const files: File[] = []
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (files.length === 0) return
  if (data.getData('text/plain').trim() !== '') return // mixed clipboard (e.g. copied rich text): keep the normal text paste
  event.preventDefault()
  void addFiles(files)
}

// ---------------------------------------------------------------- M2: business scope, compaction, evidence

/** A different conversation (or a fresh draft) makes every pending scope/evidence request and expanded evidence view stale. */
function resetContext(): void {
  contextEpoch += 1
  research.reset()
  knowledge.reset()
  memories.resetSelection()
  skills.resetSelection()
  roles.selected.value = null
  runtime.value = { mode: 'auto', skillRef: null, allowDelegation: false, newTask: false, useGuides: true }
  assetLive.value = emptyAssetLive(); selectedTaskIds.value = []
  analysis.reset()
  analysisPinned.value = null
  focusPinned.value = null
  highlightedSource.value = null
  rerunTargetId.value = null
  archiveTarget.value = null
  scopeController?.abort()
  scopeController = null
  scopeApplying.value = false
  for (const controller of evidenceControllers.values()) controller.abort()
  evidenceControllers.clear()
  for (const key of Object.keys(evidenceOpen)) delete evidenceOpen[key]
  scopeError.value = ''
  scopeFormIssues.value = []
  Object.assign(scopeForm, emptyScopeDraft(scopeOptions.value))
  draftScope.value = null
  workspaceConsent.value = false
  compactionIssue.value = null
  draftFolderId.value = null
}

/** Explicit click only. A failure is shown inside the scope area and never touches ordinary chat. */
async function loadScopeOptions(): Promise<BusinessOptions | null> {
  optionsController?.abort()
  const active = new AbortController()
  optionsController = active
  scopeOptionsLoading.value = true
  scopeOptionsError.value = ''
  try {
    const result = await fetchBusinessOptions(active.signal)
    if (active.signal.aborted) return null
    scopeOptions.value = result
    if (!isRealDate(scopeForm.endDate) || scopeForm.endDate > result.defaultEndDate) scopeForm.endDate = result.defaultEndDate
    if (!currencyChoices(result).includes(scopeForm.currency)) scopeForm.currency = 'original'
    if (!result.shops.some((shop) => shopKey(shop) === scopeForm.shopKey)) scopeForm.shopKey = '' // never auto-select a shop
    return result
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return null
    scopeOptionsError.value = describeScopeError(caught, 'agent.scope.loadFailed')
    return null
  } finally {
    if (optionsController === active) scopeOptionsLoading.value = false
  }
}


/** This explicit top-bar click is the consent; no extra checkbox, navigation or model request. */
async function enableWorkspace(): Promise<void> {
  if (dataPermissionDisabled.value) return
  scopeError.value = ''
  const current = session.value
  if (!current) { workspaceConsent.value = true; return }
  const epoch = contextEpoch
  const controller = new AbortController()
  scopeController = controller
  scopeApplying.value = true
  try {
    const result = await enableAgentWorkspace(current.id, controller.signal)
    if (controller.signal.aborted || epoch !== contextEpoch || session.value?.id !== current.id) return
    session.value = result
    upsertSummary(result)
  } catch (caught) {
    if (!controller.signal.aborted && epoch === contextEpoch && !isAborted(caught)) scopeError.value = t('agent.workbench.failed')
  } finally {
    if (scopeController === controller) { scopeController = null; scopeApplying.value = false }
  }
}

async function writeScope(next: BusinessScope | null): Promise<void> {
  const current = session.value
  if (current === null) {
    draftScope.value = next // not created yet: sent together with the first message, no server call now
    knowledge.reset()
    memories.resetSelection() // the scope changed: a selected business memory may no longer fit
    skills.resetSelection()
    return
  }
  const id = current.id
  const epoch = contextEpoch
  scopeController?.abort()
  const controller = new AbortController()
  scopeController = controller
  scopeApplying.value = true
  scopeError.value = ''
  try {
    const result = await updateAgentSessionBusinessScope(id, next, controller.signal)
    if (controller.signal.aborted || epoch !== contextEpoch || session.value?.id !== id) return
    session.value = result
    knowledge.reset() // the identity/cutoff may have changed: the loaded list and selection no longer apply
    memories.resetSelection()
    skills.resetSelection()
    upsertSummary(result)
  } catch (caught) {
    if (controller.signal.aborted || epoch !== contextEpoch || isAborted(caught)) return
    scopeError.value = describeScopeError(caught, 'agent.scope.applyFailed')
    if (isConflict(caught)) void refreshSession() // the conversation changed elsewhere: show its real state
  } finally {
    if (scopeController === controller) {
      scopeController = null
      scopeApplying.value = false
    }
  }
}

async function applyScope(): Promise<void> {
  if (scopeBusy.value || scopeLocked.value || boundScope.value !== null) return
  const { scope, issues } = validateScopeDraft(scopeForm, scopeOptions.value)
  scopeFormIssues.value = issues.map((issue) => t(issue.key, issue.params))
  if (scope !== null) await writeScope(scope)
}

async function clearScope(): Promise<void> {
  if (scopeBusy.value || scopeLocked.value) return
  await writeScope(null)
}

/** Opens/closes this conversation's SAVED evidence copy (no business refetch, no model call). Stale answers are discarded. */
async function toggleEvidence(reference: EvidenceRef): Promise<void> {
  if (evidenceOpen[reference.id]) {
    evidenceControllers.get(reference.id)?.abort()
    evidenceControllers.delete(reference.id)
    delete evidenceOpen[reference.id]
    return
  }
  const current = session.value
  if (current === null) return
  const id = current.id
  const epoch = contextEpoch
  const controller = new AbortController()
  evidenceControllers.set(reference.id, controller)
  evidenceOpen[reference.id] = { status: 'loading', text: '', cut: false }
  try {
    const detail = await fetchAgentEvidence(id, reference.id, controller.signal)
    if (controller.signal.aborted || epoch !== contextEpoch || session.value?.id !== id) return
    if (detail.reference.id !== reference.id) {
      evidenceOpen[reference.id] = { status: 'error', text: '', cut: false }
      return
    }
    const formatted = formatEvidenceData(detail.data)
    evidenceOpen[reference.id] = { status: 'ready', text: formatted.text, cut: formatted.cut }
  } catch (caught) {
    if (controller.signal.aborted || epoch !== contextEpoch || isAborted(caught)) return
    evidenceOpen[reference.id] = { status: 'error', text: '', cut: false }
  } finally {
    if (evidenceControllers.get(reference.id) === controller) evidenceControllers.delete(reference.id)
  }
}

/** Keeps an explicit compaction failure visible after the run (never a fake summary). */
function captureCompaction(): void {
  const progress = stream.value.compaction
  compactionIssue.value = progress !== null && progress.phase === 'failed' ? progress : null
}

function compactionDoneText(progress: CompactionProgress): string {
  return progress.tokensBefore !== null && progress.estimatedTokensAfter !== null
    ? t('agent.compaction.doneTokens', { before: progress.tokensBefore.toLocaleString('en-US'), after: progress.estimatedTokensAfter.toLocaleString('en-US') })
    : t('agent.compaction.done')
}

// ---------------------------------------------------------------- standalone workspace chrome (presentation only)

/** Right inspector entries: the approved Status / Evidence tabs plus the explicit secondary tools (scope, research, knowledge, library, analysis). */
type ToolName = 'status' | 'scope' | 'research' | 'knowledge' | 'library' | 'context' | 'analysis'
/**
 * Sections inside /agent (no router change). The approved shell has five primary hubs (Chat, Skills, Knowledge, Roles, MCP) plus
 * Model Settings; every older section is a secondary tab of one hub (HUB_OF). Switching only changes what the main area shows: the
 * chat column stays mounted (hidden), so the draft, attachments, selections, stream and conversation are never reset.
 */
type ViewName = 'chat' | 'packages' | 'skills' | 'methods' | 'documents' | 'cards' | 'memory' | 'knowledge' | 'embedding' | 'roles' | 'authoring' | 'mcp' | 'settings' | 'models-embedding'
const view = ref<ViewName>('chat')
const managing = computed(() => view.value !== 'chat')
const hub = computed<HubName>(() => HUB_OF[view.value])
const hubTabs = computed(() => (hub.value === 'chat' || hub.value === 'mcp' ? [] : HUB_TABS[hub.value]))
// The PiAgent method discussion is ephemeral and in memory only: leaving the Methods view (another section, a conversation, a new chat) drops it together with any call in flight.
watch(view, (now, before) => { if (before === 'methods' && now !== 'methods') methodAuthoring.reset() })
type PanelName = ToolName
/** Which right-panel tab is shown. The approved layout opens on Status; on narrow screens the panel itself is an on-demand drawer. */
const panel = ref<PanelName | null>('status')
/** Narrow screens: the navigation (left) is an overlay drawer. */
const sideOpen = ref(false)
/** Wide screens: the navigation can be collapsed to a 60px icon rail (presentation only, never resets anything). */
const sideCollapsed = ref(false)
/** The Methods workbench has its own catalog column, so it shows the icon rail by default; the user can still expand it. */
const methodsSideOpen = ref(false)
const railMode = computed(() => (view.value === 'methods' ? !methodsSideOpen.value : sideCollapsed.value))
function toggleRail(): void {
  if (view.value === 'methods') methodsSideOpen.value = !methodsSideOpen.value
  else sideCollapsed.value = !sideCollapsed.value
}
/** WORKSPACE group of the left navigation can be folded (presentation only). */
const wsCollapsed = ref(false)
/** Right panel: wide screens keep it as the third column unless closed; narrow screens (approved 1179px breakpoint) show it as a drawer. */
const sideOff = ref(false)
const sideOverlay = ref(false)
const narrow = ref(false)
let releaseNarrow: (() => void) | null = null
/** Tracks the approved drawer breakpoint so the toggle states stay truthful (presentation only, no request, no storage). */
function watchNarrow(): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  const query = window.matchMedia('(max-width: 1120px)')
  const sync = (): void => { narrow.value = query.matches; if (!query.matches) sideOverlay.value = false }
  sync()
  query.addEventListener('change', sync)
  releaseNarrow = () => query.removeEventListener('change', sync)
}
const inspectorShown = computed(() => (narrow.value ? sideOverlay.value : !sideOff.value))
/** The tools tab the header toggle reopens. */
const lastTool = ref<ToolName>('status')

// ---- analysis details (right inspector tab). Presentation only: the stored message is picked by ID and rendered; nothing here requests anything.
/** The message the user explicitly picked (null = follow the latest relevant reply). Reset with the conversation, never an index. */
const analysisPinned = ref<string | null>(null)
const hasAnalysisView = (message: Message, index: number): boolean =>
  message.role === 'assistant' && (Boolean(message.analysisGraph || message.analysisIssue || message.basis) || analysisNotice(messages.value, index) === 'noGraph')
const analysisEntries = computed<Message[]>(() => messages.value.filter((message, index) => hasAnalysisView(message, index)))
/** A stale/unknown pinned id resolves to the latest relevant reply of the CURRENT conversation (or nothing), never to another conversation. */
const analysisShown = computed<Message | null>(() => analysisEntries.value.find((message) => message.id === analysisPinned.value) ?? analysisEntries.value[analysisEntries.value.length - 1] ?? null)
const analysisShownNotice = computed(() => (analysisShown.value ? analysisNotice(messages.value, messages.value.indexOf(analysisShown.value)) : null))
/** The message whose details the open tab is showing (drives the per-message button state). */
const analysisActiveId = computed(() => (panel.value === 'analysis' && inspectorShown.value && !sessionLoading.value ? analysisShown.value?.id ?? null : null))
function openAnalysis(id: string): void {
  analysisPinned.value = id
  openTool('analysis')
}
/**
 * The analysis / evidence / graph drawer is ON DEMAND only: it never switches tab by itself when a reply completes.
 * A reply with a map shows its compact "view analysis" entry; the user opens the tab from there or from the scope tab link.
 */
// ---- Status tab: which reply it describes (explicit "查看状态" pins one; otherwise the latest). Display only.
const focusPinned = ref<string | null>(null)
const focusMessage = computed(() => focusAssistant(messages.value, focusPinned.value))
const focusOrdinal = computed(() => (focusMessage.value ? replyOrdinal(messages.value, focusMessage.value.id) : 0))
const statusLive = computed(() => pendingUser.value !== null)
function focusReply(id: string): void {
  focusPinned.value = id
  openTool('status')
}
/** Document-library snippets of the focused reply (or the live run): local document evidence, never business EvidenceRef ids. */
const focusSources = computed<readonly KnowledgeSource[]>(() => (statusLive.value ? stream.value.retrieval ?? [] : focusMessage.value?.execution?.knowledgeSources ?? []))
const highlightedSource = ref<string | null>(null)
async function openDocSource(id: string): Promise<void> {
  openTool('context')
  highlightedSource.value = null
  await nextTick()
  highlightedSource.value = id
  if (typeof document !== 'undefined') document.getElementById(`agent-source-${id}`)?.scrollIntoView({ block: 'nearest' })
}

const headerTitle = computed(() =>
  managing.value ? nt(HUB_TITLE[hub.value]) : session.value ? session.value.title || t('agent.chat.untitled') : t('agent.chat.draftTitle'),
)
const headerSub = computed(() => {
  const subs: Record<HubName, NextKey> = { chat: 'subDraft', skills: 'hubSkillsSub', knowledge: 'hubKnowledgeSub', roles: 'hubRolesSub', mcp: 'hubMcpSub', models: 'hubModelsSub' }
  if (managing.value) return nt(subs[hub.value])
  const current = session.value
  if (!current) return nt('subDraft')
  const questions = current.messages.filter((turn) => turn.role === 'user').length
  return questions ? nt('subQuestions', { n: questions, time: formatTime(current.updatedAt) }) : nt('subDraft')
})

// ---- Workspace Next summary: nav counts (unknown stays "—"), metrics and the two persistent master switches.
const workspace = useAgentWorkspace()
const prefs = computed(() => workspace.view.value?.preferences ?? null)
const counts = computed(() => navCounts(workspace.view.value))
const enabledSkillsText = computed(() => counts.value.skills)
const switchText = (on: boolean | undefined): string => (on === undefined ? nt('unknownState') : on ? nt('on') : nt('off'))
/** One Knowledge Base state shared by the Knowledge hub and the Model Settings embedding tab (loaded on first explicit open only). */
const kb = useAgentKnowledgeBase()

type NavItem = { name: ViewName; hub: HubName; label: string; count: string; hint: string; icon: string }
/** The approved WORKSPACE group (sections inside /agent, not routes). Counts come from GET /workspace only. */
const navGroups = computed<{ key: string; label: string; items: NavItem[] }[]>(() => [
  { key: 'workspace', label: nt('workspace'), items: [
    { name: 'chat', hub: 'chat', label: nt('navChat'), count: counts.value.chat, hint: nt('countHintConversations'), icon: 'chat' },
    { name: 'packages', hub: 'skills', label: nt('navSkills'), count: counts.value.skills, hint: nt('countHintEnabled'), icon: 'skill' },
    { name: 'documents', hub: 'knowledge', label: nt('navKnowledge'), count: counts.value.knowledge, hint: nt('countHintEnabled'), icon: 'kb' },
    { name: 'roles', hub: 'roles', label: nt('navRoles'), count: counts.value.roles, hint: nt('countHintRoles'), icon: 'role' },
    { name: 'mcp', hub: 'mcp', label: nt('navMcp'), count: counts.value.mcp, hint: nt('countHintMcp'), icon: 'mcp' },
  ] },
])
/** Secondary inspector tools with honest counts only (selected research / goals / library items). */
const toolTabs = computed<{ name: ToolName; label: string; count: number }[]>(() => [
  { name: 'scope', label: t('agent.shell.tabScope'), count: 0 },
  { name: 'research', label: t('agent.shell.tabResearch'), count: research.selectedIds.value.length },
  { name: 'knowledge', label: t('agent.shell.tabKnowledge'), count: knowledge.selected.value.length },
  { name: 'library', label: t('agent.shell.tabLibrary'), count: librarySelectedCount.value },
  { name: 'analysis', label: t('agent.analysis.tab'), count: 0 },
])
const activeTool = computed(() => toolTabs.value.find((tab) => tab.name === panel.value) ?? null)

function showSide(): void {
  if (narrow.value) sideOverlay.value = true
  else sideOff.value = false
}
function togglePanel(name: PanelName): void {
  if (panel.value === name && inspectorShown.value) { panel.value = 'status'; return }
  openTool(name)
}

function openTool(name: ToolName): void {
  panel.value = name
  lastTool.value = name
  showSide()
}

/** The separate panel toggle (approved prototype): shows / hides the right panel without changing its tab. */
function toggleInspector(): void {
  if (narrow.value) sideOverlay.value = !sideOverlay.value
  else sideOff.value = !sideOff.value
  if (inspectorShown.value && panel.value === null) panel.value = lastTool.value
}
function closeInspector(): void {
  if (narrow.value) sideOverlay.value = false
  else sideOff.value = true
}

function onOpenSession(id: string): void {
  sideOpen.value = false
  view.value = 'chat'
  void openSession(id)
}

function onNewConversation(): void {
  sideOpen.value = false
  view.value = 'chat'
  newConversation()
}

function onNewInFolder(folderId: string): void {
  sideOpen.value = false
  view.value = 'chat'
  newConversation(folderId)
}

/** Manual rename / move of a saved conversation (metadata only, dedicated call): updates the rail and, when it is the open one, the header title. */
async function saveSessionEdit(): Promise<void> {
  const result = await folderState.saveEdit()
  if (!result) return
  sessions.value = sessions.value.map((item) => (item.id === result.id ? summaryOf(result) : item))
  const open = session.value
  if (open && open.id === result.id) session.value = { ...open, title: result.title, folderId: result.folderId ?? null, updatedAt: result.updatedAt }
}
/** Header "rename": opens the existing rename / move form of the open conversation in the rail (no new endpoint). */
function renameCurrent(): void {
  const current = session.value
  const summary = current ? sessions.value.find((item) => item.id === current.id) ?? summaryOf(current) : null
  if (!summary || summary.state === 'running' || folderState.busy.value) return
  folderState.openEdit(summary)
}

// ---- Archive-delete (contract §5 DELETE /sessions/:id): idle only, explicit confirmation, host moves the record into a private archive.
const archiveTarget = shallowRef<ConversationSummary | null>(null)
const archiving = ref(false)
const archiveError = ref('')
const archiveNotice = ref('')
let archiveController: AbortController | null = null
function isArchivable(item: ConversationSummary): boolean {
  return item.state !== 'running' && !(session.value?.id === item.id && (busy.value || sending.value || streaming.value)) && !managementMutating.value
}
function askArchive(item: ConversationSummary | null): void {
  archiveNotice.value = ''
  archiveError.value = ''
  if (!item) return
  if (!isArchivable(item)) { archiveError.value = nt('archiveRunning'); return }
  archiveTarget.value = item
}
function askArchiveCurrent(): void {
  const current = session.value
  askArchive(current ? sessions.value.find((item) => item.id === current.id) ?? summaryOf(current) : null)
}
async function confirmArchive(): Promise<void> {
  const target = archiveTarget.value
  if (!target || archiving.value) return
  if (!isArchivable(target)) { archiveTarget.value = null; archiveError.value = nt('archiveRunning'); return }
  archiveController?.abort()
  const controller = new AbortController()
  archiveController = controller
  archiving.value = true
  archiveError.value = ''
  try {
    await archiveAgentSession(target.id, controller.signal)
    if (controller.signal.aborted) return
    archiveTarget.value = null
    sessions.value = sessions.value.filter((item) => item.id !== target.id)
    if (folderState.edit.value?.id === target.id) folderState.closeEdit()
    if (session.value?.id === target.id) newConversation()
    archiveNotice.value = nt('archived')
    void workspace.load()
  } catch (caught) {
    if (controller.signal.aborted || isAborted(caught)) return
    archiveError.value = `${nt('archiveFailed')}${describeAgentError(caught)}`
    if (isConflict(caught)) void loadSessions() // running or changed elsewhere: show the real list
  } finally {
    if (archiveController === controller) { archiveController = null; archiving.value = false }
  }
}

/** Section change only: nothing is saved, discarded or reset (forms and selections live in the composables, not in the views). */
function openView(name: ViewName): void {
  if (settingsBusy.value && name !== 'settings' && name !== 'models-embedding') return
  if (name === 'settings' || name === 'models-embedding') settingsVisited.value = true
  view.value = name
  sideOpen.value = false
  if (name === 'methods') void methodsManager.ensureCatalog()
  // The document-library view is read once when one of its tabs is first opened by the user (GET only, never a provider call).
  if ((name === 'documents' || name === 'embedding' || name === 'models-embedding') && !kb.view.value && !kb.loading.value) void kb.load()
}

/** From a management view: back to the chat with the business-scope tab open (the explicit "bind" action). */
function bindScopeFromView(): void {
  openView('chat')
  openTool('scope')
}

/** From a compact chat selector: the matching management view. */
function manageFamily(family: 'memory' | 'skill'): void {
  openView(family === 'memory' ? 'memory' : 'skills')
}

/** Status strip of the chat: ordinary chat (no business tools) versus a bound business scope; the action opens the scope tab. */
function openScopeTab(): void {
  openTool('scope')
}

/** Composer "高级" entry (auxiliary manual context). Presentation only; it never selects or sends anything. */
const moreOpen = ref(false)
const historyTools = ref(false)
const scopeSearch = ref('')
const composerPopover = ref<'knowledge' | 'skills' | null>(null)
function toggleComposerPopover(name: 'knowledge' | 'skills'): void {
  moreOpen.value = false
  composerPopover.value = composerPopover.value === name ? null : name
}
function resizeComposer(): void {
  const area = inputRef.value
  if (!area) return
  area.style.height = 'auto'
  area.style.height = `${Math.min(170, Math.max(48, area.scrollHeight))}px`
}
watch(input, () => { void nextTick(resizeComposer) })
/** Honest count of context attached to the NEXT message (selected research / knowledge / library / method, bound scope). */
const contextCount = computed(() =>
  research.selectedIds.value.length + knowledge.selected.value.length + librarySelectedCount.value + (analysis.selected.value ? 1 : 0) + (boundScope.value ? 1 : 0),
)
/** Selections that a persistent master switch will keep OFF the next message (they stay selected, never silently sent). */
const knowledgeHeld = computed(() => prefs.value?.knowledgeEnabled === false && (knowledge.selected.value.length + memories.selected.value.length) > 0)
const skillsHeld = computed(() => prefs.value?.skillsEnabled === false && (skills.selected.value.length > 0 || runtime.value.mode === 'manual'))
/** The send-key hint lives in a tooltip + screen-reader text on a compact ⏎ marker (one source string). */
const keyHintText = computed(() => t('agent.chat.keyHint'))

function onEscape(): void {
  if (composerPopover.value) composerPopover.value = null
  else if (moreOpen.value) moreOpen.value = false
  else if (rerunTargetId.value) rerunTargetId.value = null
  else if (archiveTarget.value) archiveTarget.value = null
  else if (analysis.open.value) analysis.close()
  else if (sideOverlay.value) sideOverlay.value = false
  else sideOpen.value = false
}

/** Empty-state suggestions: clicking one only FILLS the composer. It never sends, binds a scope or changes the conversation. */
const starters = computed<MessageKey[]>(() =>
  boundScope.value ? ['agent.starter.bound1', 'agent.starter.bound2', 'agent.starter.bound3'] : ['agent.starter.plain1', 'agent.starter.plain2'],
)
const composerLocked = computed(() => sending.value || stopping.value || remoteRunning.value || research.attaching.value || usable.value.length === 0)

function useStarter(key: MessageKey): void {
  if (composerLocked.value) return
  input.value = t(key)
  void nextTick(() => inputRef.value?.focus())
}

// ---------------------------------------------------------------- M3.1: pending scope proposal from a link (UNTRUSTED)
// A link such as /agent?acct&mkt&asin&end&cur is only ever PARSED into a proposal. Reading it creates no conversation, binds
// no scope, reads no business options, sends no prompt and touches no existing conversation. Only the user's explicit clicks
// below do anything: "check" loads the real shop options, "bind" starts a FRESH draft with the exactly matching scope.
const route = useRoute()
const router = useRouter()
// Standalone settings links select only an existing presentation section; no permission, model or business scope is changed.
function openLinkedView(): void {
  const linked = route.query.agentView
  if (linked==='chat' || linked==='packages' || linked==='documents' || linked==='roles' || linked==='mcp') openView(linked)
}
watch(() => route.query.agentView, openLinkedView)
function returnWorkbench(): void {
  if (planWorkbenchReturn(router.options.history.state?.back).kind === 'back') router.back()
  else void router.push(WORKBENCH_PATH)
}
function chooseMethod(event: Event): void {
  const id = (event.target as HTMLSelectElement).value
  analysis.choose(id || null)
}
function chooseRole(event: Event): void {
  const id = (event.target as HTMLSelectElement).value
  roles.pick(roles.items.value?.find(item => item.id === id && item.status === 'active') ?? null)
}
const highlightedEvidence = ref<string | null>(null)
/** The saved-evidence list in the inspector is user-collapsible; its state is owned here so a reference click can always reopen it. */
const evidenceListOpen = ref(true)
function onEvidenceListToggle(event: Event): void {
  evidenceListOpen.value = (event.target as HTMLDetailsElement).open
}
/**
 * A reference (#id) in a reply / the reply strip. Only an id that exactly matches one of THIS conversation's saved evidence
 * references does anything: it opens the inspector's evidence tab, re-expands the (possibly collapsed) list, reads the SAVED copy
 * of that one item through the same-session endpoint when it is not open yet (no business refetch, no model call), and highlights
 * the card. Unknown ids do nothing; an open card (including a failed one) is left as it is.
 */
async function openEvidence(id: string): Promise<void> {
  const item = evidenceItems.value.find(reference => reference.id === id)
  if (!item) return
  openTool('context')
  evidenceListOpen.value = true
  if (!evidenceOpen[id]) void toggleEvidence(item)
  highlightedEvidence.value = null
  await nextTick()
  highlightedEvidence.value = id
  if (typeof document !== 'undefined') document.getElementById(`agent-evidence-${id}`)?.scrollIntoView({ block: 'nearest' })
}
const proposal = shallowRef<CandidateParse>({ status: 'none' })
type ProposalState = 'idle' | 'checking' | 'checked' | 'failed'
const proposalState = ref<ProposalState>('idle')
/** The options that the CHECK itself loaded; a proposal is never judged against older or unrelated options. */
const proposalOptions = shallowRef<BusinessOptions | null>(null)
/** Bumped whenever the proposal changes, is dismissed or accepted, or the page unmounts: older async answers are discarded. */
let proposalToken = 0

const proposalCandidate = computed(() => (proposal.value.status === 'ok' ? proposal.value.candidate : null))
const proposalInvalid = computed(() => (proposal.value.status === 'invalid' ? proposal.value.reason : null))
const proposalCheck = computed(() => {
  const candidate = proposalCandidate.value
  return candidate !== null && proposalState.value === 'checked' ? checkCandidate(candidate, proposalOptions.value) : null
})
const canBindProposalScope = computed(() => (proposalCheck.value?.scope ?? null) !== null)
/** Binding replaces the current view by a fresh draft, so it is refused while anything is running or loading. */
const proposalBusy = computed(() => busy.value || sessionLoading.value)
const canBindProposal = computed(() => canBindProposalScope.value && !proposalBusy.value)

function resetProposal(): void {
  proposalToken += 1
  proposal.value = { status: 'none' }
  proposalState.value = 'idle'
  proposalOptions.value = null
}

/** Pure parse of the current URL; no request of any kind. */
function applyRouteCandidate(): void {
  proposalToken += 1
  proposalState.value = 'idle'
  proposalOptions.value = null
  proposal.value = parseAgentCandidate(route.query)
}

watch(
  () => (route.name === 'agent-chat' ? JSON.stringify(route.query) : null),
  (key) => {
    if (key !== null) applyRouteCandidate()
  },
  { immediate: true },
)

/** Explicit click: loads the REAL shop options (the same loader as the manual scope panel) and then judges the proposal. */
async function checkProposal(): Promise<void> {
  if (proposalCandidate.value === null || proposalState.value === 'checking') return
  const token = proposalToken
  proposalState.value = 'checking'
  proposalOptions.value = null
  const result = await loadScopeOptions()
  if (token !== proposalToken) return // dismissed, replaced by another link, accepted or unmounted meanwhile
  proposalOptions.value = result
  proposalState.value = result !== null ? 'checked' : scopeOptionsError.value !== '' ? 'failed' : 'idle'
}

/** Explicit click: only an exactly verified scope, only into a brand-new draft, never an existing conversation. */
function acceptProposal(): void {
  const scope = proposalCheck.value?.scope ?? null
  if (scope === null || !canBindProposal.value) return
  newConversation() // fresh draft: aborts nothing (guarded by proposalBusy) and leaves every saved conversation untouched
  draftScope.value = scope // sent with the first message; the backend validates the scope again on create
  panel.value = null
  sideOpen.value = false
  dismissProposal()
}

function dismissProposal(): void {
  resetProposal()
  void router.replace({ name: 'agent-chat' }) // drop the untrusted query so a reload does not propose it again
}

// Sign-out (top bar) first stops a running reply with the existing stop request instead of orphaning the paid run.
let releaseRunningWork: (() => void) | null = null
onMounted(() => {
  releaseRunningWork = registerRunningWork({ isRunning: () => sending.value || streaming.value, stop })
})

onMounted(async () => {
  void folderState.load()
  void workspace.load() // GET /workspace: counts, metrics and the two persistent switches (read-only, no provider call)
  watchNarrow()
  await Promise.all([loadSettings(), loadSessions()])
  const first = sessions.value[0]
  if (first && session.value === null && !sending.value) await openSession(first.id)
  if (session.value === null) presetPick()
  openLinkedView()
})

onBeforeUnmount(() => {
  releaseRunningWork?.()
  proposalToken += 1
  abortRun()
  resetAttachments()
  optionsController?.abort()
  resetContext()
  memories.dispose()
  skills.dispose()
  roles.dispose()
  analysis.dispose()
  authoring.dispose()
  methodAuthoring.dispose()
  methodsManager.dispose()
  folderState.dispose()
  workspace.dispose()
  kb.dispose()
  archiveController?.abort()
  releaseNarrow?.()
  settingsController?.abort()
  listController?.abort()
  readController?.abort()
  stopController?.abort()
  applyController?.abort()
})
</script>

<template>
  <!-- Approved HTML transplant. Business state/events above are the only data source. -->
  <div class="ap" data-agent="chat-workspace" @keydown.esc="onEscape">
    <a class="skip-link" :href="managing ? '#agent-manage' : '#agent-main'">{{ t('shell.skipToContent') }}</a>
    <div class="app" :class="{ 'nav-mini': railMode, 'asset-view': managing, 'side-off': sideOff, 'side-overlay': sideOverlay, 'nav-open': sideOpen }">
      <aside id="agent-sessions" class="nav" :aria-label="t('agent.workspace.rail')">
        <div class="nav-head">
          <span class="brand-mark" aria-hidden="true"><AgentNextIcon name="logo" /></span>
          <span class="brand-txt"><b>{{ nt('brand') }}</b><span>{{ nt('version') }}</span></span>
          <button type="button" class="icon-btn nav-collapse" data-agent="collapse-sessions" aria-controls="agent-sessions" :aria-expanded="!railMode" :title="railMode ? nt('expandNav') : nt('collapseNav')" :aria-label="railMode ? nt('expandNav') : nt('collapseNav')" @click="toggleRail"><AgentNextIcon name="sidebar" /></button>
          <button type="button" class="icon-btn nav-close" :aria-label="nt('closeNav')" @click="sideOpen=false"><AgentNextIcon name="x" /></button>
        </div>
        <button type="button" class="new-conv" data-agent="new-conversation" :title="nt('newChat')" :disabled="(sending && session===null) || managementMutating" @click="onNewConversation"><AgentNextIcon name="plus" /><span class="lbl">{{ nt('newChat') }}</span></button>
        <div class="nav-scroll">
          <div class="nav-section">
            <button type="button" class="ws-toggle" data-agent="workspace-toggle" aria-controls="agent-ws-list" :aria-expanded="!wsCollapsed" @click="wsCollapsed=!wsCollapsed"><span class="ws-title">{{ nt('workspace') }}</span><span class="ws-en">{{ nt('workspaceEn') }}</span><AgentNextIcon name="chev" class="chev" /></button>
            <nav id="agent-ws-list" class="ws-list" data-agent="section-nav" :aria-label="t('agent.nav.sections')" :hidden="wsCollapsed && !railMode">
              <template v-for="group in navGroups" :key="group.key">
                <button v-for="item in group.items" :key="item.name" type="button" class="nav-item" :class="{active:hub===item.hub}" :data-agent="`nav-${item.hub}`" :aria-current="hub===item.hub ? 'page' : undefined" :title="item.label" @click="openView(item.name)"><AgentNextIcon :name="item.icon" /><span class="lbl">{{ item.label }}</span><span class="cnt" :title="item.hint">{{ item.count }}</span></button>
              </template>
            </nav>
            <!-- Workflow Library is its own standalone route; blocked while a chat send is in flight so leaving never drops a running turn. -->
            <button type="button" class="nav-item" data-agent="nav-workflows" title="工作流库" :disabled="sending || managementMutating" @click="router.push({ name: 'agent-workflows' })"><AgentNextIcon name="branch" /><span class="lbl">工作流库</span></button>
          </div>
          <section class="nav-section recent-sec" :aria-label="t('agent.chat.history')">
            <div class="nav-label recent-tools"><span>{{ nt('recent') }}</span><span class="spacer"/><button type="button" class="icon-btn" :aria-label="t('agent.workspace.search')" :aria-expanded="historyTools" @click="historyTools=!historyTools"><AgentNextIcon name="search" class="sm" /></button><button type="button" class="icon-btn" data-agent="folder-create" :aria-label="t('agent.folders.new')" :title="t('agent.folders.new')" :disabled="folderState.busy.value" @click="folderState.openCreate()"><AgentNextIcon name="folder" class="sm" /></button></div>
            <div v-show="historyTools" class="history-filters" data-agent="folder-bar">
              <label class="search"><AgentNextIcon name="search"/><input v-model="historySearch" type="search" :placeholder="t('agent.workspace.search')" :aria-label="t('agent.workspace.search')" /></label>
              <select v-model="onlyMethodSessions" class="select" :aria-label="t('agent.workspace.filterAll')"><option :value="false">{{ t('agent.workspace.filterAll') }}</option><option :value="true">{{ t('agent.workspace.filterMethods') }}</option></select>
              <select v-model="folderState.filter.value" class="select" data-agent="folder-filter" :aria-label="t('agent.folders.filter')"><option :value="FILTER_ALL">{{ t('agent.folders.all') }}</option><option :value="FILTER_UNFILED">{{ t('agent.folders.unfiled') }}</option><option v-for="folder in folderState.folders.value" :key="folder.id" :value="folder.id">{{ folder.name }}</option></select>
            </div>
            <p v-if="sessionsError" class="error-text" role="alert">{{ sessionsError }} <button type="button" class="link-btn" :disabled="sessionsLoading" @click="loadSessions">{{ t('agent.action.retry') }}</button></p>
            <p v-else-if="sessionsLoading && !sessions.length" class="fine" role="status">{{ t('agent.action.loading') }}</p>
            <p v-else-if="!sessions.length" class="fine">{{ t('agent.chat.historyEmpty') }}</p>
            <p v-if="folderState.error.value" class="error-text" role="alert">{{ folderState.error.value }} <button type="button" class="link-btn" :disabled="folderState.loading.value" @click="folderState.load()">{{ t('agent.action.retry') }}</button></p>
            <div class="recent-list" data-agent="session-list">
              <div v-if="session===null" class="recent-item active" aria-current="true"><b>{{ t('agent.chat.draftTitle') }}</b><span v-if="draftFolderName" data-agent="draft-folder">{{ t('agent.folders.inFolder',{name:draftFolderName}) }}</span></div>
              <template v-for="group in railSections" :key="group.key">
                <div v-if="group.folder" class="folder-row" data-agent="folder-head">
                  <button type="button" class="link-btn" data-agent="folder-toggle" :aria-expanded="!folderState.collapsed[group.folder.id]" @click="folderState.toggle(group.folder.id)"><AgentNextIcon :name="folderState.collapsed[group.folder.id] ? 'right' : 'chev'" class="sm"/><span>{{ group.label }}</span><span class="cnt">{{ group.items.length }}</span></button>
                  <button type="button" class="icon-btn" data-agent="folder-new-chat" :aria-label="t('agent.folders.newChatIn',{name:group.label})" :disabled="(sending && session===null) || managementMutating" @click="onNewInFolder(group.folder.id)"><AgentNextIcon name="plus" class="sm"/></button>
                  <button type="button" class="icon-btn" data-agent="folder-rename" :aria-label="t('agent.folders.rename',{name:group.label})" :disabled="folderState.busy.value" @click="folderState.openRename(group.folder)"><AgentNextIcon name="edit" class="sm"/></button>
                </div>
                <template v-if="!group.folder || !folderState.collapsed[group.folder.id]">
                  <div v-for="item in group.items" :key="item.id" class="recent-row" :data-section="group.key">
                    <button type="button" class="recent-item" :class="{active:session?.id===item.id && !managing}" :disabled="managementMutating" :aria-current="session?.id===item.id && !managing ? 'true' : undefined" :title="`${item.title || t('agent.chat.untitled')} · ${formatTime(item.updatedAt)}`" @click="onOpenSession(item.id)"><b>{{ item.title || t('agent.chat.untitled') }}</b><span><i v-if="item.state==='running'" class="run-dot"/><time :datetime="item.updatedAt">{{ formatTime(item.updatedAt) }}</time><template v-if="item.lastError && item.state!=='running'"> · {{ t('agent.chat.failedTag') }}</template><template v-if="item.businessScope"> · {{ t('agent.scope.historyTag') }}</template></span><span v-if="item.lastAnalysisMethod">{{ t('agent.workspace.lastMethod',{title:item.lastAnalysisMethod.title,version:item.lastAnalysisMethod.version}) }}</span></button>
                    <button type="button" class="icon-btn recent-edit" data-agent="session-edit" :aria-label="t('agent.folders.editSession',{title:item.title || t('agent.chat.untitled')})" :disabled="item.state==='running' || folderState.busy.value" @click="folderState.openEdit(item)"><AgentNextIcon name="more"/></button>
                  </div>
                  <p v-if="group.folder && !group.items.length" class="fine" data-agent="folder-empty">{{ t('agent.folders.empty') }}</p>
                </template>
              </template>
            </div>
          </section>
        </div>
        <div class="nav-foot">
          <button type="button" class="nav-item" :class="{active:hub==='models'}" data-agent="side-settings" :aria-current="hub==='models' ? 'page' : undefined" :title="nt('models')" @click="openView('settings')"><AgentNextIcon name="model"/><span class="lbl">{{ nt('models') }}</span><span class="cnt" :title="nt('countHintModels')">{{ counts.models }}</span></button>
          <details class="top-menu account-menu"><summary class="nav-item" aria-label="账户与工作台" title="账户与工作台"><AgentNextIcon name="user"/><span class="lbl">账户与工作台</span><AgentNextIcon name="chev" class="sm"/></summary><div class="top-menu-body"><button type="button" class="btn ghost sm" data-agent="back-workbench" @click="returnWorkbench"><AgentNextIcon name="left"/>{{ nt('backToErp') }}</button><SessionControl variant="agent"/><p class="fine">{{ t('agent.scope.isolation') }}</p></div></details>
        </div>
      </aside>
      <button v-if="sideOpen || (sideOverlay && !managing)" type="button" class="scrim" tabindex="-1" :aria-label="t('agent.shell.closeSessions')" @click="sideOpen=false;sideOverlay=false"/>
      <main class="main">
        <section v-show="!managing" id="agent-main" class="view" tabindex="-1" aria-label="对话">
          <header class="topbar" data-agent="topbar">
            <button type="button" class="icon-btn only-narrow" data-agent="toggle-sessions" aria-controls="agent-sessions" :aria-expanded="sideOpen" :aria-label="nt('openNav')" @click="sideOpen=!sideOpen"><AgentNextIcon name="menu"/></button>
            <div class="tb-title"><h1 data-agent="conversation-title" :title="headerTitle">{{ headerTitle }}</h1><span class="tb-sub" data-agent="conversation-sub">{{ headerSub }}</span></div>
            <div class="tb-actions">
              <button type="button" class="btn sm data-permission" :class="{primary:workspaceEnabled}" data-agent="data-permission" :aria-pressed="workspaceEnabled" :aria-busy="scopeApplying" aria-describedby="agent-data-permission-hint" :title="dataPermissionHint" :disabled="dataPermissionDisabled" @click="enableWorkspace"><AgentNextIcon name="db"/><span>{{ t('agent.workbench.permission') }}</span><span v-if="workspaceEnabled" class="pill">{{ t('agent.workbench.permissionEnabled') }}</span><span v-else-if="scopeApplying">{{ t('agent.workbench.permissionEnabling') }}</span></button>
              <span id="agent-data-permission-hint" class="sr-only">{{ dataPermissionHint }}</span>
              <button type="button" class="btn ghost sm" data-agent="rename-conversation" :disabled="!session || session.state==='running' || folderState.busy.value" :aria-label="nt('rename')" :title="nt('rename')" @click="renameCurrent"><AgentNextIcon name="edit"/><span class="hide-sm">{{ nt('rename') }}</span></button>
              <button type="button" class="btn ghost sm" data-agent="archive-conversation" :disabled="!session || archiving" :aria-label="nt('archive')" :title="nt('archive')" @click="askArchiveCurrent"><AgentNextIcon name="trash"/><span class="hide-sm">{{ nt('archive') }}</span></button>
              <button type="button" class="btn sm" data-agent="header-evidence" :aria-pressed="panel==='context' && inspectorShown" @click="openTool('context')"><AgentNextIcon name="evidence"/><span class="hide-sm">{{ nt('evidenceBtn') }}</span><span class="pill">{{ evidenceItems.length+focusSources.length }}</span></button>
              <button type="button" class="icon-btn" data-agent="toggle-tools" :aria-pressed="inspectorShown" aria-controls="agent-inspector" :title="inspectorShown ? nt('sideToggleClose') : nt('sideToggleOpen')" :aria-label="inspectorShown ? nt('sideToggleClose') : nt('sideToggleOpen')" @click="toggleInspector"><AgentNextIcon name="panel"/></button>
            </div>
          </header>
          <div ref="transcript" class="thread-scroll" data-agent="transcript" role="log" aria-live="polite" :aria-busy="sending" :aria-label="t('agent.chat.transcript')" tabindex="0">
            <div :key="session?.id ?? 'draft'" class="thread" data-agent="thread">
              <section v-if="proposal.status!=='none'" class="banner" data-agent="scope-proposal" :aria-label="t('agent.candidate.title')"><AgentNextIcon name="info"/><div class="stack">
                <template v-if="proposalInvalid!==null"><b role="alert">{{ t('agent.candidate.invalid') }}</b><p class="fine">{{ t(candidateReasonKey(proposalInvalid)) }}</p><button type="button" class="btn sm" data-agent="proposal-dismiss" @click="dismissProposal">{{ t('agent.candidate.decline') }}</button></template>
                <template v-else-if="proposalCandidate!==null"><b>{{ t('agent.candidate.title') }}</b><p data-agent="proposal-summary">{{ describeScope(proposalCandidate,null) }}</p><p class="fine">{{ t('agent.candidate.untrusted') }}</p>
                  <template v-if="proposalCheck!==null"><template v-if="proposalCheck.scope!==null"><p role="status">{{ t('agent.candidate.checked',{date:proposalOptions?.businessDate ?? '—',shop:proposalCheck.shopLabel ?? '—'}) }}</p><p class="fine">{{ t('agent.candidate.acceptHint') }}</p></template><template v-else><p class="error-text" role="alert">{{ t('agent.candidate.rejected') }}</p><ul><li v-for="(issue,index) in proposalCheck.issues" :key="index">{{ t(issue.key,issue.params) }}</li></ul></template></template>
                  <p v-else-if="proposalState==='failed'" class="error-text" role="alert">{{ t('agent.candidate.checkFailed') }} {{ scopeOptionsError }}</p><p v-if="canBindProposalScope && proposalBusy" class="fine">{{ t('agent.candidate.busy') }}</p>
                  <div class="actions"><button v-if="canBindProposalScope" type="button" class="btn primary sm" data-agent="proposal-accept" :disabled="!canBindProposal" @click="acceptProposal">{{ t('agent.candidate.accept') }}</button><button type="button" class="btn sm" data-agent="proposal-check" :disabled="proposalState==='checking'" @click="checkProposal">{{ proposalState==='checking' ? t('agent.candidate.checking') : proposalState==='checked' ? t('agent.candidate.recheck') : t('agent.candidate.check') }}</button><button type="button" class="btn sm" data-agent="proposal-dismiss" @click="dismissProposal">{{ t('agent.candidate.decline') }}</button></div>
                </template>
              </div></section>
              <div v-if="settingsError && !settings" class="empty" role="alert"><b>{{ t('agent.chat.unavailable') }}</b><p>{{ settingsError }}</p><div class="actions"><button type="button" class="btn sm" data-agent="settings-retry" :disabled="settingsLoading" @click="loadSettings">{{ t('agent.action.retry') }}</button><button type="button" class="btn sm" data-agent="notice-settings" @click="openView('settings')">{{ t('agent.chat.toSettings') }}</button></div></div>
              <p v-else-if="settingsLoading && !settings" class="empty" role="status">{{ t('agent.action.loading') }}</p>
              <template v-if="settings">
                <div v-if="archiveTarget" class="banner" role="alertdialog" data-agent="archive-confirm" :aria-label="nt('confirmTitle')"><div class="stack"><span>{{ nt('archiveConfirm',{title:archiveTarget.title || t('agent.chat.untitled')}) }}</span><div class="actions"><button type="button" class="btn danger sm" data-agent="archive-confirm-ok" :disabled="archiving" @click="confirmArchive">{{ archiving ? nt('loading') : nt('archive') }}</button><button type="button" class="btn sm" @click="archiveTarget=null">{{ nt('confirmCancel') }}</button></div></div></div>
                <p v-if="archiveError" class="err-box" role="alert">{{ archiveError }}</p><p v-if="archiveNotice" class="banner info" role="status">{{ archiveNotice }}</p>
                <div v-if="!usable.length" class="banner" role="status"><div><b>{{ t('agent.chat.noModel') }}</b><p>{{ t('agent.chat.noModelDetail') }}</p><button type="button" class="link-btn" data-agent="notice-settings" @click="openView('settings')">{{ t('agent.chat.toSettings') }}</button></div></div>
                <div v-if="session && sessionUnavailable" class="banner" role="status"><div><b>{{ t('agent.chat.sessionUnavailable') }}</b><p>{{ t(selectionIssueKey(selectionIssue(channels,session.selection)!)) }}</p><button type="button" class="link-btn" data-agent="notice-settings" @click="openView('settings')">{{ t('agent.chat.toSettings') }}</button></div></div>
                <div v-if="historyImages" class="banner" :class="{info:!imageHistoryBlocked}" role="status"><div><b>{{ t('agent.chat.image.historyTitle') }}</b><p>{{ t('agent.chat.image.historyDetail') }}</p></div></div>
                <div v-if="remoteRunning" class="banner" role="status"><div><b>{{ t('agent.chat.runningElsewhere') }}</b><p>{{ t('agent.chat.runningElsewhereDetail') }}</p><div class="actions"><button type="button" class="btn sm" :disabled="stopping" @click="stop">{{ stopping ? t('agent.chat.stopping') : t('agent.chat.stop') }}</button><button type="button" class="btn sm" @click="refreshSession">{{ t('agent.action.reload') }}</button></div></div></div>
                <p v-if="sessionError" class="err-box" role="alert">{{ sessionError }}</p><p v-if="runError" class="err-box" role="alert">{{ runError }}</p><p v-if="compactionIssue" class="banner" role="status">{{ t('agent.compaction.failed') }} · {{ t('agent.compaction.failedDetail',{message:compactionIssue.message ?? ''}) }}</p><p v-if="lastError" class="err-box" role="alert">{{ t('agent.chat.lastError') }} · {{ codeMessage(lastError.code,lastError.message) }}</p>
                <p v-if="unknownSubmission&&unknownSubmission.sid===session?.id" class="banner">上次提交结果待核对，暂不重复发送。<button type="button" class="btn sm" :disabled="sending" @click="reconcileSubmission">核对上次提交（不重跑）</button></p>
                <p v-if="scopeError" class="err-box" role="alert" data-agent="data-permission-error">{{ scopeError }}</p>
                <p v-if="sessionLoading" class="empty">{{ t('agent.action.loading') }}</p>
                <div v-else-if="!messages.length && !streaming" class="empty-conv" data-agent="empty-state">
                  <div><h2>{{ t('agent.shell.emptyTitle') }}</h2><p>{{ nt('emptyLead') }}</p><p v-if="session || boundScope" class="fine">{{ session ? t('agent.chat.emptySession') : t('agent.shell.emptyBodyBound') }}</p></div>
                  <div class="ready-strip" data-agent="ready-strip"><span class="tag">{{ modelChipText }}</span><span class="tag" :class="{accent:prefs?.skillsEnabled}">{{ prefs ? (prefs.skillsEnabled ? nt('readySkillsOn',{v:counts.skills}) : nt('readySkillsOff')) : nt('readyUnknown') }}</span><span class="tag" :class="{accent:prefs?.knowledgeEnabled}">{{ prefs ? (prefs.knowledgeEnabled ? nt('readyKbOn',{v:counts.knowledge}) : nt('readyKbOff')) : nt('readyUnknown') }}</span></div>
                  <div class="starters" data-agent="starters" role="group" :aria-label="t('agent.starter.title')"><button v-for="key in starters" :key="key" type="button" class="starter" :disabled="composerLocked" @click="useStarter(key)"><b>{{ t(key) }}</b></button></div><p class="fine">{{ t('agent.starter.title') }} · {{ nt('bindHint') }}</p>
                </div>
                <article v-for="(message,messageIndex) in messages" :id="`agent-msg-${message.id}`" :key="message.id" class="msg" :class="message.role==='user' ? 'user' : 'ai'">
                  <template v-if="message.role==='user'">
                    <div class="body">
                    <div class="msg-meta"><b>{{ nt('you') }}</b><time :datetime="message.timestamp">{{ formatTime(message.timestamp) }}</time><span v-if="message.rerunOf" class="tag">{{ nt('rerunOf') }}</span><label v-if="capturing" class="msg-pick" data-agent="capture-pick"><input type="checkbox" :checked="captureIds.includes(message.id)" :aria-label="`选择这条消息用于沉淀`" @change="toggleCaptureId(message.id)"/>选择</label></div>
                    <div class="bubble">
                      <div v-if="message.images?.length" class="message-images"><template v-for="(image,imageIndex) in message.images" :key="imageIndex"><img v-if="imageSrc(image)" :src="imageSrc(image)!" :alt="image.name" loading="lazy" decoding="async"/><span v-else class="fine">{{ t('agent.chat.image.unavailable') }}: {{ image.name }}</span></template></div>
                      <p v-if="message.text" class="message-text">{{ message.text }}</p>
                    </div>
                      <details v-if="message.researchIds?.length" class="advanced" data-agent="research-history"><summary>{{ t('agent.research.sent') }}</summary><ul><li v-for="id in message.researchIds" :key="id">{{ researchLabel(id,research.refs.value) }}</li></ul></details>
                      <AgentKnowledgeSnapshots :entries="message.knowledge ?? []"/><AgentLibrarySnapshots kind="memory" :entries="message.memories ?? []"/><AgentLibrarySnapshots kind="skill" :entries="message.skills ?? []"/>
                      <details v-if="message.roleProfile" class="advanced"><summary>{{ t('agent.author.roleSnapshot') }} · {{ libraryLabel(message.roleProfile) }}</summary><pre class="raw-text">{{ message.roleProfile.content }}</pre></details>
                      <p v-if="message.analysisMethod" class="fine" data-agent="analysis-method">{{ t('agent.analysis.sentWith',{title:message.analysisMethod.title}) }}</p>
                    <div class="msg-actions"><AgentCopyButton v-if="message.text" :text="message.text"/><button type="button" class="act" data-agent="rerun-user" :disabled="!rerunReady" :title="rerunReady ? nt('rerunHint') : nt('rerunBlocked')" @click="askRerun(messageIndex)"><AgentNextIcon name="refresh" class="sm"/>{{ nt('rerun') }}</button><button v-if="session && !capturing" type="button" class="act" data-agent="capture-start" title="把所选消息保存为 Skill / 卡片 / 长期记忆草稿" @click="startCapture(message.id)"><AgentNextIcon name="layers" class="sm"/>沉淀</button></div>
                    </div>
                  </template>
                  <template v-else>
                    <div class="ai-av" aria-hidden="true"><AgentNextIcon name="logo"/></div>
                    <div class="ai-body">
                      <div class="msg-meta"><b>{{ nt('assistant') }}</b><span v-if="message.execution" class="tag">{{ message.execution.model.modelId }} · {{ nt('thinkingLevel') }} {{ message.execution.model.thinkingLevel }}</span><time :datetime="message.timestamp">{{ formatTime(message.timestamp) }}</time><span v-if="message.execution">{{ nt('elapsed',{v:formatElapsed(message.execution.elapsedMs)}) }}</span><span v-if="message.execution && message.execution.status!=='completed'" class="tag" :class="executionTone(message.execution.status)">{{ executionStatusText(message.execution.status) }}</span><label v-if="capturing" class="msg-pick" data-agent="capture-pick"><input type="checkbox" :checked="captureIds.includes(message.id)" :aria-label="`选择这条回复用于沉淀`" @change="toggleCaptureId(message.id)"/>选择</label></div>
                      <AgentExecRecord :execution="message.execution ?? null" @source="openDocSource"/>
                      <details v-if="message.thinking" class="exec"><summary><b>{{ nt('thinkingReturned') }}</b><AgentNextIcon name="chev" class="chev sm"/></summary><div class="exec-body"><p class="preserve-text">{{ message.thinking }}</p></div></details>
                      <div v-if="message.images?.length" class="message-images"><template v-for="(image,imageIndex) in message.images" :key="imageIndex"><img v-if="imageSrc(image)" :src="imageSrc(image)!" :alt="image.name" loading="lazy" decoding="async"/><span v-else class="fine">{{ t('agent.chat.image.unavailable') }}: {{ image.name }}</span></template></div>
                      <AgentEvidenceStrip :evidence="replyEvidence(message,evidenceItems)" @open="openEvidence"/>
                      <details v-if="replyPresentation(message.text,replyEvidence(message,evidenceItems)).technical" class="advanced"><summary>{{ t('agent.workspace.originalMeta') }}</summary><p class="raw-text">{{ replyPresentation(message.text,replyEvidence(message,evidenceItems)).technical }}</p></details>
                      <AgentMarkdown v-if="message.text" :source="replyPresentation(message.text,replyEvidence(message,evidenceItems)).body" :evidence-ids="evidenceItems.map(item=>item.id)" @open-evidence="openEvidence"/>
                      <div v-if="message.adviceIssue" class="banner" data-agent="advice-issue" role="status"><div><b>{{ t('agent.advice.issue') }}</b><p>{{ message.adviceIssue.message }}</p><code>{{ message.adviceIssue.code }}</code></div></div>
                      <AgentAdviceCards v-if="(message.advice?.length ?? 0)>0" :advice="message.advice!" :evidence="evidenceItems" :evidence-open="evidenceOpen" :scope-options="scopeOptions" :session-id="session?.id" :task-id="message.resultRef?.taskId" :locked="busy" @follow-up="input=input ? input+'\n\n'+$event : $event" @toggle-evidence="toggleEvidence"/>
                      <div v-if="message.execution?.knowledgeSources.length" class="cites" data-agent="reply-sources"><span class="lb">{{ nt('sourcesTitle') }}</span><button v-for="source in message.execution.knowledgeSources" :key="source.id" type="button" class="cite" :aria-label="nt('sourceOpen',{title:source.title})" @click="openDocSource(source.id)">{{ source.title }}<i>#{{ source.chunkIndex+1 }}</i></button></div>
                      <div class="msg-actions"><AgentCopyButton v-if="message.text" :text="message.text" :label="t('agent.md.copyReply')"/><button type="button" class="act" data-agent="rerun-reply" :disabled="!rerunReady || rerunTarget(messages,messageIndex)===null" :title="rerunReady ? nt('rerunHint') : nt('rerunBlocked')" @click="askRerun(messageIndex)"><AgentNextIcon name="refresh" class="sm"/>{{ nt('rerun') }}</button><AgentMessageFeedback v-if="session" :session-id="session.id" :message="message" :locked="busy || streaming || session.state==='running'" @saved="onFeedbackSaved" @conflict="refreshSession"/><button type="button" class="act" data-agent="focus-status" :aria-pressed="panel==='status' && inspectorShown && focusMessage?.id===message.id" @click="focusReply(message.id)"><AgentNextIcon name="panel" class="sm"/>{{ nt('statusFocus') }}</button><button v-if="session && !capturing" type="button" class="act" data-agent="capture-start" title="把所选消息保存为 Skill / 卡片 / 长期记忆草稿" @click="startCapture(message.id)"><AgentNextIcon name="layers" class="sm"/>沉淀</button><button v-if="hasAnalysisView(message,messageIndex)" type="button" class="act" data-agent="analysis-open" :data-message-id="message.id" :aria-pressed="analysisActiveId===message.id" aria-controls="agent-analysis-view" @click="openAnalysis(message.id)">{{ t('agent.analysis.view') }}</button></div>
                    </div>
                  </template>
                </article>
                <article v-if="pendingUser!==null" class="msg user"><div class="msg-meta"><b>{{ nt('you') }}</b></div><div class="bubble"><div v-if="pendingImages.length" class="message-images"><template v-for="item in pendingImages" :key="item.uid"><img v-if="imageSrc(item)" :src="imageSrc(item)!" :alt="item.name" decoding="async"/><span v-else class="fine">{{ t('agent.chat.image.unavailable') }}: {{ item.name }}</span></template></div><p v-if="pendingUser" class="message-text">{{ pendingUser }}</p><details v-if="research.pendingIds.value.length" class="advanced"><summary>{{ t('agent.research.sent') }}</summary><ul><li v-for="id in research.pendingIds.value" :key="id">{{ researchLabel(id,research.refs.value) }}</li></ul></details><AgentKnowledgeSnapshots :entries="knowledge.pendingEntries.value"/><AgentLibrarySnapshots kind="memory" :entries="memories.pendingEntries.value"/><AgentLibrarySnapshots kind="skill" :entries="skills.pendingEntries.value"/><p v-if="analysis.pendingMethod.value" class="fine" data-agent="analysis-method-pending">{{ t('agent.analysis.sentWith',{title:analysis.pendingMethod.value.title}) }}</p></div></article>
                <article v-if="streaming" class="msg ai" data-agent="live-reply"><div class="ai-av" aria-hidden="true"><AgentNextIcon name="logo"/></div><div class="ai-body">
                  <div class="msg-meta"><b>{{ t('agent.chat.assistant') }}</b><span class="tag accent">{{ nt('running') }}</span><time v-if="stream.startedAt">{{ formatTime(stream.startedAt) }}</time><span v-if="stream.tool" class="tag">{{ t('agent.chat.tool',{name:stream.tool}) }}</span></div>
                  <p v-if="liveCompaction" class="fine" role="status">{{ liveCompaction.phase==='start' ? t('agent.compaction.running') : liveCompaction.phase==='end' ? compactionDoneText(liveCompaction) : t('agent.compaction.failed') }}</p>
                  <div v-if="stream.retry" class="banner" data-agent="retry-progress" role="status"><div><b>{{ t('agent.retry.waiting',{attempt:stream.retry.attempt,max:stream.retry.maxRetries,seconds:Math.round(stream.retry.delayMs/1000)}) }}</b><span v-if="stream.retry.message"> {{ stream.retry.message }}</span></div></div>
                  <details v-if="stream.failedAttempts.length" class="exec" data-agent="failed-attempts"><summary><b>{{ t('agent.retry.partialTitle',{n:stream.failedAttempts.length}) }}</b><AgentNextIcon name="chev" class="chev sm"/></summary><div class="exec-body"><div v-for="(attempt,attemptIndex) in stream.failedAttempts" :key="attemptIndex"><small>{{ t('agent.retry.partialAttempt',{attempt:attempt.attempt}) }}</small><p v-if="attempt.thinking" class="preserve-text">{{ attempt.thinking }}</p><p v-if="attempt.text" class="preserve-text">{{ attempt.text }}</p></div></div></details>
                  <div v-if="stream.tools.length || (stream.retrieval?.length ?? 0) || (stream.resources?.length ?? 0)" data-agent="live-tools"><AgentExecRecord live :live-tools="stream.tools" :live-sources="stream.retrieval ?? []" :live-resources="stream.resources ?? []" @source="openDocSource"/></div>
                  <details v-if="stream.thinking" class="exec" data-agent="live-thinking"><summary><b>{{ stream.text ? t('agent.chat.thinking') : t('agent.chat.thinkingLive') }}</b><AgentNextIcon name="chev" class="chev sm"/></summary><div class="exec-body"><p class="preserve-text">{{ stream.thinking }}</p></div></details>
                  <AgentMarkdown v-if="stream.text" :source="stream.text" streaming/><p v-else-if="!stream.thinking && !stream.error && !stream.retry" class="match-line"><i class="run-dot"/>{{ t('agent.chat.waiting') }}</p><p v-if="adviceOrganizing" class="fine" data-agent="advice-organizing" role="status">{{ t('agent.advice.organizing') }}</p><p v-if="analysisOrganizing" class="fine" data-agent="analysis-organizing" role="status">{{ t('agent.analysis.organizing') }}</p><p v-if="stream.error" class="err-box">{{ codeMessage(stream.error.code,stream.error.message) }}</p>
                </div></article>
              </template>
            </div>
          </div>
          <div v-if="settings" class="composer-wrap">
            <div class="composer-in">
            <div v-if="running" class="composer-notice fine" data-agent="progress" role="status" aria-live="polite"><i class="run-dot"/> {{ stopping ? t('agent.chat.stopping') : t('agent.chat.streaming') }}<template v-if="stream.tool"> · {{ t('agent.chat.tool',{name:stream.tool}) }}</template><template v-if="liveCompaction?.phase==='start'"> · {{ t('agent.compaction.running') }}</template></div>
            <div v-if="rerunTargetId" class="composer-notice banner" role="alertdialog" data-agent="rerun-confirm" :aria-label="nt('confirmTitle')"><div class="stack"><span>{{ nt('rerunConfirm',{model:modelChipText,skills:switchText(prefs?.skillsEnabled),knowledge:switchText(prefs?.knowledgeEnabled)}) }}</span><div class="actions"><button type="button" class="btn primary sm" data-agent="rerun-confirm-ok" :disabled="!rerunReady" @click="confirmRerun">{{ nt('rerunGo') }}</button><button type="button" class="btn sm" @click="rerunTargetId=null">{{ nt('confirmCancel') }}</button></div></div></div>
            <AgentTaskContext v-if="session" :state="taskCtx" :scope-options="scopeOptions"/>
            <div v-if="capturing" class="capture-bar" data-agent="capture-bar" role="group" aria-label="沉淀所选消息"><b>沉淀所选消息</b><span>已选 {{ captureIds.length }} / {{ CAPTURE_MAX }} 条（在消息上勾选）</span><button type="button" class="btn xs" data-agent="capture-skill" :disabled="!captureIds.length || busy" @click="captureTarget='skill'">保存为 Skill</button><button type="button" class="btn xs" data-agent="capture-card" :disabled="!captureIds.length || busy" @click="captureTarget='card'">保存为卡片</button><button type="button" class="btn xs" data-agent="capture-memory" :disabled="!captureIds.length || busy" @click="captureTarget='memory'">保存为长期记忆</button><button type="button" class="link-btn" data-agent="capture-cancel" :disabled="captureBusy" @click="stopCapture">取消</button><span v-if="captureNotice" class="fine" role="status">{{ captureNotice }}</span></div>
            <p v-else-if="captureNotice" class="composer-notice fine" role="status" data-agent="capture-notice">{{ captureNotice }}</p>
            <AgentAnalysisSelector v-if="analysis.open.value" :state="analysis" :locked="analysisLocked"/>
            <form class="composer" data-agent="composer" @submit.prevent="send">
              <div class="attach-list">
                <span v-for="item in attachments" :key="item.uid" class="chip"><AgentNextIcon name="file" class="sm"/><span class="nm" :title="item.name">{{ item.name }}</span><button type="button" :disabled="attachLocked" :aria-label="t('agent.chat.image.removeNamed',{name:item.name})" @click="removeAttachment(item.uid)"><AgentNextIcon name="x" class="sm"/></button></span>
                <button v-if="research.selectedIds.value.length" type="button" class="chip" data-agent="research-selection" :title="research.selectedIds.value.map(id=>researchLabel(id,research.refs.value)).join('；')" @click="togglePanel('research')">{{ t('agent.research.title') }} {{ research.selectedIds.value.length }}/2</button>
                <button v-if="knowledge.selected.value.length" type="button" class="chip" :class="{held:knowledgeHeld}" data-agent="knowledge-selection" :title="knowledgeSelectionText" @click="togglePanel('knowledge')">{{ t('agent.knowledge.title') }} {{ knowledge.selected.value.length }}/5</button>
                <button v-if="librarySelectedCount" type="button" class="chip" :class="{held:knowledgeHeld || skillsHeld}" data-agent="library-selection" :title="librarySelectionText" @click="togglePanel('library')">{{ t('agent.shell.tabLibrary') }} {{ librarySelectedCount }}</button>
                <button v-if="analysis.selected.value" type="button" class="chip" data-agent="analysis-selection" :title="t('agent.analysis.nextMessage',{title:analysis.selected.value.title})" @click="analysis.toggle()">{{ t('agent.analysis.chip') }} {{ analysis.selected.value.title }}</button>
                <span v-if="knowledgeHeld || skillsHeld" class="attach-note" data-agent="switch-held" role="status">{{ nt('switchOffHint') }}</span>
              </div>
              <label for="agent-composer-input" class="sr-only">{{ t('agent.chat.placeholder') }}</label><textarea id="agent-composer-input" ref="inputRef" v-model="input" rows="1" :placeholder="t('agent.chat.placeholder')" :disabled="composerLocked" @keydown="onKey" @paste="onPaste" @input="resizeComposer"/>
              <div v-if="analysis.error.value || roles.error.value || readingCount || attachError || footHint || workspace.switchError.value" class="composer-notes"><p v-if="analysis.error.value || roles.error.value" class="error-text" role="alert">{{ analysis.error.value || roles.error.value }}</p><p v-if="readingCount" class="fine" role="status">{{ t('agent.chat.image.reading') }}</p><p v-if="attachError" class="error-text" role="alert">{{ attachError }}</p><p v-if="footHint" class="fine" role="status">{{ footHint }}</p><p v-if="workspace.switchError.value" class="error-text" role="alert" data-agent="switch-error">{{ workspace.switchError.value }}</p></div>
              <div class="comp-bar">
                <div class="comp-left">
                  <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden :disabled="!canAttach" @change="onFilePicked"/>
                  <button type="button" class="cbtn" data-agent="attach" :disabled="!canAttach" :title="imageHint" :aria-label="t('agent.chat.image.add')" @click="openPicker"><AgentNextIcon name="attach"/></button>
                  <span class="cgroup" data-agent="knowledge-pop"><button type="button" class="cbtn toggle" data-agent="switch-knowledge" :aria-pressed="prefs ? prefs.knowledgeEnabled : undefined" :disabled="!prefs || workspace.saving.value!==null" :title="prefs ? `${nt('switchKnowledge')}：${prefs.knowledgeEnabled ? nt('switchOn') : nt('switchOff')}` : nt('switchUnknown')" @click="workspace.toggle('knowledgeEnabled')"><AgentNextIcon name="kb"/><span>{{ nt('switchKnowledge') }}</span><span class="cn">{{ workspace.saving.value==='knowledgeEnabled' ? '…' : counts.knowledge }}</span></button><button type="button" class="cbtn caret" :aria-label="nt('hubKnowledge')" aria-haspopup="dialog" :aria-expanded="composerPopover==='knowledge'" @click="toggleComposerPopover('knowledge')"><AgentNextIcon name="chev"/></button></span>
                  <span class="cgroup" data-agent="skills-pop"><button type="button" class="cbtn toggle" data-agent="switch-skills" :aria-pressed="prefs ? prefs.skillsEnabled : undefined" :disabled="!prefs || workspace.saving.value!==null" :title="prefs ? `${nt('switchSkills')}：${prefs.skillsEnabled ? nt('switchOn') : nt('switchOff')}` : nt('switchUnknown')" @click="workspace.toggle('skillsEnabled')"><AgentNextIcon name="skill"/><span>{{ nt('switchSkills') }}</span><span class="cn">{{ workspace.saving.value==='skillsEnabled' ? '…' : counts.skills }}</span></button><button type="button" class="cbtn caret" :aria-label="nt('hubSkills')" aria-haspopup="dialog" :aria-expanded="composerPopover==='skills'" @click="toggleComposerPopover('skills')"><AgentNextIcon name="chev"/></button></span>
                  <button type="button" class="cbtn" data-agent="more-toggle" aria-controls="agent-composer-more" aria-haspopup="dialog" :aria-expanded="moreOpen" :title="nt('advancedHint')" @click="composerPopover=null;moreOpen=!moreOpen"><AgentNextIcon name="more"/><span class="sr-only">{{ nt('advanced') }}</span><span v-if="contextCount" class="cn">{{ contextCount }}</span></button>
                  <template v-if="session && selectionDirty"><button type="button" class="btn primary xs" data-agent="apply-selection-inline" :disabled="!canApply || applying" @click="applySelection">{{ applying ? t('agent.action.loading') : t('agent.chat.apply') }}</button><button type="button" class="btn xs" :disabled="busy" @click="revertSelection">{{ t('agent.action.revert') }}</button></template>
                </div>
                <div class="comp-right" data-agent="model-chip">
                  <span class="sr-only">{{ keyHintText }}</span><AgentUsage :key="session?.id ?? 'draft'" :usage="session?.usage" :has-session="session!==null" :loading="sessionLoading" :live="usageLive"/>
                  <label class="sel-wrap"><span class="sel-lb">{{ t('agent.field.channel') }}</span><select :value="pick.channelId" :disabled="busy || !usable.length" @change="onChannel(($event.target as HTMLSelectElement).value)"><option v-if="!pick.channelId" value="">{{ t('agent.default.choose') }}</option><option v-for="option in channelOptions" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option></select></label>
                  <label class="sel-wrap"><span class="sel-lb">{{ t('agent.field.model') }}</span><select :value="pick.modelId" :disabled="busy || !pick.channelId" @change="onModel(($event.target as HTMLSelectElement).value)"><option v-if="!pick.modelId" value="">{{ t('agent.default.choose') }}</option><option v-for="option in modelOptions" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option></select></label>
                  <label class="sel-wrap"><span class="sel-lb">{{ t('agent.workspace.thinking') }}</span><select :value="pick.thinkingLevel" :disabled="busy || !pick.modelId" @change="onLevel(($event.target as HTMLSelectElement).value as Thinking)"><option v-for="option in levelOptions" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option></select></label>
                  <button v-if="running" type="button" class="send stop" data-agent="stop" :disabled="stopping" :aria-label="stopping ? t('agent.chat.stopping') : t('agent.chat.stop')" :title="stopping ? t('agent.chat.stopping') : t('agent.chat.stop')" @click="stop"><AgentNextIcon name="stop"/></button><button v-else type="submit" class="send" data-agent="send" :disabled="!canSend" :aria-label="t('agent.chat.send')" :title="t('agent.chat.send')"><AgentNextIcon name="send"/></button>
                </div>
              </div>
              <div v-if="composerPopover" class="popover" role="dialog" aria-modal="false" :aria-label="composerPopover==='knowledge' ? nt('hubKnowledge') : nt('hubSkills')"><div class="pop-h"><b>{{ composerPopover==='knowledge' ? nt('switchKnowledge') : nt('switchSkills') }} · {{ switchText(composerPopover==='knowledge' ? prefs?.knowledgeEnabled : prefs?.skillsEnabled) }}</b><button type="button" class="icon-btn" aria-label="关闭" @click="composerPopover=null"><AgentNextIcon name="x"/></button></div><p class="fine">{{ composerPopover==='knowledge' ? nt('switchKnowledgeHint') : nt('switchSkillsHint') }}</p><template v-if="workspace.view.value"><template v-if="composerPopover==='knowledge'"><div class="kv"><span>{{ nt('tabDocs') }}</span><b class="num">{{ counts.knowledge }}</b></div><div class="kv"><span>{{ nt('tabCards') }}</span><b class="num">{{ workspace.view.value.counts.productCards.enabled }}/{{ workspace.view.value.counts.productCards.total }}</b></div><div class="kv"><span>{{ nt('tabMemory') }}</span><b class="num">{{ workspace.view.value.counts.memories.enabled }}/{{ workspace.view.value.counts.memories.total }}</b></div></template><template v-else><div class="kv"><span>{{ nt('tabPackages') }}</span><b class="num">{{ workspace.view.value.counts.packageSkills.enabled }}/{{ workspace.view.value.counts.packageSkills.total }}</b></div><div class="kv"><span>{{ nt('tabTextSkills') }}</span><b class="num">{{ workspace.view.value.counts.textSkills.enabled }}/{{ workspace.view.value.counts.textSkills.total }}</b></div></template></template><p v-if="workspace.error.value" class="error-text">{{ nt('workspaceLoadFailed') }}{{ workspace.error.value }}</p><div class="pop-foot"><button type="button" class="btn sm" @click="openView(composerPopover==='knowledge' ? 'documents' : 'packages');composerPopover=null">{{ composerPopover==='knowledge' ? nt('hubKnowledge') : nt('manageSkills') }}<AgentNextIcon name="right" class="sm"/></button></div></div>
            </form>
            <div class="composer-secondary">
              <div v-show="moreOpen" id="agent-composer-more" class="popover" data-agent="composer-more" role="dialog" aria-modal="false" :aria-label="nt('advancedTitle')">
                <div class="pop-h"><b>{{ nt('advancedTitle') }}</b><button type="button" class="icon-btn" aria-label="关闭" @click="moreOpen=false"><AgentNextIcon name="x"/></button></div>
                <div id="agent-composer-advanced" data-agent="composer-advanced">
                  <div class="field"><label for="agent-method-selection">{{ t('agent.workspace.method') }}</label><select id="agent-method-selection" class="select" :value="analysis.selectedId.value ?? ''" :disabled="analysisLocked" data-agent="analysis-chip" @focus="analysis.methods.value===null && analysis.load()" @change="chooseMethod"><option value="">{{ t('agent.analysis.ordinary') }}</option><option v-for="method in analysis.methods.value ?? []" :key="method.id" :value="method.id">{{ method.title }} (v{{ method.version }})</option></select><button type="button" class="link-btn" data-agent="analysis-panel-toggle" :aria-expanded="analysis.open.value" @click="analysis.toggle()">{{ t('agent.analysis.panelTitle') }}</button></div>
                  <div class="field" data-agent="role-selection"><label for="agent-role-selection">{{ t('agent.workspace.role') }}</label><select id="agent-role-selection" class="select" :value="roles.selected.value?.id ?? ''" :disabled="libraryLocked || roles.busy.value" @focus="roles.items.value===null && roles.load()" @change="chooseRole"><option value="">{{ t('agent.author.default') }}</option><option v-for="role in (roles.items.value ?? []).filter(item=>item.status==='active')" :key="role.id" :value="role.id">{{ role.title }} (v{{ role.version }})</option></select></div>
                  <div class="actions"><button type="button" class="btn sm" data-agent="scope-chip" :aria-expanded="panel==='scope' && inspectorShown" @click="openScopeTab">{{ t('agent.scope.title') }}</button><button type="button" class="btn sm" data-agent="research-chip" :aria-expanded="panel==='research'" @click="togglePanel('research')">{{ t('agent.shell.tabResearch') }}</button><button type="button" class="btn sm" data-agent="knowledge-chip" :aria-expanded="panel==='knowledge'" @click="togglePanel('knowledge')">{{ t('agent.shell.tabKnowledge') }}</button><button type="button" class="btn sm" data-agent="library-chip" :aria-expanded="panel==='library'" @click="togglePanel('library')">{{ t('agent.shell.tabLibrary') }}</button></div>
                  <button v-if="unknownSubmission&&unknownSubmission.sid===session?.id" type="button" class="btn sm" data-agent="reconcile-submission" :disabled="sending" @click="reconcileSubmission">核对上次提交（不重跑）</button>
                  <AgentTaskPanel :session="session" :live="assetLive" :locked="sending || stopping || libraryLocked || cardsBusy || packagesBusy" :selected="selectedTaskIds" @resume="resumeRootRun" @select="selectedTaskIds=$event" @busy="taskBusy=$event"/>
                  <AgentAssetRuntime v-model="runtime" :role="roles.selectedEntry.value" :roles="roles.items.value ?? []" :selection="pick" :locked="busy || sessionLoading || prefs?.skillsEnabled===false"/>
                  <div class="pop-foot"><button type="button" class="link-btn" @click="openView('settings')">{{ limitsLabel }}</button><button v-if="attachments.length>1" type="button" class="btn xs" :disabled="attachLocked" @click="clearAttachments">{{ t('agent.chat.image.clear') }}</button></div><p class="fine">{{ nt('advancedHint') }}</p>
                </div>
              </div>
            </div>
            <p class="comp-foot">{{ nt('composerFoot') }}</p>
            </div>
          </div>
        </section>

        <AgentCaptureDialog v-if="session && captureTarget" :open="captureTarget!==null" :target="captureTarget" :session="session" :message-ids="captureIds" :selection="settings && pickIssue===null ? pick : null" :model="modelChipText" :task-ids="selectedTaskIds" :locked="sending || stopping || session.state==='running'" @close="captureTarget=null" @saved="onCaptured" @busy="captureBusy=$event" @open-draft="openCaptured"/>
        <section v-show="managing" id="agent-manage" class="view asset" :data-hub="hub" tabindex="-1" :aria-label="headerTitle">
          <header v-if="view!=='roles' && view!=='packages' && view!=='mcp' && hub!=='models'" class="topbar" data-agent="manage-bar"><button type="button" class="icon-btn only-narrow" data-agent="toggle-sessions-manage" :aria-label="nt('openNav')" @click="sideOpen=!sideOpen"><AgentNextIcon name="menu"/></button><div class="tb-title"><h1>{{ headerTitle }}</h1><span class="tb-sub">{{ headerSub }}</span></div><div class="tb-actions"><div v-if="hub==='knowledge'" class="switch-lbl"><span class="hide-sm">知识库总开关</span><label class="switch"><input type="checkbox" role="switch" data-agent="knowledge-master-switch" :checked="prefs?.knowledgeEnabled ?? false" :disabled="!prefs || workspace.saving.value!==null" aria-label="知识库总开关" @change="reconcileSwitch($event,()=>prefs?.knowledgeEnabled ?? false,()=>workspace.toggle('knowledgeEnabled'))"/><span class="tr"/></label></div><button v-if="hub==='roles'" type="button" class="btn sm" @click="openView('roles')">角色列表</button><button v-if="hub==='skills' || hub==='knowledge'" type="button" class="icon-btn" data-agent="workspace-reload" :disabled="workspace.loading.value" :aria-label="nt('reload')" @click="workspace.load()"><AgentNextIcon name="refresh"/></button></div></header>
          <AgentRoleManager v-show="view==='roles'" :state="roles" :locked="libraryLocked || assetsBusy" :settings="settings" :session="session" :selection="pick" @open-nav="sideOpen=true" @authoring="openView('authoring')" @use-role="openView('chat')" @invoke="invokeChild"/>
          <AgentSkillPackages ref="packagesView" v-show="view==='packages'" :locked="libraryLocked || knowledge.busy.value || cardsBusy || taskBusy" :selection="settings && pickIssue===null ? pick : null" :model="modelChipText" :session-id="session?.id" :task-ids="selectedTaskIds" :metrics="workspace.view.value?.metrics.skills" @busy="packagesBusy=$event" @changed="onWorkspaceChanged" @open-nav="sideOpen=true"><template #summary><AgentSkillStats :state="workspace"/><div class="tabbar" role="tablist" aria-label="Skills 分类"><button v-for="tab in HUB_TABS.skills" :key="tab.name" type="button" role="tab" :aria-selected="primaryTabOf(view)===tab.name" :data-agent="`tab-${tab.name}`" @click="openView(tab.name)">{{ tab.label }}</button></div></template></AgentSkillPackages>
          <AgentMcpManager v-show="view==='mcp'" :locked="libraryLocked" @busy="mcpBusy=$event" @open-nav="sideOpen=true"/>
          <AgentSettingsView v-if="settingsVisited" v-show="hub==='models'" embedded :current="settings && pickIssue===null ? pick : null" :knowledge-base="kb" :model-tab="view==='models-embedding' ? 'embedding' : 'chat'" @tab="openView($event==='embedding' ? 'models-embedding' : 'settings')" @open-nav="sideOpen=true" @back="openView('chat')" @changed="loadSettings();onWorkspaceChanged()" @busy="settingsBusy=$event"/>
          <div v-show="view!=='roles' && view!=='packages' && view!=='mcp' && hub!=='models'" :class="view==='methods' ? 'workspace-stage' : 'asset-scroll'">
            <div :class="view==='methods' ? 'workspace-stage' : 'asset-inner'">
              <AgentSkillStats v-if="hub==='skills' && view!=='methods' && view!=='packages'" :state="workspace"/>
              <AgentKnowledgeSummary v-if="hub==='knowledge'" :state="kb" :workspace="workspace" @embedding="openView('embedding')"/>
              <div v-if="hubTabs.length && hub!=='roles'" class="tabbar" :style="hub==='knowledge' ? {marginTop:'14px'} : undefined" role="tablist" :aria-label="headerTitle"><button v-for="tab in hubTabs" :key="tab.name" type="button" role="tab" :aria-selected="primaryTabOf(view)===tab.name" :data-agent="`tab-${tab.name}`" @click="openView(tab.name)">{{ tab.label }}</button></div>
              <template v-if="subTabsOf(view).length"><div class="tabbar" role="tablist" :aria-label="view==='skills' || view==='methods' ? nt('tabCompat') : nt('tabAgreements')" data-agent="sub-tabs"><button v-for="tab in subTabsOf(view)" :key="tab.name" type="button" role="tab" :aria-selected="view===tab.name" :data-agent="`tab-${tab.name}`" @click="openView(tab.name)">{{ tab.label }}</button></div><p class="fine" data-agent="sub-tabs-note">{{ view==='skills' || view==='methods' ? nt('compatNote') : nt('agreementsNote') }}</p></template>
              <AgentKnowledgeManager v-if="view==='knowledge'" :state="knowledge" :locked="knowledgeLocked" :scope="boundScope" :has-session="session!==null" @bind-scope="bindScopeFromView"/>
              <AgentLibraryManager v-else-if="view==='memory'" key="memory" :state="memories" :locked="libraryLocked" :session="session" :scope="boundScope"/>
              <template v-else-if="view==='skills'"><AgentSkillMigration :state="skills" :locked="libraryLocked || packagesBusy" @open="editGuideSkill($event,'SKILL.md')" @converted="onWorkspaceChanged"/><AgentLibraryManager key="skills" :state="skills" :locked="libraryLocked" :session="session" :scope="boundScope"/></template>
              <AgentDocLibrary v-if="view==='documents'" :state="kb"/>
              <AgentEmbeddingPanel v-if="view==='embedding'" :state="kb" @models="openView('models-embedding')"/>
              <AgentProductCards ref="cardsView" v-show="view==='cards'" :locked="libraryLocked || knowledge.busy.value || packagesBusy || taskBusy" :scope="boundScope" :task-products="taskCtx.task.value?.products ?? []" :business-options="taskCtx.options.value ?? scopeOptions" :selection="settings && pickIssue===null ? pick : null" :model="modelChipText" :session-id="session?.id" :task-ids="selectedTaskIds" @busy="cardsBusy=$event"/>
              <AgentAuthoringPanel v-show="view==='authoring'" :state="authoring" :locked="busy || !settings || pickIssue!==null" :model="modelChipText" :current-draft="authorDraftText" :can-fill="authorCanFill" :needs-replace="authorNeedsReplace" @fill="fillAuthorDraft"/>
              <AgentMethodManager v-show="view==='methods'" :state="methodsManager" :ai="methodAuthoring" :analysis="analysis" :model="modelChipText" :ai-allowed="settings!==null && pickIssue===null && !busy" @edit-skill="editGuideSkill"/>
            </div>
          </div>
        </section>
      </main>

      <aside v-if="inspectorShown" id="agent-inspector" v-show="!managing" class="side" data-agent="inspector" :aria-label="nt('sidePanel')">
        <div class="side-head"><div class="tabs" role="tablist" :aria-label="nt('sidePanel')"><button id="agent-tab-status" type="button" role="tab" data-agent="tab-status" :aria-selected="panel==='status'" aria-controls="agent-side-body" @click="openTool('status')">{{ nt('tabStatus') }}</button><button id="agent-tab-context" type="button" role="tab" data-agent="tab-context" :aria-selected="panel==='context'" aria-controls="agent-side-body" @click="openTool('context')">{{ nt('tabEvidence') }}</button><button v-if="activeTool" id="agent-tab-tool" type="button" role="tab" data-agent="tab-tool" :data-tool="activeTool.name" aria-selected="true" aria-controls="agent-side-body">{{ activeTool.label }}<template v-if="activeTool.count"> · {{ activeTool.count }}</template></button></div><button type="button" class="icon-btn" data-agent="close-tools" :aria-label="nt('sideToggleClose')" @click="closeInspector"><AgentNextIcon name="x"/></button></div>
        <div id="agent-side-body" class="side-body" role="tabpanel" :aria-labelledby="panel==='status' ? 'agent-tab-status' : panel==='context' ? 'agent-tab-context' : 'agent-tab-tool'">
          <div v-if="activeTool" class="actions"><button v-for="tab in toolTabs" :key="tab.name" type="button" class="btn xs" :data-agent="`tab-${tab.name}`" :aria-current="panel===tab.name ? 'true' : undefined" @click="openTool(tab.name)">{{ tab.label }}<template v-if="tab.count"> · {{ tab.count }}</template></button></div>
          <AgentStatusPanel v-if="panel==='status'" :session="session" :focus="focusMessage" :ordinal="focusOrdinal" :live="statusLive" :stream="stream" :asset-live="assetLive" :enabled-skills="enabledSkillsText" @source="openDocSource" @manage="openView('packages')"/>
          <section v-if="panel==='scope'" id="agent-panel-scope" class="stack" data-agent="scope-panel" :aria-label="t('agent.scope.title')">
            <p v-if="analysis.selected.value" class="fine">{{ t('agent.analysis.nextMessage',{title:analysis.selected.value.title}) }}</p><button v-if="analysisEntries.length" type="button" class="link-btn" @click="openTool('analysis')">{{ t('agent.analysis.view') }}</button>
            <p v-if="workspaceEnabled" class="fine" data-agent="workbench-access">{{ t('agent.workbench.enabled') }}</p>
            <div v-if="!workspaceEnabled" class="card"><div class="card-h"><b>{{ t('agent.scope.title') }}</b><span v-if="boundScope" class="tag ok">{{ t('agent.scope.bound') }}</span></div>
              <template v-if="boundScope"><p>{{ describeScope(boundScope,scopeOptions) }}</p><p v-if="!session" class="fine">{{ t('agent.scope.pending') }}</p><p class="fine">{{ t('agent.scope.dataWarn') }}</p><p v-if="scopeLocked" class="fine">{{ t('agent.scope.lockedBound') }}</p><div v-else class="actions"><button type="button" class="btn sm" :disabled="scopeBusy || scopeApplying" @click="clearScope">{{ scopeApplying ? t('agent.scope.saving') : t('agent.scope.clear') }}</button><span v-if="busy" class="fine">{{ t('agent.scope.busy') }}</span></div></template>
              <p v-else-if="scopeLocked" class="fine">{{ t('agent.scope.lockedNone') }}</p>
              <template v-else><p class="fine">{{ t('agent.scope.intro') }}</p><p class="fine">{{ t('agent.scope.dataWarn') }}</p><button v-if="!scopeOptions" type="button" class="btn sm" :disabled="scopeBusy || scopeOptionsLoading" @click="loadScopeOptions">{{ scopeOptionsLoading ? t('agent.scope.loading') : t('agent.scope.load') }}</button>
                <template v-else><div class="actions"><span class="fine">{{ t('agent.scope.loaded',{date:scopeOptions.businessDate,zone:scopeOptions.timeZone}) }}</span><button type="button" class="link-btn" :disabled="scopeBusy || scopeOptionsLoading" @click="loadScopeOptions">{{ scopeOptionsLoading ? t('agent.scope.loading') : t('agent.scope.reload') }}</button></div><p v-if="!scopeOptions.shops.length" class="fine">{{ t('agent.scope.noShops') }}</p>
                  <template v-else><div class="field"><label for="agent-scope-shop">{{ t('agent.scope.field.shop') }}</label><input v-model="scopeSearch" class="input" type="search" placeholder="筛选店铺" aria-label="筛选店铺" :disabled="scopeBusy"/><select id="agent-scope-shop" v-model="scopeForm.shopKey" class="select" :disabled="scopeBusy"><option value="">{{ t('agent.scope.field.shopPlaceholder') }}</option><option v-for="shop in scopeOptions.shops.filter(item=>shopKey(item)===scopeForm.shopKey || item.label.toLowerCase().includes(scopeSearch.toLowerCase()))" :key="shopKey(shop)" :value="shopKey(shop)">{{ shop.label }}</option></select></div><div class="field"><label for="agent-scope-asin">{{ t('agent.scope.field.asin') }}</label><input id="agent-scope-asin" v-model="scopeForm.asin" class="input" maxlength="10" autocomplete="off" spellcheck="false" :disabled="scopeBusy" @blur="scopeForm.asin=scopeForm.asin.trim().toUpperCase()"/><span class="hint">{{ t('agent.scope.field.asinHint') }}</span></div><div class="field"><label for="agent-scope-date">{{ t('agent.scope.field.endDate') }}</label><input id="agent-scope-date" v-model="scopeForm.endDate" class="input" type="date" :max="scopeOptions.defaultEndDate" :disabled="scopeBusy"/><span class="hint">{{ t('agent.scope.field.endDateHint',{date:scopeOptions.defaultEndDate}) }}</span></div><div class="field"><label for="agent-scope-currency">{{ t('agent.scope.field.currency') }}</label><select id="agent-scope-currency" v-model="scopeForm.currency" class="select" :disabled="scopeBusy"><option v-for="currency in currencyChoices(scopeOptions)" :key="currency" :value="currency">{{ currency==='original' ? t('agent.scope.currencyOriginal') : currency }}</option></select></div></template>
                  <ul v-if="scopeFormIssues.length" class="error-text" role="alert"><li v-for="(text,index) in scopeFormIssues" :key="index">{{ text }}</li></ul><button v-if="scopeOptions.shops.length" type="button" class="btn primary sm" :disabled="scopeBusy || scopeApplying" @click="applyScope">{{ scopeApplying ? t('agent.scope.saving') : t('agent.scope.apply') }}</button>
                </template>
              </template>
            </div><p v-if="scopeOptionsError" class="error-text" role="alert">{{ scopeOptionsError }}</p><p v-if="scopeError" class="error-text" role="alert">{{ scopeError }}</p>
          </section>
          <AgentResearchPanel v-if="panel==='research'" id="agent-panel-research" :state="research" :locked="researchLocked"/><AgentKnowledgePanel v-if="panel==='knowledge'" id="agent-panel-knowledge" :state="knowledge" :locked="knowledgeLocked" :scope="boundScope" :has-session="session!==null" @manage="openView('knowledge')"/><AgentLibrarySelector v-if="panel==='library'" id="agent-panel-library" :memories="memories" :skills="skills" :locked="libraryLocked" :scope="boundScope" @manage="manageFamily"/>
          <section v-if="panel==='analysis'" id="agent-analysis-view" class="stack" data-agent="analysis-side" :aria-label="t('agent.analysis.sideTitle')"><p v-if="sessionLoading" class="fine" role="status">{{ t('agent.action.loading') }}</p><template v-else><p v-if="streaming" class="fine" data-agent="analysis-side-running" role="status">{{ t('agent.analysis.sideRunning') }}</p><p v-if="!analysisShown" class="empty" data-agent="analysis-side-empty">{{ t('agent.analysis.sideEmpty') }}</p><template v-else><div class="banner info" data-agent="analysis-selected" :data-message-id="analysisShown.id" role="status"><div><b>{{ t('agent.analysis.sideSelected',{time:formatTime(analysisShown.timestamp)}) }}</b><span v-if="analysisPinned===null" class="tag">{{ t('agent.analysis.sideLatest') }}</span></div></div><div v-if="analysisShown.analysisIssue" class="banner" data-agent="analysis-issue" role="status"><div><b>{{ t('agent.analysis.issue.title') }}</b><p>{{ analysisShown.analysisIssue.message }}</p><code>{{ analysisShown.analysisIssue.code }}</code></div></div><p v-else-if="analysisShownNotice==='noGraph'" class="fine" data-agent="analysis-no-graph" role="status">{{ t('agent.analysis.noGraph') }}</p><AgentAnalysisGraph v-if="analysisShown.analysisGraph" :key="analysisShown.id" kind="result" :title="analysisShown.analysisGraph.title" :nodes="analysisShown.analysisGraph.nodes" :edges="analysisShown.analysisGraph.edges" :evidence="evidenceItems" :evidence-open="evidenceOpen" @toggle-evidence="toggleEvidence"/><AgentAnalysisBasis v-if="analysisShown.basis" :key="`basis-${analysisShown.id}`" :basis="analysisShown.basis" :messages="messages"/></template></template></section>
          <template v-if="panel==='context'">
            <div id="agent-panel-context" class="stack" data-agent="context-panel"><p class="fine"><b>{{ nt('evidenceBusiness') }}</b></p><details v-if="evidenceItems.length" class="exec" data-agent="evidence" :open="evidenceListOpen" @toggle="onEvidenceListToggle"><summary><b>{{ t('agent.evidence.title',{n:evidenceItems.length}) }}</b><AgentNextIcon name="chev" class="chev sm"/></summary><div class="exec-body"><p class="fine">{{ t('agent.evidence.hint') }}</p>
              <div v-for="item in evidenceItems" :id="`agent-evidence-${item.id}`" :key="item.id" class="ev-item" :class="{sel:highlightedEvidence===item.id}"><b><AgentNextIcon name="db" class="sm"/>{{ toolLabelKey(item.toolName) ? t(toolLabelKey(item.toolName)!) : item.toolName }}</b><span><code :title="item.id">#{{ item.id.slice(0,8) }}</code> · {{ t('agent.evidence.retrieved',{time:formatTime(item.retrievedAt)}) }}</span><span v-if="item.generatedAt">{{ t('agent.evidence.generated',{time:formatTime(item.generatedAt)}) }}</span><span>{{ item.kind==='workbench' ? `${t('agent.workbench.title')} · ${item.operation}` : describeScope(item.scope,scopeOptions) }}</span><span v-if="item.kind==='workbench'">{{ t('agent.workbench.evidence') }}: {{ JSON.stringify(item.query) }}</span><div class="actions"><span v-if="item.completeness" class="tag">{{ t('agent.evidence.completeness',{value:item.completeness}) }}</span><span v-if="item.truncated" class="tag warn">{{ t('agent.evidence.truncated') }}</span></div><div class="actions"><router-link v-if="safeDiagnosticLink(item.link)" class="link-btn" :to="safeDiagnosticLink(item.link)!" target="_blank" rel="noopener noreferrer">{{ t('agent.evidence.link') }}</router-link><button type="button" class="link-btn" :aria-expanded="evidenceOpen[item.id]!==undefined" @click="toggleEvidence(item)">{{ evidenceOpen[item.id] ? t('agent.evidence.hide') : t('agent.evidence.read') }}</button></div><div v-if="evidenceOpen[item.id]" class="ev-detail" role="status"><p v-if="evidenceOpen[item.id]!.status==='loading'" class="fine">{{ t('agent.evidence.reading') }}</p><p v-else-if="evidenceOpen[item.id]!.status==='error'" class="error-text">{{ t('agent.evidence.readFailed') }}</p><template v-else><p class="fine">{{ t('agent.evidence.endpoint') }}: <code>{{ item.endpoint }}</code></p><p class="fine">{{ t('agent.evidence.raw') }}<template v-if="evidenceOpen[item.id]!.cut"> · {{ t('agent.evidence.cut',{n:EVIDENCE_DISPLAY_LIMIT.toLocaleString('en-US')}) }}</template></p><AgentCopyButton :text="evidenceOpen[item.id]!.text"/><pre tabindex="0">{{ evidenceOpen[item.id]!.text }}</pre></template></div></div>
            </div></details><p v-else class="empty">{{ nt('evidenceEmpty') }}</p>
            <p class="fine"><b>{{ nt('evidenceDocs') }}</b> · {{ nt('evidenceDocsNote') }}</p><div v-if="focusSources.length" class="stack" data-agent="doc-sources"><div v-for="source in focusSources" :id="`agent-source-${source.id}`" :key="source.id" class="ev-item" :class="{sel:highlightedSource===source.id}"><b><AgentNextIcon name="file" class="sm"/>{{ source.title }}</b><span>#{{ source.chunkIndex+1 }} · v{{ source.documentVersion }} · {{ nt('searchScore',{v:source.score.toFixed(3)}) }}</span><div class="ev-detail"><pre>{{ source.text }}</pre></div></div></div><p v-else class="empty">{{ statusLive || focusMessage?.execution ? nt('docSourcesNone') : nt('notRecorded') }}</p>
            <details v-if="session" class="exec" data-agent="compaction"><summary><b>{{ t('agent.compaction.label') }}</b><span>{{ session.compaction.count>0 ? t('agent.compaction.status',{n:session.compaction.count,time:session.compaction.lastAt ? formatTime(session.compaction.lastAt) : '—'}) : t('agent.compaction.none') }}</span><AgentNextIcon name="chev" class="chev sm"/></summary><div class="exec-body"><p v-if="session.compaction.count>0 && session.compaction.tokensBefore!==null" class="fine">{{ t('agent.compaction.before',{tokens:session.compaction.tokensBefore.toLocaleString('en-US')}) }}</p><p class="fine">{{ t('agent.compaction.note') }}</p></div></details></div>
          </template>
        </div>
      </aside>
    </div>

    <AgentAssetDialog :open="!!folderState.form.value" :title="folderState.form.value?.mode==='create' ? t('agent.folders.newName') : t('agent.folders.renameName')" :busy="folderState.busy.value" @close="folderState.closeForm()"><form id="agent-folder-form" data-agent="folder-form" @submit.prevent="folderState.submitForm()"><AgentFormField for="agent-folder-name" :label="t('agent.folders.newName')" :error="folderState.formError.value"><input id="agent-folder-name" v-model="folderState.formName.value" class="input" type="text" data-agent="folder-name" :maxlength="FOLDER_NAME_MAX" autocomplete="off"/></AgentFormField></form><template #footer><button type="button" class="btn" data-agent="folder-cancel" @click="folderState.closeForm()">{{ t('agent.action.cancel') }}</button><button type="submit" form="agent-folder-form" class="btn primary" data-agent="folder-save" :disabled="folderState.busy.value">{{ folderState.busy.value ? t('agent.action.loading') : t('agent.action.save') }}</button></template></AgentAssetDialog>
    <AgentAssetDialog :open="!!folderState.edit.value" :title="nt('rename')" :busy="folderState.busy.value" @close="folderState.closeEdit()"><form v-if="folderState.edit.value" id="agent-session-form" data-agent="session-edit-form" @submit.prevent="saveSessionEdit"><AgentFormField for="agent-session-title" :label="t('agent.folders.titleLabel')"><input id="agent-session-title" v-model="folderState.edit.value.title" class="input" type="text" data-agent="session-title" :maxlength="SESSION_TITLE_MAX" autocomplete="off"/></AgentFormField><AgentFormField for="agent-session-folder" :label="t('agent.folders.moveLabel')"><select id="agent-session-folder" v-model="folderState.edit.value.folderId" class="select" data-agent="session-folder"><option :value="null">{{ t('agent.folders.unfiled') }}</option><option v-for="folder in folderState.folders.value" :key="folder.id" :value="folder.id">{{ folder.name }}</option></select></AgentFormField><p v-if="folderState.editError.value" class="error-text" role="alert">{{ folderState.editError.value }}</p></form><template #footer><button v-if="folderState.edit.value" type="button" class="btn danger" data-agent="session-archive" :disabled="archiving || !sessions.some(item=>item.id===folderState.edit.value?.id && isArchivable(item))" @click="askArchive(sessions.find(item=>item.id===folderState.edit.value?.id) ?? null);folderState.closeEdit()">{{ nt('archive') }}</button><span class="spacer"/><button type="button" class="btn" data-agent="session-cancel" @click="folderState.closeEdit()">{{ t('agent.action.cancel') }}</button><button type="submit" form="agent-session-form" class="btn primary" data-agent="session-save" :disabled="folderState.busy.value">{{ folderState.busy.value ? t('agent.action.loading') : t('agent.action.save') }}</button></template></AgentAssetDialog>
  </div>
</template>
