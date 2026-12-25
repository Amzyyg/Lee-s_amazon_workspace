<script setup lang="ts">
import { ref } from 'vue'
import type { ActionSnapshot, PaidBarSummary } from './consoleSteps'

const props = withDefaults(
  defineProps<{
    summary: PaidBarSummary
    disabled?: boolean
    hasUsableSnapshot?: boolean
    snapshot?: ActionSnapshot | null
  }>(),
  {
    disabled: false,
    hasUsableSnapshot: false,
    snapshot: null,
  },
)

const emit = defineEmits<{
  (e: 'confirm-paid', snapshot: ActionSnapshot | null): void
  (e: 'decline-paid', snapshot: ActionSnapshot | null): void
}>()

const keyBlocked = ref(false)

function onKeyBlocked(): void {
  keyBlocked.value = true
}

function onConfirmClick(): void {
  if (props.disabled) return
  keyBlocked.value = false
  emit('confirm-paid', props.snapshot)
}

function onDeclineClick(): void {
  if (props.disabled) return
  keyBlocked.value = false
  emit('decline-paid', props.snapshot)
}
</script>

<template>
  <div class="paid-pin" role="group" aria-label="付费查询确认">
    <div class="paid-pin-hd">
      <span class="tag tag-warn">付费确认</span>
      <span>要查外部数据，请点击按钮确认</span>
    </div>
    <ul class="paid-pin-ul">
      <li>
        可复用已有结果：<strong class="num">{{ summary.reusableText }}</strong> ·
        本次最多新增调用：<strong class="num">{{ summary.maxNewCalls }} 次</strong>（{{ summary.servicesText }}）
      </li>
      <li>
        本月已用：<strong class="num">{{ summary.monthUsageText }}</strong>
      </li>
    </ul>
    <div class="paid-pin-warn">
      不确认就不会查；已发出的查询不能撤回，结果不明也算已用。仅限点击按钮确认，回车键和空格键不触发。
    </div>
    <div v-if="keyBlocked" class="paid-pin-key-warn" role="status">
      为防误触，回车键和空格键不会确认付费查询，请直接点击下方按钮。
    </div>
    <div class="paid-pin-acts">
      <button
        type="button"
        class="btn btn-primary"
        :disabled="disabled"
        @keydown.enter.prevent.stop="onKeyBlocked"
        @keydown.space.prevent.stop="onKeyBlocked"
        @keyup.space.prevent.stop
        @click="onConfirmClick"
      >
        确认查询（最多新增 {{ summary.maxNewCalls }} 次）
      </button>
      <button
        type="button"
        class="btn"
        :disabled="disabled"
        :title="props.hasUsableSnapshot ? '不查外部数据，改用已有数据继续生成报告' : '不查外部数据'"
        @click="onDeclineClick"
      >
        不查
      </button>
    </div>
  </div>
</template>

<style scoped>
.paid-pin {
  max-width: 720px;
  margin: 0 auto 8px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  padding: 11px 13px;
  box-shadow: var(--yfn-shadow-panel);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.paid-pin-hd {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.paid-pin-ul {
  margin: 0;
  padding-left: 16px;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-body);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.paid-pin-warn {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-ochre-hi);
  font-weight: var(--yfn-fw-semibold);
}

.paid-pin-key-warn {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-primary);
  background: var(--yfn-warning-50);
  border-radius: var(--yfn-radius-sm);
  padding: 4px 8px;
}

.paid-pin-acts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
</style>
