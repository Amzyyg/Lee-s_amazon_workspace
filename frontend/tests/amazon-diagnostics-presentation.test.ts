// Task-7 presentation check (diagnostics + daily review + anomalies). Offline evidence only: one DOM-free client-host mount
// of BdKpiCard plus raw-source skeleton and token-hygiene checks over the rebuilt views. No browser, no network, no live API.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, h, nextTick } from 'vue'
import { t } from '../src/i18n'
import BdKpiCard from '../src/views/diagnostics/BdKpiCard.vue'

const sources = import.meta.glob(
  [
    '../src/views/diagnostics/**/*.vue',
    '../src/views/diagnostics/**/*.css',
    '../src/views/dailyReview/**/*.vue',
    '../src/views/dailyReview/**/*.css',
    '../src/views/anomalies/**/*.vue',
    '../src/views/anomalies/**/*.css',
    '../src/styles/tokens.css',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

const src = (rel: string): string => {
  const value = sources[`../src/${rel}`]
  assert.ok(value !== undefined, rel)
  return value
}

function styleText(path: string, text: string): string {
  if (path.endsWith('.css')) return text
  return (text.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? []).join('\n')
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

describe('diagnostics KPI strip cell (client host)', () => {
  it('renders unit/scope/coverage tags in the head, value beside sparkline in hero, and keeps unknown as dash', async () => {
    const root = node('root')
    const app = host.createApp({
      render: () =>
        h(BdKpiCard, {
          label: t('bd.kpi.adSpend'),
          value: '128.40',
          kind: 'money',
          unit: 'CNY',
          scope: t('bd.kpi.adSpendScope'),
          comparisons: [{ label: t('bd.kpi.vsPrevDay'), change: null }],
          polarity: 'neutral',
          spark: [],
          colorToken: '--bd-c-ad',
          secondary: 'SYN secondary',
          note: 'SYN note',
          coverage: '6/7',
        }),
    })
    app.mount(root)
    await nextTick()
    const head = all(root).find((n) => hasClass(n, 'bd-kpi__head'))
    const hero = all(root).find((n) => hasClass(n, 'bd-kpi__hero'))
    assert.ok(head && hero, 'head and hero rows rendered')
    assert.ok(text(head).includes('CNY') && text(head).includes('6/7'))
    assert.ok(text(hero).includes('128.40') && all(hero).some((n) => hasClass(n, 'bd-kpi__spark')))
    assert.ok(text(root).includes('SYN secondary') && text(root).includes('SYN note'))
    app.unmount()

    const unknownRoot = node('root')
    const unknownApp = host.createApp({
      render: () =>
        h(BdKpiCard, {
          label: t('bd.kpi.netProfit'),
          value: null,
          kind: 'money',
          unit: 'CNY',
          comparisons: [],
          polarity: 'higherBetter',
          spark: [],
          colorToken: '--bd-c-profit',
        }),
    })
    unknownApp.mount(unknownRoot)
    await nextTick()
    assert.equal(text(all(unknownRoot).find((n) => hasClass(n, 'bd-kpi__value'))!).trim(), '—')
    unknownApp.unmount()
  })
})

describe('task-7 precision-grid skeletons and token hygiene (raw source)', () => {
  it('diagnostics cockpit places full-width KPI strip -> 2-column deck (trend + issues/AI) -> full-width risk board without #aside nesting', () => {
    const view = src('views/diagnostics/DiagnosticsView.vue')
    assert.doesNotMatch(view, /#aside/, 'issue bars and AI card sit in .bd-deck, not double-bordered #aside')
    const order = ['class="bd-kpis"', 'class="bd-deck"', '<BdTrendPanel', 'class="bd-side"', '<BdIssueBars', '<BdAiCard', '<BdRiskBoard'].map((part) => view.indexOf(part))
    assert.ok(order.every((idx, i) => idx > 0 && (i === 0 || idx > order[i - 1]!)), order.join(','))
  })

  it('daily review and anomalies keep single-row segmented controls, compact sheet heads, Agent handoff and table viewport', () => {
    const asinWs = src('views/diagnostics/BdAsinWorkspace.vue')
    assert.equal((asinWs.match(/data-agent="investigate"/g) ?? []).length, 1)
    assert.match(asinWs, /class="yfn-seg" :model-value="scope\.displayCurrency"/)
    const drScreen = src('views/dailyReview/DrScreenTable.vue')
    assert.ok(drScreen.indexOf('class="dr-screen__head"') < drScreen.indexOf('class="dr-screen__bar"'))
    const anomalies = src('views/anomalies/AnomaliesView.vue')
    assert.match(anomalies, /class="an-modes"[\s\S]*?:data-section="section"[\s\S]*?:aria-pressed="applied\.section === section"/)
    assert.match(anomalies, /class="an-register-total yfn-num"/)
    assert.match(anomalies, /class="an-register-grain"/)
    assert.match(anomalies, /v-table-viewport="showCampaignBlock && showAsinBlock \? false : '\.an-scroll'"/)
  })

  it('task-7 styles declare no colour literals and reference only declared --yfn-* tokens', () => {
    const declared = new Set<string>()
    for (const text of Object.values(sources)) {
      for (const m of text.matchAll(/(--yfn-[a-z0-9-]+)\s*:/g)) declared.add(m[1]!)
    }
    const offenders: string[] = []
    for (const [path, text] of Object.entries(sources)) {
      if (path.endsWith('styles/tokens.css')) continue
      const css = styleText(path, text)
      for (const m of css.matchAll(/var\(\s*(--yfn-[a-z0-9-]+)/g)) {
        if (!declared.has(m[1]!)) offenders.push(`missing token ${path}: ${m[1]}`)
      }
      for (const line of css.split('\n')) {
        const value = line.includes(':') ? line.slice(line.indexOf(':') + 1) : ''
        if (/#[0-9a-fA-F]{3,8}\b/.test(value) || /\brgba?\(/.test(value)) offenders.push(`${path}: ${line.trim()}`)
      }
    }
    assert.deepEqual(offenders, [])
  })
})
