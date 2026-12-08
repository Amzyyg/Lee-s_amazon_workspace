// Renders an assistant reply (historic or streaming) as readable rich text. The Markdown is parsed to a typed tree
// (agentMarkdown.ts) and turned into Vue vnodes here: no HTML string is ever built or inserted, so reply text can only become
// text nodes, and the only elements that exist are the ones listed below. Links open in a new tab with noopener/nofollow and
// only for http(s)/mailto; Markdown images are never loaded (a labelled placeholder is shown instead).
import { computed, defineComponent, h, type PropType, type VNode, type VNodeChild } from 'vue'
import { t } from '../../i18n'
import AgentCodeBlock from './AgentCodeBlock.vue'
import { parseMarkdown, type MdBlock, type MdInline } from './agentMarkdown'
import { stripAdviceBlock } from './agentAdvice'
import './agentPrototype.css'
import { isNumericCell } from './agentNextModel'

/** Plain text of one table cell (presentation only: decides the mono / right-aligned number treatment). */
function cellText(cell: readonly MdInline[]): string {
  return cell.map((node) => (node.t === 'text' || node.t === 'code' ? node.v : node.t === 'strong' || node.t === 'em' || node.t === 'del' || node.t === 'link' ? cellText(node.c) : node.t === 'image' ? node.alt : ' ')).join('')
}

interface EvidenceLinks { ids: readonly string[]; open: (id: string) => void }

/**
 * Only IDs belonging to the current conversation become buttons; unknown ids and ambiguous short prefixes stay text.
 * Text without any linked reference is returned as the plain string (no fragment), exactly as before references existed.
 */
function evidenceText(value: string, links: EvidenceLinks | null): string | VNodeChild[] {
  if (!links || links.ids.length === 0) return value
  const result: VNodeChild[] = []
  const pattern = /#?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|#[0-9a-f]{8}\b/gi
  let cursor = 0
  for (const match of value.matchAll(pattern)) {
    const token = match[0].replace(/^#/, '').toLowerCase()
    const found = links.ids.filter(id => token.length === 8 ? id.toLowerCase().startsWith(token) : id.toLowerCase() === token)
    if (found.length !== 1) continue
    const id = found[0]!
    const start = match.index
    result.push(value.slice(cursor, start))
    result.push(h('button', { type: 'button', class: 'cite', title: id, 'aria-label': t('agent.workspace.openEvidence', { id }), onClick: () => links.open(id) }, `#${id.slice(0, 8)}`))
    cursor = start + match[0].length
  }
  if (result.length === 0) return value
  result.push(value.slice(cursor))
  return result
}

function inlines(nodes: MdInline[], links: EvidenceLinks | null): VNodeChild[] {
  return nodes.map((node, index) => inline(node, index, links))
}

function inline(node: MdInline, key: number, links: EvidenceLinks | null): VNodeChild {
  switch (node.t) {
    case 'text':
      return evidenceText(node.v, links)
    case 'br':
      return h('br', { key })
    case 'code':
      return h('code', { key, class: 'inline-code' }, evidenceText(node.v, links))
    case 'strong':
      return h('strong', { key }, inlines(node.c, links))
    case 'em':
      return h('em', { key }, inlines(node.c, links))
    case 'del':
      return h('del', { key }, inlines(node.c, links))
    case 'link':
      return h('a', { key, href: node.href, title: node.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, inlines(node.c, null))
    case 'image':
      return h('span', { key, class: 'md-image', 'data-agent': 'md-image-blocked' }, [
        h('span', t('agent.md.imageBlocked', { alt: node.alt !== '' ? node.alt : t('agent.md.imageNoAlt') })),
        node.href !== null
          ? h('a', { href: node.href, title: node.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, node.url)
          : h('span', node.url),
      ])
  }
}

function blocks(list: MdBlock[], live: boolean, links: EvidenceLinks | null, headingOffset = 2): VNode[] {
  return list.map((item, index) => block(item, index, live, links, headingOffset))
}

function block(node: MdBlock, key: number, live: boolean, links: EvidenceLinks | null, headingOffset: number): VNode {
  switch (node.t) {
    case 'p':
      return h('p', { key }, inlines(node.c, links))
    case 'h':
      return h(`h${Math.min(node.level + headingOffset, 6)}`, { key }, inlines(node.c, links))
    case 'quote':
      return h('blockquote', { key }, blocks(node.c, live, links, headingOffset))
    case 'hr':
      return h('hr', { key })
    case 'code':
      return h(AgentCodeBlock, { key, code: node.text, lang: node.lang, closed: node.closed, live })
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul'
      const props: Record<string, unknown> = { key }
      if (node.ordered && node.start !== 1) props.start = node.start
      return h(
        tag,
        props,
        node.items.map((entry, index) =>
          h('li', { key: index, class: entry.task !== null ? 'md-task' : undefined }, [
            entry.task !== null
              ? h('input', { type: 'checkbox', disabled: true, checked: entry.task, 'aria-label': entry.task ? t('agent.md.taskDone') : t('agent.md.taskOpen') })
              : null,
            ...blocks(entry.blocks, live, links, headingOffset),
          ]),
        ),
      )
    }
    case 'table':
      return h('div', { key, class: 'tbl-wrap', tabindex: 0, role: 'region', 'aria-label': t('agent.md.table') }, [
        h('table', { class: 'tbl' }, [
          h('thead', [
            h(
              'tr',
              node.head.map((cell, column) => h('th', { key: column, scope: 'col', style: node.align[column] ? { textAlign: node.align[column] } : undefined }, inlines(cell, links))),
            ),
          ]),
          h(
            'tbody',
            node.rows.map((row, r) =>
              h(
                'tr',
                { key: r },
                row.map((cell, column) => h('td', { key: column, class: isNumericCell(cellText(cell)) ? 'num r' : undefined, style: node.align[column] ? { textAlign: node.align[column] } : undefined }, inlines(cell, links))),
              ),
            ),
          ),
        ]),
      ])
  }
}

export default defineComponent({
  name: 'AgentMarkdown',
  props: {
    source: { type: String, required: true },
    /** True while the reply is still arriving: code blocks cannot be previewed yet. */
    streaming: { type: Boolean, default: false },
    evidenceIds: { type: Array as PropType<readonly string[]>, default: () => [] },
    /** Asset previews use the approved document heading hierarchy, not reply headings. */
    documentStyle: { type: Boolean, default: false },
  },
  emits: { openEvidence: (_id: string) => true },
  setup(props, { emit }) {
    // M4: only a STREAMING reply hides the reserved agent-advice block (it is not a recommendation yet). A finished message is
    // shown exactly as stored, so an invalid block stays visible next to its adviceIssue.
    const tree = computed(() => parseMarkdown(props.streaming ? stripAdviceBlock(props.source).text : props.source))
    return () => h('div', { class: props.documentStyle ? 'document-content' : 'answer', 'data-agent': 'markdown', 'aria-busy': props.streaming }, blocks(tree.value, props.streaming, { ids: props.evidenceIds, open: id => emit('openEvidence', id) }, props.documentStyle ? 0 : 2))
  },
})
