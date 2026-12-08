// Offline production-component rendering and localization checks. Not browser or real clipboard evidence.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, createSSRApp, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { ElButton, ElRadioButton, ElRadioGroup, ID_INJECTION_KEY } from 'element-plus'
import WordRepeaterView from '../src/views/tools/WordRepeaterView.vue'
import { enTools } from '../src/i18n/en.tools'
import { zhCNTools } from '../src/i18n/zh-CN.tools'
import { t } from '../src/i18n'

const sources = import.meta.glob('../src/views/tools/WordRepeaterView.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const source = sources['../src/views/tools/WordRepeaterView.vue']!
const params = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]!).sort()

describe('Word Repeater view integration', () => {
  it('has matching localized keys and interpolation parameters, including the new navigation label', () => {
    assert.deepEqual(Object.keys(zhCNTools).sort(), Object.keys(enTools).sort())
    for (const key of Object.keys(enTools) as (keyof typeof enTools)[]) {
      assert.ok(zhCNTools[key].trim().length > 0, key)
      assert.deepEqual(params(zhCNTools[key]), params(enTools[key]), key)
    }
    assert.equal(t('nav.group.tools'), '小工具')
    assert.equal(t('tools.wordRepeater.title'), '叠词生成器')
    assert.equal(t('tools.wordRepeater.input.count', { count: 6 }), '6 个词')
    assert.match(t('tools.wordRepeater.input.help'), /词数不限/)
    assert.doesNotMatch(source, /MAX_WORDS|overLimit|tooMany|--over/)
  })

  it('renders the real empty page with labelled input, no invented results, and disabled sort/copy controls', async () => {
    const app = createSSRApp(WordRepeaterView)
    app.component('ElButton', ElButton)
    app.component('ElRadioGroup', ElRadioGroup)
    app.component('ElRadioButton', ElRadioButton)
    app.provide(ID_INJECTION_KEY, { prefix: 260, current: 0 })
    const html = await renderToString(app)
    assert.match(html, /frame--editor/)
    assert.match(html, /frame--dense/)
    assert.ok(html.includes(t('tools.wordRepeater.title')))
    assert.ok(html.includes(t('tools.wordRepeater.empty.title')))
    assert.ok(html.includes(t('tools.wordRepeater.input.count', { count: 0 })))
    assert.ok(html.includes(t('tools.wordRepeater.input.help')))
    assert.doesNotMatch(html, /\{max\}|1–5|0 \/ 5/)
    assert.match(html, /for="wr-input"/)
    assert.match(html, /<textarea[^>]*id="wr-input"/)
    assert.match(html, /aria-live="polite"/)
    assert.match(html, /<button(?=[^>]*wr-copy-all)(?=[^>]*disabled)[^>]*>/)
    assert.equal((html.match(/type="radio"[^>]*disabled/g) ?? []).length, 3)
    assert.doesNotMatch(html, /class="wr-row"/)
    assert.doesNotMatch(html, /id="wr-manual"/)
  })

  it('wires the UI to the shared state, protects IME input, and offers plain-text manual copy on failure', () => {
    assert.match(source, /@submit\.prevent="onSubmit"/)
    assert.match(source, /event\.isComposing/)
    assert.match(source, /event\.keyCode === 229/)
    assert.match(source, /!\(event\.ctrlKey \|\| event\.metaKey\)/, 'plain Enter keeps the newline; Ctrl/Meta+Enter generates')
    assert.doesNotMatch(source, /event\.shiftKey/)
    assert.match(source, /@click="copyAll"/)
    assert.match(source, /@click="copyOne\(item, group\.index\)"/)
    assert.match(source, /@click="copyGroup\(group\.index\)"/)
    assert.match(source, /@update:model-value="onSort"/)
    assert.match(source, /copyStatus === 'error' && copiedText !== ''/)
    assert.match(source, /<textarea[^>]*id="wr-manual"[^>]*:value="copiedText"[^>]*readonly/)
    assert.doesNotMatch(source, /v-html|\bfetch\s*\(|localStorage|sessionStorage/)
  })
})

// ---------------------------------------------------------------- real component on a DOM-less host (no browser)
// Element Plus is deliberately NOT registered: <el-button> then renders as a plain element carrying its props/listeners, which
// is enough to drive the real page logic. Visual layout, real keyboard/IME and the OS clipboard are not covered here.
interface HNode { tag: string; props: Record<string, unknown>; text: string; parent: HNode | null; children: HNode[]; value: unknown; style: Record<string, string>; listeners: Record<string, Array<(event: unknown) => void>>; selection: [number, number] | null; focused: number; addEventListener: (type: string, fn: (event: unknown) => void) => void; removeEventListener: () => void; focus: () => void; setSelectionRange: (a: number, b: number) => void; getRootNode: () => unknown }
const hmake = (tag: string, text = ''): HNode => {
  const n = { tag, props: {}, text, parent: null, children: [], value: '', style: {}, listeners: {}, selection: null, focused: 0 } as unknown as HNode
  n.addEventListener = (type, fn) => { (n.listeners[type] ??= []).push(fn) }
  n.removeEventListener = () => {}
  n.focus = () => { n.focused++ }
  n.setSelectionRange = (a, b) => { n.selection = [a, b] }
  // v-model's update hook compares against the root node's activeElement.
  n.getRootNode = () => (globalThis as { document?: unknown }).document
  return n
}
function hinsert(el: HNode, parent: HNode, anchor?: HNode | null): void { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; parent.children.splice(at < 0 ? parent.children.length : at, 0, el) }
const host = createRenderer<HNode, HNode>({ createElement: (tag) => hmake(tag), createText: (s) => hmake('#text', s), createComment: (s) => hmake('#comment', s), setText: (n, s) => { n.text = s }, setElementText: (n, s) => { n.children = s ? [Object.assign(hmake('#text', s), { parent: n })] : [] }, patchProp: (n, k, _a, v) => { n.props[k] = v; if (k === 'value') n.value = v }, parentNode: (n) => n.parent, nextSibling: (n) => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null, insert: hinsert, remove: (n) => { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null }, insertStaticContent: (s, p, a) => { const n = hmake('#static', s); hinsert(n, p, a); return [n, n] }, setScopeId: () => {} })
const every = (root: HNode): HNode[] => [root, ...root.children.flatMap(every)]
const textOf = (n: HNode): string => n.text + n.children.map(textOf).join('')
const byClass = (root: HNode, cls: string): HNode[] => every(root).filter((n) => String(n.props.class ?? '').split(/\s+/).includes(cls))
const click = (n: HNode | undefined): unknown => { assert.ok(n, 'control exists'); return (n.props.onClick as (e: unknown) => unknown)({ preventDefault() {}, stopPropagation() {} }) }
function typeInto(area: HNode, value: string): void { area.value = value; for (const fn of area.listeners.input ?? []) fn({ target: area }) }
const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) { await Promise.resolve(); await nextTick() } }
function mountPage(): { root: HNode; errors: unknown[]; unmount: () => void } {
  const root = hmake('root')
  const errors: unknown[] = []
  // v-model's update hook checks `el.getRootNode() instanceof Document` and its activeElement: minimal stand-ins (no
  // execCommand, so the document is never a copy path), removed on unmount.
  class HostDocument { activeElement = null }
  const g = globalThis as { document?: unknown; Document?: unknown }
  const saved = { document: Object.getOwnPropertyDescriptor(g, 'document'), Document: Object.getOwnPropertyDescriptor(g, 'Document') }
  Object.defineProperty(g, 'Document', { value: HostDocument, configurable: true, writable: true })
  Object.defineProperty(g, 'document', { value: new HostDocument(), configurable: true, writable: true })
  const app = host.createApp(WordRepeaterView)
  app.config.warnHandler = () => {}
  app.config.errorHandler = (error) => { errors.push(error) }
  app.mount(root)
  const restore = (key: 'document' | 'Document'): void => { const d = saved[key]; if (d) Object.defineProperty(g, key, d); else Reflect.deleteProperty(g, key) }
  return { root, errors, unmount: () => { app.unmount(); restore('document'); restore('Document') } }
}
const sourceArea = (root: HNode): HNode => every(root).find((n) => n.tag === 'textarea' && n.props.id === 'wr-input')!

