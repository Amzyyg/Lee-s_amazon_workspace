// Batch 3 advertising / sales presentation. Offline evidence only: one DOM-free client-host mount of the production sales
// results head plus raw-source wiring checks. No browser, no network, no real API; this does not prove visual quality.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { t } from '../src/i18n'
import type { SalesResponse } from '../src/types/sales'
import { salesDefaults } from '../src/views/sales/salesCodec'
import SalesInfoBar from '../src/views/sales/SalesInfoBar.vue'

const sources = import.meta.glob(['../src/views/advertising/**/*.vue', '../src/views/advertising/ads.css', '../src/views/sales/*.vue', '../src/views/sales/sales.css'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const src = (path: string): string => {
  const value = sources[`../src/views/${path}`]
  assert.ok(value !== undefined, path)
  return value
}

interface N { tag: string; props: Record<string, unknown>; children: N[]; parent: N | null; text: string }
const node = (tag: string, text = ''): N => ({ tag, props: {}, children: [], parent: null, text })
function detach(n: N): void { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null } }
const host = createRenderer<N, N>({
  createElement: (tag) => node(tag), createText: (text) => node('#text', text), createComment: () => node('#comment'),
  setText(n, text) { n.text = text }, setElementText(n, text) { n.children = [node('#text', text)] },
  patchProp(n, key, _prev, value) { n.props[key] = value },
  parentNode: (n) => n.parent, nextSibling: (n) => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
  insert(n, p, anchor) { detach(n); n.parent = p; const i = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(i < 0 ? p.children.length : i, 0, n) },
  remove: detach,
})
const all = (root: N): N[] => [root, ...root.children.flatMap(all)]
const text = (root: N): string => all(root).filter((n) => n.tag === '#text').map((n) => n.text).join(' ')
const hasClass = (n: N, name: string): boolean => String(n.props.class ?? '').split(/\s+/).includes(name)

function response(over: Partial<SalesResponse> = {}): SalesResponse {
  return {
    source: 'salesAnalysis', asOf: null, grain: 'asin', currency: null, completeness: 'partial', coverage: null,
    warnings: ['SYN warning'], unavailableReason: null, rows: [], count: 1234, page: 1, pageSize: 50, totals: null,
    comparison: null, queryEcho: salesDefaults(), sourceCoverage: null, conversion: null, unconfirmed: [], ...over,
  }
}

function mountHead(source: 'salesAnalysis' | 'productAnalyzeMultiIndex', data: SalesResponse | null): { root: N; unmount: () => void } {
  const root = node('root')
  const applied = { ...salesDefaults(), source, startDate: '2026-11-01', endDate: '2026-11-07' }
  const app = host.createApp({ render: () => h(SalesInfoBar, { applied, data, chips: [], provisional: false, visibleGroups: [], highlight: false }) })
  // Element Plus stays out of the host: every slot (including popover #reference) is rendered so its content is inspectable.
  for (const name of ['ElCheckbox', 'ElCheckboxGroup', 'ElPopover', 'ElTooltip', 'ElButton']) {
    app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, Object.values(slots).flatMap((slot) => slot?.() ?? [])) }))
  }
  app.mount(root)
  return { root, unmount: () => app.unmount() }
}

describe('sales results panel head (client host)', () => {
  it('names the applied source and keeps count + partial completeness in the head, and warnings in the context line', async () => {
    for (const source of ['salesAnalysis', 'productAnalyzeMultiIndex'] as const) {
      const { root, unmount } = mountHead(source, response())
      await nextTick()
      const head = all(root).find((n) => hasClass(n, 'sl-head'))
      const context = all(root).find((n) => hasClass(n, 'sl-info'))
      assert.ok(head && context, 'head and context line are separate rows')
      const headText = text(head)
      assert.ok(headText.includes(t('sales.results')))
      assert.ok(headText.includes(t(`sales.source.${source}`)), `${source}: applied source is named, never merged`)
      assert.ok(headText.includes('1,234') || headText.includes('1234'), 'full-scope server count, not a page sum')
      assert.ok(headText.includes(t('provenance.partial')), 'partial completeness stays visible')
      assert.ok(!headText.includes(t('provenance.asOfUnknown')))
      const contextText = text(context)
      assert.ok(contextText.includes(t('provenance.warnings', { count: 1 })), 'warnings are not hidden')
      assert.ok(!contextText.includes('2026-11-01'), 'duplicate date range is omitted from context line')
      assert.ok(!headText.includes('2026-11-01'), 'range is not duplicated in the head')
      unmount()
    }
  })
  it('renders the head without a result (loading / error) and never invents a count', async () => {
    const { root, unmount } = mountHead('salesAnalysis', null)
    await nextTick()
    const head = all(root).find((n) => hasClass(n, 'sl-head'))
    assert.ok(head)
    assert.ok(!text(head).includes(t('provenance.count')))
    unmount()
  })
})

describe('advertising / sales wiring kept through the rebuild (raw source)', () => {
  it('campaign results head keeps the targeting segment, comparison switch and view switch with their handlers', () => {
    const view = src('advertising/CampaignsView.vue')
    const bar = view.slice(view.indexOf('<div class="ads-sheet__bar">'), view.indexOf('<p v-if="currencyLines > 1"'))
    for (const value of ['all', 'automatic', 'manual']) assert.ok(bar.includes(`<el-radio-button value="${value}">`), value)
    assert.ok(bar.includes(':model-value="applied.targetingMode"') && bar.includes('@update:model-value="setTargeting"'))
    assert.ok(bar.includes(':model-value="applied.comparisonEnabled"') && bar.includes('@update:model-value="setCompare"'))
    assert.match(view, /qs\.patchApplied\(\{ targetingMode: String\(value\) as 'all' \| 'manual' \| 'automatic', page: 1 \}\)/)
    assert.ok(view.includes(':aria-label="t(\'ads.view.label\')" @update:model-value="setView"'))
  })
  it('campaign detail keeps tabs -> placements -> one report panel, and lazy reports only for the active tab', () => {
    const view = src('advertising/CampaignDetailView.vue')
    const body = view.slice(view.indexOf('<div v-if="identity" class="cd">'))
    const order = ['class="cd__tabs"', '<PlacementSection', '<section v-table-viewport=', '<header class="ads-head">', '<ScopeBar', '<GlobalPanel'].map((part) => body.indexOf(part))
    assert.ok(order.every((index, i) => index > 0 && (i === 0 || index > order[i - 1]!)), order.join(','))
    assert.ok(view.includes('request: () => currentReport.value') && !view.includes('activeHandle.value.run('))
  })
  it('empty context lines collapse instead of leaving blank bordered strips', () => {
    assert.match(src('advertising/ads.css'), /\.ads-ctx:not\(:has\(> \*\)\) \{\s*display: none;/)
    assert.match(src('sales/sales.css'), /\.sl-info:not\(:has\(> \*\)\) \{\s*display: none;/)
  })
})
