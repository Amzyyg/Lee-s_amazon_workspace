<script setup lang="ts">
import { computed } from 'vue'
import type { StatusCardModel, StatusStageTone } from './consoleSpaces'

const props = withDefaults(
  defineProps<{
    model: StatusCardModel
    reportOpen?: boolean
    openButtonText?: string
  }>(),
  {
    reportOpen: false,
    openButtonText: '打开报告 →',
  },
)

const emit = defineEmits<{
  (e: 'open-report'): void
}>()

const badgeClass = computed(() => {
  const t = props.model.badgeTone
  if (t === 'ok') return 'ac-badge--ok'
  if (t === 'warn') return 'ac-badge--warn'
  if (t === 'info') return 'ac-badge--info'
  if (t === 'err') return 'ac-badge--err'
  return 'ac-badge--idle'
})

function stageClass(tone: StatusStageTone): string {
  if (tone === 'done') return 'is-done'
  if (tone === 'now') return 'is-now'
  if (tone === 'wait') return 'is-wait'
  if (tone === 'err') return 'is-err'
  return ''
}
</script>

<template>
  <section
    class="ac-status-card"
    :class="{ 'is-warn': model.highlightWarn }"
    role="status"
    aria-live="polite"
    :aria-label="model.title"
  >
    <div class="ac-status-top">
      <div class="ac-status-head">
        <strong class="ac-status-title">{{ model.title }}</strong>
        <span class="ac-badge" :class="badgeClass">{{ model.badgeText }}</span>
      </div>

      <button
        v-if="model.canOpenReport"
        type="button"
        class="btn btn-sm"
        :class="reportOpen ? '' : 'btn-primary'"
        :aria-expanded="reportOpen ? 'true' : 'false'"
        @click="emit('open-report')"
      >
        {{ reportOpen ? '收起报告' : openButtonText }}
      </button>
    </div>

    <div v-if="model.stages.length > 0" class="ac-status-stages" aria-label="任务阶段">
      <template v-for="(stage, idx) in model.stages" :key="stage.key">
        <span class="ac-st-chip" :class="stageClass(stage.tone)">{{ stage.label }}</span>
        <span v-if="!model.parallel && idx < model.stages.length - 1" class="ac-st-arrow" aria-hidden="true">→</span>
      </template>
    </div>

    <p v-if="model.summary" class="ac-status-summary">{{ model.summary }}</p>
    <slot />
  </section>
</template>
