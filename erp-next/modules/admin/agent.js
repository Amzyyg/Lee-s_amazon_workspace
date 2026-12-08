// 智能体对话 (/agent). The dedicated Agent workspace: sessions, streaming chat, cancel, model switch, business scope,
// image attachments, saved competitor research and the Agent model settings. Model calls happen ONLY from an explicit
// send/test/discover action; nothing here polls a provider automatically, retries a failed call or touches browser storage.
import { $, button, chip, confirmAction, empty, field, input, notice, panel, select, text, time, waiting } from './ui.js'
import { patch, post, put, query, readImage, send, streamNdjson, timeouts } from './api.js'
import {
  decodeFrame, displayCurrencies, imageTypes, parseAgentSettings, parseBusinessOptions, parseConversation, parseDiscovery,
  parseEvidenceDetail, parseKnowledgeEntry, parseKnowledgeList, parseRecommendationEnvelope, parseResearchDetail, parseResearchOptions,
  parseSessionList, parseTestResult, protocols, reasoningModes, thinkingLevels,
} from './agent-parse.js'
import {
  describeKnowledgeError, describeKnowledgeSendError, draftFromEntry, dropSelectionFor, emptyKnowledgeDraft, entriesForRefs,
  entryMatchesScope, isKnowledgeSelectable, knowledgeAvailability, knowledgeAvailabilityLabels, knowledgeContextKey, knowledgeKindLabels,
  knowledgeKinds, knowledgeLabel, knowledgeLimits, knowledgeListMatchesScope, knowledgeMaxSelected, knowledgeRefsToSend,
  knowledgeStatusLabels, pruneKnowledgeSelection, toggleKnowledgeSelection, upsertKnowledgeEntry, validateKnowledgeDraft,
} from './knowledge.js'

const maxImageBytes = 5 * 1024 * 1024
const maxResearch = 2

/** A collapsible block of the Agent page; the summary is plain text and the body is built from DOM nodes. */
function fold(summary, nodes) {
  const details = document.createElement('details')
  details.className = 'adm-fold'
  const head = document.createElement('summary')
  head.textContent = summary
  details.append(head, ...nodes)
  return details
}

