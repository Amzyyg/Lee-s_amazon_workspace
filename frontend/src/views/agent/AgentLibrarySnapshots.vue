<script setup lang="ts">
// Read-only, immutable snapshots of the memory or skill revisions that were sent with ONE user message. They are exactly what was sent,
// with their version and user-entered source; they are not the current library values and must never be shown as current.
import { t } from '../../i18n'
import type { LibraryEntry } from '../../types/agent'
import { libraryScopeText } from './agentLibrary'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

defineProps<{ entries: readonly LibraryEntry[]; kind: 'memory' | 'skill' }>()
</script>

<template>
  <details v-if="entries.length>0" class="exec" :data-agent="`${kind}-history`">
    <summary><AgentNextIcon :name="kind==='memory'?'memory':'skill'"/><b>{{ t(kind==='memory'?'agent.memory.sent':'agent.skill.sent') }}</b><span class="tag">{{ entries.length }}</span><AgentNextIcon name="chev" class="chev"/></summary>
    <div class="exec-body"><details v-for="entry in entries" :key="`${entry.id}@${entry.version}`" class="subtask" :data-agent="`${kind}-snapshot`">
      <summary><AgentNextIcon name="file"/><b>{{ entry.title }}</b><span class="tag">v{{ entry.version }}</span></summary>
      <div class="kv-list"><p class="fine">{{ entry.scope===null ? t('agent.library.scope.workspace') : libraryScopeText(entry.scope) }}</p><p class="fine">{{ t('agent.library.sourceLine',{source:entry.source}) }}</p><p v-if="entry.summary" class="fine">{{ entry.summary }}</p><pre class="raw-text" :aria-label="t('agent.knowledge.expandContent')">{{ entry.content }}</pre></div>
    </details></div>
  </details>
</template>
