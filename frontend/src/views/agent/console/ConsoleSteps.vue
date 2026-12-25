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

function toggleStep(id: string): void {
  openStepId.value = openStepId.value === id ? null : id
}
</script>

<template>
  <div class="cs-box" :class="{ 'is-folded': !boxOpen }" role="region" aria-label="执行步骤">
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
          <span class="cs-tm num">{{ formatStepDuration(step.elapsedMs) }}</span>
        </button>

        <div v-if="isStepOpen(step)" class="cs-detail">
          <div class="cs-kv"><b>查询条件：</b><span>{{ step.condition || '无' }}</span></div>
          <div class="cs-kv"><b>口径提醒：</b><span>{{ step.rule || '无' }}</span></div>
          <div class="cs-kv"><b>是否截断：</b><span>{{ formatStepTruncated(step.truncated) }}</span></div>
          <div class="cs-kv"><b>耗时：</b><span class="num">{{ formatStepDuration(step.elapsedMs) }}</span></div>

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
                class="btn btn-primary btn-sm"
                :disabled="actionPending"
                @click="emit('step-action', { stepId: step.id, action: 'retry' })"
              >
                重试
              </button>
              <button
                type="button"
                class="btn btn-sm"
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
.cs-box { border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-pure); overflow: hidden; }
.cs-sum { width: 100%; padding: 8px 11px; border: 0; background: var(--yfn-surface-head); color: var(--yfn-text-primary); font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-semibold); display: flex; align-items: center; gap: 8px; text-align: left; cursor: pointer; }
.cs-sum:hover { background: var(--yfn-table-row-hover); }
.cs-sum-sub { font-weight: var(--yfn-fw-regular); color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); }
.cs-chev { margin-left: auto; color: var(--yfn-text-secondary); font-size: 11px; }
.cs-list { border-top: 1px solid var(--yfn-border); }
.cs-row { border-bottom: 1px solid var(--yfn-border-subtle); }
.cs-row:last-child { border-bottom: 0; }
.cs-hd { width: 100%; padding: 8px 11px; border: 0; background: transparent; display: grid; grid-template-columns: 20px minmax(0, 1fr) auto auto; gap: 8px; align-items: start; text-align: left; cursor: pointer; }
.cs-hd:hover { background: var(--yfn-table-row-hover); }
.cs-ic { width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: var(--yfn-fw-bold); flex: none; }
.cs-row.is-done .cs-ic { background: var(--yfn-surface-sunken); border: 1.5px solid var(--yfn-border-strong); color: var(--yfn-text-primary); }
.cs-row.is-run .cs-ic { background: transparent; border: 2px solid var(--yfn-brand-600); border-top-color: transparent; animation: cs-spin 0.9s linear infinite; }
@media (prefers-reduced-motion: reduce) { .cs-row.is-run .cs-ic { border-top-color: var(--yfn-brand-600); background: var(--yfn-brand-50); animation: none; } }
@keyframes cs-spin { to { transform: rotate(360deg); } }
.cs-row.is-wait .cs-ic { background: var(--yfn-warning-50); border: 1.5px solid var(--yfn-ochre-hi); color: var(--yfn-ochre-hi); }
.cs-row.is-err .cs-ic, .cs-row.is-stop .cs-ic { background: var(--yfn-danger-50); border: 1.5px solid var(--yfn-rose-hi); color: var(--yfn-rose-hi); }
.cs-row.is-skip .cs-ic, .cs-row.is-pend .cs-ic { background: var(--yfn-surface-sunken); border: 1.5px solid var(--yfn-border-strong); color: var(--yfn-text-secondary); }
.cs-main { display: flex; flex-direction: column; min-width: 0; }
.cs-title { font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.cs-row.is-pend .cs-title { color: var(--yfn-text-muted); font-weight: var(--yfn-fw-medium); }
.cs-meta { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); margin-top: 1px; }
.cs-st { font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); padding: 1px 6px; border-radius: var(--yfn-radius-sm); white-space: nowrap; }
.cs-row.is-done .cs-st { color: var(--yfn-text-secondary); background: var(--yfn-surface-sunken); }
.cs-row.is-run .cs-st { color: var(--yfn-brand-700); background: var(--yfn-brand-50); }
.cs-row.is-wait .cs-st { color: var(--yfn-ochre-hi); background: var(--yfn-warning-50); }
.cs-row.is-err .cs-st, .cs-row.is-stop .cs-st { color: var(--yfn-rose-hi); background: var(--yfn-danger-50); }
.cs-row.is-skip .cs-st, .cs-row.is-pend .cs-st { color: var(--yfn-text-muted); background: var(--yfn-surface-sunken); }
.cs-tm { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); min-width: 40px; text-align: right; }
.cs-detail { padding: 0 11px 9px 39px; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); display: flex; flex-direction: column; gap: 4px; }
.cs-kv { display: flex; gap: 6px; }
.cs-kv b { flex: none; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); }
.cs-err-box { margin-top: 4px; padding: 8px 10px; border-radius: var(--yfn-radius-sm); border-left: 3px solid var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-text-primary); display: flex; flex-direction: column; gap: 7px; }
.cs-acts { display: flex; flex-wrap: wrap; gap: 6px; }
</style>
