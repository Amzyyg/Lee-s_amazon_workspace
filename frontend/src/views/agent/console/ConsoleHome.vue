<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import RunConfigPicker from './RunConfigPicker.vue'
import type {
  AgentId,
  ConsoleAgentItem,
  ConsoleModel,
  EffectiveRun,
  RunOverride,
} from './useAgentConsole'

interface HomeExample {
  label: string
  text: string
  market?: string
}

interface AgentCardMeta {
  id: AgentId
  name: string
  group: string
  desc: string
  placeholder: string
  examples: readonly HomeExample[]
}

const AGENT_CARDS: readonly AgentCardMeta[] = [
  {
    id: 'category',
    name: '类目市场调研',
    group: '选品',
    desc: '看一个类目值不值得做：市场规模、近一年变化、竞争集中度与价格带。',
    placeholder: '例如：帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
    examples: [
      {
        label: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
        text: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
      },
      {
        label: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局',
        text: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局',
      },
      {
        label: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征',
        text: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征',
      },
    ],
  },
  {
    id: 'product',
    name: '指定产品调研',
    group: '选品',
    desc: '盯一款指定产品：对比主流规格、子体表现、竞争格局与低星评论痛点。',
    placeholder: '例如：帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
    examples: [
      {
        label: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
        text: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
      },
      {
        label: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置',
        text: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置',
      },
      {
        label: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议',
        text: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议',
      },
    ],
  },
  {
    id: 'voc',
    name: 'VOC 分析',
    group: '运营',
    desc: '读取自家库评论与退货留言，按单品变体拆解好评点、差评点与泛欧站点对比。',
    placeholder: '输入自家产品 ASIN 或 SKU（将按所选站点查询近一年可用评论与退货留言）',
    examples: [
      { label: '按德国站 ASIN 查询近一年评论与退货留言', text: 'B0XXXXXXXX', market: 'DE' },
      { label: '按英国站 SKU 核对单变体可用文字', text: 'SKU-UK-001', market: 'UK' },
      { label: '按法国站 ASIN 查看泛欧同款对比', text: 'B0YYYYYYYY', market: 'FR' },
    ],
  },
]

const VOC_MARKETS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'DE', label: 'DE 德国' },
  { code: 'FR', label: 'FR 法国' },
  { code: 'IT', label: 'IT 意大利' },
  { code: 'ES', label: 'ES 西班牙' },
  { code: 'NL', label: 'NL 荷兰' },
  { code: 'BE', label: 'BE 比利时' },
  { code: 'SE', label: 'SE 瑞典' },
  { code: 'PL', label: 'PL 波兰' },
  { code: 'IE', label: 'IE 爱尔兰' },
  { code: 'UK', label: 'UK 英国' },
  { code: 'US', label: 'US 美国' },
  { code: 'CA', label: 'CA 加拿大' },
  { code: 'JP', label: 'JP 日本' },
  { code: 'AU', label: 'AU 澳大利亚' },
]

const props = withDefaults(
  defineProps<{
    agents: readonly ConsoleAgentItem[]
    selectedAgent: AgentId
    models: readonly ConsoleModel[]
    effectiveRun: (EffectiveRun & { isOverride?: boolean }) | null
    runOverride: RunOverride | null
    submitting?: boolean
    error?: string
  }>(),
  {
    submitting: false,
    error: '',
  },
)

const emit = defineEmits<{
  (e: 'select-agent', agent: AgentId): void
  (e: 'submit', payload: { agent: AgentId; text: string; vocMarket: string }): void
  (e: 'update:run-override', value: RunOverride | null): void
  (e: 'clear-run-override'): void
  (e: 'go-settings', tab: 'agent' | 'global'): void
}>()

const inputText = ref('')
const vocMarket = ref('DE')
const pickerOpen = ref(false)
const isComposing = ref(false)
const inputEl = ref<HTMLTextAreaElement | null>(null)
const pickerWrapEl = ref<HTMLElement | null>(null)

const availabilityMap = computed<Record<AgentId, boolean>>(() => {
  const map: Record<AgentId, boolean> = { category: false, product: false, voc: false }
  for (const item of props.agents) map[item.id] = item.available
  return map
})

function isAvailable(id: AgentId): boolean {
  return availabilityMap.value[id]
}

const activeMeta = computed<AgentCardMeta>(
  () => AGENT_CARDS.find((c) => c.id === props.selectedAgent) ?? AGENT_CARDS[0]!,
)

const activeAvailable = computed(() => isAvailable(props.selectedAgent))

const canSubmit = computed(
  () => !props.submitting && activeAvailable.value && inputText.value.trim() !== '',
)

