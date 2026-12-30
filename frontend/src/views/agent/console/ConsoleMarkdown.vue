<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, ref, type VNode } from 'vue'
import type { ResearchSegment } from '../research/useResearchAgent'
import {
  findEvidence,
  markdownPlainText,
  parseMarkdown,
  type EvidenceMap,
  type MdBlock,
  type MdInline,
} from './consoleMarkdown'
import './consoleChat.css'

const props = withDefaults(
  defineProps<{
    segments: readonly ResearchSegment[]
    evidence?: EvidenceMap | null
    fallbackEvidence?: EvidenceMap | null
    streaming?: boolean
    copyable?: boolean
  }>(),
  {
    evidence: null,
    fallbackEvidence: null,
    streaming: false,
    copyable: false,
  },
)

const blocks = computed<MdBlock[]>(() =>
  parseMarkdown(props.segments, {
    streaming: props.streaming,
    evidence: props.evidence,
    fallbackEvidence: props.fallbackEvidence,
  }),
)

const openId = ref<string | null>(null)
const closeBtn = ref<HTMLButtonElement | null>(null)
let opener: HTMLElement | null = null

const detail = computed(() => {
  if (openId.value === null) return null
  return findEvidence(openId.value, { evidence: props.evidence, fallbackEvidence: props.fallbackEvidence })
})

const detailRows = computed<Array<[string, string]>>(() => {
  const item = detail.value
  if (!item) return []
  const show = (v: number | string | null | undefined): string =>
    v === null || v === undefined || String(v).trim() === '' ? '未知' : String(v)
  const rows: Array<[string, string]> = [
    ['数值', show(item.display)],
    ['范围', show(item.scope)],
  ]
  const w = item.window
  if (w) {
    if (w.start || w.end) rows.push(['时间窗口', `${show(w.start)} 至 ${show(w.end)}`])
    if (w.observedAt) rows.push(['观测时间', w.observedAt])
  }
  if (item.unit) rows.push(['单位', item.unit])
  if (item.denominator !== null && item.denominator !== undefined) rows.push(['分母', show(item.denominator)])
  if (item.missingCount !== null && item.missingCount !== undefined) rows.push(['缺失数', show(item.missingCount)])
  if (item.sourceCount !== null && item.sourceCount !== undefined) rows.push(['来源数', show(item.sourceCount)])
  return rows
})

function toggleEvidence(id: string, event?: Event): void {
  if (openId.value === id) {
    closeEvidence()
    return
  }
  opener = (event?.currentTarget as HTMLElement | null) ?? null
  openId.value = id
  void nextTick(() => closeBtn.value?.focus?.())
}

function closeEvidence(): void {
  openId.value = null
  const target = opener
  opener = null
  void nextTick(() => target?.focus?.())
}

function onEscape(event: KeyboardEvent): void {
  if (openId.value === null || (event.key !== 'Escape' && event.key !== 'Esc')) return
  event.preventDefault()
  event.stopPropagation()
  closeEvidence()
}

// Fixed tags only; model text is always passed as a text child, never as HTML, a URL, a style or an event.
function renderInline(nodes: readonly MdInline[]): Array<VNode | string> {
  return nodes.map((node) => {
    if (node.type === 'text') return node.text
    if (node.type === 'code') return h('code', { class: 'md-code' }, node.text)
    if (node.type === 'strong') return h('strong', renderInline(node.children))
    if (!node.known) return h('span', { class: 'md-evi-missing' }, node.text)
    return h(
      'button',
      {
        type: 'button',
        class: node.ref ? 'md-evi md-evi-ref' : 'md-evi',
        'aria-expanded': openId.value === node.id ? 'true' : 'false',
        'aria-label': node.ref ? `查看证据 ${node.id}` : `查看证据：${node.text}`,
        onClick: (event: Event) => toggleEvidence(node.id, event),
      },
      node.ref ? node.id : node.text,
    )
  })
}

const Inline = (p: { nodes: readonly MdInline[] }) => renderInline(p.nodes)
Inline.props = ['nodes']

function isNumericCell(cell: readonly MdInline[]): boolean {
  return /^[-+]?[\d,]+(\.\d+)?\s*%?$/.test(markdownPlainText([{ type: 'paragraph', children: [...cell] }]).trim())
}

const copyState = ref<'' | 'done' | 'failed'>('')
let copyTimer: ReturnType<typeof setTimeout> | null = null

