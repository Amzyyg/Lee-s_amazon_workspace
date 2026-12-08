<script setup lang="ts">
import { computed } from 'vue'
import type { AgentKnowledgeBaseState } from './useAgentKnowledgeBase'
import type { AgentWorkspaceState } from './useAgentWorkspace'
import { nt, type NextKey } from './agentNextText'
import AgentNextIcon from './AgentNextIcon.vue'
const props = defineProps<{ state: AgentKnowledgeBaseState; workspace: AgentWorkspaceState }>()
defineEmits<{ embedding: [] }>()
const view = computed(() => props.state.view.value)
const counts = computed(() => props.workspace.view.value?.counts)
const documents = computed(() => view.value?.documents.filter(doc => doc.status !== 'retired'))
</script>
<template>
  <section data-agent="knowledge-summary">
    <p v-if="workspace.switchError.value" class="error-text" role="alert">{{ workspace.switchError.value }}</p>
    <div class="stat-grid">
      <div class="stat"><div class="lb">知识库</div><div class="vl">{{ counts?.knowledgeLibraries.enabled ?? '—' }}<small>/ {{ counts?.knowledgeLibraries.total ?? '—' }}</small></div><div class="ft">已启用 / 总数</div></div>
      <div class="stat"><div class="lb">文档</div><div class="vl">{{ documents?.length ?? '—' }}<small>份</small></div><div class="ft">已索引 {{ documents?.filter(doc=>doc.status==='ready').length ?? '—' }} · 不含已停用</div></div>
      <div class="stat"><div class="lb">产品卡片</div><div class="vl">{{ counts?.productCards.total ?? '—' }}<small>张</small></div><div class="ft">结构化产品资料 · 已启用 {{ counts?.productCards.enabled ?? '—' }}</div></div>
      <div class="stat"><div class="lb">长期记忆</div><div class="vl">{{ counts?.memories.total ?? '—' }}<small>条</small></div><div class="ft">人工维护与确认，不自动学习</div></div>
    </div>
    <div class="banner" :class="{info:view?.index.status==='ready'}" data-agent="knowledge-embedding-banner"><AgentNextIcon :name="view?.index.status==='ready' ? 'info' : 'alert'"/><span><b>Embedding：{{ view?.embedding.configured ? view.embedding.modelId : view ? '未配置' : '未加载' }}</b> · {{ view ? nt(`idx_${view.index.status}` as NextKey) : '索引状态未知' }}。配置、索引就绪与本轮允许检索分别控制，不自动发起计费请求。</span><button type="button" class="link-btn" data-agent="kb-open-embedding" @click="$emit('embedding')">配置 →</button></div>
  </section>
</template>
