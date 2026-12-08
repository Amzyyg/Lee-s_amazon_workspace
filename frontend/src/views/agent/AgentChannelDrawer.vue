<script setup lang="ts">
// Channel editor (add/edit). The typed API key lives only in this in-memory draft: never in storage, the URL, a prop that
// outlives the drawer or the saved settings. Blank key on an existing channel preserves the stored key.
// Model discovery and reference lookups are EXPLICIT button actions only; their results never save anything and are ignored
// (and aborted) when the draft identity (channel, address, protocol, key) changes or the drawer closes.
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { discoverAgentModels, lookupAgentRecommendation } from '../../api/agent'
import { t } from '../../i18n'
import { PROTOCOLS, type Channel, type ChannelWrite, type DiscoveredModel, type Protocol, type ReasoningMode, type Thinking } from '../../types/agent'
import {
  addDiscoveredModels,
  applyProtocol,
  applyReasoningMode,
  applyRecommendation,
  configuredModelIds,
  describeAgentError,
  discoveryBlocker,
  discoveryIdentity,
  discoveryRequest,
  draftFromChannel,
  draftToWrite,
  freshRecommendation,
  isAborted,
  LEVELS_BY_MODE,
  levelLabelKey,
  MAX_MODELS_PER_CHANNEL,
  modeLabelKey,
  MODES_BY_PROTOCOL,
  newChannelDraft,
  newModelDraft,
  protocolLabelKey,
  recKey,
  setModelLevels,
  validateChannelDraft,
  type ChannelDraft,
  type DraftIssue,
  type ModelDraft,
} from './agentModel'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import AgentNextIcon from './AgentNextIcon.vue'

type DiscoveryStatus = 'idle' | 'loading' | 'ready' | 'error'

const props=defineProps<{open:boolean;channel:Channel|null;busy:boolean;error:string;focusModelId?:string|null;newModel?:boolean}>()
const emit = defineEmits<{ 'update:open': [value: boolean]; submit: [value: ChannelWrite] }>()

const draft = ref<ChannelDraft>(newChannelDraft())
const issues = ref<DraftIssue[]>([])
const note = ref('')
const pane=ref<'channel'|'models'>('channel'), expandedUid=ref<number|null>(null)
const formId = useId()
const displayedModels = computed(() => draft.value.models.filter(model => model.uid === expandedUid.value))
const existingModelUids = ref<number[]>([])

const disc = reactive<{ status: DiscoveryStatus; models: DiscoveredModel[]; truncated: boolean; error: string; identity: string }>({
  status: 'idle',
  models: [],
  truncated: false,
  error: '',
  identity: '',
})
const picked = ref<string[]>([])
const filter = ref('')
const discNote = ref<{ type: 'success' | 'warning' | 'info'; text: string } | null>(null)
let discController: AbortController | null = null
const recControllers = new Map<number, AbortController>()

function resetDiscovery(): void {
  discController?.abort()
  discController = null
  disc.status = 'idle'
  disc.models = []
  disc.truncated = false
  disc.error = ''
  disc.identity = ''
  picked.value = []
  filter.value = ''
  discNote.value = null
}

function abortLookups(): void {
  for (const controller of recControllers.values()) controller.abort()
  recControllers.clear()
}

watch(
  () => props.open,
  (open) => {
    resetDiscovery()
    abortLookups()
    if (open) {
      draft.value = props.channel ? draftFromChannel(props.channel) : newChannelDraft()
      existingModelUids.value = props.channel ? draft.value.models.map(model => model.uid) : []
      // The approved channel form and single-model form are separate; adding a channel does not invent a blank model.
      if (!props.channel) draft.value.models = []
      pane.value = props.focusModelId || props.newModel ? 'models' : 'channel'
      if (props.newModel) draft.value.models.push(newModelDraft())
      expandedUid.value = props.newModel ? draft.value.models.at(-1)?.uid ?? null : draft.value.models.find(model=>model.id===props.focusModelId)?.uid ?? null
      issues.value = []
      note.value = ''
    } else {
      draft.value.apiKey = ''
    }
  },
  { immediate: true },
)

// Any change of what the result belongs to cancels an in-flight request and discards a shown list (never reused for another endpoint).
watch(
  () => discoveryIdentity(draft.value),
  (identity) => {
    if (disc.status === 'idle' || disc.identity === identity) return
    const hadList = disc.status === 'ready'
    resetDiscovery()
    if (hadList) discNote.value = { type: 'info', text: t('agent.discover.stale') }
  },
)

