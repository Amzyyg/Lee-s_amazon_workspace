<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { noteFirstPageRequestDispatched } from '../../api/http'
import PageFrame from '../../components/layout/PageFrame.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import McpFieldTable from './McpFieldTable.vue'
import McpSources from './McpSources.vue'
import McpSummaryTable from './McpSummaryTable.vue'
import { availabilityLabel, filterCatalogTools, interfaceLabel, jsonText, type Catalog } from './catalog'

const catalog = ref<Catalog | null>(null)
const loading = ref(true)
const error = ref(false)
const providerId = ref('xydc')
const categoryId = ref('')
const keyword = ref('')
const selectedId = ref('')
const filtered = computed(() => filterCatalogTools(catalog.value, providerId.value, categoryId.value, keyword.value))
watch(filtered, tools => {
  if (!tools.some(tool => tool.id === selectedId.value)) selectedId.value = tools[0]?.id ?? ''
})
const selected = computed(() => filtered.value.find(tool => tool.id === selectedId.value))
const provider = computed(() => catalog.value?.providers.find(item => item.id === selected.value?.providerId))
const officialCount = computed(() => catalog.value?.tools.filter(tool => tool.interfaceKind === 'official-mcp').length ?? 0)

async function loadCatalog() {
  loading.value = true
  error.value = false
  try {
    // This page's own read bypasses src/api/http.ts; tell the first-page gate so background work may start afterwards.
    noteFirstPageRequestDispatched('mcp/catalog.json')
    const response = await fetch(`${import.meta.env.BASE_URL}mcp/catalog.json`)
    if (!response.ok) throw new Error('Catalog unavailable')
    catalog.value = await response.json() as Catalog
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}
onMounted(loadCatalog)
</script>

<template>
  <PageFrame layout="platform" title="MCP浏览" subtitle="接口文档目录 · 字段、证据与缺口" dense>
    <template #tabs>
      <el-tabs v-model="providerId" aria-label="提供方"><el-tab-pane label="汇总" name="summary" /><el-tab-pane v-for="item in catalog?.providers" :key="item.id" :label="item.name" :name="item.id" /></el-tabs>
    </template>
    <template #query>
      <div class="mcp-bar">
        <div class="filters">
          <label class="mcp-field">
            <span class="mcp-field__label">分类</span>
            <el-select v-model="categoryId" size="small" aria-label="分类" clearable placeholder="全部分类">
              <el-option v-for="item in catalog?.categories" :key="item.id" :label="item.name" :value="item.id" />
            </el-select>
          </label>
          <label class="mcp-field search">
            <span class="mcp-field__label">关键词</span>
            <el-input v-model="keyword" size="small" aria-label="搜索工具或字段" clearable placeholder="工具名称、描述、字段路径（含 REST）" />
          </label>
        </div>
        <div v-if="catalog" class="catalog-summary yfn-num">
          <span class="mcp-stat-pill">共 <strong>{{ catalog.tools.length }}</strong> 条记录</span>
          <span class="mcp-stat-pill">官方工具 <strong>{{ officialCount }}</strong> 条</span>
          <span class="mcp-stat-pill is-brand">匹配 <strong>{{ filtered.length }}</strong> 条</span>
        </div>
      </div>
    </template>
    <StateNotice v-if="loading" kind="info" title="正在读取本地文档目录…" />
    <StateNotice v-else-if="error" kind="error" title="文档目录加载失败" detail="无法读取本站 mcp/catalog.json。">
      <template #actions><el-button size="small" @click="loadCatalog">重新读取目录</el-button></template>
    </StateNotice>
    <template v-else-if="catalog">
      <StateNotice v-if="!filtered.length" kind="empty" title="没有匹配的目录记录" detail="请调整提供方、分类或关键词。" />
      <McpSummaryTable v-else-if="providerId === 'summary'" :tools="filtered" :catalog="catalog" />
      <div v-else class="browser">
        <nav class="tool-list" aria-label="MCP工具目录">
          <div class="tool-list__head">
            <span class="tool-list__title">接口目录</span>
            <span class="tool-list__count yfn-num">{{ filtered.length }}</span>
          </div>
          <div class="tool-list__scroll">
            <button v-for="tool in filtered" :key="tool.id" type="button" :class="{ active: selectedId === tool.id }" :aria-current="selectedId === tool.id ? 'true' : undefined" @click="selectedId = tool.id">
              <strong>{{ tool.title }}</strong>
              <code class="yfn-mono">{{ tool.name }}</code>
              <span>{{ interfaceLabel(tool.interfaceKind) }} · {{ availabilityLabel(tool.availability) }}</span>
            </button>
          </div>
        </nav>

        <article v-if="selected" :key="selected.id" class="detail">
          <header class="detail__hero">
            <div class="detail__head-bar">
              <div class="detail__titles">
                <h2 class="detail__h2">{{ selected.title }}</h2>
                <code class="detail__code yfn-mono">{{ selected.name }}</code>
                <span class="detail__id yfn-mono">{{ selected.id }}</span>
              </div>
              <div class="badges">
                <el-tag size="small">{{ interfaceLabel(selected.interfaceKind) }}</el-tag>
                <el-tag size="small" :type="selected.availability === 'partial' ? 'warning' : 'info'">{{ availabilityLabel(selected.availability) }} · {{ selected.availability }}</el-tag>
              </div>
            </div>
            <div class="detail__summary">
              <p class="detail__desc">{{ selected.description }}</p>
              <dl class="detail__kv-grid">
                <div class="detail__kv">
                  <dt>单次调用计费</dt>
                  <dd>
                    <strong>{{ selected.creditRule }}</strong>
                    <span v-if="selected.costNote" class="muted detail__cost-note">{{ selected.costNote }}</span>
                  </dd>
                </div>
                <div class="detail__kv">
                  <dt>计费与条目来源</dt>
                  <dd class="detail__src-stack">
                    <span>计费来源：<McpSources :ids="selected.billingSourceIds ?? []" :sources="catalog.sources" /></span>
                    <span>条目来源：<McpSources :ids="selected.sourceIds" :sources="catalog.sources" /></span>
                  </dd>
                </div>
              </dl>
            </div>
          </header>

          <StateNotice v-if="selected.gaps.length" kind="partial" variant="banner" title="未解决的资料缺口" :items="selected.gaps" />

          <section v-if="provider" class="mcp-card provider">
            <div class="mcp-card__head">
              <h3 class="mcp-card__title">{{ provider.name }}</h3>
            </div>
            <div class="mcp-card__body">
              <p>{{ provider.fieldContract }}</p>
              <details class="mcp-disclosure">
                <summary>连接元数据（仅参考，不连接）</summary>
                <div class="mcp-disclosure__body">
                  <p><code class="yfn-mono">{{ provider.endpoint }}</code></p>
                  <p>鉴权说明（仅占位符）：{{ provider.authDescription }}</p>
                  <p>{{ provider.notes }}</p>
                </div>
              </details>
            </div>
          </section>

          <McpFieldTable title="MCP 请求字段（按来源记录）" :fields="selected.requestFields" :sources="catalog.sources" />
          <McpFieldTable title="MCP 响应字段（按来源记录）" :fields="selected.responseFields" :sources="catalog.sources" />

          <section v-if="selected.requestEndpoint || selected.requestExample !== undefined" class="mcp-card">
            <div class="mcp-card__head">
              <h3 class="mcp-card__title">文档补充参考（非已验证 MCP 契约）</h3>
            </div>
            <div class="mcp-card__body">
              <p v-if="selected.requestEndpoint">文档请求端点：<code class="yfn-mono">{{ selected.requestEndpoint }}</code></p>
              <details v-if="selected.requestExample !== undefined" class="mcp-disclosure">
                <summary>来源请求示例（不保证为 MCP 报文）</summary>
                <pre class="mcp-pre">{{ jsonText(selected.requestExample) }}</pre>
              </details>
            </div>
          </section>

          <details v-if="selected.responseExample !== undefined" class="mcp-disclosure mcp-disclosure--panel">
            <summary>官方摘录返回示例（原文；不代表完整 Schema）</summary>
            <pre class="mcp-pre">{{ typeof selected.responseExample === 'string' ? selected.responseExample : jsonText(selected.responseExample) }}</pre>
          </details>

          <section v-if="selected.relatedRest" class="mcp-card rest">
            <div class="mcp-card__head">
              <h2 class="mcp-card__title">关联 REST 参考（非 MCP 契约）</h2>
              <McpSources :ids="selected.relatedRest.sourceIds" :sources="catalog.sources" />
            </div>
            <div class="mcp-card__body">
              <p>{{ selected.relatedRest.notes }}</p>
              <p><code class="yfn-mono detail__code">{{ selected.relatedRest.endpoint }}</code></p>
              <McpFieldTable title="REST 请求字段" :fields="selected.relatedRest.requestFields" :sources="catalog.sources" />
              <McpFieldTable title="REST 响应字段" :fields="selected.relatedRest.responseFields" :sources="catalog.sources" />
              <div class="mcp-rest-disclosures">
                <details class="mcp-disclosure"><summary>REST 请求 Schema</summary><pre class="mcp-pre">{{ jsonText(selected.relatedRest.requestSchema) }}</pre></details>
                <details class="mcp-disclosure"><summary>REST 响应 Schema</summary><pre class="mcp-pre">{{ jsonText(selected.relatedRest.responseSchema) }}</pre></details>
                <details class="mcp-disclosure"><summary>REST 请求示例</summary><pre class="mcp-pre">{{ jsonText(selected.relatedRest.requestExample) }}</pre></details>
                <details class="mcp-disclosure"><summary>REST 响应示例</summary><pre class="mcp-pre">{{ jsonText(selected.relatedRest.responseExample) }}</pre></details>
              </div>
            </div>
          </section>

          <section class="mcp-card">
            <div class="mcp-card__head">
              <h3 class="mcp-card__title">监控建议（未实施排程）</h3>
            </div>
            <div class="mcp-card__body">
              <p>{{ selected.monitoringNotes || '未提供建议' }}</p>
            </div>
          </section>
        </article>
      </div>
    </template>
  </PageFrame>
</template>

<style scoped>
.mcp-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.filters,
.badges {
  display: flex;
  align-items: center;
  gap: 6px 10px;
  flex-wrap: wrap;
}

.filters {
  flex: 1 1 auto;
  min-width: 0;
}

.mcp-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  min-width: 0;
}

