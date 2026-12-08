<script setup lang="ts">
import { reconcileSwitch } from './agentPresentationSwitch'
// Agent model settings (M1): channels with 3 protocols, manually entered models, per-model reasoning capability, a global
// default for NEW conversations, and an explicit real-request test of the SAVED configuration.
// Reading or saving never calls a provider. API keys exist only inside the drawer draft; nothing is persisted in the browser.
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useId, watch } from 'vue'
import { fetchAgentSettings, saveAgentSettings, testAgentSelection } from '../../api/agent'
import AgentTopBar from './AgentTopBar.vue'
import { t } from '../../i18n'
import type { Channel, ChannelWrite, AgentModel, Selection, Settings, SettingsWrite, TestResult, Thinking } from '../../types/agent'
import AgentChannelDrawer from './AgentChannelDrawer.vue'
import AgentRunLimits from './AgentRunLimits.vue'
import {
  buildSettingsWrite,
  channelToWrite,
  defaultSelectionIssue,
  describeAgentError,
  enabledModels,
  isAborted,
  isConflict,
  levelLabelKey,
  levelsOf,
  modeLabelKey,
  protocolLabelKey,
  selectableChannels,
  selectionIssueKey,
  selectionLabel,
  withChannel,
  withChannelEnabled,
  withModelEnabled,
  withoutChannel,
} from './agentModel'
import { useAgentRunLimits } from './useAgentRunLimits'
import { nt } from './agentNextText'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentEmbeddingPanel from './AgentEmbeddingPanel.vue'
import { useAgentKnowledgeBase, type AgentKnowledgeBaseState } from './useAgentKnowledgeBase'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'

const props = withDefaults(defineProps<{ embedded?: boolean; current?: Selection | null; modelTab?: 'chat'|'embedding'; knowledgeBase?: AgentKnowledgeBaseState }>(), { embedded: false, current: null, modelTab: 'chat' })
const emit = defineEmits<{ back: []; changed: []; busy: [value: boolean]; openNav: []; tab: [value: 'chat'|'embedding'] }>()

interface TestState {
  pending: boolean
  result: TestResult | null
  error: string
}

const settings = shallowRef<Settings | null>(null)
const loading = ref(false)
const writing = ref(false)
const loadError = ref('')
const writeError = ref('')
const drawerOpen = ref(false)
const drawerError = ref('')
const editing = shallowRef<Channel | null>(null)
const defaultPick = reactive<{ channelId: string; modelId: string; thinkingLevel: Thinking }>({ channelId: '', modelId: '', thinkingLevel: 'auto' })
const tests = reactive<Record<string, TestState>>({})
const testLevel = reactive<Record<string, Thinking>>({})
const testingKey = ref<string | null>(null)
const settingsPanel=ref<'default'|'limits'|'add-model'|null>(null), editingModel=ref<string|null>(null)
const testTarget=shallowRef<{channel:Channel;model:AgentModel}|null>(null), removing=shallowRef<Channel|null>(null)
const standaloneTab=ref<'chat'|'embedding'>('chat'), standaloneKb=useAgentKnowledgeBase()
const embeddingState = computed(() => props.knowledgeBase ?? standaloneKb)
const activeTab = computed(() => props.embedded ? props.modelTab : standaloneTab.value)
const modelChannel = ref(''), creatingModel = ref(false), formId = useId(), standaloneNavOpen = ref(false)
function openModel(channel:Channel,model:AgentModel):void{openEdit(channel);editingModel.value=model.id}
function chooseDefault(channel:Channel,model:AgentModel):void{onPickChannel(channel.id);onPickModel(model.id);settingsPanel.value='default'}
function changeTab(tab:'chat'|'embedding'):void {
  if(props.embedded) emit('tab',tab); else standaloneTab.value=tab
  if(tab==='embedding' && !embeddingState.value.view.value && !embeddingState.value.loading.value) void embeddingState.value.load()
}
function prepareModel():void{modelChannel.value=channels.value[0]?.id ?? '';settingsPanel.value='add-model'}
function addModelToChannel():void {
  const channel=channels.value.find(item=>item.id===modelChannel.value)
  if(!channel || locked.value) return
  settingsPanel.value=null
  openEdit(channel)
  creatingModel.value=true
}

