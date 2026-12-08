<script setup lang="ts">
// Resources the host recorded for one reply (Skill-centric API §3). `undefined` = an older record: "not recorded", never "none".
// Display only; no citation inference and no resource body (the host never sends it here).
import { computed } from 'vue'
import type { ResourceTrace } from '../../types/agentWorkspace'
import { resourceKey, resourceKindText, resourcePhaseText, resourceRangeText, summarizeResources } from './agentResourceTrace'
import { formatClock, nt } from './agentNextText'

const props = defineProps<{ resources: readonly ResourceTrace[] | undefined; compact?: boolean }>()
const summary = computed(() => summarizeResources(props.resources ?? []))
</script>

<template>
  <div data-agent="resource-trace">
    <p v-if="resources === undefined" class="fine" data-agent="resources-not-recorded">{{ nt('resourcesNotRecorded') }}</p>
    <template v-else-if="resources.length">
      <p class="fine">提示 {{ summary.hint }} · 已读取 {{ summary.read }}<template v-if="summary.unknown"> · 阶段未记录 {{ summary.unknown }}</template></p>
      <ul class="res-list">
        <li v-for="(item,index) in resources" :key="resourceKey(item,index)" :data-phase="item.phase ?? 'unknown'" data-agent="resource-row">
          <span class="tag" :class="item.phase==='read' ? 'ok' : undefined">{{ resourcePhaseText(item.phase) }}</span>
          <span class="muted">{{ resourceKindText(item.kind) }}</span>
          <b :title="item.id">{{ item.title || item.id }}</b>
          <span class="mono">v{{ item.version }}</span>
          <span v-if="!compact" class="fine">{{ resourceRangeText(item) }}<template v-if="item.source"> · {{ item.source }}</template><template v-if="item.producer"> · {{ item.producer }}</template> · {{ formatClock(item.recordedAt) }}</span>
          <span v-if="item.matchedProducts?.length" class="fine">匹配产品 {{ item.matchedProducts.join('、') }}</span>
        </li>
      </ul>
      <p v-if="!compact" class="fine">{{ nt('resourcesNote') }}</p>
    </template>
    <p v-else class="fine">{{ nt('resourcesNone') }}</p>
  </div>
</template>