async function copyBody(): Promise<void> {
  let next: 'done' | 'failed' = 'failed'
  try {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (clipboard?.writeText) {
      await clipboard.writeText(markdownPlainText(blocks.value))
      next = 'done'
    }
  } catch {
    next = 'failed'
  }
  copyState.value = next
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copyState.value = ''
  }, 2500)
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="md" data-console-chat @keydown="onEscape">
    <template v-for="(block, bIdx) in blocks" :key="bIdx">
      <p v-if="block.type === 'paragraph'"><Inline :nodes="block.children" /></p>
      <ol v-else-if="block.type === 'list' && block.ordered" :start="block.start">
        <li v-for="(item, iIdx) in block.items" :key="iIdx"><Inline :nodes="item" /></li>
      </ol>
      <ul v-else-if="block.type === 'list'">
        <li v-for="(item, iIdx) in block.items" :key="iIdx"><Inline :nodes="item" /></li>
      </ul>
      <div v-else class="md-tbl-wrap" tabindex="0" role="region" aria-label="表格，可左右滑动">
        <table>
          <thead>
            <tr>
              <th v-for="(cell, cIdx) in block.header" :key="cIdx" scope="col"><Inline :nodes="cell" /></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, rIdx) in block.rows" :key="rIdx">
              <td v-for="(cell, cIdx) in row" :key="cIdx" :class="{ 'is-num': isNumericCell(cell) }">
                <Inline :nodes="cell" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <div v-if="openId !== null && detail" class="md-evi-pop" role="dialog" aria-label="证据详情">
      <div class="md-evi-hd">
        <strong>{{ detail.label || openId }}</strong>
        <button ref="closeBtn" type="button" class="cchat-btn" @click="closeEvidence">关闭</button>
      </div>
      <dl>
        <template v-for="[name, value] in detailRows" :key="name">
          <dt>{{ name }}</dt>
          <dd>{{ value }}</dd>
        </template>
      </dl>
    </div>

    <div v-if="copyable && blocks.length > 0" class="md-acts">
      <button type="button" class="md-act" @click="copyBody">复制正文</button>
      <span class="md-copy-state" role="status">
        {{ copyState === 'done' ? '已复制' : copyState === 'failed' ? '复制失败，请手动选择文字复制' : '' }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.md { font-size: 14px; line-height: 1.65; word-break: break-word; color: var(--chat-ink); min-width: 0; }
.md p, .md ul, .md ol { margin: 0.5em 0; }
.md > :first-child { margin-top: 0; }
.md ul, .md ol { padding-left: 1.5em; }
.md ul { list-style: disc; }
.md ol { list-style: decimal; }
.md li { margin: 0.18em 0; }
.md :deep(strong) { font-weight: 650; }
.md :deep(.md-code) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: max(12px, 0.88em);
  padding: 0.16em 0.4em; border-radius: 6px; background: var(--chat-icode); color: var(--chat-icode-ink);
}
.md :deep(.md-evi) {
  display: inline; padding: 0 4px; margin: 0 1px; border: 0; border-radius: 6px; cursor: pointer;
  font: inherit; font-weight: 600; background: var(--chat-num); color: var(--chat-num-ink);
}
.md :deep(.md-evi-ref) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; padding: 1px 6px;
}
.md-tbl-wrap { overflow-x: auto; max-width: 100%; margin: 0.6em 0; }
.md table { border-collapse: collapse; width: 100%; font-size: 13px; }
.md th, .md td { border: 1px solid var(--chat-line2); padding: 0.38em 0.65em; text-align: left; white-space: nowrap; }
.md th { background: var(--chat-th); font-weight: 600; }
.md td.is-num { text-align: right; font-variant-numeric: tabular-nums; }
.md-evi-pop {
  margin: 8px 0; max-width: 420px; padding: 10px 12px; font-size: 13px; border-radius: 12px;
  border: 1px solid var(--chat-line2); background: var(--chat-card); box-shadow: var(--chat-shadow-pop);
}
.md-evi-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.md-evi-pop dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px 10px; margin: 6px 0 0; }
.md-evi-pop dt { color: var(--chat-muted); font-size: 12px; }
.md-evi-pop dd { margin: 0; }
.md-acts { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
.md-act {
  min-height: 28px; padding: 0 7px; border: 0; border-radius: 8px; background: transparent;
  color: var(--chat-muted); font-size: 12px; cursor: pointer;
}
.md-act:hover { background: var(--chat-hover); color: var(--chat-ink); }
.md-copy-state { font-size: 12px; color: var(--chat-muted); }
@media (max-width: 760px) {
  .md-act { min-height: 36px; }
  /* The chip stays small; ::after widens the tap area. 4px margin on each side keeps neighbours' areas apart,
     and 23px is one line of body text, so areas on adjacent lines do not cover each other. */
  .md :deep(.md-evi) { position: relative; display: inline-block; min-width: 28px; margin: 0 4px; line-height: 18px; text-align: center; }
  .md :deep(.md-evi)::after { content: ''; position: absolute; top: 50%; left: -4px; right: -4px; height: 23px; transform: translateY(-50%); }
}
</style>
