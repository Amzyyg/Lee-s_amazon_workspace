<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import ConsoleChannelsPanel from './ConsoleChannelsPanel.vue'
import McpSettings from './McpSettings.vue'
import {
  THINKING_LABELS,
  reloadActiveConsole,
  type AgentId,
  type AgentSettingsEntry,
  type ConsoleModel,
  type ConsoleSettings,
  type EffectiveRun,
  type ModelChoice,
  type ProbeResult,
  type ThinkingLevel,
} from './useAgentConsole'

const props = withDefaults(
  defineProps<{
    activeAgent: AgentId
    tab: 'agent' | 'global'
    models: readonly ConsoleModel[]
    settings: ConsoleSettings | null
    effective: Record<AgentId, EffectiveRun | null>
    saving: boolean
    error: string
    probing?: boolean
    probeResult?: ProbeResult | null
    probeTarget?: ModelChoice | null
    preserveDraft?: boolean
  }>(),
  {
    probing: false,
    probeResult: null,
    probeTarget: null,
    preserveDraft: false,
  },
)

const emit = defineEmits<{
  (e: 'update:tab', value: 'agent' | 'global'): void
  (
    e: 'save',
    payload: {
      revision: number
      global: AgentSettingsEntry
      agents: Record<AgentId, AgentSettingsEntry>
    },
  ): void
  (e: 'close'): void
  (e: 'probe', choice: ModelChoice): void
}>()

const AGENT_NAMES: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: 'VOC 分析',
}

const VALUE_SEP = '\u0000'
const tabRefs = ref<Record<'agent' | 'global', HTMLButtonElement | null>>({
  agent: null,
  global: null,
})

function cloneEntry(entry?: AgentSettingsEntry | null): AgentSettingsEntry {
  return {
    model: entry?.model ? { channel: entry.model.channel, model: entry.model.model } : null,
    thinking: entry?.thinking ?? null,
  }
}

const draftGlobal = ref<AgentSettingsEntry>(cloneEntry(props.settings?.global))
const draftAgents = ref<Record<AgentId, AgentSettingsEntry>>({
  category: cloneEntry(props.settings?.agents.category),
  product: cloneEntry(props.settings?.agents.product),
  voc: cloneEntry(props.settings?.agents.voc),
})

let skipNextSettingsReset = false

watch(
  () => props.settings,
  (next) => {
    if (skipNextSettingsReset && next) {
      skipNextSettingsReset = false
      return
    }
    if (props.preserveDraft && next) return
    draftGlobal.value = cloneEntry(next?.global)
    draftAgents.value = {
      category: cloneEntry(next?.agents.category),
      product: cloneEntry(next?.agents.product),
      voc: cloneEntry(next?.agents.voc),
    }
  },
  { immediate: true },
)

async function onChannelsChanged(): Promise<void> {
  const keepDraft = isDirty.value
  if (keepDraft) skipNextSettingsReset = true
  try {
    await reloadActiveConsole()
    await nextTick()
  } finally {
    if (keepDraft) skipNextSettingsReset = false
  }
}

const visibleProbeResult = computed<ProbeResult | null>(() => {
  if (!props.probeResult || !props.probeTarget) return null
  return sameChoice(currentChoice.value, props.probeTarget) ? props.probeResult : null
})

function encodeChoice(channel: string, model: string): string {
  return `${channel}${VALUE_SEP}${model}`
}

function decodeChoice(raw: string): ModelChoice | null {
  const idx = raw.indexOf(VALUE_SEP)
  if (idx <= 0) return null
  return { channel: raw.slice(0, idx), model: raw.slice(idx + 1) }
}

function sameChoice(a: ModelChoice | null, b: ModelChoice | null): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.channel === b.channel && a.model === b.model
}

function sameEntry(a: AgentSettingsEntry, b: AgentSettingsEntry): boolean {
  return sameChoice(a.model, b.model) && a.thinking === b.thinking
}

const activeAgentName = computed(() => AGENT_NAMES[props.activeAgent])
const canWrite = computed(() => Boolean(props.settings?.writable))

