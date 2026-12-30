<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  buildStepsSummary,
  formatStepDuration,
  formatStepProgress,
  formatStepTruncated,
  mapStepVisual,
  shouldStepsBoxOpen,
  type AgentStep,
  type StepWaiting,
} from './consoleSteps'
import './consoleChat.css'

const props = withDefaults(
  defineProps<{
    steps: readonly AgentStep[]
    sessionState: string | null
    waiting?: StepWaiting | null
    actionPending?: boolean
  }>(),
  {
    waiting: null,
    actionPending: false,
  },
)

const emit = defineEmits<{
  (e: 'step-action', payload: { stepId: string; action: 'retry' | 'skip' }): void
}>()

const boxOpen = ref(shouldStepsBoxOpen(props.sessionState, props.steps, props.waiting))
const openStepId = ref<string | null>(props.waiting?.stepId ?? null)

watch(
  () => [props.sessionState, props.waiting?.stepId ?? null] as const,
  ([nextState, nextWaitId]) => {
    boxOpen.value = shouldStepsBoxOpen(nextState, props.steps, props.waiting)
    if (nextWaitId) openStepId.value = nextWaitId
  },
)

const summaryTitle = computed(() =>
  buildStepsSummary(props.steps, props.sessionState, props.waiting),
)

function isStepOpen(step: AgentStep): boolean {
  if (props.waiting && props.waiting.stepId === step.id) return true
  if (step.state === 'failed' && openStepId.value === null) return true
  return openStepId.value === step.id
}

// A step that has not finished has no duration yet; showing "未知" there reads like an error.
function hasDuration(step: AgentStep): boolean {
  return step.state !== 'running' && step.state !== 'pending'
}

function toggleStep(id: string): void {
  openStepId.value = openStepId.value === id ? null : id
}
</script>

