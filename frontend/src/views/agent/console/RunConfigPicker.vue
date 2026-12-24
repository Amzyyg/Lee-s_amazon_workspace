<script setup lang="ts">
import { computed } from 'vue'
import type {
  ConsoleModel,
  EffectiveRun,
  ModelChoice,
  RunOverride,
  ThinkingLevel,
} from './useAgentConsole'

const props = withDefaults(
  defineProps<{
    models: readonly ConsoleModel[]
    effective: (EffectiveRun & { isOverride?: boolean }) | null
    override: RunOverride | null
    open: boolean
    disabled?: boolean
  }>(),
  {
    disabled: false,
  },
)

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'update:override', value: RunOverride | null): void
  (e: 'clear-override'): void
  (e: 'go-settings', tab: 'agent' | 'global'): void
}>()

const THINKING_LABELS: Record<ThinkingLevel, string> = {
  low: '低',
  medium: '中',
  high: '高',
}

const VALUE_SEP = '\u0000'

function encodeChoice(channel: string, model: string): string {
  return `${channel}${VALUE_SEP}${model}`
}

function decodeChoice(raw: string): ModelChoice | null {
  const idx = raw.indexOf(VALUE_SEP)
  if (idx <= 0) return null
  return { channel: raw.slice(0, idx), model: raw.slice(idx + 1) }
}

const groupedModels = computed<Array<{ channel: string; items: ConsoleModel[] }>>(() => {
  const map = new Map<string, ConsoleModel[]>()
  for (const m of props.models) {
    const list = map.get(m.channel) ?? []
    list.push(m)
    map.set(m.channel, list)
  }
  return Array.from(map.entries()).map(([channel, items]) => ({ channel, items }))
})

const selectedKey = computed(() =>
  props.effective ? encodeChoice(props.effective.channel, props.effective.model) : '',
)

const selectedModelObj = computed<ConsoleModel | null>(() => {
  if (!props.effective) return null
  return (
    props.models.find(
      (m) => m.channel === props.effective!.channel && m.model === props.effective!.model,
    ) ?? null
  )
})

const supportedThinking = computed<ThinkingLevel[]>(() => selectedModelObj.value?.thinking ?? [])

const hasOverride = computed(() => props.override !== null)

const buttonLabel = computed(() => {
  if (!props.effective) return '未配置模型'
  const base = `${props.effective.channel} / ${props.effective.model}`
  if (props.effective.thinking && supportedThinking.value.length > 0) {
    return `${base} · 思考:${THINKING_LABELS[props.effective.thinking]}`
  }
  return base
})

function toggleOpen(): void {
  if (props.disabled) return
  emit('update:open', !props.open)
}

function onModelSelect(event: Event): void {
  const raw = (event.target as HTMLSelectElement).value
  const choice = decodeChoice(raw)
  if (!choice) return
  const matched = props.models.find(
    (m) => m.channel === choice.channel && m.model === choice.model,
  )
  if (!matched || !matched.ready) return
  const allowed = matched.thinking
  const prevThinking = props.override?.thinking ?? props.effective?.thinking ?? null
  const nextThinking: ThinkingLevel | undefined =
    allowed.length === 0
      ? undefined
      : prevThinking && allowed.includes(prevThinking)
        ? prevThinking
        : allowed[0]
  emit('update:override', nextThinking ? { model: choice, thinking: nextThinking } : { model: choice })
}

function onPickThinking(level: ThinkingLevel): void {
  if (!props.effective || !supportedThinking.value.includes(level)) return
  const next: RunOverride = {
    ...(props.override ?? {}),
    model: props.override?.model ?? {
      channel: props.effective.channel,
      model: props.effective.model,
    },
    thinking: level,
  }
  emit('update:override', next)
}
</script>

<template>
  <div class="run-picker-anchor">
    <div
      v-if="open"
      class="composer-popover"
      role="dialog"
      aria-label="下次运行模型与思考档设置"
    >
      <div class="pop-head">
        <strong class="pop-title">下次运行参数</strong>
        <button
          v-if="hasOverride"
          type="button"
          class="btn btn-ghost btn-sm"
          @click="emit('clear-override')"
        >
          恢复智能体默认
        </button>
      </div>

      <p class="pop-note">
        {{
          hasOverride
            ? '当前为临时选择，仅对下次运行生效，不修改长期默认。'
            : '当前跟随智能体默认；在此修改仅对下次运行生效。'
        }}
      </p>

      <div class="pop-field">
        <label class="pop-lbl" for="acRunModelSelect">
          <span>模型（按渠道分组）</span>
          <span v-if="selectedModelObj && !selectedModelObj.ready" class="tag tag-danger">不可用</span>
        </label>
        <select
          id="acRunModelSelect"
          class="field-select"
          :value="selectedKey"
          :disabled="disabled || groupedModels.length === 0"
          @change="onModelSelect"
        >
          <option v-if="groupedModels.length === 0" value="">暂无可用模型</option>
          <optgroup v-for="group in groupedModels" :key="group.channel" :label="group.channel">
            <option
              v-for="m in group.items"
              :key="encodeChoice(m.channel, m.model)"
              :value="encodeChoice(m.channel, m.model)"
              :disabled="!m.ready"
            >
              {{ m.model }}{{ m.ready ? '' : '（不可用）' }}
            </option>
          </optgroup>
        </select>
      </div>

      <div v-if="supportedThinking.length > 0" class="pop-field">
        <span class="pop-lbl"><span>思考档位</span></span>
        <div class="seg" role="group" aria-label="选择思考档位">
          <button
            v-for="level in supportedThinking"
            :key="level"
            type="button"
            class="seg-item pop-seg-btn"
            :aria-pressed="effective?.thinking === level ? 'true' : 'false'"
            :disabled="disabled"
            @click="onPickThinking(level)"
          >
            {{ THINKING_LABELS[level] }}
          </button>
        </div>
      </div>

      <div class="pop-foot">
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          @click="emit('go-settings', 'agent')"
        >
          智能体设置 →
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          @click="emit('go-settings', 'global')"
        >
          全局默认 →
        </button>
      </div>
    </div>

    <button
      type="button"
      class="btn"
      :disabled="disabled"
      aria-haspopup="dialog"
      :aria-expanded="open ? 'true' : 'false'"
      aria-label="选择下次运行的模型与思考档位"
      @click="toggleOpen"
    >
      <span class="mono">{{ buttonLabel }}</span>
      <span v-if="hasOverride" class="tag tag-warn">仅下次运行</span>
      <span v-else-if="effective && !effective.ready" class="tag tag-danger">不可用</span>
      <span aria-hidden="true">▾</span>
    </button>
  </div>
</template>
