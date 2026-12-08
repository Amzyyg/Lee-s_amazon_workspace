<script setup lang="ts">
// Embedding model configuration + index status/progress/cancel + confirmed search (contract §6). Shared by the Knowledge Base
// and Model Settings tabs through ONE state instance. Saving never calls the provider; reindex and search are explicitly
// confirmed potentially paid calls. The raw API key is write-only: never read back, displayed or logged, cleared after success.
import { computed, reactive, ref, useId, watch } from 'vue'
import type { AgentKnowledgeBaseState } from './useAgentKnowledgeBase'
import { formatDateTime, nt, type NextKey } from './agentNextText'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import { reindexBlockReason, searchBlockReason } from './agentKnowledgeIndex'

const props = defineProps<{state:AgentKnowledgeBaseState;locked?:boolean;searchOnly?:boolean;catalog?:boolean}>()
// Knowledge mode (not `catalog`) is read-only for the configuration: status, reindex and search test only (API §6).
const emit = defineEmits<{ models: [] }>()

const view = computed(() => props.state.view.value)
const draft = reactive({ enabled: false, baseUrl: '', modelId: '', dimensions: '' })
const apiKey = ref('')
const synced = ref('')
const confirm = ref<'reindex' | 'search' | null>(null)
const query = ref('')
const formId = useId()
const editorOpen = ref(false)

const savedKey = computed(() => {
  const value = view.value?.embedding
  return value ? JSON.stringify([value.enabled, value.baseUrl, value.modelId, value.dimensions]) : ''
})
const dirty = computed(() => synced.value !== '' && (JSON.stringify([draft.enabled, draft.baseUrl.trim(), draft.modelId.trim(), dimensionsValue.value]) !== savedKey.value || apiKey.value !== ''))
const dimensionsValue = computed<number | null>(() => (draft.dimensions.trim() === '' ? null : Number(draft.dimensions)))
const dimensionsIssue = computed(() => draft.dimensions.trim() !== '' && (!Number.isInteger(dimensionsValue.value) || (dimensionsValue.value ?? 0) <= 0))
const busy = computed(() => props.state.busy.value || props.state.loading.value || props.locked === true)
const index = computed(() => view.value?.index ?? null)
const progress = computed(() => (index.value && index.value.total > 0 ? Math.min(100, (index.value.completed / index.value.total) * 100) : 0))
const liveDocuments = computed(() => view.value?.documents.filter((doc) => doc.status !== 'retired').length ?? 0)

function sync(): void {
  const value = view.value?.embedding
  if (!value) return
  draft.enabled = value.enabled
  draft.baseUrl = value.baseUrl
  draft.modelId = value.modelId
  draft.dimensions = value.dimensions === null ? '' : String(value.dimensions)
  synced.value = savedKey.value
}
// Adopt the authoritative config when it first arrives or changes elsewhere, never over the user's unsaved edits.
watch(savedKey, () => { if (!dirty.value) sync() }, { immediate: true })

async function save(): Promise<void> {
  if (busy.value || dimensionsIssue.value) return
  const ok = await props.state.saveEmbedding({ enabled: draft.enabled, baseUrl: draft.baseUrl, modelId: draft.modelId, dimensions: dimensionsValue.value, apiKey: apiKey.value })
  if (ok) { apiKey.value = ''; sync(); editorOpen.value = false }
}
function discard(): void { apiKey.value = ''; sync() }
async function confirmReindex(): Promise<void> { confirm.value = null; await props.state.startReindex() }
async function confirmSearch(): Promise<void> { confirm.value = null; await props.state.runSearch(query.value) }
const indexLabel = (status: string): string => nt(`idx_${status}` as NextKey)
const searchBlock = computed(() => searchBlockReason(view.value))
const reindexBlock = computed(() => reindexBlockReason(view.value, props.state.indexing.value))
</script>

