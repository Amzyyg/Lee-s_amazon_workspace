<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  THINKING_LABELS,
  THINKING_LEVELS,
  discoverChannelModels,
  fetchChannels,
  mutateChannels,
  probeChannelModel,
  type ChannelConfig,
  type ChannelModelConfig,
  type ChannelMutation,
  type ChannelProtocol,
  type DiscoveredModel,
  type ProbeKind,
  type ThinkingLevel,
} from './useAgentConsole'

const props = defineProps<{
  writable: boolean
  settingsRevision?: number
}>()

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const PROTOCOL_OPTIONS: ReadonlyArray<{ value: ChannelProtocol; label: string; addrHint: string }> = [
  {
    value: 'openai-completions',
    label: '对话补全（Chat Completions）',
    addrHint: '填写服务商提供的接口地址，通常以 /v1 结尾',
  },
  {
    value: 'openai-responses',
    label: '响应（Responses）',
    addrHint: '填写服务商提供的接口地址，通常以 /v1 结尾',
  },
  {
    value: 'anthropic-messages',
    label: '消息（Messages）',
    addrHint: '填写服务商提供的接口地址，不要带 /v1',
  },
]

function protocolLabel(protocol: ChannelProtocol): string {
  return PROTOCOL_OPTIONS.find((p) => p.value === protocol)?.label ?? protocol
}

function protocolAddrHint(protocol: ChannelProtocol): string {
  return PROTOCOL_OPTIONS.find((p) => p.value === protocol)?.addrHint ?? ''
}

function formatLimit(n: number | null): string {
  if (n === null) return '按默认'
  if (n >= 1000 && n % 1000 === 0) return `${n / 1000}K`
  return String(n)
}

function formatModelSummary(m: {
  thinking: ThinkingLevel[]
  contextWindow: number | null
  maxTokens: number | null
}): string {
  const thinkText =
    m.thinking.length > 0
      ? `思考 ${m.thinking.map((l) => THINKING_LABELS[l]).join(' / ')}`
      : '不启用思考档'
  return `${thinkText} · 上下文 ${formatLimit(m.contextWindow)} · 最大输出 ${formatLimit(m.maxTokens)}`
}

function parseOptionalLimit(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num <= 0) return { ok: false }
  return { ok: true, value: num }
}

const loading = ref(false)
const saving = ref(false)
const hasLoadedOnce = ref(false)
const revision = ref(0)
const serverWritable = ref(true)
const channels = ref<ChannelConfig[]>([])
const loadError = ref('')
const actionError = ref('')
const conflictError = ref('')

const canWrite = computed(() => props.writable && serverWritable.value)

let loadController: AbortController | null = null
let fetchController: AbortController | null = null

async function loadChannels(): Promise<void> {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  loading.value = true
  loadError.value = ''
  conflictError.value = ''
  const res = await fetchChannels(controller.signal)
  if (loadController === controller) loading.value = false
  if (!res.ok) {
    if (res.code !== 'aborted') loadError.value = res.message
    return
  }
  revision.value = res.revision
  hasLoadedOnce.value = true
  serverWritable.value = res.writable
  channels.value = res.channels
}

watch(
  () => props.settingsRevision,
  (next, prev) => {
    if (next === undefined || prev === undefined || next === prev) return
    if (hasLoadedOnce.value && next === revision.value) return
    void loadChannels()
  },
)

async function runMutation(payload: ChannelMutation): Promise<boolean> {
  if (!canWrite.value || saving.value) return false
  saving.value = true
  actionError.value = ''
  conflictError.value = ''
  const res = await mutateChannels(payload)
  saving.value = false
  if (!res.ok) {
    if (res.code === 'settingsConflict' || res.status === 409 && res.code !== 'channelInUse') {
      conflictError.value = res.message
    } else {
      actionError.value = res.message
    }
    return false
  }
  revision.value = res.revision
  hasLoadedOnce.value = true
  serverWritable.value = res.writable
  channels.value = res.channels
  emit('changed')
  return true
}

// ---- Add New Channel Form ----
const addOpen = ref(false)
const addName = ref('')
const addProtocol = ref<ChannelProtocol>('openai-completions')
const addBaseUrl = ref('')
const addKey = ref('')
const addFetching = ref(false)
const addFetchDone = ref(false)
const addFetchError = ref('')
const addFetched = ref<DiscoveredModel[]>([])
const addSearch = ref('')
const addSelectedIds = ref<string[]>([])
const addManualIds = ref<string[]>([])
const addManualId = ref('')
const addFormError = ref('')

const addVisibleModels = computed(() => {
  const q = addSearch.value.trim().toLowerCase()
  return addFetched.value.filter((m) => !q || m.id.toLowerCase().includes(q))
})

function openAddChannel(): void {
  if (!canWrite.value) return
  addOpen.value = true
  addName.value = ''
  addProtocol.value = 'openai-completions'
  addBaseUrl.value = ''
  addKey.value = ''
  addFetching.value = false
  addFetchDone.value = false
  addFetchError.value = ''
  addFetched.value = []
  addSearch.value = ''
  addSelectedIds.value = []
  addManualIds.value = []
  addManualId.value = ''
  addFormError.value = ''
  actionError.value = ''
}

function closeAddChannel(): void {
  fetchController?.abort()
  addKey.value = ''
  addOpen.value = false
}

