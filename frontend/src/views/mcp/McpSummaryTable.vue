<script setup lang="ts">
import StateNotice from '../../components/state/StateNotice.vue'
import McpSources from './McpSources.vue'
import { availabilityLabel, interfaceLabel, jsonText, type Catalog, type CatalogTool } from './catalog'
defineProps<{ tools: CatalogTool[]; catalog: Catalog }>()
const directions = [
  { key: 'requestFields', label: 'MCP 请求字段' },
  { key: 'responseFields', label: 'MCP 响应字段' },
] as const
const evidenceLabel = (value: string) => ({ schema: 'Schema', documentation: '文档', example: '示例推导', unknown: '未确定' }[value] ?? value)
</script>

<template>
  <section class="summary-table">
    <StateNotice kind="info" variant="banner" title="计费单位与返回数据集不同，消耗不可直接比较，不代表最低价排名。" />
    <div class="comparison-scroll" tabindex="0" role="region" aria-label="跨提供方接口比较表，可横向滚动">
      <table>
        <colgroup><col class="identity" /><col class="purpose" /><col class="fields" /><col class="fields" /><col class="billing" /></colgroup>
        <thead><tr><th scope="col">提供方 / 接口</th><th scope="col">用途 / 资料边界</th><th scope="col">MCP 请求字段</th><th scope="col">MCP 响应字段</th><th scope="col">消耗点数 / 计费规则</th></tr></thead>
        <tbody>
          <tr v-for="tool in tools" :key="tool.id">
            <th scope="row">
              <div class="mst__provider">{{ catalog.providers.find(item => item.id === tool.providerId)?.name ?? tool.providerId }}</div>
              <p class="mst__title">{{ tool.title }}</p>
              <code class="mst__code yfn-mono">{{ tool.name }}</code>
              <p class="muted mst__sub yfn-mono">{{ tool.id }}</p>
              <p class="muted mst__sub">{{ interfaceLabel(tool.interfaceKind) }} · {{ availabilityLabel(tool.availability) }}</p>
            </th>
            <td>
              <p>{{ tool.description }}</p>
              <details class="mst__disc"><summary>缺口与来源</summary>
                <p>{{ catalog.providers.find(item => item.id === tool.providerId)?.fieldContract }}</p>
                <ul v-if="tool.gaps.length"><li v-for="(gap, index) in tool.gaps" :key="index">{{ gap }}</li></ul>
                <p v-else>目录未列出额外缺口；不表示已验证在线契约。</p>
                <McpSources :ids="tool.sourceIds" :sources="catalog.sources" />
                <p v-if="tool.relatedRest">关联 REST 仅供参考，不补作 MCP 字段；可在提供方页签查看。</p>
              </details>
            </td>
            <td v-for="direction in directions" :key="direction.key">
              <p v-if="!tool[direction.key].length" class="muted">官方未提供字段资料，不表示无参数或无响应。</p>
              <template v-else>
                <p class="mst__count yfn-num">{{ tool[direction.key].length }} 条字段记录</p>
                <div class="field-scroll" tabindex="0" role="region" :aria-label="`${tool.title} ${direction.label}，可纵向滚动`">
                  <!-- Index retains every source record, including repeated and nested paths. -->
                  <div v-for="(field, index) in tool[direction.key]" :key="index" class="field">
                    <code class="mst__fpath yfn-mono">{{ field.path }}</code>
                    <div class="mst__sub">类型：{{ field.type ?? '未说明' }} · 必填：{{ field.required === null ? '未说明' : field.required ? '是' : '否（可选）' }}</div>
                    <p>{{ field.description || '说明未提供' }}</p>
                    <div class="muted mst__sub">证据：{{ evidenceLabel(field.evidence) }}</div>
                    <details class="mst__disc"><summary>字段来源 / 补充</summary>
                      <McpSources :ids="field.sourceIds" :sources="catalog.sources" />
                      <div v-if="field.nullable !== undefined">允许 null：{{ field.nullable ? '是' : '否' }}</div>
                      <template v-if="field.enum !== undefined">枚举<pre>{{ jsonText(field.enum) }}</pre></template>
                      <template v-if="field.example !== undefined">示例<pre>{{ jsonText(field.example) }}</pre></template>
                      <template v-if="field.default !== undefined">默认值<pre>{{ jsonText(field.default) }}</pre></template>
                    </details>
                  </div>
                </div>
              </template>
            </td>
            <td>
              <p class="mst__rule">{{ tool.creditRule || '计费规则未提供，消耗未知' }}</p>
              <p class="muted mst__sub">{{ tool.costNote || '计费说明未提供' }}</p>
              <p class="mst__sub">计费来源：<McpSources :ids="tool.billingSourceIds ?? []" :sources="catalog.sources" /><span v-if="!tool.billingSourceIds?.length">未提供</span></p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.summary-table { min-width: 0; display: grid; gap: 8px; }