let readController: AbortController | null = null
let writeController: AbortController | null = null
let testController: AbortController | null = null

const channels = computed(() => settings.value?.channels ?? [])
const locked = computed(() => loading.value || writing.value || testingKey.value !== null)
watch(locked, value => emit('busy', value), { immediate: true })
const usable = computed(() => selectableChannels(channels.value))
const pickChannel = computed(() => usable.value.find((channel) => channel.id === defaultPick.channelId))
const pickModels = computed(() => enabledModels(pickChannel.value))
const pickLevels = computed(() => levelsOf(channels.value, defaultPick.channelId, defaultPick.modelId))
const currentDefault = computed(() => settings.value?.defaultSelection ?? null)
const currentDefaultLabel = computed(() => (currentDefault.value ? selectionLabel(channels.value, currentDefault.value) : ''))
/** Workspace Next: the composer's CURRENT selection, shown apart from the saved default for new conversations (display only). */
const currentPickLabel = computed(() => (props.current && props.current.channelId && props.current.modelId ? `${selectionLabel(channels.value, props.current)} · ${t(levelLabelKey(props.current.thinkingLevel))}` : ''))
const pickComplete = computed(() => defaultPick.channelId !== '' && defaultPick.modelId !== '' && pickModels.value.some((model) => model.id === defaultPick.modelId))
const pickChanged = computed(() => {
  const current = currentDefault.value
  return !current || current.channelId !== defaultPick.channelId || current.modelId !== defaultPick.modelId || current.thinkingLevel !== defaultPick.thinkingLevel
})
// Execution limits keep their own draft: it is only sent by their explicit save and never rides along with channel/default writes.
const limits = useAgentRunLimits(settings, locked, persist)

const testKey = (channelId: string, modelId: string): string => `${channelId}\u0000${modelId}`
const number = (value: number): string => value.toLocaleString('en-US')

function syncPick(): void {
  const current = settings.value?.defaultSelection ?? null
  defaultPick.channelId = current?.channelId ?? ''
  defaultPick.modelId = current?.modelId ?? ''
  defaultPick.thinkingLevel = current?.thinkingLevel ?? 'auto'
}

function clearTests(): void {
  for (const key of Object.keys(tests)) delete tests[key]
}

async function load(): Promise<void> {
  readController?.abort()
  const active = new AbortController()
  readController = active
  loading.value = true
  try {
    const result = await fetchAgentSettings(active.signal)
    if (active.signal.aborted) return
    settings.value = result
    loadError.value = ''
    syncPick()
    limits.sync()
    clearTests()
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    loadError.value = describeAgentError(caught, 'agent.settings.loadFailed')
  } finally {
    if (readController === active) loading.value = false
  }
}

/** Manual reload: also drops the limits section's stale save/error messages (its draft is replaced by the stored values). */
function reload(): Promise<void> {
  limits.clearMessages()
  return load()
}

/** One settings save (never retried automatically). Resolves true only when the service accepted and returned the new revision. */
async function persist(body: SettingsWrite, onError: (message: string) => void): Promise<boolean> {
  if (writing.value || testingKey.value !== null) return false
  writeController?.abort()
  const active = new AbortController()
  writeController = active
  writing.value = true
  try {
    const result = await saveAgentSettings(body, active.signal)
    if (active.signal.aborted) return false
    // An unsaved limits draft survives channel/default saves (their bodies carry no runLimits); a limits save replaces it.
    const keepLimitsDraft = limits.dirty.value && body.runLimits === undefined
    settings.value = result
    loadError.value = ''
    syncPick()
    if (!keepLimitsDraft) limits.sync()
    clearTests()
    emit('changed')
    return true
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return false
    onError(describeAgentError(caught, 'agent.settings.saveFailed'))
    // A stale revision means another tab/process changed the configuration: show the fresh state, never merge silently.
    if (isConflict(caught)) void load()
    return false
  } finally {
    if (writeController === active) writing.value = false
  }
}