const groupedModels = computed<Array<{ channel: string; items: ConsoleModel[] }>>(() => {
  const map = new Map<string, ConsoleModel[]>()
  for (const m of props.models) {
    const list = map.get(m.channel) ?? []
    list.push(m)
    map.set(m.channel, list)
  }
  return Array.from(map.entries()).map(([channel, items]) => ({ channel, items }))
})

const builtinModel = computed<ConsoleModel | null>(
  () => props.models.find((m) => m.ready) ?? props.models[0] ?? null,
)

function findModel(choice: ModelChoice | null): ConsoleModel | null {
  if (!choice) return null
  return props.models.find((m) => m.channel === choice.channel && m.model === choice.model) ?? null
}

const activeAgentDraft = computed(() => draftAgents.value[props.activeAgent])

const resolvedGlobalChoice = computed<ModelChoice | null>(() => {
  if (draftGlobal.value.model) return draftGlobal.value.model
  if (builtinModel.value) {
    return { channel: builtinModel.value.channel, model: builtinModel.value.model }
  }
  return null
})

const resolvedAgentChoice = computed<ModelChoice | null>(() => {
  if (activeAgentDraft.value.model) return activeAgentDraft.value.model
  if (resolvedGlobalChoice.value) return resolvedGlobalChoice.value
  const eff = props.effective[props.activeAgent]
  return eff ? { channel: eff.channel, model: eff.model } : null
})

const currentChoice = computed<ModelChoice | null>(() =>
  props.tab === 'global' ? resolvedGlobalChoice.value : resolvedAgentChoice.value,
)

const currentModelObj = computed<ConsoleModel | null>(() => findModel(currentChoice.value))

const currentChoiceMissing = computed(
  () => currentChoice.value !== null && currentModelObj.value === null,
)

const currentChoiceUnavailable = computed(
  () => currentChoice.value !== null && (!currentModelObj.value || !currentModelObj.value.ready),
)

const currentSelectValue = computed(() => {
  if (props.tab === 'global' && draftGlobal.value.model === null) return ''
  return currentChoice.value ? encodeChoice(currentChoice.value.channel, currentChoice.value.model) : ''
})

const supportedThinking = computed<ThinkingLevel[]>(() => currentModelObj.value?.thinking ?? [])

const resolvedGlobalThinking = computed<ThinkingLevel | null>(() => {
  const allowed = findModel(resolvedGlobalChoice.value)?.thinking ?? []
  if (allowed.length === 0) return null
  const saved = draftGlobal.value.thinking
  if (saved && allowed.includes(saved)) return saved
  return allowed.includes('low') ? 'low' : allowed[0] ?? null
})

const resolvedAgentThinking = computed<ThinkingLevel | null>(() => {
  const allowed = findModel(resolvedAgentChoice.value)?.thinking ?? []
  if (allowed.length === 0) return null
  const saved = activeAgentDraft.value.thinking ?? draftGlobal.value.thinking
  if (saved && allowed.includes(saved)) return saved
  return allowed.includes('low') ? 'low' : allowed[0] ?? null
})

const currentThinking = computed<ThinkingLevel | null>(() =>
  props.tab === 'global' ? resolvedGlobalThinking.value : resolvedAgentThinking.value,
)

const hasAgentOverride = computed(
  () => activeAgentDraft.value.model !== null || activeAgentDraft.value.thinking !== null,
)

const isDirty = computed(() => {
  if (!props.settings) return false
  if (!sameEntry(draftGlobal.value, props.settings.global)) return true
  const ids: AgentId[] = ['category', 'product', 'voc']
  return ids.some((id) => !sameEntry(draftAgents.value[id], props.settings!.agents[id]))
})

const canProbe = computed(
  () =>
    !props.probing &&
    currentChoice.value !== null &&
    currentModelObj.value !== null &&
    currentModelObj.value.ready,
)

const builtinModelLabel = computed(() =>
  builtinModel.value ? `${builtinModel.value.channel} / ${builtinModel.value.model}` : '未知',
)

function selectTab(next: 'agent' | 'global'): void {
  if (props.tab !== next) emit('update:tab', next)
}

