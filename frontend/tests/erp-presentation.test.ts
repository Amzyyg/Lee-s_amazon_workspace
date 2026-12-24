// Modern SaaS ERP contracts. Offline source/SSR/client-host evidence only, not browser or live-write acceptance.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, createSSRApp, defineComponent, h, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import PageFrame from '../src/components/layout/PageFrame.vue'
import QueryBar from '../src/components/layout/QueryBar.vue'

const sources = import.meta.glob(['../src/**/*.vue', '../src/**/*.css', '../src/router/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (path: string): string => {
  const value = sources[`../src/${path}`]
  assert.ok(value !== undefined, path)
  return value
}
const layouts = ['data', 'analysis', 'monitor', 'editor', 'platform'] as const
const entries = [
  'overview/OverviewView', 'anomalies/AnomaliesView', 'diagnostics/DiagnosticsView', 'dailyReview/DailyReviewView',
  'operations/OperationsView', 'operations/promotionCalendar/PromotionCalendarView',
  'advertising/CampaignsView', 'advertising/CampaignDetailView', 'sales/SalesView', 'sales/orderTime/OrderTimeView', 'goals/PerformanceGoalsView',
  'salesPersonnel/SalesPersonnelView', 'inventoryAging/InventoryAgingView', 'inventory/FbaInventoryView',
  'inventory/DomesticInventoryView', 'fbaTransit/FbaTransitView', 'reviews/ProductReviewsView',
  'listings/ListingsView', 'shops/ShopsView', 'data/DataExplorerView', 'mcp/McpBrowserView',
  'mcpServices/McpCredentialsView', 'mcpServices/McpActivityView', 'collection/CollectionView',
  'modelSettings/ModelSettingsView', 'tools/WordRepeaterView', 'NotFoundView',
  // Later PageFrame entries: the ASIN diagnostics detail and the Amazon-reference product workspace.
  'diagnostics/AsinDiagnosticsView', 'products/ProductsView', 'business-analysis/BusinessAnalysisView',
]
// Rendered on their own full-screen canvas (route meta `standalone`, see agent-workspace.test.ts), not inside PageFrame.
const standaloneEntries = ['agent/BusinessAgentView', 'agent/research/ResearchWorkspace', 'agent/voc/VocWorkspace']
// The admin login page (route meta `public`, see auth-login.test.ts) renders before and outside every shell.
const publicEntries = ['auth/LoginView']
// Inside the AppShell but with its own board header instead of PageFrame (unchanged by the redesign; no PageFrame in the
// pre-redesign baseline either).
const ownBoardEntries = ['operations/amazonMonitor/AmazonMonitorView']

describe('all production route entries use the ERP frame', () => {
  it('covers every lazy route component, including the detail route and 404', () => {
    const paths = [...src('router/index.ts').matchAll(/import\('\.\.\/views\/([^']+)\.vue'\)/g)].map(match => match[1]!)
    assert.equal(paths.length, 35)
    assert.deepEqual(paths.sort(), [...entries, ...standaloneEntries, ...publicEntries, ...ownBoardEntries].sort())
  })
  for (const entry of entries) it(entry, () => {
    const text = src(`views/${entry}.vue`)
    assert.equal((text.match(/<PageFrame\b/g) ?? []).length, 1)
    const opening = text.match(/<PageFrame\b[\s\S]*?>/)?.[0] ?? ''
    assert.match(opening, /(?:\s|:)layout=/)
    assert.match(opening, /\bdense\b/)
  })
})

describe('standalone Agent workspace routes intentionally bypass the ERP frame', () => {
  for (const entry of standaloneEntries) it(entry, () => {
    const text = src(`views/${entry}.vue`)
    assert.equal((text.match(/<PageFrame\b/g) ?? []).length, 0)
    assert.doesNotMatch(text, /PageFrame|AppShell/)
  })
})

describe('own-board routes stay inside the shell with exactly one page heading', () => {
  for (const entry of ownBoardEntries) it(entry, () => {
    const text = src(`views/${entry}.vue`)
    assert.equal((text.match(/<PageFrame\b/g) ?? []).length, 0)
    assert.equal((text.match(/<h1\b/g) ?? []).length, 1)
    const router = src('router/index.ts')
    const route = router.slice(router.indexOf(`import('../views/${entry}.vue')`))
    const meta = route.slice(0, route.indexOf('}') + 1)
    assert.doesNotMatch(meta, /standalone|public/, 'rendered inside the authenticated AppShell')
  })
})

describe('ERP PageFrame variants (real SSR)', () => {
  for (const layout of layouts) it(`${layout}: named regions render once`, async () => {
    const slots = ['leading', 'actions', 'context', 'tabs', 'query', 'scope', 'notices', 'master', 'summary', 'trend', 'default', 'aside', 'footer']
    const html = await renderToString(createSSRApp({ render: () => h(PageFrame, { title: 'SYN ERP', layout }, Object.fromEntries(slots.map(name => [name, () => h('span', { 'data-probe': name }, name)]))) }))
    assert.ok(html.includes(`frame--${layout}`))
    for (const name of slots) assert.equal((html.match(new RegExp(`data-probe="${name}"`, 'g')) ?? []).length, 1, name)
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1)
  })
})

// A tiny client host tests component identity/events without claiming browser focus or layout evidence.
interface Node { tag: string; props: Record<string, unknown>; style: { display: string }; parent: Node | null; children: Node[] }
const node = (tag: string): Node => ({ tag, props: {}, style: { display: '' }, parent: null, children: [] })
const host = createRenderer<Node, Node>({
  createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
  setText: () => {}, setElementText: () => {}, setScopeId: () => {},
  patchProp: (el, key, _old, value) => { el.props[key] = value },
  parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert: (el, parent, anchor) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = parent
    const at = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
  },
  remove: el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null },
})
const all = (root: Node): Node[] => [root, ...root.children.flatMap(all)]