async function onFetchNewModels(): Promise<void> {
  if (addFetching.value) return
  if (!addBaseUrl.value.trim() || !addKey.value.trim()) {
    addFetchError.value = '请先填写接口地址和访问密钥。'
    return
  }
  fetchController?.abort()
  const controller = new AbortController()
  fetchController = controller
  addFetching.value = true
  addFetchError.value = ''
  addFetchDone.value = false
  const res = await discoverChannelModels(
    { protocol: addProtocol.value, baseUrl: addBaseUrl.value.trim(), key: addKey.value.trim() },
    controller.signal,
  )
  if (fetchController === controller) addFetching.value = false
  if (!res.ok) {
    if (res.code !== 'aborted') addFetchError.value = res.message
    return
  }
  const fetchedIds = new Set(res.models.map((m) => m.id))
  const manualSet = new Set(addManualIds.value)
  const extraManual: DiscoveredModel[] = addManualIds.value
    .filter((id) => !fetchedIds.has(id))
    .map((id) => ({ id, contextWindow: null, maxTokens: null, thinking: [], known: false }))
  addFetched.value = [...extraManual, ...res.models]
  addSelectedIds.value = addSelectedIds.value.filter((id) => fetchedIds.has(id) || manualSet.has(id))
  addFetchDone.value = true
}

function toggleAddModel(id: string): void {
  const idx = addSelectedIds.value.indexOf(id)
  if (idx >= 0) {
    addSelectedIds.value = addSelectedIds.value.filter((item) => item !== id)
  } else {
    addSelectedIds.value = [...addSelectedIds.value, id]
  }
}

function selectAllAddVisible(): void {
  const set = new Set(addSelectedIds.value)
  for (const m of addVisibleModels.value) set.add(m.id)
  addSelectedIds.value = Array.from(set)
}

function onAddManualToNew(): void {
  const id = addManualId.value.trim()
  if (!id) return
  if (!addManualIds.value.includes(id)) {
    addManualIds.value = [...addManualIds.value, id]
  }
  if (!addFetched.value.some((m) => m.id === id)) {
    addFetched.value = [
      { id, contextWindow: null, maxTokens: null, thinking: [], known: false },
      ...addFetched.value,
    ]
  }
  if (!addSelectedIds.value.includes(id)) {
    addSelectedIds.value = [...addSelectedIds.value, id]
  }
  addManualId.value = ''
}

async function onSaveNewChannel(): Promise<void> {
  addFormError.value = ''
  const name = addName.value.trim()
  const baseUrl = addBaseUrl.value.trim()
  const key = addKey.value.trim()
  if (!name || !baseUrl || !key) {
    addFormError.value = '请填写渠道名称、接口地址和访问密钥。'
    return
  }
  const byId = new Map(addFetched.value.map((m) => [m.id, m]))
  const models: ChannelModelConfig[] = addSelectedIds.value.map((id) => {
    const info = byId.get(id)
    return {
      id,
      enabled: true,
      thinking: info ? [...info.thinking] : [],
      contextWindow: info ? info.contextWindow : null,
      maxTokens: info ? info.maxTokens : null,
    }
  })
  const ok = await runMutation({
    op: 'createChannel',
    revision: revision.value,
    channel: {
      name,
      protocol: addProtocol.value,
      baseUrl,
      key,
      enabled: true,
      ...(models.length > 0 ? { models } : {}),
    },
  })
  if (ok) {
    addKey.value = ''
    addOpen.value = false
  }
}

// ---- Edit Existing Channel ----
const editChannelId = ref<string | null>(null)
const editName = ref('')
const editProtocol = ref<ChannelProtocol>('openai-completions')
const editBaseUrl = ref('')
const editOrigBaseUrl = ref('')
const editKey = ref('')
const editChannelError = ref('')

const editUrlChanged = computed(
  () => editChannelId.value !== null && editBaseUrl.value.trim() !== editOrigBaseUrl.value.trim(),
)

function openEditChannel(ch: ChannelConfig): void {
  if (!canWrite.value) return
  editChannelId.value = ch.id
  editName.value = ch.name
  editProtocol.value = ch.protocol
  editBaseUrl.value = ch.baseUrl
  editOrigBaseUrl.value = ch.baseUrl
  editKey.value = ''
  editChannelError.value = ''
  actionError.value = ''
}

function closeEditChannel(): void {
  editKey.value = ''
  editChannelId.value = null
}

async function onSaveEditChannel(ch: ChannelConfig): Promise<void> {
  editChannelError.value = ''
  const name = editName.value.trim()
  const baseUrl = editBaseUrl.value.trim()
  const key = editKey.value.trim()
  if (!name || !baseUrl) {
    editChannelError.value = '请填写渠道名称和接口地址。'
    return
  }
  if (editUrlChanged.value && !key) {
    editChannelError.value = '接口地址已变更，必须重新输入密钥后才能保存。'
    return
  }
  const patch: { name?: string; protocol?: ChannelProtocol; baseUrl?: string; key?: string } = {
    name,
    protocol: editProtocol.value,
    baseUrl,
  }
  if (key) patch.key = key
  const ok = await runMutation({
    op: 'updateChannel',
    revision: revision.value,
    channelId: ch.id,
    patch,
  })
  if (ok) {
    editKey.value = ''
    editChannelId.value = null
  }
}

async function onToggleChannelEnabled(ch: ChannelConfig): Promise<void> {
  await runMutation({
    op: 'updateChannel',
    revision: revision.value,
    channelId: ch.id,
    patch: { enabled: !ch.enabled },
  })
}

async function onDeleteChannel(ch: ChannelConfig): Promise<void> {
  await runMutation({
    op: 'deleteChannel',
    revision: revision.value,
    channelId: ch.id,
  })
}

// ---- Existing Channel Fetch More Models & Manual Model Add ----
const drawerChannelId = ref<string | null>(null)
const drawerFetching = ref(false)
const drawerFetchDone = ref(false)
const drawerFetchError = ref('')
const drawerFetched = ref<DiscoveredModel[]>([])
const drawerSearch = ref('')
const drawerSelectedIds = ref<string[]>([])
const drawerManualId = ref('')
const drawerManualError = ref('')

const drawerChannel = computed(() => channels.value.find((c) => c.id === drawerChannelId.value) ?? null)
const drawerExistingIds = computed(
  () => new Set((drawerChannel.value?.models ?? []).map((m) => m.id)),
)
const drawerVisibleModels = computed(() => {
  const q = drawerSearch.value.trim().toLowerCase()
  return drawerFetched.value.filter((m) => !q || m.id.toLowerCase().includes(q))
})

