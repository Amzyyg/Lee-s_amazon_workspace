// PiAgent method discussion: an EPHEMERAL, in-memory conversation about the method open in the workbench. Rules enforced here:
// - Nothing starts by itself: only an explicit Send calls the model (billable; the UI names the model). Opening, editing, browsing and history never do.
// - The conversation lives only in this object: no browser storage of any kind, no normal chat session or history endpoint (the isolated
//   authoring stream carries the context and writes nothing). It is dropped when the open method changes, the Methods view is left and on unmount.
// - Every Send carries the CURRENT visible canvas (title, description, guide, nodes, edges), the focused node and - when still valid - the last
//   validated but NOT yet authorized proposal (`priorCandidate`, follow-up continuity only). A proposal is never the canvas.
// - A validated proposal is shown as a diff against the current canvas. The proposal-card button is an explicit authorization that applies it to
//   the in-memory DRAFT only (marks it dirty and highlights the added nodes); it never writes. Saving a version is a separate, explicit action of the
//   manager (confirmed + baseVersion). A proposal generated for another method/version, or from a canvas the user has edited since, is never applied
//   over those edits silently.
// - One epoch guards every callback: cancel / switching method / new draft / leaving the view / unmount makes late frames and results no-ops. An error,
//   a cancel or a reply without a proposal never replaces or loses the last successful unapproved proposal.
import { computed, ref, shallowRef, watch } from 'vue'
import { streamMethodAuthoring } from '../../api/agent'
import { t, type MessageKey } from '../../i18n'
import type { MethodAuthoringMessage, MethodCandidate, Selection } from '../../types/agent'
import { authoringLimitIssue, cloneCandidate, diffCandidates, validateCandidate } from './agentMethods'
import { describeAgentError, isAborted } from './agentModel'
import type { AgentMethodsState, PersistTarget } from './useAgentMethods'

export interface AuthoringDeps {
  manager: AgentMethodsState
  selection: () => Selection
  /** Label of the model that Send will call (shown next to the button). */
  modelLabel: () => string
  /** The workspace allows a model call right now (settings loaded, selection usable, chat idle). */
  allowed: () => boolean
}

/** pending = the live, unapproved proposal; applied = authorized onto the draft; superseded = replaced by a newer one; invalid = failed validation. */
export type ProposalStatus = 'pending' | 'applied' | 'superseded' | 'invalid' | 'stale'
export interface DiscussionProposal {
  candidate: MethodCandidate
  /** The method + base version the proposal was generated for. */
  target: PersistTarget
  /** The canvas the model saw (serialized): a different canvas now means the user edited since. */
  basis: string
  status: ProposalStatus
  /** Ids of the nodes this proposal added to the draft (set when applied). */
  addedIds: string[]
}
export interface DiscussionTurn {
  id: number
  role: 'user' | 'assistant'
  content: string
  proposal: DiscussionProposal | null
}

const stampOf = (value: MethodCandidate): string => JSON.stringify(cloneCandidate(value))

