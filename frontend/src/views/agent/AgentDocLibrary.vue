<script setup lang="ts">
import { reconcileSwitch } from './agentPresentationSwitch'
// Knowledge Base document libraries (contract §6): libraries with enabled flags, UTF-8 text documents only (the server's actual
// supportedExtensions; PDF / Office rejected explicitly), detail view and edits, retire (never erase). Nothing loads on mount:
// the parent loads explicitly when the tab is first opened. Every write carries the current revision; 409 reloads.
import { computed, reactive, ref, useId, watch } from 'vue'
import type { KnowledgeDocument, KnowledgeLibrary } from '../../types/agentWorkspace'
import type { AgentKnowledgeBaseState } from './useAgentKnowledgeBase'
import { formatDateTime, nt, type NextKey } from './agentNextText'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentAssetInspector from './AgentAssetInspector.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'

const props = defineProps<{ state: AgentKnowledgeBaseState; locked?: boolean }>()

const formId = useId()
const view = computed(() => props.state.view.value)
const busy = computed(() => props.state.busy.value || props.state.loading.value || props.locked === true)
const selectedLibrary = ref<string | null>(null)
const libForm = reactive<{ open: boolean; id: string | null; name: string; description: string; enabled: boolean }>({ open: false, id: null, name: '', description: '', enabled: true })
const confirm = ref<{ kind: 'retire' | 'deleteLibrary'; id: string; name: string } | null>(null)
const editing = ref(false)
const editText = ref('')
const dragOver = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const query = ref(''), statusFilter = ref(''), detailOpen = ref(false)
async function openDocument(id:string):Promise<void>{await props.state.openDocument(id);detailOpen.value=props.state.detail.value!==null}

const libraries = computed<KnowledgeLibrary[]>(() => view.value?.libraries ?? [])
const activeLibrary = computed(() => libraries.value.find((item) => item.id === selectedLibrary.value) ?? libraries.value[0] ?? null)
const documents = computed<KnowledgeDocument[]>(() => (view.value?.documents ?? []).filter(doc => (!selectedLibrary.value || doc.libraryId===selectedLibrary.value) && (!query.value || doc.name.toLocaleLowerCase().includes(query.value.toLocaleLowerCase())) && (!statusFilter.value || doc.status===statusFilter.value)))
const liveCount = (libraryId: string): number => (view.value?.documents ?? []).filter((doc) => doc.libraryId === libraryId && doc.status !== 'retired').length
const readyCount = (libraryId: string): number => (view.value?.documents ?? []).filter(doc => doc.libraryId === libraryId && doc.status === 'ready').length
const accept = computed(() => (view.value?.supportedExtensions ?? []).join(','))
const extText = computed(() => (view.value?.supportedExtensions ?? []).join(' '))
const detail = computed(() => props.state.detail.value)
watch(() => detail.value?.id, () => { editing.value = false; editText.value = '' })
watch(libraries, (list) => { if (selectedLibrary.value && !list.some((item) => item.id === selectedLibrary.value)) selectedLibrary.value = null })

const docStatus = (status: string): string => nt(`doc_${status}` as NextKey)
const docTone = (status: string): string => (status === 'ready' ? 'ok' : status === 'retired' ? '' : status === 'failed' ? 'bad' : 'warn')

