<script setup lang="ts">
// Read-only, immutable snapshots of the knowledge versions that were sent with ONE user message. They are not the current library
// values and must never be shown as current constraints.
import { t } from '../../i18n'
import type { KnowledgeEntry } from '../../types/agent'
import { knowledgeKindKey } from './agentKnowledge'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

defineProps<{ entries: readonly KnowledgeEntry[] }>()
</script>

<template>
  <details v-if="entries.length>0" class="exec" data-agent="knowledge-history">
    <summary><AgentNextIcon name="kb"/><b>{{ t('agent.knowledge.sent') }}</b><span class="tag">{{ entries.length }}</span><AgentNextIcon name="chev" class="chev"/></summary>
    <div class="exec-body"><details v-for="entry in entries" :key="`${entry.id}@${entry.version}`" class="subtask" data-agent="knowledge-snapshot">
      <summary><AgentNextIcon name="file"/><b>{{ entry.title }}</b><span class="tag">{{ t(knowledgeKindKey(entry.kind)) }}</span><span class="tag">v{{ entry.version }}</span></summary>
      <div class="kv-list"><p class="fine">{{ t('agent.knowledge.period',{from:entry.validFrom,to:entry.validTo}) }}</p><p class="fine">{{ entry.confirmedAt ? t('agent.knowledge.confirmedAt',{time:entry.confirmedAt}) : t('agent.knowledge.notConfirmed') }}</p><p class="fine">{{ t('agent.knowledge.sourceLine',{source:entry.source}) }}</p><pre class="raw-text" :aria-label="t('agent.knowledge.expandContent')">{{ entry.content }}</pre></div>
    </details></div>
  </details>
</template>