export function useAgentMethodAuthoring(deps: AuthoringDeps) {
  const { manager } = deps
  const prompt = ref('')
  const turns = shallowRef<DiscussionTurn[]>([])
  /** The user text of the request in flight (shown at once; given back to the input when the call fails or is cancelled). */
  const pendingUser = ref<string | null>(null)
  const generating = ref(false)
  /** The raw text received so far: shown as an unsaved draft, never parsed as a candidate. */
  const streamText = ref('')
  const error = ref('')
  const notice = ref('')
  /** Nodes added to the draft by an authorized proposal and not saved yet: highlighted green on every view. */
  const addedIds = ref<string[]>([])
  let epoch = 0
  let turnSeq = 0
  let controller: AbortController | null = null

  const target = (): PersistTarget => ({ methodId: manager.current.value?.id ?? null, baseVersion: manager.baseVersion.value })
  const messages = computed<MethodAuthoringMessage[]>(() => turns.value.map((turn) => ({ role: turn.role, content: turn.content })))
  const pendingTurn = computed(() => turns.value.find((turn) => turn.proposal?.status === 'pending') ?? null)
  /** The last successful, unapproved proposal of this discussion (null when none is live). */
  const candidate = computed(() => pendingTurn.value?.proposal?.candidate ?? null)
  const candidateTarget = computed(() => pendingTurn.value?.proposal?.target ?? null)

  /** The node the discussion is focused on: the workbench selection, when it is a node of the visible canvas. */
  const focusNodeId = computed(() => {
    const id = manager.selectedNodeId.value
    return id !== null && manager.draft.nodes.some((node) => node.id === id) ? id : null
  })
  const focusNode = computed(() => manager.draft.nodes.find((node) => node.id === focusNodeId.value) ?? null)

  /** A send is possible right now (a method is open and nothing blocks the call); the input text is checked separately. */
  const canCompose = computed(() => manager.open.value && !generating.value && !manager.saving.value && manager.historyView.value === null && deps.allowed())
  const canGenerate = computed(() => canCompose.value && prompt.value.trim() !== '')

  /** The live proposal compared with the CURRENT canvas (not with the saved baseline). */
  const diff = computed(() => (candidate.value ? diffCandidates(manager.draft, candidate.value) : null))
  const proposalIssues = computed(() => (candidate.value ? validateCandidate(candidate.value) : []))
  /** The live proposal still belongs to the method + version open in the workbench. */
  const proposalCurrent = computed(() => {
    const own = candidateTarget.value
    if (!own || !candidate.value) return false
    const now = target()
    return own.methodId === now.methodId && own.baseVersion === now.baseVersion
  })
  /** The user edited the canvas after the proposal was generated: applying would overwrite those edits, so it is refused. */
  const proposalMoved = computed(() => {
    const proposal = pendingTurn.value?.proposal
    return !!proposal && proposal.basis !== stampOf(manager.draft)
  })
  /** Why the live proposal cannot be applied right now (null = it can). */
  const applyBlock = computed<MessageKey | null>(() => {
    if (!candidate.value) return null
    if (!proposalCurrent.value) return 'agent.methods.ai.notCurrent'
    if (proposalIssues.value.length > 0) return 'agent.methods.ai.invalidProposal'
    if (proposalMoved.value) return 'agent.methods.ai.canvasMoved'
    if (diff.value?.identical) return 'agent.methods.ai.noChange'
    return null
  })
  const canApply = computed(() => candidate.value !== null && applyBlock.value === null && !generating.value && !manager.saving.value && manager.historyView.value === null)

  function patchTurn(id: number, patch: Partial<DiscussionProposal>): void {
    turns.value = turns.value.map((turn) => (turn.id === id && turn.proposal ? { ...turn, proposal: { ...turn.proposal, ...patch } } : turn))
  }

  /** Stops the call (closing the stream cancels the server run) and invalidates every late frame. The raw text of an interrupted run is discarded. */
  function cancel(): void {
    epoch += 1
    controller?.abort()
    controller = null
    if (generating.value) notice.value = t('agent.methods.ai.cancelled')
    if (pendingUser.value !== null && prompt.value === '') prompt.value = pendingUser.value
    pendingUser.value = null
    generating.value = false
    streamText.value = ''
  }

  /** Back to a clean slate (method switched / new draft / view left / unmount / explicit reset): conversation, proposals, highlights and any running call. */
  function reset(): void {
    cancel()
    turns.value = []
    prompt.value = ''
    error.value = ''
    notice.value = ''
    addedIds.value = []
  }

  const stopSwitchListener = manager.onSwitch(() => reset())
  const stopCleanWatch = watch(() => manager.dirty.value, (dirty) => { if (!dirty) addedIds.value = [] })
  // A manual change of the canvas invalidates the unapproved proposal for good: it is dropped (not merely blocked), so undoing the edit can never resurrect it.
  const stopStaleWatch = watch(() => stampOf(manager.draft), (stamp) => {
    if (turns.value.some((turn) => turn.proposal?.status === 'pending' && turn.proposal.basis !== stamp)) {
      turns.value = turns.value.map((turn) => (turn.proposal?.status === 'pending' && turn.proposal.basis !== stamp ? { ...turn, proposal: { ...turn.proposal, status: 'stale' as const } } : turn))
    }
  })

  /** The prior proposal travels only while it is still a valid proposal for the open method + version. */
  function priorFor(sent: PersistTarget): MethodCandidate | null {
    const proposal = pendingTurn.value?.proposal
    if (!proposal || proposal.status !== 'pending') return null
    if (proposal.target.methodId !== sent.methodId || proposal.target.baseVersion !== sent.baseVersion) return null
    // The canvas was edited after the proposal: the obsolete candidate is never sent (the draft alone is the truth).
    if (proposal.basis !== stampOf(manager.draft)) return null
    if (validateCandidate(proposal.candidate).length > 0) return null
    return cloneCandidate(proposal.candidate)
  }

  async function generate(): Promise<void> {
    if (!canGenerate.value) return
    const content = prompt.value.trim()
    const userTurn: DiscussionTurn = { id: ++turnSeq, role: 'user', content, proposal: null }
    const nextMessages: MethodAuthoringMessage[] = [...messages.value, { role: 'user', content }]
    const limit = authoringLimitIssue(nextMessages)
    if (limit) { error.value = t(limit); return }
    const basis = cloneCandidate(manager.draft)
    if (validateCandidate(basis).length > 0) { error.value = t('agent.methods.ai.draftInvalid'); return }
    const sent = target()
    const focus = focusNodeId.value
    const prior = priorFor(sent)
    const token = ++epoch
    const active = new AbortController()
    controller = active
    generating.value = true
    pendingUser.value = content
    prompt.value = ''
    streamText.value = ''
    error.value = ''
    notice.value = ''
    let terminal = false
    let succeeded = false
    try {
      await streamMethodAuthoring(
        { selection: { ...deps.selection() }, methodId: sent.methodId, baseVersion: sent.baseVersion, draft: basis, messages: nextMessages, focusNodeId: focus, priorCandidate: prior },
        active.signal,
        (frame) => {
          if (token !== epoch) return
          if (frame.type === 'delta') streamText.value += frame.text
          else if (frame.type === 'error') {
            terminal = true
            error.value = frame.message || t('agent.methods.ai.failed')
          } else if (frame.type === 'done') {
            terminal = true
            // A result that names another method / version than the one asked for is never shown as a proposal.
            if (frame.methodId !== sent.methodId || frame.baseVersion !== sent.baseVersion) { error.value = t('agent.methods.ai.mismatch'); return }
            succeeded = true
            let proposal: DiscussionProposal | null = null
            let previous = turns.value
            if (frame.candidate) {
              const valid = validateCandidate(frame.candidate).length === 0
              const status: ProposalStatus = valid ? 'pending' : 'invalid'
              proposal = { candidate: cloneCandidate(frame.candidate), target: { methodId: frame.methodId, baseVersion: frame.baseVersion }, basis: stampOf(basis), status, addedIds: [] }
              // Only a VALID new proposal replaces the live one; an invalid one is shown but the last good proposal stays.
              if (valid) previous = previous.map((turn) => (turn.proposal?.status === 'pending' ? { ...turn, proposal: { ...turn.proposal, status: 'superseded' as const } } : turn))
            }
            turns.value = [...previous, userTurn, { id: ++turnSeq, role: 'assistant', content: frame.reply, proposal }]
          }
        },
      )
      if (token === epoch && !terminal) error.value = t('agent.methods.ai.incomplete')
    } catch (caught) {
      if (token === epoch && !isAborted(caught)) error.value = describeAgentError(caught, 'agent.methods.ai.failed')
    } finally {
      if (token === epoch) {
        generating.value = false
        controller = null
        streamText.value = ''
        if (!succeeded && pendingUser.value !== null && prompt.value === '') prompt.value = pendingUser.value
        pendingUser.value = null
      }
    }
  }

  /**
   * The explicit authorization on the proposal card: applies the live proposal to the in-memory DRAFT only (nothing is written, the saved version and
   * the baseline stay as they were), marks the draft dirty through the manager's baseline comparison and highlights the added nodes.
   */
  function apply(): boolean {
    const turn = pendingTurn.value
    const proposal = turn?.proposal
    if (!turn || !proposal || !canApply.value) return false
    const added = diffCandidates(manager.draft, proposal.candidate).nodes.added.map((node) => node.id)
    manager.loadIntoDraft(proposal.candidate)
    if (added[0] !== undefined) manager.selectNode(added[0])
    patchTurn(turn.id, { status: 'applied', addedIds: added })
    addedIds.value = [...new Set([...addedIds.value, ...added])]
    error.value = ''
    notice.value = t('agent.methods.ai.applied')
    return true
  }

  function dispose(): void {
    reset()
    stopSwitchListener()
    stopCleanWatch()
    stopStaleWatch()
  }

  return {
    prompt, turns, messages, pendingUser, generating, streamText, error, notice, addedIds,
    candidate, candidateTarget, diff, proposalIssues, proposalCurrent, proposalMoved, applyBlock, canCompose, canGenerate, canApply,
    focusNodeId, focusNode, generate, cancel, reset, apply, dispose, modelLabel: deps.modelLabel,
  }
}
export type AgentMethodAuthoringState = ReturnType<typeof useAgentMethodAuthoring>