function openLibrary(library: KnowledgeLibrary | null): void {
  Object.assign(libForm, library ? { open: true, id: library.id, name: library.name, description: library.description, enabled: library.enabled } : { open: true, id: null, name: '', description: '', enabled: true })
}
async function saveLibrary(): Promise<void> {
  if (busy.value || !libForm.name.trim()) return
  if (await props.state.saveLibrary(libForm.id, { name: libForm.name.trim(), description: libForm.description.trim(), enabled: libForm.enabled })) libForm.open = false
}
async function toggleLibrary(library: KnowledgeLibrary): Promise<void> {
  if (busy.value) return
  await props.state.saveLibrary(library.id, { name: library.name, description: library.description, enabled: !library.enabled })
}
async function runConfirm(): Promise<void> {
  const target = confirm.value
  confirm.value = null
  if (!target || busy.value) return
  if (target.kind === 'retire') { if (await props.state.retireDocument(target.id) && detail.value?.id === target.id) props.state.closeDocument() }
  else await props.state.deleteLibrary(target.id)
}
function pick(): void { if (!busy.value && activeLibrary.value) fileInput.value?.click() }
function onPicked(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (activeLibrary.value) void props.state.upload(files, activeLibrary.value.id)
}
function onDrop(event: DragEvent): void {
  dragOver.value = false
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (activeLibrary.value && !busy.value) void props.state.upload(files, activeLibrary.value.id)
}
function startEdit(): void { if (detail.value) { editText.value = detail.value.content; editing.value = true } }
async function saveEdit(): Promise<void> {
  const current = detail.value
  if (!current || busy.value) return
  if (await props.state.saveDocument(current.id, { libraryId: current.libraryId, name: current.name, content: editText.value })) { editing.value = false; await props.state.openDocument(current.id) }
}
</script>