async function onTabKeydown(event: KeyboardEvent): Promise<void> {
  let next: 'agent' | 'global' | null = null
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    next = props.tab === 'agent' ? 'global' : 'agent'
  } else if (event.key === 'Home') {
    next = 'agent'
  } else if (event.key === 'End') {
    next = 'global'
  }
  if (!next) return
  event.preventDefault()
  selectTab(next)
  await nextTick()
  tabRefs.value[next]?.focus()
}

function adjustThinkingForModel(
  thinking: ThinkingLevel | null,
  model: ConsoleModel | null,
): ThinkingLevel | null {
  if (thinking === null || !model) return thinking
  if (model.thinking.length === 0) return null
  return model.thinking.includes(thinking) ? thinking : model.thinking[0] ?? null
}

function onModelChange(event: Event): void {
  if (!canWrite.value) return
  const raw = (event.target as HTMLSelectElement).value
  if (props.tab === 'global') {
    if (!raw) {
      draftGlobal.value = {
        model: null,
        thinking: adjustThinkingForModel(draftGlobal.value.thinking, builtinModel.value),
      }
      return
    }
    const choice = decodeChoice(raw)
    const matched = findModel(choice)
    if (!choice || !matched || !matched.ready) return
    draftGlobal.value = {
      model: choice,
      thinking: adjustThinkingForModel(draftGlobal.value.thinking, matched),
    }
    return
  }
  const choice = decodeChoice(raw)
  const matched = findModel(choice)
  if (!choice || !matched || !matched.ready) return
  const prev = draftAgents.value[props.activeAgent]
  draftAgents.value = {
    ...draftAgents.value,
    [props.activeAgent]: {
      model: choice,
      thinking: adjustThinkingForModel(prev.thinking, matched),
    },
  }
}

function onThinkingPick(level: ThinkingLevel): void {
  if (!canWrite.value || !supportedThinking.value.includes(level)) return
  if (props.tab === 'global') {
    draftGlobal.value = { ...draftGlobal.value, thinking: level }
    return
  }
  const prev = draftAgents.value[props.activeAgent]
  draftAgents.value = {
    ...draftAgents.value,
    [props.activeAgent]: { ...prev, thinking: level },
  }
}

function resetAgentModel(): void {
  if (!canWrite.value) return
  const prev = draftAgents.value[props.activeAgent]
  draftAgents.value = {
    ...draftAgents.value,
    [props.activeAgent]: { ...prev, model: null },
  }
}

function resetAgentThinking(): void {
  if (!canWrite.value) return
  const prev = draftAgents.value[props.activeAgent]
  draftAgents.value = {
    ...draftAgents.value,
    [props.activeAgent]: { ...prev, thinking: null },
  }
}

function resetAgentAll(): void {
  if (!canWrite.value) return
  draftAgents.value = {
    ...draftAgents.value,
    [props.activeAgent]: { model: null, thinking: null },
  }
}

function discardDraft(): void {
  draftGlobal.value = cloneEntry(props.settings?.global)
  draftAgents.value = {
    category: cloneEntry(props.settings?.agents.category),
    product: cloneEntry(props.settings?.agents.product),
    voc: cloneEntry(props.settings?.agents.voc),
  }
}

function onSave(): void {
  if (!props.settings || !canWrite.value || props.saving || !isDirty.value) return
  emit('save', {
    revision: props.settings.revision,
    global: cloneEntry(draftGlobal.value),
    agents: {
      category: cloneEntry(draftAgents.value.category),
      product: cloneEntry(draftAgents.value.product),
      voc: cloneEntry(draftAgents.value.voc),
    },
  })
}

function onProbe(): void {
  if (!canProbe.value || !currentChoice.value) return
  emit('probe', { channel: currentChoice.value.channel, model: currentChoice.value.model })
}
</script>