function selectCard(id: AgentId): void {
  if (!isAvailable(id)) return
  pickerOpen.value = false
  emit('select-agent', id)
  void nextTick(() => inputEl.value?.focus())
}

function fillExample(ex: HomeExample): void {
  if (ex.market) vocMarket.value = ex.market
  inputText.value = ex.text
  void nextTick(() => {
    inputEl.value?.focus()
    if (props.selectedAgent === 'voc') inputEl.value?.select()
  })
}

function handleSubmit(): void {
  if (!canSubmit.value) return
  pickerOpen.value = false
  emit('submit', {
    agent: props.selectedAgent,
    text: inputText.value.trim(),
    vocMarket: vocMarket.value,
  })
}

function onTextareaKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposing.value && e.keyCode !== 229) {
    e.preventDefault()
    handleSubmit()
  }
}

function onDocumentClick(e: MouseEvent): void {
  if (!pickerOpen.value) return
  const target = e.target as Node | null
  if (pickerWrapEl.value && target && !pickerWrapEl.value.contains(target)) {
    pickerOpen.value = false
  }
}

function onDocumentKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !pickerOpen.value) return
  pickerOpen.value = false
  e.preventDefault()
  e.stopPropagation()
  void nextTick(() => {
    const trigger = pickerWrapEl.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
    trigger?.focus()
  })
}

watch(
  () => props.selectedAgent,
  () => {
    pickerOpen.value = false
  },
)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <section class="home-stage" aria-label="开始分析">
    <div class="home-wrap">
      <div class="home-head">
        <h2>想分析什么？</h2>
        <p>先选一种分析方式，再输入要调研的类目、产品或自家 ASIN / SKU。</p>
      </div>

      <div v-if="error" class="inline-banner is-err home-err" role="alert">
        <span>{{ error }}</span>
      </div>

      <div class="home-composer">
        <textarea
          ref="inputEl"
          v-model="inputText"
          class="home-ta"
          rows="2"
          :placeholder="activeMeta.placeholder"
          :disabled="submitting || !activeAvailable"
          aria-label="输入要分析的内容"
          @compositionstart="isComposing = true"
          @compositionend="isComposing = false"
          @keydown="onTextareaKeydown"
        ></textarea>

        <div class="home-composer-row">
          <div class="home-picked">
            <span class="chip chip-brand">已选：{{ activeMeta.name }}</span>
            <select
              v-if="selectedAgent === 'voc'"
              v-model="vocMarket"
              class="field-select home-market-select"
              :disabled="submitting || !activeAvailable"
              aria-label="选择分析站点"
            >
              <option v-for="m in VOC_MARKETS" :key="m.code" :value="m.code">{{ m.label }}</option>
            </select>
          </div>

          <span class="spacer"></span>

          <div ref="pickerWrapEl" class="home-picker-wrap">
            <RunConfigPicker
              :models="models"
              :effective="effectiveRun"
              :override="runOverride"
              :open="pickerOpen"
              :disabled="submitting || !activeAvailable"
              @update:open="pickerOpen = $event"
              @update:override="emit('update:run-override', $event)"
              @clear-override="emit('clear-run-override')"
              @go-settings="pickerOpen = false; emit('go-settings', $event)"
            />
          </div>

          <button
            type="button"
            class="btn btn-primary"
            :disabled="!canSubmit"
            @click="handleSubmit"
          >
            {{ submitting ? '正在启动…' : '开始分析' }}
          </button>
        </div>
      </div>

      <div class="home-starters" aria-label="示例问题">
        <button
          v-for="(ex, idx) in activeMeta.examples"
          :key="`${selectedAgent}-${idx}`"
          type="button"
          class="starter-pill"
          :disabled="submitting || !activeAvailable"
          @click="fillExample(ex)"
        >
          {{ ex.label }}
        </button>
      </div>

      <div class="home-group">
        <h3>分析方式 <small>保留各自专用流程与报告结构</small></h3>
        <div class="home-cards" role="group" aria-label="选择分析方式">
          <button
            v-for="card in AGENT_CARDS"
            :key="card.id"
            type="button"
            class="acard"
            :aria-pressed="selectedAgent === card.id ? 'true' : 'false'"
            :aria-disabled="isAvailable(card.id) ? undefined : 'true'"
            :disabled="!isAvailable(card.id)"
            @click="selectCard(card.id)"
          >
            <div class="acard-hd">
              <strong>{{ card.name }}</strong>
              <span v-if="!isAvailable(card.id)" class="chip chip-warn">未配置</span>
            </div>
            <span class="acard-desc">{{ card.desc }}</span>
            <div class="acard-foot">
              <span class="chip">{{ card.group }}</span>
            </div>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
