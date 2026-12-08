<script setup lang="ts">
import { t } from '../../i18n'
import { RESEARCH_DISPLAY_LIMIT, researchStateKey, researchTitle, sitesOf } from './agentResearch'
import type { useAgentResearch } from './useAgentResearch'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'
const props = defineProps<{ state: ReturnType<typeof useAgentResearch>; locked: boolean }>()
</script>

<template>
  <section class="card stack" data-agent="research-panel" :aria-label="t('agent.research.title')">
    <div class="card-h"><AgentNextIcon name="db"/><b>{{ t('agent.research.title') }}</b></div>
    <p class="fine">{{ t('agent.research.boundary') }}</p><p class="fine">{{ t('agent.research.share') }}</p>
    <div class="actions"><button type="button" class="btn sm" :disabled="locked || state.loading.value || state.attaching.value" data-agent="research-load" @click="state.loadOptions">{{ state.loading.value ? t('agent.action.loading') : t('agent.research.load') }}</button></div>
    <template v-if="state.options.value">
      <p class="fine">{{ t('agent.research.businessDate',{date:state.options.value.businessDate,zone:state.options.value.timeZone}) }}</p><p v-if="state.options.value.projects.length===0" class="empty">{{ t('agent.research.emptyProjects') }}</p>
      <div v-else>
        <AgentFormField v-slot="{id}" :label="t('agent.research.project')"><select :id="id" :value="state.draft.projectId" class="select" :disabled="locked || state.attaching.value" @change="state.chooseProject(($event.target as HTMLSelectElement).value)"><option value="">{{ t('agent.default.choose') }}</option><option v-for="project in state.options.value.projects" :key="project.projectId" :value="project.projectId">{{ project.name }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.research.site')"><select :id="id" v-model="state.draft.siteCode" class="select" :disabled="locked || state.attaching.value || !state.draft.projectId"><option value="">{{ t('agent.default.choose') }}</option><option v-for="site in sitesOf(state.options.value,state.draft.projectId)" :key="site.siteCode" :value="site.siteCode">{{ site.label }} · {{ site.siteCode }}</option></select></AgentFormField>
        <AgentFormField v-slot="{id}" :label="t('agent.research.date')"><input :id="id" v-model="state.draft.date" class="input" type="date" :max="state.options.value.businessDate" :disabled="locked || state.attaching.value"/></AgentFormField>
        <button type="button" class="btn primary sm" data-agent="research-attach" :disabled="locked || state.attaching.value || state.loading.value" @click="state.attach">{{ state.attaching.value ? t('agent.research.attaching') : t('agent.research.attach') }}</button>
      </div>
    </template>
    <ul v-if="state.issues.value.length" class="error-text" role="alert"><li v-for="issue in state.issues.value" :key="issue">{{ issue }}</li></ul><p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p>
    <div class="card-h"><AgentNextIcon name="history"/><b>{{ t('agent.research.saved',{n:state.refs.value.length}) }}</b></div><p class="fine">{{ t('agent.research.historyNote') }}</p><p v-if="!state.refs.value.length" class="empty">{{ t('agent.research.emptySaved') }}</p>
    <article v-for="item in state.refs.value" :key="item.id" class="stack" data-agent="research-saved">
      <label class="pop-row check-row"><input type="checkbox" :checked="state.selectedIds.value.includes(item.id)" :disabled="locked || state.attaching.value || (!state.selectedIds.value.includes(item.id) && state.selectedIds.value.length>=2)" @change="state.toggle(item.id)"/><span class="tx"><b>{{ researchTitle(item) }}</b><span>{{ t(researchStateKey(item.state)) }} · {{ t('agent.research.counts',{available:item.availableCount,total:item.itemCount}) }}</span><span>{{ t('agent.research.importedAt',{time:item.retrievedAt}) }}</span></span></label>
      <div class="actions"><button type="button" class="btn xs" :aria-expanded="!!state.details[item.id]" @click="state.toggleDetail(item)">{{ state.details[item.id] ? t('agent.evidence.hide') : t('agent.research.read') }}</button></div>
      <div v-if="state.details[item.id]" role="status"><p v-if="state.details[item.id]!.state==='loading'" class="fine">{{ t('agent.action.loading') }}</p><p v-else-if="state.details[item.id]!.state==='error'" class="error-text">{{ state.details[item.id]!.text }}</p><template v-else><p class="fine">{{ t('agent.research.datesNote') }}<span v-if="state.details[item.id]!.cut"> · {{ t('agent.evidence.cut',{n:RESEARCH_DISPLAY_LIMIT}) }}</span></p><pre class="raw-text" tabindex="0">{{ state.details[item.id]!.text }}</pre></template></div>
    </article>
  </section>
</template>
