<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { t } from '../../i18n'
import type { Conversation, LibraryEntry, Selection, Settings } from '../../types/agent'
import type { RoleAgentConfig } from '../../types/agentAssets'
import AgentRoleConfiguration from './AgentRoleConfiguration.vue'
import AgentRoleInvoke from './AgentRoleInvoke.vue'
import { assetText as a } from './agentAssetUi'
import type { AgentRolesState } from './useAgentRoles'
import AgentMarkdown from './AgentMarkdownView'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'
const props = withDefaults(defineProps<{state: AgentRolesState; locked: boolean; settings?: Settings|null; session?: Conversation|null; selection?: Selection}>(), {settings:null,session:null,selection:()=>({channelId:'',modelId:'',thinkingLevel:'auto'})})
const emit = defineEmits<{useRole: []; openNav: []; authoring: []; invoke: [value: {role:LibraryEntry;task:string;evidenceIds:string[]}]}>()
const historical = ref<number | null>(null)
const editingOpen = ref(false), preview = ref(false), detailOpen = ref(false)
const current = computed(() => props.state.editing.value)
const previous = computed(() => props.state.history.value.find(item => item.version === historical.value))
const disabled = computed(() => props.locked || props.state.busy.value)
const query = ref('')
const filterOpen = ref(false), formId = useId()
const visibleRoles = computed(() => (props.state.items.value ?? []).filter(item => `${item.title} ${item.summary}`.toLocaleLowerCase().includes(query.value.toLocaleLowerCase())))
function roleModel(entry: LibraryEntry): string {
  const selected = entry.agent?.selection
  if (!entry.agent) return '文字角色 · 未升级'
  if (!selected) return a('inherit')
  return props.settings?.channels.find(channel => channel.id === selected.channelId)?.models.find(model => model.id === selected.modelId)?.name || selected.modelId
}
function editRole(entry: LibraryEntry): void { select(entry); if (current.value?.id === entry.id) editingOpen.value = true }
watch(() => props.state.dirty.value, dirty => { if (dirty) { editingOpen.value = true; detailOpen.value = true } }, {immediate:true})
watch(() => props.state.history.value, items => { historical.value = items[0]?.version ?? null })
function select(entry: LibraryEntry | null): void {
  if (props.state.dirty.value && current.value?.id === entry?.id) { editingOpen.value=true; detailOpen.value=true; return }
  props.state.edit(entry)
  if (props.state.editing.value?.id !== entry?.id) return
  if (props.state.dirty.value) return
  editingOpen.value = entry === null; detailOpen.value = true; preview.value = false; historical.value = null
}
function cancelEdit(): void {
  if (disabled.value) return
  props.state.replace.value = true
  props.state.edit(current.value)
  editingOpen.value = false
}
async function save(): Promise<void> {
  await props.state.save()
  if (!props.state.error.value && !props.state.dirty.value) editingOpen.value = false
}
/** Readable summary of a role's Agent configuration (exact IDs / versions kept verbatim); the stored JSON stays inspectable. */
function agentRows(cfg: RoleAgentConfig | null | undefined): Array<{ key: string; label: string; value: string; mono: boolean }> {
  if (!cfg) return (['modelBinding', 'dataMode', 'mounts', 'guides', 'delegates', 'cap'] as const).map(key => ({ key, label: a(key), value: '—', mono: false }))
  const sel = cfg.selection
  return [
    { key: 'modelBinding', label: a('modelBinding'), value: sel ? `${sel.channelId} / ${sel.modelId} / ${sel.thinkingLevel}` : a('inherit'), mono: !!sel },
    { key: 'dataMode', label: a('dataMode'), value: a(cfg.dataMode === 'inherit' ? 'readOnly' : 'evidenceOnly'), mono: false },
    { key: 'mounts', label: a('mounts'), value: cfg.skills.map(x => `${x.id}@v${x.version}`).join(', ') || a('none'), mono: cfg.skills.length > 0 },
    { key: 'guides', label: a('guides'), value: cfg.guides.map(x => `${x.kind}:${x.id}@v${x.version}${x.resourceId ? `/${x.resourceId}` : ''}`).join(', ') || a('none'), mono: cfg.guides.length > 0 },
    { key: 'delegates', label: a('delegates'), value: cfg.delegates.join(', ') || a('none'), mono: cfg.delegates.length > 0 },
    { key: 'cap', label: a('cap'), value: String(cfg.maxDelegations), mono: true },
  ]
}
const configDiff = computed(() => { const now = agentRows(current.value?.agent), before = agentRows(previous.value?.agent); return now.map((row, index) => ({ key: row.key, label: row.label, now: row.value, before: before[index]?.value ?? '—', changed: row.value !== (before[index]?.value ?? '—') })) })
function download(): void {
  const text = current.value?.content
  if (!text) return
  const url = URL.createObjectURL(new Blob([text], {type:'text/markdown;charset=utf-8'}))
  const a = document.createElement('a'); a.href = url; a.download = 'agent.md'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>
<template>
  <div class="ap" data-agent="roles-view">
    <section class="view asset">
      <header class="topbar" data-agent="manage-bar">
        <button type="button" class="icon-btn only-narrow" aria-label="展开导航" @click="emit('openNav')"><AgentNextIcon name="menu"/></button>
        <div class="tb-title"><h1>角色</h1><span class="tb-sub">{{state.items.value?.length ?? '—'}} 个角色 · {{state.items.value?.filter(item=>item.status==='active').length ?? '—'}} 个已启用</span></div>
        <div class="tb-actions">
          <button v-if="state.dirty.value" type="button" class="btn sm" @click="detailOpen=true;editingOpen=true">继续草稿</button>
          <details class="top-menu"><summary class="icon-btn" aria-label="角色更多操作"><AgentNextIcon name="more"/></summary><div class="top-menu-body"><button type="button" class="btn sm ghost" :disabled="disabled" @click="state.load">{{state.busy.value ? t('agent.action.loading') : '加载 / 刷新'}}</button><button type="button" class="btn sm ghost" @click="filterOpen=!filterOpen">搜索角色</button><button type="button" class="btn sm ghost" @click="emit('authoring')">AI 草稿</button></div></details>
          <button type="button" class="btn primary sm" data-agent="role-new" :disabled="disabled || !state.items.value" @click="select(null)"><AgentNextIcon name="plus" class="sm"/>新建角色</button>
        </div>
      </header>
      <div class="asset-scroll"><div class="asset-inner">
        <div class="banner info"><AgentNextIcon name="info"/><span>角色定义说明、默认模型与可挂载的 Skills。委派默认关闭，执行时须有本轮授权，并受角色白名单、数据范围和次数限制；角色设置不授予额外工具权限。</span></div>
        <p v-if="state.notice.value" class="notice-text" role="status">{{state.notice.value}}</p>
        <p v-if="state.error.value && !detailOpen" class="error-text" role="alert">{{state.error.value}}</p>
        <div v-if="!state.items.value" class="empty asset-grid"><p>{{state.busy.value ? t('agent.action.loading') : t('agent.polish.loadHint')}}</p><button type="button" class="btn sm" :disabled="disabled" @click="state.load">{{t('agent.author.load')}}</button></div>
        <template v-else>
          <div v-if="filterOpen" class="toolbar"><label class="search grow"><AgentNextIcon name="search"/><input v-model="query" type="search" aria-label="搜索角色" placeholder="搜索角色名称或说明"/></label><button type="button" class="btn sm" @click="query='';filterOpen=false">收起</button></div>
          <div v-if="visibleRoles.length" class="grid-cards asset-grid" data-agent="role-cards">
            <article v-for="item in visibleRoles" :key="item.id" class="a-card" :class="{off:item.status!=='active'}">
              <div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="user"/></span><div class="a-ttl"><b>{{item.title}}</b><code>{{roleModel(item)}}</code></div></div>
              <div class="a-desc">{{item.summary || item.content}}</div>
              <div class="a-tags"><span v-for="skill in item.agent?.skills ?? []" :key="skill.id" class="tag info">{{skill.id}} @v{{skill.version}}</span><span v-if="!item.agent?.skills.length" class="tag">未挂载 Skill</span></div>
              <div class="a-foot"><span>{{t(`agent.author.${item.status}`)}} · v{{item.version}}</span><span class="sp"/><button type="button" class="btn xs" :disabled="disabled" @click="select(item)">详情</button><button type="button" class="btn xs" :disabled="disabled" @click="editRole(item)">编辑</button></div>
            </article>
          </div>
          <div v-else class="empty asset-grid">{{state.items.value.length ? '没有匹配的角色。' : t('agent.polish.noRoles')}}</div>
        </template>
      </div></div>
      <AgentAssetDialog :open="detailOpen" :title="editingOpen ? (current ? '编辑角色' : '新建角色') : current?.title || '角色详情'" :wide="!editingOpen" :busy="disabled" @close="detailOpen=false">
        <p v-if="state.error.value" class="error-text" role="alert">{{state.error.value}}</p>
        <p v-if="state.notice.value" class="notice-text" role="status">{{state.notice.value}}</p>
        <form v-if="editingOpen" :id="formId" data-agent="role-editor" @submit.prevent="save">
          <fieldset class="form-fields" :disabled="disabled">
            <AgentFormField v-slot="{id}" label="角色名称"><input :id="id" v-model="state.draft.title" class="input" maxlength="100" required/></AgentFormField>
            <AgentFormField v-slot="{id}" label="角色说明 / 指令" :hint="`${state.draft.content.length} / 8000 · ${state.dirty.value ? t('agent.polish.unsaved') : '修改后另行保存草稿'}`"><textarea :id="id" v-model="state.draft.content" class="textarea" rows="4" maxlength="8000" required spellcheck="false"/></AgentFormField>
            <AgentRoleConfiguration v-model="state.draft.agent" :settings="settings" :roles="state.items.value ?? []" :role-id="current?.id" :locked="disabled"/>
            <details class="advanced"><summary>摘要、来源与正文预览</summary><div class="advanced-body"><AgentFormField v-slot="{id}" :label="t('agent.author.summary')"><input :id="id" v-model="state.draft.summary" class="input" maxlength="300"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.author.source')"><input :id="id" v-model="state.draft.source" class="input" maxlength="300" required/></AgentFormField><div class="seg"><button type="button" :aria-pressed="!preview" @click="preview=false">说明</button><button type="button" :aria-pressed="preview" @click="preview=true">正文预览</button></div><AgentMarkdown v-if="preview" class="ap-prose" :source="state.draft.content" document-style/><p v-else class="fine">{{t('agent.polish.draftHint')}}</p><label v-if="state.dirty.value" class="check-row"><input v-model="state.replace.value" type="checkbox"/>{{t('agent.author.replace')}}</label></div></details>
          </fieldset>
        </form>
        <article v-else-if="current" data-agent="role-detail">
          <div class="a-tags"><span class="tag" :class="{ok:current.status==='active'}">{{t(`agent.author.${current.status}`)}}</span><span class="tag">v{{current.version}}</span><span class="tag">{{roleModel(current)}}</span></div>
          <p v-if="current.summary" class="fine">{{current.summary}}</p><AgentMarkdown class="ap-prose" :source="current.content" document-style/>
          <details v-if="current.agent" class="advanced" data-agent="role-agent-summary"><summary>智能体配置与精确挂载版本</summary><div class="advanced-body"><div v-for="row in agentRows(current.agent)" :key="row.key" class="kv"><span>{{row.label}}</span><b :class="{mono:row.mono}">{{row.value}}</b></div><details class="advanced"><summary>{{a('rawInspect')}}</summary><pre class="raw-text">{{JSON.stringify(current.agent,null,2)}}</pre></details></div></details>
          <AgentRoleInvoke :role="current" :session="session" :selection="selection" :locked="disabled" @invoke="detailOpen=false;emit('invoke',$event)"/>
          <details class="advanced"><summary>来源与版本管理</summary><div class="advanced-body"><div class="kv"><span>{{t('agent.author.source')}}</span><b>{{current.source}}</b></div><div class="kv"><span>{{t('agent.library.field.updated')}}</span><b>{{current.updatedAt}}</b></div><div class="actions"><button type="button" class="btn sm" :disabled="disabled" @click="state.action('history')">{{t('agent.author.history')}}</button><button type="button" class="btn sm" @click="download">{{t('agent.author.export')}}</button><button v-if="current.status!=='retired'" type="button" class="btn sm danger" :disabled="disabled" @click="state.action('retire')">{{t('agent.author.retire')}}</button></div></div></details>
          <section v-if="state.history.value.length" data-agent="role-history-compare"><AgentFormField v-slot="{id}" :label="t('agent.author.previous')"><select :id="id" v-model="historical" class="select"><option v-for="item in state.history.value" :key="item.version" :value="item.version">v{{item.version}} · {{t(`agent.author.${item.status}`)}}</option></select></AgentFormField><div class="row2"><div><h4 class="sub-h">{{t('agent.author.current')}} · v{{current.version}}</h4><pre class="raw-text">{{current.content}}</pre></div><div><h4 class="sub-h">{{t('agent.author.previous')}} · v{{historical}}</h4><pre class="raw-text">{{previous?.content}}</pre></div></div><div class="tbl-card"><table class="tbl" data-agent="role-config-compare"><thead><tr><th>{{a('field')}}</th><th>{{t('agent.author.current')}}</th><th>{{t('agent.author.previous')}}</th></tr></thead><tbody><tr v-for="row in configDiff" :key="row.key"><th>{{row.label}}</th><td>{{row.now}}</td><td>{{row.before}}</td></tr></tbody></table></div><button type="button" class="btn sm" :disabled="historical===null || disabled" @click="state.action('restore',historical!)">{{t('agent.author.restore')}}</button></section>
        </article>
        <template #footer>
          <template v-if="editingOpen"><button type="button" class="btn" :disabled="disabled" @click="cancelEdit">{{t('agent.author.cancel')}}</button><button type="submit" :form="formId" class="btn primary" :disabled="disabled">{{t('agent.author.save')}}</button></template>
          <template v-else-if="current"><button type="button" class="btn" :disabled="disabled" @click="editingOpen=true">编辑</button><button v-if="current.status==='draft'" type="button" class="btn primary" :disabled="disabled" @click="state.action('activate')">{{t('agent.author.publish')}}</button><button v-if="current.status==='active'" type="button" class="btn primary" :disabled="disabled" @click="state.pick(current);detailOpen=false;emit('useRole')">{{a('useRole')}}</button></template>
        </template>
      </AgentAssetDialog>
    </section>
  </div>
</template>
