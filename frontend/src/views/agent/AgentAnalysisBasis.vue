<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../../i18n'
import { assetText as a } from './agentAssetUi'
import type { AnalysisBasis, Message, LibraryRef } from '../../types/agent'
import { describeScope } from './agentModel'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'
const props = defineProps<{basis:AnalysisBasis;messages:readonly Message[]}>()
const request = computed(() => props.messages.find(x=>x.id===props.basis.requestMessageId&&x.role==='user'))
const records = computed(() => [...(request.value?.knowledge??[]),...(request.value?.memories??[]),...(request.value?.skills??[]),...(request.value?.roleProfile?[request.value.roleProfile]:[])])
const label = (ref:LibraryRef) => { const x=records.value.find(x=>x.id===ref.id&&x.version===ref.version); return `${x?.title??ref.id} · v${ref.version}` }
</script>
<template>
  <details class="exec" data-agent="analysis-basis">
    <summary><AgentNextIcon name="layers"/><b>{{ t('agent.author.basis') }}</b><span class="tag" :class="basis.status==='incomplete'?'warn':'ok'">{{ t(basis.status==='complete'?'agent.author.complete':'agent.author.incomplete') }}</span><AgentNextIcon name="chev" class="chev"/></summary>
    <div class="exec-body">
      <p class="fine">{{ t('agent.author.basisHint') }}</p>
      <div class="kv"><span>{{ t('agent.author.scope') }}</span><b>{{ basis.dataAccess==='workspace' ? t('agent.workbench.title') : basis.scope ? describeScope(basis.scope,null) : t('agent.chat.m1Title') }}</b></div>
      <div class="kv"><span>{{ t('agent.author.selected') }}</span><b>{{ basis.role ? label(basis.role) : t('agent.author.default') }}</b></div>
      <div v-if="basis.taskId" class="kv"><span>{{ a('tasks') }}</span><b>{{ basis.taskId }}</b></div>
      <details v-if="request?.roleProfile" class="advanced"><summary>{{ t('agent.author.roleSnapshot') }}</summary><div class="advanced-body"><pre class="raw-text">{{ request.roleProfile.content }}</pre></div></details>
      <h4 class="sub-h">{{ t('agent.author.resources') }}</h4><div class="actions"><span v-for="r in [...basis.knowledgeRefs,...basis.memoryRefs,...basis.skillRefs]" :key="`${r.id}@${r.version}`" class="tag">{{ label(r) }}</span><span v-for="id in basis.researchIds" :key="id" class="tag">{{ t('agent.research.title') }} · {{ id }}</span></div>
      <div class="kv"><span>{{ t('agent.author.tools') }}</span><b>{{ basis.tools.join(' · ') || t('agent.author.none') }}</b></div><div class="kv"><span>{{ t('agent.author.evidence') }}</span><b>{{ basis.evidenceIds.join(' · ') || t('agent.author.none') }}</b></div><div class="kv"><span>MCP</span><b>{{ t('agent.author.none') }}</b></div>
    </div>
  </details>
</template>
