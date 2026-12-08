// Agent conversation redesign: safe Markdown rendering, isolated HTML preview and the key presentation semantics.
// Offline evidence only (pure parser, SSR strings, a plain-object component host and source checks): no browser, no network,
// no model. It does NOT prove visual layout, the browser's CSP/sandbox enforcement or real streaming.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, createSSRApp, defineComponent, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import AgentCodeBlock from '../src/views/agent/AgentCodeBlock.vue'
import AgentHtmlPreview from '../src/views/agent/AgentHtmlPreview.vue'
import AgentMarkdown from '../src/views/agent/AgentMarkdownView'
import { groupSessionsByRecency } from '../src/views/agent/agentChatPresentation'
import { parseMarkdown, safeHref } from '../src/views/agent/agentMarkdown'
import {
  PREVIEW_MAX_CHARS,
  buildInnerDocument,
  buildPreviewDocument,
  canPreview,
  escapeAttr,
  innerPolicy,
  outerPolicy,
  previewSandbox,
} from '../src/views/agent/agentPreview'

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts', '../src/views/agent/*.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => {
  const value = sources[`../src/views/agent/${name}`]
  assert.ok(value !== undefined, name)
  return value.replace(/\r\n/g, '\n')
}

const render = (source: string, streaming = false): Promise<string> => renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, streaming }) }))

// ---------------------------------------------------------------- plain-object component host (no DOM)
interface FNode {
  tag: string
  props: Record<string, unknown>
  text: string
  parent: FNode | null
  children: FNode[]
}
const node = (tag: string, text = ''): FNode => ({ tag, props: {}, text, parent: null, children: [] })
const host = createRenderer<FNode, FNode>({
  createElement: (tag) => node(tag),
  createText: (text) => node('#text', text),
  createComment: (text) => node('#comment', text),
  setText: (el, text) => {
    el.text = text
  },
  setElementText: (el, text) => {
    el.children = text === '' ? [] : [Object.assign(node('#text', text), { parent: el })]
  },
  patchProp: (el, key, _old, value) => {
    el.props[key] = value
  },
  parentNode: (el) => el.parent,
  nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert: (el, parent, anchor) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = parent
    const at = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
  },
  remove: (el) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = null
  },
  setScopeId: () => {},
})
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const byAgent = (root: FNode, id: string): FNode[] => all(root).filter((el) => el.props['data-agent'] === id)
const textOf = (el: FNode): string => (el.tag === '#text' ? el.text : el.children.map(textOf).join(''))
const click = (el: FNode | undefined): void => {
  assert.ok(el, 'control exists')
  ;(el.props.onClick as () => void)()
}

// ---------------------------------------------------------------- Markdown
describe('Markdown parsing and rendering (assistant replies)', () => {
  const sample = [
    '# Title',
    '',
    'Intro with **bold**, *italic*, ~~gone~~ and `code`.',
    '',
    '- one',
    '- two',
    '  - nested',
    '',
    '1. first',
    '2. second',
    '',
    '> quoted',
    '',
    '---',
    '',
    '| Name | Qty |',
    '| :--- | ---: |',
    '| A | 1 |',
  ].join('\n')

  it('renders headings, emphasis, nested lists, quotes, rules and aligned tables as real elements', async () => {
    const html = await render(sample)
    assert.match(html, /<h3>Title<\/h3>/)
    assert.match(html, /<strong>bold<\/strong>/)
    assert.match(html, /<em>italic<\/em>/)
    assert.match(html, /<del>gone<\/del>/)
    assert.match(html, /<code class="inline-code">code<\/code>/)
    assert.equal((html.match(/<ul>/g) ?? []).length, 2, 'a bullet list with a nested one')
    assert.match(html, /<ol>/)
    assert.match(html, /<blockquote>/)
    assert.match(html, /<hr>/)
    assert.match(html, /<th scope="col" style="text-align:left;?">Name<\/th>/)
    assert.match(html, /<th scope="col" style="text-align:right;?">Qty<\/th>/)
    assert.match(html, /role="region"/, 'tables scroll inside a labelled, keyboard-reachable region')
  })

  it('keeps ordered-list numbering, task items and single newlines as line breaks', async () => {
    const html = await render('3. three\n4. four\n\n- [x] done\n- [ ] todo\n\nline one\nline two')
    assert.match(html, /<ol start="3">/)
    const boxes = html.match(/<input[^>]*>/g) ?? []
    assert.equal(boxes.length, 2)
    assert.match(boxes[0]!, /checked/)
    assert.doesNotMatch(boxes[1]!, /checked/)
    assert.match(html, /line one<br>line two/)
  })

  it('renders links as safe new-tab anchors and trims trailing punctuation from bare URLs', async () => {
    const html = await render('[docs](https://example.com/a?b=1&c=2 "t") and https://example.org/x. Mail <me@example.com>')
    assert.match(html, /href="https:\/\/example\.com\/a\?b=1&amp;c=2"/)
    assert.match(html, />https:\/\/example\.org\/x<\/a>\./)
    assert.match(html, /href="mailto:me@example\.com"/)
    for (const anchor of html.match(/<a\b[^>]*>/g) ?? []) {
      assert.match(anchor, /target="_blank"/)
      assert.match(anchor, /rel="noopener noreferrer nofollow"/)
    }
  })

  it('renders fenced code with its language, escaped and byte-exact (tabs, ampersands, angle brackets)', async () => {
    const html = await render("```python\nprint('<b>')\n\tx = 1 & 2\n```")
    assert.match(html, /data-lang="python"/)
    assert.match(html, /<div class="code-head"><span>python<\/span>/)
    assert.match(html, /&lt;b&gt;/)
    assert.ok(html.includes('\tx = 1 &amp; 2'), 'leading tab preserved')
    assert.match(html, /data-agent="copy"/, 'copy action present')
    assert.doesNotMatch(html, /<b>/)
    const block = parseMarkdown("```python\nprint('<b>')\n\tx = 1 & 2\n```")[0]
    assert.deepEqual(block, { t: 'code', lang: 'python', text: "print('<b>')\n\tx = 1 & 2", closed: true })
  })

  it('handles longer fences, tilde fences and unterminated (streaming) fences', () => {
    assert.deepEqual(parseMarkdown('````md\n```js\nx\n```\n````')[0], { t: 'code', lang: 'md', text: '```js\nx\n```', closed: true })
    assert.deepEqual(parseMarkdown('~~~sh\nls\n~~~')[0], { t: 'code', lang: 'sh', text: 'ls', closed: true })
    assert.deepEqual(parseMarkdown('```js\nconst a = 1')[0], { t: 'code', lang: 'js', text: 'const a = 1', closed: false })
    assert.equal((parseMarkdown('inline ```not a fence``` here')[0] as { t: string }).t, 'p')
  })

  it('renders every streamed prefix without throwing, and a half-written table stays a paragraph until its header row is complete', () => {
    for (let end = 0; end <= sample.length; end += 1) assert.ok(Array.isArray(parseMarkdown(sample.slice(0, end))))
    assert.equal(parseMarkdown('| a | b |\n|---')[0]!.t, 'p')
    assert.equal(parseMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')[0]!.t, 'table')
  })

  it('marks fences of a streaming reply so they cannot be previewed yet', async () => {
    const html = await render('```html\n<p>x</p>', true)
    assert.match(html, /aria-busy="true"/)
    assert.match(html, /data-agent="html-preview-open"[^>]*disabled/)
  })
})

describe('Markdown safety: reply text never becomes HTML, scripts, remote loads or unsafe links', () => {
  const payloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg onload=alert(1)>',
    '<iframe src="https://evil.example"></iframe>',
    '<a href="javascript:alert(1)">x</a>',
    '<style>body{display:none}</style>',
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    '[x](vbscript:msgbox(1))',
    '[x](file:///etc/passwd)',
    '[x](//evil.example/x)',
    '[x](/internal/path)',
    '[x](https://user:pw@evil.example/)',
    '![x](https://evil.example/pixel.png)',
    '![x](javascript:alert(1))',
    '<https://evil.example/x><javascript:alert(1)>',
    '"><script>alert(1)</script>',
    '`<script>alert(1)</script>`',
    '| <img src=x onerror=alert(1)> | b |\n|---|---|\n| <script>1</script> | d |',
    '# <img src=x onerror=alert(1)>',
    '> <script>alert(1)</script>',
    '- <iframe srcdoc="<script>1</script>">',
    '```html\n<script>alert(1)</script><img src=x onerror=alert(1)>\n```',
  ]

  for (const payload of payloads) {
    it(`displays ${JSON.stringify(payload).slice(0, 60)} as inert text`, async () => {
      const html = await render(payload)
      assert.doesNotMatch(html, /<script/i)
      assert.doesNotMatch(html, /<img\b/i)
      assert.doesNotMatch(html, /<iframe/i)
      assert.doesNotMatch(html, /<style/i)
      assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i, 'no event-handler attribute on any element')
      for (const href of html.match(/\shref="[^"]*"/g) ?? []) assert.match(href, /^\shref="(https?:\/\/|mailto:)/, href)
    })
  }

  it('keeps unsafe link text visible together with its literal destination, as plain text', async () => {
    const html = await render('[click me](javascript:alert(1))')
    assert.doesNotMatch(html, /<a\b/)
    assert.ok(html.includes('click me (javascript:alert(1))'))
  })

  it('never loads Markdown images: a labelled placeholder is shown and only a safe destination is linked', async () => {
    const remote = await render('![logo <b>](https://evil.example/pixel.png)')
    assert.match(remote, /data-agent="md-image-blocked"/)
    assert.doesNotMatch(remote, /<img\b/)
    assert.match(remote, /logo &lt;b&gt;/)
    const script = await render('![x](javascript:alert(1))')
    assert.match(script, /data-agent="md-image-blocked"/)
    assert.doesNotMatch(script, /<a\b/)
  })

  it('accepts only http(s) and mailto destinations', () => {
    for (const ok of ['https://example.com', 'http://example.com/a?b#c', 'mailto:a@b.co']) assert.ok(safeHref(ok), ok)
    const bad = [
      'javascript:alert(1)', ' javascript:alert(1)', 'JAVASCRIPT:x', 'data:text/html,x', 'vbscript:x', 'file:///x', '//evil', '/rel', 'rel', 'https://',
      'https://u:p@h.com', 'https://a b.com', 'https://a\u0000b.com', `https://${'a'.repeat(3000)}.com`, 'mailto:', 'mailto:no-at', 'ftp://h/x', 'ws://h', 'http://[::1',
    ]
    for (const value of bad) assert.equal(safeHref(value), null, value)
  })

  it('stays bounded on hostile or oversized input', () => {
    const started = Date.now()
    const hostile = ['> '.repeat(500) + 'deep', '- '.repeat(500) + 'deep', '['.repeat(6000), '*a '.repeat(6000), '`'.repeat(30000), '**'.repeat(15000), 'x'.repeat(400000), '| a |\n|---|\n'.repeat(500)]
    for (const input of hostile) assert.ok(Array.isArray(parseMarkdown(input)))
    assert.ok(Date.now() - started < 8000, 'parsing finished in a reasonable time')
    assert.equal(parseMarkdown('x'.repeat(400000))[0]!.t, 'code', 'oversized replies fall back to plain preformatted text')
  })
})

// ---------------------------------------------------------------- HTML preview isolation
describe('HTML preview document (isolated iframe srcdoc)', () => {
  const hostile = '<h1>Hi</h1><script>alert(document.cookie)</script><img src="https://evil.example/p.png"><form action="https://evil.example"><button>go</button></form>" onload="x'

  it('grants no sandbox privilege beyond optional scripts, and never same-origin, forms, popups, navigation, modals or downloads', () => {
    assert.equal(previewSandbox(false), '')
    assert.equal(previewSandbox(true), 'allow-scripts')
    for (const scripts of [false, true]) assert.doesNotMatch(previewSandbox(scripts), /same-origin|forms|popups|top-navigation|modals|downloads|pointer-lock|presentation|orientation|storage-access/)
  })

  it('blocks the network, forms, base and nested frames in both policies; scripts only when enabled and never eval', () => {
    for (const policy of [innerPolicy(false), innerPolicy(true), outerPolicy(false), outerPolicy(true)]) {
      assert.match(policy, /default-src 'none'/)
      assert.match(policy, /connect-src 'none'/)
      assert.match(policy, /form-action 'none'/)
      assert.match(policy, /base-uri 'none'/)
      assert.match(policy, /object-src 'none'/)
      assert.match(policy, /img-src data:(;|$)/)
      assert.doesNotMatch(policy, /https?:|\*|unsafe-eval|blob:|ws:/)
    }
    assert.match(innerPolicy(false), /script-src 'none'/)
    assert.match(innerPolicy(true), /script-src 'unsafe-inline'/)
    assert.match(innerPolicy(true), /frame-src 'none'/)
    assert.match(outerPolicy(true), /frame-src about:(;|$)/)
  })

  it('wraps the untouched source behind the policy and escapes it into one attribute (no early attribute/tag break-out)', () => {
    const inner = buildInnerDocument(hostile, false)
    assert.ok(inner.indexOf('Content-Security-Policy') < inner.indexOf('<h1>Hi</h1>'), 'policy comes before any model markup')
    assert.ok(inner.includes(hostile), 'source preserved verbatim')
    assert.ok(inner.includes('<base target="_blank">'))
    const outer = buildPreviewDocument(hostile, false)
    assert.ok(outer.indexOf('Content-Security-Policy') < outer.indexOf('<iframe'), 'outer policy first')
    assert.doesNotMatch(outer, /<script|<form|<img|<h1>/i, 'no model markup appears unescaped in the wrapper')
    const attribute = /srcdoc="([^"]*)"/.exec(outer)
    assert.ok(attribute, 'the model document sits inside a single double-quoted attribute')
    const decoded = attribute[1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    assert.equal(decoded, inner, 'decodes back to exactly the inner document')
    assert.match(outer, /<iframe sandbox="" referrerpolicy="no-referrer"/)
    assert.match(buildPreviewDocument('<p>x</p>', true), /<iframe sandbox="allow-scripts" referrerpolicy="no-referrer"/)
    assert.equal(escapeAttr('a&b"c<d>'), 'a&amp;b&quot;c&lt;d&gt;')
    assert.doesNotMatch(buildInnerDocument('a\u0000b', false), /\u0000/)
  })

  it('limits the size it will preview', () => {
    assert.equal(canPreview(''), false)
    assert.equal(canPreview('<p>x</p>'), true)
    assert.equal(canPreview('x'.repeat(PREVIEW_MAX_CHARS)), true)
    assert.equal(canPreview('x'.repeat(PREVIEW_MAX_CHARS + 1)), false)
  })

  it('the preview component renders an opaque-origin frame without scripts and never puts model markup in the parent', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(AgentHtmlPreview, { source: hostile }) }))
    assert.match(html, /<iframe[^>]*data-agent="html-preview-frame"/)
    assert.match(html, /<iframe[^>]*\ssandbox(="")?(\s|>)/, 'an empty sandbox attribute applies every restriction (SSR prints it as a bare attribute)')
    assert.match(html, /referrerpolicy="no-referrer"/)
    assert.doesNotMatch(html, /allow-same-origin|allow-forms|allow-popups|allow-top-navigation|allow-modals|allow-downloads/)
    assert.doesNotMatch(html, /<script|<form|<img|<h1>/i)
    assert.match(html, /role="note"/, 'guidance about blocked resources is shown')
  })
})

describe('HTML preview behaviour (source <-> preview, explicit, isolated per block)', () => {
  const mount = (component: ReturnType<typeof defineComponent>): FNode => {
    const root = node('root')
    host.createApp(component).mount(root)
    return root
  }
  const htmlFence = '```html\n<h1>Hi</h1>\n```'

  it('shows source only; nothing renders until the user presses Preview, then Source/Close return to the exact source', async () => {
    const root = mount(defineComponent({ render: () => h(AgentCodeBlock, { code: '<h1>Hi</h1>\n\t<p>&</p>', lang: 'html', closed: true, live: false }) }))
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 0, 'no automatic preview')
    assert.equal(byAgent(root, 'html-preview-open')[0]!.props.disabled, false)
    assert.equal(textOf(all(root).find((el) => el.tag === 'pre')!), '<h1>Hi</h1>\n\t<p>&</p>')

    click(byAgent(root, 'html-preview-open')[0])
    await nextTick()
    const frames = all(root).filter((el) => el.tag === 'iframe')
    assert.equal(frames.length, 1)
    assert.equal(frames[0]!.props.sandbox, '')
    assert.equal(frames[0]!.props.referrerpolicy, 'no-referrer')
    assert.match(String(frames[0]!.props.srcdoc), /Content-Security-Policy/)
    assert.equal(all(root).filter((el) => el.tag === 'pre').length, 0, 'source view is swapped out, not duplicated')

    click(byAgent(root, 'html-preview-close')[0])
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 0)
    assert.equal(textOf(all(root).find((el) => el.tag === 'pre')!), '<h1>Hi</h1>\n\t<p>&</p>', 'original source untouched')
  })

  it('scripts are off by default, enabled only by the explicit switch, and refresh re-creates the frame', async () => {
    const root = mount(defineComponent({ render: () => h(AgentCodeBlock, { code: '<p>x</p>', lang: 'htm', closed: true, live: false }) }))
    click(byAgent(root, 'html-preview-open')[0])
    await nextTick()
    const first = all(root).find((el) => el.tag === 'iframe')!
    assert.equal(first.props.sandbox, '')
    ;(byAgent(root, 'html-preview-scripts')[0]!.props.onChange as (event: unknown) => void)({ target: { checked: true } })
    await nextTick()
    const second = all(root).find((el) => el.tag === 'iframe')!
    assert.equal(second.props.sandbox, 'allow-scripts')
    assert.notEqual(second, first)
    assert.match(String(second.props.srcdoc), /sandbox="allow-scripts"/)
    click(byAgent(root, 'html-preview-refresh')[0])
    await nextTick()
    assert.notEqual(all(root).find((el) => el.tag === 'iframe'), second, 'refresh remounts the frame')
  })

  it('cannot be previewed while streaming, unfinished or empty, and never for other languages', () => {
    for (const props of [
      { code: '<p>x</p>', lang: 'html', closed: true, live: true },
      { code: '<p>x', lang: 'html', closed: false, live: false },
      { code: '', lang: 'html', closed: true, live: false },
    ]) {
      const root = mount(defineComponent({ render: () => h(AgentCodeBlock, props) }))
      assert.equal(byAgent(root, 'html-preview-open')[0]!.props.disabled, true)
      assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 0)
    }
    const js = mount(defineComponent({ render: () => h(AgentCodeBlock, { code: 'x', lang: 'js', closed: true, live: false }) }))
    assert.equal(byAgent(js, 'html-preview-open').length, 0)
  })

  it('closes an open preview when the reply starts streaming again', async () => {
    const streaming = ref(false)
    const root = mount(defineComponent({ render: () => h(AgentMarkdown, { source: htmlFence, streaming: streaming.value }) }))
    click(byAgent(root, 'html-preview-open')[0])
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 1)
    streaming.value = true
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 0)
  })

  it('keeps previews independent between blocks and messages, and resets them on conversation change', async () => {
    const conversation = ref('a')
    const two = `${htmlFence}\n\ntext\n\n${htmlFence}`
    const root = mount(
      defineComponent({
        render: () => h('div', [h(AgentMarkdown, { key: `${conversation.value}:1`, source: two }), h(AgentMarkdown, { key: `${conversation.value}:2`, source: htmlFence })]),
      }),
    )
    const opens = byAgent(root, 'html-preview-open')
    assert.equal(opens.length, 3)
    click(opens[0])
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 1, 'only the chosen block previews')
    click(byAgent(root, 'html-preview-open')[1])
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 2, 'a second block is an independent choice')
    conversation.value = 'b'
    await nextTick()
    assert.equal(all(root).filter((el) => el.tag === 'iframe').length, 0, 'switching conversation discards every open preview')
  })
})

// ---------------------------------------------------------------- history grouping
describe('conversation history grouping', () => {
  const now = new Date(2026, 10, 6, 15, 0, 0)
  const at = (month: number, day: number, hour: number, minute = 0): string => new Date(2026, month, day, hour, minute).toISOString()
  const items = [
    { id: 'old2', updatedAt: 'not a date' },
    { id: 'today', updatedAt: at(10, 6, 9) },
    { id: 'week', updatedAt: at(10, 3, 12) },
    { id: 'yday', updatedAt: at(10, 5, 23, 30) },
    { id: 'old1', updatedAt: at(9, 29, 23, 59) },
    { id: 'today2', updatedAt: at(10, 6, 14) },
  ]

  it('groups by local day, newest first, unreadable times last, without mutating the input', () => {
    const copy = JSON.stringify(items)
    const groups = groupSessionsByRecency(items, now)
    assert.deepEqual(groups.map((group) => group.key), ['today', 'yesterday', 'week', 'older'])
    assert.deepEqual(groups[0]!.items.map((item) => item.id), ['today2', 'today'])
    assert.deepEqual(groups[1]!.items.map((item) => item.id), ['yday'])
    assert.deepEqual(groups[2]!.items.map((item) => item.id), ['week'])
    assert.deepEqual(groups[3]!.items.map((item) => item.id), ['old1', 'old2'])
    assert.equal(JSON.stringify(items), copy)
  })

  it('omits empty groups', () => {
    assert.deepEqual(groupSessionsByRecency([], now), [])
    assert.deepEqual(groupSessionsByRecency([items[1]!], now).map((group) => group.key), ['today'])
  })
})

// ---------------------------------------------------------------- presentation semantics
describe('current conversation presentation and preserved behaviour (source)', () => {
  const chat = src('AgentChatView.vue'), css = src('agentPrototype.css')
  it('renders only assistant replies as Markdown while user, thinking and stored evidence remain literal', () => {
    const start=chat.indexOf('<template v-if="message.role'),end=chat.indexOf('<template v-else>',start)
    assert.ok(start>0&&end>start);const user=chat.slice(start,end)
    assert.ok(user.includes('message-text'));assert.doesNotMatch(user,/AgentMarkdown/)
    assert.match(chat,/<AgentMarkdown v-if="message\.text"[^>]*:source="replyPresentation\(message\.text,\s*replyEvidence\(message,\s*evidenceItems\)\)\.body"[^>]*:evidence-ids="evidenceItems\.map\(item\s*=>\s*item\.id\)"[^>]*@open-evidence="openEvidence"/)
    assert.match(chat,/<AgentMarkdown v-if="stream\.text"[^>]*streaming/)
    assert.match(chat,/\{\{ message\.thinking \}\}/);assert.match(chat,/\{\{ stream\.thinking \}\}/)
    assert.match(chat,/<pre tabindex="0">\{\{ evidenceOpen\[item\.id\]!\.text \}\}<\/pre>/)
  })
  it('never inserts untrusted HTML or relaxes preview sandbox permissions',()=>{
    for(const [path,text]of Object.entries(sources)){if(path.endsWith('.css'))continue;assert.doesNotMatch(text,/v-html|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/,path);assert.doesNotMatch(text,/allow-same-origin|allow-forms|allow-popups|allow-top-navigation|allow-modals|allow-downloads/,path)}
    assert.deepEqual(Object.entries(sources).filter(([path,text])=>!path.endsWith('.css')&&/<iframe/.test(text)).map(([path])=>path.split('/').pop()).sort(),['AgentHtmlPreview.vue','agentPreview.ts'])
    assert.doesNotMatch(src('AgentHtmlPreview.vue'),/addEventListener|postMessage|@message|window\.|parent\./)
  })
  it('keys the transcript by conversation so expanded blocks and previews cannot leak',()=>{assert.match(chat,/<div :key="session\?\.id \?\? 'draft'" class="thread"/);assert.match(chat,/:key="message\.id"/)})
  it('uses the approved full-width transcript and separate literal user bubble',()=>{assert.match(css,/\.thread\{max-width:none/);assert.match(css,/\.answer\{font-size:14px;line-height:1\.78/);assert.match(css,/\.msg\.user\{justify-content:flex-end/);assert.match(css,/\.ai-av\{width:28px;height:28px/);assert.match(css,/\.msg\.user>\.body/);assert.match(css,/\.bubble\{/);assert.match(chat,/import '\.\/agentPrototype\.css'/)})
  it('keeps an independently scrolling transcript and reachable named Send/Stop',()=>{assert.match(css,/\.thread-scroll\{flex:1;min-height:0;overflow-y:auto/);assert.match(css,/\.composer-wrap\{flex:none;padding:/);assert.match(chat,/data-agent="stop"[^>]*:aria-label=/);assert.match(chat,/data-agent="send"[^>]*:aria-label=/);assert.doesNotMatch(css,/\.send[^{}]*\{[^}]*display:none/)})
  it('keeps new chat, history, explicit scope and send-free starters',()=>{for(const marker of ['new-conversation','session-list','scope-chip','empty-state'])assert.ok(chat.includes(`data-agent="${marker}"`));assert.match(chat,/@click="openScopeTab"/);const start=chat.indexOf('function useStarter'),body=chat.slice(start,chat.indexOf('\n}\n',start));assert.match(body,/input\.value = t\(key\)/);assert.doesNotMatch(body,/send\(|createAgentSession|startRootRun|loadScopeOptions/)})
  it('preserves stop, model apply/revert, manual data loading, attachments and compaction',()=>{for(const handler of ['@click="stop"','@click="applySelection"','@click="revertSelection"','@click="loadScopeOptions"','@click="applyScope"','@click="clearScope"','@click="removeAttachment(item.uid)"','@click="toggleEvidence(item)"','@submit.prevent="send"','@click="refreshSession"'])assert.ok(chat.includes(handler),handler);for(const marker of ['progress','evidence','compaction','scope-panel','scope-proposal','model-chip','apply-selection-inline'])assert.ok(chat.includes(`data-agent="${marker}"`),marker)})
  it('keeps channel/model/thinking inline, with explicit application to saved sessions',()=>{const start=chat.indexOf('<form class="composer"'),composer=chat.slice(start,chat.indexOf('</form>',start)),model=composer.slice(composer.indexOf('data-agent="model-chip"'));assert.equal((model.match(/<select /g)??[]).length,3);for(const handler of ['onChannel(','onModel(','onLevel('])assert.ok(model.includes(handler));assert.equal((model.match(/:disabled="busy/g)??[]).length,3);assert.ok(composer.indexOf('data-agent="model-chip"')>composer.indexOf('<textarea'));assert.match(chat,/data-agent="apply-selection-inline"[^>]*@click="applySelection"/);assert.match(chat,/@click="revertSelection"/);assert.doesNotMatch(chat,/togglePanel\('model'\)/)})
  it('retains one send hint and current selection/error gates',()=>{const start=chat.indexOf('const footHint'),hint=chat.slice(start,chat.indexOf('\n})\n',start));assert.match(hint,/usable\.value\.length === 0 \|\| sessionUnavailable\.value/);assert.match(hint,/imageHistoryBlocked\.value/);assert.match(chat,/v-if="footHint"/);assert.match(chat,/v-if="session && sessionUnavailable"/);assert.doesNotMatch(chat,/\{\{ sendHint/);assert.equal((chat.match(/data-agent="privacy-notice"/g)??[]).length,0)})
  it('uses one production style owner with navigation collapse and mobile drawers',()=>{assert.match(css,/\.app\.nav-mini/);assert.match(css,/\.nav\{/);assert.match(css,/\.new-conv\{/);assert.match(css,/\.app\.side-off/);assert.match(css,/@media/);assert.doesNotMatch(chat,/agentNext\.css|agentFidelity\.css|agentMarkdown\.css/)})
  it('keeps the right inspector on demand and explicit scope/research/knowledge entries',()=>{assert.match(chat,/<aside v-if="inspectorShown" id="agent-inspector"/);assert.match(chat,/const panel = ref<PanelName \| null>\('status'\)/);assert.match(chat,/data-agent="toggle-tools"/);for(const marker of ['scope-chip','research-chip','knowledge-chip','tab-status','tab-context'])assert.ok(chat.includes(`data-agent="${marker}"`),marker);assert.match(chat,/@click="toggleInspector"/);assert.match(css,/\.side\{/);assert.match(src('AgentTopBar.vue'),/:to="\{name:'agent-settings'\}"/)})
})