function closeDrawer(): void {
  fetchController?.abort()
  drawerChannelId.value = null
}

async function openExistingFetch(ch: ChannelConfig): Promise<void> {
  if (!canWrite.value) return
  drawerChannelId.value = ch.id
  drawerFetching.value = true
  drawerFetchDone.value = false
  drawerFetchError.value = ''
  drawerFetched.value = []
  drawerSearch.value = ''
  drawerSelectedIds.value = []
  drawerManualId.value = ''
  drawerManualError.value = ''
  fetchController?.abort()
  const controller = new AbortController()
  fetchController = controller
  const res = await discoverChannelModels(
    { protocol: ch.protocol, baseUrl: ch.baseUrl, channelId: ch.id },
    controller.signal,
  )
  if (fetchController === controller) drawerFetching.value = false
  if (!res.ok) {
    if (res.code !== 'aborted') drawerFetchError.value = res.message
    return
  }
  drawerFetched.value = res.models
  drawerFetchDone.value = true
}

function openManualModelDrawer(ch: ChannelConfig): void {
  if (!canWrite.value) return
  drawerChannelId.value = ch.id
  drawerFetching.value = false
  drawerFetchDone.value = false
  drawerFetchError.value = ''
  drawerFetched.value = []
  drawerSearch.value = ''
  drawerSelectedIds.value = []
  drawerManualId.value = ''
  drawerManualError.value = ''
}

function toggleDrawerModel(id: string): void {
  if (drawerExistingIds.value.has(id)) return
  if (drawerSelectedIds.value.includes(id)) {
    drawerSelectedIds.value = drawerSelectedIds.value.filter((item) => item !== id)
  } else {
    drawerSelectedIds.value = [...drawerSelectedIds.value, id]
  }
}

function selectAllDrawerUnadded(): void {
  const set = new Set(drawerSelectedIds.value)
  for (const m of drawerVisibleModels.value) {
    if (!drawerExistingIds.value.has(m.id)) set.add(m.id)
  }
  drawerSelectedIds.value = Array.from(set)
}

async function onAddDrawerSelected(ch: ChannelConfig): Promise<void> {
  if (drawerSelectedIds.value.length === 0) return
  const byId = new Map(drawerFetched.value.map((m) => [m.id, m]))
  const models: ChannelModelConfig[] = drawerSelectedIds.value.map((id) => {
    const info = byId.get(id)
    return {
      id,
      enabled: true,
      thinking: info ? [...info.thinking] : [],
      contextWindow: info ? info.contextWindow : null,
      maxTokens: info ? info.maxTokens : null,
    }
  })
  const ok = await runMutation({
    op: 'createModels',
    revision: revision.value,
    channelId: ch.id,
    models,
  })
  if (ok) closeDrawer()
}

async function onAddManualSingle(ch: ChannelConfig): Promise<void> {
  drawerManualError.value = ''
  const id = drawerManualId.value.trim()
  if (!id) return
  if (ch.models.some((m) => m.id === id)) {
    drawerManualError.value = '该模型 ID 已存在于当前渠道。'
    return
  }
  const ok = await runMutation({
    op: 'createModel',
    revision: revision.value,
    channelId: ch.id,
    model: { id, enabled: true, thinking: [], contextWindow: null, maxTokens: null },
  })
  if (ok) {
    drawerManualId.value = ''
    if (!drawerFetchDone.value) closeDrawer()
  }
}

// ---- Edit Model Parameters ----
const editModelKey = ref<string | null>(null)
const editModelThinking = ref<ThinkingLevel[]>([])
const editModelCtx = ref('')
const editModelOut = ref('')
const editModelError = ref('')

function modelKey(channelId: string, modelId: string): string {
  return `${channelId}\u0000${modelId}`
}

function openEditModel(ch: ChannelConfig, m: ChannelModelConfig): void {
  if (!canWrite.value) return
  editModelKey.value = modelKey(ch.id, m.id)
  editModelThinking.value = [...m.thinking]
  editModelCtx.value = m.contextWindow !== null ? String(m.contextWindow) : ''
  editModelOut.value = m.maxTokens !== null ? String(m.maxTokens) : ''
  editModelError.value = ''
  actionError.value = ''
}

function closeEditModel(): void {
  editModelKey.value = null
  editModelError.value = ''
}

function toggleEditThinking(level: ThinkingLevel): void {
  if (editModelThinking.value.includes(level)) {
    editModelThinking.value = editModelThinking.value.filter((l) => l !== level)
  } else {
    editModelThinking.value = THINKING_LEVELS.filter(
      (l) => l === level || editModelThinking.value.includes(l),
    )
  }
}

async function onSaveEditModel(ch: ChannelConfig, m: ChannelModelConfig): Promise<void> {
  editModelError.value = ''
  const ctx = parseOptionalLimit(editModelCtx.value)
  const out = parseOptionalLimit(editModelOut.value)
  if (!ctx.ok || !out.ok) {
    editModelError.value = '上下文长度和最大输出长度须为正整数，或留空按默认。'
    return
  }
  const ok = await runMutation({
    op: 'updateModel',
    revision: revision.value,
    channelId: ch.id,
    modelId: m.id,
    patch: {
      thinking: THINKING_LEVELS.filter((l) => editModelThinking.value.includes(l)),
      contextWindow: ctx.value,
      maxTokens: out.value,
    },
  })
  if (ok) closeEditModel()
}

async function onToggleModelEnabled(ch: ChannelConfig, m: ChannelModelConfig): Promise<void> {
  await runMutation({
    op: 'updateModel',
    revision: revision.value,
    channelId: ch.id,
    modelId: m.id,
    patch: { enabled: !m.enabled },
  })
}

