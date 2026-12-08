// Tabs + sticky-table presentation guardrail (offline: no browser, no DOM, no new dependency). SYNTHETIC values only.
// Two kinds of evidence, kept apart on purpose:
//  1) The REAL Op{Site,Project,Module}Tabs components are server-rendered with real Element Plus tab / radio components:
//     this proves the semantics the restyle must not lose (radiogroup / tablist roles, one selected item, disabled-free
//     markup, the opt-in class) - markup only.
//  2) Raw-text contracts over the real sources (the same technique as design-tokens.test.ts): the declarations that the
//     browser has to honour (bounded max-height, sticky header group, z-index ordering, scoped segmented selectors) and the
//     bindings that must still be present after the edit. This does NOT prove scrolling or painting; the parent verifies
//     those in a real browser.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ElButton, ElRadioButton, ElRadioGroup, ElTabPane, ElTabs } from 'element-plus'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import OpModuleTabs from '../src/views/operations/OpModuleTabs.vue'
import OpProjectTabs from '../src/views/operations/OpProjectTabs.vue'
import OpSiteTabs from '../src/views/operations/OpSiteTabs.vue'
import { MODULE_ORDER } from '../src/views/operations/operationsCodec'
import { vTableViewport } from '../src/components/table/tableViewport'

const sources = import.meta.glob(['../src/**/*.vue', '../src/**/*.css', '../src/components/table/tableViewport.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function src(rel: string): string {
  const text = sources[`../src/${rel}`]
  assert.ok(text !== undefined, `source not found: ${rel}`)
  return text
}

/** The CSS a file contributes: the whole file for .css, only the <style> blocks for .vue. */
function css(rel: string): string {
  const text = src(rel)
  if (rel.endsWith('.css')) return text
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]!).join('\n')
}

/** Bodies of every top-level rule whose selector list contains exactly `selector` (simple selectors only: no :is() lists). */
function bodies(sheet: string, selector: string): string[] {
  const clean = sheet.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(',').map((entry) => entry.trim().replace(/\s+/g, ' '))
    if (selectors.includes(selector)) found.push(match[2]!)
  }
  return found
}