.mcp-field__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.filters :deep(.el-select) {
  width: 200px;
}

.search {
  flex: 0 1 320px;
}

.search :deep(.el-input) {
  flex: 1;
}

.catalog-summary {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.mcp-stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  line-height: 18px;
}

.mcp-stat-pill strong {
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-bold);
}

.mcp-stat-pill.is-brand {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
}

.mcp-stat-pill.is-brand strong {
  color: var(--yfn-brand-700);
}

.muted {
  color: var(--yfn-text-secondary);
}

.mcp-contract-note {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  padding: 6px var(--yfn-bar-px);
}

.mcp-contract-note summary {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.mcp-contract-note__body {
  padding-top: 6px;
  margin-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mcp-contract-note__body p {
  margin: 4px 0;
}

.browser {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 8px;
}

@media (min-width: 1024px) {
  .browser {
    grid-template-columns: 264px minmax(0, 1fr);
  }
}

.tool-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
  min-width: 0;
}

@media (min-width: 1024px) {
  .tool-list {
    position: sticky;
    top: var(--yfn-space-2);
  }
}

.tool-list__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.tool-list__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.tool-list__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
}

.tool-list__count {
  padding: 0 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
}

.tool-list__scroll {
  max-height: 280px;
  overflow-y: auto;
}