async function onDeleteModel(ch: ChannelConfig, m: ChannelModelConfig): Promise<void> {
  await runMutation({
    op: 'deleteModel',
    revision: revision.value,
    channelId: ch.id,
    modelId: m.id,
  })
}

// ---- Channel Model List Collapse & Search ----
const expandedChannels = ref<Record<string, boolean>>({})
const channelModelSearch = ref<Record<string, string>>({})

function isChannelExpanded(ch: ChannelConfig): boolean {
  return ch.models.length > 5 && Boolean(expandedChannels.value[ch.id])
}

function toggleChannelExpanded(ch: ChannelConfig): void {
  const next = !isChannelExpanded(ch)
  expandedChannels.value = { ...expandedChannels.value, [ch.id]: next }
  if (!next && channelModelSearch.value[ch.id]) {
    channelModelSearch.value = { ...channelModelSearch.value, [ch.id]: '' }
  }
}

function visibleChannelModels(ch: ChannelConfig): ChannelModelConfig[] {
  if (ch.models.length <= 5) return ch.models
  if (!isChannelExpanded(ch)) return ch.models.slice(0, 5)
  const q = (channelModelSearch.value[ch.id] ?? '').trim().toLowerCase()
  return q ? ch.models.filter((m) => m.id.toLowerCase().includes(q)) : ch.models
}

// ---- Per-Model Probe Tests (page-only, gone after reload) ----
interface RowTestState {
  runningKey: string | null
  ok?: boolean
  label?: string
  latencyMs?: number
}

const testStates = ref<Record<string, RowTestState>>({})

function probeLabel(kind: ProbeKind, thinking?: ThinkingLevel): string {
  if (kind === 'stream') return '连接'
  if (kind === 'tool') return '工具调用'
  return thinking ? `思考·${THINKING_LABELS[thinking]}` : '思考'
}

async function onRunProbe(
  ch: ChannelConfig,
  m: ChannelModelConfig,
  kind: ProbeKind,
  thinking?: ThinkingLevel,
): Promise<void> {
  const key = modelKey(ch.id, m.id)
  const runId = `${kind}:${thinking ?? ''}`
  if (testStates.value[key]?.runningKey) return
  testStates.value = {
    ...testStates.value,
    [key]: { runningKey: runId },
  }
  const res = await probeChannelModel({
    channel: ch.id,
    model: m.id,
    kind,
    thinking,
  })
  testStates.value = {
    ...testStates.value,
    [key]: {
      runningKey: null,
      ok: res.ok,
      label: probeLabel(kind, thinking),
      latencyMs: res.latencyMs,
    },
  }
}

onMounted(() => {
  void loadChannels()
})

onBeforeUnmount(() => {
  loadController?.abort()
  fetchController?.abort()
  addKey.value = ''
  editKey.value = ''
})
</script>