function writeWith(next: ChannelWrite[], defaultSelection: Selection | null): SettingsWrite | null {
  const current = settings.value
  if (!current) return null
  return buildSettingsWrite(current.revision, next, defaultSelection)
}

/** Blocks a change that would leave the global default unusable; the user must replace or clear the default first. */
function defaultBlock(next: ChannelWrite[]): string {
  const current = settings.value
  if (!current) return ''
  const issue = defaultSelectionIssue(next, current.channels, current.defaultSelection)
  return issue ? t('agent.settings.defaultBlocked', { reason: t(selectionIssueKey(issue)) }) : ''
}

function openAdd(): void {
  if (locked.value) return
  editingModel.value=null
  creatingModel.value=false
  editing.value = null
  drawerError.value = ''
  drawerOpen.value = true
}

function openEdit(channel: Channel): void {
  if (locked.value) return
  editingModel.value=null
  creatingModel.value=false
  editing.value = channel
  drawerError.value = ''
  drawerOpen.value = true
}

async function submitChannel(write: ChannelWrite): Promise<void> {
  const current = settings.value
  if (!current) return
  const next = withChannel(current.channels, write)
  const blocked = defaultBlock(next)
  if (blocked) {
    drawerError.value = blocked
    return
  }
  drawerError.value = ''
  const body = writeWith(next, current.defaultSelection)
  if (body && (await persist(body, (message) => (drawerError.value = message)))) drawerOpen.value = false
}

async function applyChange(next: ChannelWrite[]): Promise<void> {
  const current = settings.value
  if (!current || locked.value) return
  writeError.value = defaultBlock(next)
  if (writeError.value) return
  const body = writeWith(next, current.defaultSelection)
  if (body) await persist(body, (message) => (writeError.value = message))
}

const toggleChannel = (channel: Channel, enabled: boolean): Promise<void> => applyChange(withChannelEnabled(channels.value, channel.id, enabled))
const toggleModel = (channel: Channel, model: AgentModel, enabled: boolean): Promise<void> =>
  applyChange(withModelEnabled(channels.value, channel.id, model.id, enabled))
const removeChannel = (channel: Channel): Promise<void> => applyChange(withoutChannel(channels.value, channel.id))

async function saveDefault(): Promise<void> {
  const current = settings.value
  if (!current || locked.value || !pickComplete.value) return
  writeError.value = ''
  const next = current.channels.map(channelToWrite)
  const body = writeWith(next, { channelId: defaultPick.channelId, modelId: defaultPick.modelId, thinkingLevel: defaultPick.thinkingLevel })
  if (body) await persist(body, (message) => (writeError.value = message))
}

async function clearDefault(): Promise<void> {
  const current = settings.value
  if (!current || locked.value) return
  writeError.value = ''
  const next = current.channels.map(channelToWrite)
  const body = writeWith(next, null)
  if (body) await persist(body, (message) => (writeError.value = message))
}

function onPickChannel(channelId: string): void {
  defaultPick.channelId = channelId
  const first = enabledModels(usable.value.find((channel) => channel.id === channelId))[0]
  defaultPick.modelId = first?.id ?? ''
  defaultPick.thinkingLevel = 'auto'
}

function onPickModel(modelId: string): void {
  defaultPick.modelId = modelId
  if (!levelsOf(channels.value, defaultPick.channelId, modelId).includes(defaultPick.thinkingLevel)) defaultPick.thinkingLevel = 'auto'
}

async function runTest(channel: Channel, model: AgentModel): Promise<void> {
  if (locked.value) return
  const key = testKey(channel.id, model.id)
  const level = testLevel[key] ?? 'auto'
  testController?.abort()
  const active = new AbortController()
  testController = active
  testingKey.value = key
  tests[key] = { pending: true, result: null, error: '' }
  try {
    const result = await testAgentSelection({ channelId: channel.id, modelId: model.id, thinkingLevel: level }, active.signal)
    if (active.signal.aborted) return
    tests[key] = { pending: false, result, error: '' }
  } catch (caught) {
    if (active.signal.aborted || isAborted(caught)) return
    tests[key] = { pending: false, result: null, error: describeAgentError(caught, 'agent.test.failed') }
  } finally {
    if (testController === active) testingKey.value = null
  }
}