@media (min-width: 1024px) {
  .tool-list__scroll {
    max-height: calc(100vh - var(--yfn-topbar-h) - 160px);
  }
}

.tool-list button {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 7px 10px;
  text-align: left;
  border: 0;
  border-left: 3px solid transparent;
  border-bottom: 1px solid var(--yfn-border-subtle);
  background: transparent;
  font: inherit;
  color: var(--yfn-text-primary);
  cursor: pointer;
  overflow-wrap: anywhere;
  transition: var(--yfn-transition-colors);
}

.tool-list button:last-child {
  border-bottom: 0;
}

.tool-list button strong {
  font-size: var(--yfn-fs-sm);
}

.tool-list button code {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.tool-list button span {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.tool-list button:hover {
  background: var(--yfn-table-row-hover);
}

.tool-list button.active {
  border-left-color: var(--yfn-brand-600);
  background: var(--yfn-brand-50);
}

.detail {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.detail__hero,
.mcp-card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.detail__head-bar,
.mcp-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 7px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.detail__titles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.detail__h2,
.mcp-card__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.detail__h2::before,
.mcp-card__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.detail__code {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-brand-700);
}

.detail__id {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.detail__summary,
.mcp-card__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--yfn-panel-pad);
}

.detail__desc {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-body);
}

.detail__kv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.detail__kv {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 9px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.detail__kv dt {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-muted);
}

.detail__kv dd {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: var(--yfn-fs-sm);
}

.detail__cost-note {
  font-size: var(--yfn-fs-xs);
}

.detail__src-stack {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mcp-gap-note {
  margin: 0;
  padding: 6px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mcp-card__body > p {
  margin: 0;
}

.rest {
  border-color: var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
}

.rest .mcp-card__title::before {
  background: var(--yfn-warning-600);
}

.mcp-rest-disclosures {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.mcp-disclosure {
  padding: 6px 9px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.mcp-disclosure--panel {
  padding: 7px var(--yfn-bar-px);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.mcp-disclosure__body {
  padding-top: 6px;
  margin-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
}

.mcp-disclosure__body p {
  margin: 4px 0;
}

summary {
  cursor: pointer;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-brand-600);
}

.mcp-pre {
  margin: 6px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 360px;
  overflow-y: auto;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
}

@media (max-width: 767px) {
  .detail__kv-grid,
  .mcp-rest-disclosures {
    grid-template-columns: minmax(0, 1fr);
  }
  .mcp-field {
    width: 100%;
  }
  .filters :deep(.el-select),
  .search {
    flex: 1 1 100%;
    width: 100%;
  }
}
</style>
