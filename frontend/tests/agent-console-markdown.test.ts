// Assistant answer parsing and rendering (dec30-chat-ui). Synthetic values only.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import ConsoleMarkdown from '../src/views/agent/console/ConsoleMarkdown.vue'
import { markdownPlainText, parseMarkdown, type MdBlock, type MdInline } from '../src/views/agent/console/consoleMarkdown'
import type { ResearchEvidenceItem, ResearchSegment } from '../src/views/agent/research/useResearchAgent'

function evidence(display: string | null, value: number | null = 1): ResearchEvidenceItem {
  return {
    label: '样例指标',
    value,
    unit: null,
    display,
    scope: '样例范围',
    window: null,
    denominator: null,
    missingCount: null,
    sourceCount: null,
  }
}

const parse = (text: string, streaming = false): MdBlock[] => parseMarkdown([{ text }], { streaming })
const shape = (blocks: MdBlock[]): string[] => blocks.map((b) => b.type)
const inline = (blocks: MdBlock[]): MdInline[] => {
  const first = blocks[0]!
  assert.equal(first.type, 'paragraph')
  return first.type === 'paragraph' ? first.children : []
}

describe('consoleMarkdown parsing', () => {
  it('splits CRLF text into paragraphs and lists, keeping ordered numbering', () => {
    const blocks = parse('结论\r\n\r\n- 甲\r\n* 乙\r\n• 丙\r\n2. 丁\r\n3、 戊\r\n4) 己\r\n')
    assert.deepEqual(shape(blocks), ['paragraph', 'list', 'list'])
    assert.equal(blocks[1]!.type === 'list' && blocks[1]!.items.length, 3)
    assert.equal(blocks[2]!.type === 'list' && blocks[2]!.ordered && blocks[2]!.start, 2)
  })

  it('pairs bold markers across text segments and keeps structured evidence as its own token', () => {
    const blocks = parseMarkdown([{ text: '优先级为**优先' }, { text: '关注 ' }, { evidenceId: 'e1' }, { text: '**。' }], {
      evidence: { e1: evidence('16.2%') },
    })
    const nodes = inline(blocks)
    assert.deepEqual(nodes.map((n) => n.type), ['text', 'strong', 'text'])
    const strong = nodes[1]!
    assert.equal(strong.type, 'strong')
    if (strong.type === 'strong') assert.deepEqual(strong.children.map((n) => n.type), ['text', 'evidence'])
  })

  it('keeps the old "label: evidence" rows as separate list items and drops the joining punctuation', () => {
    const blocks = parseMarkdown([{ text: '销量：' }, { evidenceId: 'a' }, { text: '；' }, { text: '占比：' }, { evidenceId: 'b' }], {
      evidence: { a: evidence('14'), b: evidence('14.0%') },
    })
    assert.deepEqual(shape(blocks), ['list'])
    assert.equal(markdownPlainText(blocks), '- 销量：14\n- 占比：14.0%')
  })

  it('renders a table with empty, escaped and surplus cells without losing values', () => {
    const blocks = parse('| 上架期 | 备注 |\n|---|:--:|\n| 0-6 个月 | |\n| a\\|b | x | 多出 |\n')
    const table = blocks[0]!
    assert.equal(table.type, 'table')
    assert.equal(markdownPlainText(blocks), '上架期\t备注\n0-6 个月\t\na|b\tx | 多出')
  })

  it('gives code priority over bold and evidence', () => {
    const blocks = parseMarkdown([{ text: '`**x** [E1]` 与 **y**' }], { evidence: { E1: evidence('1') } })
    assert.deepEqual(inline(blocks).map((n) => n.type), ['code', 'text', 'strong'])
  })

  it('shows half-written syntax literally until it closes while streaming', () => {
    assert.equal(markdownPlainText(parse('研究**优先', true)), '研究**优先')
    assert.equal(markdownPlainText(parse('研究`abc', true)), '研究`abc')
    assert.equal(markdownPlainText(parse('研究**优先**', true)), '研究优先')
    assert.deepEqual(shape(parse('| a | b |\n|---|---|\n', true)), ['paragraph', 'paragraph'])
    const partial = parse('| a | b |\n|---|---|\n| 1 | 2 |\n| 3 |', true)
    assert.deepEqual(shape(partial), ['table', 'paragraph'])
    const done = parse('| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |')
    assert.equal(done.length === 1 && done[0]!.type === 'table' && done[0]!.rows.length, 2)
  })

  it('links only known evidence ids, using the message dictionary before the report one', () => {
    const blocks = parseMarkdown([{ text: '见 [E1] [E2] [constructor] ' }, { evidenceId: 'E2' }, { evidenceId: 'gone' }], {
      evidence: { E1: evidence('1') },
      fallbackEvidence: { E2: evidence('两成') },
    })
    const ids = inline(blocks).filter((n) => n.type === 'evidence')
    assert.deepEqual(
      ids.map((n) => (n.type === 'evidence' ? [n.id, n.text, n.known] : null)),
      [
        ['E1', '[E1]', true],
        ['E2', '[E2]', true],
        ['E2', '两成', true],
        ['gone', '未知', false],
      ],
    )
    assert.match(markdownPlainText(blocks), /\[constructor\]/)
  })

  it('keeps HTML, event attributes and script URLs as plain text', () => {
    const raw = '<img src=x onerror=alert(1)> [链接](javascript:alert(1))'
    assert.equal(markdownPlainText(parse(raw)), raw)
  })

  it('never alters original numbers on leading-zero, >3-digit, or non-consecutive ordered lines', () => {
    const leadingZero = parse('0140449132. Alpha\n0747532699. Beta\n01. 前导零\n1000. 四位数')
    assert.deepEqual(shape(leadingZero), ['paragraph', 'paragraph', 'paragraph', 'paragraph'])
    assert.equal(markdownPlainText(leadingZero), '0140449132. Alpha\n\n0747532699. Beta\n\n01. 前导零\n\n1000. 四位数')

    const nonConsecutive = parse('1. 甲\n5. 乙\n6. 丙\n1. 丁')
    assert.deepEqual(shape(nonConsecutive), ['list', 'list', 'list'])
    assert.deepEqual(
      nonConsecutive.map((b) => (b.type === 'list' ? [b.ordered, b.start, b.items.length] : null)),
      [
        [true, 1, 1],
        [true, 5, 2],
        [true, 1, 1],
      ],
    )
    assert.equal(markdownPlainText(nonConsecutive), '1. 甲\n\n5. 乙\n6. 丙\n\n1. 丁')
  })

  it('parses 20k pipes, left brackets, asterisks and backticks in linear time without losing content', () => {
    const N = 20_000
    const cases: Array<{ name: string; input: string; check: (blocks: MdBlock[]) => void }> = [
      {
        name: 'pipes',
        input: `| a | b |\n|---|---|\n| ${'|'.repeat(N)}tail`,
        check: (blocks) => {
          assert.equal(blocks[0]?.type, 'table')
          const plain = markdownPlainText(blocks)
          assert.ok(plain.endsWith('tail'))
          assert.equal((plain.match(/\|/g) ?? []).length, N - 1)
        },
      },
      {
        name: 'brackets',
        input: `${'['.repeat(N)}tail`,
        check: (blocks) => {
          const plain = markdownPlainText(blocks)
          assert.equal(plain.length, N + 4)
          assert.ok(plain.endsWith('tail'))
        },
      },
      {
        name: 'asterisks',
        input: `${'*'.repeat(N)}tail`,
        check: (blocks) => {
          const plain = markdownPlainText(blocks)
          assert.ok(plain.endsWith('tail'))
          assert.ok(plain.length > 0)
        },
      },
      {
        name: 'backticks',
        input: `${'`'.repeat(N)}tail`,
        check: (blocks) => {
          const plain = markdownPlainText(blocks)
          assert.equal(plain.length, N + 4)
          assert.ok(plain.endsWith('tail'))
        },
      },
    ]

    for (const c of cases) {
      const t0 = performance.now()
      const blocks = parseMarkdown([{ text: c.input }], { evidence: { E1: evidence('1') } })
      const elapsed = performance.now() - t0
      assert.ok(elapsed < 200, `${c.name} took ${elapsed.toFixed(1)}ms (>= 200ms)`)
      c.check(blocks)
    }
  })
})