/* Bounded sheet: rows scroll vertically inside the region (focusable, labelled) and the wide table scrolls sideways in the
   same box. The header group is sticky; the separate border model keeps the header rules while it is stuck. */
.comparison-scroll { position: relative; width: 100%; overflow: auto; max-height: var(--yfn-table-max-h); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); box-shadow: var(--yfn-shadow-panel); }
.comparison-scroll:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring-inset); }
table { width: 100%; min-width: 1450px; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: var(--yfn-fs-sm); }
thead { position: sticky; top: 0; z-index: 3; }
.identity { width: 16%; } .purpose { width: 18%; } .fields { width: 23%; } .billing { width: 20%; }
th, td { text-align: left; vertical-align: top; padding: 8px 10px; border-bottom: 1px solid var(--yfn-table-border); border-right: 1px solid var(--yfn-table-cell-divider); overflow-wrap: anywhere; }
thead th { background: var(--yfn-table-head-bg); color: var(--yfn-table-head-fg); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-bold); border-bottom-color: var(--yfn-table-head-border); }
tbody th { font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); background: var(--yfn-surface-subtle); }
tbody tr { transition: background-color var(--yfn-dur-fast) var(--yfn-ease); }
tbody tr:hover { background: var(--yfn-table-row-hover); }
th:last-child, td:last-child { border-right: 0; }
tbody tr:last-child > * { border-bottom: 0; }
.mst__provider { display: inline-block; margin-bottom: 4px; padding: 0 6px; border: 1px solid var(--yfn-brand-200); border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-600); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-bold); }
.mst__title { font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); margin-bottom: 4px; }
.mst__code { display: inline-block; margin-bottom: 4px; padding: 0 5px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-xs); color: var(--yfn-brand-700); }
.mst__sub { font-size: var(--yfn-fs-xs); }
.mst__count { display: inline-block; margin-bottom: 6px; padding: 0 6px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }
.mst__fpath { font-weight: var(--yfn-fw-semibold); color: var(--yfn-brand-700); }
.mst__rule { font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.mst__disc { margin-top: 4px; }
summary:hover { text-decoration: underline; }
summary:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
p { margin: 0 0 5px; white-space: pre-wrap; }
code { font-size: inherit; }
.muted { color: var(--yfn-text-secondary); font-weight: normal; }
.field-scroll { max-height: 320px; overflow-y: auto; padding-right: 4px; }
.field { padding: 6px 0; border-bottom: 1px solid var(--yfn-border-subtle); }
.field:first-child { padding-top: 0; }
.field:last-child { border-bottom: 0; }
summary { cursor: pointer; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-brand-600); }
ul { margin: 4px 0; padding-left: 16px; font-size: var(--yfn-fs-xs); }
pre { margin: 2px 0 4px; padding: 4px 6px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); font-family: var(--yfn-font-mono); font-size: var(--yfn-fs-xs); white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
