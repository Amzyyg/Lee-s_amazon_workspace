<script setup lang="ts">
// Standalone /agent/settings uses the approved navigation shell, not the former ERP-like top strip.
// These exits retain the existing browser-history behavior and shared authentication control.
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '../../i18n'
import { nt } from './agentNextText'
import { planChatReturn, planWorkbenchReturn, WORKBENCH_PATH } from './agentWorkspace'
import SessionControl from '../../components/auth/SessionControl.vue'
import AgentNextIcon from './AgentNextIcon.vue'
const props = withDefaults(defineProps<{ title: string; current: 'chat'|'settings'|'workflows'; navOpen?: boolean; mainId?: string }>(), { navOpen: false, mainId: 'agent-settings-main' })
const emit = defineEmits<{ 'update:navOpen': [value: boolean] }>()
const router = useRouter()
const collapsed = ref(false), workspaceClosed = ref(false)
const workbenchHref = computed(() => router.resolve({ path: WORKBENCH_PATH }).href)
const chatHref = computed(() => router.resolve({ name: 'agent-chat' }).href)
const items = [
  { view: 'chat', label: '对话', icon: 'chat' },
  { view: 'packages', label: 'Skills', icon: 'skill' },
  { view: 'documents', label: '知识库', icon: 'kb' },
  { view: 'roles', label: '角色', icon: 'role' },
  { view: 'mcp', label: 'MCP 配置', icon: 'mcp' },
] as const
function plain(event: MouseEvent): boolean { return event.button===0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey }
function previous(): unknown { return router.options.history.state?.back }
function goWorkbench(event: MouseEvent): void {
  if(!plain(event)) return
  event.preventDefault()
  if(planWorkbenchReturn(previous()).kind==='back') router.back()
  else void router.push(WORKBENCH_PATH)
}
function goChat(event: MouseEvent): void {
  if(!plain(event)) return
  event.preventDefault()
  if(planChatReturn(previous()).kind==='back') router.back()
  else void router.push({name:'agent-chat'})
}
</script>
<template>
  <a class="skip-link" :href="`#${props.mainId}`">{{ t('shell.skipToContent') }}</a>
  <div class="app asset-view side-off" :class="{'nav-mini':collapsed,'nav-open':props.navOpen}" @keydown.esc="emit('update:navOpen',false)">
    <aside id="agent-settings-nav" class="nav" :aria-label="t('agent.workspace.rail')">
      <div class="nav-head"><span class="brand-mark" aria-hidden="true"><AgentNextIcon name="logo"/></span><span class="brand-txt"><b>{{ nt('brand') }}</b><span>{{ nt('version') }}</span></span><button type="button" class="icon-btn nav-collapse" :aria-expanded="!collapsed" aria-controls="agent-settings-nav" :aria-label="collapsed ? nt('expandNav') : nt('collapseNav')" @click="collapsed=!collapsed"><AgentNextIcon name="sidebar"/></button><button type="button" class="icon-btn nav-close" :aria-label="nt('closeNav')" @click="emit('update:navOpen',false)"><AgentNextIcon name="x"/></button></div>
      <a class="new-conv" data-agent="to-chat" :href="chatHref" :title="t('agent.settings.toChat')" @click="goChat"><AgentNextIcon name="chat"/><span class="lbl">{{ t('agent.settings.toChat') }}</span></a>
      <div class="nav-scroll"><div class="nav-section"><button type="button" class="ws-toggle" :aria-expanded="!workspaceClosed" aria-controls="agent-settings-sections" @click="workspaceClosed=!workspaceClosed"><span class="ws-title">{{ nt('workspace') }}</span><span class="ws-en">{{ nt('workspaceEn') }}</span><AgentNextIcon name="chev" class="chev"/></button><nav id="agent-settings-sections" class="ws-list" :hidden="workspaceClosed && !collapsed" :aria-label="t('agent.nav.sections')"><router-link v-for="item in items" :key="item.view" class="nav-item" :to="{name:'agent-chat',query:{agentView:item.view}}" :title="item.label"><AgentNextIcon :name="item.icon"/><span class="lbl">{{ item.label }}</span></router-link><router-link class="nav-item" data-agent="nav-workflows" :class="{active:current==='workflows'}" :aria-current="current==='workflows' ? 'page' : undefined" :to="{name:'agent-workflows'}" title="工作流库"><AgentNextIcon name="branch"/><span class="lbl">工作流库</span></router-link></nav></div><section class="nav-section recent-sec"><div class="nav-label">{{ nt('recent') }}</div><p class="fine">会话历史在对话中心查看</p></section></div>
      <div class="nav-foot"><router-link class="nav-item" :class="{active:current==='settings'}" :aria-current="current==='settings' ? 'page' : undefined" :to="{name:'agent-settings'}" :title="nt('models')"><AgentNextIcon name="model"/><span class="lbl">{{ nt('models') }}</span></router-link><details class="top-menu account-menu"><summary class="nav-item" aria-label="账户与工作台"><AgentNextIcon name="user"/><span class="lbl">账户与工作台</span><AgentNextIcon name="chev" class="sm"/></summary><div class="top-menu-body"><a class="btn ghost sm" data-agent="back-workbench" :href="workbenchHref" @click="goWorkbench"><AgentNextIcon name="left"/>{{ nt('backToErp') }}</a><SessionControl variant="agent"/><p class="fine">{{ t('agent.scope.isolation') }}</p></div></details></div>
    </aside>
    <button v-if="navOpen" type="button" class="scrim" tabindex="-1" :aria-label="nt('closeNav')" @click="emit('update:navOpen',false)"/>
    <main class="main"><section class="view asset" :aria-label="title"><slot/></section></main>
  </div>
</template>