<template>
  <section class="sec-block" aria-labelledby="acChannelsTitle">
    <div class="sec-hd">
      <div class="sec-hd-left">
        <h2 id="acChannelsTitle" class="sec-title">模型渠道</h2>
        <span class="set-sub">填写协议、地址与密钥后可直接获取模型列表勾选；页面不回显已保存密钥。</span>
      </div>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="!canWrite || saving || addOpen"
        @click="openAddChannel"
      >
        + 新增渠道
      </button>
    </div>

    <div v-if="conflictError" class="inline-banner is-err" role="alert">
      <span>{{ conflictError }}</span>
      <div class="ctl-grp">
        <button type="button" class="btn btn-sm" :disabled="loading" @click="loadChannels">
          刷新最新配置
        </button>
      </div>
    </div>

    <div v-if="loadError" class="inline-banner is-err" role="alert">
      <span>{{ loadError }}</span>
      <div class="ctl-grp">
        <button type="button" class="btn btn-sm" :disabled="loading" @click="loadChannels">重试</button>
      </div>
    </div>

    <div v-if="actionError" class="inline-banner is-err" role="alert">
      <span>{{ actionError }}</span>
    </div>

    <!-- Add New Channel Form -->
    <article v-if="addOpen" class="ch-card is-new">
      <div class="ch-hd">
        <span class="ch-name">新增模型渠道</span>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="closeAddChannel">
          取消
        </button>
      </div>

      <form class="inline-form" @submit.prevent="onSaveNewChannel">
        <div v-if="addFormError" class="inline-banner is-err" role="alert">{{ addFormError }}</div>

        <div class="form-grid">
          <div class="form-field">
            <label class="form-lbl" for="acNewChName">渠道名称</label>
            <input
              id="acNewChName"
              v-model="addName"
              type="text"
              class="field-input"
              placeholder="例如：主用对话渠道"
              :disabled="saving"
            />
          </div>

          <div class="form-field">
            <label class="form-lbl" for="acNewChProto">接口协议</label>
            <select id="acNewChProto" v-model="addProtocol" class="field-select" :disabled="saving">
              <option v-for="opt in PROTOCOL_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </div>

          <div class="form-field is-full">
            <label class="form-lbl" for="acNewChUrl">
              <span>接口地址</span>
              <span class="set-sub">{{ protocolAddrHint(addProtocol) }}</span>
            </label>
            <input
              id="acNewChUrl"
              v-model="addBaseUrl"
              type="url"
              class="field-input mono"
              placeholder="https://..."
              :disabled="saving"
            />
          </div>

          <div class="form-field is-full">
            <label class="form-lbl" for="acNewChKey">访问密钥</label>
            <input
              id="acNewChKey"
              v-model="addKey"
              type="password"
              class="field-input"
              placeholder="请输入该渠道的访问密钥"
              autocomplete="off"
              :disabled="saving"
            />
          </div>
        </div>

        <div class="ctl-grp">
          <button
            type="button"
            class="btn"
            :disabled="addFetching || saving"
            @click="onFetchNewModels"
          >
            {{ addFetching ? '获取中…' : '获取模型' }}
          </button>
          <span class="set-sub">填入协议、地址与密钥后，可先获取可用模型并勾选</span>
        </div>

        <div v-if="addFetching" class="inline-banner is-info" role="status">
          <span><span class="dot dot-live" aria-hidden="true"></span> 正在向该渠道请求可用模型列表…</span>
        </div>

        <div v-if="addFetchError" class="inline-banner is-err" role="alert">
          {{ addFetchError }}
        </div>

        <div v-if="addFetchDone && addFetched.length === 0" class="inline-banner" role="status">
          接口已连接，但未返回任何模型。请直接在下方手动输入模型 ID 添加。
        </div>

        <div class="fetch-box">
          <div v-if="addFetched.length > 0" class="fetch-bar">
            <div class="fetch-bar-top">
              <input
                v-model="addSearch"
                type="search"
                class="field-input fetch-search"
                :placeholder="`搜索模型名称（共 ${addFetched.length} 个）…`"
              />
              <div class="ctl-grp">
                <button type="button" class="btn btn-sm" @click="selectAllAddVisible">
                  全选当前显示
                </button>
                <span class="tag tag-brand num">已选 {{ addSelectedIds.length }} 个</span>
              </div>
            </div>
          </div>

          <div v-if="addVisibleModels.length > 0" class="fetch-list" role="group" aria-label="获取到的模型列表">
            <label v-for="m in addVisibleModels" :key="m.id" class="fetch-item">
              <input
                type="checkbox"
                :checked="addSelectedIds.includes(m.id)"
                @change="toggleAddModel(m.id)"
              />
              <div class="fetch-item-main">
                <div class="fetch-item-top">
                  <span class="mono mdl-id">{{ m.id }}</span>
                  <span v-if="m.known" class="tag tag-brand">自动填入，可修改</span>
                </div>
                <span class="fetch-item-sub">
                  {{
                    m.known
                      ? formatModelSummary(m)
                      : '未知模型参数 · 留空表示不限制，按服务商默认'
                  }}
                </span>
              </div>
            </label>
          </div>

          <div class="manual-bar">
            <span class="form-lbl">手动添加模型</span>
            <div class="manual-row">
              <input
                v-model="addManualId"
                type="text"
                class="field-input mono"
                placeholder="输入上游模型 ID"
                :disabled="saving"
                @keydown.enter.prevent="onAddManualToNew"
              />
              <button type="button" class="btn btn-sm" :disabled="saving || !addManualId.trim()" @click="onAddManualToNew">
                + 手动添加模型
              </button>
            </div>
          </div>
        </div>

        <div class="ctl-grp">
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? '保存中…' : `保存渠道${addSelectedIds.length ? `（含已选 ${addSelectedIds.length} 个模型）` : ''}` }}
          </button>
          <button type="button" class="btn btn-ghost" :disabled="saving" @click="closeAddChannel">
            取消
          </button>
        </div>
      </form>
    </article>

    <div v-if="loading && channels.length === 0" class="set-sub">正在加载模型渠道…</div>

    <div v-else-if="channels.length === 0 && !addOpen" class="empty-box">
      <span class="set-title">还没有配置任何模型渠道</span>
      <span class="set-sub">新增渠道并获取或手动添加至少一个启用中的模型后，上方默认模型列表才能使用。</span>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="!canWrite || saving"
        @click="openAddChannel"
      >
        + 新增第一个渠道
      </button>
    </div>

    <template v-else-if="channels.length > 0">
      <div class="set-sub">
        提示：下方每项测试按钮每次点击都会向对应模型发起一次极小的真实调用（测试结果仅保存在当前页面）。
      </div>

      <div class="ch-stack">
        <article
          v-for="ch in channels"
          :key="ch.id"
          class="ch-card"
          :class="{ 'is-disabled': !ch.enabled }"
        >
          <div class="ch-hd">
            <div class="ch-meta">
              <div class="ch-name-row">
                <span class="ch-name">{{ ch.name }}</span>
                <span class="tag tag-brand">{{ protocolLabel(ch.protocol) }}</span>
                <span class="tag" :class="ch.hasKey ? '' : 'tag-warn'">
                  {{ ch.hasKey ? '已配置密钥' : '未配置密钥' }}
                </span>
              </div>
              <span class="ch-addr mono">{{ ch.baseUrl }}</span>
            </div>
            <div class="ch-actions">
              <button
                type="button"
                class="sw"
                role="switch"
                :aria-checked="ch.enabled ? 'true' : 'false'"
                :disabled="!canWrite || saving"
                @click="onToggleChannelEnabled(ch)"
              >
                <span class="sw-track"><span class="sw-thumb"></span></span>
                <span class="sw-lbl">{{ ch.enabled ? '已启用' : '已停用' }}</span>
              </button>
              <button
                type="button"
                class="btn btn-sm"
                :disabled="!canWrite || saving"
                @click="editChannelId === ch.id ? closeEditChannel() : openEditChannel(ch)"
              >
                编辑
              </button>
              <button
                type="button"
                class="btn btn-danger-outline btn-sm"
                :disabled="!canWrite || saving"
                @click="onDeleteChannel(ch)"
              >
                删除
              </button>
            </div>
          </div>

          <!-- Edit Channel Form -->
          <form
            v-if="editChannelId === ch.id"
            class="inline-form"
            @submit.prevent="onSaveEditChannel(ch)"
          >
            <div v-if="editChannelError" class="inline-banner is-err" role="alert">{{ editChannelError }}</div>
            <div v-if="editUrlChanged" class="inline-banner" role="alert">
              接口地址已变更。为防止原密钥发送到新地址，必须重新输入密钥后才能保存。
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-lbl" :for="`acEdName-${ch.id}`">渠道名称</label>
                <input :id="`acEdName-${ch.id}`" v-model="editName" type="text" class="field-input" :disabled="saving" />
              </div>
              <div class="form-field">
                <label class="form-lbl" :for="`acEdProto-${ch.id}`">接口协议</label>
                <select :id="`acEdProto-${ch.id}`" v-model="editProtocol" class="field-select" :disabled="saving">
                  <option v-for="opt in PROTOCOL_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </div>
              <div class="form-field is-full">
                <label class="form-lbl" :for="`acEdUrl-${ch.id}`">
                  <span>接口地址</span>
                  <span class="set-sub">{{ protocolAddrHint(editProtocol) }}</span>
                </label>
                <input :id="`acEdUrl-${ch.id}`" v-model="editBaseUrl" type="url" class="field-input mono" :disabled="saving" />
              </div>
              <div class="form-field is-full">
                <label class="form-lbl" :for="`acEdKey-${ch.id}`">
                  <span>访问密钥</span>
                  <span class="set-sub">
                    {{ editUrlChanged ? '必填：新地址必须重新输入密钥' : '留空表示继续使用已保存密钥' }}
                  </span>
                </label>
                <input
                  :id="`acEdKey-${ch.id}`"
                  v-model="editKey"
                  type="password"
                  class="field-input"
                  :class="{ 'is-req': editUrlChanged && !editKey.trim() }"
                  :placeholder="editUrlChanged ? '地址已变更，请重新输入新密钥' : '已保存密钥，留空则不修改'"
                  autocomplete="off"
                  :disabled="saving"
                />
              </div>
            </div>
            <div class="ctl-grp">
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                :disabled="saving || (editUrlChanged && !editKey.trim())"
              >
                {{ saving ? '保存中…' : '保存渠道' }}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="closeEditChannel">
                取消
              </button>
            </div>
          </form>

          <!-- Existing Channel Fetch / Manual Model Drawer -->
          <div v-if="drawerChannelId === ch.id" class="inline-form">
            <div class="set-head-bar">
              <span class="set-title">为「{{ ch.name }}」添加模型</span>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="closeDrawer">
                收起
              </button>
            </div>

            <div v-if="drawerFetching" class="inline-banner is-info" role="status">
              <span><span class="dot dot-live" aria-hidden="true"></span> 正在向该渠道请求可用模型列表…</span>
            </div>
            <div v-if="drawerFetchError" class="inline-banner is-err" role="alert">
              {{ drawerFetchError }}
            </div>
            <div v-if="drawerFetchDone && drawerFetched.length === 0" class="inline-banner" role="status">
              接口已连接，但未返回任何模型。请直接在下方手动输入模型 ID 添加。
            </div>

            <div class="fetch-box">
              <div v-if="drawerFetched.length > 0" class="fetch-bar">
                <div class="fetch-bar-top">
                  <input
                    v-model="drawerSearch"
                    type="search"
                    class="field-input fetch-search"
                    :placeholder="`搜索模型名称（共 ${drawerFetched.length} 个）…`"
                  />
                  <div class="ctl-grp">
                    <button type="button" class="btn btn-sm" @click="selectAllDrawerUnadded">
                      全选未添加
                    </button>
                    <span class="tag tag-brand num">新选 {{ drawerSelectedIds.length }} 个</span>
                  </div>
                </div>
              </div>

              <div v-if="drawerVisibleModels.length > 0" class="fetch-list" role="group" aria-label="可添加的模型列表">
                <label
                  v-for="m in drawerVisibleModels"
                  :key="m.id"
                  class="fetch-item"
                  :class="{ 'is-added': drawerExistingIds.has(m.id) }"
                >
                  <input
                    type="checkbox"
                    :checked="drawerExistingIds.has(m.id) || drawerSelectedIds.includes(m.id)"
                    :disabled="drawerExistingIds.has(m.id)"
                    @change="toggleDrawerModel(m.id)"
                  />
                  <div class="fetch-item-main">
                    <div class="fetch-item-top">
                      <span class="mono mdl-id">{{ m.id }}</span>
                      <span v-if="drawerExistingIds.has(m.id)" class="tag">已添加</span>
                      <span v-else-if="m.known" class="tag tag-brand">自动填入，可修改</span>
                    </div>
                    <span class="fetch-item-sub">
                      {{
                        m.known
                          ? formatModelSummary(m)
                          : '未知模型参数 · 留空表示不限制，按服务商默认'
                      }}
                    </span>
                  </div>
                </label>
              </div>

              <div class="manual-bar">
                <span class="form-lbl">手动添加模型</span>
                <div v-if="drawerManualError" class="set-sub" role="alert">{{ drawerManualError }}</div>
                <div class="manual-row">
                  <input
                    v-model="drawerManualId"
                    type="text"
                    class="field-input mono"
                    placeholder="输入上游模型 ID"
                    :disabled="saving"
                    @keydown.enter.prevent="onAddManualSingle(ch)"
                  />
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="saving || !drawerManualId.trim()"
                    @click="onAddManualSingle(ch)"
                  >
                    + 手动添加模型
                  </button>
                </div>
              </div>
            </div>

            <div v-if="drawerFetched.length > 0" class="ctl-grp">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="saving || drawerSelectedIds.length === 0"
                @click="onAddDrawerSelected(ch)"
              >
                {{ saving ? '保存中…' : `添加已选模型（${drawerSelectedIds.length}）` }}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="closeDrawer">
                取消
              </button>
            </div>
          </div>

          <!-- Models List -->
          <div v-if="isChannelExpanded(ch)" class="mdl-search-bar">
            <input
              v-model="channelModelSearch[ch.id]"
              type="search"
              class="field-input"
              :placeholder="`搜索模型 ID（共 ${ch.models.length} 个）…`"
            />
          </div>

          <div class="mdl-list" :class="{ 'is-expanded': isChannelExpanded(ch) }">
            <div v-if="ch.models.length === 0" class="mdl-row">
              <span class="set-sub">该渠道下暂无模型，可点击下方「获取模型」或「+ 手动添加模型」。</span>
            </div>

            <div v-else-if="isChannelExpanded(ch) && visibleChannelModels(ch).length === 0" class="mdl-row">
              <span class="set-sub">未找到匹配的模型。</span>
            </div>

            <div v-for="m in visibleChannelModels(ch)" :key="m.id" class="mdl-row">
              <div class="mdl-top">
                <span class="mdl-id mono">{{ m.id }}</span>
                <div class="ctl-grp">
                  <button
                    type="button"
                    class="sw"
                    role="switch"
                    :aria-checked="m.enabled ? 'true' : 'false'"
                    :disabled="!canWrite || saving"
                    @click="onToggleModelEnabled(ch, m)"
                  >
                    <span class="sw-track"><span class="sw-thumb"></span></span>
                    <span class="sw-lbl">{{ m.enabled ? '启用' : '停用' }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :disabled="!canWrite || saving"
                    @click="editModelKey === modelKey(ch.id, m.id) ? closeEditModel() : openEditModel(ch, m)"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :disabled="!canWrite || saving"
                    @click="onDeleteModel(ch, m)"
                  >
                    删除
                  </button>
                </div>
              </div>

              <div class="mdl-spec-line">
                <span>{{ formatModelSummary(m) }}</span>
              </div>

              <!-- Inline Model Edit Form -->
              <form
                v-if="editModelKey === modelKey(ch.id, m.id)"
                class="mdl-edit-box"
                @submit.prevent="onSaveEditModel(ch, m)"
              >
                <div class="set-head-bar">
                  <span class="form-lbl">编辑模型参数</span>
                  <span class="set-sub">留空表示不限制，按服务商默认</span>
                </div>
                <div v-if="editModelError" class="inline-banner is-err" role="alert">{{ editModelError }}</div>
                <div class="form-field">
                  <span class="form-lbl">支持的思考档位</span>
                  <div class="ctl-grp">
                    <label v-for="lvl in THINKING_LEVELS" :key="lvl" class="chk">
                      <input
                        type="checkbox"
                        :checked="editModelThinking.includes(lvl)"
                        :disabled="saving"
                        @change="toggleEditThinking(lvl)"
                      />
                      {{ THINKING_LABELS[lvl] }}
                    </label>
                  </div>
                </div>
                <div class="form-grid">
                  <div class="form-field">
                    <label class="form-lbl" :for="`acMCtx-${ch.id}-${m.id}`">上下文长度（token）</label>
                    <input
                      :id="`acMCtx-${ch.id}-${m.id}`"
                      v-model="editModelCtx"
                      type="number"
                      min="1"
                      class="field-input num"
                      placeholder="留空表示不限制，按服务商默认"
                      :disabled="saving"
                    />
                  </div>
                  <div class="form-field">
                    <label class="form-lbl" :for="`acMOut-${ch.id}-${m.id}`">最大输出长度（token）</label>
                    <input
                      :id="`acMOut-${ch.id}-${m.id}`"
                      v-model="editModelOut"
                      type="number"
                      min="1"
                      class="field-input num"
                      placeholder="留空表示不限制，按服务商默认"
                      :disabled="saving"
                    />
                  </div>
                </div>
                <div class="ctl-grp">
                  <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">
                    {{ saving ? '保存中…' : '保存' }}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="closeEditModel">
                    取消
                  </button>
                </div>
              </form>

              <!-- Model Test Strip (click-only; ticked levels only) -->
              <div class="mdl-tests">
                <span class="mdl-tests-lbl">测试：</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="!ch.enabled || !ch.hasKey || !m.enabled || Boolean(testStates[modelKey(ch.id, m.id)]?.runningKey)"
                  @keydown.enter.prevent.stop
                  @keydown.space.prevent.stop
                  @keyup.space.prevent.stop
                  @click="onRunProbe(ch, m, 'stream')"
                >
                  连接
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="!ch.enabled || !ch.hasKey || !m.enabled || Boolean(testStates[modelKey(ch.id, m.id)]?.runningKey)"
                  @keydown.enter.prevent.stop
                  @keydown.space.prevent.stop
                  @keyup.space.prevent.stop
                  @click="onRunProbe(ch, m, 'tool')"
                >
                  工具调用
                </button>
                <button
                  v-for="lvl in m.thinking"
                  :key="lvl"
                  type="button"
                  class="btn btn-sm"
                  :disabled="!ch.enabled || !ch.hasKey || !m.enabled || Boolean(testStates[modelKey(ch.id, m.id)]?.runningKey)"
                  @keydown.enter.prevent.stop
                  @keydown.space.prevent.stop
                  @keyup.space.prevent.stop
                  @click="onRunProbe(ch, m, 'thinking', lvl)"
                >
                  思考·{{ THINKING_LABELS[lvl] }}
                </button>

                <span
                  v-if="testStates[modelKey(ch.id, m.id)]?.runningKey"
                  class="tag"
                  role="status"
                  aria-live="polite"
                >
                  <span class="dot dot-live" aria-hidden="true"></span> 正在测试…
                </span>
                <span
                  v-else-if="testStates[modelKey(ch.id, m.id)]?.ok === true"
                  class="tag tag-brand num"
                  role="status"
                  aria-live="polite"
                >
                  {{ testStates[modelKey(ch.id, m.id)]?.label }}正常 · {{ testStates[modelKey(ch.id, m.id)]?.latencyMs }} ms
                </span>
                <span
                  v-else-if="testStates[modelKey(ch.id, m.id)]?.ok === false"
                  class="tag tag-danger num"
                  role="status"
                  aria-live="polite"
                >
                  测试失败 · {{ testStates[modelKey(ch.id, m.id)]?.latencyMs }} ms
                </span>
                <span v-else-if="!ch.hasKey" class="set-sub">请先配置密钥后再测试</span>
              </div>
            </div>
          </div>

          <div v-if="ch.models.length > 5" class="mdl-toggle-bar">
            <button type="button" class="btn btn-ghost btn-sm" @click="toggleChannelExpanded(ch)">
              {{ isChannelExpanded(ch) ? '收起' : `展开全部 ${ch.models.length} 个模型` }}
            </button>
          </div>

          <div class="ch-foot">
            <span class="set-sub">
              共 {{ ch.models.length }} 个模型 · {{ ch.models.filter((item) => item.enabled).length }} 个已启用
            </span>
            <div class="ctl-grp">
              <button
                type="button"
                class="btn btn-sm"
                :disabled="!canWrite || saving || !ch.hasKey"
                @click="openExistingFetch(ch)"
              >
                获取模型
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="!canWrite || saving"
                @click="openManualModelDrawer(ch)"
              >
                + 手动添加模型
              </button>
            </div>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.sec-block { display: flex; flex-direction: column; gap: 10px; }
.sec-hd {
  display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap;
  gap: 6px 10px; padding-bottom: 6px; border-bottom: 1px solid var(--yfn-border);
}
.sec-hd-left { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sec-title { margin: 0; font-size: var(--yfn-fs-lg); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.field-input {
  width: 100%; min-width: 0; height: var(--ac-ctrl-h); padding: 0 8px;
  border-radius: var(--yfn-radius-sm); border: 1px solid var(--yfn-border-control);
  background: var(--yfn-surface-pure); color: var(--yfn-text-primary); font-size: var(--yfn-fs-base);
}
.field-input:disabled {
  background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-muted); cursor: not-allowed;
}
.field-input.is-req { border-color: var(--yfn-warning-600); }
.sw {
  display: inline-flex; align-items: center; gap: 6px; border: 0; background: transparent;
  padding: 0; cursor: pointer; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary); white-space: nowrap;
}
.sw:disabled { cursor: not-allowed; opacity: 0.6; }
.sw-track {
  position: relative; width: 30px; height: 17px; border-radius: 999px;
  background: var(--yfn-border-strong); transition: background-color var(--yfn-dur-fast) var(--yfn-ease); flex: none;
}
.sw-thumb {
  position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%;
  background: var(--yfn-surface-pure); transition: transform var(--yfn-dur-fast) var(--yfn-ease);
}
.sw[aria-checked='true'] .sw-track { background: var(--yfn-primary-fill); }
.sw[aria-checked='true'] .sw-thumb { transform: translateX(13px); }
.sw[aria-checked='true'] .sw-lbl { color: var(--yfn-text-primary); }
.ch-stack { display: flex; flex-direction: column; gap: 10px; }
.ch-card {
  border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure); box-shadow: var(--yfn-shadow-panel); overflow: hidden;
}
.ch-card.is-disabled { background: var(--yfn-surface-subtle); }
.ch-card.is-new { border-color: var(--yfn-brand-600); }
.ch-hd {
  padding: 10px 12px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px;
}
.ch-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 220px; }
.ch-name-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.ch-name { font-size: var(--yfn-fs-md); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.ch-addr { color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); overflow-wrap: anywhere; word-break: break-word; }
.ch-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mdl-search-bar {
  padding: 8px 12px; border-bottom: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-subtle);
}
.mdl-list { display: flex; flex-direction: column; }
.mdl-list.is-expanded { max-height: 480px; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.mdl-toggle-bar {
  padding: 6px 12px; border-top: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-pure);
  display: flex; justify-content: center;
}
.mdl-row {
  padding: 10px 12px; border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; flex-direction: column; gap: 6px;
}
.mdl-row:last-child { border-bottom: 0; }
.mdl-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 10px; }
.mdl-id { font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); overflow-wrap: anywhere; word-break: break-word; }
.mdl-spec-line { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); display: flex; flex-wrap: wrap; gap: 4px 8px; }
.mdl-tests { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
.mdl-tests-lbl { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); margin-right: 2px; }
.mdl-edit-box {
  margin-top: 4px; padding: 10px; border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-border); background: var(--yfn-surface-subtle);
  display: flex; flex-direction: column; gap: 9px;
}
.ch-foot {
  padding: 8px 12px; border-top: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-subtle);
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 10px;
}
.chk {
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
  color: var(--yfn-text-body); font-size: var(--yfn-fs-xs); user-select: none;
}
.chk input { margin: 0; accent-color: var(--yfn-primary-fill); flex: none; }
.inline-form {
  padding: 12px; background: var(--yfn-surface-subtle); border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; flex-direction: column; gap: 10px;
}
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.form-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.form-field.is-full { grid-column: 1 / -1; }
.form-lbl {
  font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary);
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 6px;
}
.fetch-box {
  border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure); display: flex; flex-direction: column; overflow: hidden;
}
.fetch-bar {
  padding: 8px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; flex-direction: column; gap: 6px;
}
.fetch-bar-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.fetch-search { flex: 1 1 160px; }
.fetch-list { max-height: 232px; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; }
.fetch-item {
  padding: 7px 10px; border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; align-items: flex-start; gap: 8px; cursor: pointer;
}
.fetch-item:last-child { border-bottom: 0; }
.fetch-item:hover { background: var(--yfn-table-row-hover); }
.fetch-item.is-added { background: var(--yfn-surface-subtle); cursor: default; }
.fetch-item input { margin-top: 2px; accent-color: var(--yfn-primary-fill); flex: none; }
.fetch-item-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fetch-item-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 6px; }
.fetch-item-sub { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.manual-bar {
  padding: 8px 10px; border-top: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-subtle);
  display: flex; flex-direction: column; gap: 5px;
}
.manual-row { display: flex; align-items: center; gap: 6px; }
.manual-row .field-input { flex: 1 1 auto; }
.empty-box {
  padding: 20px 16px; border: 1px dashed var(--yfn-border-strong); border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure); display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
}
.set-head-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
@media (max-width: 600px) {
  .form-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
