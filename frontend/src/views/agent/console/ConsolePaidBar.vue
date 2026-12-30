<script setup lang="ts">
import { computed } from 'vue'
import type { ActionSnapshot, PaidBarSummary } from './consoleSteps'
import './consoleChat.css'

const props = withDefaults(
  defineProps<{
    summary: PaidBarSummary
    disabled?: boolean
    hasUsableSnapshot?: boolean
    snapshot?: ActionSnapshot | null
    /** A scope field is being edited and not saved yet: only the paid confirmation locks. */
    editing?: boolean
    confirmLocked?: boolean
    /** The confirmation request is in flight. */
    confirming?: boolean
    /** "Scope changed, please check again" notice, empty when there is none. */
    notice?: string
  }>(),
  {
    disabled: false,
    hasUsableSnapshot: false,
    snapshot: null,
    editing: false,
    confirmLocked: false,
    confirming: false,
    notice: '',
  },
)

const emit = defineEmits<{
  (e: 'confirm-paid', snapshot: ActionSnapshot | null): void
  (e: 'decline-paid', snapshot: ActionSnapshot | null): void
}>()

const BLOCKED_KEYS = new Set(['Enter', ' ', 'Spacebar', 'Escape', 'Esc'])

const declineHint = computed(() =>
  props.hasUsableSnapshot
    ? '点“不查”：只用已有数据继续生成报告'
    : '点“不查”：不查外部数据，之后可重新打开确认',
)

// Paid confirmation is click-only. Repeated (held-down) keydown events are swallowed the same way.
function onConfirmKey(event: KeyboardEvent): void {
  if (!BLOCKED_KEYS.has(event.key)) return
  event.preventDefault()
  event.stopPropagation()
}

function onConfirmClick(): void {
  if (props.disabled || props.editing || props.confirmLocked) return
  emit('confirm-paid', props.snapshot)
}

function onDeclineClick(): void {
  if (props.disabled) return
  emit('decline-paid', props.snapshot)
}
</script>

<template>
  <div class="paid-pin" data-console-chat role="group" aria-label="付费查询确认" :aria-busy="confirming ? 'true' : 'false'">
    <div class="pay-title">付费确认，要查外部数据，请点击按钮确认</div>
    <div v-if="editing" class="pay-note" role="status">正在修改调研范围，先保存或取消，再来确认。</div>
    <div v-else-if="notice" class="pay-note" role="status">{{ notice }}</div>
    <div class="pay-items">
      <div class="pay-it">
        <div class="pay-k">可复用已有结果</div>
        <div class="num">{{ summary.reusableText }}</div>
      </div>
      <div class="pay-it">
        <div class="pay-k">本次最多新增调用</div>
        <div><strong class="num">{{ summary.maxNewCalls }} 次</strong> · {{ summary.servicesText }}</div>
      </div>
      <div class="pay-it">
        <div class="pay-k">本月已用</div>
        <div class="num">{{ summary.monthUsageText }}</div>
      </div>
    </div>
    <div class="pay-warn">不确认就不会查；已发出的查询不能撤回，结果不明也算已用。</div>
    <div class="pay-foot">
      <span class="pay-hint">
        {{ confirming ? '正在提交，请稍候…' : declineHint }}
      </span>
      <button
        type="button"
        class="cchat-btn cchat-btn-deny pay-btn pay-deny"
        :title="declineHint"
        :aria-label="`不查，${declineHint}`"
        :disabled="disabled"
        @click="onDeclineClick"
      >
        不查
      </button>
      <button
        type="button"
        class="cchat-btn cchat-btn-pri pay-btn pay-confirm"
        :disabled="disabled || editing || confirmLocked"
        @keydown="onConfirmKey"
        @keyup="onConfirmKey"
        @click="onConfirmClick"
      >
        确认查询（最多新增 {{ summary.maxNewCalls }} 次）
      </button>
    </div>
  </div>
</template>