<template>
  <div class="cs-box" data-console-chat :class="{ 'is-folded': !boxOpen }" role="region" aria-label="执行步骤">
    <button
      type="button"
      class="cs-sum"
      :aria-expanded="boxOpen ? 'true' : 'false'"
      @click="boxOpen = !boxOpen"
    >
      <span>{{ summaryTitle }}</span>
      <span class="cs-sum-sub">
        {{ boxOpen ? '点每一步可看查询条件、口径与是否截断' : '点开核对每步条件与耗时' }}
      </span>
      <span class="cs-chev" aria-hidden="true">{{ boxOpen ? '▾' : '▸' }}</span>
    </button>

    <div v-if="boxOpen" class="cs-list">
      <div
        v-for="(step, idx) in steps"
        :key="step.id"
        class="cs-row"
        :class="[mapStepVisual(step, waiting).toneClass, { 'is-open': isStepOpen(step) }]"
      >
        <button
          type="button"
          class="cs-hd"
          :aria-expanded="isStepOpen(step) ? 'true' : 'false'"
          @click="toggleStep(step.id)"
        >
          <span class="cs-ic" aria-hidden="true">{{ mapStepVisual(step, waiting).glyph }}</span>
          <span class="cs-main">
            <span class="cs-title">第 {{ idx + 1 }} 步 · {{ step.title || step.id }}</span>
            <span v-if="formatStepProgress(step.done, step.total)" class="cs-meta num">
              进度 {{ formatStepProgress(step.done, step.total) }}
            </span>
          </span>
          <span class="cs-st">{{ mapStepVisual(step, waiting).label }}</span>
          <span class="cs-tm num">{{ hasDuration(step) ? formatStepDuration(step.elapsedMs) : '' }}</span>
        </button>

        <div v-if="isStepOpen(step)" class="cs-detail">
          <div class="cs-kv"><b>查询条件：</b><span>{{ step.condition || '无' }}</span></div>
          <div class="cs-kv"><b>口径提醒：</b><span>{{ step.rule || '无' }}</span></div>
          <div class="cs-kv"><b>是否截断：</b><span>{{ formatStepTruncated(step.truncated) }}</span></div>
          <div v-if="hasDuration(step)" class="cs-kv"><b>耗时：</b><span class="num">{{ formatStepDuration(step.elapsedMs) }}</span></div>

          <div
            v-if="(waiting && waiting.stepId === step.id) || step.error"
            class="cs-err-box"
            role="alert"
          >
            <div>
              <b>失败原因：</b>
              {{ (waiting && waiting.stepId === step.id ? waiting.message : step.error?.message) || '读取失败' }}
            </div>
            <div v-if="waiting && waiting.stepId === step.id" class="cs-acts">
              <button
                v-if="waiting.canRetry"
                type="button"
                class="cchat-btn cchat-btn-pri"
                :disabled="actionPending"
                @click="emit('step-action', { stepId: step.id, action: 'retry' })"
              >
                重试
              </button>
              <button
                type="button"
                class="cchat-btn cchat-btn-ghost"
                :disabled="actionPending"
                @click="emit('step-action', { stepId: step.id, action: 'skip' })"
              >
                跳过
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cs-box { flex: none; border: 1px solid var(--chat-line); border-radius: 12px; background: var(--chat-tray); overflow: hidden; }
.cs-sum { width: 100%; min-height: 36px; padding: 7px 12px; border: 0; background: transparent; color: var(--chat-ink2); font-size: 13px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; text-align: left; cursor: pointer; }
.cs-sum:hover { background: var(--chat-hover); }
.cs-sum-sub { color: var(--chat-muted); font-size: 12px; }
.cs-chev { margin-left: auto; color: var(--chat-muted); font-size: 12px; }
.cs-list { border-top: 1px solid var(--chat-line); padding: 4px; }
.cs-row { border-radius: 8px; }
.cs-hd { width: 100%; min-height: 36px; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--chat-ink); display: grid; grid-template-columns: 20px minmax(0, 1fr) auto auto; gap: 8px; align-items: center; text-align: left; cursor: pointer; }
.cs-hd:hover { background: var(--chat-hover); }
.cs-ic { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 600; background: var(--chat-num); color: var(--chat-num-ink); }
.cs-row.is-done .cs-ic { background: var(--chat-ok-bg); color: var(--chat-ok); }
.cs-row.is-run .cs-ic { background: transparent; border: 2px solid var(--chat-accent); border-top-color: transparent; animation: cs-spin 0.9s linear infinite; }
@media (prefers-reduced-motion: reduce) { .cs-row.is-run .cs-ic { border-top-color: var(--chat-accent); background: var(--chat-accent-soft); animation: none; } }
@keyframes cs-spin { to { transform: rotate(360deg); } }
.cs-row.is-wait .cs-ic { background: var(--chat-wait); color: var(--chat-wait-ink); }
.cs-row.is-err .cs-ic, .cs-row.is-stop .cs-ic { background: var(--chat-red-bg); color: var(--chat-deny); }
.cs-row.is-skip .cs-ic, .cs-row.is-pend .cs-ic { background: var(--chat-sel); color: var(--chat-muted); }
.cs-main { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; min-width: 0; }
.cs-title { font-size: 13px; }
.cs-row.is-pend .cs-title { color: var(--chat-muted); }
.cs-meta { font-size: 12px; color: var(--chat-muted); }
.cs-st { font-size: 12px; color: var(--chat-muted); white-space: nowrap; }
.cs-row.is-run .cs-st { color: var(--chat-accent); }
.cs-row.is-wait .cs-st { color: var(--chat-wait-ink); }
.cs-row.is-err .cs-st, .cs-row.is-stop .cs-st { color: var(--chat-deny); }
.cs-tm { font-size: 12px; color: var(--chat-muted); min-width: 40px; text-align: right; }
.cs-detail { margin: 0 8px 8px 36px; padding: 8px 12px; border: 1px solid var(--chat-line); border-radius: 8px; background: var(--chat-panel); font-size: 13px; line-height: 1.65; color: var(--chat-ink2); display: flex; flex-direction: column; gap: 3px; }
.cs-kv { display: flex; gap: 6px; }
.cs-kv b { flex: none; font-weight: 500; color: var(--chat-muted); }
.cs-err-box { margin-top: 4px; padding: 8px 10px; border-radius: 8px; background: var(--chat-red-bg); color: var(--chat-ink); display: flex; flex-direction: column; gap: 7px; }
.cs-acts { display: flex; flex-wrap: wrap; gap: 6px; }
@media (max-width: 760px) {
  .cs-detail { margin-left: 8px; }
}
</style>
