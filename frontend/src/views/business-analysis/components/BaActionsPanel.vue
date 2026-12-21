<script setup lang="ts">
import { computed } from 'vue'
import type { BaTone } from '../baColors'
import type { BaActionItem } from '../baUiTypes'
import BaBadge from './BaBadge.vue'
import BaNote from './BaNote.vue'
import BaPanel from './BaPanel.vue'

const props = defineProps<{
  items: readonly BaActionItem[]
  title?: string
  note?: string
}>()

const topItems = computed(() => props.items.slice(0, 5))
const resolvedTitle = computed(
  () => props.title || `该做什么？（优先行动 Top ${Math.min(5, props.items.length || 5)}）`,
)
const resolvedNote = computed(
  () => props.note || '按涉及金额与紧急程度排序，点右侧按钮可直接定位处理',
)

function moneyClass(tone?: BaTone): string {
  if (tone === 'neg') return 'yfn-num-neg'
  if (tone === 'warn') return 'yfn-num-warn'
  return 'yfn-num-pos'
}
</script>

<template>
  <BaPanel :title="resolvedTitle" :note="resolvedNote">
    <BaNote v-if="topItems.length === 0" text="当前筛选条件下暂无待处理行动项。" />
    <div v-else class="yfn-actions-list">
      <div
        v-for="(it, idx) in topItems"
        :key="it.key ?? `${it.title}-${idx}`"
        class="yfn-action-row"
        :class="it.tone ? `yfn-action-row--${it.tone}` : ''"
      >
        <div class="yfn-action-head">
          <div class="yfn-action-tags">
            <span class="yfn-action-rank">#{{ idx + 1 }}</span>
            <BaBadge v-if="it.tag" :text="it.tag" :tone="it.tone || 'info'" />
            <span v-if="it.money" class="yfn-action-money" :class="moneyClass(it.tone)">{{ it.money }}</span>
          </div>
          <button v-if="it.onAction" type="button" class="yfn-btn yfn-btn--primary" @click="it.onAction()">
            {{ it.cta || '定位 →' }}
          </button>
        </div>
        <div class="yfn-action-title">{{ it.title }}</div>
        <div v-if="it.detail" class="yfn-action-detail">{{ it.detail }}</div>
      </div>
    </div>
  </BaPanel>
</template>
