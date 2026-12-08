<script setup lang="ts">
// Analysis methods: the explicit selector opened from the composer's "Analysis method" entry (docs/agent/ANALYSIS-METHODS-CONTRACT.md).
// Everything shown here comes from the backend catalog (local agent service, no business request). Browsing previews a method's branch
// blueprint with the SAME graph component the finished analysis uses, every node unexamined and labelled "not an analysis". Choosing
// a method only remembers its id for the next message: nothing is sent, and no tool, scope or data access is granted.
import { computed } from 'vue'
import { t } from '../../i18n'
import AgentAnalysisGraph from './AgentAnalysisGraph.vue'
import { previewNodes } from './agentAnalysis'
import type { AgentAnalysisState } from './useAgentAnalysis'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

const props = defineProps<{ state: AgentAnalysisState; locked: boolean }>()

const methods = computed(() => props.state.methods.value ?? [])
const previewed = computed(() => props.state.previewed.value)
const blueprint = computed(() => (previewed.value ? previewNodes(previewed.value) : []))
const chosen = computed(() => props.state.selectedId.value)
</script>

<template>
  <section id="agent-panel-analysis" class="stack" data-agent="analysis-panel" :aria-label="t('agent.analysis.panelTitle')">
    <div class="card-h"><AgentNextIcon name="branch"/><b>{{ t('agent.analysis.panelTitle') }}</b><button type="button" class="link-btn r" data-agent="analysis-close" @click="state.close()">{{ t('agent.analysis.close') }}</button></div>
    <p class="fine" data-agent="analysis-intro">{{ t('agent.analysis.intro') }}</p>
    <p v-if="state.loading.value" class="fine" role="status" data-agent="analysis-loading">{{ t('agent.analysis.loading') }}</p>
    <div v-else-if="state.error.value" class="stack" role="alert" data-agent="analysis-error"><p class="error-text">{{ state.error.value }}</p><div class="actions"><button type="button" class="btn sm" data-agent="analysis-retry" @click="state.load()">{{ t('agent.analysis.retry') }}</button></div></div>
    <template v-else-if="state.methods.value!==null">
      <p v-if="methods.length===0" class="empty" data-agent="analysis-empty">{{ t('agent.analysis.empty') }}</p>
      <template v-else>
        <div class="grid-cards" :aria-label="t('agent.analysis.listLabel')" data-agent="analysis-methods"><article v-for="method in methods" :key="method.id" class="a-card">
          <div class="a-top"><span class="a-ico"><AgentNextIcon name="branch"/></span><div class="a-ttl"><b>{{ method.title }}</b></div></div><p class="a-desc">{{ method.description }}</p>
          <div class="a-foot"><button type="button" class="btn xs" :class="{primary:previewed?.id===method.id}" :aria-pressed="previewed?.id===method.id" :data-method="method.id" @click="state.preview(method.id)">{{ t('agent.analysis.preview.title',{title:method.title}) }}</button><span v-if="chosen===method.id" class="tag ok" data-agent="analysis-chosen">{{ t('agent.analysis.selected') }}</span></div>
        </article></div>
        <div class="actions"><button v-if="previewed" type="button" class="btn primary sm" data-agent="analysis-use" :disabled="locked || chosen===previewed.id" @click="state.choose(previewed.id)">{{ chosen===previewed.id ? t('agent.analysis.selected') : t('agent.analysis.use') }}</button><button v-if="chosen!==null" type="button" class="btn sm" data-agent="analysis-ordinary" :disabled="locked" @click="state.choose(null)">{{ t('agent.analysis.ordinary') }}</button></div>
        <p v-if="locked" class="fine" role="status">{{ t('agent.analysis.locked') }}</p><p v-else-if="chosen===null" class="fine" data-agent="analysis-ordinary-hint">{{ t('agent.analysis.ordinaryHint') }}</p>
        <AgentAnalysisGraph v-if="previewed" :key="previewed.id" kind="preview" :title="previewed.title" :nodes="blueprint" :edges="previewed.edges"/>
      </template>
    </template>
  </section>
</template>