<template>
  <section data-agent="embedding-panel">
    <div v-if="!view" class="empty"><p class="fine">{{ state.error.value || nt('kbNotLoaded') }}</p><button type="button" class="btn sm" data-agent="kb-load" :disabled="state.loading.value" @click="state.load()">{{ state.loading.value ? nt('loading') : nt('kbLoad') }}</button></div>
    <template v-else>
      <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><p v-if="state.notice.value" class="notice-text" role="status">{{ state.notice.value }}</p>
      <template v-if="catalog">
        <div class="banner info"><AgentNextIcon name="info"/><span>知识库使用一个独立的 Embedding 配置，不复用对话渠道。保存配置不会请求模型；价格与未测延迟为「—」。</span></div>
        <div class="sec-h"><h2>渠道</h2><p>独立 Embedding 配置</p></div>
        <div class="grid-cards"><article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="layers"/></span><div class="a-ttl"><b>Embedding 渠道</b><code>OpenAI 兼容 /embeddings</code></div><span class="tag" :class="view.embedding.configured ? 'ok' : ''">{{ view.embedding.configured ? '已配置' : '未配置' }}</span></div><div class="kv"><span>地址</span><b class="mono" style="font-size:12px">{{ view.embedding.baseUrl || '未填写' }}</b></div><div class="kv"><span>凭据</span><span>{{ view.embedding.hasKey ? '已保存 · 只写' : '未配置' }}</span></div><div class="kv"><span>模型</span><b class="mono">{{ view.embedding.modelId ? 1 : 0 }}</b></div><div class="a-foot"><span class="fine">{{ view.embedding.enabled ? '已启用' : '未启用' }}</span><span class="sp"/><button type="button" class="btn xs" :disabled="busy" @click="editorOpen=true">编辑</button></div></article></div>
        <div class="sec-h"><h2>向量模型</h2><p>知识库只能使用一个向量模型；更换后需重建索引</p></div>
        <div v-if="view.embedding.modelId" class="grid-cards"><article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true"><AgentNextIcon name="db"/></span><div class="a-ttl"><b class="mono">{{ view.embedding.modelId }}</b><code>独立 Embedding 配置</code></div><span class="tag accent">知识库配置</span><span v-if="index?.modelId===view.embedding.modelId && index?.dimensions===view.embedding.dimensions && index?.status==='ready'" class="tag ok">索引使用</span></div><div class="kv"><span>维度</span><b class="mono">{{ view.embedding.dimensions ?? '—' }}</b></div><div class="kv"><span>价格 / 延迟</span><span class="mono">— / —</span></div><div class="a-foot"><span class="fine">{{ index ? indexLabel(index.status) : '—' }}</span><span class="sp"/><button type="button" class="btn xs" :disabled="busy" @click="editorOpen=true">编辑</button></div></article></div><div v-else class="empty">尚未配置向量模型。<button type="button" class="btn sm" :disabled="busy" @click="editorOpen=true">配置模型</button></div>
        <AgentAssetDialog :open="editorOpen" title="编辑向量模型" :busy="busy" @close="editorOpen=false"><form :id="`${formId}-catalog`" @submit.prevent="save">
          <AgentFormField v-slot="{id}" label="渠道"><select :id="id" class="select" disabled><option>独立 Embedding 配置</option></select></AgentFormField>
          <AgentFormField v-slot="{id}" :label="nt('embModel')"><input :id="id" v-model="draft.modelId" class="input" autocomplete="off" spellcheck="false" :disabled="busy" data-agent="embedding-model"/></AgentFormField>
          <AgentFormField v-slot="{id}" :label="nt('embDims')" :error="dimensionsIssue ? nt('embDimsIssue') : ''" hint="修改维度后需重建兼容索引；留空由服务返回实际维度。"><input :id="id" v-model="draft.dimensions" class="input" inputmode="numeric" autocomplete="off" :disabled="busy" :aria-invalid="dimensionsIssue"/></AgentFormField>
          <details class="advanced" :open="!view.embedding.configured"><summary>渠道地址、启用与独立凭据</summary><div class="advanced-body"><AgentFormField v-slot="{id}" :label="nt('embBaseUrl')"><input :id="id" v-model="draft.baseUrl" class="input" type="url" autocomplete="off" spellcheck="false" :disabled="busy" data-agent="embedding-base-url"/></AgentFormField><AgentFormField v-slot="{id}" :label="nt('embKey')" :hint="nt('embKeyHint')"><input :id="id" v-model="apiKey" class="input" type="password" autocomplete="new-password" spellcheck="false" :disabled="busy" data-agent="embedding-key" :placeholder="view.embedding.hasKey ? nt('embKeyHas') : nt('embKeyNone')"/></AgentFormField><label class="check-row"><input v-model="draft.enabled" type="checkbox" :disabled="busy"/>{{ nt('embEnabled') }}</label></div></details>
          <p v-if="state.error.value" class="error-text" role="alert">{{ state.error.value }}</p><p v-if="dirty" class="fine">{{ nt('embSaveFirst') }}</p>
        </form><template #footer><button v-if="dirty" type="button" class="btn danger" :disabled="busy" @click="discard">{{ nt('discard') }}</button><span class="sp"/><button type="button" class="btn" :disabled="busy" @click="editorOpen=false">取消</button><button type="submit" :form="`${formId}-catalog`" class="btn primary" data-agent="embedding-save" :disabled="busy || !dirty || dimensionsIssue">{{ state.busy.value ? nt('loading') : nt('embSave') }}</button></template></AgentAssetDialog>
      </template>
      <div v-else-if="!searchOnly" class="cfg-grid">
        <section class="card" data-agent="embedding-config" :aria-label="nt('embTitle')">
          <div class="card-h"><AgentNextIcon name="model" class="sm"/><b>{{ nt('embTitle') }}</b><span class="tag r" :class="view.embedding.configured && view.embedding.enabled ? 'ok' : 'warn'">{{ !view.embedding.configured ? '未配置' : view.embedding.enabled ? '已启用' : '未启用' }}</span></div>
          <div class="kv"><span>已应用配置</span><b class="mono">{{ view.embedding.modelId || nt('embNotConfigured') }}</b></div><div class="kv"><span>向量维度</span><b class="mono">{{ view.embedding.dimensions ?? '—' }}</b></div><div class="kv"><span>凭据</span><span>{{ view.embedding.hasKey ? '已保存 · 只写' : '未配置' }}</span></div>
          <p class="fine">这里只读显示；Embedding 地址、模型、维度与凭据只在「模型设置 › 向量模型」完整编辑。</p>
          <div class="actions"><button type="button" class="btn sm" data-agent="embedding-open-models" @click="emit('models')">去模型设置编辑</button></div>
        </section>
        <section v-if="index" class="card" data-agent="index-status" :aria-label="nt('idxTitle')">
          <div class="card-h"><AgentNextIcon name="db" class="sm"/><b>{{ nt('idxTitle') }}</b><span class="tag r" :class="index.status==='ready' ? 'ok' : index.status==='failed' || index.status==='interrupted' ? 'bad' : index.status==='indexing' ? 'accent' : 'warn'">{{ indexLabel(index.status) }}</span></div>
          <div class="kv"><span>{{ nt('idxModel') }}</span><b class="mono">{{ index.modelId ?? '—' }}</b></div><div class="kv"><span>{{ nt('idxDims') }}</span><b class="mono">{{ index.dimensions ?? '—' }}</b></div><div class="kv"><span>{{ nt('idxAt') }}</span><b class="mono">{{ index.indexedAt ? formatDateTime(index.indexedAt) : '—' }}</b></div>
          <div v-if="index.status==='indexing' || index.total>0" class="prog" :class="{bad:index.status==='failed'}" style="margin:10px 0 4px" role="progressbar" :aria-valuemin="0" :aria-valuemax="index.total" :aria-valuenow="index.completed" :aria-label="nt('idxProgress',{c:index.completed,t:index.total})"><i :style="{width:`${progress.toFixed(1)}%`}"/></div>
          <p class="fine" style="margin:0 0 10px">{{ nt('idxProgress',{c:index.completed,t:index.total}) }} · {{ liveDocuments }} {{ nt('kbDocuments') }}</p><p v-if="index.error" class="error-text" role="alert">{{ index.error.message }} <code>{{ index.error.code }}</code></p><p v-if="state.indexing.value" class="fine" role="status">{{ nt('idxPolling') }}</p>
          <button v-if="state.indexing.value" type="button" class="btn sm" data-agent="reindex-cancel" :disabled="state.busy.value" @click="state.cancelReindex()">{{ nt('idxCancel') }}</button><button v-else type="button" class="btn primary sm" data-agent="reindex-start" :disabled="busy || dirty || reindexBlock!==null" :title="reindexBlock ?? ''" @click="confirm='reindex'"><AgentNextIcon name="refresh" class="sm"/>{{ nt('idxRebuild') }}</button>
          <p v-if="reindexBlock && !state.indexing.value" class="fine" data-agent="reindex-reason">不能重建：{{ reindexBlock }}</p>
        </section>
        <section class="card"><div class="card-h"><AgentNextIcon name="info" class="sm"/><b>说明</b></div><ul class="fine" style="margin:0;padding-left:16px"><li>{{ nt('embNoProvider') }}</li><li>Embedding 使用独立模型与只写凭据，不复用对话模型密钥。</li><li>更换模型、维度或文档后，必须重建兼容索引才能检索。</li><li>重建和查询向量会实际请求服务，需逐次明确确认；取消不代表已发生的调用免费。</li></ul></section>
      </div>
      <section v-show="!catalog" data-agent="kb-search" :aria-label="nt('searchTitle')">
        <div class="banner info"><AgentNextIcon name="search"/><span>{{ nt('searchHint') }}</span></div><div v-if="!state.searchReady.value" class="banner" style="margin-top:8px" data-agent="search-reason"><AgentNextIcon name="alert"/><span>{{ nt('searchNotReady') }}<template v-if="searchBlock"> {{ searchBlock }}</template></span></div>
        <form class="toolbar" style="margin-top:14px" @submit.prevent="confirm='search'"><div class="search grow"><AgentNextIcon name="search" class="sm"/><input v-model="query" type="search" maxlength="2000" :placeholder="nt('searchPlaceholder')" :aria-label="nt('searchPlaceholder')" :disabled="!state.searchReady.value || state.searching.value" data-agent="kb-search-input"/></div><button type="submit" class="btn primary sm" data-agent="kb-search-run" :disabled="!state.searchReady.value || state.searching.value || !query.trim()">{{ state.searching.value ? nt('loading') : nt('searchBtn') }}</button></form>
        <p v-if="state.searchError.value" class="error-text" role="alert">{{ state.searchError.value }}</p>
        <template v-if="state.search.value"><p class="fine">{{ nt('searchMeta',{model:state.search.value.modelId,dims:state.search.value.dimensions}) }}</p><p v-if="!state.search.value.items.length" class="empty">{{ nt('searchNone') }}</p><article v-for="item in state.search.value.items" :key="item.id" class="res-item" data-agent="kb-search-result"><div class="hd"><AgentNextIcon name="file" class="sm"/><b>{{ item.title }}</b><span class="tag">#{{ item.chunkIndex+1 }} · v{{ item.documentVersion }}</span><span class="mono fine">{{ nt('searchScore',{v:item.score.toFixed(3)}) }}</span></div><p class="preserve-text">{{ item.text }}</p></article></template>
      </section>
      <AgentAssetDialog :open="confirm!==null" :title="nt('confirmTitle')" :busy="busy || state.searching.value" @close="confirm=null"><p>{{ confirm==='reindex' ? nt('idxConfirm') : nt('searchConfirm') }}</p><template #footer><button type="button" class="btn" @click="confirm=null">{{ nt('confirmCancel') }}</button><button v-if="confirm==='reindex'" type="button" class="btn primary" data-agent="reindex-confirm" :disabled="busy" @click="confirmReindex">{{ nt('idxConfirmBtn') }}</button><button v-else type="button" class="btn primary" data-agent="kb-search-confirm" :disabled="state.searching.value" @click="confirmSearch">{{ nt('confirmOk') }}</button></template></AgentAssetDialog>
    </template>
  </section>
</template>