describe('Word Repeater mounted page (DOM-less host)', () => {
  it('one group per line; Ctrl/Meta+Enter only; row / group / all copy with explicit targets; synchronous invalidation', async () => {
    const writes: string[] = []
    Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: (s: string) => { writes.push(s); return Promise.resolve() } }, configurable: true, writable: true })
    const page = mountPage()
    const { root } = page
    try {
      const area = sourceArea(root)
      assert.equal(area.props.rows, '7', 'tall enough for several lines')
      typeInto(area, 'A B C\r\n\r\n  C DR F  \n\nA B C')
      await nextTick()
      assert.match(textOf(byClass(root, 'wr-count')[0]!), /3 组 · 9 个词/)
      assert.deepEqual(byClass(root, 'wr-line__no').map(textOf), ['第 1 行', '第 3 行', '第 5 行'], 'original line numbers, blank lines skipped')
      const key = (over: Record<string, unknown>): boolean => {
        let prevented = false
        ;(area.props.onKeydown as (e: unknown) => void)({ key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false, keyCode: 13, preventDefault: () => { prevented = true }, ...over })
        return prevented
      }
      assert.equal(key({}), false, 'plain Enter is left to the textarea (newline)')
      assert.equal(key({ ctrlKey: true, isComposing: true }), false, 'IME composition guard')
      assert.equal(key({ metaKey: true, keyCode: 229 }), false, 'keyCode 229 guard')
      await nextTick()
      assert.equal(byClass(root, 'wr-group').length, 0, 'nothing generated yet')
      assert.equal(key({ ctrlKey: true }), true)
      await nextTick()
      const groups = byClass(root, 'wr-group')
      assert.deepEqual(groups.map((g) => g.props['data-line']), [1, 3, 5], 'input order; the duplicate line stays a separate group')
      const rowsOf = (g: HNode): string[] => byClass(g, 'wr-row__text').map(textOf)
      assert.equal(rowsOf(groups[0]!).length, 13)
      assert.equal(rowsOf(groups[1]!).length, 13)
      assert.ok(rowsOf(groups[0]!).every((r) => !r.includes('DR')) && rowsOf(groups[1]!).every((r) => !/\bA\b/.test(r)), 'never cross-combined')
      assert.match(textOf(groups[1]!), /第 3 行/)
      assert.equal(textOf(byClass(groups[1]!, 'wr-group__text')[0]!), 'C DR F')
      assert.match(textOf(groups[1]!), /13 个结果/)
      // Copy one row of the FIRST of two identical groups: only that row reports success.
      click(byClass(groups[0]!, 'wr-row')[0]!.children.find((n) => n.tag === 'button'))
      await settle()
      assert.equal(writes.at(-1), 'A B C A B C')
      const lit = every(root).filter((n) => String(n.props.class ?? '').includes('wr-copy--success'))
      assert.equal(lit.length, 1, 'the identical row of the identical group (line 5) stays idle')
      assert.ok(byClass(groups[0]!, 'wr-row')[0]!.children.includes(lit[0]!))
      // Copy group of line 5 (third group): only that group button.
      click(byClass(groups[2]!, 'wr-copy-group')[0])
      await settle()
      assert.equal(writes.at(-1), rowsOf(groups[2]!).join('\n'))
      assert.deepEqual(byClass(root, 'wr-copy-group').map((n) => String(n.props.class).includes('wr-copy--success')), [false, false, true])
      assert.match(textOf(root), /已复制第 5 行的 13 个结果/)
      // Copy all: flattened in input order, duplicates of identical groups kept, no headings / numbers / blank separators.
      click(byClass(root, 'wr-copy-all')[0])
      await settle()
      const all = writes.at(-1)!.split('\n')
      assert.equal(all.length, 39)
      assert.deepEqual(all, [...rowsOf(groups[0]!), ...rowsOf(groups[1]!), ...rowsOf(groups[2]!)])
      assert.ok(all.every((line) => line.trim() !== '' && !/第|行|\d/.test(line)))
      assert.match(textOf(root), /已复制全部 39 个结果（3 组）/)
      // Any edit synchronously removes results and feedback.
      typeInto(area, 'A B C\nC DR F ')
      await nextTick()
      assert.equal(byClass(root, 'wr-group').length, 0)
      assert.doesNotMatch(textOf(root), /已复制/)
      assert.deepEqual(page.errors, [])
    } finally {
      page.unmount()
      Object.defineProperty(globalThis.navigator, 'clipboard', { value: undefined, configurable: true, writable: true })
    }
  })

  it('empty batch (blank lines only) is located at the input; the example fills two lines without generating', async () => {
    const page = mountPage()
    const { root } = page
    try {
      const area = sourceArea(root)
      typeInto(area, ' \r\n\t\n ')
      await nextTick()
      const form = every(root).find((n) => n.tag === 'form')!
      ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault() {} })
      await nextTick()
      assert.match(textOf(root), /请至少在一行输入 1 个词/)
      assert.equal(area.props['aria-invalid'], 'true')
      assert.ok(area.focused >= 1, 'focus moves to the input')
      click(every(root).find((n) => n.tag === 'el-button' && textOf(n).includes('填入示例')))
      await nextTick()
      assert.deepEqual(page.errors.map(String), [])
      assert.equal(area.value, t('tools.wordRepeater.example.value'))
      assert.equal(String(area.value).split('\n').length, 2)
      assert.equal(byClass(root, 'wr-group').length, 0, 'the example does not generate')
      assert.match(textOf(root), /已识别 2 组/)
      assert.deepEqual(page.errors, [])
    } finally { page.unmount() }
  })
})