<template>
  <section data-agent="kb-documents">
    <div v-if="!view" class="empty"><p :class="state.error.value ? 'error-text' : 'fine'">{{ state.error.value || nt('kbNotLoaded') }}</p><button type="button" class="btn sm" data-agent="kb-load" :disabled="state.loading.value" @click="state.load()">{{ state.loading.value ? nt('loading') : nt('kbLoad') }}</button></div>
    <template v-else>
      <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p>
      <p v-if="editing && detail && !detailOpen" class="fine"><button type="button" class="link-btn" @click="detailOpen=true">继续编辑 {{ detail.name }} · 未保存</button></p>
      <div class="sec-h"><h2>{{ nt('kbLibraries') }}</h2><p>{{ nt('kbLibrariesHint') }}</p><div class="r"><button type="button" class="btn sm" data-agent="kb-library-new" :disabled="busy" @click="openLibrary(null)"><AgentNextIcon name="plus" class="sm"/>{{ nt('kbNewLibrary') }}</button></div></div>
      <div v-if="!libraries.length" class="empty">{{ nt('kbNoLibraries') }}</div>
      <div v-else class="grid-cards">
        <article v-for="library in libraries" :key="library.id" class="a-card" :class="{off:!library.enabled}" data-agent="kb-library">
          <div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="db"/></span><div class="a-ttl"><b>{{ library.name }}</b><code>{{ liveCount(library.id) }} 个文档 · 已索引 {{ readyCount(library.id) }}</code></div><label class="switch"><input type="checkbox" role="switch" :checked="library.enabled" :disabled="busy" :aria-label="nt('kbToggleLibrary',{name:library.name})" @change="reconcileSwitch($event,()=>libraries.find(value=>value.id===library.id)?.enabled ?? false,()=>toggleLibrary(library))"/><span class="tr"/></label></div>
          <div class="a-desc">{{ library.description || '—' }}</div><div class="prog" aria-hidden="true"><i :style="{width:`${liveCount(library.id) ? Math.round(readyCount(library.id)/liveCount(library.id)*100) : 0}%`}"/></div>
          <div class="a-foot"><span>{{ library.enabled ? '已启用' : '已停用，不参与检索' }}</span><span class="sp"/><button type="button" class="btn xs" :disabled="busy" @click="openLibrary(library)">{{ nt('kbEdit') }}</button><button type="button" class="btn xs danger" :disabled="busy || liveCount(library.id)>0" :title="liveCount(library.id)>0 ? nt('kbDeleteNeedsEmpty') : undefined" @click="confirm={kind:'deleteLibrary',id:library.id,name:library.name}">{{ nt('kbDelete') }}</button></div>
        </article>
      </div>
      <template v-if="activeLibrary">
        <div class="sec-h"><h2>{{ nt('kbDocuments') }}</h2><p>真实文本文档 · 内容修改后需重建索引</p></div>
        <div class="toolbar"><div class="search"><AgentNextIcon name="search" class="sm"/><input v-model="query" type="search" placeholder="搜索文件名" aria-label="搜索文档"/></div><select v-model="selectedLibrary" class="select toolbar-select" aria-label="按知识库筛选"><option :value="null">全部知识库</option><option v-for="library in libraries" :key="library.id" :value="library.id">{{ library.name }}</option></select><select v-model="statusFilter" class="select toolbar-select" aria-label="按状态筛选"><option value="">全部状态</option><option v-for="status in [...new Set(view.documents.map(doc=>doc.status))]" :key="status" :value="status">{{ docStatus(status) }}</option></select></div>
        <div class="tbl-card" role="region" tabindex="0" :aria-label="nt('kbDocuments')"><table class="tbl"><thead><tr><th scope="col">{{ nt('kbDocName') }}</th><th scope="col">所属库</th><th scope="col" class="r">{{ nt('kbChars') }}</th><th scope="col" class="r">{{ nt('kbChunks') }}</th><th scope="col">{{ nt('kbStatus') }}</th><th scope="col">{{ nt('kbVersion') }}</th><th scope="col">{{ nt('kbUpdated') }}</th><th scope="col"><span class="sr-only">{{ nt('kbActions') }}</span></th></tr></thead><tbody>
          <tr v-for="doc in documents" :key="doc.id" data-agent="kb-document"><td><span class="mono" style="font-size:12px">{{ doc.name }}</span></td><td>{{ libraries.find(library=>library.id===doc.libraryId)?.name || '—' }}</td><td class="num r">{{ doc.characters.toLocaleString('en-US') }}</td><td class="num r">{{ doc.chunkCount }}</td><td><span class="tag" :class="docTone(doc.status)">{{ docStatus(doc.status) }}</span></td><td class="num">v{{ doc.version }}</td><td class="num">{{ formatDateTime(doc.updatedAt) }}</td><td><button type="button" class="btn xs" data-agent="kb-document-open" :aria-label="`查看 ${doc.name} 详情`" @click="openDocument(doc.id)">{{ nt('kbView') }}</button></td></tr>
          <tr v-if="!documents.length"><td colspan="8" class="t-mute" style="text-align:center;padding:18px">{{ nt('kbNoDocuments') }}</td></tr>
        </tbody></table></div>
        <div class="sec-h"><h2>上传</h2><p>读取并保存受支持的 UTF-8 文本</p></div>
        <div class="dropzone" :class="{over:dragOver}" data-agent="kb-dropzone" @dragover.prevent="dragOver=true" @dragleave="dragOver=false" @drop.prevent="onDrop"><AgentNextIcon name="upload"/><b>拖拽文件到这里，或 <button type="button" class="link-btn" data-agent="kb-upload" :disabled="busy" @click="pick">选择文件</button></b><span>{{ nt('kbUploadHint',{ext:extText,chars:view.limits.maxDocumentCharacters.toLocaleString('en-US')}) }} {{ nt('kbSupported',{ext:extText}) }}</span><label class="switch-lbl" style="margin-top:4px">放入 <select :value="selectedLibrary ?? libraries[0]?.id" class="select" style="width:auto;height:30px" :disabled="busy" @change="selectedLibrary=($event.target as HTMLSelectElement).value"><option v-for="library in libraries" :key="library.id" :value="library.id">{{ library.name }}</option></select></label><input ref="fileInput" type="file" multiple hidden :accept="accept" @change="onPicked"/></div>
      </template>

      <AgentAssetDialog :open="libForm.open" :title="libForm.id ? '编辑知识库' : '新建知识库'" :busy="busy" @close="libForm.open=false">
        <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><form :id="formId" data-agent="kb-library-form" @submit.prevent="saveLibrary"><AgentFormField v-slot="{id}" :label="nt('kbLibraryName')"><input :id="id" v-model="libForm.name" class="input" maxlength="120" autocomplete="off" :disabled="busy" required/></AgentFormField><AgentFormField v-slot="{id}" :label="nt('kbLibraryDesc')"><textarea :id="id" v-model="libForm.description" class="textarea" rows="2" maxlength="500" :disabled="busy"/></AgentFormField><label class="check-row"><input v-model="libForm.enabled" type="checkbox" :disabled="busy"/>{{ nt('kbLibraryEnabled') }}</label></form>
        <template #footer><button type="button" class="btn" :disabled="busy" @click="libForm.open=false">{{ nt('kbCancel') }}</button><button type="submit" :form="formId" class="btn primary" :disabled="busy || !libForm.name.trim()">{{ nt('kbSave') }}</button></template>
      </AgentAssetDialog>
      <AgentAssetDialog :open="confirm!==null" :title="nt('confirmTitle')" :busy="busy" @close="confirm=null"><p v-if="confirm">{{ confirm.kind==='retire' ? nt('kbConfirmRetire',{name:confirm.name}) : nt('kbConfirmDeleteLib',{name:confirm.name}) }}</p><template #footer><button type="button" class="btn" @click="confirm=null">{{ nt('confirmCancel') }}</button><button type="button" class="btn danger" data-agent="kb-confirm" :disabled="busy" @click="runConfirm">{{ nt('confirmOk') }}</button></template></AgentAssetDialog>
      <AgentAssetInspector :open="detailOpen && detail!==null" :title="detail?.name || '文档详情'" :busy="busy" @close="detailOpen=false">
        <section v-if="detail" data-agent="kb-document-detail" :aria-label="detail.name">
          <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p>
          <div class="kv"><span>所属库</span><b>{{ libraries.find(library=>library.id===detail?.libraryId)?.name || '—' }}</b></div><div class="kv"><span>{{ nt('kbVersion') }}</span><b class="mono">v{{ detail.version }}</b></div><div class="kv"><span>{{ nt('kbChars') }}</span><b class="mono">{{ detail.characters.toLocaleString('en-US') }}</b></div><div class="kv"><span>{{ nt('kbUpdated') }}</span><b class="mono">{{ formatDateTime(detail.updatedAt) }}</b></div><div class="kv"><span>{{ nt('kbStatus') }}</span><span class="tag" :class="docTone(detail.status)">{{ docStatus(detail.status) }}</span></div><p class="fine mono">sha256 {{ detail.sha256.slice(0,16) }}…</p>
          <div class="sec-h" style="margin:14px 0 6px"><h2 style="font-size:13px">{{ editing ? nt('kbEdit') : '文档内容' }}</h2></div>
          <template v-if="editing"><div class="field"><label :for="`${formId}-content`" class="sr-only">{{ nt('kbEdit') }}</label><textarea :id="`${formId}-content`" v-model="editText" class="textarea" rows="16" :disabled="busy" :aria-invalid="editText.length>view.limits.maxDocumentCharacters"/></div><p class="fine">{{ nt('kbEditHint') }} <span class="mono">{{ editText.length.toLocaleString('en-US') }}/{{ view.limits.maxDocumentCharacters.toLocaleString('en-US') }}</span></p></template>
          <pre v-else class="raw-text" tabindex="0">{{ detail.content }}</pre>
        </section>
        <template #footer><template v-if="detail && editing"><button type="button" class="btn sm" :disabled="busy" @click="editing=false">{{ nt('kbCancel') }}</button><button type="button" class="btn primary sm" :disabled="busy || editText===detail.content || editText.length>view.limits.maxDocumentCharacters || editText.includes('\u0000')" @click="saveEdit">{{ nt('kbSave') }}</button></template><template v-else-if="detail"><button v-if="detail.status!=='retired'" type="button" class="btn danger sm" :disabled="busy" @click="confirm={kind:'retire',id:detail.id,name:detail.name}">{{ nt('kbRetire') }}</button><button v-if="detail.status!=='retired'" type="button" class="btn sm" :disabled="busy" @click="startEdit">{{ nt('kbEdit') }}</button><button type="button" class="btn sm" :disabled="busy" @click="detailOpen=false">{{ nt('close') }}</button></template></template>
      </AgentAssetInspector>
    </template>
  </section>
</template>
