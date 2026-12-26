<script setup lang="ts">
import { computed } from 'vue'
import { getSpaceMeta, type ConsoleSpaceId } from './consoleSpaces'

const props = withDefaults(
  defineProps<{
    space: ConsoleSpaceId
    title: string
    statusChip?: { text: string; cls: string } | null
    canOpenReport?: boolean
    reportOpen?: boolean
    reportButtonLabel?: string
  }>(),
  {
    statusChip: null,
    canOpenReport: false,
    reportOpen: false,
    reportButtonLabel: '',
  },
)

const emit = defineEmits<{
  (e: 'toggle-report'): void
}>()

const spaceMeta = computed(() => getSpaceMeta(props.space))

const toggleLabel = computed(() => {
  if (props.reportButtonLabel) return props.reportButtonLabel
  return props.reportOpen ? '收起右栏报告' : '打开报告'
})
</script>

<template>
  <div class="ac-space-banner" role="region" aria-label="当前岗位空间与任务标题">
    <div class="ac-space-banner-l">
      <span class="ac-space-pill" :data-space="space">
        <span class="ac-space-pill-ic" aria-hidden="true">{{ spaceMeta.icon }}</span>
        <span>{{ spaceMeta.currentLabel }}</span>
      </span>
      <strong class="ac-space-banner-title" :title="title">{{ title }}</strong>
      <span v-if="statusChip" class="chip" :class="statusChip.cls">{{ statusChip.text }}</span>
    </div>

    <div class="ac-space-banner-r">
      <button
        v-if="canOpenReport"
        type="button"
        class="btn btn-sm"
        :class="{ 'btn-primary': !reportOpen }"
        :aria-expanded="reportOpen ? 'true' : 'false'"
        :aria-label="reportOpen ? '收起右栏报告面板' : '打开右栏报告面板'"
        @click="emit('toggle-report')"
      >
        {{ toggleLabel }}
      </button>
    </div>
  </div>
</template>