onBeforeUnmount(() => {
  resetDiscovery()
  abortLookups()
  draft.value.apiKey = ''
})

const visible = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
})
const title = computed(() => pane.value === 'models' ? (existingModelUids.value.includes(expandedUid.value ?? -1) ? '编辑对话模型' : '添加对话模型') : (draft.value.isNew ? t('agent.drawer.add') : t('agent.drawer.edit', { name: props.channel?.name ?? '' })))
const issueTexts = computed(() => issues.value.map((issue) => t(issue.key, issue.params)))
const atModelLimit = computed(() => draft.value.models.length >= MAX_MODELS_PER_CHANNEL)

const blocker = computed(() => discoveryBlocker(draft.value, props.channel))
const blockerText = computed(() => {
  switch (blocker.value) {
    case 'url':
      return t('agent.discover.needUrl')
    case 'key':
      return t('agent.discover.needKey')
    case 'keyChanged':
      return t('agent.discover.keyChanged')
    default:
      return draft.value.apiKey.trim() === '' ? t('agent.discover.stored') : ''
  }
})
const configured = computed(() => configuredModelIds(draft.value))
const visibleFound = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  if (needle === '') return disc.models
  return disc.models.filter((model) => model.id.toLowerCase().includes(needle) || model.name.toLowerCase().includes(needle))
})
const pickedModels = computed(() => disc.models.filter((model) => picked.value.includes(model.id) && !configured.value.has(model.id.trim())))

async function runDiscovery(): Promise<void> {
  if (props.busy || disc.status === 'loading' || blocker.value !== null) return
  discController?.abort()
  const controller = new AbortController()
  discController = controller
  const identity = discoveryIdentity(draft.value)
  disc.status = 'loading'
  disc.models = []
  disc.truncated = false
  disc.error = ''
  disc.identity = identity
  picked.value = []
  filter.value = ''
  discNote.value = null
  try {
    const result = await discoverAgentModels(discoveryRequest(draft.value), controller.signal)
    if (controller.signal.aborted || disc.identity !== identity) return
    disc.models = result.models
    disc.truncated = result.truncated
    disc.status = 'ready'
  } catch (caught) {
    if (controller.signal.aborted || disc.identity !== identity || isAborted(caught)) return
    disc.status = 'error'
    disc.error = describeAgentError(caught, 'agent.discover.failed')
  } finally {
    if (discController === controller) discController = null
  }
}

function addPicked(): void {
  if (pickedModels.value.length === 0) return
  const result = addDiscoveredModels(draft.value, pickedModels.value)
  if (!result.ok) {
    discNote.value = { type: 'warning', text: t('agent.discover.limit', { n: result.limit }) }
    return
  }
  picked.value = []
  issues.value = []
  discNote.value = {
    type: 'success',
    text: result.skipped > 0 ? t('agent.discover.addedSkipped', { n: result.added, skipped: result.skipped }) : t('agent.discover.added', { n: result.added }),
  }
}

function onProtocol(value: Protocol): void {
  const reset = applyProtocol(draft.value, value)
  abortLookups()
  for (const model of draft.value.models) model.recStatus = 'idle'
  note.value = reset > 0 ? t('agent.drawer.protocolReset', { n: reset }) : ''
}

function onMode(model: ModelDraft, value: ReasoningMode): void {
  applyReasoningMode(model, value)
}

function onLevels(model: ModelDraft, value: unknown): void {
  setModelLevels(model, Array.isArray(value) ? (value as Thinking[]) : [])
}

function toggleLevel(model: ModelDraft, level: Thinking, checked: boolean): void {
  onLevels(model, checked ? [...model.thinkingLevels, level] : model.thinkingLevels.filter(value => value !== level))
}

function onModelId(model: ModelDraft, value: string): void {
  model.id = value
  // A lookup (or its "no reference" outcome) belongs to the ID it was made for; a stale recommendation is hidden by recFor.
  recControllers.get(model.uid)?.abort()
  recControllers.delete(model.uid)
  model.recStatus = 'idle'
}

function addModel(): void {
  if (atModelLimit.value) return
  draft.value.models.push(newModelDraft())
  expandedUid.value=draft.value.models.at(-1)?.uid ?? null
  pane.value = 'models'
}

function removeModel(uid: number): void {
  recControllers.get(uid)?.abort()
  recControllers.delete(uid)
  draft.value.models = draft.value.models.filter((model) => model.uid !== uid)
  if (expandedUid.value === uid) { expandedUid.value = null; pane.value = 'channel' }
}

