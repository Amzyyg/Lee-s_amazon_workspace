<script setup lang="ts">
import { jsonText, type CatalogField, type CatalogSource } from './catalog'
import McpSources from './McpSources.vue'
defineProps<{ title: string; fields: CatalogField[]; sources: CatalogSource[] }>()
const evidenceLabel = (value: string) => ({ schema: 'Schema', documentation: '文档', example: '示例推导', unknown: '未确定' }[value] ?? value)
</script>

<template>
  <section class="mft">
    <header class="mft__head">
      <h3 class="mft__title">{{ title }}</h3>
      <span class="mft__count yfn-num">{{ fields.length }} 条字段记录</span>
    </header>
    <p v-if="!fields.length" class="empty">未提供字段资料，不表示无参数或无响应。</p>
    <div v-else class="field-scroll" tabindex="0" :aria-label="title">
      <table>
        <thead><tr><th>字段路径 / 类型</th><th>必填</th><th>说明</th><th>枚举 / 示例 / 默认值</th><th>证据 / 来源</th></tr></thead>
        <tbody>
          <!-- Index preserves repeated source rows, including identical field paths. -->
          <tr v-for="(field, index) in fields" :key="index">
            <td>
              <code class="mft__path">{{ field.path }}</code>
              <div class="muted mft__sub">{{ field.type ?? '未说明' }}</div>
              <div v-if="field.nullable !== undefined" class="mft__sub">允许 null：{{ field.nullable ? '是' : '否' }}</div>
            </td>
            <td>
              <span class="mft__req" :class="{ 'is-req': field.required === true, 'is-unknown': field.required === null }">
                {{ field.required === null ? '未说明' : field.required ? '必填' : '可选' }}
              </span>
            </td>
            <td>{{ field.description || '未说明' }}</td>
            <td>
              <template v-if="field.enum !== undefined"><b class="mft__k">枚举</b><pre>{{ jsonText(field.enum) }}</pre></template>
              <template v-if="field.example !== undefined"><b class="mft__k">示例</b><pre>{{ jsonText(field.example) }}</pre></template>
              <template v-if="field.default !== undefined"><b class="mft__k">默认值</b><pre>{{ jsonText(field.default) }}</pre></template>
              <span v-if="field.enum === undefined && field.example === undefined && field.default === undefined" class="muted">未提供</span>
            </td>
            <td>
              <div class="mft__ev">{{ evidenceLabel(field.evidence) }}</div>
              <McpSources :ids="field.sourceIds" :sources="sources" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.mft {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.mft__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mft__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.mft__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.mft__count {
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.muted,
.empty {
  color: var(--yfn-text-secondary);
  font-weight: normal;
}

.empty {
  margin: 0;
  padding: 10px var(--yfn-bar-px);
  font-size: var(--yfn-fs-xs);
}

/* Bounded sheet: long field lists scroll inside the box (focusable) and keep the sticky header group in view; wide tables
   scroll sideways. The separate border model keeps the header rules while it is stuck. */
.field-scroll {
  position: relative;
  overflow: auto;
  max-height: var(--yfn-table-max-h);
}

.field-scroll:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

table {
  width: 100%;
  min-width: 780px;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--yfn-fs-sm);
}

thead {
  position: sticky;
  top: 0;
  z-index: 3;
}

th {
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  text-align: left;
  white-space: nowrap;
}

thead tr > th {
  border-bottom-color: var(--yfn-table-head-border);
}

tbody tr {
  transition: background-color var(--yfn-dur-fast) var(--yfn-ease);
}

tbody tr:hover {
  background: var(--yfn-table-row-hover);
}

tbody tr:last-child > td {
  border-bottom: 0;
}

code {
  font-family: var(--yfn-font-mono);
  overflow-wrap: anywhere;
}

.mft__path {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-brand-700);
}

.mft__sub {
  font-size: var(--yfn-fs-xs);
  margin-top: 2px;
}

.mft__req {
  display: inline-block;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.mft__req.is-req {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
}

.mft__req.is-unknown {
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.mft__k {
  display: inline-block;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.mft__ev {
  margin-bottom: 3px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-body);
}

th,
td {
  padding: 6px 10px;
  border-bottom: 1px solid var(--yfn-table-border);
  border-right: 1px solid var(--yfn-table-cell-divider);
  vertical-align: top;
  overflow-wrap: anywhere;
}

th:last-child,
td:last-child {
  border-right: 0;
}

td:nth-child(1) { width: 20%; }
td:nth-child(2) { width: 8%; white-space: nowrap; }
td:nth-child(3) { width: 28%; }
td:nth-child(4) { width: 25%; }

pre {
  margin: 2px 0 6px;
  padding: 4px 6px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