onMounted(() => {
  void load()
})
onBeforeUnmount(() => {
  readController?.abort()
  writeController?.abort()
  testController?.abort()
  standaloneKb.dispose()
  editing.value = null
})
</script>

<template>
  <div :class="embedded ? 'workspace-stage' : 'ap'" data-agent="settings-workspace">
    <component :is="embedded ? 'section' : AgentTopBar" v-bind="embedded ? {class:'view asset'} : {}" :title="nt('models')" current="settings" :nav-open="standaloneNavOpen" @update:nav-open="standaloneNavOpen=$event">
      <header class="topbar" data-agent="settings-bar"><button type="button" class="icon-btn only-narrow" :aria-label="nt('openNav')" @click="embedded ? emit('openNav') : standaloneNavOpen=true"><AgentNextIcon name="menu"/></button><div class="tb-title"><h1>模型设置</h1><span class="tb-sub">{{ channels.reduce((sum,ch)=>sum+ch.models.length,0) }} 个对话模型 · {{ channels.length }} 个渠道</span></div><div class="tb-actions">
        <template v-if="activeTab==='chat'"><button type="button" class="btn sm" :disabled="locked || !settings" aria-label="添加渠道" title="添加渠道" data-agent="channel-add" @click="openAdd"><AgentNextIcon name="plus" class="sm"/><span class="hide-sm">添加渠道</span></button><button type="button" class="btn primary sm" :disabled="locked || !settings" data-agent="model-add" @click="prepareModel"><AgentNextIcon name="plus" class="sm"/>添加模型</button></template>
        <details class="top-menu"><summary class="icon-btn" aria-label="更多模型设置"><AgentNextIcon name="more"/></summary><div class="top-menu-body"><button type="button" class="btn sm" :disabled="locked" @click="reload">{{ t('agent.action.reload') }}</button><button type="button" class="btn sm" :disabled="!settings" @click="settingsPanel='default'">默认设置</button><button type="button" class="btn sm" :disabled="!settings" @click="settingsPanel='limits'">执行限制<span v-if="limits.dirty.value"> · 未保存</span></button><button v-if="embedded" type="button" class="btn sm" @click="emit('back')">{{ t('agent.settings.toChat') }}</button></div></details>
      </div></header>
      <div class="asset-scroll"><div id="agent-settings-main" class="asset-inner" tabindex="-1">
        <div class="tabbar" role="tablist" aria-label="模型类型"><button type="button" role="tab" :id="`${formId}-chat`" :aria-selected="activeTab==='chat'" :aria-controls="`${formId}-panel`" :tabindex="activeTab==='chat' ? 0 : -1" @click="changeTab('chat')">对话模型</button><button type="button" role="tab" :id="`${formId}-embedding`" :aria-selected="activeTab==='embedding'" :aria-controls="`${formId}-panel`" :tabindex="activeTab==='embedding' ? 0 : -1" @click="changeTab('embedding')">向量模型（Embedding）</button></div>
        <div :id="`${formId}-panel`" role="tabpanel" :aria-labelledby="`${formId}-${activeTab}`">
          <AgentEmbeddingPanel v-show="activeTab==='embedding'" :state="embeddingState" catalog/>
          <div v-show="activeTab==='chat'">
            <div class="banner info"><AgentNextIcon name="info"/><span>{{ t('agent.settings.noProbe') }} {{ t('agent.settings.noProbeDetail') }} 价格与未测延迟显示为「—」。</span></div>
            <p v-if="writeError" class="error-text" role="alert">{{ writeError }}</p>
            <div v-if="loadError && !settings" class="empty" role="alert"><h2>{{ t('agent.settings.unavailable') }}</h2><p>{{ loadError }}</p><button type="button" class="btn" :disabled="loading" @click="load">{{ t('agent.action.retry') }}</button></div><div v-else-if="loading && !settings" class="empty" role="status">{{ t('agent.action.loading') }}</div>
            <template v-if="settings">
              <p v-if="loadError" class="banner" role="status">{{ t('agent.settings.staleTitle') }} {{ loadError }}</p>
              <div class="sec-h"><h2>渠道</h2><p>{{ channels.length }} 个</p></div>
              <div v-if="channels.length" class="tbl-card" data-agent="channel-cards"><table class="tbl settings-tbl"><thead><tr><th scope="col">渠道</th><th scope="col">地址</th><th scope="col">凭据</th><th scope="col" class="r">模型</th><th scope="col">启用</th><th scope="col" class="r">操作</th></tr></thead><tbody><tr v-for="channel in channels" :key="channel.id" :aria-label="channel.name">
                <td><div class="cell-id"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="layers"/></span><div class="a-ttl"><b>{{ channel.name }}</b><code>{{ t(protocolLabelKey(channel.protocol)) }}</code></div></div></td>
                <td><span class="cell-url">{{ channel.baseUrl }}</span></td><td>{{ channel.hasKey ? channel.maskedKey ?? '••••••••' : t('agent.channel.keyMissing') }}</td><td class="num r">{{ channel.models.length }}</td>
                <td><div class="cell-tags"><label class="switch"><input type="checkbox" role="switch" :checked="channel.enabled" :disabled="locked" :aria-label="`${t('agent.channel.toggle')}: ${channel.name}`" @change="reconcileSwitch($event,()=>channels.find(value=>value.id===channel.id)?.enabled ?? false,value=>toggleChannel(channel,value))"/><span class="tr"/></label><span class="fine">{{ channel.enabled ? t('agent.state.enabled') : t('agent.state.disabled') }}</span></div></td>
                <td><div class="cell-acts"><button type="button" class="btn xs" :disabled="locked" @click="openEdit(channel)">{{ t('agent.action.edit') }}</button><button type="button" class="btn xs danger" :disabled="locked" :aria-label="`${t('agent.action.remove')}: ${channel.name}`" @click="removing=channel">{{ t('agent.action.remove') }}</button></div></td>
              </tr></tbody></table></div><p v-else class="empty">{{ t('agent.settings.empty') }} · {{ t('agent.settings.emptyDetail') }}</p>
              <div class="sec-h"><h2>对话模型</h2><p>默认模型用于新对话；「当前」是输入框正在使用的模型</p></div>
              <p v-if="currentPickLabel" class="fine" data-agent="settings-current-pick">{{ nt('modelsCurrent') }}：{{ currentPickLabel }}</p>
              <div class="tbl-card" data-agent="model-cards"><table class="tbl settings-tbl"><thead><tr><th scope="col">对话模型</th><th scope="col" class="r">上下文 / 输出</th><th scope="col">思考等级</th><th scope="col">推理 / 图片</th><th scope="col" class="r">价格 / 延迟</th><th scope="col">启用</th><th scope="col" class="r">操作</th></tr></thead><tbody><template v-for="channel in channels" :key="channel.id"><template v-for="model in channel.models" :key="`${channel.id}:${model.id}`"><tr>
                <td><div class="cell-id"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="model"/></span><div class="a-ttl"><b class="mono" :title="model.id">{{ model.name }}</b><code>{{ channel.name }}</code></div><span v-if="currentDefault?.channelId===channel.id && currentDefault?.modelId===model.id" class="tag ok" :title="nt('modelsDefault')">默认</span><span v-if="current?.channelId===channel.id && current?.modelId===model.id" class="tag accent" :title="nt('modelsCurrent')">当前</span></div></td>
                <td class="num r">{{ number(model.contextWindow) }} / {{ number(model.maxTokens) }}</td><td>{{ model.thinkingLevels.map(level=>t(levelLabelKey(level))).join(' / ') }}</td>
                <td><div class="cell-tags"><span class="tag">{{ t(modeLabelKey(model.reasoningMode)) }}</span><span v-if="model.supportsImages" class="tag ok">{{ t('agent.models.imagesTag') }}</span></div></td><td class="num r">— / {{ tests[testKey(channel.id,model.id)]?.result ? `${tests[testKey(channel.id,model.id)]!.result!.elapsedMs} ms` : '—' }}</td>
                <td><label class="switch-lbl"><span class="switch"><input type="checkbox" role="switch" :checked="model.enabled" :disabled="locked" :aria-label="`${t('agent.models.toggle')}: ${model.name}`" @change="reconcileSwitch($event,()=>channels.find(value=>value.id===channel.id)?.models.find(value=>value.id===model.id)?.enabled ?? false,value=>toggleModel(channel,model,value))"/><span class="tr"/></span><span class="fine">{{ model.enabled ? t('agent.state.enabled') : t('agent.state.disabled') }}</span></label></td>
                <td><div class="cell-acts"><button type="button" class="btn xs" :disabled="locked || !channel.enabled || !model.enabled || !channel.hasKey" @click="chooseDefault(channel,model)">设为默认</button><button type="button" class="btn xs" :disabled="locked" @click="openModel(channel,model)">编辑</button><button type="button" class="btn xs" :disabled="locked || !channel.enabled || !model.enabled || !channel.hasKey" @click="testTarget={channel,model}">测试…</button></div></td>
              </tr><tr v-if="tests[testKey(channel.id,model.id)]?.error" class="row-error"><td colspan="7"><p class="error-text" role="status">{{ tests[testKey(channel.id,model.id)]!.error }}</p></td></tr></template></template></tbody></table></div>
            </template>
          </div>
        </div>
      </div></div>
    </component>
    <AgentAssetDialog :open="settingsPanel==='default'" :title="t('agent.default.title')" :busy="locked" @close="settingsPanel=null">
      <p class="fine">{{ t('agent.default.note') }}</p><p class="banner info">{{ currentDefault ? `${currentDefaultLabel} · ${t(levelLabelKey(currentDefault.thinkingLevel))}` : t('agent.default.none') }}</p><p v-if="writeError" class="error-text" role="alert">{{ writeError }}</p>
      <form v-if="usable.length" :id="`${formId}-default`" @submit.prevent="saveDefault">
        <AgentFormField v-slot="{id}" :label="t('agent.field.channel')"><select :id="id" class="select" :value="defaultPick.channelId" :disabled="locked" @change="onPickChannel(($event.target as HTMLSelectElement).value)"><option value="" disabled>{{ t('agent.default.choose') }}</option><option v-for="channel in usable" :key="channel.id" :value="channel.id">{{ channel.name }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.model')"><select :id="id" class="select" :value="defaultPick.modelId" :disabled="locked || !pickChannel" @change="onPickModel(($event.target as HTMLSelectElement).value)"><option value="" disabled>{{ t('agent.default.choose') }}</option><option v-for="model in pickModels" :key="model.id" :value="model.id">{{ model.name }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.thinking')"><select :id="id" v-model="defaultPick.thinkingLevel" class="select" :disabled="locked || !pickComplete"><option v-for="level in pickLevels" :key="level" :value="level">{{ t(levelLabelKey(level)) }}</option></select></AgentFormField>
      </form><p v-else class="empty">{{ t('agent.default.noUsable') }}</p>
      <template #footer><button type="button" class="btn danger" :disabled="locked || !currentDefault" @click="clearDefault">{{ t('agent.default.clear') }}</button><span class="sp"/><button type="button" class="btn" :disabled="locked" @click="settingsPanel=null">取消</button><button type="submit" :form="`${formId}-default`" class="btn primary" :disabled="locked || !pickComplete || !pickChanged">{{ t('agent.default.save') }}</button></template>
    </AgentAssetDialog>
    <AgentAssetDialog :open="settingsPanel==='add-model'" title="添加对话模型" :busy="locked" @close="settingsPanel=null"><template v-if="channels.length"><AgentFormField v-slot="{id}" label="渠道"><select :id="id" v-model="modelChannel" class="select" :disabled="locked"><option v-for="channel in channels" :key="channel.id" :value="channel.id">{{ channel.name }}</option></select></AgentFormField><p class="fine">选择渠道后编辑模型，只有明确保存才会提交。</p></template><p v-else>请先添加一个对话渠道。</p><template #footer><button type="button" class="btn" @click="settingsPanel=null">取消</button><button v-if="channels.length" type="button" class="btn primary" :disabled="locked || !modelChannel" @click="addModelToChannel">继续</button><button v-else type="button" class="btn primary" :disabled="locked" @click="settingsPanel=null;openAdd()">添加渠道</button></template></AgentAssetDialog>
    <AgentAssetDialog :open="settingsPanel==='limits'" title="执行限制" :busy="locked" @close="settingsPanel=null"><AgentRunLimits v-if="settings" :draft="limits.draft" :saved-limits="settings.runLimits" :issues="limits.issues.value" :dirty="limits.dirty.value" :saving="limits.saving.value" :can-save="limits.canSave.value" :locked="locked" :error="limits.error.value" :saved-ok="limits.saved.value" @value="limits.setValue" @unlimited="limits.setUnlimited" @save="limits.save" @restore="limits.restoreDefaults"/></AgentAssetDialog>
    <AgentAssetDialog :open="testTarget!==null" title="真实模型测试" :busy="locked" @close="testTarget=null"><template v-if="testTarget"><p class="banner">{{ t('agent.test.hint') }} 本操作会向已保存的渠道发送真实请求，可能计费。</p><p>{{ testTarget.channel.name }} / {{ testTarget.model.name }}</p><AgentFormField v-slot="{id}" :label="t('agent.field.thinking')"><select :id="id" v-model="testLevel[testKey(testTarget.channel.id,testTarget.model.id)]" class="select" :disabled="locked"><option :value="undefined">自动</option><option v-for="level in testTarget.model.thinkingLevels" :key="level" :value="level">{{ t(levelLabelKey(level)) }}</option></select></AgentFormField><div v-if="tests[testKey(testTarget.channel.id,testTarget.model.id)]" role="status"><template v-if="tests[testKey(testTarget.channel.id,testTarget.model.id)]!.pending">{{ t('agent.test.pending') }}</template><template v-else-if="tests[testKey(testTarget.channel.id,testTarget.model.id)]!.result"><p>{{ t('agent.test.ok',{ms:tests[testKey(testTarget.channel.id,testTarget.model.id)]!.result!.elapsedMs}) }} · {{ tests[testKey(testTarget.channel.id,testTarget.model.id)]!.result!.toolCallVerified ? t('agent.test.toolOk') : t('agent.test.toolNo') }}</p><p>{{ tests[testKey(testTarget.channel.id,testTarget.model.id)]!.result!.text }}</p></template><p v-else class="error-text">{{ tests[testKey(testTarget.channel.id,testTarget.model.id)]!.error }}</p></div></template><template #footer><button type="button" class="btn" :disabled="locked" @click="testTarget=null">取消</button><button type="button" class="btn primary" data-agent="model-test-confirm" :disabled="locked || !testTarget" @click="testTarget && runTest(testTarget.channel,testTarget.model)">确认发送测试</button></template></AgentAssetDialog>
    <AgentAssetDialog :open="removing!==null" title="移除渠道" :busy="locked" @close="removing=null"><p>{{ removing ? t('agent.channel.removeConfirm',{name:removing.name}) : '' }}</p><template #footer><button type="button" class="btn" :disabled="locked" @click="removing=null">取消</button><button type="button" class="btn danger" :disabled="locked" @click="removing && removeChannel(removing);removing=null">确认移除</button></template></AgentAssetDialog>
    <AgentChannelDrawer v-model:open="drawerOpen" :channel="editing" :focus-model-id="editingModel" :new-model="creatingModel" :busy="writing" :error="drawerError" @submit="submitChannel"/>
  </div>
</template>