<style scoped>
.paid-pin {
  max-width: 880px; margin: 0 auto 8px; padding: 9px 0 10px;
  border: 1px solid var(--chat-ask); border-radius: 16px; background: var(--chat-card);
  box-shadow: 0 0 0 2px var(--chat-ask-glow), var(--chat-shadow-cmp);
}
.pay-title { padding: 0 14px 6px; font-size: 14px; font-weight: 600; line-height: 1.5; }
.pay-note {
  margin: 0 14px 6px; padding: 5px 10px; border-radius: 8px; font-size: 13px; line-height: 1.55;
  background: var(--chat-pri); color: var(--chat-pri-ink);
}
.pay-items { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; padding: 0 14px; }
.pay-it { min-width: 0; padding: 5px 8px; border-radius: 8px; background: var(--chat-tray); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.pay-k { font-size: 12px; color: var(--chat-muted); }
.pay-warn {
  margin: 6px 14px 0; padding: 5px 10px; border-radius: 8px; font-size: 13px; line-height: 1.55;
  background: var(--chat-wait); color: var(--chat-wait-ink);
}
.pay-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding: 8px 14px 0; }
.pay-hint { flex: 1 1 200px; min-width: 0; font-size: 12px; color: var(--chat-muted); }
.paid-pin .pay-btn { height: 32px; }

@media (max-width: 760px) {
  .pay-items { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .pay-it { display: flex; justify-content: space-between; gap: 10px; }
  .pay-k { flex: none; }
  .pay-foot { flex-direction: column; align-items: stretch; gap: 6px; }
  .pay-hint { flex: none; order: 3; text-align: center; }
  .paid-pin .pay-btn { height: auto; min-height: 40px; white-space: normal; }
  .paid-pin .pay-confirm { order: 1; }
  .paid-pin .pay-deny { order: 2; border-color: var(--chat-line2); }
}

@media (max-height: 600px) and (max-width: 760px) {
  .paid-pin { margin: 0 auto 4px; padding: 6px 0 7px; }
  .pay-title { padding: 0 12px 4px; font-size: 13px; line-height: 1.4; }
  .pay-note { margin: 0 12px 4px; padding: 4px 8px; font-size: 12px; line-height: 1.4; }
  .pay-items { gap: 3px; padding: 0 12px; }
  .pay-it { padding: 4px 8px; font-size: 12px; line-height: 1.35; }
  .pay-warn { margin: 4px 12px 0; padding: 4px 8px; font-size: 12px; line-height: 1.4; }
  .pay-foot { flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 6px; padding: 6px 12px 0; }
  .pay-hint { display: none; }
  .paid-pin .pay-btn { min-height: 36px; padding: 4px 10px; font-size: 12px; }
  .paid-pin .pay-deny { order: 1; flex: 0 0 auto; white-space: nowrap; }
  .paid-pin .pay-confirm { order: 2; flex: 1 1 auto; }
}

@media (max-height: 460px) {
  .paid-pin { margin: 0 auto 2px; padding: 4px 0 5px; border-radius: 12px; }
  .pay-title { padding: 0 10px 3px; font-size: 12px; line-height: 1.3; }
  .pay-note { margin: 0 10px 3px; padding: 2px 8px; font-size: 12px; line-height: 1.3; }
  .pay-items { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 0 10px; }
  .pay-it { display: block; padding: 3px 6px; font-size: 12px; line-height: 1.25; }
  .pay-k { font-size: 12px; line-height: 1.25; }
  .pay-warn { margin: 3px 10px 0; padding: 2px 8px; font-size: 12px; line-height: 1.3; }
  .pay-foot { flex-direction: row; flex-wrap: nowrap; align-items: center; justify-content: flex-end; gap: 6px; padding: 4px 10px 0; }
  .pay-hint { display: none; }
  .paid-pin .pay-btn { height: 36px; min-height: 36px; padding: 0 12px; font-size: 12px; white-space: nowrap; }
  .paid-pin .pay-deny { order: 1; flex: 0 0 auto; border-color: var(--chat-line2); }
  .paid-pin .pay-confirm { order: 2; flex: 0 1 auto; }
}
</style>
