<script setup lang="ts">
import { t } from '../../i18n'
import type { EvidenceRef } from '../../types/agent'
import AgentNextIcon from './AgentNextIcon.vue'

defineProps<{ evidence: readonly EvidenceRef[] }>()
const emit = defineEmits<{ open: [id: string] }>()
const grain = (item: EvidenceRef): string | null => {
  const value = item.query?.grain
  return typeof value === 'string' && value ? value : null
}
</script>

<template>
  <details v-if="evidence.length" class="exec" data-agent="reply-evidence">
    <summary><AgentNextIcon name="evidence" class="sm"/><b>{{ t('agent.workspace.evidenceForReply') }}</b><span>{{ evidence.length }}</span><AgentNextIcon name="chev" class="chev sm"/></summary>
    <div class="exec-body"><p class="fine">{{ t('agent.workspace.evidenceNote') }}</p><div v-for="item in evidence" :key="item.id" class="cites"><button type="button" class="cite" :title="item.id" @click="emit('open',item.id)"><AgentNextIcon name="db" class="sm"/><i>#{{ item.id.slice(0,8) }}</i></button><span v-if="item.kind==='workbench' && item.source" class="tag">{{ t('agent.workspace.source') }}: {{ item.source }}</span><span v-if="grain(item)" class="tag">{{ t('agent.workspace.grain') }}: {{ grain(item) }}</span><span v-if="item.completeness" class="tag">{{ t('agent.workspace.completeness') }}: {{ item.completeness }}</span><span v-if="item.truncated" class="tag warn">{{ t('agent.evidence.truncated') }}</span></div></div>
  </details>
</template>