<template>
  <section class="settings-stage" aria-label="智能体设置">
    <div class="settings-box">
      <div class="set-head-bar">
        <div
          class="seg"
          role="tablist"
          aria-label="设置范围切换"
          @keydown="onTabKeydown"
        >
          <button
            :ref="(el) => { tabRefs.agent = el as HTMLButtonElement | null }"
            id="acSetTabAgent"
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="tab === 'agent' ? 'true' : 'false'"
            :tabindex="tab === 'agent' ? 0 : -1"
            aria-controls="acSetPanel"
            @click="selectTab('agent')"
          >
            {{ activeAgentName }} · 单独设置
          </button>
          <button
            :ref="(el) => { tabRefs.global = el as HTMLButtonElement | null }"
            id="acSetTabGlobal"
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="tab === 'global' ? 'true' : 'false'"
            :tabindex="tab === 'global' ? 0 : -1"
            aria-controls="acSetPanel"
            @click="selectTab('global')"
          >
            全局默认设置
          </button>
        </div>

        <button type="button" class="btn" @click="emit('close')">
          返回对话
        </button>
      </div>

      <p class="set-lead">
        这里的设置由所有可登录成员共用，保存后从下一次运行开始生效，不影响正在运行的任务。
      </p>

      <div v-if="settings && !settings.writable" class="inline-banner" role="status">
        服务端未配置持久化设置目录，当前仅可查看默认配置，无法保存修改。
      </div>

      <div v-if="error" class="inline-banner is-err" role="alert">
        {{ error }}
      </div>

      <div v-if="!settings" class="inline-banner is-info" role="status">
        当前设置状态：未知（尚未加载服务端配置）。
      </div>

      <div
        v-else
        id="acSetPanel"
        role="tabpanel"
        :aria-labelledby="tab === 'agent' ? 'acSetTabAgent' : 'acSetTabGlobal'"
        class="set-panel"
      >
        <div v-if="tab === 'agent'" class="set-head-bar">
          <span class="set-sub">
            为「{{ activeAgentName }}」单独指定模型或思考档位；未单独设置的项目自动跟随全局默认。
          </span>
          <button
            v-if="hasAgentOverride"
            type="button"
            class="btn btn-sm"
            :disabled="!canWrite || saving"
            @click="resetAgentAll"
          >
            全部恢复跟随全局默认
          </button>
        </div>

        <div class="set-list">
          <!-- Model + Channel Row -->
          <div class="set-item">
            <div class="set-info">
              <label class="set-title" for="acSetModelSelect">
                {{ tab === 'global' ? '全局默认渠道与模型' : '默认渠道与模型' }}
              </label>
              <span class="set-sub">
                {{
                  tab === 'global'
                    ? '渠道与模型成对选择，未单独覆盖的智能体会自动跟随此处设置。'
                    : '渠道与模型成对选择，仅在服务端配置密钥，页面不显示密钥内容。'
                }}
              </span>
            </div>

            <div class="set-ctrl">
              <template v-if="tab === 'agent'">
                <span class="tag" :class="activeAgentDraft.model ? 'tag-warn' : 'tag-brand'">
                  {{ activeAgentDraft.model ? '单独设置' : '跟随全局默认' }}
                </span>
                <button
                  v-if="activeAgentDraft.model"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :disabled="!canWrite || saving"
                  @click="resetAgentModel"
                >
                  恢复跟随全局
                </button>
              </template>

              <span v-if="currentChoiceUnavailable" class="tag tag-danger">不可用</span>

              <select
                id="acSetModelSelect"
                class="field-select set-select"
                :value="currentSelectValue"
                :disabled="!canWrite || saving || (groupedModels.length === 0 && !currentChoiceMissing)"
                @change="onModelChange"
              >
                <option v-if="tab === 'global'" value="">
                  跟随系统内置默认（{{ builtinModelLabel }}）
                </option>
                <option v-else-if="!currentChoice" value="">
                  未知
                </option>
                <option
                  v-if="currentChoiceMissing && currentChoice"
                  :value="encodeChoice(currentChoice.channel, currentChoice.model)"
                  disabled
                >
                  {{ currentChoice.channel }} / {{ currentChoice.model }}（已不在可用列表）
                </option>
                <optgroup
                  v-for="group in groupedModels"
                  :key="group.channel"
                  :label="group.channel"
                >
                  <option
                    v-for="m in group.items"
                    :key="encodeChoice(m.channel, m.model)"
                    :value="encodeChoice(m.channel, m.model)"
                    :disabled="!m.ready"
                  >
                    {{ m.channel }} / {{ m.model }}{{ m.ready ? '' : '（不可用）' }}
                  </option>
                </optgroup>
              </select>
            </div>
          </div>

          <!-- Connection Test Row -->
          <div class="set-item">
            <div class="set-info">
              <span class="set-title">模型连通测试</span>
              <span class="set-sub">
                测试当前选中渠道与模型是否能正常返回流式响应。
              </span>
            </div>

            <div class="set-ctrl set-probe-row">
              <button
                type="button"
                class="btn"
                :disabled="!canProbe"
                @keydown.enter.prevent.stop
                @keydown.space.prevent.stop
                @keyup.space.prevent.stop
                @click="onProbe"
              >
                {{ probing ? '测试中…' : '连通测试' }}
              </button>
              <span class="set-sub">会向模型发一次极小的测试请求</span>
              <span
                v-if="probing"
                class="tag"
                role="status"
                aria-live="polite"
              >
                正在测试…
              </span>
              <span
                v-else-if="visibleProbeResult?.ok"
                class="tag tag-brand num"
                role="status"
                aria-live="polite"
              >
                连通正常 · {{ visibleProbeResult.latencyMs }} ms
              </span>
              <span
                v-else-if="visibleProbeResult && !visibleProbeResult.ok"
                class="tag tag-danger"
                role="status"
                aria-live="polite"
              >
                {{ visibleProbeResult.error }}
              </span>
            </div>
          </div>

          <!-- Thinking Level Row -->
          <div class="set-item">
            <div class="set-info">
              <span class="set-title">
                {{ tab === 'global' ? '全局默认思考档位' : '默认思考档位' }}
              </span>
              <span class="set-sub">
                可选档位完全取决于所选模型；不支持思考档的模型不提供切换。
              </span>
            </div>

            <div class="set-ctrl">
              <template v-if="tab === 'agent'">
                <span class="tag" :class="activeAgentDraft.thinking ? 'tag-warn' : 'tag-brand'">
                  {{ activeAgentDraft.thinking ? '单独设置' : '跟随全局默认' }}
                </span>
                <button
                  v-if="activeAgentDraft.thinking"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :disabled="!canWrite || saving"
                  @click="resetAgentThinking"
                >
                  恢复跟随全局
                </button>
              </template>

              <span v-if="!currentModelObj" class="set-readonly-val">未知</span>
              <span v-else-if="supportedThinking.length === 0" class="set-readonly-val">
                当前模型不支持思考档位
              </span>
              <span v-else-if="supportedThinking.length === 1" class="set-readonly-val">
                仅支持「{{ THINKING_LABELS[supportedThinking[0]!] }}」档
              </span>
              <div
                v-else
                class="seg"
                role="group"
                :aria-label="tab === 'global' ? '全局默认思考档位' : '本智能体默认思考档位'"
              >
                <button
                  v-for="level in supportedThinking"
                  :key="level"
                  type="button"
                  class="seg-item"
                  :aria-pressed="currentThinking === level ? 'true' : 'false'"
                  :disabled="!canWrite || saving"
                  @click="onThinkingPick(level)"
                >
                  {{ THINKING_LABELS[level] }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="set-foot">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!canWrite || saving || !isDirty"
            @click="onSave"
          >
            {{ saving ? '保存中…' : '保存设置' }}
          </button>
          <button
            v-if="isDirty"
            type="button"
            class="btn btn-ghost"
            :disabled="saving"
            @click="discardDraft"
          >
            放弃未保存修改
          </button>
        </div>

        <ConsoleChannelsPanel
          v-if="tab === 'global'"
          :writable="canWrite"
          :settings-revision="settings.revision"
          @changed="onChannelsChanged"
        />

        <McpSettings
          v-if="tab === 'global'"
          :writable="canWrite"
          @changed="onChannelsChanged"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.set-head-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.set-lead {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.set-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.set-select {
  width: auto;
  min-width: 220px;
  max-width: 100%;
}

.set-probe-row {
  align-items: center;
}

.set-readonly-val {
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.set-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
}
</style>