/** The last declared value of `prop` over the rule bodies (null when absent). */
function value(ruleBodies: string[], prop: string): string | null {
  let last: string | null = null
  for (const body of ruleBodies) for (const match of body.matchAll(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`, 'g'))) last = match[1]!.trim()
  return last
}

const MAX_H = 'var(--yfn-table-max-h)'
const EP_MAX_H = 'max-height="var(--yfn-table-max-h)"'

// ---------------------------------------------------------------------------------------------- real components (SSR)
function ssr(component: Component, props: Record<string, unknown>): Promise<string> {
  const app = createSSRApp({ render: () => h(component, props) })
  app.component('ElRadioGroup', ElRadioGroup)
  app.component('ElRadioButton', ElRadioButton)
  app.component('ElTabs', ElTabs)
  app.component('ElTabPane', ElTabPane)
  app.component('ElButton', ElButton)
  const errors: unknown[] = []
  app.config.errorHandler = (error) => errors.push(error)
  return renderToString(app).then((html) => {
    assert.deepEqual(errors.map(String), [], 'component setup/render must not throw')
    return html
  })
}

const count = (html: string, pattern: RegExp): number => (html.match(pattern) ?? []).length

describe('tab components keep their semantics (real components, SSR markup only)', () => {
  it('OpSiteTabs: compact labelled selector keeps every available site and the selected value', async () => {
    const sites = [
      { siteCode: 'UK', label: 'SYN-UK' },
      { siteCode: 'DE', label: 'SYN-DE' },
      { siteCode: 'FR', label: 'SYN-FR' },
    ]
    const html = await ssr(OpSiteTabs as Component, { sites, active: 'DE' })
    assert.match(html, /<label class="ost__label" for="ops-site-select"[^>]*>站点<\/label>/)
    assert.match(html, /<select[^>]*id="ops-site-select"[^>]*value="DE"/)
    assert.equal(count(html, /<option /g), 3)
    for (const label of ['SYN-UK', 'SYN-DE', 'SYN-FR']) assert.ok(html.includes(label), `${label} visible`)
  })

  it('OpSiteTabs: never repeats a site code the published label already contains', async () => {
    const sites = [{ siteCode: 'DE', label: 'SYN德国DE' }, { siteCode: 'FR', label: 'SYN France' }]
    const html = await ssr(OpSiteTabs as Component, { sites, active: 'DE' })
    assert.ok(html.includes('>SYN德国DE</option>'), 'label already carrying the code is shown once')
    assert.ok(!html.includes('DEDE') && !html.includes('DE DE'))
    assert.ok(html.includes('>SYN France FR</option>'), 'label without the code still gets it appended')
  })

  it('OpProjectTabs: compact labelled selector keeps every project and a direct create action', async () => {
    const projects = [
      { projectId: 'SYN-P1', name: 'SYN project one', sites: [], createdAt: '', updatedAt: '' },
      { projectId: 'SYN-P2', name: 'SYN project two', sites: [], createdAt: '', updatedAt: '' },
    ]
    const html = await ssr(OpProjectTabs as Component, { projects, activeId: 'SYN-P2' })
    assert.match(html, /<select[^>]*id="ops-project-select"[^>]*value="SYN-P2"/)
    assert.match(html, /<label class="opt__label" for="ops-project-select"[^>]*>项目<\/label>/)
    assert.equal(count(html, /<option /g), 2)
    assert.ok(html.includes('SYN project one') && html.includes('SYN project two'))
    assert.ok(html.includes('+ 新建项目'), 'direct create button kept')
    assert.doesNotMatch(html, /opt__list|opt__item/, 'no vertical project rail')
  })

  it('OpModuleTabs: the four fixed modules stay tabs in fixed order with one selected', async () => {
    const modules = MODULE_ORDER.map((moduleKey, index) => ({ moduleKey, label: `SYN-M${index}`, state: 'implemented', unavailableReason: null }))
    const html = await ssr(OpModuleTabs as Component, { modules, active: MODULE_ORDER[1] })
    assert.equal(count(html, /role="tab"/g), MODULE_ORDER.length)
    assert.equal(count(html, /aria-selected="true"/g), 1)
    const order = modules.map((module) => html.indexOf(module.label))
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'fixed module order preserved')
  })
})

// ---------------------------------------------------------------------------------------------- tokens
describe('tab and table tokens', () => {
  const tokens = css('styles/tokens.css')
  it('declares the shared tab tokens and a viewport-responsive table max-height', () => {
    for (const name of ['track-bg', 'track-border', 'track-radius', 'item-radius', 'gap', 'pad', 'h', 'h-sm', 'px', 'fg', 'hover-bg', 'hover-fg', 'active-bg', 'active-fg', 'active-border', 'disabled-fg']) {
      assert.match(tokens, new RegExp(`--yfn-tab-${name}\\s*:`), `--yfn-tab-${name}`)
    }
    const maxH = /--yfn-table-max-h\s*:\s*([^;]+);/.exec(tokens)?.[1] ?? ''
    assert.match(maxH, /clamp\(/, 'bounded with a floor and a ceiling')
    assert.match(maxH, /\dvh/, 'follows the viewport height')
  })
})

// ---------------------------------------------------------------------------------------------- tab styling contracts
describe('ERP module tabs and filter segments remain distinct and scoped', () => {
  const base = css('styles/base.css')

  it('styles horizontal module tabs as compact underlined navigation with visible focus', () => {
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__active-bar'), 'height'), '2px')
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__active-bar'), 'display'), null)
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__item'), 'height'), '32px')
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__item.is-active'), 'color'), 'var(--yfn-brand-700)')
    assert.match(value(bodies(base, '.el-tabs__item:focus-visible'), 'outline') ?? '', /2px solid/)
    assert.equal(value(bodies(base, '.el-tabs__item:focus-visible'), 'outline-offset'), '-2px')
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__item.is-disabled'), 'cursor'), 'not-allowed')
    assert.equal(value(bodies(base, '.el-tabs--top > .el-tabs__header .el-tabs__nav-wrap'), 'min-width'), '0', 'built-in scroll arrows remain available')
  })

  it('restyles radio groups only in the PageFrame tabs row or when a group opts in with .yfn-seg', () => {
    assert.ok(base.includes('.frame__tabs .el-radio-button .el-radio-button__inner'))
    assert.ok(base.includes('.el-radio-group.yfn-seg .el-radio-button__inner'))
    // Ordinary filter radio groups keep the Element Plus look: no bare rule restyles every group / every button.
    assert.deepEqual(bodies(base, '.el-radio-group'), [])
    assert.deepEqual(bodies(base, '.el-radio-button'), [])
    const generic = bodies(base, '.el-radio-button__inner').join(' ')
    assert.doesNotMatch(generic, /(?:^|[;\s])(?:background|border[\w-]*|height|padding|color)\s*:/, 'the bare .el-radio-button__inner rule only carries the shared transition')
    // The checked state is mapped through Element Plus' own variables (its checked selector outranks plain overrides).
    assert.ok(base.includes('--el-radio-button-checked-bg-color: transparent'))
    assert.ok(base.includes('--el-radio-button-checked-text-color: var(--yfn-brand-700)'))
    assert.match(base, /\.el-radio-button\.is-active \.el-radio-button__original-radio:not\(:disabled\) \+ \.el-radio-button__inner/)
    assert.match(base, /original-radio:focus-visible \+ \.el-radio-button__inner \{[^}]*outline: 2px solid var\(--yfn-brand-600\)/, 'visible keyboard focus')
    assert.match(base, /\.frame__tabs \.el-radio-button\.is-disabled \.el-radio-button__inner \{[^}]*color: var\(--yfn-gray-400\)/, 'disabled stays distinguishable')
  })

  it('no filter radio group in the app opts in; the mode switches do', () => {
    const filters = ['views/anomalies/AnomalyFilterBar.vue', 'views/fbaTransit/TransitFilterBar.vue', 'views/operations/top100/T100Filters.vue', 'views/inventory/DomesticFilters.vue', 'views/inventory/CurrentStockPanel.vue', 'views/mcpServices/McpActivityFilters.vue', 'views/advertising/components/AdsFilterBar.vue']
    for (const file of filters) assert.doesNotMatch(src(file), /yfn-seg/, file)
    assert.match(src('views/operations/OpSiteTabs.vue'), /<select id="ops-site-select" class="ost__select"/)
    assert.match(src('views/operations/promotionCalendar/PromotionCalendarView.vue'), /<el-radio-group v-model="mode" class="yfn-seg yfn-seg--sm"/)
  })

  it('PageFrame no longer overrides the radio buttons with a half-finished underline style', () => {
    const frame = css('components/layout/PageFrame.vue')
    assert.doesNotMatch(frame, /el-radio-button/, 'the segmented rules live once, in base.css')
    assert.doesNotMatch(frame, /border-bottom:\s*2px solid transparent/)
    assert.match(frame, /\.frame__tabs \{[^}]*flex-wrap: wrap/, 'the tab row wraps instead of clipping')
  })

  // Superseded: anomalies, FBA and domestic inventory no longer use Element Plus radio groups as their PageFrame mode switch.
  // Sales, after-sales and the promotion calendar still do; the other three use native controls with equivalent state.
  it('the PageFrame mode switches stay directly in the #tabs slot with their bindings', () => {
    const tabsSlot = (file: string): string => {
      const text = src(file)
      const slot = text.indexOf('<template #tabs>')
      assert.ok(slot >= 0, `${file}: tabs slot`)
      return text.slice(slot, text.indexOf('</template>', slot))
    }
    const radios: Array<[string, string[]]> = [
      ['views/sales/SalesView.vue', [':model-value="applied.source"', '@update:model-value="setSource"', ":aria-label=\"t('sales.sourceLabel')\""]],
      ['views/reviews/ProductReviewsView.vue', ['class="rv-tabs"', ':model-value="tab"', '@update:model-value="onTab"']],
      ['views/operations/promotionCalendar/PromotionCalendarView.vue', ['<el-radio-group v-model="tab"', "t('promo.type')"]],
    ]
    for (const [file, fragments] of radios) {
      const slot = tabsSlot(file)
      assert.ok(slot.indexOf('<el-radio-group') > 0 && slot.indexOf('<el-radio-group') < 120, `${file}: radio group directly in the tabs slot`)
      for (const fragment of fragments) assert.ok(slot.includes(fragment), `${file}: ${fragment}`)
    }
    // Anomalies: one native toggle group; each section button reports its pressed state and calls the original setSection.
    const anomalies = tabsSlot('views/anomalies/AnomaliesView.vue')
    assert.match(anomalies, /^<template #tabs>\s*<div class="an-modes" role="group" :aria-label="t\('anomalies\.tabs\.label'\)">\s*<button v-for="section in ANOMALY_SECTIONS" :key="section" type="button" class="an-mode"\s+:data-section="section" :aria-pressed="applied\.section === section" :title="t\(`anomalies\.ws\.\$\{section\}`\)" @click="setSection\(section\)">/)
    assert.equal((anomalies.match(/<button\b/g) ?? []).length, 1)
    // FBA: the mode is the route param; each mode is a real link that keeps the current query and marks the current page.
    const fba = tabsSlot('views/inventory/FbaInventoryView.vue')
    assert.match(fba, /^<template #tabs>\s*<nav class="fba-modes" :aria-label="t\('fbw\.jobs'\)">\s*<RouterLink\s+v-for="entry in TABS" :key="entry"\s+:to="\{ name: 'fba-inventory', params: \{ mode: entry \}, query: route\.query \}"/)
    assert.ok(fba.includes(":aria-current=\"entry === mode ? 'page' : undefined\""))
    assert.match(src('views/inventory/FbaInventoryView.vue'), /const mode = computed\(\(\) => modeOf\(route\.params\.mode\)\)/)
    // Domestic: one native button per view, current view marked, calling the original onView.
    const domestic = tabsSlot('views/inventory/DomesticInventoryView.vue')
    assert.match(domestic, /^<template #tabs>\s*<nav class="dw-modes" :aria-label="t\('domestic\.view\.switch'\)">\s*<button v-for="entry in DOMESTIC_VIEWS" :key="entry" type="button" class="dw-mode"\s+:aria-current="view === entry \? 'page' : undefined" @click="onView\(entry\)">/)
  })

  it('the top bar keeps compact single-row breadcrumb with parent links for detail routes', () => {
    const bar = css('components/shell/TopBar.vue')
    assert.equal(value(bodies(bar, '.topbar__context'), 'min-width'), '0')
    assert.equal(value(bodies(bar, '.topbar__current'), 'text-overflow'), 'ellipsis')
    assert.equal(value(bodies(bar, '.topbar__parent'), 'text-decoration'), 'none')
    assert.doesNotMatch(bar, /tab-track-bg/, 'no gray segmented track behind the page links')
    const markup = src('components/shell/TopBar.vue')
    assert.doesNotMatch(markup, /topbar__pages/)
    assert.match(markup, /<RouterLink v-if="isDetail" :to="\{ name: item\.routeName \}" class="topbar__parent"/)
    assert.match(markup, /class="topbar__current" aria-current="page"/)
    assert.equal((markup.match(/<CollectionStatusPill\b/g) ?? []).length, 1, 'one status pill')
    assert.equal((markup.match(/id="topbar-page-tools"/g) ?? []).length, 1, 'one page-tools target')
    assert.match(bodies(css('components/shell/TopBar.vue'), '.topbar__parent:focus-visible').join(';'), /box-shadow:\s*var\(--yfn-focus-ring-inset\)/, 'visible, unclipped focus')
  })

  it('local overrides no longer fight the shared item height', () => {
    for (const file of ['views/operations/OpProjectTabs.vue', 'views/operations/OpModuleTabs.vue', 'views/advertising/CampaignDetailView.vue']) {
      assert.doesNotMatch(css(file), /el-tabs__item/, file)
    }
    assert.doesNotMatch(css('views/operations/OpSiteTabs.vue'), /el-radio-button/, 'site selection no longer needs a row of radio buttons')
  })
})

// ---------------------------------------------------------------------------------------------- Element Plus tables
describe('Element Plus business tables are bounded by max-height (header stays fixed)', () => {
  /** file -> bindings that must survive the edit (data, keys, sort / click callbacks). */
  const tables: Array<[string, string[]]> = [
    ['views/inventory/CurrentStockPanel.vue', [':data="displayed?.rows ?? []"', 'row-key="rowKey"']],
    ['views/inventory/DailyLedgerPanel.vue', [':data="displayed?.rows ?? []"', 'row-key="rowKey"']],
    ['views/inventory/MovementsPanel.vue', [':data="displayed?.rows ?? []"', 'row-key="rowKey"']],
    ['views/reviews/ReviewsTable.vue', [':data="rows"', 'row-key="rowKey"']],
    ['views/listings/ListingsView.vue', [':data="listings.data.value?.rows ?? []"', 'row-key="listingId"']],
    ['views/shops/ShopsView.vue', [':data="shops.data.value?.rows ?? []"']],
    ['views/fbaTransit/TransitDetailTable.vue', [':data="rows"', ':row-key="rowKey"', ':row-class-name="rowClass"']],
    ['views/data/DataExplorerView.vue', [':data="schema.data.value?.rows ?? []"', 'row-key="fieldName"']],
    ['views/data/RecordPreviewGrid.vue', [':data="rows"', 'class="grid"']],
    ['views/operations/promotionCalendar/PromotionCalendarView.vue', [':data="events"', 'row-key="key"', '@row-click="selected = $event"']],
    ['views/collection/CollectionView.vue', [':data="collection.historyData?.rows ?? []"', 'row-key="runId"']],
    ['views/advertising/detail/DetailSubsetPanel.vue', [':data="request.data.value?.rows ?? []"', '@sort-change="onSortChange"']],
    ['views/advertising/components/UsageEvidencePanel.vue', [':data="request.data.value?.rows ?? []"']],
    ['views/advertising/components/CampaignTable.vue', [':data="rows"', ':row-key="rowKey"', ':default-sort="defaultSort"', '@sort-change="onSortChange"']],
    ['views/advertising/terms/TermTable.vue', [':data="rows"', 'row-key="itemKey"', ':default-sort="defaultSort"', '@sort-change="onSortChange"']],
  ]

  for (const [file, bindings] of tables) {
    it(`${file}: every <el-table> gets the shared max-height (never a fixed height) and keeps its bindings`, () => {
      const text = src(file)
      const opens = [...text.matchAll(/<el-table(?=[\s>])/g)].map((match) => match.index!)
      assert.ok(opens.length >= 1, 'has an el-table')
      for (const open of opens) {
        const next = text.indexOf('<el-table-column', open)
        const head = text.slice(open, next === -1 ? undefined : next)
        assert.ok(head.includes(EP_MAX_H), `${file}: max-height on the table tag`)
        assert.doesNotMatch(head, /(?<![-\w])(?::)?height=/, `${file}: no fixed height (short tables must stay short)`)
      }
      for (const binding of bindings) assert.ok(text.includes(binding), `${file}: ${binding}`)
    })
  }

  it('tables that were already bounded keep their own numeric limit', () => {
    assert.ok(src('views/advertising/detail/BudgetUsagePanel.vue').includes(':max-height="360"'))
    assert.ok(src('views/advertising/terms/RelatedScopePanel.vue').includes(':max-height="280"'))
  })
})

// ---------------------------------------------------------------------------------------------- native tables
describe('native tables: bounded scroll box + sticky header group (declarations only)', () => {
  it('anomalies: .an-scroll is bounded and scrolls both ways; the header group is the sticky unit', () => {
    const sheet = css('views/anomalies/anomalies.css')
    const scroll = bodies(sheet, '.an-scroll')
    assert.equal(value(scroll, 'overflow'), 'auto')
    assert.equal(value(scroll, 'max-height'), MAX_H)
    assert.equal(value(scroll, 'height'), null, 'max-height, never height')
    const head = bodies(sheet, '.an-table thead')
    assert.equal(value(head, 'position'), 'sticky')
    assert.equal(value(head, 'top'), '0')
    // the two-row turnover header (rowspan / colspan) must not rely on per-cell row-height offsets
    for (const selector of ['.an-table thead th', '.an-table th', '.an-table thead th.an-grp']) {
      const cell = bodies(sheet, selector)
      assert.equal(value(cell, 'position'), null, `${selector}: no per-cell sticky`)
      assert.equal(value(cell, 'top'), null, `${selector}: no hard-coded row offset`)
    }
    assert.match(src('views/anomalies/AnomalyTurnoverTable.vue'), /<th class="an-pin" rowspan="2"/)
    // opaque header backgrounds and z-order: group (4) > pinned header cell (3) > pinned body cell (1)
    assert.equal(value(bodies(sheet, '.an-table thead th'), 'background'), 'var(--yfn-table-head-bg)')
    assert.equal(value(bodies(sheet, '.an-table thead th.an-grp'), 'background'), 'var(--yfn-period-head-bg)')
    const groupZ = Number(value(head, 'z-index'))
    const pinHeadZ = Number(value(bodies(sheet, '.an-table thead .an-pin'), 'z-index'))
    const pinBodyZ = Number(value(bodies(sheet, '.an-table .an-pin'), 'z-index'))
    assert.ok(groupZ > pinHeadZ && pinHeadZ > pinBodyZ, `z-order ${groupZ} > ${pinHeadZ} > ${pinBodyZ}`)
    for (const [file, kind] of [['AnomalyCampaignTable', 'campaign'], ['AnomalyProfitTable', 'profit'], ['AnomalyTacosTable', 'tacos'], ['AnomalyTurnoverTable', 'turnover']] as const) {
      const text = src(`views/anomalies/${file}.vue`)
      // The scroll box is now also a labelled, keyboard-focusable region (exactly these two accessibility attributes).
      assert.match(text, new RegExp(`<div class="an-scroll" tabindex="0" role="region" :aria-label="t\\('anomalies\\.[\\w.]+'\\)">\\s*<table class="an-table an-table--${kind}">`), `${file}: wrapper + table classes kept`)
      assert.equal((text.match(/class="an-scroll"/g) ?? []).length, 1, `${file}: one scroll box`)
      assert.match(text, /<caption class="yfn-sr-only">/, `${file}: screen-reader caption kept`)
    }
  })

  // Superseded: the domestic SKU book and warehouse register are no longer el-tables (tree-props / displayed rows) but rows
  // slotted into the shared native DomesticGrid; its own bounded box replaces the el-table max-height attribute.
  it('domestic inventory: DomesticGrid is a bounded focusable region with a sticky header group; row and sort bindings kept', () => {
    const sheet = css('views/inventory/domesticWorkspace.css')
    const grid = bodies(sheet, '.dw-grid')
    assert.equal(value(grid, 'overflow'), 'auto')
    assert.equal(value(grid, 'position'), 'relative')
    assert.equal(value(grid, 'max-width'), '100%')
    assert.equal(value(bodies(sheet, '.dw-grid--primary'), 'max-height'), MAX_H)
    assert.equal(value([...grid, ...bodies(sheet, '.dw-grid--primary')], 'height'), null, 'max-height, never height')
    const head = bodies(sheet, '.dw-ledger thead')
    assert.equal(value(head, 'position'), 'sticky')
    assert.equal(value(head, 'top'), '0')
    const markup = src('views/inventory/DomesticGrid.vue')
    assert.match(markup, /<div class="dw-grid" :class="kind === 'breakout' \? 'dw-grid--breakout' : 'dw-grid--primary'" role="region" :aria-label="caption" tabindex="0">\s*<table class="dw-ledger"/)
    assert.match(markup, /<caption class="yfn-sr-only">\{\{ caption \}\}<\/caption>/)
    assert.match(markup, /:aria-sort="direction\(col\)"/)
    assert.match(markup, /<button v-if="field\(col\)" type="button" class="dw-sort" :disabled="locked"[^>]*@click="emit\('sort', next\(col\)\)">/)
    assert.match(markup, /<tbody><slot :fields="fields" \/><\/tbody>/)
    const transit = src('views/inventory/DomesticTransitTable.vue')
    for (const binding of ['@sort="emit(\'sort\', $event)"', '<tr v-for="row in rows" :key="row.rowKey"', '@click="emit(\'inspect\', row)"', ':server-columns="published"']) assert.ok(transit.includes(binding), `DomesticTransitTable: ${binding}`)
    const sku = src('views/inventory/DomesticSkuTable.vue')
    for (const binding of ['@sort="emit(\'sort\', $event)"', '<tr v-for="group in groups" :key="group.groupKey"', '@click="compare(group, $event)"', '<DomesticTransitTable']) assert.ok(sku.includes(binding), `DomesticSkuTable: ${binding}`)
    assert.match(src('views/inventory/DomesticWorkspace.vue'), /<section v-table-viewport="'\.dw-grid--primary'" class="dw-result"/, 'the workspace binds the viewport height to the primary grid')
  })

  it('operations / MCP-services: .od-table-wrap is bounded; .od-table thead is sticky above the pinned cells', () => {
    const sheet = css('views/operations/operations.css')
    const wrap = bodies(sheet, '.od-table-wrap')
    assert.equal(value(wrap, 'overflow'), 'auto')
    assert.equal(value(wrap, 'max-height'), MAX_H)
    assert.equal(value(wrap, 'height'), null)
    const head = bodies(sheet, '.od-table thead')
    assert.equal(value(head, 'position'), 'sticky')
    assert.equal(value(head, 'top'), '0')
    assert.equal(value(bodies(sheet, '.od-table thead th'), 'background'), 'var(--yfn-table-head-bg)')
    const groupZ = Number(value(head, 'z-index'))
    const families: Array<[string, string, string]> = [
      ['views/operations/market/MtWeekTable.vue', 'thead .mwt__sticky', '.mwt__sticky'],
      ['views/mcpServices/McpRunsTable.vue', 'thead .mrt__sticky', '.mrt__sticky'],
      ['views/mcpServices/McpUsageGroups.vue', 'thead .mug__sticky', '.mug__sticky'],
    ]
    for (const [file, headSelector, bodySelector] of families) {
      const own = css(file)
      const headZ = Number(value(bodies(own, headSelector), 'z-index'))
      const bodyZ = Number(value(bodies(own, bodySelector), 'z-index'))
      assert.ok(groupZ > headZ && headZ > bodyZ, `${file}: ${groupZ} > ${headZ} > ${bodyZ}`)
      assert.ok(value(bodies(own, headSelector), 'background') !== null, `${file}: pinned header cell is opaque`)
    }
    for (const file of ['views/operations/top100/T100Table.vue', 'views/operations/top100/T100SnapshotList.vue', 'views/operations/market/MtWeekTable.vue', 'views/mcpServices/McpRunsTable.vue', 'views/mcpServices/McpUsageGroups.vue']) {
      assert.match(src(file), /class="od-table-wrap/, `${file}: wrapper`)
      assert.match(src(file), /<table class="od-table/, `${file}: table`)
    }
  })

  it('MCP catalog tables: bounded focusable region, separate border model, sticky header group', () => {
    const summary = css('views/mcp/McpSummaryTable.vue')
    const summaryScroll = bodies(summary, '.comparison-scroll')
    assert.equal(value(summaryScroll, 'overflow'), 'auto')
    assert.equal(value(summaryScroll, 'max-height'), MAX_H)
    assert.equal(value(bodies(summary, 'table'), 'border-collapse'), 'separate', 'collapsed borders vanish under a sticky header')
    assert.equal(value(bodies(summary, 'thead'), 'position'), 'sticky')
    assert.match(src('views/mcp/McpSummaryTable.vue'), /class="comparison-scroll" tabindex="0" role="region"/, 'keyboard-focusable labelled region kept')
    const fields = css('views/mcp/McpFieldTable.vue')
    const fieldScroll = bodies(fields, '.field-scroll')
    assert.equal(value(fieldScroll, 'overflow'), 'auto')
    assert.equal(value(fieldScroll, 'max-height'), MAX_H)
    assert.equal(value(bodies(fields, 'table'), 'border-collapse'), 'separate')
    assert.equal(value(bodies(fields, 'thead'), 'position'), 'sticky')
    assert.match(src('views/mcp/McpFieldTable.vue'), /class="field-scroll" tabindex="0"/)
  })

  it('promotion timeline: bounded box, sticky day axis above the pinned identity cells', () => {
    const own = css('views/operations/promotionCalendar/PromotionTimeline.vue')
    assert.equal(value(bodies(own, '.pc-scroll'), 'max-height'), MAX_H)
    assert.equal(value(bodies(own, '.pc-scroll'), 'overflow'), 'auto')
    assert.equal(value(bodies(own, '.pc-axis'), 'position'), 'sticky')
    assert.ok(Number(value(bodies(own, '.pc-axis'), 'z-index')) > Number(value(bodies(own, '.pc-identity'), 'z-index')))
    assert.ok(value(bodies(own, '.pc-axis'), 'background') !== null)
  })

  it('internally scrolled native families consume the shared (viewport-aware) table height', () => {
    assert.equal(value(bodies(css('views/advertising/ads.css'), '.ads-scroll'), 'max-height'), MAX_H)
    assert.equal(value(bodies(css('views/sales/sales.css'), '.sl-scroll'), 'max-height'), MAX_H)
    assert.equal(value(bodies(css('views/operations/keywordMonitoring/KeywordMonitoringPanel.vue'), '.km-scroll'), 'max-height'), MAX_H)
  })

  it('adds no scroll listener, observer or cloned header machinery', () => {
    const touched = [
      'components/layout/PageFrame.vue', 'components/shell/TopBar.vue', 'views/anomalies/anomalies.css', 'views/operations/operations.css',
      'views/mcp/McpSummaryTable.vue', 'views/mcp/McpFieldTable.vue', 'views/operations/promotionCalendar/PromotionTimeline.vue',
      'views/operations/OpSiteTabs.vue', 'views/operations/OpProjectTabs.vue', 'views/operations/OpModuleTabs.vue',
    ]
    for (const file of touched) assert.doesNotMatch(src(file), /addEventListener\(\s*['"]scroll|MutationObserver|IntersectionObserver|cloneNode/, file)
  })
})

// ---------------------------------------------------------------------------------------------- table viewport (v-table-viewport)
// The directive only writes the shared CSS variable; these tests run its measuring against a minimal fake DOM (no browser).
describe('v-table-viewport gives the primary table the workspace height that is really free', () => {
  type Rect = { top: number; height: number; width: number }
  const hooks = vTableViewport as unknown as Record<'mounted' | 'updated' | 'unmounted', (host: unknown, binding: { value: unknown }) => void>
  const env = globalThis as unknown as Record<string, unknown>

  function setup(layout: { room: number; hostTop: number; hostHeight: number; tableHeight: number; pad?: string }) {
    const props = new Map<string, string>()
    const queue: Array<() => void> = []
    const observed: unknown[] = []
    let disconnected = 0
    let callback: () => void = () => {}
    const saved = ['ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle'].map((key) => [key, env[key]] as const)
    env.ResizeObserver = class { constructor(cb: () => void) { callback = cb } observe(target: unknown) { observed.push(target) } disconnect() { disconnected++ } }
    env.requestAnimationFrame = (cb: () => void) => queue.push(cb)
    env.cancelAnimationFrame = () => {}
    env.getComputedStyle = () => ({ paddingBottom: layout.pad ?? '12px' })
    const main = { clientHeight: layout.room + layout.hostTop - 80, scrollTop: 0, getBoundingClientRect: () => ({ top: 80 }) }
    const frame = {}
    const table = { getBoundingClientRect: (): Rect => ({ top: 0, width: 100, height: layout.tableHeight }) }
    const host = {
      style: { setProperty: (key: string, val: string) => props.set(key, val), removeProperty: (key: string) => props.delete(key) },
      querySelector: () => table,
      closest: (selector: string) => (selector === 'main' ? main : selector === '.frame' ? frame : null),
      getBoundingClientRect: (): Rect => ({ top: layout.hostTop, width: 800, height: layout.hostHeight }),
    }
    const flush = (): void => { while (queue.length) queue.shift()!() }
    const restore = (): void => { for (const [key, val] of saved) env[key] = val }
    return { host, props, observed, flush, callback: () => callback(), disconnected: () => disconnected, restore }
  }

  it('publishes room - frame padding - (host height - table height), never below the 280px floor', () => {
    const s = setup({ room: 680, hostTop: 300, hostHeight: 500, tableHeight: 200 })
    try {
      hooks.mounted(s.host, { value: undefined })
      s.flush()
      assert.equal(s.props.get('--yfn-table-max-h'), '368px')
      assert.equal(s.observed.length, 3, 'host, page frame and the scrolling <main> only')
    } finally { s.restore() }
    const small = setup({ room: 200, hostTop: 300, hostHeight: 500, tableHeight: 200 })
    try {
      hooks.mounted(small.host, { value: undefined })
      small.flush()
      assert.equal(small.props.get('--yfn-table-max-h'), '280px', 'small windows scroll the workspace instead')
    } finally { small.restore() }
  })

  it('does not rewrite an unchanged value, re-measures on resize, and `false` switches it off again', () => {
    const s = setup({ room: 680, hostTop: 300, hostHeight: 500, tableHeight: 200 })
    try {
      hooks.mounted(s.host, { value: '.sl-scroll' })
      s.flush()
      assert.equal(s.props.size, 1)
      s.callback(); s.flush()
      assert.equal(s.props.get('--yfn-table-max-h'), '368px', 'settled value is stable')
      hooks.updated(s.host, { value: false })
      s.flush()
      assert.equal(s.props.has('--yfn-table-max-h'), false, 'disabled hosts fall back to the inherited default')
      hooks.unmounted(s.host, { value: false })
      assert.equal(s.disconnected(), 1)
    } finally { s.restore() }
  })

  it('is bound to the primary data surface of every table page and the variable consumers are unchanged', () => {
    // Current hosts: FBA modes share the fbw-sheet result surface, the domestic workspace hosts its primary grid, and the
    // transit detail / Top100 workspace carry the redesigned panel classes after the original ones.
    const hosts: Array<[string, RegExp]> = [
      ['views/inventory/CurrentStockPanel.vue', /<section v-table-viewport class="fbw-sheet" :aria-label="t\('fbw\.result\.stock'\)">/],
      ['views/inventory/DailyLedgerPanel.vue', /<section v-table-viewport class="fbw-sheet" :aria-label="t\('fbw\.result\.ledger'\)">/],
      ['views/inventory/MovementsPanel.vue', /<section v-table-viewport class="fbw-sheet" :aria-label="t\('fbw\.result\.events'\)">/],
      ['views/inventory/distribution/FbaDistributionPanel.vue', /<section v-table-viewport class="fbw-sheet" :aria-label="t\('fbw\.result\.countries'\)">/],
      ['views/inventory/DomesticWorkspace.vue', /<section v-table-viewport="'\.dw-grid--primary'" class="dw-result"/],
      ['views/fbaTransit/FbaTransitView.vue', /<section v-table-viewport class="ft-block ft-panel ft-detail"/],
      ['views/sales/SalesView.vue', /<section v-table-viewport="'\.sl-scroll'" class="sl-sheet"/],
      ['views/advertising/CampaignsView.vue', /<section v-table-viewport="'\.ads-scroll'" class="ads-sheet"/],
      ['views/advertising/CampaignDetailView.vue', /<section v-table-viewport="[^"]*'\.ads-scroll'[^"]*" class="ads-sheet"/],
      ['views/anomalies/AnomaliesView.vue', /<section v-table-viewport="[^"]*'\.an-scroll'[^"]*" class="an-sheet"/],
      ['views/listings/ListingsView.vue', /<section v-table-viewport class="lt__ledger"/],
      ['views/shops/ShopsView.vue', /<section v-table-viewport class="st__ledger"/],
      ['views/collection/CollectionView.vue', /<section v-table-viewport class="col__history"/],
      ['views/reviews/ReviewsPanel.vue', /<section v-table-viewport class="rv-sheet"/],
      ['views/reviews/ReturnsPanel.vue', /<section v-table-viewport class="rv-sheet"/],
      ['views/salesPersonnel/SalesPersonnelView.vue', /<div v-else v-table-viewport="'\.spt'" class="sp__zone">/],
      ['views/operations/top100/Top100Panel.vue', /<section v-if="selectedId" v-table-viewport="'\.t100t'" class="od-panel t100p__workspace"/],
      ['views/operations/promotionCalendar/PromotionCalendarView.vue', /<div v-if="data" v-table-viewport=/],
      ['views/mcpServices/McpActivityView.vue', /<section v-table-viewport="'\.od-table-wrap'" class="mav__ledger"/],
      ['views/data/DataExplorerView.vue', /<div v-table-viewport>/],
    ]
    for (const [file, pattern] of hosts) {
      const text = src(file)
      assert.match(text, pattern, `${file}: host`)
      assert.match(text, /import \{ vTableViewport \} from '(\.\.\/)+components\/table\/tableViewport'/, `${file}: import`)
    }
    // the shared helper writes only the one custom property and keeps no global state
    const helper = src('components/table/tableViewport.ts')
    assert.match(helper, /style\.setProperty\(PROPERTY/)
    assert.doesNotMatch(helper, /MutationObserver|addEventListener|document\.|fetch\(/)
  })
})