describe('ERP reflow preserves instances and explicit query semantics', () => {
  it('changing a PageFrame layout does not remount master/body/aside children', async () => {
    let mounts = 0, unmounts = 0
    const Probe = defineComponent({ setup() { onMounted(() => mounts++); onUnmounted(() => unmounts++); return () => h('input') } })
    const layout = ref<(typeof layouts)[number]>('data')
    const app = host.createApp({ render: () => h(PageFrame, { title: 'SYN ERP', layout: layout.value }, { master: () => h(Probe), default: () => h(Probe), aside: () => h(Probe) }) })
    app.mount(node('root'))
    try {
      for (const value of layouts) { layout.value = value; await nextTick() }
      assert.equal(mounts, 3); assert.equal(unmounts, 0)
    } finally { app.unmount() }
    assert.equal(unmounts, 3)
  })
  it('one query form retains the more-filter instance; invalid Ctrl+Enter does not apply', async () => {
    let mounts = 0, applies = 0
    const Probe = defineComponent({ setup() { onMounted(() => mounts++); return () => h('input') } })
    const invalid = ref(false)
    const root = node('root')
    const app = host.createApp({ render: () => h(QueryBar, { dirty: true, issues: invalid.value ? [{ field: 'scope', messageKey: 'query.unapplied' }] : [], onApply: () => applies++ }, { primary: () => h(Probe), more: () => h(Probe) }) })
    app.component('ElButton', defineComponent({ setup(_, { slots }) { return () => h('button', slots.default?.()) } }))
    app.mount(root)
    try {
      assert.equal(all(root).filter(el => el.props.role === 'search').length, 1)
      const more = all(root).find(el => el.props.class === 'qb__more-toggle')!
      for (let i = 0; i < 4; i++) { (more.props.onClick as () => void)(); await nextTick() }
      assert.equal(mounts, 2, 'expanding/collapsing preserves the same draft inputs')
      const search = all(root).find(el => el.props.role === 'search')!
      const enter = () => (search.props.onKeydown as (event: unknown) => void)({ key: 'Enter', ctrlKey: true, metaKey: false, preventDefault() {} })
      enter(); assert.equal(applies, 1)
      invalid.value = true; await nextTick(); enter(); assert.equal(applies, 1)
    } finally { app.unmount() }
  })
  it('CSS does reflow, without fixed-overlay containment or viewport-driven business remounts', () => {
    const frame = src('components/layout/PageFrame.vue')
    assert.doesNotMatch(frame, /useBreakpoint|ResizeObserver|container-type\s*:|contain\s*:|transform\s*:/)
    assert.match(frame, /@media \(min-width: 1280px\)/)
    const query = src('components/layout/QueryBar.vue')
    assert.equal((query.match(/<slot name="primary"/g) ?? []).length, 1)
    assert.equal((query.match(/<slot name="more"/g) ?? []).length, 1)
    assert.match(query, /v-show="moreOpen"/)
    const panes = src('components/layout/TwoPane.vue')
    assert.match(panes, /v-show="showList"/); assert.match(panes, /v-show="showDetail"/)
    assert.doesNotMatch(panes, /v-if="show(List|Detail)"/)
  })
  it('narrow tables retain every paging control and module tabs can shrink', () => {
    const pager = src('components/table/TablePager.vue')
    assert.match(pager, /layout="sizes, prev, pager, next"/)
    assert.match(pager, /\.pager :deep\(\.el-pagination\)\s*\{[^}]*max-width:\s*100%;[^}]*flex-wrap:\s*wrap/)
    assert.match(src('components/layout/PageFrame.vue'), /\.frame__tabs > :deep\(\.el-tabs\)\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;[^}]*max-width:\s*100%/)
    const dates = src('components/date/DateRangeField.vue')
    assert.match(dates, /\.drf :deep\(\.el-date-editor--daterange\)\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%/)
    assert.match(dates, /@update:model-value="onRange"/)
    assert.match(dates, /@update:model-value="onToday"/)
    assert.match(src('views/fbaTransit/fbaTransit.css'), /\.ft-overview__scroll,\s*\.ft-sum-scroll\s*\{[^}]*position:\s*relative;[^}]*overflow-x:\s*auto/)
  })
  // Blue Workbench dual-theme density & WCAG AA/AAA contrast contract: 36px topbar, 58px icon+2-char dock, 29px table rows,
  // Windows CJK-first font stack, and independent contrast checks across both Blue-Grey Light and Deep Navy Dark blocks.
  it('keeps compact ERP density with the approved Blue Workbench dual-theme shell, WCAG contrast and font stacks as shared tokens', () => {
    const tokens = src('styles/tokens.css')
    const darkAt = tokens.indexOf(":root[data-theme='dark'] {")
    assert.ok(darkAt > 0, 'dark theme token block exists')
    const lightBlock = tokens.slice(tokens.indexOf(":root[data-theme='light'] {"), darkAt)
    const darkBlock = tokens.slice(darkAt)
    const hex = (block: string, name: string): string => {
      const value = new RegExp(`${name}:\\s*(#[0-9a-f]{6})\\s*;`, 'i').exec(block)?.[1]
      assert.ok(value, `${name} is a literal hex token`)
      return value.toLowerCase()
    }
    const luminance = (value: string): number => {
      const [r, g, b] = [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const contrast = (a: string, b: string): number => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05) }
    assert.match(tokens, /--yfn-topbar-h:\s*36px;/, 'compact single-row 36px topbar')
    assert.match(tokens, /--yfn-rail-w:\s*58px;/, '58px icon + 2-char navigation dock')
    assert.match(tokens, /--yfn-rail-w-collapsed:\s*46px;/, 'compact collapsed dock')
    assert.match(tokens, /--yfn-row-h:\s*29px;/, '29px dense terminal table rows')
    assert.equal(hex(lightBlock, '--yfn-rail-bg'), '#e2eaf5', 'blue-slate light dock')
    assert.equal(hex(lightBlock, '--yfn-gray-50'), '#edf2f8', 'blue-grey light canvas')
    assert.equal(hex(lightBlock, '--yfn-gray-900'), '#0f1d33', 'light navy primary text')
    assert.equal(hex(lightBlock, '--yfn-brand-600'), '#2059cf', 'royal blue light accent')
    assert.equal(hex(darkBlock, '--yfn-rail-bg'), '#0a101b', 'deep-navy dark dock')
    assert.equal(hex(darkBlock, '--yfn-gray-50'), '#0d1522', 'deep-navy dark canvas')
    assert.equal(hex(darkBlock, '--yfn-brand-600'), '#538df8', 'royal blue dark accent')
    assert.match(lightBlock, /--yfn-surface-app:\s*var\(--yfn-gray-50\);/)
    assert.match(lightBlock, /--yfn-surface-panel:\s*var\(--yfn-gray-0\);/)
    assert.match(lightBlock, /--el-color-primary:\s*var\(--yfn-primary-fill\);/, 'Element Plus follows semantic primary fill')
    assert.ok(luminance(hex(lightBlock, '--yfn-gray-50')) > 0.80 && luminance(hex(darkBlock, '--yfn-gray-50')) < 0.05, 'light vs dark canvas luminance separation')
    for (const [label, block] of [['light', lightBlock], ['dark', darkBlock]] as const) {
      assert.ok(contrast(hex(block, '--yfn-rail-text'), hex(block, '--yfn-rail-bg')) >= 4.5, `${label}: rail labels readable`)
      assert.ok(contrast(hex(block, '--yfn-rail-active-text'), hex(block, '--yfn-rail-active-bg')) >= 4.5, `${label}: active rail label readable`)
      assert.ok(contrast(hex(block, '--yfn-gray-900'), hex(block, '--yfn-gray-50')) >= 7, `${label}: primary text on canvas`)
      assert.ok(contrast(hex(block, '--yfn-gray-500'), hex(block, '--yfn-gray-0')) >= 4.5, `${label}: muted text on panel`)
      assert.ok(contrast(hex(block, '--yfn-brand-600'), hex(block, '--yfn-gray-0')) >= 4.5, `${label}: accent text/links on panel`)
    }
    assert.match(tokens, /--yfn-font-sans:\s*-apple-system,\s*BlinkMacSystemFont,\s*"PingFang SC",\s*"Microsoft YaHei UI",\s*"Microsoft YaHei",\s*"Segoe UI"/, 'CJK-before-Segoe sans stack')
    assert.match(lightBlock, /--yfn-table-row-bg:\s*var\(--yfn-gray-0\)/, 'quiet single-tone body rows')
    assert.match(tokens, /--el-component-size:\s*27px;/, 'compact business controls')
    assert.match(src('components/layout/PageFrame.vue'), /\.frame__title\s*\{[^}]*font-size:\s*var\(--yfn-fs-lg\)/)
    assert.match(src('styles/base.css'), /\.el-tabs--top[^}]*height:\s*32px/)
  })
  it('table bodies stay quiet: no zebra or alternating-row tints anywhere, numbers use the body font', () => {
    // An nth-child(even/odd/2n) rule is a zebra/alternating tint when it paints a background; a structural reset such as the
    // diagnostics 2-column KPI grid dropping its right border (`.bd-kpi:nth-child(2n) { border-right: 0; }`) is not.
    let structural = 0
    for (const [path, text] of Object.entries(sources).filter(([path]) => !path.endsWith('.ts'))) {
      for (const rule of text.matchAll(/([^{}]*nth-child\((?:even|odd|2n)[^{}]*)\{([^}]*)\}/g)) {
        assert.doesNotMatch(rule[2]!, /background|box-shadow|(?:^|[\s;])color\s*:/, `${path}: zebra striping in "${rule[1]!.trim()}"`)
        assert.doesNotMatch(rule[1]!, /\b(?:tr|td|th|row)\b|-row\b|__row\b|el-table/, `${path}: alternating table-row rule "${rule[1]!.trim()}"`)
        structural++
      }
    }
    assert.ok(structural <= 3, 'only non-table structural grid resets may use nth-child(even/odd/2n)')
    const base = src('styles/base.css')
    assert.doesNotMatch(base, /\.yfn-num\s*\{[^}]*font-family/, 'tabular figures only')
    assert.doesNotMatch(base, /\.el-table[^{]*is-right[^{]*\{[^}]*font-family/, 'right-aligned cells keep the body font')
    assert.match(src('views/inventory/fba.css'), /\.fb-table \.is-right \.cell\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/)
    assert.match(src('views/reviews/reviews.css'), /\.rv-table \.is-right \.cell\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/)
    for (const path of ['views/advertising/ads.css', 'views/sales/sales.css']) {
      assert.match(src(path), /tbody tr:hover > :is\(td, th\)/, `${path}: hover still reaches every pinned cell`)
    }
  })
  it('PageFrame keeps title, context and tabs in one header row by default; explicit opt-out retains the stacked slot', async () => {
    const frame = src('components/layout/PageFrame.vue')
    assert.match(frame, /inlineTabs\?: boolean/)
    assert.match(frame, /inlineTabs: true/)
    assert.equal((frame.match(/<slot name="tabs"/g) ?? []).length, 2)
    assert.match(frame, /\.frame__tabs--inline\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%/)
    assert.match(frame, /\.frame__actions\s*\{[^}]*margin-left:\s*auto/)
    assert.match(frame, /\.frame__header\s*\{[^}]*flex-wrap:\s*wrap/)
    const slot = (name: string) => () => h('i', { 'data-slot': name })
    const render = (props: Record<string, unknown>): Promise<string> => renderToString(createSSRApp({ render: () => h(PageFrame, { title: 'SYN ERP', ...props }, { actions: slot('actions'), context: slot('context'), tabs: slot('tabs'), default: slot('default') }) }))
    const inline = await render({})
    const stacked = await render({ inlineTabs: false })
    for (const html of [inline, stacked]) assert.equal((html.match(/data-slot="tabs"/g) ?? []).length, 1)
    const header = (html: string): string => html.slice(html.indexOf('frame__header'), html.indexOf('</header>'))
    assert.ok(header(inline).includes('data-slot="context"') && header(inline).includes('data-slot="tabs"'))
    assert.ok(header(inline).indexOf('data-slot="tabs"') < header(inline).indexOf('data-slot="actions"'))
    assert.ok(inline.includes('frame--inline-tabs') && !stacked.includes('frame--inline-tabs'))
    assert.ok(stacked.includes('frame__tabs') && !stacked.includes('frame__tabs--inline'))
  })
  it('filters are compact: date controls and shop/site/text fields have narrow bounded widths and never stretch', () => {
    const px = (text: string, pattern: RegExp): number => Number(pattern.exec(text)?.[1])
    const dates = src('components/date/DateRangeField.vue')
    assert.ok(px(dates, /\.drf__preset\s*\{\s*width:\s*(\d+)px/) <= 120)
    assert.ok(px(dates, /\.drf :deep\(\.el-date-editor--daterange\)\s*\{[^}]*width:\s*(\d+)px/) <= 232)
    assert.ok(px(dates, /\.drf--compact :deep\(\.el-date-editor--daterange\)\s*\{[^}]*width:\s*(\d+)px/) <= 216)
    const ads = src('views/advertising/components/AdsFilterBar.vue')
    assert.ok(px(ads, /\.afb :deep\(\.af__sel\)\s*\{\s*width:\s*(\d+)px/) <= 150, 'shop width')
    assert.ok(px(ads, /\.afb :deep\(\.af__sel--sm\)\s*\{\s*width:\s*(\d+)px/) <= 120, 'site width')
    assert.match(ads, /\.af--grow\s*\{\s*flex:\s*0 1 \d+px/, 'campaign text field has a bounded basis and does not grow')
    assert.match(ads, /\.afb\s*\{[^}]*background:\s*var\(--yfn-surface-deck\)/, 'neutral filter deck instead of a blue wash')
    assert.match(ads, /\.afb__row\s*\{[^}]*flex-wrap:\s*wrap/, 'wrap only when space is exhausted')
    assert.match(src('views/advertising/components/AdsDateRange.vue'), /\.adr :deep\(\.el-date-editor--daterange\)\s*\{\s*width:\s*2[0-2]\d+px;[^}]*min-width:\s*0;[^}]*max-width:\s*100%/, 'actual EP daterange wrapper is bounded and shrinkable')
    assert.match(src('components/form/QueryField.vue'), /\.yfn-qf-inline \.qf--xl\s*\{\s*--qf-w:\s*280px/)
    assert.match(src('components/layout/QueryBar.vue'), /\.qb__fields\s*\{\s*flex:\s*0 1 auto/)
    assert.doesNotMatch(ads, /More filters|moreFilters/, 'common filters are not hidden in a More menu')
  })
})

// Phase-2 per-page rollout: one panel rhythm (info bar / pager row / section title) shared by every family. Source contracts only.
describe('panel rhythm tokens reach every table family', () => {
  const tokens = src('styles/tokens.css')
  // Superseded 36px bar / 40px footer: the compact indigo token system tightened them to 34px / 36px.
  it('declares the shared bar, foot, panel padding and title tokens', () => {
    for (const name of ['--yfn-bar-h: 34px', '--yfn-bar-px: 12px', '--yfn-foot-h: 36px', '--yfn-panel-pad: 10px 12px', '--yfn-panel-title-fs']) assert.ok(tokens.includes(name), name)
  })
  it('info/toolbar rows and pager rows of FBA, reviews, aging, transit, anomalies, ads and sales consume the tokens', () => {
    const bars: Array<[string, RegExp]> = [
      ['views/inventory/fba.css', /\.fb-info \{[^}]*min-height: var\(--yfn-bar-h\)/],
      ['views/reviews/reviews.css', /\.rv-info \{[^}]*min-height: var\(--yfn-bar-h\)/],
      // 2026-11 F1: the aging page no longer has a standing meta/info row (moved behind the title info icon), so it is
      // intentionally absent from this list; its block heads keep their own fixed row height.
      ['views/fbaTransit/fbaTransit.css', /\.ft-block__head \{[^}]*min-height: var\(--yfn-bar-h\)/],
      // The redesigned anomaly ledger: its evidence-sheet header and rule-index header are the bar rows; the per-table block
      // titles below them keep the bar's horizontal padding token.
      ['views/anomalies/anomalies.css', /\.an-register-head \{[^}]*min-height: var\(--yfn-bar-h\)/],
      ['views/anomalies/anomalies.css', /\.an-index__head \{[^}]*min-height: var\(--yfn-bar-h\)/],
      ['views/anomalies/anomalies.css', /\.an-block__title \{[^}]*padding: 4px var\(--yfn-bar-px\)/],
      ['views/advertising/ads.css', /\.ads-sheet__bar \{[^}]*min-height: var\(--yfn-bar-h\)/],
      ['views/sales/sales.css', /\.sl-info \{[^}]*min-height: var\(--yfn-bar-h\)/],
    ]
    for (const [file, pattern] of bars) assert.match(src(file), pattern, file)
    const foots: Array<[string, RegExp]> = [
      ['views/inventory/fba.css', /\.fb-foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
      ['views/reviews/reviews.css', /\.rv-foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
      ['views/fbaTransit/fbaTransit.css', /\.ft-foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
      ['views/anomalies/anomalies.css', /\.an-foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
      ['views/advertising/ads.css', /\.ads-sheet__foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
      ['views/sales/sales.css', /\.sl-foot \{[^}]*min-height: var\(--yfn-foot-h\)/],
    ]
    for (const [file, pattern] of foots) assert.match(src(file), pattern, file)
  })
  it('operations, diagnostics, goals, model settings and keyword/competitor panels share the panel padding and compact title', () => {
    assert.match(src('views/operations/operations.css'), /\.od-panel \{[^}]*padding: var\(--yfn-panel-pad\)/)
    assert.match(src('views/operations/operations.css'), /\.od-panel__title \{[^}]*font-size: var\(--yfn-panel-title-fs\)/)
    // The diagnostics panel spells the shared panel padding (10px 12px) out because its head bleeds edge to edge with the
    // matching negative margin; both stay equal to the shared token and the head consumes the bar height token.
    const diagnostics = src('views/diagnostics/diagnostics.css')
    assert.match(diagnostics, /\.bd-panel \{[^}]*padding: (?:var\(--yfn-panel-pad\)|10px 12px);/)
    assert.match(diagnostics, /\.bd-panel > \.bd-panel__head \{[^}]*min-height: var\(--yfn-bar-h\);[^}]*margin: -10px -12px 2px;/)
    assert.match(src('views/goals/performanceGoals.css'), /\.pg-card \{ padding: var\(--yfn-panel-pad\)/)
    assert.match(src('views/modelSettings/ModelSettingsView.vue'), /\.model-section \{ padding: var\(--yfn-panel-pad\)/)
    assert.match(src('views/operations/keywordMonitoring/KeywordMonitoringPanel.vue'), /\.km-panel \{ padding: var\(--yfn-panel-pad\)/)
    assert.match(src('views/operations/competitorMonitoring/CompetitorMonitoringPanel.vue'), /\.cp-panel \{ padding: var\(--yfn-panel-pad\)/)
  })
  it('filter and ledger panels no longer hard-code 4px/6px radii', () => {
    for (const file of ['views/inventory/fba.css', 'views/goals/performanceGoals.css', 'views/listings/ListingsView.vue', 'views/shops/ShopsView.vue', 'views/mcpServices/McpActivityView.vue', 'views/operations/top100/Top100Panel.vue']) {
      assert.doesNotMatch(src(file), /(?:^|[\s;{])border-radius:\s*(?:4|6)px/m, file)
    }
  })
})

describe('operation toolbars sit with their table (template wiring kept)', () => {
  it('sales: the info/column/highlight bar is the first child of the result sheet, no #scope slot is left', () => {
    const text = src('views/sales/SalesView.vue')
    assert.ok(!text.includes('<template #scope>'))
    assert.match(text, /<section v-table-viewport="'\.sl-scroll'" class="sl-sheet"[^>]*>\s*<SalesInfoBar v-model:visible-groups="visibleGroups" v-model:highlight="highlightAnomalies" :applied="applied" :data="sales\.data\.value" :chips="chips" :provisional="shownEcho === null" \/>/)
  })
  it('campaigns: targeting and compare controls moved from the query slot into the sheet bar with their handlers', () => {
    const text = src('views/advertising/CampaignsView.vue')
    const query = text.slice(text.indexOf('<template #query>'), text.indexOf('<template #scope>'))
    assert.ok(!query.includes('setTargeting') && !query.includes('setCompare'))
    const bar = text.slice(text.indexOf('<div class="ads-sheet__bar">'), text.indexOf('<p v-if="currencyLines > 1"'))
    assert.ok(bar.includes('@update:model-value="setTargeting"') && bar.includes('@update:model-value="setCompare"'))
    assert.ok(bar.includes(':model-value="applied.targetingMode"') && bar.includes(':model-value="applied.comparisonEnabled"'))
  })
  it('collection: the run ledger is a sheet with a title bar and a pager row', () => {
    const css = src('views/collection/CollectionView.vue')
    assert.match(css, /\.col__history \{[^}]*border: 1px solid var\(--yfn-border\)/)
    assert.match(css, /\.col__history :deep\(\.pager\)/)
  })
})

describe('table typography and icon-only copy in table cells', () => {
  it('native business tables share the table font through a zero-specificity rule that keeps el-* internals out', () => {
    const base = src('styles/base.css')
    assert.match(base, /table:where\(:not\(\[class\^="el-"\]\):not\(\[class\*=" el-"\]\)\)\s*\{\s*font-family:\s*var\(--yfn-font-table\);\s*\}/)
    assert.match(src('styles/tokens.css'), /--yfn-font-table:\s*-apple-system,\s*BlinkMacSystemFont,\s*"PingFang SC",\s*"Microsoft YaHei UI",\s*"Microsoft YaHei",\s*"Segoe UI"/)
    assert.match(src('views/dailyReview/dailyReview.css'), /\.dr-table/)
    assert.doesNotMatch(src('views/goals/performanceGoals.css'), /\.pg-grid\s*\{[^}]*font-family/, 'pg-grid inherits the shared table font')
  })
  it('copy line keeps the icon beside the text: no row wrap, only the text item shrinks', () => {
    const ads = src('views/advertising/ads.css')
    assert.match(ads, /\.ads-copyline\s*\{[^}]*flex-wrap:\s*nowrap/)
    assert.match(ads, /\.ads-copyline > :not\(\.ads-copyline__text\)\s*\{\s*flex:\s*none/)
    assert.match(ads, /\.ads-copyline__text\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*min\(8ch, 100%\)/)
    assert.equal((src('views/advertising/detail/SearchTermsPanel.vue').match(/ads-link-btn ads-copyline__text/g) ?? []).length, 2)
    assert.ok(src('views/advertising/detail/ReportTable.vue').includes('ads-wrap ads-copyline__text'))
  })
  it('existing table-cell identifiers use the icon-only copy button; drawer identifiers keep the labelled one', () => {
    const listings = src('views/listings/ListingsView.vue')
    assert.equal((listings.match(/<IdText [^>]*icon-copy \/>/g) ?? []).length, 3)
    const shops = src('views/shops/ShopsView.vue')
    assert.equal((shops.match(/<IdText [^>]*icon-copy \/>/g) ?? []).length, 5)
    assert.equal((shops.match(/<IdText [^>]*:max="40" \/>/g) ?? []).length, 5, 'drawer identifiers are unchanged')
    assert.equal((src('views/listings/ListingInspector.vue').match(/<IdText [^>]*icon-copy \/>/g) ?? []).length, 2)
  })
})