interface Node {
  tag: string
  props: Record<string, unknown>
  children: Node[]
  parent: Node | null
  text: string
}

function mount(segments: ResearchSegment[], evidenceMap: Record<string, ResearchEvidenceItem>) {
  const make = (tag: string, text = ''): Node => ({ tag, props: {}, children: [], parent: null, text })
  const renderer = createRenderer<Node, Node>({
    createElement: (tag) => make(tag),
    createText: (text) => make('#text', text),
    createComment: () => make('#comment'),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text },
    patchProp: (node, key, _old, value) => { node.props[key] = value },
    parentNode: (node) => node.parent,
    nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    insert: (node, parent, anchor) => {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const at = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
    },
    remove: (node) => {
      node.parent?.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = null
    },
  })
  const root = make('root')
  const app = renderer.createApp(
    defineComponent({ setup: () => () => h(ConsoleMarkdown, { segments, evidence: evidenceMap, copyable: true }) }),
  )
  app.mount(root)
  const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)]
  return { nodes: () => all(root), unmount: () => app.unmount() }
}

describe('ConsoleMarkdown rendering', () => {
  it('creates only fixed tags and opens the evidence detail from a button', async () => {
    const view = mount([{ text: '<script>x</script> **粗** [E1]' }], { E1: evidence('16.2%') })
    const tags = new Set(view.nodes().map((n) => n.tag))
    assert.equal(tags.has('script'), false)
    assert.equal(view.nodes().some((n) => 'innerHTML' in n.props), false)
    assert.ok(view.nodes().some((n) => n.text.includes('<script>x</script>')))

    const button = view.nodes().find((n) => n.tag === 'button' && n.props['aria-label'] === '查看证据 E1')!
    ;(button.props.onClick as (e: unknown) => void)({})
    await nextTick()
    assert.ok(view.nodes().some((n) => n.props.role === 'dialog'))
    assert.ok(view.nodes().some((n) => n.text === '样例范围'))
    view.unmount()
  })
})
