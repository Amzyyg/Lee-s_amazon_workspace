<script setup lang="ts">
// Standalone Agent route for the Workflow Library (/agent/workflows) and one task workspace (/agent/workflows/:taskId), inside the
// same Agent navigation shell as Model Settings. The task view is keyed by id, so switching tasks disposes the previous task's
// observation (polling, late responses) without cancelling any backend run. The normal chat (/agent) is a separate route.
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AgentTopBar from './AgentTopBar.vue'
import WorkflowLibrary from './workflow/WorkflowLibrary.vue'
import WorkflowTaskWorkspace from './workflow/WorkflowTaskWorkspace.vue'
import { wt } from './workflow/workflowText'
import './agentPrototype.css'
import './workflow/workflow.css'

const route = useRoute()
const router = useRouter()
const navOpen = ref(false)
const taskId = computed(() => (typeof route.params.taskId === 'string' && route.params.taskId !== '' ? route.params.taskId : null))

const openTask = (id: string): void => { void router.push({ name: 'agent-workflows', params: { taskId: id } }) }
const backToLibrary = (): void => { void router.push({ name: 'agent-workflows' }) }
</script>

<template>
  <div class="ap" data-agent="workflow-workspace">
    <AgentTopBar :title="wt('library')" current="workflows" main-id="agent-workflows-main" :nav-open="navOpen" @update:nav-open="navOpen=$event">
      <WorkflowTaskWorkspace v-if="taskId" :key="taskId" :task-id="taskId" @back="backToLibrary" @open-nav="navOpen=true"/>
      <WorkflowLibrary v-else @open="openTask" @open-nav="navOpen=true"/>
    </AgentTopBar>
  </div>
</template>