async function lookupReference(model: ModelDraft): Promise<void> {
  const id = model.id.trim()
  if (id === '' || model.recStatus === 'loading' || props.busy) return
  const protocol = draft.value.protocol
  const key = recKey(protocol, id)
  recControllers.get(model.uid)?.abort()
  const controller = new AbortController()
  recControllers.set(model.uid, controller)
  model.recStatus = 'loading'
  try {
    const found = await lookupAgentRecommendation(id, protocol, controller.signal)
    if (controller.signal.aborted) return
    if (recKey(draft.value.protocol, model.id) !== key) {
      model.recStatus = 'idle'
      return
    }
    model.rec = found
    model.recFor = found ? key : ''
    model.recStatus = found ? 'idle' : 'none'
  } catch (caught) {
    if (controller.signal.aborted || isAborted(caught)) return
    model.recStatus = 'error'
  } finally {
    if (recControllers.get(model.uid) === controller) recControllers.delete(model.uid)
  }
}

const safeSourceUrl = (url: string): string | null => (/^https:\/\/[^\s]+$/.test(url) ? url : null)
const number = (value: number): string => value.toLocaleString('en-US')

function submit(): void {
  if (props.busy) return
  issues.value = validateChannelDraft(draft.value)
  if (issues.value.length > 0) return
  emit('submit', draftToWrite(draft.value))
}

function close(): void {
  if (props.busy) return
  resetDiscovery()
  abortLookups()
  draft.value.apiKey = ''
  visible.value = false
}
</script>