export function createAgentPage(main, read) {
  let view = 'chat'
  let settings = null, settingsError = '', settingsRev = 0, settingsCtrl = null
  let sessions = null, sessionsError = '', sessionsRev = 0, sessionsCtrl = null
  let current = null, currentError = '', currentRev = 0, currentCtrl = null
  let selection = null, selectionError = ''
  let draftText = '', images = [], researchIds = [], mediaError = ''
  let streaming = false, streamCtrl = null, streamText = '', streamThinking = '', tools = [], streamError = '', streamEvidence = []
  let businessOptions = null, businessError = '', scopeDraft = null, scopeBusy = false, scopeError = ''
  let researchOptions = null, researchError = '', researchDraft = null, researchBusy = false, researchDetail = null
  let evidenceDetail = null, evidenceError = ''
  let channelDraft = null, settingsMessage = '', testResult = null, discoverResult = null, writeCtrl = null
  let knowledge = null, knowledgeError = '', knowledgeNotice = '', knowledgeLoading = false, knowledgeMutating = false, knowledgeNeedsReload = false
  let knowledgeDraft = emptyKnowledgeDraft(), knowledgeEditing = null, knowledgeIssues = [], knowledgeSelected = []
  let knowledgeCtrl = null, knowledgeWriteCtrl = null
  let alive = false

  function abortAll() {
    for (const ctrl of [settingsCtrl, sessionsCtrl, currentCtrl, streamCtrl, writeCtrl, knowledgeCtrl, knowledgeWriteCtrl]) ctrl?.abort()
    settingsCtrl = sessionsCtrl = currentCtrl = streamCtrl = writeCtrl = knowledgeCtrl = knowledgeWriteCtrl = null
  }

  function stop() {
    alive = false
    abortAll()
    settingsRev += 1; sessionsRev += 1; currentRev += 1
    settings = null; sessions = null; current = null; channelDraft = null
    images = []; researchIds = []; draftText = ''
    knowledge = null; knowledgeSelected = []; knowledgeError = ''; knowledgeNotice = ''; knowledgeNeedsReload = false
    knowledgeLoading = false; knowledgeMutating = false; knowledgeDraft = emptyKnowledgeDraft(); knowledgeEditing = null; knowledgeIssues = []
    main.replaceChildren()
  }

  const channels = () => settings?.channels || []
  const channelOf = (id) => channels().find((item) => item.id === id) || null
  const modelsOf = (channelId) => channelOf(channelId)?.models.filter((model) => model.enabled) || []
  const currentModel = () => modelOf(selection)
  function modelOf(value) {
    if (!value) return null
    return channelOf(value.channelId)?.models.find((model) => model.id === value.modelId) || null
  }
  const imagesSupported = () => currentModel()?.supportsImages === true

  // ---------------------------------------------------------------- 经营目标与约束 (knowledge): explicit actions only

  /** The loaded list, only while it belongs to the visible session and its exact identity + cutoff. */
  function knowledgeList() {
    if (!knowledge || !current || knowledge.sessionId !== current.id) return null
    return knowledge.contextKey === knowledgeContextKey(current.businessScope) ? knowledge.list : null
  }

  function resetKnowledgeForm() {
    knowledgeDraft = emptyKnowledgeDraft()
    knowledgeEditing = null
    knowledgeIssues = []
  }

  /** Dropping the loaded list never sends anything; a scope/session change makes an old list inert until reloaded. */
  function resetKnowledgeState() {
    knowledgeCtrl?.abort(); knowledgeWriteCtrl?.abort()
    knowledgeCtrl = null; knowledgeWriteCtrl = null
    knowledge = null
    knowledgeSelected = []
    knowledgeError = ''; knowledgeNotice = ''; knowledgeNeedsReload = false
    knowledgeLoading = false; knowledgeMutating = false
    resetKnowledgeForm()
  }

  /** Explicit Load: reads the current scope's library (409 knowledgeScopeRequired when the session has no scope). */
  async function loadKnowledge() {
    if (knowledgeLoading || knowledgeMutating) return
    if (!current) { knowledgeError = '请先新建或打开会话，再加载目标与约束。'; render(); return }
    const session = current
    if (!session.businessScope) {
      knowledgeError = '经营目标与约束需要已绑定业务范围的会话。请先在新会话中绑定业务范围。'
      knowledgeNeedsReload = false
      render()
      return
    }
    knowledgeCtrl?.abort(); knowledgeCtrl = new AbortController()
    knowledgeLoading = true; knowledgeError = ''; knowledgeNotice = ''; knowledgeNeedsReload = false
    render()
    try {
      const raw = await send('GET', `/api/agent/sessions/${encodeURIComponent(session.id)}/knowledge`, null, knowledgeCtrl.signal, timeouts.agentKnowledge)
      if (!alive || current?.id !== session.id) return
      const list = parseKnowledgeList(raw)
      // A list for another identity/cutoff is a protocol error: it is never displayed or made selectable.
      if (!knowledgeListMatchesScope(list, session.businessScope)) throw new Error('响应校验失败：知识列表与当前经营范围的标识或调查截止日不一致')
      knowledge = { sessionId: session.id, contextKey: knowledgeContextKey(session.businessScope), list }
      // Reconciliation only removes: a selection survives solely if its exact version is still latest and applicable.
      knowledgeSelected = pruneKnowledgeSelection(knowledgeSelected, list)
      if (knowledgeEditing && list.items.find((item) => item.id === knowledgeEditing.id)?.version !== knowledgeEditing.version) {
        resetKnowledgeForm()
        knowledgeError = '条目在你开始编辑后已变化，编辑已放弃。请基于重新加载的版本再编辑。'
      }
    } catch (caught) {
      if (!alive || caught.aborted) return
      const described = describeKnowledgeError(caught, '无法加载经营目标与约束。', false)
      knowledgeError = described.message
      knowledgeNeedsReload = described.reload
    } finally {
      if (alive) { knowledgeLoading = false; render() }
    }
  }

  /** Single-flight mutation: the answer must match the request, only the matching entry is replaced, never auto-selected. */
  async function mutateKnowledge(request, expect, noticeOf) {
    if (knowledgeMutating || knowledgeLoading) return false
    const session = current
    const list = knowledgeList()
    if (!session || !session.businessScope || !list) return false
    knowledgeWriteCtrl?.abort(); knowledgeWriteCtrl = new AbortController()
    knowledgeMutating = true; knowledgeError = ''; knowledgeNotice = ''; knowledgeNeedsReload = false
    render()
    try {
      const raw = await request(session.id, knowledgeWriteCtrl.signal)
      if (!alive || current?.id !== session.id) return false
      const entry = parseKnowledgeEntry(raw)
      if (!entryMatchesScope(entry, session.businessScope)) throw new Error('响应校验失败：知识不属于当前经营范围')
      if (expect.id !== null && entry.id !== expect.id) throw new Error('响应校验失败：知识 id 与请求不一致')
      if (entry.status !== expect.status) throw new Error('响应校验失败：知识状态与请求不一致')
      if (entry.version <= expect.after) throw new Error('响应校验失败：知识版本没有增加')
      knowledge = { ...knowledge, list: upsertKnowledgeEntry(list, entry) }
      // The id now has a newer version: an earlier selection is stale and the fresh version is never auto-selected.
      knowledgeSelected = dropSelectionFor(knowledgeSelected, entry.id)
      if (knowledgeEditing?.id === entry.id) resetKnowledgeForm()
      knowledgeNotice = noticeOf(entry)
      return true
    } catch (caught) {
      if (!alive || caught.aborted) return false
      const described = describeKnowledgeError(caught, '修改失败，请重新加载列表核对。', true)
      knowledgeError = described.message
      knowledgeNeedsReload = described.reload
      return false
    } finally {
      if (alive) { knowledgeMutating = false; render() }
    }
  }

  const knowledgePath = (sessionId, suffix = '') => `/api/agent/sessions/${encodeURIComponent(sessionId)}/knowledge${suffix}`

  /** Save as a DRAFT: create, or the next version of the edited entry against its exact original version. */
  async function saveKnowledge() {
    if (knowledgeMutating || knowledgeLoading || knowledgeList() === null) return
    const validation = validateKnowledgeDraft(knowledgeDraft)
    knowledgeIssues = validation.issues
    if (!validation.write) { render(); return }
    const write = validation.write
    const edit = knowledgeEditing
    if (edit) {
      await mutateKnowledge(
        (id, signal) => put(knowledgePath(id, `/${encodeURIComponent(edit.id)}`), { ...write, version: edit.version }, signal, timeouts.agentKnowledge),
        { id: edit.id, status: 'draft', after: edit.version },
        (entry) => `“${entry.title}”的新草稿版本已保存（v${entry.version}）；确认后才可选择。`,
      )
    } else {
      const created = await mutateKnowledge(
        (id, signal) => post(knowledgePath(id), write, signal, timeouts.agentKnowledge),
        { id: null, status: 'draft', after: 0 },
        (entry) => `草稿“${entry.title}”已保存（v${entry.version}），尚未确认也未被选择。`,
      )
      if (created) resetKnowledgeForm()
    }
  }

  function confirmKnowledge(entry) {
    if (entry.status !== 'draft') return
    mutateKnowledge(
      (id, signal) => post(knowledgePath(id, `/${encodeURIComponent(entry.id)}/confirm`), { version: entry.version }, signal, timeouts.agentKnowledge),
      { id: entry.id, status: 'confirmed', after: entry.version },
      (saved) => `“${saved.title}”已确认（v${saved.version}），不会被自动选择。`,
    )
  }

  function retireKnowledge(entry) {
    if (entry.status === 'retired') return
    mutateKnowledge(
      (id, signal) => post(knowledgePath(id, `/${encodeURIComponent(entry.id)}/retire`), { version: entry.version }, signal, timeouts.agentKnowledge),
      { id: entry.id, status: 'retired', after: entry.version },
      (saved) => `“${saved.title}”已退役（v${saved.version}）；已发送的消息仍保留其快照。`,
    )
  }

  function startKnowledgeEdit(entry) {
    const list = knowledgeList()
    if (!list || knowledgeMutating || knowledgeLoading) return
    if (list.items.find((item) => item.id === entry.id)?.version !== entry.version) return
    knowledgeDraft = draftFromEntry(entry)
    knowledgeEditing = { id: entry.id, version: entry.version }
    knowledgeIssues = []; knowledgeError = ''; knowledgeNotice = ''; knowledgeNeedsReload = false
    render()
  }

  function cancelKnowledgeEdit() {
    if (knowledgeMutating) return
    resetKnowledgeForm()
    render()
  }

  function toggleKnowledge(entry) {
    const list = knowledgeList()
    if (!list || knowledgeMutating || knowledgeLoading) return
    const next = toggleKnowledgeSelection(knowledgeSelected, entry, list)
    knowledgeSelected = next.selected
    knowledgeError = next.limited ? `每条消息最多选择 ${knowledgeMaxSelected} 条。` : ''
    knowledgeNeedsReload = false
    render()
  }


  function defaultSelection() {
    if (settings?.defaultSelection && modelOf(settings.defaultSelection)) return { ...settings.defaultSelection }
    for (const channel of channels()) {
      if (!channel.enabled) continue
      const model = channel.models.find((item) => item.enabled)
      if (model) return { channelId: channel.id, modelId: model.id, thinkingLevel: model.thinkingLevels.includes('auto') ? 'auto' : model.thinkingLevels[0] }
    }
    return null
  }

  async function loadSettings() {
    const id = ++settingsRev
    settingsCtrl?.abort(); settingsCtrl = new AbortController()
    settingsError = ''
    try {
      const raw = await read('/api/agent/settings', null, settingsCtrl.signal)
      if (id !== settingsRev || !alive) return
      settings = parseAgentSettings(raw)
      if (!selection) selection = defaultSelection()
      if (selection && !modelOf(selection)) selection = defaultSelection()
    } catch (caught) {
      if (id !== settingsRev || caught.name === 'AbortError') return
      settingsError = caught.message
    }
    render()
  }

  async function loadSessions() {
    const id = ++sessionsRev
    sessionsCtrl?.abort(); sessionsCtrl = new AbortController()
    sessionsError = ''
    try {
      const raw = await read('/api/agent/sessions', null, sessionsCtrl.signal)
      if (id !== sessionsRev || !alive) return
      sessions = parseSessionList(raw)
    } catch (caught) {
      if (id !== sessionsRev || caught.name === 'AbortError') return
      sessionsError = caught.message
    }
    render()
  }

  async function openSession(id) {
    const rev = ++currentRev
    const previousId = current?.id || null
    currentCtrl?.abort(); currentCtrl = new AbortController()
    currentError = ''; researchDetail = null; evidenceDetail = null
    render()
    try {
      const raw = await read(`/api/agent/sessions/${encodeURIComponent(id)}`, null, currentCtrl.signal)
      if (rev !== currentRev || !alive) return
      current = parseConversation(raw)
      if (!selection || !modelOf(selection)) selection = { ...current.selection }
      researchIds = researchIds.filter((researchId) => current.research.some((item) => item.id === researchId))
      // Another conversation starts with its own library; the same conversation only reconciles (never adds) the selection.
      if (previousId !== current.id) resetKnowledgeState()
      else knowledgeSelected = pruneKnowledgeSelection(knowledgeSelected, knowledgeList())
    } catch (caught) {
      if (rev !== currentRev || caught.name === 'AbortError') return
      currentError = caught.message
    }
    render()
  }

  async function createSession(scope) {
    if (!selection) { currentError = '没有可用的模型：请先在模型设置中配置渠道与模型。'; render(); return null }
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      const raw = await post('/api/agent/sessions', scope ? { selection, businessScope: scope } : { selection }, writeCtrl.signal)
      const created = parseConversation(raw)
      current = created
      researchIds = []
      resetKnowledgeState()
      loadSessions()
      render()
      return created
    } catch (caught) { currentError = `新建会话未成功：${caught.message}`; render(); return null }
  }

  async function applySelection(next) {
    selection = next
    selectionError = ''
    render()
    if (!current) return
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      const raw = await patch(`/api/agent/sessions/${encodeURIComponent(current.id)}`, { selection }, writeCtrl.signal)
      current = parseConversation(raw)
    } catch (caught) { selectionError = `模型切换未成功：${caught.message}` }
    render()
  }

  async function stopRun() {
    if (streamCtrl) { streamCtrl.abort(); return }
    if (!current) return
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      const raw = await post(`/api/agent/sessions/${encodeURIComponent(current.id)}/stop`, {}, writeCtrl.signal, timeouts.agentStop)
      if (raw?.ok !== true) throw new Error('停止响应不是 ok')
      await openSession(current.id)
    } catch (caught) { currentError = `停止未成功：${caught.message}`; render() }
  }

  function onFrame(frame) {
    if (frame.type === 'start') {
      // The run started: the exact knowledge snapshots now live in the persisted user message, so the selection is consumed.
      knowledgeSelected = []
    } else if (frame.type === 'delta') streamText += frame.text
    else if (frame.type === 'thinking') streamThinking += frame.text
    else if (frame.type === 'tool') tools.push(`${frame.name} ${frame.phase === 'start' ? '开始' : '结束'}`)
    else if (frame.type === 'compaction') tools.push(`上下文压缩 ${frame.phase}${frame.message ? `：${frame.message}` : ''}`)
    else if (frame.type === 'evidence') streamEvidence.push(frame.reference)
    else if (frame.type === 'error') streamError = `${frame.code}：${frame.message}`
    else if (frame.type === 'done') { current = frame.session; streamText = ''; streamThinking = '' }
    render()
  }

  async function sendMessage() {
    if (streaming) return
    if (!current) {
      const created = await createSession(scopeDraft)
      if (!created) return
    }
    const bodyText = draftText.trim()
    if (bodyText === '' && images.length === 0 && researchIds.length === 0) return
    // Only exact {id, version} pairs of the latest selectable versions of the loaded list are sent; the host revalidates them.
    const knowledgeRefs = knowledgeRefsToSend(knowledgeSelected, knowledgeList())
    const payload = { text: bodyText }
    if (images.length > 0) payload.images = images.map((image) => ({ name: image.name, mimeType: image.mimeType, data: image.data }))
    if (researchIds.length > 0) payload.researchIds = [...researchIds]
    if (knowledgeRefs.length > 0) payload.knowledgeRefs = knowledgeRefs.map(({ id, version }) => ({ id, version }))
    // Attachments are dropped from page state before the request so a failure cannot resend them silently.
    const sentImages = images
    images = []; draftText = ''
    const sentResearch = [...researchIds]
    researchIds = []
    streaming = true; streamText = ''; streamThinking = ''; tools = []; streamError = ''; streamEvidence = []
    streamCtrl = new AbortController()
    render()
    try {
      await streamNdjson(`/api/agent/sessions/${encodeURIComponent(current.id)}/messages`, payload, streamCtrl.signal, decodeFrame, onFrame)
    } catch (caught) {
      const knowledgeMessage = caught.aborted ? null : describeKnowledgeSendError(caught)
      if (knowledgeMessage) {
        // The host refused the send before starting: keep the selection, say why, and ask for an explicit reload.
        knowledgeError = knowledgeMessage
        knowledgeNeedsReload = true
        draftText = bodyText
        images = sentImages
      } else if (!caught.aborted) streamError = caught.message
    } finally {
      streaming = false
      const id = current?.id
      streamCtrl = null
      if (id) await openSession(id)
      researchIds = sentResearch.filter((researchId) => current?.research.some((item) => item.id === researchId))
      loadSessions()
      render()
    }
  }

  async function pickImages(files) {
    mediaError = ''
    for (const file of files) {
      const result = await readImage(file)
      if (result.error) { mediaError = result.error; continue }
      if (result.image.data.length > maxImageBytes) { mediaError = '图片编码后过大'; continue }
      images.push(result.image)
    }
    render()
  }

  async function loadBusinessOptions() {
    scopeBusy = true; businessError = ''; writeCtrl?.abort(); writeCtrl = new AbortController()
    render()
    try {
      const raw = await read('/api/agent/business/options', null, writeCtrl.signal)
      businessOptions = parseBusinessOptions(raw)
    } catch (caught) {
      if (caught.name !== 'AbortError') businessError = caught.message
    }
    scopeBusy = false
    render()
  }

  async function applyScope(scope) {
    if (!current) { scopeError = '请先新建会话，业务范围在第一条消息之前绑定。'; render(); return }
    if (current.messages.length > 0) { scopeError = '会话已有消息：业务范围已锁定（409 scopeLocked）。'; render(); return }
    writeCtrl?.abort(); writeCtrl = new AbortController()
    scopeError = ''
    try {
      const raw = await patch(`/api/agent/sessions/${encodeURIComponent(current.id)}`, { businessScope: scope }, writeCtrl.signal)
      current = parseConversation(raw)
      scopeDraft = null
    } catch (caught) { scopeError = caught.code === 'scopeLocked' ? '业务范围已锁定（scopeLocked）。' : `业务范围未应用：${caught.message}` }
    render()
  }

  async function loadResearchOptions() {
    researchBusy = true; researchError = ''; writeCtrl?.abort(); writeCtrl = new AbortController()
    render()
    try {
      const raw = await read('/api/agent/research/options', null, writeCtrl.signal)
      researchOptions = parseResearchOptions(raw)
      researchDraft = researchOptions.projects.length > 0 ? { projectId: researchOptions.projects[0].projectId, siteCode: researchOptions.projects[0].sites[0]?.siteCode || '', date: researchOptions.businessDate } : null
    } catch (caught) {
      if (caught.name !== 'AbortError') researchError = caught.message
    }
    researchBusy = false
    render()
  }

  async function attachResearch() {
    if (!current || !researchDraft) return
    if (!confirmAction('附加已存储的竞品研究快照？', '只读取既有已存储快照（上游仅 GET），不触发采集，也不调用模型；快照会保存在该私有会话内。')) return
    researchBusy = true; researchError = ''; writeCtrl?.abort(); writeCtrl = new AbortController()
    render()
    try {
      const raw = await post(`/api/agent/sessions/${encodeURIComponent(current.id)}/research`, researchDraft, writeCtrl.signal, timeouts.agentResearchAttach)
      current = parseConversation(raw)
    } catch (caught) {
      if (caught.name !== 'AbortError') researchError = caught.message
    }
    researchBusy = false
    render()
  }

  async function viewResearch(id) {
    if (!current) return
    researchError = ''
    try {
      const raw = await read(`/api/agent/sessions/${encodeURIComponent(current.id)}/research/${encodeURIComponent(id)}`, null, new AbortController().signal)
      researchDetail = parseResearchDetail(raw)
    } catch (caught) { researchError = caught.message }
    render()
  }

  async function viewEvidence(id) {
    if (!current) return
    evidenceError = ''
    try {
      const raw = await read(`/api/agent/sessions/${encodeURIComponent(current.id)}/evidence/${encodeURIComponent(id)}`, null, new AbortController().signal)
      evidenceDetail = parseEvidenceDetail(raw)
    } catch (caught) { evidenceError = caught.message }
    render()
  }

  // ---------------------------------------------------------------- settings write path

  function toDraft() {
    channelDraft = channels().map((channel) => ({
      id: channel.id, name: channel.name, baseUrl: channel.baseUrl, protocol: channel.protocol, enabled: channel.enabled,
      hasKey: channel.hasKey, maskedKey: channel.maskedKey, apiKey: '',
      models: channel.models.map((model) => ({ ...model, thinkingLevels: [...model.thinkingLevels] })),
    }))
    settingsMessage = ''
    render()
  }

  async function saveSettings() {
    if (!channelDraft) return
    const body = {
      revision: settings.revision,
      channels: channelDraft.map((channel) => ({
        id: channel.id, name: channel.name, baseUrl: channel.baseUrl, protocol: channel.protocol, enabled: channel.enabled,
        models: channel.models.map((model) => ({ id: model.id, name: model.name, enabled: model.enabled, reasoningMode: model.reasoningMode, thinkingLevels: model.thinkingLevels, contextWindow: Number(model.contextWindow), maxTokens: Number(model.maxTokens), supportsImages: model.supportsImages })),
        ...(channel.apiKey ? { apiKey: channel.apiKey } : {}),
      })),
      defaultSelection: selection,
    }
    for (const channel of channelDraft) channel.apiKey = ''
    writeCtrl?.abort(); writeCtrl = new AbortController()
    settingsMessage = '正在保存…'
    render()
    try {
      const raw = await put('/api/agent/settings', body, writeCtrl.signal)
      settings = parseAgentSettings(raw)
      channelDraft = null
      settingsMessage = '设置已保存。'
    } catch (caught) {
      settingsMessage = caught.status === 409
        ? '修订号已过期（409）：已重新读取设置，请重做修改后再保存。'
        : `保存未成功：${caught.message}`
      if (caught.status === 409) { channelDraft = null; await loadSettings() }
    }
    render()
  }

  async function testSelection() {
    if (!selection) return
    if (!confirmAction(`测试模型 ${selection.modelId}？`, '该操作会发起一次真实模型请求，可能产生费用；使用已保存的配置，不会自动重试。')) return
    testResult = null; settingsMessage = '正在测试模型…'
    writeCtrl?.abort(); writeCtrl = new AbortController()
    render()
    try {
      const raw = await post('/api/agent/test', { selection }, writeCtrl.signal, timeouts.agentTest)
      testResult = parseTestResult(raw)
      settingsMessage = '模型测试成功。'
    } catch (caught) { settingsMessage = caught.timedOut ? '测试超时：结果未知，未自动重试。' : `测试未成功：${caught.message}` }
    render()
  }

  async function discoverModels(channel) {
    discoverResult = null; settingsMessage = '正在读取渠道模型列表…'
    writeCtrl?.abort(); writeCtrl = new AbortController()
    render()
    try {
      const body = { baseUrl: channel.baseUrl, protocol: channel.protocol }
      if (channel.id) body.channelId = channel.id
      if (channel.apiKey) body.apiKey = channel.apiKey
      const raw = await post('/api/agent/models/discover', body, writeCtrl.signal, timeouts.agentDiscover)
      discoverResult = parseDiscovery(raw)
      settingsMessage = `读取到 ${discoverResult.models.length} 个模型${discoverResult.truncated ? '（已截断）' : ''}；未保存任何修改。`
    } catch (caught) { settingsMessage = `发现模型未成功：${caught.message}` }
    render()
  }

  async function lookRecommendation(modelId, protocol) {
    discoverResult = null; settingsMessage = ''
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      const raw = await read(`/api/agent/models/recommendation${query({ modelId, protocol })}`, null, writeCtrl.signal)
      const recommendation = parseRecommendationEnvelope(raw)
      settingsMessage = recommendation ? `本地目录：上下文 ${recommendation.contextWindow} · 建议输出 ${recommendation.maxTokens} · 图像 ${recommendation.supportsImages ? '支持' : '不支持'}（来源 ${recommendation.source}）` : '本地目录未收录该模型。'
    } catch (caught) { settingsMessage = `目录查询未成功：${caught.message}` }
    render()
  }

  // ---------------------------------------------------------------- rendering

  function selectionControls() {
    const wrap = $('div', 'adm-row')
    if (!settings) { wrap.append($('span', 'hint', '模型设置尚未读取')); return wrap }
    const channelSelect = select(channels().filter((channel) => channel.enabled).map((channel) => [channel.id, channel.name]), selection?.channelId || '', () => {
      const channel = channelOf(channelSelect.value)
      const model = channel?.models.find((item) => item.enabled)
      applySelection({ channelId: channelSelect.value, modelId: model?.id || '', thinkingLevel: model?.thinkingLevels.includes('auto') ? 'auto' : model?.thinkingLevels[0] || 'auto' })
    })
    const models = modelsOf(selection?.channelId || '')
    const modelSelect = select(models.map((model) => [model.id, `${model.name}${model.supportsImages ? ' · 图像' : ''}`]), selection?.modelId || '', () => {
      const model = models.find((item) => item.id === modelSelect.value)
      applySelection({ channelId: selection.channelId, modelId: modelSelect.value, thinkingLevel: model?.thinkingLevels.includes(selection.thinkingLevel) ? selection.thinkingLevel : model?.thinkingLevels[0] || 'auto' })
    })
    const levels = currentModel()?.thinkingLevels || thinkingLevels
    const levelSelect = select(levels.map((level) => [level, level]), selection?.thinkingLevel || 'auto', () => applySelection({ ...selection, thinkingLevel: levelSelect.value }))
    wrap.append(field('渠道', channelSelect), field('模型', modelSelect), field('思考', levelSelect))
    if (selectionError) wrap.append(notice(selectionError, true))
    return wrap
  }

  function sessionRail() {
    const box = panel('会话', '按更新时间由服务端排序')
    box.body.append(button('新建对话', async () => {
      const created = await createSession(scopeDraft)
      if (created) draftText = ''
    }))
    if (sessionsError) box.body.append(notice(sessionsError, true), button('重试', loadSessions))
    else if (sessions === null) box.body.append(waiting('正在读取会话…'))
    else if (sessions.length === 0) box.body.append(empty('还没有会话。'))
    else {
      const list = $('div', 'adm-list')
      for (const session of sessions) {
        const item = $('button', `adm-list__item${current?.id === session.id ? ' is-current' : ''}`)
        item.type = 'button'
        item.append($('strong', '', session.title))
        item.append($('span', 'hint', `${session.state === 'running' ? '运行中' : '空闲'} · ${time(session.updatedAt)}`))
        if (session.businessScope) item.append($('span', 'hint', `范围 ${session.businessScope.asin} · ${session.businessScope.endDate}`))
        if (session.lastError) item.append(chip(`上次失败 ${session.lastError.code}`, 'bad'))
        item.addEventListener('click', () => { draftText = ''; images = []; openSession(session.id) })
        list.append(item)
      }
      box.body.append(list)
    }
    box.body.append(button('刷新会话', loadSessions))
    box.body.append(button('模型设置', () => { view = 'settings'; toDraft() }))
    return box
  }

  function messageNode(message) {
    const article = $('article', `adm-msg adm-msg--${message.role}`)
    const head = $('header', 'adm-msg__head')
    head.append($('strong', '', message.role === 'user' ? '我' : '智能体'), $('span', 'hint', time(message.timestamp)))
    article.append(head)
    if (message.text) article.append($('div', 'adm-msg__text', message.text))
    if (message.thinking) {
      const details = $('details', 'adm-thinking')
      details.append($('summary', '', '思考过程'))
      details.append($('pre', 'adm-pre', message.thinking))
      article.append(details)
    }
    if (message.images.length) article.append($('p', 'hint', `附带图片：${message.images.map((image) => image.name).join('、')}`))
    if (message.researchIds.length) {
      const row = $('div', 'adm-row')
      for (const id of message.researchIds) row.append(chip(`研究 ${id.slice(0, 8)}`, 'info'))
      article.append(row)
    }
    // Immutable snapshots of the knowledge versions sent with this USER message (never the current library).
    if (message.knowledge.length) {
      const snapshots = $('section', 'adm-know')
      snapshots.append($('small', 'hint', '随本条消息发送的目标与约束（发送时的精确快照，不是当前库中的值）'))
      for (const entry of message.knowledge) {
        const item = $('details', 'adm-know__item')
        item.append($('summary', '', `${knowledgeKindLabels[entry.kind] || entry.kind} · ${entry.title} · v${entry.version}`))
        item.append($('p', 'hint', `有效期 ${entry.validFrom} 至 ${entry.validTo} · ${entry.confirmedAt ? `确认于 ${entry.confirmedAt}` : '未确认'} · 来源（用户填写，未核验）：${entry.source}`))
        item.append($('p', 'adm-msg__text', entry.content))
        snapshots.append(item)
      }
      article.append(snapshots)
    }
    if (message.adviceIssue) article.append(notice(`建议块未通过校验：${message.adviceIssue.code} ${message.adviceIssue.message}`, false))
    for (const advice of message.advice) {
      const card = $('section', 'adm-advice')
      card.append($('h4', '', `${advice.title}（${advice.kind} · 待人工复核）`))
      card.append($('p', '', advice.reason))
      if (advice.risks.length) card.append($('p', 'hint', `风险：${advice.risks.join('；')}`))
      if (advice.recheck.length) card.append($('p', 'hint', `复核：${advice.recheck.join('；')}`))
      if (advice.cautions.length) card.append($('p', 'hint', `注意：${advice.cautions.join('；')}`))
      article.append(card)
    }
    return article
  }

  function thread() {
    const box = panel(current ? current.title : '对话', current ? `${current.state === 'running' ? '运行中' : '空闲'} · ${current.messages.length} 条消息` : '未打开会话')
    if (currentError) box.body.append(notice(currentError, true))
    if (!current) { box.body.append(empty('选择左侧会话或新建对话。发送消息会调用模型并可能产生费用。')); return box }
    if (streaming) box.body.append(notice('正在接收模型输出；点击「停止」可中断，中断后不自动重试。', false))
    for (const message of current.messages) box.body.append(messageNode(message))
    if (streaming || streamText || streamThinking || tools.length) {
      const live = $('article', 'adm-msg adm-msg--assistant')
      live.append($('header', 'adm-msg__head'), $('strong', '', '智能体'), $('span', 'hint', streaming ? '输出中…' : '已中断'))
      if (streamThinking) { const details = $('details', 'adm-thinking'); details.append($('summary', '', '思考过程')); details.append($('pre', 'adm-pre', streamThinking)); live.append(details) }
      live.append($('div', 'adm-msg__text', streamText || (streaming ? '（等待首个片段）' : '（无输出）')))
      if (tools.length) live.append($('p', 'hint', `工具/压缩：${tools.join('；')}`))
      box.body.append(live)
    }
    const streamed = $('div', 'adm-row')
    for (const reference of [...streamEvidence, ...(current.evidence || [])]) {
      streamed.append(button(`证据 ${reference.toolName}`, () => viewEvidence(reference.id), 'btn'))
    }
    if (streamed.children.length) { box.body.append($('h3', '', '证据（本会话已保存的副本）')); box.body.append(streamed) }
    if (evidenceError) box.body.append(notice(evidenceError, true))
    if (evidenceDetail) {
      const detailBox = $('section', 'adm-card')
      detailBox.append($('h3', '', `证据详情 ${evidenceDetail.reference.toolName}`))
      detailBox.append($('p', 'hint', `接口 ${evidenceDetail.reference.endpoint} · 完整性 ${text(evidenceDetail.reference.completeness)} · 截断 ${evidenceDetail.reference.truncated ? '是' : '否'}`))
      detailBox.append($('p', 'hint', `服务端本地链接（仅文本，不跳转到旧前端）：${evidenceDetail.reference.link}`))
      detailBox.append($('pre', 'adm-pre', JSON.stringify(evidenceDetail.data, null, 2)))
      box.body.append(detailBox)
    }
    return box
  }

  function composer() {
    const box = panel('输入', '发送会调用模型；不会自动重试')
    const area = $('textarea', 'adm-input')
    area.value = draftText
    area.placeholder = current ? '输入问题；模型会按已绑定范围使用业务工具' : '输入第一条消息（会新建会话）'
    area.addEventListener('input', () => { draftText = area.value })
    box.body.append(area)
    const file = $('input')
    file.type = 'file'
    file.accept = imageTypes.join(',')
    file.multiple = true
    file.disabled = !imagesSupported()
    file.addEventListener('change', () => { const files = [...(file.files || [])]; file.value = ''; if (files.length) pickImages(files) })
    const tools = $('div', 'adm-row')
    tools.append(field('图片（PNG/JPEG/WebP ≤5MB）', file))
    if (!imagesSupported()) tools.append($('span', 'hint', '当前模型未声明支持图片输入：附图为禁用状态。'))
    box.body.append(tools)
    if (images.length) {
      const list = $('div', 'adm-row')
      for (const image of images) list.append(chip(`${image.name}（${Math.round(image.data.length / 1365)}KB）`, 'info'))
      list.append(button('清空附图', () => { images = []; render() }))
      box.body.append(list)
    }
    const pendingRefs = knowledgeRefsToSend(knowledgeSelected, knowledgeList())
    if (pendingRefs.length > 0) {
      const row = $('div', 'adm-row')
      row.append($('span', 'hint', '将随下一条消息发送的目标与约束：'))
      for (const entry of entriesForRefs(pendingRefs, knowledgeList())) row.append(chip(knowledgeLabel(entry), 'info'))
      box.body.append(row)
    }
    if (mediaError) box.body.append(notice(mediaError, true))
    const actions = $('div', 'adm-row')
    const send = button(streaming ? '输出中…' : '发送', sendMessage, 'btn primary')
    send.disabled = streaming
    actions.append(send)
    if (streaming || current?.state === 'running') actions.append(button('停止', stopRun))
    box.body.append(actions, $('p', 'hint', streaming ? '停止会关闭流并取消服务端运行；界面随后重新读取会话状态。' : '发送前请确认模型与范围；图片与研究引用在发送后从页面状态清除。'))
    return box
  }

  function scopePanel() {
    const box = panel('业务范围', '首个消息前绑定；之后锁定')
    if (current?.businessScope) {
      const scope = current.businessScope
      box.body.append($('p', 'subtitle', `${scope.sourceAccount} · ${scope.marketId} · ${scope.asin}`), $('p', 'hint', `截止 ${scope.endDate} · 币种 ${scope.displayCurrency}`))
      box.body.append(button('清除业务范围', () => applyScope(null)))
    } else box.body.append(empty('普通对话（无业务工具）。'))
    if (current && current.messages.length > 0) { box.body.append($('p', 'hint', '会话已有消息：业务范围已锁定（409 scopeLocked）。')); return box }
    box.body.append(button('读取业务选项', loadBusinessOptions))
    if (businessError) box.body.append(notice(`业务选项不可用：${businessError}`, true))
    if (scopeBusy) box.body.append(waiting('正在读取业务选项…'))
    if (businessOptions) {
      const shops = businessOptions.shops
      const shopSelect = select(shops.map((shop) => [`${shop.sourceAccount}|${shop.marketId}`, `${shop.label}（${shop.siteCode || shop.marketId}）`]), scopeDraft ? `${scopeDraft.sourceAccount}|${scopeDraft.marketId}` : (shops[0] ? `${shops[0].sourceAccount}|${shops[0].marketId}` : ''))
      const asin = input(scopeDraft?.asin || ''); asin.placeholder = '10 位 ASIN'
      const endDate = input(scopeDraft?.endDate || businessOptions.defaultEndDate, 'date')
      const currencies = businessOptions.currencies.filter((currency) => displayCurrencies.includes(currency))
      const currency = select(currencies.map((item) => [item, item]), scopeDraft?.displayCurrency || currencies[0] || 'original')
      box.body.append(field('店铺', shopSelect), field('ASIN', asin), field('截止日期', endDate), field('币种', currency))
      box.body.append(button('应用业务范围', () => {
        const [sourceAccount, marketId] = shopSelect.value.split('|')
        const value = asin.value.trim().toUpperCase()
        if (!/^[0-9A-Z]{10}$/.test(value)) { scopeError = 'ASIN 必须为 10 位大写字母或数字。'; render(); return }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate.value) || endDate.value > businessOptions.defaultEndDate) { scopeError = `截止日期不得晚于 ${businessOptions.defaultEndDate}。`; render(); return }
        applyScope({ sourceAccount, marketId, asin: value, endDate: endDate.value, displayCurrency: currency.value })
      }, 'btn primary'))
    }
    if (scopeError) box.body.append(notice(scopeError, true))
    return box
  }

  function researchPanel() {
    const box = panel('已存储竞品研究', `每条消息最多引用 ${maxResearch} 条`)
    if (current?.research?.length) {
      for (const reference of current.research) {
        const row = $('div', 'adm-row')
        row.append($('span', 'hint', `${reference.projectName} · ${reference.siteCode} · ${reference.date} · ${reference.availableCount}/${reference.itemCount} · ${reference.state}`))
        row.append(button('查看', () => viewResearch(reference.id), 'btn'))
        const selected = researchIds.includes(reference.id)
        row.append(button(selected ? '取消引用' : '引用', () => {
          if (!selected && researchIds.length >= maxResearch) { researchError = `最多引用 ${maxResearch} 条研究快照。`; render(); return }
          researchIds = selected ? researchIds.filter((id) => id !== reference.id) : [...researchIds, reference.id]
          researchError = ''
          render()
        }, 'btn'))
        box.body.append(row)
      }
    } else box.body.append(empty('该会话尚未附加研究快照。'))
    if (researchDetail) box.body.append($('pre', 'adm-pre', JSON.stringify(researchDetail.data, null, 2)))
    if (researchError) box.body.append(notice(researchError, true))
    box.body.append(button('读取研究选项', loadResearchOptions))
    if (researchBusy) box.body.append(waiting('正在读取…'))
    if (researchOptions && researchDraft) {
      const project = researchOptions.projects.find((item) => item.projectId === researchDraft.projectId) || researchOptions.projects[0]
      const projectSelect = select(researchOptions.projects.map((item) => [item.projectId, item.name]), project.projectId, () => {
        const next = researchOptions.projects.find((item) => item.projectId === projectSelect.value)
        researchDraft = { projectId: next.projectId, siteCode: next.sites[0]?.siteCode || '', date: researchDraft.date }
        render()
      })
      const siteSelect = select(project.sites.map((item) => [item.siteCode, item.label]), researchDraft.siteCode || project.sites[0]?.siteCode || '', () => { researchDraft = { ...researchDraft, siteCode: siteSelect.value } })
      const date = input(researchDraft.date, 'date')
      box.body.append(field('项目', projectSelect), field('站点', siteSelect), field('业务日', date))
      box.body.append(button(current ? '附加快照' : '先新建会话', () => { researchDraft = { ...researchDraft, date: date.value }; attachResearch() }, 'btn primary'))
    }
    return box
  }

  /**
   * 经营目标与约束 panel. Opening or switching a conversation performs no request; only the explicit Load / Save /
   * Confirm / Retire actions call the service, one at a time, never retried and never auto-selecting an entry.
   */
  function knowledgePanel() {
    const box = panel('经营目标与约束', `手动录入 · 随消息最多 ${knowledgeMaxSelected} 条`)
    box.body.append($('p', 'hint', '由你手动录入，不是实测经营事实，也不能覆盖工具或安全限制。仅适用于当前精确的店铺、站点、ASIN 与展示币种（不跨店铺、币种推断）；有效期按调查截止日判断，而不是今天的日期。'))
    box.body.append($('p', 'hint', '只有你勾选的条目才会在你发送消息时发给所选模型服务商。已发送的内容会保留在历史与摘要中；编辑或退役只影响以后的选择，不会擦除已发送历史，需要彻底移除请新建会话。'))
    const scope = current?.businessScope || null
    if (!current) { box.body.append(empty('先打开或新建会话；未绑定业务范围的普通会话不能使用目标与约束。')); return box }
    if (!scope) { box.body.append(notice('当前是未绑定业务范围的普通会话，无法使用经营目标与约束。请先在新会话中绑定业务范围。', false)); return box }
    box.body.append($('p', 'subtitle', `${scope.sourceAccount} · ${scope.marketId} · ${scope.asin} · ${scope.displayCurrency}`))
    box.body.append($('p', 'hint', `调查截止日：${scope.endDate}（仅当 起始日 ≤ 截止日 ≤ 结束日（含两端）时条目才适用）。`))
    const list = knowledgeList()
    const actions = $('div', 'adm-row')
    const loadButton = button(knowledgeLoading ? '正在读取…' : list ? '重新加载列表' : '加载目标与约束', loadKnowledge)
    loadButton.disabled = knowledgeLoading || knowledgeMutating
    actions.append(loadButton)
    if (knowledgeNeedsReload) actions.append($('span', 'hint', '请重新加载列表以确认真实状态；不会自动重试。'))
    box.body.append(actions)
    if (knowledgeError) box.body.append(notice(knowledgeError, true))
    if (knowledgeNotice) box.body.append($('div', 'state', knowledgeNotice))
    if (!list) return box

    const form = $('form', 'adm-form')
    const kind = select(knowledgeKinds.map((item) => [item, knowledgeKindLabels[item] || item]), knowledgeDraft.kind)
    const title = input(knowledgeDraft.title); title.setAttribute('maxlength', String(knowledgeLimits.title))
    const content = $('textarea', 'adm-input'); content.value = knowledgeDraft.content; content.setAttribute('maxlength', String(knowledgeLimits.content))
    const source = input(knowledgeDraft.source); source.setAttribute('maxlength', String(knowledgeLimits.source))
    const from = input(knowledgeDraft.validFrom, 'date')
    const to = input(knowledgeDraft.validTo, 'date')
    form.append($('h4', '', knowledgeEditing ? `基于 v${knowledgeEditing.version} 编辑；保存会生成新的草稿版本` : '新建草稿'))
    form.append(field('类型', kind), field('标题', title), field('内容', content), field('来源说明（你自己填写的出处，未经系统核验）', source), field('有效起始日', from), field('有效结束日', to))
    form.append($('p', 'hint', '两端日期均包含在内，可以是未来日期；选择时仍以调查截止日为准。'))
    if (knowledgeIssues.length) {
      const issues = $('ul', 'adm-issues')
      for (const issue of knowledgeIssues) issues.append($('li', '', issue))
      form.append(issues)
    }
    const formActions = $('div', 'adm-row')
    const submit = $('button', 'btn primary', knowledgeMutating ? '保存中…' : '保存为草稿')
    submit.type = 'submit'
    submit.disabled = knowledgeMutating
    formActions.append(submit)
    if (knowledgeEditing) formActions.append(button('取消编辑', cancelKnowledgeEdit))
    form.append(formActions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      knowledgeDraft = { kind: kind.value, title: title.value, content: content.value, source: source.value, validFrom: from.value, validTo: to.value }
      saveKnowledge()
    })
    box.body.append(form)

    const asOf = list.asOf
    box.body.append($('h4', '', `此范围内各条目的最新版本（${list.items.length}）`))
    box.body.append($('p', 'hint', `最多勾选 ${knowledgeMaxSelected} 条已确认且适用的条目，随下一条消息发送。系统不会替你自动选择。`))
    box.body.append($('p', 'hint', `已选 ${knowledgeSelected.length}/${knowledgeMaxSelected}`))
    if (list.items.length === 0) box.body.append(empty('此范围内还没有目标或约束。'))
    for (const entry of list.items) {
      const item = $('article', 'adm-know__card')
      const check = input('', 'checkbox')
      check.checked = knowledgeSelected.some((ref) => ref.id === entry.id)
      check.disabled = !isKnowledgeSelectable(entry, asOf) || knowledgeLoading || knowledgeMutating
      check.addEventListener('change', () => toggleKnowledge(entry))
      const label = $('label', 'adm-row')
      label.append(check, $('strong', '', entry.title))
      item.append(label)
      const tags = $('div', 'adm-row')
      tags.append(
        chip(knowledgeKindLabels[entry.kind] || entry.kind),
        chip(`v${entry.version}`),
        chip(knowledgeStatusLabels[entry.status] || entry.status, entry.status === 'confirmed' ? 'ok' : entry.status === 'draft' ? 'warn' : 'muted'),
        chip(knowledgeAvailabilityLabels[knowledgeAvailability(entry, asOf)] || knowledgeAvailability(entry, asOf), isKnowledgeSelectable(entry, asOf) ? 'ok' : 'warn'),
      )
      item.append(tags)
      item.append($('p', 'hint', `有效期 ${entry.validFrom} 至 ${entry.validTo} · ${entry.confirmedAt ? `确认于 ${entry.confirmedAt}` : '未确认'}`))
      item.append($('p', 'hint', `来源（用户填写，未核验）：${entry.source}`))
      item.append(fold('展开内容', [$('p', 'adm-msg__text', entry.content)]))
      const row = $('div', 'adm-row')
      const edit = button('编辑', () => startKnowledgeEdit(entry))
      edit.disabled = knowledgeMutating
      row.append(edit)
      if (entry.status === 'draft') row.append(button('确认此版本', () => confirmKnowledge(entry)))
      if (entry.status !== 'retired') row.append(button('退役', () => retireKnowledge(entry)))
      item.append(row)
      box.body.append(item)
    }
    return box
  }

  function chatView() {
    const grid = $('div', 'adm-agent')
    const body = $('div', 'adm-agent__body')
    const rail = $('aside', 'adm-agent__rail')
    rail.append(sessionRail().node)
    const threadColumn = $('div', 'adm-agent__thread')
    threadColumn.append(selectionControls())
    threadColumn.append(thread().node)
    threadColumn.append(composer().node)
    if (streamError) threadColumn.append(notice(`流出错：${streamError}（未自动重试）`, true))
    const side = $('aside', 'adm-agent__side')
    side.append(scopePanel().node, researchPanel().node, knowledgePanel().node)
    body.append(rail, threadColumn, side)
    grid.append(body)
    return grid
  }

  // ---------------------------------------------------------------- settings view

  function channelEditor(channel, index) {
    const card = $('section', 'adm-card')
    const name = input(channel.name); name.addEventListener('input', () => { channel.name = name.value })
    const id = input(channel.id); id.addEventListener('input', () => { channel.id = id.value })
    id.disabled = channel.hasKey
    const baseUrl = input(channel.baseUrl); baseUrl.addEventListener('input', () => { channel.baseUrl = baseUrl.value })
    const protocol = select(protocols.map((item) => [item, item]), channel.protocol, () => { channel.protocol = protocol.value })
    const enabled = input('', 'checkbox'); enabled.checked = channel.enabled; enabled.addEventListener('change', () => { channel.enabled = enabled.checked })
    const apiKey = input('', 'password'); apiKey.autocomplete = 'new-password'; apiKey.placeholder = channel.hasKey ? `已配置 ${text(channel.maskedKey)}；留空表示不修改` : '未配置：填写后保存'
    apiKey.addEventListener('input', () => { channel.apiKey = apiKey.value })
    card.append($('h3', '', `渠道 ${index + 1}`))
    card.append(field('名称', name), field('渠道 ID', id), field('接口地址', baseUrl), field('协议', protocol))
    const enableRow = $('label', 'field'); enableRow.append($('span', '', '启用'), enabled)
    card.append(enableRow, field('密钥（只写）', apiKey))
    for (const [modelIndex, model] of channel.models.entries()) {
      const row = $('div', 'adm-card adm-card--nested')
      const modelId = input(model.id); modelId.addEventListener('input', () => { model.id = modelId.value })
      const modelName = input(model.name); modelName.addEventListener('input', () => { model.name = modelName.value })
      const reasoning = select(reasoningModes.map((item) => [item, item]), model.reasoningMode, () => { model.reasoningMode = reasoning.value })
      const levels = input(model.thinkingLevels.join(','))
      levels.addEventListener('input', () => { model.thinkingLevels = levels.value.split(',').map((item) => item.trim()).filter(Boolean) })
      const context = input(String(model.contextWindow), 'number'); context.addEventListener('input', () => { model.contextWindow = Number(context.value) })
      const maxTokens = input(String(model.maxTokens), 'number'); maxTokens.addEventListener('input', () => { model.maxTokens = Number(maxTokens.value) })
      const modelEnabled = input('', 'checkbox'); modelEnabled.checked = model.enabled; modelEnabled.addEventListener('change', () => { model.enabled = modelEnabled.checked })
      const imagesOk = input('', 'checkbox'); imagesOk.checked = model.supportsImages; imagesOk.addEventListener('change', () => { model.supportsImages = imagesOk.checked })
      const enable = $('label', 'field'); enable.append($('span', '', '启用'), modelEnabled)
      const imageField = $('label', 'field'); imageField.append($('span', '', '支持图片'), imagesOk)
      row.append($('h4', '', `模型 ${modelIndex + 1}（${model.id}）`), field('模型 ID', modelId), field('显示名', modelName), field('推理模式', reasoning), field('思考级别（逗号分隔）', levels), field('上下文窗口', context), field('最大输出', maxTokens), enable, imageField)
      const rowActions = $('div', 'adm-row')
      rowActions.append(button('删除模型', () => { channel.models.splice(modelIndex, 1); render() }), button('目录查询', () => lookRecommendation(model.id, channel.protocol)))
      row.append(rowActions)
      card.append(row)
    }
    const actions = $('div', 'adm-row')
    actions.append(
      button('添加模型', () => { channel.models.push({ id: '', name: '', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 0, maxTokens: 0, supportsImages: false }); render() }),
      button('发现渠道模型', () => discoverModels(channel)),
      button('删除渠道', () => { channelDraft.splice(index, 1); render() }),
    )
    card.append(actions)
    return card
  }

  function settingsView() {
    const box = panel('Agent 模型设置', settings ? `修订 ${settings.revision} · ${channels().length} 个渠道` : '尚未读取')
    if (settingsError) { box.body.append(notice(settingsError, true), button('重试', loadSettings)); return box.node }
    if (!settings) { box.body.append(waiting('正在读取 Agent 设置…')); return box.node }
    box.body.append(button('返回对话', () => { view = 'chat'; render() }))
    if (!channelDraft) {
      box.body.append(button('编辑渠道与模型', toDraft))
      box.body.append(button('测试当前选中模型（可能收费）', testSelection))
      if (settingsMessage) box.body.append(notice(settingsMessage, settingsMessage.includes('未成功') || settingsMessage.includes('过期')))
      if (testResult) box.body.append($('p', 'hint', `测试通过：${testResult.elapsedMs}ms · 工具调用校验 ${testResult.toolCallVerified ? '通过' : '未通过'} · ${testResult.text.slice(0, 200)}`))
      return box.node
    }
    for (const [index, channel] of channelDraft.entries()) box.body.append(channelEditor(channel, index))
    const actions = $('div', 'adm-row')
    actions.append(
      button('添加渠道', () => {
        channelDraft.push({ id: `channel-${channelDraft.length + 1}`, name: '', baseUrl: '', protocol: protocols[0], enabled: false, hasKey: false, maskedKey: null, apiKey: '', models: [] })
        render()
      }),
      button('保存设置', saveSettings),
      button('放弃修改', () => { channelDraft = null; settingsMessage = '已放弃未保存的修改。'; render() }),
    )
    box.body.append(actions, $('p', 'hint', '保存会整体替换渠道列表并携带当前修订号；409 表示修订号过期，页面会重新读取后要求重做修改。'))
    if (settingsMessage) box.body.append(notice(settingsMessage, settingsMessage.includes('未成功') || settingsMessage.includes('过期')))
    if (discoverResult) {
      box.body.append($('h3', '', '渠道模型列表'))
      for (const model of discoverResult.models) {
        const row = $('div', 'adm-row')
        row.append($('span', '', `${model.name || model.id}（${model.id}）`))
        if (model.recommendation) row.append($('span', 'hint', `目录建议 上下文 ${model.recommendation.contextWindow} · 输出 ${model.recommendation.maxTokens}`))
        row.append(button('目录查询', () => lookRecommendation(model.id, channelDraft[0]?.protocol || protocols[0]), 'btn'))
        box.body.append(row)
      }
      if (discoverResult.models.length === 0) box.body.append(empty('渠道未返回任何模型。'))
    }
    return box.node
  }

  function render() {
    if (!alive) return
    main.replaceChildren()
    const shell = $('div', 'adm-agent-shell')
    const top = $('div', 'adm-agent__top')
    top.append($('h1', 'adm-agent__title', view === 'chat' ? '智能体对话' : 'Agent 模型设置'))
    top.append($('span', 'hint', '独立界面 · 仅显式操作触发模型调用'))
    shell.append(top)
    shell.append(view === 'chat' ? chatView() : settingsView())
    if (view === 'settings') shell.append($('p', 'hint', '此页只维护渠道与模型；经营目标与约束在对话页的侧栏维护（读取、保存草稿、确认、退役与逐条勾选）。'))
    main.append(shell)
  }

  return {
    enter() {
      alive = true
      view = 'chat'
      settings = null; sessions = null; current = null; selection = null
      channelDraft = null; settingsMessage = ''; testResult = null; discoverResult = null
      draftText = ''; images = []; researchIds = []; mediaError = ''
      streaming = false; streamText = ''; streamThinking = ''; tools = []; streamError = ''; streamEvidence = []
      businessOptions = null; businessError = ''; scopeDraft = null; scopeError = ''
      researchOptions = null; researchDraft = null; researchDetail = null
      evidenceDetail = null; evidenceError = ''
      resetKnowledgeState()
      render()
      loadSettings()
      loadSessions()
    },
    stop,
  }
}