<template>
  <AgentAssetDialog :open="visible" :title="title" :busy="busy" @close="close">
    <form :id="formId" data-agent="channel-editor" novalidate @submit.prevent="submit">
      <template v-if="pane==='channel'">
        <p class="fine">{{ t('agent.settings.noProbe') }} {{ t('agent.settings.noProbeDetail') }}</p>
        <AgentFormField v-slot="{id}" :label="t('agent.field.name')"><input :id="id" v-model="draft.name" class="input" maxlength="100" :placeholder="t('agent.field.nameHint')" :disabled="busy"/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.protocol')"><select :id="id" class="select" :value="draft.protocol" :disabled="busy" @change="onProtocol(($event.target as HTMLSelectElement).value as Protocol)"><option v-for="protocol in PROTOCOLS" :key="protocol" :value="protocol">{{ t(protocolLabelKey(protocol)) }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.baseUrl')" :hint="t('agent.field.baseUrlHint')"><input :id="id" v-model="draft.baseUrl" class="input" maxlength="500" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false" :disabled="busy"/></AgentFormField>
        <details class="advanced" :open="draft.isNew"><summary>凭据与启用状态</summary><div class="advanced-body">
          <AgentFormField v-slot="{id}" :label="t('agent.field.apiKey')" :hint="draft.isNew ? t('agent.field.keyNew') : t('agent.field.keyEdit')"><input :id="id" v-model="draft.apiKey" class="input" type="password" maxlength="4096" autocomplete="new-password" spellcheck="false" :placeholder="draft.isNew ? '' : t('agent.field.keyKeep',{mask:draft.maskedKey ?? ''})" :disabled="busy"/></AgentFormField>
          <label class="check-row"><input v-model="draft.enabled" type="checkbox" :disabled="busy"/>{{ t('agent.state.enabled') }}</label>
        </div></details>
        <details class="advanced"><summary>{{ t('agent.models.title') }} · {{ draft.models.length }} / {{ MAX_MODELS_PER_CHANNEL }}</summary><div class="advanced-body">
          <p class="fine">{{ t('agent.models.configNote') }}</p>
          <div v-for="(model,index) in draft.models" :key="model.uid" class="kv"><span class="mono">{{ model.name || model.id || t('agent.models.untitled',{n:index+1}) }}</span><button type="button" class="btn xs" :disabled="busy" @click="expandedUid=model.uid;pane='models'">编辑</button></div>
          <p v-if="!draft.models.length" class="fine">{{ t('agent.models.none') }}</p>
          <button type="button" class="btn sm" :disabled="busy || atModelLimit" @click="addModel"><AgentNextIcon name="plus" class="sm"/>{{ t('agent.models.add') }}</button>
        </div></details>
        <details class="advanced"><summary>{{ t('agent.discover.title') }}</summary><div class="advanced-body">
          <p class="fine">{{ t('agent.discover.hint') }}</p><p v-if="blockerText" class="fine" role="status">{{ blockerText }}</p>
          <button type="button" class="btn sm" :disabled="busy || blocker!==null || disc.status==='loading'" @click="runDiscovery">{{ disc.status==='loading' ? t('agent.discover.loading') : t('agent.discover.run') }}</button>
          <p v-if="disc.status==='error'" class="error-text" role="alert">{{ t('agent.discover.failed') }} {{ disc.error }}</p><p v-if="discNote" :class="discNote.type==='warning' ? 'error-text' : 'fine'" role="status">{{ discNote.text }}</p>
          <template v-if="disc.status==='ready'">
            <p v-if="disc.truncated" class="banner">{{ t('agent.discover.truncated') }}</p><p v-if="!disc.models.length" class="fine">{{ t('agent.discover.empty') }}</p>
            <template v-else>
              <p class="fine" role="status">{{ t('agent.discover.count',{n:disc.models.length}) }}</p>
              <AgentFormField v-slot="{id}" :label="t('agent.discover.filter')"><input :id="id" v-model="filter" class="input" type="search" :placeholder="t('agent.discover.filter')"/></AgentFormField>
              <p v-if="!visibleFound.length" class="fine">{{ t('agent.discover.noMatch') }}</p>
              <div v-else class="stack" role="group" :aria-label="t('agent.discover.listLabel')"><label v-for="found in visibleFound" :key="found.id" class="check-row"><input v-model="picked" type="checkbox" :value="found.id" :disabled="busy || configured.has(found.id.trim())"/><span class="mono">{{ found.id }}</span><span v-if="found.name && found.name!==found.id">{{ found.name }}</span><span v-if="configured.has(found.id.trim())" class="tag">{{ t('agent.discover.configured') }}</span><span v-if="found.recommendation" class="fine">{{ t('agent.models.ctxShort') }} {{ number(found.recommendation.contextWindow) }} · {{ t('agent.models.outShort') }} {{ number(found.recommendation.maxTokens) }}</span><span v-if="found.recommendation?.supportsImages" class="tag ok">{{ t('agent.models.imagesTag') }}</span></label></div>
              <div class="actions"><button type="button" class="btn primary sm" :disabled="busy || !pickedModels.length" @click="addPicked">{{ t('agent.discover.addSelected',{n:pickedModels.length}) }}</button><button type="button" class="btn sm" @click="resetDiscovery">{{ t('agent.discover.clear') }}</button></div>
            </template>
          </template>
        </div></details>
      </template>
      <template v-for="model in pane==='models' ? displayedModels : []" :key="model.uid">
        <AgentFormField v-slot="{id}" :label="t('agent.field.channel')"><select :id="id" class="select" disabled><option>{{ draft.name || t('agent.drawer.add') }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.modelId')"><input :id="id" class="input" :value="model.id" maxlength="200" :placeholder="t('agent.field.modelIdHint')" autocomplete="off" spellcheck="false" :disabled="busy" @input="onModelId(model,($event.target as HTMLInputElement).value)"/></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.field.contextWindow')"><input :id="id" v-model="model.contextWindow" class="input" inputmode="numeric" maxlength="10" :disabled="busy"/></AgentFormField>
        <div class="field" role="group" :aria-label="t('agent.field.levels')"><span class="lb">{{ t('agent.field.levels') }}</span><label v-for="level in LEVELS_BY_MODE[model.reasoningMode]" :key="level" class="check-row"><input type="checkbox" :checked="model.thinkingLevels.includes(level)" :disabled="busy || level==='auto'" @change="toggleLevel(model,level,($event.target as HTMLInputElement).checked)"/>{{ t(levelLabelKey(level)) }}</label><p class="hint">等级由推理协议限定；自动等级始终保留。协议可在高级配置中调整。</p></div>
        <details class="advanced"><summary>高级配置</summary><div class="advanced-body">
          <AgentFormField v-slot="{id}" :label="t('agent.field.modelName')"><input :id="id" v-model="model.name" class="input" maxlength="100" :placeholder="t('agent.field.modelNameHint')" :disabled="busy"/></AgentFormField>
          <AgentFormField v-slot="{id}" :label="t('agent.field.maxTokens')"><input :id="id" v-model="model.maxTokens" class="input" inputmode="numeric" maxlength="10" :disabled="busy"/></AgentFormField>
          <AgentFormField v-slot="{id}" :label="t('agent.field.reasoningMode')"><select :id="id" class="select" :value="model.reasoningMode" :disabled="busy" @change="onMode(model,($event.target as HTMLSelectElement).value as ReasoningMode)"><option v-for="mode in MODES_BY_PROTOCOL[draft.protocol]" :key="mode" :value="mode">{{ t(modeLabelKey(mode)) }}</option></select></AgentFormField>
          <label class="check-row"><input v-model="model.supportsImages" type="checkbox" :disabled="busy"/>{{ t('agent.field.supportsImages') }}</label><p class="hint">{{ t('agent.field.supportsImagesHint') }}</p>
          <label class="check-row"><input v-model="model.enabled" type="checkbox" :disabled="busy"/>{{ t('agent.state.enabled') }}</label>
          <button type="button" class="btn danger sm" :disabled="busy" :aria-label="t('agent.models.removeNamed',{name:model.id.trim() || model.name})" @click="removeModel(model.uid)">{{ t('agent.models.remove') }}</button><p class="fine">移除仅修改当前草稿，点击保存后才提交。</p>
        </div></details>
        <details class="advanced"><summary>{{ t('agent.rec.title') }}</summary><div class="advanced-body">
          <button type="button" class="btn sm" :disabled="busy || !model.id.trim() || model.recStatus==='loading'" @click="lookupReference(model)">{{ model.recStatus==='loading' ? t('agent.rec.lookupLoading') : t('agent.rec.lookup') }}</button>
          <p v-if="model.recStatus==='none'" class="fine" role="status">{{ t('agent.rec.none') }}</p><p v-else-if="model.recStatus==='error'" class="error-text" role="status">{{ t('agent.rec.failed') }}</p>
          <template v-if="freshRecommendation(model,draft.protocol)">
            <p class="fine">{{ freshRecommendation(model,draft.protocol)!.source }}</p>
            <div class="kv"><span>{{ t('agent.rec.matched') }}</span><code>{{ freshRecommendation(model,draft.protocol)!.modelId }}</code></div>
            <div class="kv"><span>{{ t('agent.rec.catalogContext') }}</span><b class="mono">{{ number(freshRecommendation(model,draft.protocol)!.contextWindow) }}</b></div>
            <div class="kv"><span>{{ t('agent.rec.catalogOutput') }}</span><b class="mono">{{ number(freshRecommendation(model,draft.protocol)!.catalogMaxOutput) }}</b></div>
            <div class="kv"><span>{{ t('agent.rec.suggested') }}</span><b class="mono">{{ number(freshRecommendation(model,draft.protocol)!.maxTokens) }}</b></div>
            <div class="kv"><span>{{ t('agent.rec.images') }}</span><span>{{ freshRecommendation(model,draft.protocol)!.supportsImages ? t('agent.rec.yes') : t('agent.rec.no') }}</span></div>
            <p class="fine">{{ freshRecommendation(model,draft.protocol)!.note }}</p><p class="fine">{{ t('agent.rec.disclaimer') }} <a v-if="safeSourceUrl(freshRecommendation(model,draft.protocol)!.sourceUrl)" class="link-btn" :href="safeSourceUrl(freshRecommendation(model,draft.protocol)!.sourceUrl)!" target="_blank" rel="noopener noreferrer">{{ t('agent.rec.source') }}</a></p>
            <button type="button" class="btn sm" :disabled="busy" @click="applyRecommendation(model,freshRecommendation(model,draft.protocol)!)">{{ t('agent.rec.apply') }}</button><p class="fine">{{ t('agent.rec.applyNote') }}</p>
          </template>
        </div></details>
      </template>
      <p v-if="note" class="banner info" role="status">{{ note }}</p>
      <div v-if="issueTexts.length" class="error-text" role="alert"><b>{{ t('agent.drawer.fixIssues') }}</b><ul><li v-for="(text,index) in issueTexts" :key="index">{{ text }}</li></ul></div>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    </form>
    <template #footer><button v-if="pane==='models'" type="button" class="btn" :disabled="busy" @click="pane='channel'">渠道配置</button><span v-if="pane==='models'" class="sp"/><button type="button" class="btn" :disabled="busy" @click="close">{{ t('agent.action.cancel') }}</button><button type="submit" :form="formId" class="btn primary" :disabled="busy">{{ busy ? t('agent.action.loading') : t('agent.action.save') }}</button></template>
  </AgentAssetDialog>
</template>
